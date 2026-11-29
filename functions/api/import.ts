/** POST /api/import. Thin adapter: every method reaches the handler, which answers 405 for non-POST. */
import { handleImport } from '../../worker/handlers'
import type { Env } from '../../worker/models'

export const onRequest: PagesFunction<Env> = (context) => handleImport(context.request, context.env)
