# AGENTS.md

This file provides instructions to AI coding agents when they work in this
repository. It follows the [agents.md](https://agents.md/) specification.

## Project overview

Taiga MCP Server is a Model Context Protocol server for Taiga project
management. It exposes 76 tools across 15 categories. AI clients use the
tools to read and write projects, sprints, issues, user stories, tasks,
comments, attachments, epics, wiki pages, tags, memberships, and users.

This repository is a fork of [taigaMcpServer](https://github.com/greddy7574/taigaMcpServer)
by greddy7574. It adds a Streamable HTTP transport, MCP OAuth resource-server
behaviour, OIDC integration, and 30 new tools. The fork runs as a systemd user
service on the maintainer's workstation.

Two transports are supported:

- **stdio** (default): the MCP client starts `src/index.js` as a child
  process. Credentials come from the environment.
- **Streamable HTTP** (`MCP_TRANSPORT=http`): the server listens on
  `http://127.0.0.1:3000/mcp` by default and acts as an OAuth 2.1 resource
  server. Keycloak authenticates the client. The server exchanges each user's
  Keycloak token for a Taiga token.

## Commands

```bash
npm start                  # start stdio server
npm run start:http         # start HTTP server
npm test                   # unit + quick + HTTP auth + query parser + assignee rendering + comment resolution + issue resolution + logging
npm run test:unit          # unit tests only
npm run test:quick         # quick functionality tests
npm run test:http          # offline HTTP and OAuth test (mock issuer)
npm run test:basic         # MCP protocol tests (child process)
npm run test:integration   # Taiga API tests (needs credentials in .env)
npm run test:pagination    # pagination tests
npm run test:full          # MCP protocol + integration suites
```

There is no build step. Node.js 22 or newer is required. The local toolchain
uses [mise](https://mise.jdx.dev) (see `.mise.toml`).

## Architecture

```
src/
├── index.js          # entry point; selects stdio or http transport
├── server.js         # creates the MCP server, registers all tools
├── resources.js      # static MCP resources for Taiga data types
├── http.js           # Streamable HTTP server, OAuth metadata, auth router
├── auth/
│   ├── context.js    # per-request auth info (HTTP user identity)
│   └── oidc.js       # OIDC discovery, JWKS token verification
├── taigaAuth.js      # stdio auth: normal, oidc, oidc-token, token modes
├── taigaService.js   # Taiga API client (axios), per-user auth in HTTP mode
├── pagination.js     # fetchAllPaginated() for Taiga header-based pagination
├── logger.js         # leveled logging (LOG_LEVEL) to stderr
├── query/            # advanced query parser, grammar, and executor
├── constants.js      # shared constants, messages, endpoints
├── utils.js          # resolveProjectId, formatters, response helpers
└── tools/            # one module per category, registered via tools/index.js
```

Tool modules export tool definitions. `src/tools/index.js` holds the registry
(`toolRegistry`, `getAllTools`, `registerAllTools`). Each tool handler runs
inside `runWithAuthInfo`, so HTTP-mode handlers receive the authenticated
user's identity.

### Tool categories (15 categories, 76 tools)

| Category | Module | Count |
|---|---|---|
| auth | `authTools.js` | 1 |
| projects | `projectTools.js` | 6 |
| user stories | `userStoryTools.js` | 8 |
| tasks | `taskTools.js` | 6 |
| issues | `issueTools.js` | 12 |
| sprints | `sprintTools.js` | 7 |
| batch | `batchTools.js` | 3 |
| search | `advancedSearchTools.js` | 3 |
| comments | `commentTools.js` | 4 |
| attachments | `attachmentTools.js` | 4 |
| epics | `epicTools.js` | 7 |
| wiki | `wikiTools.js` | 6 |
| tags | `tagTools.js` | 4 |
| memberships | `membershipTools.js` | 4 |
| users | `userTools.js` | 1 |

README.md lists every tool with a description. Keep it in sync when you add
or remove a tool.

## Authentication

### stdio modes

`TAIGA_AUTH_MODE` selects the mode. The default is `auto`.

| Mode | Use case |
|---|---|
| `normal` | Local Taiga account, username and password |
| `oidc` | Keycloak password grant (Direct Access Grants on, no MFA) |
| `oidc-token` | Ready-made Keycloak access token (MFA environments) |
| `token` | Ready-made Taiga auth token, optional refresh token |

OIDC modes exchange the Keycloak token for a Taiga token through Taiga's
`openid` login type (`taiga-contrib-openid-auth` plugin). The server does not
use the Keycloak token as the bearer token for later Taiga API calls.

### HTTP mode (MCP OAuth)

The server validates Keycloak JWTs against the issuer's JWKS. It checks the
`aud` claim (`TAIGA_MCP_AUDIENCE`) or the `azp` claim
(`TAIGA_MCP_ALLOWED_CLIENT_IDS`), then exchanges the token for a Taiga token
per user. Tokens are cached per `issuer + subject`
(`TAIGA_MCP_TOKEN_CACHE_SECONDS`, default 300).

## Deployment

The production deployment is a systemd user service named `mcp-taiga.service`.

- Unit file: `~/.config/systemd/user/mcp-taiga.service`
- Environment file: `~/.config/mcp-taiga/mcp-taiga.env` (mode 600)
- Endpoint: `http://127.0.0.1:8766/mcp`
- Keycloak issuer: `https://sso.example.com/realms/example-realm`
- Taiga API: `https://taiga.example.com/api/v1`
- Client check: `TAIGA_MCP_ALLOWED_CLIENT_IDS=taiga` (fallback; the audience
  mapper is preferred where it is available)

OpenCode connects as a remote server with a pre-registered OAuth client:
`client_id: taiga`, loopback callback on port 19876, secret from the
`TAIGA_OIDC_CLIENT_SECRET` environment variable.

docs/AUTHENTICATION.md documents the full setup, including the unit file, the
environment file, the Keycloak configuration, and troubleshooting.

## Release process

Releases are published from version tags. The `publish.yml` workflow
tests the tagged commit, publishes the package to npm with OIDC
trusted publishing, and then creates a GitHub Release with `gh`. The
release notes come from the matching `CHANGELOG.md` section.

To cut a release:

1. Move the `[Unreleased]` entries into a new version section in
   `CHANGELOG.md`. Bump `version` in `package.json`.
2. Commit the changes, then create an annotated tag `v<version>`.
3. Push `main` and the tag: `git push origin main --follow-tags`.
4. Verify with `npm view @danielsreichenbach/mcp-taiga version` and
   `gh release view v<version>`.

The tag version must match the `package.json` version; the workflow
enforces this. Tags on this repository belong to this project only;
do not push upstream release tags here.

Manual fallback for the release step: `gh release create v<version>
--title v<version> --notes-file <changelog-section-file>`.

## Development conventions

- ES modules only. Imports must include the `.js` extension.
- Match the style of the surrounding code. Keep changes surgical.
- Use `createSuccessResponse` and `createErrorResponse` from `utils.js` for
  tool responses.
- Every tool definition needs a `description` that tells agents which
  identifiers to pass and where to find valid values.
- Data-type knowledge (field shapes, relationships) belongs in
  `src/resources.js`, not in tool descriptions.
- Use `resolveProjectId` for project identifiers (numeric ID, slug, or name).
- Use `fetchAllPaginated` from `pagination.js` for list endpoints. Taiga uses
  header-based pagination (`X-Pagination-Next`).
- All user-facing text is English. Do not add other languages to tool output.
- Write documentation prose in Simplified Technical English (ASD-STE100).
  Keep sentences short and direct.
- Use Conventional Commits with a scope: `feat(tools): ...`, `fix(auth): ...`,
  `docs: ...`.

## Agent skill for Taiga content

`.agents/skill/taiga/SKILL.md` defines the writing style and evidence rules
for Taiga issues, stories, tasks, comments, and wiki pages. Apply it when you
create or update Taiga content through the MCP tools. Do not touch Taiga on
your own initiative; only act when the user mentions Taiga.

## Testing

Tests live in `test/`. See `test/README.md` for the full layout.

- `unitTest.js`, `quickTest.js`: no network, no credentials.
- `httpAuthTest.js`: offline HTTP and OAuth test with a mock Keycloak issuer
  and a mock Taiga API.
- `queryParserFixTest.js`: query parser regression tests.
- `assigneeRenderFixTest.js`: assignee rendering regression tests.
- `loggerTest.js`: leveled logging (`LOG_LEVEL`) tests.
- `paginationTest.js`: pagination helpers.
- `integration.js`: real Taiga API; needs `.env` credentials. Skipped without
  credentials.
- `mcpTest.js`: MCP protocol test with a child process.

Run `npm test` before you commit. Run `npm run test:http` when you change
`src/http.js`, `src/auth/`, or `src/taigaAuth.js`.

## Configuration reference

`.env.example` documents every environment variable with comments.
docs/AUTHENTICATION.md contains the full variable tables for stdio and HTTP modes.
Do not commit `.env`.
