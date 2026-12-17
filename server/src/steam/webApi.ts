// Steam Web API (api.steampowered.com). Requires STEAM_API_KEY.
// Format: https://api.steampowered.com/<interface>/<method>/v<version>/?key=...&format=json

import type { OwnedGame, OwnedGamesResponse, PlayerSummary } from '@steamlo/shared';
import { config } from '../config';
import { badRequest, notConfigured, notFound } from '../lib/errors';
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
  vanityCache.clear();
  ownedGamesCache.clear();
}

/** A SteamID64 is a 17-digit number starting with 7656119. */
export function isSteamId64(value: string): boolean {
  return /^7656119\d{10}$/.test(value);
}

export type ProfileRef = { kind: 'steamId'; steamId: string } | { kind: 'vanity'; name: string };

/**
 * Interprets what a user typed to identify a Steam profile:
 * a SteamID64, a steamcommunity.com/profiles/<id> or /id/<name> URL, or a bare custom URL name.
 * Returns null when it can't be any of those.
 */
export function parseProfileRef(input: string): ProfileRef | null {
  const value = input.trim();
  if (isSteamId64(value)) return { kind: 'steamId', steamId: value };

  const url = value.match(/^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(profiles|id)\/([^/?#]+)\/?(?:[?#].*)?$/i);
  if (url) {
    const type = url[1]!;
    const part = url[2]!;
    if (type.toLowerCase() === 'profiles') {
      return isSteamId64(part) ? { kind: 'steamId', steamId: part } : null;
    }
    return /^[\w-]{2,32}$/.test(part) ? { kind: 'vanity', name: part } : null;
  }

  return /^[\w-]{2,32}$/.test(value) ? { kind: 'vanity', name: value } : null;
}

const VANITY_SUCCESS = 1;
const vanityCache = new TtlCache<string>(60 * 60_000);

/** Resolves a custom profile URL name (steamcommunity.com/id/<name>) to a SteamID64. */
export async function resolveVanityUrl(name: string): Promise<string> {
  return vanityCache.getOrLoad(name.toLowerCase(), async () => {
    const url = webApiUrl('ISteamUser/ResolveVanityURL/v1/', { vanityurl: name });
    const raw = await getJson<{ response?: { success?: number; steamid?: string } }>(url);
    const steamId = raw.response?.steamid;
    if (raw.response?.success !== VANITY_SUCCESS || !steamId) {
      throw notFound(`No Steam profile is named "${name}". Check the spelling, or paste the full profile link.`);
    }
    return steamId;
  });
}

/** Turns any supported profile reference into a SteamID64. */
export async function resolveSteamId(input: string): Promise<string> {
  const ref = parseProfileRef(input);
  if (!ref) throw badRequest('Paste a Steam profile link, a custom profile name, or a 17-digit SteamID.');
  return ref.kind === 'steamId' ? ref.steamId : resolveVanityUrl(ref.name);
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
    if (!player?.steamid) throw notFound(`No Steam user has the ID ${steamId}. Check the number, or paste the profile link instead.`);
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
