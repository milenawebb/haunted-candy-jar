/**
 * Shared jar protocol: limits, member colors, and the zod schemas of every
 * request and answer. Pure, used by the browser and by the server, so both
 * sides check the same shapes. Nothing here reads the clock or the network.
 */
import { z } from 'zod'
import { ContactEntrySchema, PersonFieldsSchema } from '../../src/utils/dataSchema'
import { MonsterKindSchema } from '../../src/utils/taskSchema'

/* ------------------------------------------------------------- limits */

export const MEMBERS_MAX = 12
export const CANDIES_MAX = 300
export const CANDY_BYTES_MAX = 8 * 1024
export const OPS_MAX = 50
/** Largest request body, in bytes. A create may carry up to CANDIES_MAX candies in several rounds. */
export const BODY_MAX_BYTES = 256 * 1024
export const MEMBER_NAME_MAX = 20
export const JAR_NAME_MAX = 30
/** A change stamp more than this far ahead of the server clock is clamped. */
export const REV_FUTURE_MS = 60_000
/** Tombstones older than this are purged. */
export const TOMBSTONE_TTL_MS = 14 * 24 * 60 * 60 * 1000
/** Requests one member may make per minute (HTTP and WebSocket messages together). */
export const MEMBER_REQUESTS_PER_MINUTE = 120
/** A member counts as online when it was seen this recently (polling clients). */
export const ONLINE_WINDOW_MS = 15_000
/** Creating and joining, per client per day (checked in the Pages layer). */
export const CREATE_PER_DAY = 10
export const JOIN_PER_DAY = 60

/* ------------------------------------------------------------- colors */

/** The 8 member colors. The key is stored, the look is chosen on the device. */
export const MEMBER_COLOR_KEYS = ['pumpkin', 'grape', 'slime', 'moon', 'berry', 'mist', 'candle', 'ember'] as const
export type MemberColor = (typeof MEMBER_COLOR_KEYS)[number]
export const MemberColorSchema = z.enum(MEMBER_COLOR_KEYS)

/* ---------------------------------------------------------- identities */

const IdSchema = z.string().min(1).max(80)
const SecretSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/)
/** Room ids and link tokens: 16 random bytes as 22 base64url characters. */
export const RoomIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/)
export const TokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/)

export const MemberNameSchema = z.string().trim().min(1).max(MEMBER_NAME_MAX)
/** What a device sends about itself. */
export const MemberInputSchema = z.object({ name: MemberNameSchema, color: MemberColorSchema })
export type MemberInput = z.infer<typeof MemberInputSchema>
/** A member as shown on candies and in lists. */
export const MemberRefSchema = z.object({ id: IdSchema, name: MemberNameSchema, color: MemberColorSchema })
export type MemberRef = z.infer<typeof MemberRefSchema>

/* -------------------------------------------------------------- candies */

export const RevSchema = z.object({ at: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), by: IdSchema })
export type Rev = z.infer<typeof RevSchema>

const stamps = { addedBy: MemberRefSchema.optional(), assignedTo: MemberRefSchema.optional() }

export const SharedTaskSchema = z.object({
  kind: z.literal('task'),
  id: IdSchema,
  title: z.string().min(1).max(200),
  dueDate: z.number().finite().nullable(),
  monster: MonsterKindSchema,
  createdAt: z.number().finite(),
  completedAt: z.number().finite().nullable(),
  ...stamps,
})
export const SharedPersonSchema = PersonFieldsSchema.extend({
  kind: z.literal('person'),
  id: IdSchema,
  monster: MonsterKindSchema,
  createdAt: z.number().finite(),
  lastContactAt: z.number().finite().nullable(),
  history: z.array(ContactEntrySchema).max(50),
  ...stamps,
})
/** The part of a candy everyone shares. No jar id, desk position, snooze or sample flag. */
export const SharedCandySchema = z.discriminatedUnion('kind', [SharedTaskSchema, SharedPersonSchema])
export type SharedCandy = z.infer<typeof SharedCandySchema>

/** What happened, for the other members' toasts. The actor is `rev.by`. */
export const SharedEventSchema = z.union([
  z.object({ k: z.literal('reached'), name: z.string().max(80) }),
  z.object({ k: z.literal('done'), title: z.string().max(200) }),
])
export type SharedEvent = z.infer<typeof SharedEventSchema>

export const GoneReasonSchema = z.enum(['completed', 'deleted'])
export type GoneReason = z.infer<typeof GoneReasonSchema>

/** One change sent by a device: an upsert (`candy`) or a Tombstone (`gone`). */
export const OpSchema = z.union([
  z.object({ id: IdSchema, rev: RevSchema, candy: SharedCandySchema, event: SharedEventSchema.optional() }),
  z.object({ id: IdSchema, rev: RevSchema, gone: GoneReasonSchema, event: SharedEventSchema.optional() }),
])
export type Op = z.infer<typeof OpSchema>

