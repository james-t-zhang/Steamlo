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

export interface AuthUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
  /** False for accounts that sign in only with email codes or Google. */
  hasPassword: boolean;
  hasGoogle: boolean;
  emailVerified: boolean;
  createdAt: string;
}

/** Which sign-in methods the server has configured. */
export interface AuthProviders {
  google: { clientId: string } | null;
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
