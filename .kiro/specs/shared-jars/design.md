# Design Document: Shared Jars

## Overview

A shared jar is a normal jar on every member's device, plus a server copy in a Durable Object. The device keeps working from its local copy (local-first). A Sync_Engine in the browser compares the local candies of each shared jar with the last state both sides agreed on, pushes the difference, and applies what others changed. Conflicts are settled per candy by the larger Rev.

```
 Browser (React, localStorage)            Cloudflare
 ┌──────────────────────────┐   HTTPS    ┌──────────────────────────────┐
 │ store: jars, candies     │───────────▶│ Pages Function /api/shared/* │
 │ hcj_shared: keys, revs   │◀── WS ────│  (checks, rate limit, route) │
 │ Sync_Engine (per jar)    │            └──────────────┬───────────────┘
 └──────────────────────────┘                           │ binding ROOMS (script_name)
                                                        ▼
                                         ┌──────────────────────────────┐
                                         │ Worker haunted-candy-jar-rooms│
                                         │  class JarRoom (Durable Obj.) │
                                         │  SQLite storage, WebSockets   │
                                         └──────────────────────────────┘
```

### Why a separate Worker

Verified with the Cloudflare docs (Context7, Workers and Durable Objects pages): a Cloudflare Pages project cannot define a Durable Object class. The class must live in a separate Worker, and Pages reaches it through a Durable Object binding that names that Worker (`script_name`). A Durable Object class cannot be the default export, so the Worker also has a tiny `fetch` that answers 404. The class is declared SQLite-backed with a `new_sqlite_classes` migration (the type the Free plan allows), and WebSockets use `ctx.acceptWebSocket()` (Hibernation API) so idle rooms cost nothing. A Pages Function can forward the upgrade request to the Durable Object stub, so the browser keeps talking to its own origin (the CSP `connect-src 'self'` stays as it is).

### Cloudflare pieces

| Piece | Where | Notes |
|---|---|---|
| Worker `haunted-candy-jar-rooms` | `worker/rooms/` (own `wrangler.toml`) | Exports `JarRoom`. Deployed with `npm run deploy:rooms`. |
| Durable Object binding `ROOMS` | root `wrangler.toml` | `class_name = "JarRoom"`, `script_name = "haunted-candy-jar-rooms"`. |
| Pages Function | `functions/api/shared/[[path]].ts` | Thin adapter over `worker/shared/http.ts`. |
| KV `RATE` | existing | New keys `rs:<action>:<hash>` (salted hash of the client IP and the UTC day). |

## Data model

### Device (browser)

- `hcj_data` (version 2, unchanged shape). Additions, all optional so old files stay valid:
  - `Jar.shared?: { roomId: string; role: 'owner' | 'member'; sample?: true }`
  - `Task.addedBy?`, `Task.assignedTo?`, `PersonCandy.addedBy?`, `PersonCandy.assignedTo?`: a `MemberRef = { id, name, color }`.
- `hcj_me`: `{ name, color }`, the Identity.
- `hcj_shared` (version 1), keyed by the local jar id: `{ roomId, memberId, memberKey, linkToken?, seq, synced: Record<candyId, { rev, hash }>, pending: Record<candyId, number>, members: MemberRef[], ownerId, joinedAt }`. Secrets live only here. Backups never contain it, and a backup exports shared jars as personal jars (the `shared` marker is dropped).
- A jar whose `shared` marker has no `hcj_shared` entry (cleared storage, imported backup) is treated as personal on load.

### Server (per Room, Durable Object storage)

| Key | Value |
|---|---|
| `meta` | `{ name, ownerId, linkHash, createdAt, seq }` |
| `m:<memberId>` | `{ id, name, color, keyHash, joinedAt }` |
| `c:<candyId>` | `{ id, rev, seq, candy?, gone?, event?, goneAt? }` |

`seq` is a counter that grows by one for each accepted change. A client asks for "everything with seq greater than N", which is also how polling and catching up work. Tombstones older than 14 days are purged.

