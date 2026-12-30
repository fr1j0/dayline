import alert from '@primer/octicons/build/svg/alert-16.svg?raw'
import pulse from '@primer/octicons/build/svg/pulse-16.svg?raw'
import gitPullRequestDraft from '@primer/octicons/build/svg/git-pull-request-draft-16.svg?raw'
import chevronLeft from '@primer/octicons/build/svg/chevron-left-16.svg?raw'
import comment from '@primer/octicons/build/svg/comment-16.svg?raw'
import commentDiscussion from '@primer/octicons/build/svg/comment-discussion-16.svg?raw'
import dash from '@primer/octicons/build/svg/dash-16.svg?raw'
import plus from '@primer/octicons/build/svg/plus-16.svg?raw'
import arrowUp from '@primer/octicons/build/svg/arrow-up-16.svg?raw'
import lock from '@primer/octicons/build/svg/lock-16.svg?raw'
import stack from '@primer/octicons/build/svg/stack-16.svg?raw'
import typography from '@primer/octicons/build/svg/typography-16.svg?raw'
import undo from '@primer/octicons/build/svg/undo-16.svg?raw'
import arrowLeft from '@primer/octicons/build/svg/arrow-left-16.svg?raw'
import bug from '@primer/octicons/build/svg/bug-16.svg?raw'
import calendar from '@primer/octicons/build/svg/calendar-16.svg?raw'
import check from '@primer/octicons/build/svg/check-16.svg?raw'
import checkCircle from '@primer/octicons/build/svg/check-circle-16.svg?raw'
import checkCircleFill from '@primer/octicons/build/svg/check-circle-fill-16.svg?raw'
import chevronDown from '@primer/octicons/build/svg/chevron-down-16.svg?raw'
import chevronRight from '@primer/octicons/build/svg/chevron-right-16.svg?raw'
import circle from '@primer/octicons/build/svg/circle-16.svg?raw'
import sliders from '@primer/octicons/build/svg/sliders-16.svg?raw'
import code from '@primer/octicons/build/svg/code-16.svg?raw'
import copy from '@primer/octicons/build/svg/copy-16.svg?raw'
import clock from '@primer/octicons/build/svg/clock-16.svg?raw'
import cloudOffline from '@primer/octicons/build/svg/cloud-offline-16.svg?raw'
import deviceDesktop from '@primer/octicons/build/svg/device-desktop-16.svg?raw'
import dotFill from '@primer/octicons/build/svg/dot-fill-16.svg?raw'
import eye from '@primer/octicons/build/svg/eye-16.svg?raw'
import gear from '@primer/octicons/build/svg/gear-16.svg?raw'
import question from '@primer/octicons/build/svg/question-16.svg?raw'
import gitMerge from '@primer/octicons/build/svg/git-merge-16.svg?raw'
import gitPullRequest from '@primer/octicons/build/svg/git-pull-request-16.svg?raw'
import gitPullRequestClosed from '@primer/octicons/build/svg/git-pull-request-closed-16.svg?raw'
import history from '@primer/octicons/build/svg/history-16.svg?raw'
import issueClosed from '@primer/octicons/build/svg/issue-closed-16.svg?raw'
import issueOpened from '@primer/octicons/build/svg/issue-opened-16.svg?raw'
import issueTracks from '@primer/octicons/build/svg/issue-tracks-16.svg?raw'
import key from '@primer/octicons/build/svg/key-16.svg?raw'
import linkExternal from '@primer/octicons/build/svg/link-external-16.svg?raw'
import markGithub from '@primer/octicons/build/svg/mark-github-16.svg?raw'
import moon from '@primer/octicons/build/svg/moon-16.svg?raw'
import pin from '@primer/octicons/build/svg/pin-16.svg?raw'
import pinFill from '@primer/octicons/build/svg/pin-fill-16.svg?raw'
import rows from '@primer/octicons/build/svg/rows-16.svg?raw'
import project from '@primer/octicons/build/svg/project-16.svg?raw'
import screenFull from '@primer/octicons/build/svg/screen-full-16.svg?raw'
import screenNormal from '@primer/octicons/build/svg/screen-normal-16.svg?raw'
import search from '@primer/octicons/build/svg/search-16.svg?raw'
import signOut from '@primer/octicons/build/svg/sign-out-16.svg?raw'
import sun from '@primer/octicons/build/svg/sun-16.svg?raw'
import table from '@primer/octicons/build/svg/table-16.svg?raw'
import triangleDown from '@primer/octicons/build/svg/triangle-down-16.svg?raw'
import triangleRight from '@primer/octicons/build/svg/triangle-right-16.svg?raw'
import triangleUp from '@primer/octicons/build/svg/triangle-up-16.svg?raw'
import fileDiff from '@primer/octicons/build/svg/file-diff-16.svg?raw'
import xCircle from '@primer/octicons/build/svg/x-circle-16.svg?raw'

