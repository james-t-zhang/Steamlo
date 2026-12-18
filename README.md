# Steamlo

A Steam game ranking app. Instead of assigning scores by hand, you answer head-to-head questions ("Which do you prefer?") and Steamlo places each game in your personal ranking, scored from 0 to 100.

Built as a responsive web app (desktop and mobile) designed to be wrapped as a native iOS and Android app.

## Features

- **Trending games**: the home page shows Steam's weekly most-played games, with rank movement since last week and peak player counts.
- **Steam game lookup**: search the Steam store and view price, Steam review rating, genres, screenshots and more.
- **Accounts**: several ways in. Email and password (confirmed with an emailed code), a passwordless 6-digit email code, or continue with Google, Steam or Discord. Providers can be linked to one account from the Account page.
- **For You**: recommendations for each game you play. Steamlo players who rank that game in their top 10 have similar taste, so the games they most often share are recommended first; Steam's "More like this" fills the rest of each sliding row. Until you rank games, your most played Steam games are used. Rows with few close matches are topped up with popular games of that game's main genre (marked with the genre and a [?]), and a second section, **Discover**, suggests well-reviewed games from genres unlike the ones you mostly play. With no Steam library or rankings, For You shows **Rising now** instead: games gaining players fastest over the last day, with genre filters.
- **Library setup**: new accounts are offered to connect Steam and import their library. Rankings Setup filters played games by hours, last played, genre, play mode, Steam Deck and controller support, then ranks them one after another. Leaving midway offers to resume from the Rankings page.
- **Players**: look up any public Steam profile and its game library.
- **Game ranking**: drag a game to "I liked it", "It was okay" or "I disliked it", then answer a few head-to-head questions (or call two games about the same, which ties them). Scores run from 100 for your favorite to 0 for your least favorite, so they describe your taste, not the game's general reception. Each ranked game can have your review and hours played (from Steam when linked, or typed in).

## Roadmap

- [x] Project setup (npm workspaces, Vite, Express, TypeScript)
- [x] Steam API integration (store search, game details, player and library endpoints)
- [x] Game search page and game detail page
- [x] BST ranking algorithm
- [x] Database (Prisma + PostgreSQL)
- [x] Accounts: email + password with email verification, passwordless email codes, Google, Steam and Discord sign-in with account linking, Account page
- [x] Rankings page with comparison flow, reviews and hours played
- [x] Import your library from the linked Steam account (Rankings Setup)
- [x] Recommendations (For You): games loved by players with similar rankings, filled in from Steam's "More like this"
- [ ] Deployment
- [ ] iOS and Android builds (Capacitor)

## Tech Stack

| Layer | Tools |
| --- | --- |
| Client | React 19, Vite, React Router, TypeScript |
| Server | Node.js, Express 5, TypeScript (tsx in dev, esbuild for builds) |
| Database | PostgreSQL, Prisma 7 |
| Auth | Argon2id password hashing, server-side sessions, email codes via Nodemailer + Resend, Google Identity Services (OpenID Connect, verified with `jose`), Steam OpenID 2.0, Discord OAuth2 |
| Shared | `@steamlo/shared`: API types used by both client and server |
| Testing | Vitest, Supertest, Testing Library |
| Planned | Capacitor |

```
steamlo/
├── client/   React app (mobile-first, responsive)
├── server/   Express API: Steam integration, accounts, database
└── shared/   TypeScript types for the API contract
```

The client never calls Steam directly. The server keeps the API key secret, caches Steam responses, and normalizes Steam's loosely structured data into typed responses.

### How ranking works

People can't reliably say a game "is a 73", but they can say which of two games they like more. So a ranking is a binary search tree ordered by preference (`server/src/models/RankingTree.ts`), and placing a new game is a walk down it: each node asks "better or worse than this?" and the answer picks a subtree. That's binary search with the user as the comparison function, so placing a game among *n* takes about log₂ *n* questions (7 for 100 games).

