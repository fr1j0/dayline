// Smoke test of the data layer against the real GitHub API:
//   GH_TOKEN=$(gh auth token) npx tsx scripts/smoke.ts
// Prints only counts: never titles, logins or the token.
import { fetchMine } from '../src/data/fetchMine'
import { TokenScopeError } from '../src/data/graphql'
import { buildBoard } from '../src/rules/board'
import { localDate } from '../src/rules/time'
import type { Lane, RowKind } from '../src/domain/types'

const DONE_WINDOW_DAYS = 7

async function main(): Promise<void> {
  const token = process.env.GH_TOKEN
  if (!token) throw new Error('Set GH_TOKEN')
  const today = new Date()
  const since = new Date(today)
  since.setDate(since.getDate() - DONE_WINDOW_DAYS)

  const mine = { assigned: true, reviews: true, created: false, mentions: false, teamReviews: false }
  const data = await fetchMine(token, mine, localDate(since))
  const board = buildBoard({
    items: data.items, reviews: data.reviews, projects: data.projects, mappings: {},
    filterProjectId: null, doneWindowDays: DONE_WINDOW_DAYS, today,
  })

  console.log(`projects: ${data.projects.length}`)
  console.log(`items fetched: ${data.items.length}, reviews fetched: ${data.reviews.length}`)
  for (const row of ['bugs', 'work', 'reviews'] as RowKind[]) {
    console.log(`${row}: ${(['next', 'progress', 'done'] as Lane[]).map((l) => `${l} ${board.cells[row][l].length}`).join(', ')}`)
  }
  console.log(`mode: ${board.mode.kind}, needsYou: ${board.needsYou}`)
}

main().catch((e: unknown) => {
  if (e instanceof TokenScopeError) console.error(`TokenScopeError: missing ${e.missing.join(', ')}`)
  else console.error(e instanceof Error ? `${e.name}: ${e.message}` : 'Unknown error')
  process.exit(1)
})
