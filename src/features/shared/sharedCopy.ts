/**
 * The privacy words for personal and shared jars, in one place so the intro,
 * How it works, Settings, the share and join dialogs all say the same thing.
 * No em dashes, short and plain.
 */
export const PRIVACY_PERSONAL = 'Personal jars stay on your device.'
export const PRIVACY_SHARED = 'Shared jars are stored on Cloudflare so members can see them.'
/** Both sentences, for places that have room for them. */
export const PRIVACY_BOTH = `${PRIVACY_PERSONAL} ${PRIVACY_SHARED}`

/** The extra intro card. */
export const INTRO_SHARE_TEXT =
  'Personal jars stay on your device. Share a jar with a private link, and it is stored on Cloudflare so members can see it.'

/** The How it works lines about sharing. */
export const SHARING_LINES: readonly string[] = [
  'Sharing: open Jar options, tap Share this jar, and send the link or QR code. Everyone picks a first name and a color, with no account.',
  'In a shared jar, each candy shows a small bubble of who added it, or who it is for.',
  PRIVACY_BOTH,
]
