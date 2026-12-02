# Haunted Candy Jar

**A CRM that haunts you.**

- Live app: https://hauntedcandyjar.com

- Demo video: https://youtu.be/rse3TMabGNo

- Built with Kiro for Kiroween 2026: 3 specs in .kiro/specs, 5 steering files in .kiro/steering, and 2 hooks in .kiro/hooks.

Contacts that never go stale. A spooky to-do and relationship jar where tasks and people live as glossy hard candies in a glass jar. Ignore one and it decays through five spooky stages. There is also a focus timer.

## Features
- Every task and every person is a glossy candy in a glass jar on a candlelit shelf.
- Candies decay through five stages: Fresh, Dull, Spooky, Haunted, Cursed.
- Press and hold a task for 0.8 seconds. The glaze cracks, the candy shatters, and a tiny ghost cheers.
- Persons have a check-in rhythm (every N days, weeks or months). Hold one, or use the menu, to log "Reached out" and turn it Fresh again. Persons never shatter.
- The desk: Haunted and Cursed people and tasks escape the jar (up to 3 tasks, Cursed first). Call, text, email, tap "Not today", or mark Reached out.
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
- Shared jars: share any jar with a few people through a private link and QR code. Members pick a first name and a color (no account, no email). Each candy shows who added it and who it is for, changes arrive live, and the jar keeps working offline and catches up when the connection returns. The owner can rename the jar, remove a member, make a new link, or stop sharing.
- A sample shared jar, "Family chores", with three pretend members, so you can see sharing without a second device. It never contacts the server.
- Works offline once loaded, and installs as an app.

## Privacy
Personal jars stay on your device. They live in your browser (localStorage), and there is no account and no sign-in. Shared jars are stored on Cloudflare so members can see them. Only a jar you choose to share leaves your device, and only that jar.

The network is used for two things only:
- The optional AI helpers, which run when you tap them. The `/api` endpoints store and log no contact content. The rate counter keeps only a salted hash as its key and a number as its value.
- Shared jars (`/api/shared`). A shared jar's name, candies, and the members' first names and colors live in one Durable Object per jar. The server stores no account, no email, and no IP address, and it logs no candy content. Member keys and invite tokens are stored only as hashes. "Stop sharing" deletes everything the room holds, and "Delete all my data" leaves or stops every shared jar first. No request is made while no jar is shared.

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

## Shared jars: the rooms Worker
A Cloudflare Pages project cannot define a Durable Object class, so the `JarRoom` class lives in its own Worker, `haunted-candy-jar-rooms` (`worker/rooms/`, with its own `wrangler.toml`). The Pages project reaches it through a Durable Object binding.

| Piece | Where | Notes |
|---|---|---|
| Worker `haunted-candy-jar-rooms` | `worker/rooms/` | Exports the SQLite-backed `JarRoom` class. No public route, no secrets. Deployed with `npm run deploy:rooms`. |
| Binding `ROOMS` | root `wrangler.toml` | `class_name = "JarRoom"`, `script_name = "haunted-candy-jar-rooms"`. |
| Pages Function | `functions/api/shared/[[path]].ts` | Thin adapter over `worker/shared/http.ts`: checks method, Origin, content type, size and schema, then forwards to the room. |
| KV `RATE` | existing binding | Extra keys `rs:<action>:<hash>` for the daily create and join limits (10 rooms and 60 joins per client per day). |

If the Pages deploy does not pick up the `ROOMS` binding from `wrangler.toml`, add it in the dashboard (Settings, Bindings, Durable Object namespace) for Production and Preview: Worker `haunted-candy-jar-rooms`, class `JarRoom`.

## Deploy
Always deploy with:
```bash
npm run deploy
```
It builds, runs the full test suite, deploys the rooms Worker (`npm run deploy:rooms`), and only then deploys Pages. It stops at the first failure. Do not run `wrangler pages deploy` by hand. To redeploy only the rooms Worker, run `npm run deploy:rooms`. Before going live, follow `docs/deploy-checklist.md`.

## License
MIT. See [LICENSE](./LICENSE).