### The shared candy payload

Only the fields everyone needs: tasks `{kind, id, title, dueDate, monster, createdAt, completedAt, addedBy?, assignedTo?}`; persons `{kind, id, monster, createdAt, name, phone, email, tags, notes, rhythm, importantDates, lastContactAt, history, addedBy?, assignedTo?}`. Left out: `jarId` (each device has its own local id), `deskPos`, `snoozedUntil`, `isSample`. On the device, those local-only fields are kept when a remote change is applied.

## Protocol

All requests are `POST /api/shared/<action>` with JSON. WebSocket: `GET /api/shared/ws?r=<roomId>` (upgrade).

| Action | Body | Answer |
|---|---|---|
| `create` | `{ name, member: {name,color}, ops }` | `{ roomId, token, memberId, key, seq, members }` |
| `join` | `{ roomId, token, member }` | `{ memberId, key, name, ownerId, members, seq, records }` |
| `sync` | `{ roomId, memberId, key, since, ops }` | `{ seq, records, members, ownerId, name, online, rejected }` |
| `admin` | `{ roomId, memberId, key, do: 'rotate'}` / `'rename'` + name / `'remove'` + target / `'leave'` / `'stop'` | `{ token? }` or `{}` |

An `op` is `{ id, rev, candy }` (upsert) or `{ id, rev, gone: 'completed' | 'deleted' }`, with an optional `event` (`{k:'reached', name}` or `{k:'done', title}`). The server clamps `rev.at` to now plus 60 s and accepts an op only when its `rev` is larger than the stored one. Refused ids come back in `rejected` together with the winning record.

WebSocket messages: client sends `{t:'hello', m, k, since}` first (the server closes silent sockets after 5 s), then `{t:'ops', ops}`. The server sends `{t:'state', ...sync answer}`, `{t:'ops', seq, records}`, `{t:'members', members, online, ownerId, name}`, `{t:'gone', why: 'stopped' | 'removed'}`, and answers the text `ping` with `pong` without waking the object (`setWebSocketAutoResponse`).

### Security

- Capability link: knowing the Room_Id and Link_Token is the only way in. Both are 128-bit random. Keys and tokens are stored as SHA-256 hashes.
- Every failed check (unknown room, wrong member, wrong key, wrong token) answers the same `403 forbidden`, so nothing can be probed. A stopped room answers `410`.
- Pages layer: POST only, same Origin, JSON, size limit, zod schema, per-client daily limits for create and join (KV). Room layer: member and candy limits, per-member request budget (120 per minute), WebSocket message budget (60 per 10 s).
- The Room never logs candy content. Names and colors are plain text and are rendered as text only (React escaping).

## Algorithms (pure, in `worker/shared/` and `src/features/shared/`)

### Rev order

`revNewer(a, b)`: `a.at > b.at`, or equal and `a.by > b.by` (string order). A total order, so every device ends in the same state whatever order messages arrive in (Property 2).

### Outgoing diff (`diffJar`)

Inputs: the local candies of one shared jar (projected to the payload), `synced` (id to `{rev, hash}`), `pending` (id to change time), `me`, `now`. For each local candy: hash the payload; if it differs from `synced[id].hash` it is a change; record `pending[id] = max(now, previous rev.at + 1)`. A task with `completedAt` set is still inside its undo window, so it is skipped until it is gone for real. For each synced id missing locally: a Tombstone, `completed` when the last seen copy had `completedAt` set, else `deleted`. Events: a person whose `lastContactAt` grew gives `{k:'reached'}`, a completed task gives `{k:'done'}`.

Events and the completed or deleted choice are captured at each local change, not at push time, by a small tracker (`trackChanges`): it keeps the last seen copy of every candy, the copies of candies that went away, and the events, until the server takes the op (`settleTracked`). Several local changes can happen between two pushes (debounce, offline), so comparing only at push time would lose a completion or a reach out. Changes that came from the server are passed as `ignore` and never produce an event or a removal.

### Incoming apply (`applyRecords`)

