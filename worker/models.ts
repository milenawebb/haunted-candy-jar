/**
 * Workers AI model choice and the bindings the handlers need.
 *
 * Model IDs were checked against the Cloudflare Workers AI docs (models
 * catalog and the JSON Mode list) when this endpoint was built:
 * - Text: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. A fast fp8 build of
 *   Llama 3.3 70B that supports JSON Mode (`response_format`), good at pulling
 *   contacts out of messy pasted text and at short friendly drafts.
 * - Vision (screenshot import): `@cf/mistralai/mistral-small-3.1-24b-instruct`.
 *   Mistral Small 3.1 (Apache 2.0) reads images and needs no separate license
 *   acceptance on the account, unlike Llama 3.2 Vision (error 5016 until the
 *   account sends `prompt: "agree"`). The image goes in the user message as an
 *   OpenAI-style `image_url` part with a data URL; tested end to end with a
 *   fake contact list screenshot (4 of 4 people read correctly).
 * Both are overridable with the MODEL_TEXT and MODEL_VISION vars in
 * wrangler.toml, so a newer model is a config change, not a code change.
 */

export const DEFAULT_MODEL_TEXT = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
export const DEFAULT_MODEL_VISION = '@cf/mistralai/mistral-small-3.1-24b-instruct'

/** The slice of the Workers AI binding the handlers use (kept structural so tests can mock it). */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>
}

/** The slice of a KV namespace the rate limiter uses. */
export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

/** The slice of a Durable Object namespace the shared jar gate uses (the real binding fits it). */
export interface RoomsBinding {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(request: Request): Promise<Response> }
}
/** Bindings and vars from wrangler.toml (and the RATE_SALT dashboard secret). */
export interface Env {
  AI?: AiBinding
  /** Durable Object namespace of the rooms Worker (shared jars). */
  ROOMS?: RoomsBinding
  RATE?: KvLike
  AI_DAILY_LIMIT?: string
  MODEL_TEXT?: string
  MODEL_VISION?: string
  /** Set in the Cloudflare dashboard as a secret. Never in the repo. */
  RATE_SALT?: string
}

export function textModel(env: Env): string {
  return env.MODEL_TEXT?.trim() || DEFAULT_MODEL_TEXT
}

export function visionModel(env: Env): string {
  return env.MODEL_VISION?.trim() || DEFAULT_MODEL_VISION
}