/** One stored record, as the server sends it back. */
export const RecordSchema = z.object({
  id: IdSchema,
  rev: RevSchema,
  seq: z.number().int().min(0),
  candy: SharedCandySchema.optional(),
  gone: GoneReasonSchema.optional(),
  event: SharedEventSchema.optional(),
})
export type SharedRecord = z.infer<typeof RecordSchema>

/* ------------------------------------------------------------- requests */

const CredentialsSchema = { roomId: RoomIdSchema, memberId: IdSchema, key: SecretSchema }

export const CreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(JAR_NAME_MAX),
  member: MemberInputSchema,
  ops: z.array(OpSchema).max(OPS_MAX),
})
export const JoinRequestSchema = z.object({ roomId: RoomIdSchema, token: TokenSchema, member: MemberInputSchema })
export const SyncRequestSchema = z.object({
  ...CredentialsSchema,
  since: z.number().int().min(0),
  ops: z.array(OpSchema).max(OPS_MAX),
})
export const AdminRequestSchema = z.discriminatedUnion('do', [
  z.object({ ...CredentialsSchema, do: z.literal('rotate') }),
  z.object({ ...CredentialsSchema, do: z.literal('rename'), name: z.string().trim().min(1).max(JAR_NAME_MAX) }),
  z.object({ ...CredentialsSchema, do: z.literal('remove'), target: IdSchema }),
  z.object({ ...CredentialsSchema, do: z.literal('leave') }),
  z.object({ ...CredentialsSchema, do: z.literal('stop') }),
])
export type CreateRequest = z.infer<typeof CreateRequestSchema>
export type JoinRequest = z.infer<typeof JoinRequestSchema>
export type SyncRequest = z.infer<typeof SyncRequestSchema>
export type AdminRequest = z.infer<typeof AdminRequestSchema>

/** The first WebSocket message. */
export const HelloSchema = z.object({
  t: z.literal('hello'),
  m: IdSchema,
  k: SecretSchema,
  since: z.number().int().min(0),
})
export const WsOpsSchema = z.object({ t: z.literal('ops'), ops: z.array(OpSchema).max(OPS_MAX) })

/* -------------------------------------------------------------- answers */

const MemberListSchema = z.array(MemberRefSchema).max(MEMBERS_MAX)

/** What every state answer carries (create, join, sync, and the WebSocket `state` message). */
export const StateSchema = z.object({
  name: z.string(),
  ownerId: IdSchema,
  members: MemberListSchema,
  online: z.array(IdSchema),
  seq: z.number().int().min(0),
  records: z.array(RecordSchema),
  /** Ids of ops the server refused because a newer record exists (the winner is in `records`). */
  rejected: z.array(IdSchema),
})
export type SharedState = z.infer<typeof StateSchema>

export const CreateAnswerSchema = StateSchema.extend({
  roomId: RoomIdSchema,
  token: TokenSchema,
  memberId: IdSchema,
  key: SecretSchema,
})
export const JoinAnswerSchema = StateSchema.extend({ memberId: IdSchema, key: SecretSchema })
export const AdminAnswerSchema = z.object({ token: TokenSchema.optional() })

/** Server to client WebSocket messages. */
export const ServerMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('state') }).extend(StateSchema.shape),
  z.object({ t: z.literal('ops'), seq: z.number().int().min(0), records: z.array(RecordSchema), rejected: z.array(IdSchema) }),
  z.object({
    t: z.literal('members'),
    members: MemberListSchema,
    online: z.array(IdSchema),
    ownerId: IdSchema,
    name: z.string(),
  }),
  z.object({ t: z.literal('gone'), why: z.enum(['stopped', 'removed']) }),
  /** A refused message that does not end the connection (too big, too many). */
  z.object({ t: z.literal('error'), error: z.enum(['too_big', 'too_many', 'bad_request']) }),
])
export type ServerMessage = z.infer<typeof ServerMessageSchema>

/** Error codes the shared endpoints answer with. All auth failures are `forbidden`, so nothing can be probed. */
export const SHARED_MESSAGES = {
  bad_request: 'That request looks a little odd.',
  forbidden: 'That jar link did not work.',
  gone: 'That jar is not shared any more.',
  full: 'That jar already has all its friends.',
  too_many: 'Slow down a little, ghost.',
  too_big: 'That jar has too many candies to share.',
  limit: 'The ghosts are resting. Try again tomorrow.',
  unavailable: 'The sharing ghosts are napping right now.',
} as const
export type SharedErrorCode = keyof typeof SHARED_MESSAGES