For each record: ignore it when `rev` is not newer than `synced[id].rev`; if the candy has a pending local change newer than the record, keep the local one (it will be pushed and the server decides); else replace or add the local candy (keeping `jarId`, `deskPos`, `snoozedUntil`) or remove it for a Tombstone, and set `synced[id]`. Applying never creates an outgoing change, because `synced.hash` is set to the applied payload.

### Connection (`SharedConnection`)

States `connecting`, `live` (WebSocket open), `polling` (WebSocket failed, poll every 5 s), `offline` (requests fail or `navigator.onLine` is false, retry with 1 s, 2 s, 4 s ... 30 s). The badge shows for `offline` and `connecting` after the first success. Every change in local state triggers a debounced (300 ms) diff and push. On reconnect the engine sends `since = seq` plus all pending changes.

## UI modules

`src/features/shared/`: `sharedTypes.ts` (colors, MemberRef, initials), `sharedStorage.ts`, `sharedApi.ts`, `sharedDiff.ts`, `SharedSyncProvider.tsx`, `SharedJarPanel.tsx` (share, link, QR, members, owner controls), `JoinDialog.tsx`, `Bubble.tsx`, `ForPicker.tsx`, `ReconnectBadge.tsx`, `ActivityToast.tsx`, `qr.ts` (wraps the small `qrcode-generator` package to a module matrix; the SVG is drawn by our own component).

Changes elsewhere: `JarSwitcher` (shared icon, Jar options button), `JarManager` (Share button), `CandyItem` (Bubble, accessible label), `ContextMenu` (Added by, For lines), `AddTaskForm`, `EditTaskForm`, `PersonFields` (For picker), `SettingsPanel` (delete all leaves rooms), `taskReducer` and `stateData` and `dataSchema` and `migrate`/`exportImport` (new optional fields).

## Correctness Properties

1. **Rev is a total order.** For any two distinct revs exactly one is newer, and `revNewer` is transitive.
2. **Convergence.** Applying the same set of records in any order, with any duplicates, gives the same state (last-writer-wins per candy).
3. **Tombstone wins only when newer.** A delete older than an edit never removes the candy, and a newer one always does.
4. **No echo.** Applying a remote record and then running the outgoing diff yields no ops.
5. **Offline round trip.** Changes made while offline are all pushed after reconnecting, and a second diff yields nothing.
6. **Rotation.** After a rotate, the old token never joins and the new one does; existing members' keys keep working.
7. **Leave and remove.** After leave or remove, that member's key is refused and its Member entry is gone; other members are unaffected.
8. **Stop.** After stop, every request for the room answers 410 and no candy remains in storage.
9. **Limits.** More than 12 members, 300 candies, or 8 KB per candy is refused, and a refusal never changes the room.
10. **Rev clamp.** A rev more than 60 s in the future is clamped, so a bad clock cannot freeze a candy.
11. **Payload privacy.** The payload never contains `jarId`, `deskPos`, `snoozedUntil`, or `isSample`.
12. **Backup safety.** Exporting data drops `shared` markers, and loading a marker without credentials makes the jar personal.

## Testing

Vitest with fast-check for properties 1 to 5, 10, 11. The room logic runs against an in-memory storage fake (properties 6 to 9). The Pages adapter is tested with a fake `ROOMS` namespace. The sync engine is tested with a fake transport. The UI is tested in jsdom. At the end, two Chrome tabs against the deployed site check create, join, add, reach out, and appear.

## Deployment

1. `npm run deploy:rooms` (wrangler deploy of `worker/rooms`, creates the SQLite Durable Object class on the first run).
2. `npm run deploy` (build, tests, then `npm run deploy:rooms`, then Pages deploy). The Pages deploy reads the `ROOMS` binding from `wrangler.toml`.
3. If the Pages config does not accept the binding, add `ROOMS` (Durable Object namespace, Worker `haunted-candy-jar-rooms`, class `JarRoom`) in the dashboard for Production and Preview. No secrets are needed beyond the existing `RATE_SALT`.
