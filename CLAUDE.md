# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

Telegram bot that downloads TikTok videos **without watermarks**. A user sends a
TikTok link to the bot; the bot validates the URL, calls the public
[tikwm](https://www.tikwm.com) API to resolve a direct (watermark-free) media
URL, and replies with the video.

The bot runs in **long-polling mode** (via `nestjs-telegraf`), and also exposes a
small HTTP server (default port `3000`) that serves a health-check endpoint —
useful for container/PaaS health probes (e.g. Koyeb).

User-facing bot messages are in **Russian**. Keep that convention when editing
bot replies.

## Tech stack

- **Language:** TypeScript (CommonJS, target ES2021)
- **Framework:** [NestJS](https://nestjs.com) v11
- **Telegram:** `telegraf` v4 via `nestjs-telegraf`
- **HTTP client:** `axios`
- **Config validation:** `zod` (note: `class-validator`/`class-transformer` are
  installed but config validation uses zod)
- **Lint/format:** ESLint (flat config) + Prettier
- **Runtime:** Node.js >= 18

## Project structure

```
src/
├── main.ts                      # Bootstrap: creates Nest app, starts HTTP listener
├── app.module.ts                # Root module: ConfigModule + TelegrafModule wiring
├── app.controller.ts            # GET / health-check endpoint ("Bot is running")
├── app.controller.spec.ts       # Unit test
├── config/
│   ├── configuration.ts         # Maps env vars -> typed config object
│   ├── configuration.spec.ts    # Config-wiring tests (boots ConfigModule)
│   └── validation.ts            # zod schema + validate() for env vars
├── handlers/
│   ├── bot.update.ts            # Telegraf update handler: /start, /help, text msgs
│   └── bot.update.spec.ts       # Unit tests (mocked ctx + service)
├── services/
│   ├── tiktok.service.ts        # Calls tikwm API, resolves direct video URL
│   └── tiktok.service.spec.ts   # Unit tests (axios mocked)
└── utils/
    ├── validation.ts            # isValidTiktokUrl() URL/domain validation
    └── validation.spec.ts       # Unit tests
```

Tests live next to the code they cover as `*.spec.ts` (Jest convention).

### How it fits together

- `main.ts` boots the Nest app and calls `app.listen(PORT)`. The Telegraf bot
  starts automatically via `TelegrafModule` (long polling).
- `app.module.ts` registers `ConfigModule` (global, loads `configuration` and
  runs zod `validate`) and `TelegrafModule.forRootAsync` (reads the token via
  `configService.getOrThrow('botToken')`). Providers: `BotUpdate` (handler) and
  `TiktokService`. `main.ts` also calls `app.enableShutdownHooks()` so SIGTERM/
  SIGINT stop long polling gracefully (avoids a 409 getUpdates conflict on
  redeploy).
- `bot.update.ts` is decorated with `@Update()`. `@Start()`/`@Help()` handle
  commands (replies wrapped in try/catch). `@On('text')` extracts a TikTok URL
  from the message text or Telegram entities, applies a per-user in-flight guard,
  shows a "downloading" status (refreshed on an interval), calls
  `TiktokService.resolveVideo()`, then replies with `ctx.replyWithVideo()` or a
  tailored error message.
- `tiktok.service.ts` POSTs **form-encoded** (`URLSearchParams`) `url` to
  `https://www.tikwm.com/api/` with a 7s timeout and up to 2 retries with backoff
  on transient failures (timeout/network/5xx/429). It returns a discriminated
  union `{ status: 'ok'; url } | { status: 'error'; reason }` (it never throws for
  expected failures): an error unless `code === 0` and `data.play` is present; it
  also rejects oversized videos (`data.size` > ~20 MB → `TOO_LARGE`) and
  non-http(s) resolved URLs, otherwise prefixes the tikwm host if `play` is a
  relative path. It guards the response body: a non-JSON / HTML reply (e.g. a
  Cloudflare challenge — `typeof data !== 'object'` or no numeric `code`) is
  treated as `SERVICE_UNAVAILABLE`, **not** `NOT_FOUND` (so users aren't told a
  live video was "deleted"); only the response shape/content-type is logged,
  never the body. The handler maps each `reason`
  (`RATE_LIMITED`/`TIMEOUT`/`NETWORK`/`TOO_LARGE`/`SERVICE_UNAVAILABLE`/`NOT_FOUND`/`UNKNOWN`)
  to a user-facing Russian message.
- `circuit-breaker.ts` is a hand-rolled, dependency-free `CircuitBreaker`
  (CLOSED/OPEN/HALF_OPEN) held as a per-instance field of `TiktokService`
  (in-memory is correct under the single-replica mandate). `resolveVideo` wraps
  the whole request path (including `requestWithRetry`) and classifies the
  outcome **by source, not by reason**: a thrown transport error
  (timeout/network/5xx/429) or a non-JSON body counts as an infrastructure
  failure; a well-formed JSON answer is a success even if it is an
  application-level `NOT_FOUND`/`RATE_LIMITED`/`TOO_LARGE`. After 5 consecutive
  infrastructure failures the breaker trips OPEN for a 30s cooldown, during which
  `resolveVideo` short-circuits to `SERVICE_UNAVAILABLE` **without calling axios**
  (so a tikwm outage no longer costs every user 7s × 3). After the cooldown a
  single HALF_OPEN probe is admitted; success → CLOSED, failure → OPEN again. The
  OPEN→HALF_OPEN transition is computed lazily from `Date.now()` (no scheduled
  timer), which keeps it deterministic under Jest fake timers.

## Commands

```bash
npm install          # install dependencies
npm run start:dev    # run in watch mode (development)
npm run start        # run once
npm run build        # compile to dist/ (nest build; prebuild cleans dist)
npm run start:prod   # run compiled output: node dist/main
npm run lint         # ESLint with --fix over {src,apps,libs,test}/**/*.ts
npm test             # run Jest (ts-jest) over src/**/*.spec.ts
npm run test:watch   # Jest in watch mode
npm run test:cov     # Jest with coverage -> coverage/
```

Run a single test file or test case:

```bash
npx jest src/utils/validation.spec.ts      # one file (path or substring)
npx jest validation                        # all files whose path matches "validation"
npx jest -t "accepts the apex domain"      # one test by name (-t = name pattern)
```

Jest config is in `jest.config.js`: `ts-jest` preset, `rootDir: src`, tests
matched by `.*\.spec\.ts$`. There is **no CI test gate** — run `npm test`
locally before committing.

## Configuration

Copy `.env.example` to `.env`:

```env
BOT_TOKEN=your_telegram_bot_token_here   # required; get one from @BotFather
NODE_ENV=development                     # development | production | test
PORT=3000                                # optional, defaults to 3000
```

Env vars are validated at startup by the zod schema in `src/config/validation.ts`.
A missing/empty `BOT_TOKEN` will fail validation and crash boot — this is
intentional. When adding a new env var:

1. Add it to `src/config/validation.ts` (zod schema).
2. Expose it via `src/config/configuration.ts`.
3. Document it in `.env.example`.

## Docker / deployment

- `Dockerfile` — multi-stage build (Node 22 Alpine): build stage runs
  `npm ci && npm run build`; production stage runs `npm ci --omit=dev` and
  `CMD ["node", "dist/main"]` (node as PID 1 so it receives SIGTERM). Exposes
  port `3000`.
- `docker-compose.yml` — builds the image, maps `${PORT:-3000}:${PORT:-3000}`,
  loads `.env`, `init: true`, `restart: unless-stopped`.
- The project is set up for **Koyeb** deployment; the HTTP health-check endpoint
  exists primarily for platform health probes.
- **Kubernetes (Helm):** `deploy/helm/tiktok-bot` is a Helm chart. The
  one-command wrappers `deploy/deploy.sh` / `deploy/deploy.ps1` (or `make deploy`)
  build the image, auto-detect the local cluster
  (docker-desktop/minikube/kind/k3d), load the image, and run
  `helm upgrade --install` — no registry needed. The Deployment is pinned to
  **`replicas: 1` with a `Recreate` strategy**: a long-polling bot must run a
  single instance or Telegram returns a 409 `getUpdates` conflict, so do not
  scale it up or add an HPA. `BOT_TOKEN` is injected via a Kubernetes `Secret`.
  See `deploy/README.md`.

- **pm2 (bare-metal/VPS):** `ecosystem.config.js` runs the built `dist/main.js`
  as app `tiktok-bot`. Same single-instance constraint as the Helm chart:
  **1 instance, `fork` mode** — never switch to `cluster` mode or raise
  `instances`, or Telegram returns a 409 `getUpdates` conflict.
  `kill_timeout: 10000` gives the Nest shutdown hooks time to stop long
  polling. `.env` is picked up from the project root (`cwd: __dirname`); the
  config sets `NODE_ENV=production`, which wins over the value in `.env`
  (dotenv never overrides existing env vars). pm2 itself is expected to be
  installed globally (`npm i -g pm2`) — it is deliberately **not** a project
  dependency (it would bloat the Docker build stage). Resurrect footgun: after
  `pm2 startup` + `pm2 save`, `pm2 stop` does NOT survive a reboot — the boot
  script's `pm2 resurrect` restarts every app in the saved dump regardless of
  its stopped status, which re-creates the 409 conflict if the bot moved to
  Docker/k8s. Removing it for good takes `npm run delete:pm2` followed by
  `pm2 save --force` (plain `pm2 save` refuses to save an empty list).

```bash
docker compose up --build      # build and run locally via Docker (compose)
./deploy/deploy.sh             # one-command local Kubernetes deploy (Helm)
npm run build && npm run start:pm2   # run under pm2 (requires global pm2)
npm run stop:pm2               # stop the pm2-managed bot
```

## Conventions

- **Code style:** single quotes, trailing commas (`.prettierrc`). Run
  `npm run lint` before committing.
- **TypeScript:** strict null checks are **off** (`tsconfig.json`), and
  `@typescript-eslint/no-explicit-any` is disabled — `any` is tolerated but
  prefer precise types in new code.
- **NestJS idioms:** use dependency injection (constructor injection), `@Injectable()`
  services, and the `nestjs-telegraf` decorators (`@Update`, `@Start`, `@Help`,
  `@On`, `@Ctx`, `@Message`) for bot logic. Keep API/network logic in services,
  not in the update handler.
- **Error handling:** services should log via Nest `Logger` and return a typed
  result (a discriminated union, e.g. `{ status: 'ok' | 'error', ... }`, or a
  sentinel) rather than throwing for expected failures; the handler maps that to a
  user-facing Russian message.
- **TikTok URL validation:** `isValidTiktokUrl()` parses the URL with `new URL()`,
  requires an `http:`/`https:` protocol, and accepts the apex domain `tiktok.com`
  or **any** subdomain (`host.endsWith('.tiktok.com')`) — so `vm.`, `vt.`, `m.`,
  etc. all pass without a hardcoded list. This deliberately rejects look-alikes
  like `tiktok.com.evil.com` and `faketiktok.com`; keep that guarantee (and its
  test cases in `validation.spec.ts`) intact when changing the check.

## Git workflow

- Default branch: `main`. Changes land via pull requests (see commit history —
  features are developed on `feat/*` branches and merged via PRs).
- Commit messages follow Conventional Commits (`feat:`, etc.).
- Do **not** open a PR unless explicitly requested.

## Notes & gotchas

- The `README.md` contains an **older/aspirational architecture spec** (it
  references `src/bot.ts`, `src/config.ts`, and `joi`). The actual
  implementation is the NestJS structure documented above and uses **zod**, not
  joi. Trust this file (`CLAUDE.md`) and the source over the README for
  structure.
- The bot relies on the **third-party public tikwm API**, which may rate-limit or
  change its response shape. The parsing in `tiktok.service.ts` expects
  `response.data.code === 0` and `response.data.data.play`.
- Unit tests (Jest) cover `TiktokService` (axios mocked), `BotUpdate` (mocked
  ctx + service), `isValidTiktokUrl`, and config wiring. A GitHub Actions
  workflow (`.github/workflows/ci.yml`) runs `npm ci`, `lint:check`, `npm test`,
  and the build on push/PR.