import bell from '@primer/octicons/build/svg/bell-16.svg?raw'
import bookmark from '@primer/octicons/build/svg/bookmark-16.svg?raw'
import kebabHorizontal from '@primer/octicons/build/svg/kebab-horizontal-16.svg?raw'
import pencil from '@primer/octicons/build/svg/pencil-16.svg?raw'
import person from '@primer/octicons/build/svg/person-16.svg?raw'
import personFill from '@primer/octicons/build/svg/person-fill-16.svg?raw'
import star from '@primer/octicons/build/svg/star-16.svg?raw'
import starFill from '@primer/octicons/build/svg/star-fill-16.svg?raw'
import x from '@primer/octicons/build/svg/x-16.svg?raw'
import filter from '@primer/octicons/build/svg/filter-16.svg?raw'
import iterations from '@primer/octicons/build/svg/iterations-16.svg?raw'
import tag from '@primer/octicons/build/svg/tag-16.svg?raw'
/**
 * Refresh: one clockwise arc and its arrowhead, drawn in the Octicons' manner (16 grid, 1.5 stroke, round caps)
 * because no Octicon says "refresh" without two chasing arrows.
 */
const refresh = '<svg>' + ['M13.25 8a5.25 5.25 0 1 1-1.54-3.71', 'M13.5 2.25v3.25h-3.25']
  .map((d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`)
  .join('') + '</svg>'
/**
 * Play and pause, filled, for Standup's round transport button: the Octicons draw each inside a ring of its own, which
 * a round button would ring twice. Same 16 grid, corners rounded as theirs.
 */
const play = '<svg><path d="M5 3.4v9.2a.9.9 0 0 0 1.37.77l7.36-4.6a.9.9 0 0 0 0-1.54L6.37 2.63A.9.9 0 0 0 5 3.4Z" fill="currentColor"/></svg>'
const pause = '<svg><rect x="4" y="3" width="2.75" height="10" rx=".9" fill="currentColor"/>'
  + '<rect x="9.25" y="3" width="2.75" height="10" rx=".9" fill="currentColor"/></svg>'
// Only the Octicons the app uses are bundled, as their 16 px drawings.
const SOURCES = {
  alert, 'arrow-left': arrowLeft, bug, calendar, check, 'check-circle': checkCircle, 'check-circle-fill': checkCircleFill, 'chevron-down': chevronDown, 'chevron-right': chevronRight,
  circle, clock, 'cloud-offline': cloudOffline, code, copy, 'device-desktop': deviceDesktop, 'dot-fill': dotFill, eye,
  gear, question, 'git-merge': gitMerge, 'git-pull-request': gitPullRequest, 'git-pull-request-closed': gitPullRequestClosed, history,
  'issue-closed': issueClosed, 'issue-opened': issueOpened, 'issue-tracks': issueTracks, key, 'link-external': linkExternal, 'mark-github': markGithub,
  moon, pin, 'pin-fill': pinFill, project, rows, 'screen-full': screenFull, 'screen-normal': screenNormal, refresh, search, 'sign-out': signOut, sliders, sun, table, 'triangle-down': triangleDown, 'triangle-right': triangleRight,
  'triangle-up': triangleUp, 'x-circle': xCircle, bell, bookmark, 'kebab-horizontal': kebabHorizontal, pencil, person, 'person-fill': personFill, star,
  'star-fill': starFill, x, 'arrow-up': arrowUp, dash, pause, play, plus, 'chevron-left': chevronLeft, comment, 'comment-discussion': commentDiscussion, 'file-diff': fileDiff, lock, stack, typography, undo, filter, iterations, tag,
  pulse, 'git-pull-request-draft': gitPullRequestDraft,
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
