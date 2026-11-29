/**
 * The only module that calls `/api` (Req 8.1). Every function runs only from
 * a user tap, takes an AbortSignal (the Cancel button, Req 8.11), validates
 * the answer with the same zod schemas as the server, and never throws:
 * failures come back as a reason so the caller can use a template instead
 * (Req 8.4). Samples are never sent (Req 9.6).
 */
import type { z } from 'zod'
import {
  DraftResponseSchema,
  ImportResponseSchema,
  type DraftRequest,
  type DraftResponse,
  type GroupDraftRequest,
  type ImportRequest,
  type ImportResponse,
} from '../../../worker/schemas'
import type { PersonCandy } from '../people/personTypes'

export type AiFailure = 'offline' | 'limit' | 'error' | 'aborted'
export type AiResult<T> = { ok: true; data: T } | { ok: false; reason: AiFailure }

/** The longest side of an uploaded screenshot, in px. */
export const IMAGE_MAX_SIDE = 1600

/** AI helpers are for the user's own people only, never for samples (Req 9.6). */
export function canUseAi(person: Pick<PersonCandy, 'isSample'>): boolean {
  return !person.isSample
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

async function post<S extends z.ZodTypeAny>(
  path: string,
  body: unknown,
  schema: S,
  signal: AbortSignal,
): Promise<AiResult<z.infer<S>>> {
  if (signal.aborted) return { ok: false, reason: 'aborted' }
  if (isOffline()) return { ok: false, reason: 'offline' }
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
  } catch {
    if (signal.aborted) return { ok: false, reason: 'aborted' }
    return { ok: false, reason: isOffline() ? 'offline' : 'error' }
  }
  if (res.status === 429) return { ok: false, reason: 'limit' }
  if (!res.ok) return { ok: false, reason: 'error' }
  try {
    const parsed = schema.safeParse(await res.json())
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: 'error' }
  } catch {
    return { ok: false, reason: signal.aborted ? 'aborted' : 'error' }
  }
}

/** Contacts from pasted text or a (downscaled) screenshot. */
export function importContacts(req: ImportRequest, signal: AbortSignal): Promise<AiResult<ImportResponse>> {
  return post('/api/import', req, ImportResponseSchema, signal)
}

/** A personal check-in draft for one Person. */
export function draftMessage(req: DraftRequest, signal: AbortSignal): Promise<AiResult<DraftResponse>> {
  return post('/api/draft', req, DraftResponseSchema, signal)
}

/** One group email for a jar or a tag. */
export function groupDraft(req: GroupDraftRequest, signal: AbortSignal): Promise<AiResult<DraftResponse>> {
  return post('/api/group-draft', req, DraftResponseSchema, signal)
}

/** Fits a w x h image inside `max` on its long side, never upscaling. */
export function fitSize(w: number, h: number, max: number = IMAGE_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

/**
 * Downscales a screenshot to at most 1600 px on the long side and re-encodes
 * it as JPEG on a canvas. That keeps it well under the 4 MB limit and drops
 * any EXIF data (location, device). Rejects when the file is not a readable image.
 */
export async function downscaleImage(file: Blob): Promise<{ imageBase64: string; mime: 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = fitSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close?.()
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
  return { imageBase64: dataUrl.slice(dataUrl.indexOf(',') + 1), mime: 'image/jpeg' }
}
