import { useEffect, useRef, useState } from 'react'
import type { PullSignal } from '../../domain/types'
import { reviewMessage } from '../../rules/askForReview'
import { Icon } from '../Icon'

const SAY_MS = 1600
const SAY = { copied: 'Message copied', failed: "Couldn't copy" }

/** Copies the message with its link, or as plain text where the clipboard takes nothing else. */
async function copyMessage(pull: PullSignal): Promise<void> {
  const { text, html } = reviewMessage(pull)
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) return navigator.clipboard.writeText(text)
  await navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([html], { type: 'text/html' }),
    'text/plain': new Blob([text], { type: 'text/plain' }),
  })])
}

/**
 * Asks for a review of my pull request: copies a message to paste to teammates, and says so in its own place for a
 * moment. Dayline sends nothing itself. The button keeps one width, whatever it says, so nothing beside it moves.
 */
export function AskForReview({ pull, named = false }: {
  pull: PullSignal
  /** Says which pull request, where its number is not beside it and there are several. */
  named?: boolean
}) {
  const [said, setSaid] = useState<keyof typeof SAY | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const say = (what: keyof typeof SAY) => {
    setSaid(what)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaid(null), SAY_MS)
  }
  const label = `Ask for review of #${pull.number}`
  return (
    <>
      <button
        type="button" className={said ? `ask ${said}` : 'ask'} aria-label={label}
        onClick={() => { copyMessage(pull).then(() => say('copied'), () => say('failed')) }}
      >
        <Icon name={said === 'copied' ? 'check' : said === 'failed' ? 'alert' : 'copy'} size={12} />
        <span className="ask-t" data-widest={SAY.copied}>{said ? SAY[said] : named ? label : 'Ask for review'}</span>
      </button>
      <span className="vh" role="status">{said && SAY[said]}</span>
    </>
  )
}
