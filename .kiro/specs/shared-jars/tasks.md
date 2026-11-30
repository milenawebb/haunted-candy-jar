# Implementation Plan: Shared Jars

## Overview

Order: steering docs, then pure protocol and room logic with property tests, then the Durable Object Worker and the Pages adapter, then the data model and reducer, then the browser sync (pure diff, then the engine), then the UI (share, join, bubbles, forms, toasts), then the sample jar and copy, then deployment and a two tab check. Every task ends with a build, the full test suite, a commit named `Shared: <number> <short name>`, a push, and a tick here. Never write files with shell commands, and never use em dashes. Requirement numbers refer to `requirements.md`, property numbers to the Correctness Properties in `design.md`.

---

## Tasks

- [x] 0. Write the spec (requirements, design, tasks) with current Cloudflare docs from Context7
  - _Requirements: all_
- [x] 1. Update steering files for shared jars (docs only)
  - `product.md`: shared jars, personal jars stay local, no accounts
  - `tech.md`: Durable Objects, the rooms Worker, `/api/shared`, `hcj_me` and `hcj_shared`, and the deploy scripts; replace "no server-side storage" with the exact scope
  - `structure.md`: `features/shared/`, `worker/shared/`, `worker/rooms/`
  - _Requirements: 8.1_
- [x] 2. Shared protocol and merge logic (pure)
  - Create `worker/shared/protocol.ts` (limits, colors, zod schemas for members, payloads, ops, requests) and `worker/shared/merge.ts` (`revNewer`, `clampRev`, `payloadOf`, `hashPayload`)
  - Tests: properties 1, 2, 3, 10, 11
  - _Requirements: 4.6, 5.3, 5.4, 5.5, 7.4_
- [x] 3. Room logic (pure, storage injected)
  - Create `worker/shared/room.ts`: create, join, sync, admin actions, members, limits, budgets, purge
  - Tests: properties 6, 7, 8, 9, plus auth failures giving the same error
  - _Requirements: 1.4, 6.3, 6.4, 6.5, 6.7, 7.3, 7.4, 7.6_
- [x] 4. Durable Object Worker and Pages adapter
  - Create `worker/rooms/index.ts` (default export plus `JarRoom` with Hibernation WebSockets), `worker/rooms/wrangler.toml`, `worker/shared/http.ts` (checks, KV limits, routing), `functions/api/shared/[[path]].ts`, the `ROOMS` binding in the root `wrangler.toml`, `Env` types
  - Tests: adapter with a fake namespace (method, origin, type, size, schema, limits, routing)
  - _Requirements: 7.1, 7.2, 7.5_
- [ ] 5. Data model and reducer
  - `Jar.shared`, `addedBy` and `assignedTo` on both candy kinds; zod schemas; export drops `shared`; load clears a marker without credentials; reducer actions `MARK_SHARED`, `ADD_SHARED_JAR`, `APPLY_REMOTE`, `STAMP_SHARED`, `UNSHARE_JAR`, `DROP_SHARED_JAR`, `SET_SHARED_NAME`, `assignedTo` on create and edit
  - Tests: reducer, schema, backup
  - _Requirements: 3.1, 3.3, 6.4, 6.5_
- [ ] 6. Device identity and shared storage
  - `src/features/shared/sharedTypes.ts`, `sharedStorage.ts` (`hcj_me`, `hcj_shared`), `ALL_KEYS`
  - Tests: storage, colors, initials
  - _Requirements: 2.2, 6.6_
- [ ] 7. Client diff and apply (pure)
  - `src/features/shared/sharedDiff.ts`: projection, outgoing ops, events, incoming apply
  - Tests: properties 2, 3, 4, 5, 11
  - _Requirements: 4.1, 4.4, 4.6, 5.2, 5.3, 5.4_
- [ ] 8. Sync engine
  - `sharedApi.ts`, `SharedSyncProvider.tsx` (connections, WebSocket, polling, backoff, presence, status, push on change, apply, leave and drop handling)
  - Tests: engine with a fake transport (push, receive, offline, reconnect, removed, stopped)
  - _Requirements: 4.1, 4.2, 4.3, 5.1, 5.2_
- [ ] 9. Share UI
  - `SharedJarPanel.tsx` (Share, link, QR, Copy, new link, members, rename, remove, stop, leave), Jar options button, Manage jars button, `qr.ts`
  - Tests: UI states and owner-only controls
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.6, 1.7, 6.1, 6.2, 6.5, 6.7_
- [ ] 10. Join flow
  - `#join=` parsing, `JoinDialog.tsx` (first name, 8 colors, remembered), shared icon in the switcher
  - Tests: link parsing, dialog, errors, already joined
  - _Requirements: 2.1 to 2.6_
- [ ] 11. Bubbles, menu lines, For picker
  - `Bubble.tsx`, `CandyItem` label and bubble, `ContextMenu` lines, `ForPicker.tsx` in Add and Edit
  - Tests: bubble initial and color, label, menu, forms
  - _Requirements: 3.2 to 3.6_
- [ ] 12. Toasts, Reconnecting badge, presence
  - `ActivityToast.tsx`, `ReconnectBadge.tsx`, online marks in the members list, reduced-motion fallbacks
  - Tests: toast text, no repeats for old changes, badge
  - _Requirements: 4.4, 4.5, 5.1, 6.1_
- [ ] 13. Leave everything on delete, remote removal handling
  - "Delete all my data" leaves or stops every room first; removed and stopped notices
  - Tests: delete all, removed, stopped
  - _Requirements: 6.3, 6.4, 6.6_
- [ ] 14. Sample shared jar
  - "Family chores" with 3 fake Members, never contacts the server, cleared by "Start my own jar"
  - Tests: sample rules
  - _Requirements: 8.2, 8.3_
- [ ] 15. Copy and docs
  - Privacy copy, intro, How it works, README, deploy docs
  - Tests: no em dashes, copy present
  - _Requirements: 8.1, 7.7_
- [ ] 16. Deploy scripts and the Cloudflare rollout
  - `deploy:rooms`, updated `deploy`, deploy the Worker and Pages
  - _Requirements: 7.1, 7.7_
- [ ] 17. Two tab check on the live site, final report
  - Chrome DevTools, two isolated tabs: create, join, add, reach out, appears on the other tab
  - _Requirements: 4.1, 4.4_
