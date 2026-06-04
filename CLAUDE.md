# CLAUDE.md

Guidance for AI assistants (and humans) working in this repository.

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
├── config/
│   ├── configuration.ts         # Maps env vars -> typed config object
│   └── validation.ts            # zod schema + validate() for env vars
├── handlers/
│   └── bot.update.ts            # Telegraf update handler: /start, /help, text msgs
├── services/
│   └── tiktok.service.ts        # Calls tikwm API, returns direct video URL
└── utils/
    └── validation.ts            # isValidTiktokUrl() URL/domain validation
```

### How it fits together

- `main.ts` boots the Nest app and calls `app.listen(PORT)`. The Telegraf bot
  starts automatically via `TelegrafModule` (long polling).
- `app.module.ts` registers `ConfigModule` (global, loads `configuration` and
  runs zod `validate`) and `TelegrafModule.forRootAsync` (reads `BOT_TOKEN` from
  config). Providers: `BotUpdate` (handler) and `TiktokService`.
- `bot.update.ts` is decorated with `@Update()`. `@Start()`/`@Help()` handle
  commands; `@On('text')` validates the URL, shows a "downloading" status,
  calls `TiktokService.getVideoUrl()`, then replies with `ctx.replyWithVideo()`.
- `tiktok.service.ts` POSTs to `https://www.tikwm.com/api/` with
  `{ url, hd: 1 }`, reads `response.data.data.play`, and prefixes the tikwm host
  if the API returns a relative path. Returns `null` on any error (logged via
  Nest `Logger`); the handler turns `null` into a user-friendly error message.

## Commands

```bash
npm install          # install dependencies
npm run start:dev    # run in watch mode (development)
npm run start        # run once
npm run build        # compile to dist/ (nest build; prebuild cleans dist)
npm run start:prod   # run compiled output: node dist/main
npm run lint         # ESLint with --fix over {src,apps,libs,test}/**/*.ts
```

> There is **no test setup** yet — `npm test` intentionally exits with an error
> ("no test specified"). Do not assume a test runner is configured; if tests are
> needed, set up Jest (Nest's default) first.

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

- `Dockerfile` — multi-stage build (Node 18 Alpine): build stage runs
  `npm ci && npm run build`; production stage runs `npm ci --omit=dev` and
  `npm run start:prod`. Exposes port `3000`.
- `docker-compose.yml` — builds the image, maps `3000:3000`, loads `.env`,
  `restart: unless-stopped`.
- The project is set up for **Koyeb** deployment; the HTTP health-check endpoint
  exists primarily for platform health probes.

```bash
docker compose up --build      # build and run locally via Docker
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
- **Error handling:** services should log via Nest `Logger` and return a sentinel
  (e.g. `null`) rather than throwing for expected failures; the handler maps that
  to a user-facing Russian message.
- **TikTok URL validation:** `isValidTiktokUrl()` allows hosts `tiktok.com`,
  `www.tiktok.com`, `vm.tiktok.com`, `vt.tiktok.com`. Extend this list there if
  new short-link domains appear.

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
  `response.data.data.play`.
- No tests and no CI test gate currently exist.
