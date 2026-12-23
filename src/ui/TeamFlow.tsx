import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Person, TeamHistory } from '../domain/types'
import { formatDuration } from '../rules/engineering'
import { teamHours } from '../rules/hours'
import { teamMetrics, type TeamMetrics, type TeamPair, type TeamWait } from '../rules/team'
import { clockTime, rateLimitText } from '../rules/time'
import { Avatar } from './board/Card'
import { Cell, fig, Panel } from './FlowPanels'
import { FlowWaiting } from './FlowWaiting'
import { MergedAlone } from './MergedAlone'
import { TeamHoursPanel } from './TeamHoursPanel'

/** A review that has waited for this long is worth a nudge: past a night between two working days. */
const LONG_MS = 18 * 3_600_000
const YOURS_SHOWN = 5
const OTHERS_SHOWN = 4
const REPOS_OFFERED = 6
const COLOURS = 6

/** Everyone's colour, by their login in lower case. */
type Colours = Map<string, number>
/** What a row needs of the whole: who you are, everyone's colour, and the most there is of anything. */
interface Shared { viewer: string; colour: Colours; most: number }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const pairsOf = (m: TeamMetrics) => [...m.yours, ...m.others.flatMap((g) => g.pairs)]
/** Your teammates, those you review with first, each with a colour of their own while there are enough. */
function coloursOf(logins: string[], viewer: string): Colours {
  const mates = [...new Set(logins.map((l) => l.toLowerCase()))].filter((l) => !same(l, viewer))
  return new Map(mates.map((l, i) => [l, i]))
}
const colourOf = ({ viewer, colour }: Pick<Shared, 'viewer' | 'colour'>, login: string) => (same(login, viewer) ? 'gt-you' : `gt-${(colour.get(login.toLowerCase()) ?? 0) % COLOURS}`)

function waitText({ author, reviewer, kind, count }: TeamWait, viewer: string): string {
  const whose = same(author, viewer) ? 'yours' : `${author}’s`
  const what = kind === 'again' ? 'another look' : `asked ${same(reviewer, viewer) ? 'you' : reviewer}`
  return `${count} of ${whose}, ${what}`
}
function Wait({ wait, viewer }: { wait: TeamWait; viewer: string }) {
  const [what, long] = [waitText(wait, viewer), `, ${formatDuration(wait.ms)}`]
  return <span className={wait.ms >= LONG_MS ? 'gt-wait due' : 'gt-wait'} title={what + long}><span>{what}</span><span>{long}</span></span>
}

const Who = ({ person, name, side = false }: { person: Person; name: string; side?: boolean }) => (
  <div className={side ? 'gt-who gt-side' : 'gt-who'}><span aria-hidden="true"><Avatar key={person.login} person={person} /></span><span title={person.login}>{name}</span></div>
)

function Bar({ n, side, shared, login }: { n: number; side: 'l' | 'r'; shared: Shared; login: string }) {
  const bar = n > 0 && <i style={{ '--of': n / shared.most } as CSSProperties} />
  return <span className={`gt-bar ${side} ${colourOf(shared, login)}`} aria-hidden="true">{side === 'l' ? <>{n > 0 && n}{bar}</> : <>{bar}{n > 0 && n}</>}</span>
}

