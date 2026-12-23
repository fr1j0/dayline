export type Lane = 'next' | 'progress' | 'done'
export type RowKind = 'bugs' | 'work' | 'reviews'
export type MineReason = 'assigned' | 'review' | 'created' | 'mentioned'
export interface MineSettings {
  assigned: boolean; reviews: boolean; created: boolean; mentions: boolean
  teamReviews: boolean                            // also review requests made to my teams (default off)
}

export interface StatusField { id: string; name: string; options: string[] }
export interface ProjectMeta {
  id: string; number: number; title: string; owner: string; url: string
  colorIndex: number                              // 0..5, stable per project id
  statusFields: StatusField[]                     // "Status", "Bug Status", ...
  iteration: { fieldName: string; iterations: Iteration[] } | null
  size: { fieldName: string; kind: 'points' | 'tshirt' } | null
  estimateFieldName: string | null
  targetDateFieldName: string | null
  priority: { fieldName: string; options: string[] } | null   // option order = priority order
}
export interface Iteration { id: string; title: string; startDate: string; durationDays: number }
export interface ProjectValues {
  projectId: string; updatedAt: string
  status: { fieldName: string; option: string } | null
  iterationId: string | null
  size: string | number | null; estimate: number | null
  targetDate: string | null                        // 'YYYY-MM-DD'
  priority: string | null
}
export type ChecksState = 'pass' | 'fail' | 'pending' | 'none'
export interface PullSignal {
  number: number; url: string; state: 'open' | 'closed' | 'merged'; isDraft: boolean
  checks: ChecksState
  reviewDecision: 'approved' | 'changes_requested' | 'review_required' | null
}
/** Someone on an item: an assignee, or the author who asked for a review. */
export interface Person { login: string; avatarUrl: string }
export interface WorkItem {
  id: string; kind: 'issue' | 'pr'; number: number; repo: string; title: string; url: string
  state: 'open' | 'closed' | 'merged'
  closedReason: 'completed' | 'not_planned' | 'duplicate' | null
  closedAt: string | null; updatedAt: string
  issueType: string | null; labels: string[]
  reasons: MineReason[]
  projectValues: ProjectValues[]
  parentId: string | null
  subIssues: WorkItem[]                            // one level, shallow (their own subIssues empty)
  subIssuesTotal: number                           // GitHub's count; above subIssues.length when not all were fetched
  pulls: PullSignal[]                              // linked closing PRs, or self for kind 'pr'
  people: Person[]                                 // assignees; on a review card, the author who asked
}
export interface ReviewItem {
  pr: WorkItem
  reviewState: 'requested' | 'rereview' | 'submitted'
  requestedBy: string | null; submittedAt: string | null
  /** Every review I submitted on it, latest last; absent in caches written before it was kept. */
  submittedDates?: string[]
}
export interface StatusMappings { [projectId: string]: { [fieldName: string]: { [option: string]: Lane } } }

/** The day the week starts on. The weekend is Saturday and Sunday either way. */
export type WeekStart = 'monday' | 'sunday'
/** How the user's week runs: its first day, and whether the week bar shows the weekend. */
export interface WeekRule { start: WeekStart; weekends: boolean }

/** `week` is the user's week rule; absent, a Monday week without weekends. */
export type TimeMode =
  | { kind: 'sprint'; title: string; start: string; end: string; daysLeft: number; week?: WeekRule }
  | { kind: 'week'; weekdays: string[]; todayIndex: number; doneSince: string; week?: WeekRule }

