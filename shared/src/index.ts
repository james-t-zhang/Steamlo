// API contract between server and client. Keep this file type-only:
// nothing here may emit runtime code, so both sides can `import type` it freely.

export interface Platforms {
  windows: boolean;
  mac: boolean;
  linux: boolean;
}

/** A single result from the Steam store search. */
export interface GameSearchResult {
  appId: number;
  name: string;
  imageUrl: string;
  /** Formatted price, e.g. "$24.99". Null when Steam lists no price (free or unreleased). */
  price: string | null;
  metascore: number | null;
  platforms: Platforms;
}

export interface GameSearchResponse {
  query: string;
  results: GameSearchResult[];
}

export interface Screenshot {
  thumbnailUrl: string;
  fullUrl: string;
}

export interface GamePrice {
  /** Formatted final price, e.g. "$24.99". */
  final: string;
  /** Formatted pre-discount price, present only during a discount. */
  initial: string | null;
  discountPercent: number;
  currency: string;
}

/** Full details for a single Steam app. */
export interface GameDetails {
  appId: number;
  name: string;
  /** Steam app type: "game", "dlc", "demo", ... */
  type: string;
  shortDescription: string;
  headerImageUrl: string;
  storeUrl: string;
  isFree: boolean;
  price: GamePrice | null;
  releaseDate: string | null;
  comingSoon: boolean;
  developers: string[];
  publishers: string[];
  genres: string[];
  categories: string[];
  platforms: Platforms;
  metacritic: { score: number; url: string } | null;
  /** Total Steam user recommendations, when Steam reports it. */
  recommendations: number | null;
  screenshots: Screenshot[];
}

export interface PlayerSummary {
  steamId: string;
  personaName: string;
  profileUrl: string;
  avatarUrl: string;
  /** False when the profile is private or friends-only. */
  isPublic: boolean;
}

export interface OwnedGame {
  appId: number;
  name: string;
  playtimeMinutes: number;
  iconUrl: string | null;
  /** Unix seconds, or null when Steam doesn't report it. */
  lastPlayed: number | null;
}

export interface OwnedGamesResponse {
  steamId: string;
  gameCount: number;
  games: OwnedGame[];
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