/** One person and those they share reviews with, a row each. */
function Side({ person, pairs, shared }: { person: Person; pairs: TeamPair[]; shared: Shared }) {
  const you = same(person.login, shared.viewer)
  return (
    <div className="gt-set">
      <Who person={person} name={you ? 'You' : person.login} side />
      <ul className="gt-pairs">
        {pairs.map((p) => (
          <li key={p.right.login} className="gt-row gt-pair">
            <span className="vh">
              {you
                ? `You reviewed ${p.gave} of ${p.right.login}’s, ${p.right.login} reviewed ${p.got} of yours.`
                : `${p.left.login} reviewed ${p.gave} of ${p.right.login}’s, ${p.right.login} reviewed ${p.got} of ${p.left.login}’s.`}
            </span>
            <Bar n={p.gave} side="l" shared={shared} login={p.left.login} />
            <Bar n={p.got} side="r" shared={shared} login={p.right.login} />
            <Who person={p.right} name={p.right.login} />
            <div className="gt-waits">
              {p.waits.map((w) => <Wait key={`${w.reviewer} ${w.kind}`} wait={w} viewer={shared.viewer} />)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

const More = ({ rest, all, onAll }: { rest: number; all: boolean; onAll(all: boolean): void }) => (
  rest > 0 && <button type="button" className="mt-retry gt-more" onClick={() => onAll(!all)}>{all ? 'Show fewer' : `${rest} more`}</button>
)

/** Who reviews whose: a bar each way for every two people, you first, and what waits between them. */
function GiveAndTake({ m, viewer, colour }: { m: TeamMetrics; viewer: string; colour: Colours }) {
  const [allYours, setAllYours] = useState(false)
  const [allOthers, setAllOthers] = useState(false)
  const shared: Shared = { viewer, colour, most: Math.max(1, ...pairsOf(m).flatMap((p) => [p.gave, p.got])) }
  const count = m.others.reduce((sum, g) => sum + g.pairs.length, 0)
  // The first rows across the groups; a group with none of them waits with the rest.
  let room = allOthers ? count : OTHERS_SHOWN
  const others = m.others.map((g) => {
    const pairs = g.pairs.slice(0, room)
    room -= pairs.length
    return { ...g, pairs }
  }).filter((g) => g.pairs.length > 0)
  return (
    <Panel title="Give and take" aside="each bar is what that person reviewed for the other" wide>
      {m.yours.length + count === 0 && <p className="mt-none">No reviews between people here in the last 4 weeks</p>}
      {m.yours.length > 0 && (
        <>
          <div className="gt-heads">
            <h3>You and your teammates</h3>
            <div className="gt-row" aria-hidden="true"><span className="l">you reviewed</span><span className="r">they reviewed</span><span /><span className="w">Waiting now</span></div>
          </div>
          <Side person={m.yours[0].left} pairs={allYours ? m.yours : m.yours.slice(0, YOURS_SHOWN)} shared={shared} />
          <More rest={m.yours.length - YOURS_SHOWN} all={allYours} onAll={setAllYours} />
        </>
      )}
      {count > 0 && (
        <>
          <div className="gt-heads"><h3>Between teammates</h3></div>
          {others.map((g) => <Side key={g.person.login} person={g.person} pairs={g.pairs} shared={shared} />)}
          <More rest={count - OTHERS_SHOWN} all={allOthers} onAll={setAllOthers} />
        </>
      )}
    </Panel>
  )
}

function Strip({ m }: { m: TeamMetrics }) {
  const { anyone, named } = m.waiting
  return (
    <section className="mt-panel mt-strip mt-wide" aria-label="Your team at a glance">
      <Cell title="Reviews" definition="given to each other" value={String(m.reviews)}>between {fig(m.people)} people</Cell>
      <Cell title="Waiting now" definition="for a review" value={String(anyone + named)}>
        {anyone + named === 0 ? 'nothing waits' : <>{fig(anyone)} for anyone, {fig(named)} for one person</>}
      </Cell>
      <Cell title="With a teammate" definition="reviewed or commented on" value={String(m.together)}>of {fig(m.merged)} PRs merged</Cell>
    </section>
  )
}

/**
 * Flow's Team view: how the people of one repository review each other, over the last four weeks. It is about the give and
 * take between them, so it ranks nobody and times nobody. `fresh` changes when the board's data does, and it is read
 * again then (from memory for ten minutes); while GitHub limits reading (`pausedUntil`) it waits.
 */
export function TeamFlow({ repo, repos, viewer, now, fresh, pausedUntil, read, onRepo, onOpen, onClose }: {
  repo: string | null; repos: string[]; viewer: string; now: Date; fresh: unknown; pausedUntil: string | null
  read(repo: string): Promise<TeamHistory>; onRepo(repo: string): void; onOpen(url: string): void; onClose(): void
}) {
  const [loaded, setLoaded] = useState<{ repo: string; data: TeamHistory } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const paused = pausedUntil !== null
  useEffect(() => {
    if (repo === null || paused) return
    let current = true
    setFailed(null)
    read(repo).then((data) => { if (current) setLoaded({ repo, data }) }, () => { if (current) setFailed(repo) })
    return () => { current = false }
  }, [repo, paused, read, fresh, tries])
  const data = loaded !== null && loaded.repo === repo ? loaded.data : null
  const m = useMemo(() => data && teamMetrics(data, viewer, now), [data, viewer, now])
  const [hours, colour] = useMemo(() => {
    if (!m || !data) return [[], new Map<string, number>()]
    const mates = pairsOf(m).flatMap((p) => [p.right.login, p.left.login])
    const rows = teamHours(data, viewer, mates, now)
    return [rows, coloursOf([...mates, ...rows.map((r) => r.person.login)], viewer)]
  }, [m, data, viewer, now])
  const retry = () => setTries((n) => n + 1)
  const broken = failed !== null && failed === repo

  if (repo === null) {
    return (
      <div className="mt-scroll">
        <div className="gt-grid">
          <Panel title="One repository at a time" wide>
            <div className="gt-pick">
              <p>Choose whose reviews to look at.</p>
              {repos.slice(0, REPOS_OFFERED).map((r) => <button key={r} type="button" className="mt-retry" onClick={() => onRepo(r)}>{r}</button>)}
            </div>
          </Panel>
        </div>
      </div>
    )
  }
  if (!m || !data) {
    return paused || broken
      ? <div className="mt-scroll fw-host"><FlowWaiting until={pausedUntil} what="your team's reviews" onRetry={retry} onClose={onClose} /></div>
      : (
        <div className="mt-scroll">
          <div className="mt-grid mt-bones" role="status" aria-label="Loading your team">
            <i className="sk-line mt-wide strip" aria-hidden="true" /><i className="sk-line mt-wide" aria-hidden="true" />
          </div>
        </div>
      )
  }
  return (
    <>
      <div className="mt-scroll"><div className="gt-grid">
        <Strip m={m} />
        <GiveAndTake key={repo} m={m} viewer={viewer} colour={colour} />
        <div className="gt-beside">
          <TeamHoursPanel rows={hours} viewer={viewer} tone={(login) => colourOf({ viewer, colour }, login)} />
          <MergedAlone key={repo} m={m} viewer={viewer} onOpen={onOpen} />
        </div>
      </div></div>
      <footer className="mt-foot">
        <span>From GitHub, fetched {clockTime(data.fetchedAt)}.</span>
        <span>Bots are not counted, and a PR counts once per reviewer. Another look: new commits since that person’s review. Usual hours come from when people commit, review and comment.</span>
        {data.truncated && <span>More than GitHub gives at once, so the oldest are missing.</span>}
        {(broken || paused) && (
          <div className="mt-failed" role="alert">
            {pausedUntil !== null
              ? rateLimitText(pausedUntil)
              : <><span>Couldn't load your team's reviews.</span><button type="button" className="mt-retry" onClick={retry}>Try again</button></>}
          </div>
        )}
      </footer>
    </>
  )
}
