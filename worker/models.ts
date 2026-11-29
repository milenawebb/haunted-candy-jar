/**
 * Workers AI model choice and the bindings the handlers need.
 *
 * Model IDs were checked against the Cloudflare Workers AI docs (models
 * catalog and the JSON Mode list) when this endpoint was built:
 * - Text: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. A fast fp8 build of
 *   Llama 3.3 70B that supports JSON Mode (`response_format`), good at pulling
 *   contacts out of messy pasted text and at short friendly drafts.
 * - Vision: `@cf/meta/llama-3.2-11b-vision-instruct`. Takes a base64 data URL
 *   in `image`. The account must accept Meta's license once (a single request
 *   with `prompt: "agree"`) before first use; see the deploy notes.
 * Both are overridable with the MODEL_TEXT and MODEL_VISION vars in
 * wrangler.toml, so a newer model is a config change, not a code change.
 */

export const DEFAULT_MODEL_TEXT = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
export const DEFAULT_MODEL_VISION = '@cf/meta/llama-3.2-11b-vision-instruct'

/** The slice of the Workers AI binding the handlers use (kept structural so tests can mock it). */
export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>
}

/** The slice of a KV namespace the rate limiter uses. */
export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

/** Bindings and vars from wrangler.toml (and the RATE_SALT dashboard secret). */
export interface Env {
  AI?: AiBinding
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
