/** Copy for the message drafts. Short, friendly, no em dashes. */
export const DRAFT_COPY = {
  loading: 'Brewing a draft...',
  failed: 'The helper could not write one right now. Write your own below.',
  sample: 'Samples are just for show, so the helper stays quiet. Add your own people to use it.',
  review: 'Edit it as you like. You send it yourself from your phone or mail app.',
  noPhone: 'No phone saved. Copy the text instead.',
  noEmail: 'No email saved. Copy the text instead.',
} as const

export const GROUP_COPY = {
  bodyOmitted: 'The message is too long for an email link, so the links carry the subject only. Copy the message and paste it in.',
  batches: 'That is a lot of ghosts for one link, so the list is split into batches. Open each one.',
  noEmails: 'Nobody here has an email yet.',
} as const
