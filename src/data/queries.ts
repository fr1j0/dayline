// Read-only queries for GitHub GraphQL API v4. GitHub charges by the `first:`
// sizes asked for, not by what comes back, so the search stays light: it
// returns a sub-issue count and the parent's id, and PARENTS_QUERY fetches
// sub-issue lists only for the issues that are parents.

const FIELD_VALUES = (first: number) => `
  fieldValues(first: ${first}) {
    nodes {
      __typename
      ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
      ... on ProjectV2ItemFieldIterationValue { iterationId field { ... on ProjectV2FieldCommon { name } } }
      ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name } } }
      ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name } } }
    }
  }`

const PROJECT_ITEMS = (first: number, values: number) => `
  projectItems(first: ${first}) {
    nodes { updatedAt project { id } ${FIELD_VALUES(values)} }
  }`

const LAST_COMMIT = `
  commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state } } } }`

const CLOSING_PULLS = `
  closedByPullRequestsReferences(first: 5, includeClosedPrs: true) {
    nodes { number url state isDraft reviewDecision ${LAST_COMMIT} }
  }`

const ASSIGNEES = `
  assignees(first: 5) { nodes { login avatarUrl(size: 40) } }`

// The fields every issue needs, sub-issues included.
const ISSUE_CORE = (items: number, values: number) => `
  id number title url state stateReason closedAt updatedAt
  repository { nameWithOwner }
  issueType { name }
  labels(first: 10) { nodes { name } }
  ${ASSIGNEES}
  ${PROJECT_ITEMS(items, values)}
  ${CLOSING_PULLS}`

// Sub-issues only need state, type, status and their pulls.
const SUB_ISSUE = `
  id number title url state stateReason closedAt updatedAt
  repository { nameWithOwner }
  issueType { name }
  labels(first: 5) { nodes { name } }
  ${PROJECT_ITEMS(3, 20)}
  closedByPullRequestsReferences(first: 3, includeClosedPrs: true) {
    nodes { number url state isDraft reviewDecision ${LAST_COMMIT} }
  }`

// An issue or pull request as the board reads it, from a search or from a project's items. My reviews on a pull
// request: the latest is enough for its state, except in the reviewed-by search, where a browsed past day's Done
// reads each review I submitted.
const ITEM = (myReviews: number) => `
      __typename
      ... on Issue {
        ${ISSUE_CORE(5, 20)}
        subIssuesSummary { total }
        parent { id }
      }
      ... on PullRequest {
        id number title url state closedAt updatedAt isDraft reviewDecision
        repository { nameWithOwner }
        author { login avatarUrl(size: 40) }
        ${ASSIGNEES}
        labels(first: 10) { nodes { name } }
        ${PROJECT_ITEMS(5, 20)}
        ${LAST_COMMIT}
        reviews(author: $viewer, last: ${myReviews}, states: [APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED]) {
          nodes { submittedAt author { login } }
        }
      }`

// One search page, `first` results at a time (smaller when GitHub finds a page too heavy).
const SEARCH = (myReviews: number) => `
query Search($q: String!, $cursor: String, $viewer: String!, $first: Int!) {
  search(type: ISSUE, query: $q, first: $first, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes { ${ITEM(myReviews)} }
  }
}`

// One page of a project's items, `first` at a time (smaller when GitHub finds a page too heavy), filtered on GitHub's side with the project's own filter syntax ("is:open"), so
// the closed history behind the done window is never paged through. Draft issues have no content type the board
// reads and are skipped.
export const PROJECT_ITEMS_QUERY = `
query ProjectItems($id: ID!, $q: String!, $cursor: String, $viewer: String!, $first: Int!) {
  node(id: $id) {
    ... on ProjectV2 {
      items(first: $first, after: $cursor, query: $q) {
        pageInfo { hasNextPage endCursor }
        nodes { content { ${ITEM(1)} } }
      }
    }
  }
}`

export const SEARCH_QUERY = SEARCH(1)
export const REVIEWED_SEARCH_QUERY = SEARCH(10)

// Parents with their sub-issues, by id: issues of mine that have sub-issues,
// and the parents of mine that the searches did not return.
// 20 sub-issues each, the rest by SUB_ISSUES_PAGE_QUERY: 39 points for 20 parents, not the 93 of 50 each, and few have more.
export const PARENTS_QUERY = `
query Parents($ids: [ID!]!) {
  nodes(ids: $ids) {
    __typename
    ... on Issue {
      ${ISSUE_CORE(5, 20)}
      subIssuesSummary { total }
      subIssues(first: 20) { pageInfo { hasNextPage endCursor } nodes { ${SUB_ISSUE} } }
    }
  }
}`

// The next page of one parent's sub-issues.
export const SUB_ISSUES_PAGE_QUERY = `
query SubIssues($id: ID!, $cursor: String) {
  node(id: $id) {
    ... on Issue {
      subIssues(first: 50, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { ${SUB_ISSUE} } }
    }
  }
}`

export const PROJECT_QUERY = `
query Project($id: ID!) {
  node(id: $id) {
    ... on ProjectV2 {
      id number title url
      owner { ... on Organization { login } ... on User { login } }
      fields(first: 50) {
        nodes {
          __typename
          ... on ProjectV2FieldCommon { id name dataType }
          ... on ProjectV2SingleSelectField { options { name } }
          ... on ProjectV2IterationField {
            configuration {
              iterations { id title startDate duration }
              completedIterations { id title startDate duration }
            }
          }
        }
      }
    }
  }
}`

export const VIEWER_QUERY = `query Viewer { viewer { login name } }`

