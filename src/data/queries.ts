// Read-only queries for GitHub GraphQL API v4. Connection sizes are kept small:
// a search page of 50 issues, each with two lists of up to 50 sub-issues (its
// own and its parent's), stays under GitHub's 500,000-node limit.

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

// The fields every issue needs, sub-issues included.
const ISSUE_CORE = (items: number, values: number) => `
  id number title url state stateReason closedAt updatedAt
  repository { nameWithOwner }
  issueType { name }
  labels(first: 10) { nodes { name } }
  ${PROJECT_ITEMS(items, values)}
  ${CLOSING_PULLS}`

const SUB_ISSUE = ISSUE_CORE(5, 12)

export const SEARCH_QUERY = `
query Search($q: String!, $cursor: String, $viewer: String!) {
  search(type: ISSUE, query: $q, first: 50, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ... on Issue {
        ${ISSUE_CORE(10, 20)}
        subIssues(first: 50) { nodes { ${SUB_ISSUE} } }
        parent {
          ${ISSUE_CORE(10, 20)}
          subIssues(first: 50) { nodes { ${SUB_ISSUE} } }
        }
      }
      ... on PullRequest {
        id number title url state closedAt updatedAt isDraft reviewDecision
        repository { nameWithOwner }
        author { login }
        labels(first: 10) { nodes { name } }
        ${PROJECT_ITEMS(10, 20)}
        ${LAST_COMMIT}
        reviews(author: $viewer, last: 1) { nodes { submittedAt author { login } } }
      }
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

export const VIEWER_QUERY = `query Viewer { viewer { login } }`