- **Always balanced.** A tree grown by inserting games one at a time would degrade into a list (someone who ranks their favorites first would answer *n* questions, not log *n*). Only the ordered list is stored; the tree is rebuilt perfectly balanced from it on each request, which costs O(*n*) but keeps every walk at minimum depth. A sorted array with binary search would ask the same questions; the tree makes the structure of the questions explicit.
- **Stateless.** The client sends every answer so far with each step and the server replays them, so there's no half-finished state on the server. If the ranking changed in between (another tab), the replay doesn't match and the user is asked to start over instead of corrupting positions. The final insert re-checks inside a transaction.
- **Categories guide, they don't cap.** Liked, okay and disliked games sit in that order, and the tree is first built over the chosen category only, so fewer questions are needed. If the game beats the best of its category, it's compared with the worst game of the category above and keeps climbing if it wins (the same going down), so a hasty first impression is corrected by the comparisons instead of trapping the game.
- **Ties.** "About the same" stops the walk and places the game in the same tier. Scores are spread evenly across tiers from 100 to 0 and rounded, so tied games share a score.

### How accounts are secured

- **Passwords are hashed, not encrypted**, with Argon2id (the OWASP-recommended algorithm) at OWASP's baseline settings (19 MiB memory, 2 passes). Each hash has its own random salt; the plain password is never stored or logged.
- **Password rules follow NIST SP 800-63B**: 8 to 128 characters, passphrases welcome, no forced symbols.
- **Sessions** are random 256-bit tokens sent as `Authorization: Bearer <token>`. The database stores only their SHA-256 hash, so a leaked database can't be used to sign in. Sessions expire after 30 days and can be revoked; changing your password signs out your other devices.
- **New password accounts must confirm their email** with a code before they can sign in.
- **Email codes** are 6 random digits that expire after 10 minutes, work once, lock after 5 wrong guesses, and can be requested once per minute. Only a hash is stored.
- **No account enumeration**: a wrong password and an unknown email get the same error and take the same time, and requesting a code looks the same whether or not the account exists.
- **Rate limiting** caps sign-in, sign-up and code requests per IP.
- **Google sign-in asks only for `openid email profile`** (name, email, picture), with no access to Gmail, Drive or anything else. The server verifies the ID token's signature against Google's public keys and checks its issuer, audience and expiry. Returning users are matched by Google account ID; a Google-verified email links to an existing account instead of creating a duplicate.
- **Steam sign-in shares only a SteamID**: no email or password. The server confirms each response directly with Steam, and only accepts responses addressed to Steamlo's own callback page, so a Steam login made for another site can't be replayed here. Stale (over 5 minutes) and reused responses are rejected.
- **Discord sign-in asks only for `identify email`**: no servers, friends or messages. The client secret stays on the server, the access token is read once and then revoked, and an email is only used for linking if Discord has verified it.
- **Login CSRF protection**: Steam and Discord redirects carry a random `state` saved in the tab before leaving, so a sign-in response planted from elsewhere is ignored.
- **Account takeover protection**: if someone signs up with an email they don't own, the account stays unverified. When the real owner later signs in with an email code or Google, the unverified password is discarded.

## Getting Started

### Prerequisites

- Node.js 22.9 or newer
- PostgreSQL 14 or newer
- Optional: a Steam Web API key from <https://steamcommunity.com/dev/apikey> (use `localhost` as the domain). Search and game details work without one.

### Installation

```bash
npm install
cp server/.env.example server/.env   # then fill in DATABASE_URL and, optionally, STEAM_API_KEY
npm run db:deploy -w server          # create the database tables
```

Create the databases named in `DATABASE_URL` and `TEST_DATABASE_URL` first (e.g. `CREATE DATABASE steamlo;`).

### Running Locally

```bash
npm run dev
```

This starts the API on <http://localhost:3000> and the client on <http://localhost:5173>. In development, Vite proxies `/api` requests to the server.

Without `SMTP_URL`, sign-in codes are printed in the server terminal instead of being emailed. Without `GOOGLE_CLIENT_ID` or `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET`, that button is hidden. Steam sign-in needs no setup.

Other scripts (run from the repo root):

