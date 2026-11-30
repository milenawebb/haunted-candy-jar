import { z } from 'zod'

/**
 * The page CSP has no 'unsafe-eval'. Zod would otherwise probe `new Function("")`
 * once, which is caught but shows up as a CSP violation in the console. Jitless
 * mode skips the probe and uses the normal (slightly slower) parser.
 * Import this before anything that parses.
 */
z.config({ jitless: true })
