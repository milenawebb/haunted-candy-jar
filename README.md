# Haunted Candy Jar
Contacts that never go stale. A spooky to-do and relationship jar where tasks and people live as glossy hard candies in a glass jar. Ignore one and it decays through five spooky stages. There is also a focus timer.

## Features
- Every task and every person is a glossy candy in a glass jar on a candlelit shelf.
- Candies decay through five stages: Fresh, Dull, Spooky, Haunted, Cursed.
- Press and hold a task for 0.8 seconds. The glaze cracks, the candy shatters, and a tiny ghost cheers.
- Persons have a check-in rhythm (every N days, weeks or months). Hold one, or use the menu, to log "Reached out" and turn it Fresh again. Persons never shatter.
- The desk: Haunted and Cursed people (and up to 3 Cursed tasks) escape the jar. Call, text, email, tap "Not today", or mark Reached out.
- "Log it?" nudges you after you open a call, text or email link.
- Birthdays and anniversaries show up as little gift candies on the desk.
- Several jars, switched from the jar switcher, with Manage jars to add, rename, reorder and delete.
- The Shelf: a searchable, sortable, filterable list of every candy, for keyboard and screen readers.
- Search the jar view and matching candies glow while the rest dim.
- A freshness score ("Your network is 82% fresh") and a streak that only counts real Reached outs.
- The app icon badge shows how many people are waiting, where the browser supports it.
- Optional AI helpers, only when you tap them: import contacts from pasted text or a picture, and write message drafts. Drafts are editable and never sent for you.
- No AI available, or offline? Local templates step in.
- A sample jar with pretend people on a first visit, and "Start my own jar" to clear it.
- Add and edit forms with a date and time picker, a monster picker, undo, and drag-able desk candies.
- An intro guide and a How it works panel.
- Settings: daily reach-outs, backups (save and load), and "Delete all my data".
- Works offline once loaded, and installs as an app.

## Privacy
Everything stays in your browser (localStorage). There is no account and no sign-in. The only network use is the optional AI helpers, which run when you tap them. The `/api` endpoints store and log no contact content. The rate counter keeps only a salted hash as its key and a number as its value.

## Local development
```bash
npm install
npm run dev
```
Run the checks with `npm run test:run`, `npm run typecheck`, and `npm run lint`.

## Build
```bash
npm run build
```
The output in `dist/` is a static bundle for Cloudflare Pages.

## Cloudflare Pages settings
The project is named `haunted-candy-jar` and is served at `https://haunted-candy-jar.pages.dev`.

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | `/` (the repo root) |
| Environment variable | `NODE_VERSION` = `22` (matches `engines` in `package.json`) |

- `functions/` (the Pages Functions for `/api`) sits at the repo root. Pages finds it there. `functions/api/*.ts` are thin adapters over `worker/`.
- `wrangler.toml` also sits at the repo root. It holds the bindings and plain vars below.
- `public/_headers` sets the CSP and cache rules, and `public/_routes.json` runs Functions only for `/api/*`.
- `public/_redirects` has no catch-all rule on purpose. Pages treats `/* /index.html 200` as a loop. Its built-in single-page-app fallback serves `index.html` for unknown paths, as long as there is no top-level `404.html`.

## Pages Functions: bindings and variables
The AI helpers need these. Without them the app still works, and AI actions fall back to local templates.

| Name | Kind | Purpose |
|---|---|---|
| `AI` | Workers AI binding | Text and vision models for import and drafts |
| `RATE` | KV binding | Daily rate counter only (salted hash key, number value) |
| `AI_DAILY_LIMIT` | plain var | Calls per day per visitor (default 20) |
| `MODEL_TEXT` | plain var | Text model id |
| `MODEL_VISION` | plain var | Vision model id |
| `RATE_SALT` | secret | Salt for the hashed rate-limit key |

No secret is stored in this repo. `RATE_SALT` is set outside git:
```bash
openssl rand -base64 48 | npx wrangler pages secret put RATE_SALT --project-name haunted-candy-jar
```
The KV namespace id in `wrangler.toml` is not a secret.

## Deploy
```bash
npm run build
npx wrangler pages deploy dist --project-name haunted-candy-jar --branch main
```
Use another `--branch` name for a preview deploy, which gets its own `*.pages.dev` URL. Before going live, follow `docs/deploy-checklist.md`.

## License
MIT. See [LICENSE](./LICENSE).
