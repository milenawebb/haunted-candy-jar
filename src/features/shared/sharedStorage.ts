/**
 * Device storage for shared jars: the Identity (`hcj_me`) and the room
 * credentials and sync state (`hcj_shared`). Side effects live here. Reads
 * validate with zod and never throw. Writes never throw either.
 */
import { z } from 'zod'
import { MemberInputSchema, MemberRefSchema, RevSchema, type MemberInput, type MemberRef, type Rev } from '../../../worker/shared/protocol'
import { ME_KEY, SHARED_KEY } from '../../utils/persistence'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/* ------------------------------------------------------------- identity */

/** The first name and color this device uses, or null before the first join or share. */
export function loadMe(): MemberInput | null {
  try {
    const raw = storage()?.getItem(ME_KEY)
    if (!raw) return null
    const parsed = MemberInputSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function saveMe(me: MemberInput): void {
  try {
    storage()?.setItem(ME_KEY, JSON.stringify(MemberInputSchema.parse(me)))
  } catch (err) {
    console.error('Could not remember your name.', err)
  }
}

/* --------------------------------------------------------- room entries */

/** What this device knows about one shared jar. The member key is a secret: it stays in this key only. */
export const SharedEntrySchema = z.object({
  roomId: z.string().min(1).max(80),
  memberId: z.string().min(1).max(80),
  memberKey: z.string().min(8).max(80),
  /** The current invite token. Only the owner has it. */
  linkToken: z.string().min(8).max(80).optional(),
  /** Highest server sequence number applied. */
  seq: z.number().int().min(0),
  /** Per candy id: the stamp and the fingerprint of what the server has. */
  synced: z.record(z.string(), z.object({ rev: RevSchema, hash: z.string() })),
  /** Per candy id: when a local change was first seen and not yet pushed. */
  pending: z.record(z.string(), z.number()),
  members: z.array(MemberRefSchema).max(12),
  ownerId: z.string(),
  joinedAt: z.number(),
})
export type SharedEntry = z.infer<typeof SharedEntrySchema>
/** Entries by local jar id. */
export type SharedMap = Record<string, SharedEntry>

export function newEntry(init: {
  roomId: string
  memberId: string
  memberKey: string
  ownerId: string
  members: MemberRef[]
  now: number
  linkToken?: string
}): SharedEntry {
  return {
    roomId: init.roomId,
    memberId: init.memberId,
    memberKey: init.memberKey,
    ...(init.linkToken ? { linkToken: init.linkToken } : {}),
    seq: 0,
    synced: {},
    pending: {},
    members: init.members,
    ownerId: init.ownerId,
    joinedAt: init.now,
  }
}

/** All entries. One that does not validate is dropped (that jar then loads as personal). */
export function loadShared(): SharedMap {
  try {
    const raw = storage()?.getItem(SHARED_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { version?: number; jars?: Record<string, unknown> }
    if (parsed.version !== 1 || typeof parsed.jars !== 'object' || parsed.jars === null) return {}
    const out: SharedMap = {}
    for (const [jarId, value] of Object.entries(parsed.jars)) {
      const entry = SharedEntrySchema.safeParse(value)
      if (entry.success) out[jarId] = entry.data
    }
    return out
  } catch {
    return {}
  }
}

export function saveShared(map: SharedMap): void {
  try {
    const s = storage()
    if (!s) return
    if (Object.keys(map).length === 0) s.removeItem(SHARED_KEY)
    else s.setItem(SHARED_KEY, JSON.stringify({ version: 1, jars: map }))
  } catch (err) {
    console.error('Could not save shared jar details.', err)
  }
}

export type { Rev }
