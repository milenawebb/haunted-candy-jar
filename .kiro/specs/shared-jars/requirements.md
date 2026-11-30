# Requirements Document

## Introduction

Shared jars let a few people keep one jar together: a family chore jar, a small team's client jar. Any jar can be shared. A shared jar is stored on Cloudflare so its members can see it. Everything else stays as before: personal jars live only in the browser, there are no accounts, and no member email is ever stored.

This spec builds on `.kiro/specs/haunted-contacts/requirements.md`. All existing jar, candy, desk, form, toast, help, focus, sound, and accessibility behavior is kept unless a requirement here changes it. Where this spec changes a steering rule (the product and tech steering files say "no server-side storage"), the steering files are updated in the same change (task 1).

## Glossary

- **Shared_Jar**: A Jar whose candies are also stored on Cloudflare so every member sees the same candies.
- **Personal_Jar**: Any Jar that is not shared. It stays on the device only.
- **Room**: The server side of one Shared_Jar. One Durable Object per Room.
- **Room_Id**: A long random id (16 random bytes, 22 characters of base64url) naming a Room. Unguessable.
- **Link_Token**: A second long random value (16 random bytes) that must go with the Room_Id to join.
- **Invite_Link**: `https://<site>/#join=<Room_Id>.<Link_Token>`. The part after `#` is never sent to the server by the browser's page request.
- **Member**: A person who joined a Shared_Jar. Has a Member_Id, a first name, and a Member_Color.
- **Owner**: The Member who shared the jar.
- **Member_Key**: A random secret the device gets on joining. It proves membership. The server stores only its hash.
- **Member_Color**: One of 8 colors, each with a name and a text-safe pairing.
- **Identity**: The first name and Member_Color the user chose, remembered on the device (`hcj_me`).
- **Bubble**: A small round initial badge in a Member_Color, drawn on a candy.
- **added_by**: The Member who added a candy to a Shared_Jar.
- **assigned_to**: An optional Member a candy is for.
- **Rev**: A candy's change stamp, `{at, by}`: a time in ms and the Member_Id that changed it. The larger `at` wins, ties go to the larger `by`.
- **Tombstone**: A record that a candy is gone (completed or deleted), kept so the deletion syncs.
- **Sync_Engine**: The browser code that pushes local changes and applies remote ones.
- **Reconnecting_Badge**: The small "Reconnecting..." badge shown while a Shared_Jar cannot reach the server.

## Requirements

### Requirement 1: Share a jar

**User Story:** As a user, I want to share one jar with other people, so that we can all see and change the same candies.

#### Acceptance Criteria

1. THE App SHALL offer "Share this jar" in Manage jars (on every jar row) and in the Jar options menu of the shown jar.
2. WHEN the user taps "Share this jar" on a Personal_Jar, THE App SHALL ask for an Identity if none is saved, then upload that jar's candies and create a Room.
3. WHEN the Room is created, THE App SHALL show the Invite_Link, a QR code of it, a Copy button, and (for the Owner) a "Make a new link" button.
4. WHEN the Owner taps "Make a new link", THE Room SHALL replace the Link_Token, so the old Invite_Link no longer joins. Members who already joined SHALL keep access.
5. THE App SHALL keep every Personal_Jar on the device only, and SHALL never send its candies anywhere.
6. IF the upload fails, THEN THE App SHALL leave the jar personal, show one friendly sentence, and let the user try again.
7. THE QR code SHALL be drawn in code (SVG), with an accessible name, and SHALL work offline.

### Requirement 2: Join a shared jar

**User Story:** As a guest, I want to open a link and land in the jar, so that joining is one step.

#### Acceptance Criteria

1. WHEN the App opens with `#join=<Room_Id>.<Link_Token>`, THE App SHALL remove the fragment from the address bar and show a join dialog naming no secrets.
2. IF the device has no Identity, THEN THE dialog SHALL ask once for a first name (1 to 20 characters) and a Member_Color (8 choices), and SHALL remember them on the device.
3. WHEN the user confirms, THE App SHALL join the Room, add the jar to the jar switcher with a small "shared" icon, and show it.
4. IF the link is wrong, rotated, full (12 Members), or the jar was stopped, THEN THE dialog SHALL say so in one friendly sentence and add nothing.
5. IF the device is already a Member of that Room, THEN THE App SHALL just show the jar.
6. THE Color choices SHALL be told apart by their name and by the Bubble initial, never by color alone.

### Requirement 3: Who did what

**User Story:** As a member, I want to see who added a candy and who it is for.

#### Acceptance Criteria

1. THE App SHALL store `added_by` (id, name, color) on every candy added to a Shared_Jar, including candies that were in a jar when it was shared.
2. THE Add and Edit forms SHALL show an optional "For" picker when the candy's jar is shared, listing the Members. "Nobody" SHALL be the first choice.
3. THE App SHALL store `assigned_to` (id, name, color) when a Member is chosen, and SHALL clear it when "Nobody" is chosen.
4. Each candy of a Shared_Jar SHALL show a Bubble with the initial of `assigned_to` when set, else of `added_by`, in that Member's color. The initial SHALL be at least 12 px in text size at the smallest supported jar size.
5. THE candy's menu SHALL show "Added by <name>" and, when set, "For <name>".
6. THE candy's accessible label SHALL include the same facts in words.

