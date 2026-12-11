# Changelog

All notable changes to Taiga MCP Server will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Task tools now resolve per-project refs. `getTask`, `editTask`, and
  `deleteTask` accepted only global task IDs; a bare number from the
  Taiga UI is a per-project ref, so it could 404 or resolve to an
  unrelated task. The three tools now share the issue and user story
  contract: bare numbers mean refs by default and `idType: "id"`
  addresses the global ID space; exactly one number space is queried
  per call. Mutations patch the resolved global ID. Added a
  `getTaskByRef` service method and a `resolveTask` helper. Extended
  `taskTagsTest.js` with ref-resolution coverage.

### Changed

- The repo skill (`.agents/skill/taiga/SKILL.md`) documents the three
  work item types and the ref-versus-global-ID contract. The
  `listTasks` description now mentions the subject and how to address
  tasks with refs.

## [2.1.0] - 2026-12-11

### Added

- Task tags can be read and written. `getTask` now renders the tag
  list; before, task tags were invisible because the handler never
  printed them. `editTask` gained a `tags` field that replaces the
  whole tag list; before, tags could only be set at creation time.
  Added `taskTagsTest.js`.

### Fixed

- User story tools now resolve per-project refs. `getUserStory`,
  `assignUserStoryToSprint`, `updateUserStoryStatus`, `updateUserStory`,
  and `deleteUserStory` accepted only global IDs; a bare number from the
  Taiga UI is a ref, so `getUserStory("1475")` failed with 404 even
  though story #1475 exists (global ID 1398; service log, 2026-12-11).
  The five tools now share the issue tools' contract: bare numbers mean
  refs by default and `idType: "id"` addresses the global ID space;
  exactly one number space is queried per call. Mutations patch the
  resolved global ID. Added `userStoryResolveFixTest.js`.
- `getUserStory` no longer always reports `Tasks: 0`. Taiga does not
  embed tasks in the user story payload, so the old handler read a
  field that is never present. On a live instance, story #1475
  has tasks while the tool reported none, even though the sprint
  stats counted 8 tasks. The handler now fetches the project tasks
  and filters them by `user_story`, the same parent link the query
  engine uses, and lists each task with ref, subject, and status.
  Added `userStoryTasksFixTest.js`.
- Comment tools no longer resolve an item number to the wrong issue.
  Taiga addresses issues twice: a per-project ref and a global ID, and
  the two number spaces interleave within one project. On
  a live instance, ref 1516 is issue #1516 while global ID 1516
  is issue #1325. The old code tried the ref lookup first and used it
  silently whenever a ref existed, so a caller holding a global ID got
  another issue's comments or posted a comment onto the wrong issue.
  The four comment tools now take an explicit `idType` (`"ref"`
  default, `"id"`) and run exactly one lookup per call. `editComment`
  and `deleteComment` resolve the item through the same path, so all
  four tools share one contract. Tool descriptions now state this
  behaviour. Added `commentResolveFixTest.js`.
- Issue tools no longer mix the ref and global ID number spaces.
  `resolveIssueOrUserStory` preferred refs and silently fell back to
  global IDs, and the tool descriptions promised "the global ID or
  #ref" while bare numbers always resolved as refs. Bare numbers now
  mean refs by default and `idType: "id"` addresses the global ID
  space; exactly one space is queried per call. A missing ref now
  fails with a hint instead of silently resolving an unrelated work
  item. `getIssue`, `updateIssueStatus`, `addIssueToSprint`,
  `assignIssue`, `editIssue`, and `deleteIssue` gained the `idType`
  parameter and honest descriptions. Added `issueResolveFixTest.js`.
- Issue tools now resolve user story references and IDs. Taiga serves
  issues and user stories on separate endpoints (`/issues` versus
  `/userstories`), and a ref can belong to either type, so
  `getIssue`, `updateIssueStatus`, `addIssueToSprint`, `assignIssue`,
  `editIssue`, and `deleteIssue` failed with 404 for user story refs.
  Mutations route through the endpoint that matches the resolved kind.
  `updateIssueStatus` names the work item correctly in its message
  ("user story #N" instead of "issue #N").

### Changed

- Normalized `repository.url` in `package.json` to the `git+https`
  form. `npm publish` had been auto-correcting the value at publish
  time.
- CI: bumped `actions/checkout` to v7 and `actions/setup-node` to v7.
  Both actions run on the Node.js 24 runtime, which removes the
  Node.js 20 deprecation warnings from the publish workflow. OIDC
  trusted publishing is unaffected.
