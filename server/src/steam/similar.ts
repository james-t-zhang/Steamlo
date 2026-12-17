// Steam's "More like this" list for a game. Steam has no public API for it, so this reads the
// public store page (store.steampowered.com/recommended/morelike/app/<id>/) and pulls app ids
// from its markup. That markup is not a contract: parsing is defensive and an unexpected page
// just yields no results. Pages are cached for a day to keep requests to Steam rare.

import { HttpError, upstreamError } from '../lib/errors';
import { TtlCache } from '../lib/TtlCache';

const MORE_LIKE_URL = 'https://store.steampowered.com/recommended/morelike/app';
const TIMEOUT_MS = 8000;
const MAX_RESULTS = 40;

const similarCache = new TtlCache<number[]>(24 * 60 * 60_000, 2000);

export function clearSimilarCaches(): void {
  similarCache.clear();
}

/**
 * App ids from the page's "released" section, in Steam's order. Upcoming games are skipped:
 * they can't be played yet. Falls back to the whole page if the section can't be found.
 */
export function parseMoreLikeThis(html: string, appId: number): number[] {
  const start = html.indexOf('id="released"');
  let section = start >= 0 ? html.slice(start) : html;
  const end = section.indexOf('morelike_section_divider');
  if (start >= 0 && end >= 0) section = section.slice(0, end);

  const ids: number[] = [];
  for (const match of section.matchAll(/data-ds-appid="(\d{1,10})"/g)) {
    const id = Number(match[1]);
    if (id !== appId && !ids.includes(id)) ids.push(id);
    if (ids.length >= MAX_RESULTS) break;
  }
  return ids;
}

export async function getSimilarApps(appId: number): Promise<number[]> {
  return similarCache.getOrLoad(String(appId), async () => {
    let res: Response;
    try {
      res = await fetch(`${MORE_LIKE_URL}/${appId}/`, {
        headers: { Accept: 'text/html', 'User-Agent': 'Steamlo/0.1' },
        // Unknown apps redirect to the generic recommendations page: treat that as "none".
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw upstreamError('Could not reach the Steam store');
    }
    if (res.status === 429) throw new HttpError(429, 'rate_limited', 'Steam rate limit reached, try again shortly');
    if (res.status >= 300 && res.status < 400) return [];
    if (!res.ok) throw upstreamError(`Steam responded with HTTP ${res.status}`);
    return parseMoreLikeThis(await res.text(), appId);
  });
}
