# Deploy checklist

## Before production
- [ ] `npm run test:run`, `npm run typecheck`, `npm run lint` and `npm run build` pass.
- [ ] `dist/` has `_headers`, `_redirects`, `_routes.json` and `sw.js`.
- [ ] KV namespace `RATE` exists and its id in `wrangler.toml` matches (`npx wrangler kv namespace list`).
- [ ] Secret `RATE_SALT` exists (`npx wrangler pages secret list --project-name haunted-candy-jar`).
- [ ] `AI_DAILY_LIMIT` is set (suggested 20).
- [ ] The Workers AI binding `AI` is present in the project settings.
- [ ] The rooms Worker `haunted-candy-jar-rooms` is deployed (`npm run deploy:rooms`, part of `npm run deploy`), with the SQLite class `JarRoom`.
- [ ] The Pages project has the Durable Object binding `ROOMS` (Worker `haunted-candy-jar-rooms`, class `JarRoom`) for Production and Preview.
- [ ] `<url>/api/shared/sync` answers `405` to a GET and `403` to a POST from another origin.
- [ ] In the browser console on the live URL there are no CSP violations.
- [ ] `sw.js` is served with `Cache-Control: no-cache` (`curl -I <url>/sw.js`).
- [ ] `<url>/api/unknown` returns a JSON 404.
- [ ] Unknown paths such as `<url>/nope` serve the app (the Pages SPA fallback).

## Smoke test
- [ ] First visit shows the intro once and the sample jar.
- [ ] "Start my own jar" clears the samples and keeps anything you added.
- [ ] Offline after the first load: the app still opens and works.
- [ ] Install as an app works.
- [ ] The app icon badge shows the desk count (where supported).
- [ ] An AI action falls back to a template when offline or when the limit is hit.
- [ ] Save a backup, load it, and the data round-trips.
- [ ] Old v1 data (`hcj_tasks`) migrates to `hcj_data`.
- [ ] The sample jar "Family chores" shows Bubbles and makes no request (Network tab shows no `/api/shared` call).
- [ ] Two tabs: share a jar in one, open the link in the other (a private window), add a candy, and it appears in the first within a few seconds.
- [ ] Owner "Stop sharing" makes the other tab drop the jar and say so.
