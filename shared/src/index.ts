// API contract between server and client. Keep this file type-only:
// nothing here may emit runtime code, so both sides can `import type` it freely.

export interface Platforms {
  windows: boolean;
  mac: boolean;
  linux: boolean;
}

/** Steam user review summary, e.g. "Overwhelmingly Positive", 96% of 513,965. */
export interface ReviewSummary {
  label: string;
  percentPositive: number;
  count: number;
}

/** A single result from the Steam store search. */
export interface GameSearchResult {
  appId: number;
  name: string;
  imageUrl: string;
  /** Formatted price, e.g. "$24.99" or "Free to Play". Null when Steam lists no price (e.g. unreleased). */
  price: string | null;
  reviews: ReviewSummary | null;
  platforms: Platforms;
}

export interface GameSearchResponse {
  query: string;
  results: GameSearchResult[];
}

/** A game on Steam's weekly most-played chart. */
export interface TrendingGame extends GameSearchResult {
  /** Position among games on the chart (apps like Wallpaper Engine are left out). */
  rank: number;
  /** Places climbed since last week on Steam's chart (negative means it fell). Null if new this week. */
  rankChange: number | null;
  /** Most players in game at once during the week. */
  peakPlayers: number;
  headerImageUrl: string;
}

export interface TrendingResponse {
  /** When Steam last updated the chart (ISO 8601). */
  updatedAt: string;
  games: TrendingGame[];
}

// ---------- Recommendations ----------

/** Where a recommendation came from: Steamlo players with similar taste, or Steam's "More like this". */
export type RecommendationSource = 'community' | 'steam';

export interface RecommendedGame extends GameSearchResult {
  headerImageUrl: string;
  source: RecommendationSource;
  /** For community picks: how many similar players rank it near the top. Null for Steam picks. */
  fans: number | null;
}

/** "You played X => consider ..." */
export interface RecommendationRow {
  game: { appId: number; name: string; imageUrl: string };
  recommendations: RecommendedGame[];
}

export interface RecommendationsResponse {
  /** What "games you played" were taken from. Null when there was nothing to go on. */
  basedOn: 'rankings' | 'library' | null;
  rows: RecommendationRow[];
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
  /** Steam user review summary. Null when unavailable. */
  reviews: ReviewSummary | null;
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

export interface ResolvedProfile {
  steamId: string;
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

// ---------- Accounts ----------

/** Third-party sign-in providers. */
export type OAuthProvider = 'google' | 'steam' | 'discord';

export interface AuthUser {
  id: string;
  /** Null for accounts created through Steam, which shares no email. */
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  /** Steam persona or Discord display name. */
  displayName: string | null;
  avatarUrl: string | null;
  /** False for accounts that sign in only with email codes or a provider. */
  hasPassword: boolean;
  hasGoogle: boolean;
  hasSteam: boolean;
  hasDiscord: boolean;
  /** The linked Steam account (SteamID64), used to load the user's library. */
  steamId: string | null;
  emailVerified: boolean;
  createdAt: string;
}

/** Which sign-in methods the server has configured. */
export interface AuthProviders {
  google: { clientId: string } | null;
  /** Steam OpenID needs no client registration, so it is always available. */
  steam: boolean;
  discord: { clientId: string } | null;
}

/**
 * Creating a password account, or signing in to one whose email isn't confirmed yet,
 * emails a code instead of signing in. Finish with POST /api/auth/code/verify.
 */
export interface VerificationRequired {
  verificationRequired: true;
  email: string;
}

export interface GoogleSignInRequest {
  /** The ID token (JWT credential) from Google's Sign in with Google button. */
  idToken: string;
}

export interface SteamSignInRequest {
  /** The openid.* query parameters Steam appended to the return URL. */
  params: Record<string, string>;
}

export interface DiscordSignInRequest {
  /** The authorization code Discord appended to the redirect URI. */
  code: string;
  /** Must match the redirect_uri sent to Discord's authorize page. */
  redirectUri: string;
}

/** Body of POST /api/auth/:provider and /api/auth/:provider/link. */
export interface OAuthRequestBodies {
  google: GoogleSignInRequest;
  steam: SteamSignInRequest;
  discord: DiscordSignInRequest;
}

/** Returned by every successful sign-in. Send the token as `Authorization: Bearer <token>`. */
export interface AuthSession {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface SignUpRequest {
  email: string;
  password: string;
}

export type SignInRequest = SignUpRequest;

export interface EmailCodeRequest {
  email: string;
}

export interface EmailCodeVerifyRequest {
  email: string;
  code: string;
}

export interface SetPasswordRequest {
  /** Required when the account already has a password. */
  currentPassword?: string;
  newPassword: string;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
