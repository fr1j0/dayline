import type { PullSignal } from '../domain/types'

/** Whether to offer asking for a review: my own open pull request, out of draft and not approved yet. */
export const canAsk = (p: PullSignal, viewer: string): boolean =>
  !!p.author && p.author === viewer && p.state === 'open' && !p.isDraft && p.reviewDecision !== 'approved'

const CHECKS: Record<PullSignal['checks'], string | null> = {
  pass: 'checks passing', pending: 'checks running', fail: 'checks failing', none: null,
}
const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ENTITY[c])

/**
 * The message that asks teammates for a review, to paste into a chat: with the title as a link where formatting is
 * taken (`html`), and with the address on its own line where it is not (`text`). Asking again after changes were
 * requested asks for another look.
 */
export function reviewMessage(p: PullSignal): { text: string; html: string } {
  const repo = /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\//.exec(p.url)?.[1]
  const ref = repo ? `${repo} #${p.number}` : `#${p.number}`
  const title = p.title ?? ref
  const ask = p.reviewDecision === 'changes_requested' ? 'Ready for another look:' : 'Review please:'
  // Only a check that blocks merging fails here: one that does not is said apart, so the message holds back nothing.
  const optional = p.optional?.length ? `, ${p.optional.length} optional failing` : ''
  const checks = CHECKS[p.checks] ? ` · ${CHECKS[p.checks]}${optional}` : ''
  return {
    text: `${ask} ${title}\n${p.url}\n${ref}${checks}`,
    html: `<b>${ask}</b> <a href="${escape(p.url)}">${escape(title)}</a><br><code>${escape(ref)}</code>${checks}`,
  }
}
