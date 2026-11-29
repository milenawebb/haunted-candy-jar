/**
 * The AI endpoint handlers: plain `(request, env) => Response` functions,
 * with bindings injected through `env` so they stay testable. The Pages
 * Functions in functions/api/ are thin adapters over these.
 */
import { errorResponse, json, pipeline, withTimeout } from './http'
import { importRowsFrom, lenientJson } from './importRows'
import { textModel, visionModel, type Env } from './models'
import { IMPORT_JSON_SCHEMA, draftMessages, groupDraftMessages, importImageMessages, importTextMessages } from './prompts'
import { dailyRateCheck, utcDay } from './rateLimit'
import {
  DRAFT_BODY_MAX,
  DRAFT_SUBJECT_MAX,
  DraftRequestSchema,
  DraftResponseSchema,
  GroupDraftRequestSchema,
  ImportRequestSchema,
  ImportResponseSchema,
  type DraftResponse,
} from './schemas'

const limited = dailyRateCheck()

const DAY_MS = 86_400_000

/**
 * POST /api/import: `{ text }` or `{ imageBase64, mime }` to
 * `{ contacts, dropped }`. Text goes to the text model in JSON Mode; an image
 * goes to the vision model. Either way the reply is parsed leniently and every
 * row is validated with the Person rules (worker/importRows.ts).
 */
export function handleImport(request: Request, env: Env, now: () => number = Date.now): Promise<Response> {
  return pipeline(request, env, ImportRequestSchema, limited, async (body) => {
    const t = now()
    const today = utcDay(t)
    const ai = env.AI!
    const output = await withTimeout(
      'text' in body
        ? ai.run(textModel(env), {
            messages: importTextMessages(body.text, today),
            response_format: { type: 'json_schema', json_schema: IMPORT_JSON_SCHEMA },
            max_tokens: 4096,
          })
        : ai.run(visionModel(env), {
            messages: importImageMessages(today),
            image: `data:${body.mime};base64,${body.imageBase64}`,
            max_tokens: 4096,
          }),
    )
    const result = importRowsFrom(output, utcDay(t + DAY_MS))
    // Nothing usable at all (no rows and nothing dropped) means the reply was not JSON.
    if (result.contacts.length === 0 && result.dropped === 0 && lenientJson(output) === null) {
      return errorResponse('bad_output', 502)
    }
    return json(ImportResponseSchema.parse(result))
  })
}

/** Plain text of a model reply (`{ response: string }` or a bare string). */
function replyText(output: unknown): string {
  if (typeof output === 'string') return output
  const r = (output as { response?: unknown } | null)?.response
  return typeof r === 'string' ? r : ''
}

/**
 * A model reply as `{ subject?, body }`: an optional first "Subject: ..."
 * line, em and en dashes turned into commas (the app's copy has none), and
 * the lengths clamped. Null when nothing is left.
 */
export function parseDraft(output: unknown, wantSubject: boolean): DraftResponse | null {
  let text = replyText(output)
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/^```[a-z]*\n?|```$/g, '')
    .trim()
  let subject: string | undefined
  const m = /^\s*subject\s*:\s*(.+)\n+/i.exec(text)
  if (m) {
    subject = m[1]!.trim().slice(0, DRAFT_SUBJECT_MAX)
    text = text.slice(m[0].length).trim()
  }
  const body = text.slice(0, DRAFT_BODY_MAX).trim()
  if (!body) return null
  return wantSubject ? { subject: subject || 'Checking in', body } : { body }
}

/** POST /api/draft: a personal check-in for one Person, from first name, notes and up to 5 recent entries. */
export function handleDraft(request: Request, env: Env, now: () => number = Date.now): Promise<Response> {
  return pipeline(request, env, DraftRequestSchema, limited, async (body) => {
    const output = await withTimeout(
      env.AI!.run(textModel(env), { messages: draftMessages(body, now()), max_tokens: 400, temperature: 0.7 }),
    )
    const draft = parseDraft(output, body.channel === 'email')
    return draft ? json(DraftResponseSchema.parse(draft)) : errorResponse('bad_output', 502)
  })
}

/** POST /api/group-draft: one BCC-friendly email for a jar or a tag, `{ subject, body }`. */
export function handleGroupDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, GroupDraftRequestSchema, limited, async (body) => {
    const output = await withTimeout(
      env.AI!.run(textModel(env), { messages: groupDraftMessages(body), max_tokens: 500, temperature: 0.7 }),
    )
    const draft = parseDraft(output, true)
    return draft ? json(DraftResponseSchema.parse(draft)) : errorResponse('bad_output', 502)
  })
}
