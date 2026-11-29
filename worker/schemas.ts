/**
 * Zod schemas for the AI endpoints: what a request may carry and what the
 * client may get back. Pure, shared by the server and the client.
 */
import { z } from 'zod'

/** Total request body limit (bytes). */
export const MAX_BODY_BYTES = 4 * 1024 * 1024
export const IMPORT_TEXT_MAX = 20_000
export const IMPORT_ROWS_MAX = 50
export const DRAFT_NOTES_MAX = 500
export const DRAFT_RECENT_MAX = 5
export const DRAFT_ENTRY_NOTE_MAX = 140
export const GROUP_CONTEXT_MAX = 500
export const GROUP_NAMES_MAX = 50
export const DRAFT_BODY_MAX = 2000
export const DRAFT_SUBJECT_MAX = 200

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const TONES = ['warm', 'playful', 'brief'] as const
export type Tone = (typeof TONES)[number]

export const ImportRequestSchema = z.union([
  z.object({ text: z.string().trim().min(1).max(IMPORT_TEXT_MAX) }).strict(),
  z
    .object({
      imageBase64: z.string().min(16).regex(/^[A-Za-z0-9+/=]+$/, 'base64 only'),
      mime: z.enum(IMAGE_MIMES),
    })
    .strict(),
])
export type ImportRequest = z.infer<typeof ImportRequestSchema>

export const DraftRequestSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    notes: z.string().max(DRAFT_NOTES_MAX),
    recent: z
      .array(
        z
          .object({
            type: z.enum(['call', 'text', 'email', 'other', 'note']),
            at: z.number().finite(),
            note: z.string().max(DRAFT_ENTRY_NOTE_MAX).optional(),
          })
          .strict(),
      )
      .max(DRAFT_RECENT_MAX),
    channel: z.enum(['text', 'email']),
    tone: z.enum(TONES),
  })
  .strict()
export type DraftRequest = z.infer<typeof DraftRequestSchema>

export const GroupDraftRequestSchema = z
  .object({
    groupName: z.string().trim().min(1).max(40),
    context: z.string().max(GROUP_CONTEXT_MAX),
    channel: z.literal('email'),
    tone: z.enum(TONES),
    firstNames: z.array(z.string().trim().min(1).max(80)).max(GROUP_NAMES_MAX).optional(),
  })
  .strict()
export type GroupDraftRequest = z.infer<typeof GroupDraftRequestSchema>

/** One imported contact as the client receives it. */
export const ImportedContactSchema = z.object({
  name: z.string(),
  phone: z.string().optional(),
  email: z.string().optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
  /** Local "yyyy-mm-dd" of the last contact when the source showed one. */
  lastContacted: z.string().optional(),
})
export type ImportedContact = z.infer<typeof ImportedContactSchema>

export const ImportResponseSchema = z.object({
  contacts: z.array(ImportedContactSchema).max(IMPORT_ROWS_MAX),
  dropped: z.number().int().min(0),
})
export type ImportResponse = z.infer<typeof ImportResponseSchema>

export const DraftResponseSchema = z.object({
  subject: z.string().max(DRAFT_SUBJECT_MAX).optional(),
  body: z.string().min(1).max(DRAFT_BODY_MAX),
})
export type DraftResponse = z.infer<typeof DraftResponseSchema>

/** Error body of every failed call. */
export const ErrorResponseSchema = z.object({ error: z.string(), message: z.string() })
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>