export type SignalTone = 'bad' | 'warn' | 'muted' | 'merged' | 'ok' | 'review'
export interface Signal {
  kind: 'checks_failing' | 'overdue' | 'due_soon' | 'awaiting_approval' | 'subissues' | 'size' | 'merged' | 'approved' | 'from'
  text: string; tone: SignalTone
}
export interface ParentSummary {
  done: number; progress: number; next: number; total: number; bugCount: number
  unfetched: number                               // sub-issues GitHub has that were not fetched
  /** `targetDate` comes from the same project values as the child's lane. */
  children: {
    item: WorkItem; lane: Lane; mine: boolean; checksFailing: boolean; targetDate: string | null
    /** The lane its project status means on its own (statusLane): its status chip's colour. */
    statusLane?: Lane | null
  }[]
}
export interface Card {
  key: string; item: WorkItem; row: RowKind; lane: Lane; isBug: boolean
  project: { id: string; title: string; colorIndex: number } | null   // null = "No project"
  alsoIn: number; signal: Signal | null; parent: ParentSummary | null
  requestedBy?: string | null                     // review cards: who asked for the review
  /** The lane the card's project status means on its own (statusLane): its status chip's colour, never the lane's. */
  statusLane?: Lane | null
  /** The status that put the card in Next only because Dayline does not know its name (laneUnsure). */
  unsureOf?: string
  /** Set while browsing a past day: 'now' shows work as it is today, not as it was then. */
  dim?: 'now'
}
/** The past day the board shows, when it is not today (YYYY-MM-DD, local); browsing stops at today. */
export interface BoardDay { date: string }
export interface Board {
  mode: TimeMode
  cells: Record<RowKind, Record<Lane, Card[]>>
  needsYou: number                                // failing checks + new review requests + overdue (drives tray dot)
  generatedAt: string
  day?: BoardDay | null                           // null or absent: today
  /** Per column, the cards the filters hide (hiddenCounts); absent when not counted. */
  hidden?: Record<Lane, number>
}

/** A pull request of yours that merged, as the Metrics history keeps it. */
export interface HistoryPull { url: string; repo: string; number: number; title: string; createdAt: string; mergedAt: string }
/** An issue assigned to you that closed, with the pull requests that closed it. */
export interface HistoryIssue { url: string; closedAt: string; closedReason: WorkItem['closedReason']; pullUrls: string[] }
/**
 * One request for your review, resolved: reviewedAt is your first counted review after it, null while unanswered.
 * `byName`: you were asked yourself. Otherwise `teams` are your teams that were, as `org/slug`; none when GitHub names none.
 */
export interface ReviewRequestRecord {
  url: string; repo: string; number: number; title: string; author: string; requestedAt: string; reviewedAt: string | null
  byName: boolean; teams: string[]
}
/** A pull request of yours that is still open. */
export interface OpenPull {
  url: string; repo: string; number: number; title: string; createdAt: string
  additions: number; deletions: number; isDraft: boolean; checks: ChecksState
  reviewDecision: PullSignal['reviewDecision']; requestedReviewers: string[]
}
/** What the engineering Metrics view reads: the last weeks of finished work, review requests and open pull requests. */
export interface MetricsHistory {
  since: string; fetchedAt: string
  merged: HistoryPull[]; closedIssues: HistoryIssue[]; requests: ReviewRequestRecord[]; openPulls: OpenPull[]
  /** Lists cut short, by a page cap or by GitHub's own limit on a search: `requests` the ones you answered, `waiting` the ones you have not. */
  truncated: { merged: boolean; issues: boolean; requests: boolean; waiting: boolean; open: boolean }
  /** Your teams could not be read for the moment, so any team counts as yours: worth reading again soon. */
  teamsLater?: boolean
}

/** A person's review of a pull request, bots left out. */
export interface TeamReview { by: Person; at: string; state: 'approved' | 'changes' | 'commented' | 'dismissed' }
/** Someone's pull request in the team's repository; none by a bot. `discussed`: another person reviewed it or commented on it. */
export interface TeamPull {
  url: string; number: number; title: string; author: Person; mergedAt: string | null; reviews: TeamReview[]; discussed: boolean
  /** Who merged it, once it is; `other` for anyone but its author and bots. */
  mergedBy: 'author' | 'bot' | 'other'
  /** Added and deleted. */
  lines: number
}
/** One still open: who was asked by name, since when, and its newest commit. `approved`: nothing more is needed. */
export interface TeamOpenPull extends TeamPull {
  isDraft: boolean; approved: boolean; pushedAt: string | null; asked: { who: Person; at: string }[]
}
/** What Flow's Team view reads: one repository's pull requests since `since`, and all that are open. */
export interface TeamHistory {
  repo: string; since: string; fetchedAt: string; pulls: TeamPull[]; open: TeamOpenPull[]; truncated: boolean
  /** When each person opened, committed, reviewed or commented, in order: what their usual hours are worked out from. */
  activity: { who: Person; at: string[] }[]
}
