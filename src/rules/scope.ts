import type { MetricsHistory, WorkItem } from '../domain/types'
import { openWork } from './engineering'

/** The repositories Metrics counts: `owner/repo`, or `owner/*` for all of an owner's, now and later. Empty is all there are. */
export type Scope = string[]
export interface ScopeRepo { key: string; name: string; count: number }
export interface ScopeGroup { key: string; owner: string; count: number; repos: ScopeRepo[] }

const ownerOf = (repo: string) => repo.slice(0, repo.indexOf('/'))
const allOf = (repo: string) => `${ownerOf(repo)}/*`
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const has = (scope: Scope, key: string) => scope.some((k) => same(k, key))
/** The repository an issue is in, which its address says. */
const repoOf = (url: string) => new URL(url).pathname.split('/').slice(1, 3).join('/')

/** Each once, whatever its capitals, and no repository beside all of its owner's. */
export const tidyScope = (scope: Scope): Scope => (
  scope.filter((k, n) => scope.findIndex((other) => same(other, k)) === n && (k.endsWith('/*') || !has(scope, allOf(k)))))

export const inScope = (repo: string, scope: Scope): boolean => scope.length === 0 || has(scope, repo) || has(scope, allOf(repo))

/** What the page is made of, held to the repositories chosen: every list, before anything is measured. */
export function narrowTo(history: MetricsHistory, items: WorkItem[], scope: Scope): { history: MetricsHistory; items: WorkItem[] } {
  if (scope.length === 0) return { history, items }
  const kept = <T extends { repo: string }>(list: T[]) => list.filter((x) => inScope(x.repo, scope))
  return {
    history: {
      ...history, merged: kept(history.merged), closedIssues: history.closedIssues.filter((i) => inScope(repoOf(i.url), scope)),
      requests: kept(history.requests), openPulls: kept(history.openPulls),
    },
    items: kept(items),
  }
}

const mostFirst = <T extends { count: number }>(name: (x: T) => string) => (a: T, b: T) => (
  b.count - a.count || name(a).localeCompare(name(b), 'en', { sensitivity: 'base' }))

/**
 * What there is to choose from: each owner with anything of yours, and their repositories, most first, counting what the
 * page can show: merged and open pull requests, issues closed as completed or open, and review requests. What was chosen and has nothing now stays, with 0.
 */
export function scopeGroups(history: MetricsHistory, items: WorkItem[], scope: Scope): ScopeGroup[] {
  const groups = new Map<string, ScopeGroup & { byName: Map<string, ScopeRepo> }>()
  const add = (repo: string, count: number) => {
    const key = ownerOf(repo).toLowerCase()
    const group = groups.get(key) ?? { key: allOf(repo), owner: ownerOf(repo), count: 0, repos: [], byName: new Map() }
    groups.set(key, group)
    group.count += count
    const name = repo.slice(repo.indexOf('/') + 1)
    if (name === '*') return
    const one = group.byName.get(name.toLowerCase()) ?? { key: repo, name, count: 0 }
    group.byName.set(name.toLowerCase(), one)
    one.count += count
  }
  for (const x of [...history.merged, ...history.requests, ...history.openPulls]) add(x.repo, 1)
  for (const i of history.closedIssues) if (i.closedReason === 'completed') add(repoOf(i.url), 1)
  // The history has counted the open pull requests; the board may know of one it does not.
  for (const i of openWork(items)) add(i.repo, i.kind === 'issue' ? 1 : 0)
  for (const key of scope) add(key, 0)
  return [...groups.values()].map(({ byName, ...group }) => ({ ...group, repos: [...byName.values()].sort(mostFirst((r) => r.name)) }))
    .sort(mostFirst((g) => g.owner))
}

/**
 * A repository or an owner ticked, or unticked again. An owner takes the place of their repositories ticked one by one;
 * one repository unticked under an owner leaves the others that are listed. Nothing left is all.
 */
export function toggleScope(scope: Scope, key: string, groups: { key: string; repos: { key: string }[] }[]): Scope {
  const owner = allOf(key)
  const without = (keys: string[]) => scope.filter((k) => !has(keys, k))
  if (key.endsWith('/*')) return has(scope, key) ? without([key]) : [...scope.filter((k) => !same(allOf(k), owner)), key]
  if (has(scope, key)) return without([key])
  if (!has(scope, owner)) return [...scope, key]
  const others = groups.find((g) => same(g.key, owner))?.repos.map((r) => r.key).filter((k) => !same(k, key)) ?? []
  return [...without([owner]), ...others]
}

/** An owner by their name, a repository by its full one. */
export const scopeName = (key: string) => (key.endsWith('/*') ? ownerOf(key) : key)