### Requirement 4: Live sync

**User Story:** As a member, I want other people's changes to show up on their own.

#### Acceptance Criteria

1. WHEN a Member adds, edits, moves, completes, deletes, or reaches out to a candy, THE Sync_Engine SHALL push the change, and the other Members' apps SHALL show it within a few seconds.
2. THE Sync_Engine SHALL use a WebSocket for live updates, and SHALL fall back to polling every 5 seconds when a WebSocket cannot be opened.
3. THE remote changes SHALL go through the same jar rendering as local ones, so a new candy drops in with the lid, a candy that turns Cursed escapes to the desk, and a completed candy is removed with the same effects.
4. WHEN another Member reaches out to a person, THE App SHALL show the toast "<name> reached out to <person> 👻". WHEN another Member completes a task, THE toast SHALL read "<name> finished <task> 👻". Joining SHALL show "<name> joined <jar> 👻".
5. THE toasts SHALL also reach screen readers (polite live region) and SHALL not repeat for old changes seen while catching up.
6. Per-device view state (desk position, snooze) SHALL NOT sync.

### Requirement 5: Offline and conflicts

**User Story:** As a member, I want the jar to keep working with a bad connection.

#### Acceptance Criteria

1. WHEN a Shared_Jar cannot reach the server, THE App SHALL show a Reconnecting_Badge, keep the local copy fully usable, and retry with backing off waits (1 s up to 30 s).
2. WHEN the connection returns, THE Sync_Engine SHALL push the changes made meanwhile, including changes made before a page reload, and apply what others changed.
3. WHEN two Members change the same candy, THE candy with the larger Rev SHALL win, on every device, independent of the order the changes arrive in.
4. A deletion SHALL be a Tombstone, so it wins over an older edit and loses to a newer one.
5. THE Rev time SHALL never go backwards for one candy on one device, and the server SHALL refuse a Rev more than one minute in the future by clamping it.

### Requirement 6: Members and owner controls

**User Story:** As the owner, I want to manage who is in the jar.

#### Acceptance Criteria

1. THE Jar options menu of a Shared_Jar SHALL list the Members (name, color, Bubble initial) and mark who is online now, using text ("online") as well as color.
2. THE Owner SHALL be able to rename the jar (all Members see the new name), remove a Member, and "Stop sharing".
3. WHEN the Owner removes a Member, THE Room SHALL revoke that Member_Key, and that device SHALL drop the jar and say so.
4. WHEN the Owner stops sharing, THE Room SHALL delete all its stored data, the Owner's jar SHALL turn back into a Personal_Jar on the Owner's device (the candies stay, the Bubbles go), and other Members' devices SHALL drop the jar and say so.
5. A Member SHALL be able to "Leave this jar": the device drops the jar, the Room removes the Member.
6. "Delete all my data" SHALL also leave every Shared_Jar (an Owner stops sharing) before it clears the device, best effort without blocking when offline.
7. THE Owner-only controls SHALL not be shown to other Members, and the server SHALL refuse them from anyone else.

### Requirement 7: Backend

**User Story:** As the maintainer, I want a small, safe backend in the same Cloudflare project.

#### Acceptance Criteria

1. THE backend SHALL use one Durable Object (SQLite-backed, with the WebSocket Hibernation API) per Shared_Jar, in a separate Worker, bound to the Pages project.
2. THE Pages Functions under `/api/shared` SHALL be thin adapters that check the method, the Origin (same origin only), the content type, the body size, and a zod schema, then forward to the Room.
3. THE server SHALL store only that jar's name, its candies (and Tombstones), its Members (id, name, color, key hash), the Link_Token hash, and counters. It SHALL store no account, no email, no IP address, and SHALL log no candy content.
4. THE limits SHALL be: 12 Members, 300 live candies, 8 KB per candy, 50 operations per request, 256 KB per request, 20 characters per name, 30 per jar name.
5. THE server SHALL rate limit: creating 10 Rooms and joining 60 times per day per client (hashed key in KV, like the AI endpoints), and a per-Member request budget inside the Room.
6. IF the Room_Id, Member_Id, or Member_Key is wrong, THEN THE server SHALL answer with the same generic error for each, so nothing can be probed.
7. THE repo SHALL hold no secrets. THE deploy docs SHALL list the Worker deploy and the Pages binding.

### Requirement 8: Copy, docs, sample

**User Story:** As a judge, I want to see shared jars without a second device, and to understand what is stored where.

#### Acceptance Criteria

1. THE privacy copy, the intro, How it works, the README and the steering files SHALL say: personal jars stay on your device; shared jars are stored on Cloudflare so members can see them.
2. THE sample jar SHALL include one shared-looking jar, "Family chores", with 3 fake Members, Bubbles and "Added by" / "For" lines, that never contacts the server.
3. "Start my own jar" SHALL remove that sample jar along with the other samples.
4. ALL new UI SHALL follow the style rules: no em dashes, short spooky-cute copy, 44 px hit areas, accessible names, focus traps in dialogs, and a reduced-motion fallback.
