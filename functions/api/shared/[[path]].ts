/** /api/shared/*: shared jar calls and the live WebSocket. Thin adapter over the gate in worker/shared/http.ts. */
import type { Env } from '../../../worker/models'
import { handleShared } from '../../../worker/shared/http'

export const onRequest: PagesFunction<Env> = (context) => handleShared(context.request, context.env)