- CI: hardened the publish workflow until `jactionlint` reported no
  findings. Pinned both actions to full commit SHAs with version
  comments. Added `timeout-minutes` to every job. Added a
  `concurrency` guard that never cancels a running release and keeps
  every tag push queued.
- Docs and test fixtures now use neutral placeholders (example
  domains, hosts, and subjects) instead of examples from a live
  instance. No runtime changes.

## [2.0.1] - 2026-12-08

### Added

- `quickTest.js` now asserts the 76-tool registry count that
  `test/README.md` documents.

### Changed

- Declared `@modelcontextprotocol/sdk` as `^1.30.0` in `package.json`.
  The lockfile already resolved 1.30.0; the old `^1.8.0` range allowed
  any 1.x version.
- Corrected the package description. The fork base is `taigaMcpServer`
  by greddy7574; `mcpTAIGA` by adriapedralbes is the original
  inspiration.

### Fixed

- Documentation accuracy after a fact check against the source:
  - AGENTS.md: the default HTTP port is 3000, not 8766. The systemd
    deployment sets 8766 through `MCP_HTTP_PORT`.
  - AGENTS.md and README.md: the `npm test` description now includes
    `loggerTest.js`.
  - AGENTS.md: added `src/logger.js` to the architecture tree and
    `loggerTest.js` to the test list.
  - README.md: fixed a broken link in the documentation table.

## [2.0.0] - 2026-12-08

### Changed

- **Breaking:** raised the Node.js requirement to 22. HTTP/OIDC mode uses
  `jose`, which needs the global WebCrypto API; Node.js 18 lacks it.
  The previous `>=18` engines claim only held for stdio mode.
- Docker image based on `node:24-alpine` (was `node:20-alpine`).
- CI test matrix runs Node.js 22 and 24; publishing runs on Node.js 24.
- `.mise.toml` pins Node.js 24 for local development.

## [1.0.1] - 2026-12-08

### Changed

- Republish with the updated npm account email. Version 1.0.0 was
  published under the previous account email;
  npm freezes that metadata at publish time. No code changes.

## [1.0.0] - 2026-12-08

First release of this fork as an npm package
(`@danielsreichenbach/mcp-taiga`), based on upstream `taiga-mcp-server`
1.9.20. The version resets to 1.0.0 for the new package identity; the
1.9.x history below describes the upstream lineage.

### Added

- **Streamable HTTP transport with MCP OAuth** (`MCP_TRANSPORT=http`)
  - OAuth 2.1 resource-server behaviour: protected resource metadata and
    authorization server metadata endpoints
  - Keycloak JWT validation against the issuer JWKS, with `aud` audience check
    (`TAIGA_MCP_AUDIENCE`) or `azp` allowlist (`TAIGA_MCP_ALLOWED_CLIENT_IDS`)
  - Optional required scopes (`TAIGA_MCP_REQUIRED_SCOPES`)
  - Per-user Taiga token exchange with an in-memory token cache
    (`TAIGA_MCP_TOKEN_CACHE_SECONDS`)
  - `GET /healthz` health endpoint
- **OIDC authentication for stdio**
  - `oidc` mode: Keycloak password grant via Direct Access Grants
  - `oidc-token` mode: ready-made Keycloak access token for MFA environments
  - `token` mode: ready-made Taiga auth token with optional refresh token
    (`TAIGA_AUTH_REFRESH_TOKEN`); the server renews the token automatically
- **30 new tools** (76 tools across 15 categories)
  - Projects: `listProjectMembers`, `createProject`, `editProject`,
    `getProjectStats`
  - Issues: `editIssue`, `deleteIssue`, `listIssueStatuses`,
    `listIssueTypes`, `listIssuePriorities`, `listIssueSeverities`
  - User stories: `updateUserStory`, `deleteUserStory`,
    `listUserStoryStatuses`
  - Tasks: `listTasks`, `getTask`, `editTask`, `deleteTask`,
    `listTaskStatuses`
  - Sprints: `editMilestone`, `deleteMilestone`
  - Epics: `deleteEpic`
  - Tags: `listProjectTags`, `createProjectTag`, `editProjectTag`,
    `deleteProjectTag`
  - Memberships: `createMembership`, `editMembership`, `deleteMembership`,
    `listRoles`
  - Users: `listUsers`
- **Deployment**
  - systemd user service guide (`mcp-taiga.service`) in
    `docs/AUTHENTICATION.md`
  - Agent skill for Taiga writing style: `.agents/skill/taiga/SKILL.md`
  - mise toolchain configuration (`.mise.toml`)
