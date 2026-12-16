// Steam storefront API (store.steampowered.com/api). Public, no API key needed.
// Undocumented by Valve, so every field is treated as optional and mapped defensively.

import type { GameDetails, GameSearchResponse, GameSearchResult, Platforms } from '@steamlo/shared';
import { notFound } from '../lib/errors';
import { TtlCache } from '../lib/TtlCache';
import { getJson } from './http';

const STORE_API = 'https://store.steampowered.com/api';
const MAX_SCREENSHOTS = 12;

interface RawPlatforms {
  windows?: boolean;
  mac?: boolean;
  linux?: boolean;
}

interface RawSearchItem {
  type?: string;
  id?: number;
  name?: string;
  tiny_image?: string;
  price?: { currency?: string; final?: number };
  metascore?: string;
  platforms?: RawPlatforms;
}

interface RawSearchResponse {
  total?: number;
  items?: RawSearchItem[];
}

interface RawAppData {
  type?: string;
  name?: string;
  steam_appid?: number;
  is_free?: boolean;
  short_description?: string;
  header_image?: string;
  developers?: string[];
  publishers?: string[];
  price_overview?: {
    currency?: string;
    initial?: number;
    final?: number;
    discount_percent?: number;
    initial_formatted?: string;
    final_formatted?: string;
  };
  platforms?: RawPlatforms;
  metacritic?: { score?: number; url?: string };
  categories?: { description?: string }[];
  genres?: { description?: string }[];
  screenshots?: { path_thumbnail?: string; path_full?: string }[];
  recommendations?: { total?: number };
  release_date?: { coming_soon?: boolean; date?: string };
}

type RawAppDetailsResponse = Record<string, { success?: boolean; data?: RawAppData }>;

const searchCache = new TtlCache<GameSearchResponse>(10 * 60_000);
const detailsCache = new TtlCache<GameDetails>(60 * 60_000);

/** Test hook: start each test with empty caches. */
export function clearStoreCaches(): void {
  searchCache.clear();
  detailsCache.clear();
}

function mapPlatforms(p: RawPlatforms | undefined): Platforms {
  return { windows: !!p?.windows, mac: !!p?.mac, linux: !!p?.linux };
}

function formatCents(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Steam descriptions contain HTML entities and the occasional tag. Reduce to plain text. */
export function toPlainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] === '#') {
        const code =
          entity[1] === 'x' || entity[1] === 'X'
            ? parseInt(entity.slice(2), 16)
            : parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[entity.toLowerCase()] ?? match;
    })
    .trim();
}

function mapSearchItem(item: RawSearchItem): GameSearchResult | null {
  if (item.type !== 'app' || typeof item.id !== 'number' || !item.name) return null;
  const metascore = Number.parseInt(item.metascore ?? '', 10);
  return {
    appId: item.id,
    name: item.name,
    imageUrl: item.tiny_image ?? '',
    price:
      item.price?.final !== undefined && item.price.currency
        ? formatCents(item.price.final, item.price.currency)
        : null,
    metascore: Number.isFinite(metascore) ? metascore : null,
    platforms: mapPlatforms(item.platforms),
  };
}

export function mapAppDetails(appId: number, data: RawAppData): GameDetails {
  const po = data.price_overview;
  const discounted = (po?.discount_percent ?? 0) > 0;
  const currency = po?.currency ?? 'USD';
  const descriptions = (list: { description?: string }[] | undefined) =>
    (list ?? []).map((x) => x.description).filter((d): d is string => !!d);

  return {
    appId,
    name: data.name ?? `App ${appId}`,
    type: data.type ?? 'game',
    shortDescription: toPlainText(data.short_description ?? ''),
    headerImageUrl: data.header_image ?? '',
    storeUrl: `https://store.steampowered.com/app/${appId}`,
    isFree: !!data.is_free,
    price:
      po && po.final !== undefined
        ? {
            final: po.final_formatted || formatCents(po.final, currency),
            initial: discounted
              ? po.initial_formatted || (po.initial !== undefined ? formatCents(po.initial, currency) : null)
              : null,
            discountPercent: po.discount_percent ?? 0,
            currency,
          }
        : null,
    releaseDate: data.release_date?.date || null,
    comingSoon: !!data.release_date?.coming_soon,
    developers: data.developers ?? [],
    publishers: data.publishers ?? [],
    genres: descriptions(data.genres),
    categories: descriptions(data.categories),
    platforms: mapPlatforms(data.platforms),
    metacritic:
      data.metacritic?.score !== undefined && data.metacritic.url
        ? { score: data.metacritic.score, url: data.metacritic.url }
        : null,
    recommendations: data.recommendations?.total ?? null,
    screenshots: (data.screenshots ?? [])
      .filter((s) => s.path_thumbnail && s.path_full)
      .slice(0, MAX_SCREENSHOTS)
      .map((s) => ({ thumbnailUrl: s.path_thumbnail!, fullUrl: s.path_full! })),
  };
}

/** Searches the Steam store by name. `cc` is a two-letter country code that sets currency. */
export async function searchGames(query: string, cc = 'us'): Promise<GameSearchResponse> {
  const term = query.trim();
  return searchCache.getOrLoad(`${cc}:${term.toLowerCase()}`, async () => {
    const url = new URL(`${STORE_API}/storesearch/`);
    url.search = new URLSearchParams({ term, cc, l: 'en' }).toString();
    const raw = await getJson<RawSearchResponse>(url);
    const results = (raw.items ?? [])
      .map(mapSearchItem)
      .filter((r): r is GameSearchResult => r !== null);
    return { query: term, results };
  });
}

/** Fetches store details for one app. Throws a 404 HttpError if Steam has no such app. */
export async function getGameDetails(appId: number, cc = 'us'): Promise<GameDetails> {
  return detailsCache.getOrLoad(`${cc}:${appId}`, async () => {
    const url = new URL(`${STORE_API}/appdetails`);
    url.search = new URLSearchParams({ appids: String(appId), cc, l: 'en' }).toString();
    const raw = await getJson<RawAppDetailsResponse | null>(url);
    const entry = raw?.[String(appId)];
    if (!entry?.success || !entry.data) {
      throw notFound(`No Steam app with id ${appId}`);
    }
    return mapAppDetails(appId, entry.data);
  });
}
