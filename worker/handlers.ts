/**
 * The AI endpoint handlers: plain `(request, env) => Response` functions,
 * with bindings injected through `env` so they stay testable. The Pages
 * Functions in functions/api/ are thin adapters over these.
 */
import { errorResponse, pipeline, type RateCheck } from './http'
import type { Env } from './models'
import { DraftRequestSchema, GroupDraftRequestSchema, ImportRequestSchema } from './schemas'

/** Placeholder until the rate limiter lands (task 29): fails closed. */
const notYetLimited: RateCheck = async () => {
  throw new Error('rate limiter missing')
}

export function handleImport(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, ImportRequestSchema, notYetLimited, async () => errorResponse('not_ready', 501))
}

export function handleDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, DraftRequestSchema, notYetLimited, async () => errorResponse('not_ready', 501))
}

export function handleGroupDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, GroupDraftRequestSchema, notYetLimited, async () => errorResponse('not_ready', 501))
}
