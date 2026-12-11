# Test Suite

This directory contains the test suites for Taiga MCP Server.

## Commands

| Command | Runs | Network needed |
|---------|------|----------------|
| `npm test` | `unitTest.js` + `quickTest.js` + `httpAuthTest.js` + `queryParserFixTest.js` + `assigneeRenderFixTest.js` + `commentResolveFixTest.js` + `issueResolveFixTest.js` + `userStoryResolveFixTest.js` + `userStoryTasksFixTest.js` + `taskTagsTest.js` + `loggerTest.js` | No |
| `npm run test:unit` | `unitTest.js` | No |
| `npm run test:quick` | `quickTest.js` | No |
| `npm run test:http` | `httpAuthTest.js` | No (mock issuer) |
| `npm run test:basic` | `mcpTest.js` | No |
| `npm run test:pagination` | `paginationTest.js` | No (mock) / Yes (live, needs credentials) |
| `npm run test:integration` | `integration.js` | Yes (Taiga credentials) |
| `npm run test:full` | `mcpTest.js` + `integration.js` (via `runTests.js`) | Yes |

Run `npm test` before you commit. It covers the core logic, the tool
registry, the HTTP transport with OAuth, and the query parser.

## Main test suites

### `unitTest.js` — unit tests

Tests individual components without the MCP transport.

- Constants and their structure
- Utility functions (`utils.js`)
- Response formatting
- Environment variable handling
- `TaigaService` instantiation

No network. No credentials. Runs in about 100 ms.

### `quickTest.js` — quick functionality tests

Tests server creation and tool registration without child processes.

- MCP server creation
- Tool registration (76 tools)
- Environment variable detection

No network. No credentials.

### `httpAuthTest.js` — HTTP and OAuth tests

Tests the Streamable HTTP transport and the OAuth resource-server behaviour.
It starts a local mock Keycloak issuer and a local mock Taiga API. No external
network is used.

- HTTP server startup and the `/healthz` endpoint
- Protected resource metadata
- Token validation (JWKS, audience, scopes)
- Per-user Taiga token exchange

Run this suite when you change `src/http.js`, `src/auth/`, or
`src/taigaAuth.js`.

### `queryParserFixTest.js` — query parser regressions

Regression tests for the advanced query engine (`src/query/`).

- Named operators (`contains`, `starts`, `ends`, `in`, `not_in`)
- Square-bracket array values (`tags:in:[a,b]`)
- `NOT` handling
- Result rendering

### `assigneeRenderFixTest.js` — assignee rendering regressions

Regression tests for the assignee name rendering in tool output
(`formatUserName` in `src/utils.js`).

### `commentResolveFixTest.js` — comment item resolution regressions

Regression tests for issue number resolution in the comment tools
(`resolveAndGetItem` in `src/tools/commentTools.js`).

- Issue refs are the default; the global ID lookup never runs for them
- `idType: "id"` resolves the same number to the issue with that global ID
- Global IDs from another project are rejected with the reason
- Missing-ref errors point to `idType: "id"`
- User stories and tasks use the global ID directly
- Tool descriptions and schemas stay in sync with the resolution rules

### `issueResolveFixTest.js` — issue number resolution regressions

Regression tests for `resolveIssueOrUserStory` in `src/utils.js` and the
six issue tools that use it (`getIssue`, `updateIssueStatus`,
`addIssueToSprint`, `assignIssue`, `editIssue`, `deleteIssue`).

- Bare numbers resolve by ref; ID lookups never run for them
- `idType: "id"` resolves the same number to the work item with that global ID
- Global IDs from another project are rejected with the reason
- Missing-ref errors suggest `idType: "id"`; there is no silent ID fallback
- `#ref` always means ref, regardless of `idType`
- User story refs still resolve with the correct kind

### `userStoryResolveFixTest.js` — user story reference resolution regressions

Regression tests for `resolveUserStory` in `src/utils.js` and the five
user story tools that use it (`getUserStory`, `assignUserStoryToSprint`,
`updateUserStoryStatus`, `updateUserStory`, `deleteUserStory`).

- Bare numbers resolve by ref; ID lookups never run for them
- Interleaved numbers (one story's ref equals another story's global ID)
  resolve to the ref space by default
- `idType: "id"` resolves the same number to the story with that global ID
- Global IDs from another project are rejected with the reason
- Missing-ref errors suggest `idType: "id"`; there is no silent ID fallback
- `#ref` always means ref, regardless of `idType`; it needs a project
- Without a project, bare numbers keep the old ID-only behaviour
- Mutations patch the resolved global ID, not the ref

### `userStoryTasksFixTest.js` — user story task count regressions

Regression tests for the task list in `getUserStory`
(`src/tools/userStoryTools.js`).

- Taiga does not embed tasks in the user story payload; the handler
  fetches project tasks and filters them by `user_story`
- The task count reflects the real tasks, not always 0
- Each task renders with ref, subject, and status
- Tasks of other user stories are excluded
- Stories without tasks render `Tasks: 0` and `No tasks`

### `taskTagsTest.js` — task tag read/write

Tests task tag support in `src/tools/taskTools.js`:

- `getTask` renders tags and shows `No tags` when empty
- `editTask` sends tags to the service and renders the new tags
- `editTask` combines tags with status updates
- `editTask` without fields fails with a message that names tags
- Schema and description contracts

### `loggerTest.js` — leveled logging

Tests `src/logger.js`:

- `LOG_LEVEL` filtering (`error`, `warn`, `info`, `debug`, `silent`)
- Fallback for invalid levels
- Error detail rendering
- Output format and the stderr-only contract

### `paginationTest.js` — pagination tests

Tests `fetchAllPaginated()` with mocks and against the live list endpoints.
Taiga uses header-based pagination (`X-Pagination-Next`). The mock tests run
without credentials; the live tests are skipped when credentials are missing.

### `mcpTest.js` — MCP protocol tests

Tests full MCP client-server communication with a child process.

- Transport connectivity
- Tool listing and invocation
- Resource reading
- Error handling

This suite is slower and can be flaky in restricted environments.

### `integration.js` — Taiga API integration tests

Tests real Taiga API connectivity and end-to-end workflows. It needs
credentials in `.env`. The suite skips tests when credentials are missing.

## Environment setup

The offline suites (`npm test`) need no setup.

For `integration.js`, create `.env` in the repository root:

```env
TAIGA_API_URL=https://taiga.example.com/api/v1
TAIGA_USERNAME=your_username
TAIGA_PASSWORD=your_password
```

OIDC instances can use `TAIGA_AUTH_TOKEN` instead of a password. See
`docs/AUTHENTICATION.md` for all modes.

## `runTests.js`

`npm run test:full` runs `runTests.js`. It executes `mcpTest.js` and then
`integration.js`, and prints a combined result. It does not include the
offline suites. Use `npm test` for those.

## Troubleshooting

- **"Connection timeout" in `mcpTest.js`**: the child-process transport can
  fail in restricted environments. Use `npm test` for reliable results.
- **"No credentials" warnings**: integration tests skip without `.env`.
  This is expected in CI.
- **Import errors**: all source files use ES modules. Imports must include
  the `.js` extension.