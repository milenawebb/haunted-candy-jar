/** POST /api/draft. Thin adapter: every method reaches the handler, which answers 405 for non-POST. */
import { handleDraft } from '../../worker/handlers'
import type { Env } from '../../worker/models'

export const onRequest: PagesFunction<Env> = (context) => handleDraft(context.request, context.env)
