// Steam's store services on the Web API (IStoreQueryService, IStoreBrowseService).
// These power the current Steam store, need no API key, and take a single `input_json` param.
// They return the same "StoreItem" shape, so search results and per-app lookups share mapping code.

import type { GameSearchResult, ReviewSummary } from '@steamlo/shared';
import { getJson } from './http';

const WEB_API = 'https://api.steampowered.com';
const ASSET_BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const MAX_SEARCH_RESULTS = 20;

/** StoreItem.type values. Only full games are rankable. */
const ITEM_TYPE_GAME = 0;

export interface RawStoreItem {
  id?: number;
  type?: number;
  name?: string;
  visible?: boolean;
  is_free?: boolean;
  assets?: { asset_url_format?: string; small_capsule?: string; header?: string };
  platforms?: { windows?: boolean; mac?: boolean; steamos_linux?: boolean; steam_deck_compat_category?: number };
  reviews?: {
    summary_filtered?: { review_count?: number; percent_positive?: number; review_score_label?: string };
  };
  best_purchase_option?: { formatted_final_price?: string };
  /** With `tags` requested: top user tags, most voted first. */
  tagids?: number[];
  categories?: {
    supported_player_categoryids?: number[];
    feature_categoryids?: number[];
    controller_categoryids?: number[];
  };
}

interface StoreItemsResponse {
  response?: { store_items?: RawStoreItem[] };
}

function context(cc: string) {
  return { language: 'english', country_code: cc.toUpperCase() };
}

function serviceUrl(path: string, input: object): URL {
  const url = new URL(`${WEB_API}/${path}`);
  url.searchParams.set('input_json', JSON.stringify(input));
  return url;
}

export function assetUrl(item: RawStoreItem, file: string | undefined): string {
  const format = item.assets?.asset_url_format;
  return format && file ? ASSET_BASE + format.replace('${FILENAME}', file) : '';
}

export function mapReviews(item: RawStoreItem): ReviewSummary | null {
  const r = item.reviews?.summary_filtered;
  if (!r?.review_count || r.percent_positive === undefined || !r.review_score_label) return null;
  return { label: r.review_score_label, percentPositive: r.percent_positive, count: r.review_count };
}

export function mapStoreSearchItem(item: RawStoreItem): GameSearchResult | null {
  if (item.type !== ITEM_TYPE_GAME || item.visible === false || typeof item.id !== 'number' || !item.name) {
    return null;
  }
  return {
    appId: item.id,
    name: item.name,
    imageUrl: assetUrl(item, item.assets?.small_capsule),
    price: item.is_free ? 'Free to Play' : (item.best_purchase_option?.formatted_final_price ?? null),
    reviews: mapReviews(item),
    platforms: {
      windows: !!item.platforms?.windows,
      mac: !!item.platforms?.mac,
      linux: !!item.platforms?.steamos_linux,
    },
  };
}

/** Name search, ranked the way the Steam store's search box ranks it. Games only. */
export async function searchStore(term: string, cc: string): Promise<GameSearchResult[]> {
  const url = serviceUrl('IStoreQueryService/SearchSuggestions/v1/', {
    search_term: term,
    max_results: MAX_SEARCH_RESULTS,
    context: context(cc),
    data_request: {
      include_assets: true,
      include_platforms: true,
      include_reviews: true,
      include_all_purchase_options: true,
    },
  });
  const raw = await getJson<StoreItemsResponse>(url);
  return (raw.response?.store_items ?? [])
    .map(mapStoreSearchItem)
    .filter((r): r is GameSearchResult => r !== null);
}

/** Ids per GetItems request, to keep URLs a sane length. */
const ITEMS_PER_REQUEST = 100;

export interface StoreItemOptions {
  /** Also fetch tags and categories (play modes, controller support). */
  tags?: boolean;
}

/** Store listings for many apps, keyed by app id. Unknown or region-locked apps are absent. */
export async function getStoreItems(
  appIds: number[],
  cc: string,
  options: StoreItemOptions = {},
): Promise<Map<number, RawStoreItem>> {
  const batches: number[][] = [];
  for (let i = 0; i < appIds.length; i += ITEMS_PER_REQUEST) batches.push(appIds.slice(i, i + ITEMS_PER_REQUEST));
  const results = await Promise.all(batches.map((batch) => getStoreItemBatch(batch, cc, options)));
  return new Map(results.flatMap((map) => [...map]));
}

async function getStoreItemBatch(appIds: number[], cc: string, options: StoreItemOptions): Promise<Map<number, RawStoreItem>> {
  const url = serviceUrl('IStoreBrowseService/GetItems/v1/', {
    ids: appIds.map((appid) => ({ appid })),
    context: context(cc),
    data_request: {
      include_assets: true,
      include_platforms: true,
      include_reviews: true,
      include_all_purchase_options: true,
      ...(options.tags && { include_tag_count: 20, include_basic_info: true }),
    },
  });
  const raw = await getJson<StoreItemsResponse>(url);
  const items = new Map<number, RawStoreItem>();
  for (const item of raw.response?.store_items ?? []) {
    if (typeof item.id === 'number') items.set(item.id, item);
  }
  return items;
}

/** IStoreQueryService sort that ranks by current popularity (what the store's tag pages lead with). */
const SORT_POPULAR = 10;

/**
 * The most popular released games carrying any of `tagIds`, with the same data as getStoreItems.
 * A single tag group matches games with any of its tags.
 */
export async function queryPopularByTags(tagIds: number[], cc: string, count: number): Promise<RawStoreItem[]> {
  const url = serviceUrl('IStoreQueryService/Query/v1/', {
    query: {
      start: 0,
      count,
      sort: SORT_POPULAR,
      filters: {
        released_only: true,
        type_filters: { include_games: true },
        ...(tagIds.length > 0 && { tagids_must_match: [{ tagids: tagIds }] }),
      },
    },
    context: context(cc),
    data_request: {
      include_assets: true,
      include_platforms: true,
      include_reviews: true,
      include_all_purchase_options: true,
      include_tag_count: 20,
      include_basic_info: true,
    },
  });
  const raw = await getJson<StoreItemsResponse>(url);
  return raw.response?.store_items ?? [];
}

/** Steam user review summary for one app, or null if it has none. */
export async function getReviewSummary(appId: number, cc: string): Promise<ReviewSummary | null> {
  const url = serviceUrl('IStoreBrowseService/GetItems/v1/', {
    ids: [{ appid: appId }],
    context: context(cc),
    data_request: { include_reviews: true },
  });
  const raw = await getJson<StoreItemsResponse>(url);
  const item = raw.response?.store_items?.[0];
  return item ? mapReviews(item) : null;
}
