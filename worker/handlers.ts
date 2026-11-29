/**
 * The AI endpoint handlers: plain `(request, env) => Response` functions,
 * with bindings injected through `env` so they stay testable. The Pages
 * Functions in functions/api/ are thin adapters over these.
 */
import { errorResponse, json, pipeline, withTimeout } from './http'
import { importRowsFrom, lenientJson } from './importRows'
import { textModel, visionModel, type Env } from './models'
import { IMPORT_JSON_SCHEMA, importImageMessages, importTextMessages } from './prompts'
import { dailyRateCheck, utcDay } from './rateLimit'
import { DraftRequestSchema, GroupDraftRequestSchema, ImportRequestSchema, ImportResponseSchema } from './schemas'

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

export function handleDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, DraftRequestSchema, limited, async () => errorResponse('not_ready', 501))
}

export function handleGroupDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, GroupDraftRequestSchema, limited, async () => errorResponse('not_ready', 501))
}
