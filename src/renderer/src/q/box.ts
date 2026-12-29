/**
 * Q's message box outlives the app, like his other boxes (state/drafts.ts): the words, what they
 * were for (a trade, a rule, a question), and the pictures or the analysis hanging on it. Loaded
 * once the window has its drafts (state/pageStore.ts).
 */
import { z } from 'zod'
import { draft, keepDraft } from '../state/drafts'
import { hasDraft, putBack, q, useQ, type Box } from './memory'

const KEY = 'q'
/** A picture is large: each has a draft of its own, written once. */
const PICTURES = ['q-picture-1', 'q-picture-2']
const lane = z.enum(['ask', 'log', 'followup', 'remember'])
/** What of it cannot be read is left out, and the rest comes back. */
const kept = z.object({
  draft: z.string().catch(''),
  lane: lane.catch('ask'),
  link: z.string().catch(''),
  flow: z.string().catch(''),
  pendingVoice: z.object({ raw: z.string(), draft: z.string(), lane }).optional().catch(undefined),
  review: z.object({ id: z.string(), header: z.string() }).optional().catch(undefined)
})

function left(): Box {
  let raw: unknown = {}
  try {
    raw = JSON.parse(draft(KEY) ?? '{}')
  } catch {
    // The pictures may still be there.
  }
  return { ...(kept.safeParse(raw).data ?? kept.parse({})), images: PICTURES.flatMap((key) => draft(key) ?? []) }
}
const before = left()
if (hasDraft(before)) putBack(before, q().warning)

const PARTS = ['draft', 'lane', 'link', 'flow', 'pendingVoice', 'review', 'images'] as const
useQ.subscribe((now, was) => {
  if (PARTS.every((part) => now[part] === was[part])) return
  const { draft, lane, link, flow, pendingVoice, review, images } = now
  keepDraft(KEY, hasDraft(now) ? JSON.stringify({ draft, lane, link, flow, pendingVoice, review }) : null)
  PICTURES.forEach((key, i) => keepDraft(key, images[i] ?? null))
})
