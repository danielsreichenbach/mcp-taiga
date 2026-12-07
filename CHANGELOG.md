# Changelog

All notable changes to Taiga MCP Server will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

### Changed

- All user-facing tool output is now English. Chinese strings were removed.
- Pagination follows Taiga header-based pagination (`X-Taiga-Next`).
- `CLAUDE.md` was replaced by `AGENTS.md` (agents.md specification).
- `AUTHENTICATION.md` moved to `docs/AUTHENTICATION.md`.
- Documentation rewritten in Simplified Technical English; stale upstream
  wiki pages in `docs/` replaced by a documentation hub.
- Bumped `@modelcontextprotocol/sdk` to 1.30.0 and updated test assertions.

### Fixed

- Query parser: named operators (`contains`, `starts`, `ends`, `in`,
  `not_in`) are parsed as operators, `NOT` is honored, bracket array values
  (e.g. `tags:in:[a,b]`) are supported, and result rendering was corrected.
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
