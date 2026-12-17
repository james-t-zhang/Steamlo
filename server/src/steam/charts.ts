// Trending games from Steam's official "Most Played" chart (ISteamChartsService, no API key).
// The chart is a weekly rollup of the top 100 apps by peak concurrent players, refreshed daily.
// It only has app ids, so names, images, prices and reviews come from one batched GetItems call.

import type { TrendingGame, TrendingResponse } from '@steamlo/shared';
import { TtlCache } from '../lib/TtlCache';
import { getJson } from './http';
import { assetUrl, getStoreItems, mapStoreSearchItem } from './storeService';

const CHART_URL = 'https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/';
/** The chart changes once a day, so an hour is plenty fresh. */
const trendingCache = new TtlCache<TrendingResponse>(60 * 60_000, 50);

interface RawChartEntry {
  rank?: number;
  appid?: number;
  last_week_rank?: number;
  peak_in_game?: number;
}

interface RawChart {
  response?: { rollup_date?: number; ranks?: RawChartEntry[] };
}

export function clearChartCaches(): void {
  trendingCache.clear();
}

export async function getTrending(cc: string): Promise<TrendingResponse> {
  return trendingCache.getOrLoad(cc, async () => {
    const chart = await getJson<RawChart>(new URL(CHART_URL));
    const entries = (chart.response?.ranks ?? []).filter(
      (e): e is RawChartEntry & { appid: number; rank: number } => typeof e.appid === 'number' && typeof e.rank === 'number',
    );
    const rollup = chart.response?.rollup_date;
    const updatedAt = new Date(rollup ? rollup * 1000 : Date.now()).toISOString();
    if (entries.length === 0) return { updatedAt, games: [] };

    const items = await getStoreItems(
      entries.map((e) => e.appid),
      cc,
    );
    const games: TrendingGame[] = [];
    for (const entry of entries.sort((a, b) => a.rank - b.rank)) {
      const item = items.get(entry.appid);
      // Drops software (Wallpaper Engine, OBS), tools and apps not sold in this region.
      const game = item && mapStoreSearchItem(item);
      if (!item || !game) continue;
      games.push({
        ...game,
        rank: games.length + 1,
        // Compared on Steam's own ranks, so non-games in between don't skew the movement.
        rankChange: entry.last_week_rank ? entry.last_week_rank - entry.rank : null,
        peakPlayers: entry.peak_in_game ?? 0,
        headerImageUrl: assetUrl(item, item.assets?.header),
      });
    }
    return { updatedAt, games };
  });
}