- **Tests**: offline HTTP and OAuth test with a mock Keycloak issuer
  (`npm run test:http`), query parser regression tests
- **Leveled logging**: `LOG_LEVEL` (`error`, `warn`, `info`, `debug`,
  `silent`). Logs go to stderr, so stdio transport stays clean. Debug level
  traces HTTP requests, Taiga API calls, and tool invocation times.
- **MCP resources for Taiga data types**: `taiga://data-types` documents
  every data type (project, user story, issue, task, epic, sprint, wiki
  page, tag, membership, comment, attachment, points) with its fields,
  relationships, and tools. The static `docs://taiga/api` resource was
  rewritten to match the current server.
- **Tool descriptions**: all 76 tools now carry a description that tells
  agents which identifiers to pass and where to find valid values.
- **Story points**: `createUserStory`, `updateUserStory`, and
  `batchCreateUserStories` accept a point value (number) or point name
  (e.g. `"3"`, `"1/2"`, `"?"`). The estimate is resolved against the
  project's point definitions and applied to one computable role; the
  other computable roles are reset to the "?" point so `total_points`
  stays correct.
- **Project module flags**: `createProject` and `editProject` accept
  `isEpicsActivated`. Module flags are applied with a follow-up PATCH
  after creation, because Taiga ignores them during creation.
- **Roles**: `listRoles` accepts an optional `projectIdentifier` and
  returns only that project's roles, marked with `[computable points]`.

### Changed

- All user-facing tool output is now English. Chinese strings were removed.
- Pagination follows Taiga header-based pagination (`X-Pagination-Next`).
- `CLAUDE.md` was replaced by `AGENTS.md` (agents.md specification).
- `AUTHENTICATION.md` moved to `docs/AUTHENTICATION.md`.
- Documentation rewritten in Simplified Technical English; stale upstream
  wiki pages in `docs/` replaced by a documentation hub.
- Bumped `@modelcontextprotocol/sdk` to 1.30.0 and updated test assertions.
- Service errors now carry Taiga's own message (field errors, HTTP status)
  instead of a generic string, so agents can correct their input.

### Fixed

- Tool registration dropped tool descriptions; clients saw empty
  descriptions for all 76 tools.
- Batch tools sent `projectId`/`userStoryId` instead of Taiga's
  `project`/`user_story` keys, so every batch creation failed. Batch
  issues now resolve type/priority/severity names and reject invalid
  names per item; batch stories resolve point estimates.
- `updateUserStory` sent points as a plain number, which Taiga rejected
  with HTTP 500. Estimates are now role-based payloads.
- `linkStoryToEpic`/`unlinkStoryFromEpic` patched the user story's epic
  field, which Taiga 6 silently ignores. They now use the
  `/epics/{id}/related_userstories` relation API. `unlinkStoryFromEpic`
  accepts an optional epic ID and unlinks from all epics without one.
- `resolveProjectId` returned strings, so strict comparisons against the
  numeric `project` field failed; comment and attachment tools rejected
  valid issues. Numeric identifiers now resolve to numbers.
- `resolveIssue` could fall back to a global issue ID from another
  project. The fallback now rejects issues outside the requested
  project.
- `deleteAttachment` used the issues attachments endpoint for every
  type; Taiga rejects deletes through the wrong item type. The tool now
  probes the issue, user story, and task endpoints.
- List views showed raw IDs for issue status, priority, type, and sprint,
  and user stories showed "No Sprint" while in a sprint. Metadata names
  are resolved via the issues `filters_data` endpoint and
  `milestone_name`.
- Milestone stats showed `[object Object]` for points; the per-role point
  maps are summed now.
- Attachment listings showed "Unknown" for the uploader; the owner ID is
  resolved to a user name.
- `createIssue` silently fell back to project defaults for unknown
  status/priority/severity/type names; it now rejects them with the list
  of valid names.
- Wiki watch output said "unwatchd" instead of "unwatched".
- Query parser: named operators (`contains`, `starts`, `ends`, `in`,
  `not_in`) are parsed as operators, `NOT` is honored, bracket array values
  (e.g. `tags:in:[a,b]`) are supported, and result rendering was corrected.
- Advanced search: query fields now map to Taiga payload fields, so
  `assignee`, `tags`, `created`, `updated`, `points`, and `user_story`
  filters match. No-value operators (`field:exists`, `field:null`,
  `field:empty`) parse correctly. Task searches fetch project tasks with the
  project id instead of a user story id.
- Issue resolution: bare numeric identifiers resolve as project references
  first.
