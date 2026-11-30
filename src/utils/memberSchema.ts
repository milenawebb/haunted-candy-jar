/**
 * Pure zod schema for a shared jar member as it appears on candies. Kept apart
 * so the data schema and the shared protocol can both use it without importing
 * each other.
 */
import { z } from 'zod'

export const MEMBER_NAME_MAX = 20

/** The 8 member colors. The key is stored, the look is chosen on the device. */
export const MEMBER_COLOR_KEYS = ['pumpkin', 'grape', 'slime', 'moon', 'berry', 'mist', 'candle', 'ember'] as const
export type MemberColor = (typeof MEMBER_COLOR_KEYS)[number]
export const MemberColorSchema = z.enum(MEMBER_COLOR_KEYS)

export const MemberNameSchema = z.string().trim().min(1).max(MEMBER_NAME_MAX)

/** A member as shown on candies and in lists. */
export const MemberRefSchema = z.object({
  id: z.string().min(1).max(80),
  name: MemberNameSchema,
  color: MemberColorSchema,
})
export type MemberRef = z.infer<typeof MemberRefSchema>