// The history behind the Metrics page, each search paged by the caller: merged pull requests (one search a week), closed
// issues, review requests, and the pull requests still open.
const HISTORY_SEARCH = (fields: string) => `
query History($q: String!, $cursor: String, $first: Int!) {
  search(type: ISSUE, query: $q, first: $first, after: $cursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { __typename ... on PullRequest { ${fields} } }
  }
}`

export const HISTORY_MERGED_QUERY = HISTORY_SEARCH(`
  createdAt mergedAt number title url repository { nameWithOwner }`)

export const HISTORY_ISSUES_QUERY = `
query HistoryIssues($q: String!, $cursor: String, $first: Int!) {
  search(type: ISSUE, query: $q, first: $first, after: $cursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ... on Issue { closedAt stateReason url closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { url } } }
    }
  }
}`

// What you reviewed. The timeline holds the requests, their removals, my reviews and the end of the pull request, to
// resolve in order. Kept small for cost (13 points a page of 25, not 51): a pull request with more matching timeline
// events than the last 50 can lose its earliest ones.
//
// A team's own fields need read:org, which a token with only `repo` and `read:project` lacks, and GitHub refuses the whole
// query for them. So each query that names teams has a twin that does not, and says only that a team was asked.
const REVIEWER = (teams: boolean) => `requestedReviewer { __typename ... on User { login }${teams ? ' ... on Team { slug }' : ''} }`
const REQUESTS = (teams: boolean) => HISTORY_SEARCH(`
  number title url repository { nameWithOwner } author { login }
  timelineItems(last: 50, itemTypes: [REVIEW_REQUESTED_EVENT, REVIEW_REQUEST_REMOVED_EVENT, PULL_REQUEST_REVIEW, CLOSED_EVENT, MERGED_EVENT]) {
    nodes {
      __typename
      ... on ReviewRequestedEvent { createdAt ${REVIEWER(teams)} }
      ... on ReviewRequestRemovedEvent { createdAt ${REVIEWER(teams)} }
      ... on PullRequestReview { submittedAt state body author { login } comments(first: 5) { nodes { replyTo { id } } } }
      ... on ClosedEvent { createdAt }
      ... on MergedEvent { createdAt }
    }
  }`)
export const HISTORY_REQUESTS_QUERY = REQUESTS(true)
export const HISTORY_REQUESTS_NO_TEAMS_QUERY = REQUESTS(false)

// What waits for your review: who is asked now, and when they were (taken off too, for a list of reviewers with more than
// its 100). No reviews or comments, so a page of 100 stays cheap: about 2 points, however many reviewers it reads.
const WAITING = (teams: boolean) => HISTORY_SEARCH(`
  createdAt number title url repository { nameWithOwner } author { login }
  reviewRequests(first: 100) { pageInfo { hasNextPage } nodes { ${REVIEWER(teams)} } }
  timelineItems(last: 50, itemTypes: [REVIEW_REQUESTED_EVENT, REVIEW_REQUEST_REMOVED_EVENT]) {
    nodes {
      __typename
      ... on ReviewRequestedEvent { createdAt ${REVIEWER(teams)} }
      ... on ReviewRequestRemovedEvent { createdAt ${REVIEWER(teams)} }
    }
  }`)
export const HISTORY_WAITING_QUERY = WAITING(true)
export const HISTORY_WAITING_NO_TEAMS_QUERY = WAITING(false)

// The teams you are on, by organisation. It needs read:org, which a pasted token may lack: the history does without it.
export const VIEWER_TEAMS_QUERY = `
query ViewerTeams($login: String!, $cursor: String) {
  viewer {
    organizations(first: 20, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { login teams(first: 100, userLogins: [$login]) { pageInfo { hasNextPage endCursor } nodes { slug } } }
    }
  }
}`
export const ORG_TEAMS_QUERY = `
query OrgTeams($org: String!, $login: String!, $cursor: String) {
  organization(login: $org) { teams(first: 100, after: $cursor, userLogins: [$login]) { pageInfo { hasNextPage endCursor } nodes { slug } } }
}`

const OPEN = (teams: boolean) => HISTORY_SEARCH(`
  createdAt additions deletions isDraft reviewDecision number title url repository { nameWithOwner }
  ${LAST_COMMIT}
  reviewRequests(first: 100) {
    nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login }${teams ? ' ... on Team { name }' : ''} } }
  }`)
export const HISTORY_OPEN_QUERY = OPEN(true)
export const HISTORY_OPEN_NO_TEAMS_QUERY = OPEN(false)

// One repository's pull requests, for Flow's Team view: who reviewed whose, and who else said something. No review's own
// comments, which would cost 25 times as much: a page is about 2 points.
const ACTOR = '__typename login avatarUrl(size: 64)'
const TEAM_PULL = `
  number title url createdAt mergedAt additions deletions author { ${ACTOR} } mergedBy { ${ACTOR} }
  commits(last: 30) { nodes { commit { authoredDate committedDate author { user { ${ACTOR} } } } } }
  reviews(last: 50) { nodes { state submittedAt author { ${ACTOR} } } }
  comments(last: 50) { nodes { createdAt author { ${ACTOR} } } }`
export const TEAM_PULLS_QUERY = HISTORY_SEARCH(TEAM_PULL)
// Those still open too: who is asked by name and since when. A team is only known to be one, which needs no read:org.
export const TEAM_OPEN_QUERY = HISTORY_SEARCH(`${TEAM_PULL}
  isDraft reviewDecision
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login avatarUrl(size: 64) } } } }
  timelineItems(last: 30, itemTypes: [REVIEW_REQUESTED_EVENT]) {
    nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { __typename ... on User { login } } } }
  }`)
