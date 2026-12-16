// Steam Web API (api.steampowered.com). Requires STEAM_API_KEY.
// Format: https://api.steampowered.com/<interface>/<method>/v<version>/?key=...&format=json

import type { OwnedGame, OwnedGamesResponse, PlayerSummary } from '@steamlo/shared';
import { config } from '../config';
import { notConfigured, notFound } from '../lib/errors';
import { TtlCache } from '../lib/TtlCache';
import { getJson } from './http';

const WEB_API = 'https://api.steampowered.com';
/** communityvisibilitystate value Steam uses for a public profile. */
const VISIBILITY_PUBLIC = 3;

interface RawPlayer {
  steamid?: string;
  personaname?: string;
  profileurl?: string;
  avatarfull?: string;
  communityvisibilitystate?: number;
}

interface RawOwnedGame {
  appid?: number;
  name?: string;
  playtime_forever?: number;
  img_icon_url?: string;
  rtime_last_played?: number;
}

const playerCache = new TtlCache<PlayerSummary>(10 * 60_000);
const ownedGamesCache = new TtlCache<OwnedGamesResponse>(5 * 60_000);

export function clearWebApiCaches(): void {
  playerCache.clear();
  ownedGamesCache.clear();
}

/** A SteamID64 is a 17-digit number starting with 7656119. */
export function isSteamId64(value: string): boolean {
  return /^7656119\d{10}$/.test(value);
}

function webApiUrl(path: string, params: Record<string, string>): URL {
  if (!config.steamApiKey) {
    throw notConfigured('STEAM_API_KEY is not set on the server');
  }
  const url = new URL(`${WEB_API}/${path}`);
  url.search = new URLSearchParams({ key: config.steamApiKey, format: 'json', ...params }).toString();
  return url;
}

export async function getPlayerSummary(steamId: string): Promise<PlayerSummary> {
  return playerCache.getOrLoad(steamId, async () => {
    const url = webApiUrl('ISteamUser/GetPlayerSummaries/v2/', { steamids: steamId });
    const raw = await getJson<{ response?: { players?: RawPlayer[] } }>(url);
    const player = raw.response?.players?.[0];
    if (!player?.steamid) throw notFound(`No Steam user with id ${steamId}`);
    return {
      steamId: player.steamid,
      personaName: player.personaname ?? '',
      profileUrl: player.profileurl ?? `https://steamcommunity.com/profiles/${steamId}`,
      avatarUrl: player.avatarfull ?? '',
      isPublic: player.communityvisibilitystate === VISIBILITY_PUBLIC,
    };
  });
}

/**
 * Lists a user's owned games, most played first.
 * Steam returns an empty response (not an error) when the library is private,
 * so that case comes back as gameCount 0.
 */
export async function getOwnedGames(steamId: string): Promise<OwnedGamesResponse> {
  return ownedGamesCache.getOrLoad(steamId, async () => {
    const url = webApiUrl('IPlayerService/GetOwnedGames/v1/', {
      steamid: steamId,
      include_appinfo: '1',
      include_played_free_games: '1',
    });
    const raw = await getJson<{ response?: { game_count?: number; games?: RawOwnedGame[] } }>(url);
    const games: OwnedGame[] = (raw.response?.games ?? [])
      .filter((g): g is RawOwnedGame & { appid: number } => typeof g.appid === 'number')
      .map((g) => ({
        appId: g.appid,
        name: g.name ?? `App ${g.appid}`,
        playtimeMinutes: g.playtime_forever ?? 0,
        iconUrl: g.img_icon_url
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
          : null,
        lastPlayed: g.rtime_last_played || null,
      }))
      .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
    return { steamId, gameCount: raw.response?.game_count ?? games.length, games };
  });
}