| Command | What it does |
| --- | --- |
| `npm test` | Run all tests |
| `npm run typecheck` | Type-check every workspace |
| `npm run lint` | Lint the client |
| `npm run build` | Production builds of server and client |
| `npm run db:migrate -w server` | Create a migration after editing `server/prisma/schema.prisma` |
| `npm run db:studio -w server` | Browse the database in Prisma Studio |

## API Reference

All errors use the shape `{ "error": { "code": string, "message": string } }`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Server status and whether a Steam API key is configured |
| GET | `/api/games/search?q=<name>&cc=<country>` | Search the Steam store. `cc` is optional (default `us`) and sets the currency. |
| GET 🔒 | `/api/rankings` | Your ranked games, best first, with scores, reviews and hours |
| POST 🔒 | `/api/rankings` | Body `{ appId, category: liked \| okay \| disliked, answers: [{ against, verdict: better \| worse \| same }], rerank? }`. Returns the next comparison (`status: compare`, with step and maximum steps) or, once placed, saves it (`201`, `status: ranked`). `409` if the ranking changed mid-way. |
| GET 🔒 | `/api/rankings/library` | Played games from the linked Steam library, with genres, play modes, Steam Deck and controller support for filtering. `409` if Steam isn't linked. |
| PATCH 🔒 | `/api/rankings/:appId` | Body `{ review?, hours? }`; `null` clears a field |
| GET 🔒 | `/api/recommendations?cc=<country>` | One row per game you played (top ranked, or most played on Steam), with community picks first, then Steam and genre fill-ins, plus Discover rows of contrasting genres |
| GET | `/api/games/browse?genres=<list>&cc=<country>` | Without genres, games gaining players fastest over a day (from Steamlo's hourly player counts; the weekly chart's climbers until a day of counts exists). With genres (up to 5), the most popular games in any of them. |
| GET | `/api/games/trending?cc=<country>` | Steam's weekly most-played games (official chart), games only, with rank change and peak players. Cached for an hour. |
| GET | `/api/games/:appId?cc=<country>` | Store details for one app |
| GET | `/api/players/:steamId` | Public profile summary. Requires `STEAM_API_KEY`. |
| GET | `/api/players/resolve?q=<id, profile URL or name>` | Resolve a Steam profile to its SteamID64. Requires `STEAM_API_KEY`. |
| GET | `/api/players/:steamId/games` | Owned games, most played first. Empty when the library is private. Requires `STEAM_API_KEY`. |

**Accounts.** Sign-in endpoints return `{ token, expiresAt, user }`. Endpoints marked 🔒 need `Authorization: Bearer <token>`.

| Method | Path | Body | Description |
| --- | --- | --- | --- |
| GET | `/api/auth/providers` | | Which third-party sign-in methods are configured |
| POST | `/api/auth/signup` | `{ email, password }` | Create an account; `202` and emails a verification code |
| POST | `/api/auth/signin` | `{ email, password }` | Sign in with a password; `202` with a new code if the email isn't verified yet |
| POST | `/api/auth/google` | `{ idToken }` | Sign in with a Google ID token |
| POST | `/api/auth/steam` | `{ params }` | Sign in with the `openid.*` parameters Steam redirected back with |
| POST | `/api/auth/discord` | `{ code, redirectUri }` | Sign in with a Discord authorization code |
| POST | `/api/auth/code` | `{ email }` | Email a 6-digit sign-in code |
| POST | `/api/auth/code/verify` | `{ email, code }` | Sign in with a code (creates the account if new, confirms a pending sign-up) |
| GET 🔒 | `/api/auth/me` | | The signed-in user |
| PATCH 🔒 | `/api/auth/me` | `{ onboardingDone?, rankSetupPending?, skipRankConfirmation? }` | Save onboarding and ranking preferences |
| POST 🔒 | `/api/auth/{google,steam,discord}/link` | same as sign-in | Link that provider to the signed-in account |
| PUT 🔒 | `/api/auth/password` | `{ newPassword, currentPassword? }` | Add or change the password |
| POST 🔒 | `/api/auth/signout` | | End this session |

Status codes: `400` invalid input, `401` not signed in or wrong credentials, `404` unknown app or user, `409` email already registered or provider account already linked, `429` rate limited, `502` Steam unavailable, `503` API key not configured.

## License

TBD
