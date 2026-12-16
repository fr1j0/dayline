import alert from '@primer/octicons/build/svg/alert-16.svg?raw'
import bug from '@primer/octicons/build/svg/bug-16.svg?raw'
import calendar from '@primer/octicons/build/svg/calendar-16.svg?raw'
import check from '@primer/octicons/build/svg/check-16.svg?raw'
import chevronDown from '@primer/octicons/build/svg/chevron-down-16.svg?raw'
import circle from '@primer/octicons/build/svg/circle-16.svg?raw'
import clock from '@primer/octicons/build/svg/clock-16.svg?raw'
import cloudOffline from '@primer/octicons/build/svg/cloud-offline-16.svg?raw'
import dotFill from '@primer/octicons/build/svg/dot-fill-16.svg?raw'
import eye from '@primer/octicons/build/svg/eye-16.svg?raw'
import filter from '@primer/octicons/build/svg/filter-16.svg?raw'
import gear from '@primer/octicons/build/svg/gear-16.svg?raw'
import gitMerge from '@primer/octicons/build/svg/git-merge-16.svg?raw'
import issueOpened from '@primer/octicons/build/svg/issue-opened-16.svg?raw'
import issueTracks from '@primer/octicons/build/svg/issue-tracks-16.svg?raw'
import key from '@primer/octicons/build/svg/key-16.svg?raw'
import markGithub from '@primer/octicons/build/svg/mark-github-16.svg?raw'
import moon from '@primer/octicons/build/svg/moon-16.svg?raw'
import search from '@primer/octicons/build/svg/search-16.svg?raw'
import sun from '@primer/octicons/build/svg/sun-16.svg?raw'
import sync from '@primer/octicons/build/svg/sync-16.svg?raw'
import xCircle from '@primer/octicons/build/svg/x-circle-16.svg?raw'

// Only the Octicons the app uses are bundled, as their 16 px drawings.
const SOURCES = {
  alert, bug, calendar, check, 'chevron-down': chevronDown, circle, clock, 'cloud-offline': cloudOffline,
  'dot-fill': dotFill, eye, filter, gear, 'git-merge': gitMerge, 'issue-opened': issueOpened,
  'issue-tracks': issueTracks, key, 'mark-github': markGithub, moon, search, sun, sync, 'x-circle': xCircle,
}

export type OcticonName = keyof typeof SOURCES

const inner = (svg: string) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
const PATHS = Object.fromEntries(
  Object.entries(SOURCES).map(([name, svg]) => [name, inner(svg)]),
) as Record<OcticonName, string>

export function Icon({ name, size = 14, className }: { name: OcticonName; size?: 12 | 14 | 16; className?: string }) {
  return (
    <svg
      className={className ? `ic ${className}` : 'ic'} width={size} height={size} viewBox="0 0 16 16"
      aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  )
}
