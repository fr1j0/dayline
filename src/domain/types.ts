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
