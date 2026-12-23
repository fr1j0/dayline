import { useState, type CSSProperties } from 'react'
import type { TeamMetrics } from '../rules/team'
import { fig, Panel } from './FlowPanels'
import { PullLink } from './PullLink'

const SHOWN = 3

/** Merged pull requests no other person reviewed or commented on: how they got in, and those their own author merged. */
export function MergedAlone({ m, viewer, onOpen }: { m: TeamMetrics; viewer: string; onOpen(url: string): void }) {
  const [all, setAll] = useState(false)
  const { bot, other, author } = m.alone
  const parts: [tone: string, count: number, label: string][] = [
    ['al-with', m.together, 'with a teammate'], ['al-bot', bot, 'by a bot'], ['al-author', author.length, 'by their author'],
    ...(other > 0 ? [['al-other', other, 'by someone else'] as [string, number, string]] : []),
  ]
  const rest = author.length - SHOWN
  return (
    <Panel title="Merged without a teammate" aside={m.merged > 0 && `${m.merged - m.together} of ${m.merged} PRs`} wide>
      {m.merged === 0
        ? <p className="mt-none">Nothing merged in the last 4 weeks</p>
        : (
          <>
            <div className="al-bar" aria-hidden="true">
              {parts.filter(([, n]) => n > 0).map(([tone, n]) => <i key={tone} className={tone} style={{ '--n': n } as CSSProperties} />)}
            </div>
            <ul className="al-key">{parts.map(([tone, n, label]) => <li key={tone}><i className={tone} aria-hidden="true" />{fig(n)}{` ${label}`}</li>)}</ul>
            {m.together === m.merged && <p className="mt-none">A teammate looked at every one</p>}
            {author.length > 0 && (
              <table className="al-list">
                <caption>Merged by their author, biggest first</caption>
                <colgroup><col className="who" /><col /><col className="n" /></colgroup>
                <thead className="vh"><tr><th scope="col">Author</th><th scope="col">Pull request</th><th scope="col">Size</th></tr></thead>
                <tbody>
                  {(all ? author : author.slice(0, SHOWN)).map((p) => (
                    <tr key={p.url}>
                      <td className="who" title={p.author.login}>{p.author.login.toLowerCase() === viewer.toLowerCase() ? 'You' : p.author.login}</td>
                      <td className="t"><span><span title={p.title}>{p.title}</span><PullLink number={p.number} title={p.title} url={p.url} onOpen={onOpen} /></span></td>
                      <td className="n">{p.lines.toLocaleString('en')} {p.lines === 1 ? 'line' : 'lines'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {rest > 0 && <button type="button" className="mt-retry gt-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${rest} more`}</button>}
          </>
        )}
    </Panel>
  )
}
