# Steamlo

A Steam game ranking app. Instead of assigning scores by hand, you answer head-to-head questions ("Which do you prefer?") and Steamlo places each game in your personal ranking, scored from 0.0 to 10.0.

Built as a responsive web app (desktop and mobile) designed to be wrapped as a native iOS and Android app.

## Features

- **Steam game lookup**: search the Steam store and view price, genres, Metacritic score, screenshots and more.
- [WIP] **Game ranking**: rank your games with comparisons; scores are derived from rank position.
- [WIP] **Steam login**: sign in through Steam to save rankings and import your library.

## Roadmap

- [x] Project setup (npm workspaces, Vite, Express, TypeScript)
- [x] Steam API integration (store search, game details, player and library endpoints)
- [x] Game search page and game detail page
- [ ] BST ranking algorithm
- [ ] Database (Prisma)
- [ ] Rankings page with comparison flow
- [ ] Steam OpenID auth
- [ ] Account/settings page
- [ ] Deployment
- [ ] iOS and Android builds (Capacitor)

## Tech Stack

| Layer | Tools |
| --- | --- |
| Client | React 19, Vite, React Router, TypeScript |
| Server | Node.js, Express 5, TypeScript (tsx in dev, esbuild for builds) |
| Shared | `@steamlo/shared`: API types used by both client and server |
| Testing | Vitest, Supertest |
| Planned | Prisma, Steam OpenID, Capacitor |

```
steamlo/
├── client/   React app (mobile-first, responsive)
├── server/   Express API that talks to Steam
└── shared/   TypeScript types for the API contract
```

The client never calls Steam directly. The server keeps the API key secret, caches Steam responses, and normalizes Steam's loosely structured data into typed responses.

## Getting Started

### Prerequisites

- Node.js 22.9 or newer
- Optional: a Steam Web API key from <https://steamcommunity.com/dev/apikey> (use `localhost` as the domain). Search and game details work without one.

### Installation

```bash
npm install
cp server/.env.example server/.env   # then fill in STEAM_API_KEY if you have one
```

### Running Locally

```bash
npm run dev
```

This starts the API on <http://localhost:3000> and the client on <http://localhost:5173>. In development, Vite proxies `/api` requests to the server.

Other scripts (run from the repo root):

| Command | What it does |
| --- | --- |
| `npm test` | Run all tests |
| `npm run typecheck` | Type-check every workspace |
| `npm run lint` | Lint the client |
| `npm run build` | Production builds of server and client |

## API Reference

All errors use the shape `{ "error": { "code": string, "message": string } }`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/health` | Server status and whether a Steam API key is configured |
| GET | `/api/games/search?q=<name>&cc=<country>` | Search the Steam store. `cc` is optional (default `us`) and sets the currency. |
| GET | `/api/games/:appId?cc=<country>` | Store details for one app |
| GET | `/api/players/:steamId` | Public profile summary. Requires `STEAM_API_KEY`. |
| GET | `/api/players/:steamId/games` | Owned games, most played first. Empty when the library is private. Requires `STEAM_API_KEY`. |

Status codes: `400` invalid input, `404` unknown app or user, `429` Steam rate limit, `502` Steam unavailable, `503` API key not configured.

## License

TBD
