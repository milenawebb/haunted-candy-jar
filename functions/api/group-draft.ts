/** POST /api/group-draft. Thin adapter: every method reaches the handler, which answers 405 for non-POST. */
import { handleGroupDraft } from '../../worker/handlers'
import type { Env } from '../../worker/models'

export const onRequest: PagesFunction<Env> = (context) => handleGroupDraft(context.request, context.env)
