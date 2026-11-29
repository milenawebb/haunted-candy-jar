/**
 * The AI endpoint handlers: plain `(request, env) => Response` functions,
 * with bindings injected through `env` so they stay testable. The Pages
 * Functions in functions/api/ are thin adapters over these.
 */
import { errorResponse, pipeline } from './http'
import type { Env } from './models'
import { dailyRateCheck } from './rateLimit'
import { DraftRequestSchema, GroupDraftRequestSchema, ImportRequestSchema } from './schemas'

const limited = dailyRateCheck()

export function handleImport(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, ImportRequestSchema, limited, async () => errorResponse('not_ready', 501))
}

export function handleDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, DraftRequestSchema, limited, async () => errorResponse('not_ready', 501))
}

export function handleGroupDraft(request: Request, env: Env): Promise<Response> {
  return pipeline(request, env, GroupDraftRequestSchema, limited, async () => errorResponse('not_ready', 501))
}
