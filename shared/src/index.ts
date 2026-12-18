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

// ---------- Rankings ----------

/**
 * The user's first impression of a game. It decides where comparisons start, not the score:
 * a game that beats the best games of its category keeps climbing into the next one up.
 */
export type RankCategory = 'liked' | 'okay' | 'disliked';

/** How the game being ranked compares with another: better, worse, or about the same (a tie). */
export type RankVerdict = 'better' | 'worse' | 'same';

/** One answered head-to-head question: how the new game compares with `against`. */
export interface RankAnswer {
  against: number;
  verdict: RankVerdict;
}

export interface RankGameRef {
  appId: number;
  name: string;
  /** Wide header image (460x215), or '' if Steam has none. */
  imageUrl: string;
  /** Hours played, from the linked Steam library or typed in by the user. */
  hours: number | null;
}

/** Where a ranked game's hours come from: the linked Steam library, or typed in by the user. */
export type HoursSource = 'steam' | 'user';

export interface RankedGame extends RankGameRef {
  /** 1 is the favorite. Tied games have consecutive positions and the same score. */
  position: number;
  /** 0 to 100, relative to the user's other ranked games. Ties share a score. */
  score: number;
  /** Where it ended up: decides the color of its score. */
  category: RankCategory;
  review: string | null;
  hoursSource: HoursSource | null;
}

export interface RankingsResponse {
  rankings: RankedGame[];
  /** Whether hours come from a linked Steam account (when the game is in that library). */
  steamLinked: boolean;
}

/** POST /api/rankings: the game to rank and every comparison answered so far. */
export interface RankRequest {
  appId: number;
  category: RankCategory;
  answers: RankAnswer[];
  /** Place an already ranked game again. Its review and hours are kept. */
  rerank?: boolean;
}

export type RankResponse =
  | {
      status: 'compare';
      game: RankGameRef;
      /** The next game to compare with. */
      against: RankGameRef;
      /** This comparison's number, starting at 1. */
      step: number;
    }
  | { status: 'ranked'; ranking: RankedGame };

/** A played game from the linked Steam library, with what the setup filters need. */
export interface LibraryGame {
  appId: number;
  name: string;
  imageUrl: string;
  hours: number;
  /** ISO date of the last session, or null if Steam doesn't say. */
  lastPlayed: string | null;
  price: string | null;
  /** Genre names from the game's top Steam tags, e.g. "RPG". */
  genres: string[];
  playModes: PlayMode[];
  steamDeck: 'verified' | 'playable' | null;
  fullController: boolean;
  /** Already in the user's rankings. */
  ranked: boolean;
}

export type PlayMode = 'single' | 'multi' | 'coop';

export interface LibraryResponse {
  /** Steam hides the library (or its playtimes) unless the profile's game details are public. */
  private: boolean;
  /** Played games only, most played first. */
  games: LibraryGame[];
  /** Genres present in `games`, most common first. */
  genres: string[];
}

/** PATCH /api/rankings/:appId. Null clears a field; omitted fields are unchanged. */
export interface UpdateRankingRequest {
  review?: string | null;
  hours?: number | null;
}

// ---------- Recommendations ----------

/** Steam tags that work as genres: the genre filter chips, and what genre suggestions are made from. */
export type Genre =
  | 'Action'
  | 'Adventure'
  | 'RPG'
  | 'Strategy'
  | 'Simulation'
  | 'Casual'
  | 'Puzzle'
  | 'Platformer'
  | 'Shooter'
  | 'Roguelike'
  | 'Survival'
  | 'Horror'
  | 'Open World'
  | 'Sandbox'
  | 'Racing'
  | 'Sports'
  | 'Fighting'
  | 'Card Game'
  | 'Visual Novel'
  | 'Rhythm'
  | 'Metroidvania'
  | 'MMORPG'
  | 'Tower Defense'
  | 'Indie';

/**
 * Where a recommendation came from: Steamlo players with similar taste, Steam's "More like this",
 * or popular games sharing a genre (when there's too little to go on for the others).
 */
export type RecommendationSource = 'community' | 'steam' | 'genre';

export interface RecommendedGame extends GameSearchResult {
  headerImageUrl: string;
  source: RecommendationSource;
  /** For community picks: how many similar players rank it near the top. Null otherwise. */
  fans: number | null;
}

/** "Because you play X: consider ..." */
export interface RecommendationRow {
  game: { appId: number; name: string; imageUrl: string };
  /** Set when the row is (partly) filled by genre because the game had few close matches. */
  genre: Genre | null;
  recommendations: RecommendedGame[];
}

/** "Discover": a genre unlike the ones the user mostly plays. */
export interface DiscoverRow {
  genre: Genre;
  /** The user's most played genre that this one contrasts with. */
  insteadOf: Genre;
  games: RecommendedGame[];
}

export interface RecommendationsResponse {
  /** What "games you played" were taken from. Null when there was nothing to go on. */
  basedOn: 'rankings' | 'library' | null;
  rows: RecommendationRow[];
  discover: DiscoverRow[];
}

/** A game drawing noticeably more players than it did a day earlier. */
export interface RisingGame extends GameSearchResult {
  headerImageUrl: string;
  /** Players in game at the latest count, or the week's peak for chart-based results. Null by genre. */
  players: number | null;
  /** Players now relative to a day ago, e.g. 2.5 for +150%. Null for chart-based results. */
  growth: number | null;
}

export interface BrowseResponse {
  /**
   * rising: games gaining players fastest, from Steamlo's hourly player counts.
   * chart: until there's a day of counts, the biggest climbers on Steam's weekly most-played chart.
   * genre: popular games in the chosen genres.
   */
  mode: 'rising' | 'chart' | 'genre';
  updatedAt: string;
  games: RisingGame[];
  /** Every genre that can be filtered by. */
  genres: Genre[];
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
  /** False until the new-account prompts (connect Steam, import library) are answered. */
  onboardingDone: boolean;
  /** Library ranking was started and not finished: the Rankings page offers to resume. */
  rankSetupPending: boolean;
  /** Skip the score screen after each game and go straight to the next. */
  skipRankConfirmation: boolean;
}

/** PATCH /api/auth/me. Omitted fields are unchanged. */
export interface UpdatePreferencesRequest {
  onboardingDone?: boolean;
  rankSetupPending?: boolean;
  skipRankConfirmation?: boolean;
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
