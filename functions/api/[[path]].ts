/** Any other /api/* path: 404 JSON, so the SPA fallback never answers an API path with HTML. */
import { notFound } from '../../worker/http'

export const onRequest: PagesFunction = () => notFound()