- Comment lifecycle, wiki page resolution, tag handling, and task references
  were corrected.
- Static tokens: the server now uses the refresh token when a static auth
  token has expired.

## [1.9.20] - 2026-01-19

### ✨ Added

- **Update User Story Status**
  - New `updateUserStoryStatus` tool
  - Allows updating the status of a user story (e.g., "New" -> "In Progress")
  - Validates status against project's workflow
  - Addresses feature gap compared to Issues

## [1.9.15] - 2025-01-XX

### 🎯 Major Features

#### Complete Pagination Support
- **Fixed Issue #2**: [List User Stories does not bring all the user stories](https://github.com/greddy7574/taigaMcpServer/issues/2)
- Added complete pagination support for ALL list operations
- No more missing data - all pages are automatically fetched

### ✨ Added

- **Get User Story by ID** - Completes Issue #2 implementation
  - New `getUserStory(userStoryId)` method in `taigaService.js`
  - New `getUserStory` MCP tool for querying individual user stories
  - Comprehensive user story details including Epic, Sprint, Points, Tasks
  - Test suite: `test/getUserStoryTest.js` (5 validations, 100% pass)

- **Pagination Module** (`src/pagination.js`)
  - New `fetchAllPaginated()` utility function for universal pagination handling
  - Supports multiple Taiga API response formats (paginated and non-paginated)
  - Intelligent detection of pagination metadata
  - Safety limit (max 100 pages) to prevent infinite loops
  - Graceful error handling with partial results

- **Comprehensive Pagination Tests** (`test/paginationTest.js`)
  - 10 test cases covering all pagination scenarios
  - Mock tests for utility functions
  - Real API tests for all list operations
  - 100% test success rate

- **Documentation**
  - New `docs/PAGINATION.md` with complete pagination guide
  - Architecture explanation and best practices
  - Performance considerations and optimization tips

### 🔄 Changed

All list methods in `TaigaService` now support full pagination:

- `listProjects()` - Returns ALL user projects across all pages
- `listUserStories(projectId)` - Returns ALL user stories (not just first page)
- `listIssues(projectId)` - Returns ALL issues across pagination
- `listMilestones(projectId)` - Returns ALL sprints/milestones
- `getIssuesByMilestone(projectId, milestoneId)` - Returns ALL issues in a sprint
- `listEpics(projectId)` - Returns ALL epics
- `listWikiPages(projectId)` - Returns ALL wiki pages

### 🛠️ Technical Improvements

- **Eliminated Circular Dependencies**
  - Separated pagination logic into dedicated module
  - Clean import structure: `taigaService.js` → `pagination.js` (no circular refs)

- **Backward Compatibility**
  - All existing MCP tool calls work without any changes
  - API interfaces remain unchanged
  - Only difference: now returns complete data sets

### 📊 Impact

**Before (v1.9.14 and earlier):**
- Projects with >30 user stories: Only first 30 visible to LLM
- Projects with >30 issues: Only first 30 accessible
- Large projects: Incomplete data caused incorrect analysis

**After (v1.9.15):**
- **100% data coverage** for projects with <3000 items (100 pages × 30 items/page)
- Automatic handling of all pagination scenarios
- LLM has access to complete project state

### 🧪 Testing

**New Test Suite:**
```bash
node test/paginationTest.js
```

**Results:**
- Total Tests: 10
- Passed: 10 (100%)
- Failed: 0

**Coverage:**
- Utility functions (mock data)
- Real API calls (all list operations)
- Edge cases (max page limit, partial failures)

### 📝 Contributors

- Thanks to [@josuelopezv](https://github.com/josuelopezv) for reporting Issue #2
- Implementation by Claude Code + Human collaboration

---

## [1.9.14] - 2025-01-XX

### Added
- 🧠 智能Issue解析功能
- 📚 文檔系統完善

### Changed
- Issue管理功能優化

---

## [1.9.13] - Previous Version

### Added
- Issue status update tool
- Various bug fixes

---

## [Previous Versions]

See Git history for changes in earlier versions:
- v1.9.0 - v1.9.12: Epic and Wiki management features
- v1.8.0: Base64 file upload architecture
- v1.7.0: Comment system
- v1.6.0: Batch operations and advanced queries
- v1.5.0: Modular architecture
- v1.0.0: Initial MCP implementation

---

**Legend:**
- 🎯 Major Features
- ✨ Added
- 🔄 Changed
- 🐛 Fixed
- 🛠️ Technical Improvements
- 📊 Impact
- 🧪 Testing
- 📝 Documentation
