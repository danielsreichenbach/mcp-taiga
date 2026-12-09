# Taiga MCP Server

An MCP server for Taiga project management. AI clients read and write Taiga
data through 76 tools: projects, sprints, issues, user stories, tasks,
comments, attachments, epics, wiki pages, tags, memberships, and users.

The server supports two transports:

- **stdio**: the MCP client starts the server as a child process. Credentials
  come from the environment.
- **Streamable HTTP**: the server runs as a service and acts as an OAuth 2.1
  resource server. Keycloak authenticates each client. The server then
  exchanges each user's token for a Taiga token.

[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![GitHub](https://img.shields.io/badge/GitHub-mcp--taiga-blue?logo=github)](https://github.com/danielsreichenbach/mcp-taiga)

This repository builds on the `taigaMcpServer` work by greddy7574. It adds the
HTTP transport, the OIDC integration, and 30 new tools. See
[Attribution and license](#attribution-and-license).

## Features

### Authentication and deployment

- Local Taiga login with username and password.
- OIDC login through Keycloak. Three stdio variants are supported: password
  grant, static access token, and static Taiga token.
- MCP OAuth for HTTP. The server validates Keycloak JWTs through JWKS and
  exchanges each token for a Taiga token per user.
- Audience and client-ID checks reject tokens that were issued for other
  services.
- Deployment options: install from a git checkout, Docker, and a systemd
  user service.

### Project management

- **Projects**: list, create, edit, members, statistics.
- **Sprints**: create, edit, delete, statistics, issues per sprint.
- **Issues**: full lifecycle, status, assignment, sprint links, metadata
  lists.
- **User stories**: full lifecycle, status, points, sprint links.
- **Tasks**: create, list, edit, delete, statuses.
- **Epics**: create, update, link user stories.
- **Wiki**: create, update, delete, watch pages.
- **Tags, memberships, roles, users**: list and manage.

### Collaboration and search

- **Comments**: add, list, edit, delete on issues, stories, and tasks.
- **Attachments**: upload by file path or Base64, list, download, delete.
- **Batch operations**: create up to 20 issues, user stories, or tasks in one
  call.
- **Advanced query syntax**: `field:operator:value` conditions, AND/OR/NOT,
  ORDER BY, and LIMIT.
- **Pagination**: list tools that use Taiga's paginated endpoints fetch every
  page, up to a 100-page safety cap.

### MCP resources

- `taiga://data-types`: one resource per Taiga data type (project, user
  story, issue, task, epic, sprint, wiki page, tag, membership, comment,
  attachment, points). Each documents the fields, relationships, and tools
  for that type.
- `taiga://projects`: your projects, listed live.
- `docs://taiga/api`: server overview and conventions.

## Requirements

- Node.js 22 or newer. HTTP/OIDC mode requires the global WebCrypto API.
- A Taiga account with API access.
- For OIDC: a Keycloak realm and the `taiga-contrib-openid-auth` plugin on the
  Taiga backend.

## Installation

### Option 1: npm (recommended)

```bash
# Run directly (stdio)
npx @danielsreichenbach/mcp-taiga

# Or install globally; the command is then "mcp-taiga"
npm install -g @danielsreichenbach/mcp-taiga
```

Provide credentials through environment variables (see Configuration below).
The global install also works in client configs that expect a command: use
`mcp-taiga` instead of `node /absolute/path/src/index.js`.

### Option 2: Run from source (git)

```bash
git clone https://github.com/danielsreichenbach/mcp-taiga.git
cd mcp-taiga
npm ci
cp .env.example .env
```

Edit `.env`. Then point your MCP client at `node /absolute/path/src/index.js`.

### Option 3: Docker

```bash
# Build the image
docker build -t mcp-taiga .

# stdio mode
docker run --rm -i --env-file .env mcp-taiga

# Streamable HTTP with MCP OAuth
docker run --rm -p 3000:3000 \
  -e MCP_TRANSPORT=http \
  -e MCP_HTTP_HOST=0.0.0.0 \
  -e MCP_HTTP_PORT=3000 \
  --env-file .env \
  mcp-taiga
```

Docker Compose provides three services:

```bash
docker compose up --build              # stdio service
docker compose --profile http up --build   # HTTP service on port 3000
docker compose --profile dev up            # development service
```

Set `MCP_PUBLIC_URL`, `TAIGA_OIDC_ISSUER`, and either `TAIGA_MCP_AUDIENCE` or
`TAIGA_MCP_ALLOWED_CLIENT_IDS` in `.env` for HTTP mode.

### Option 4: systemd user service (recommended for local OIDC)

Run the server as a systemd user service. The service starts at login,
restarts after a crash, and serves Streamable HTTP on the loopback interface.
Full OIDC authentication then works for every MCP client on the machine.

Create the environment file `~/.config/mcp-taiga/mcp-taiga.env` (mode 600):

```ini
MCP_TRANSPORT=http
MCP_HTTP_HOST=127.0.0.1
MCP_HTTP_PORT=8766
MCP_PUBLIC_URL=http://127.0.0.1:8766/mcp
TAIGA_API_URL=https://taiga.example.com/api/v1
TAIGA_OIDC_ISSUER=https://sso.example.com/realms/your-realm
TAIGA_MCP_ALLOWED_CLIENT_IDS=taiga
```

Create the unit file `~/.config/systemd/user/mcp-taiga.service`:

```ini
[Unit]
Description=Taiga MCP Server (streamable-http, MCP OAuth)
After=network.target

[Service]
Type=simple
EnvironmentFile=%h/.config/mcp-taiga/mcp-taiga.env
ExecStart=%h/.local/share/mise/installs/node/24/bin/node %h/Repos/github.com/danielsreichenbach/mcp-taiga/src/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Adapt `ExecStart` to your system. The first path is the Node.js binary. The
second path is the repository checkout. This example uses the Node.js 24
installation managed by mise.

Start the service:

```bash
systemctl --user daemon-reload
systemctl --user enable --now mcp-taiga.service
curl -s http://127.0.0.1:8766/healthz
```

The server listens at `http://127.0.0.1:8766/mcp`. Point your MCP client at
this URL. docs/AUTHENTICATION.md contains the complete walkthrough, including the
Keycloak setup and client configurations.

## Configuration

### Authentication modes

Four authentication modes work with stdio:

| Mode | Use when | Main variables |
|------|----------|----------------|
| `normal` | Local Taiga account | `TAIGA_USERNAME`, `TAIGA_PASSWORD` |
| `oidc` | Keycloak with Direct Access Grants and no MFA | `TAIGA_USERNAME`, `TAIGA_PASSWORD`, `TAIGA_OIDC_CLIENT_ID`, `TAIGA_OIDC_ISSUER` |
| `oidc-token` | MFA is on, or Direct Access Grants are off | `TAIGA_OIDC_ACCESS_TOKEN` |
| `token` | You already have a Taiga auth token | `TAIGA_AUTH_TOKEN` |

`TAIGA_AUTH_MODE` selects the mode. The default is `auto`. Auto detection
prefers `token`, then `oidc-token`, then `oidc`, then `normal`.

`oidc` uses the OAuth password grant. Keycloak can reject this grant when MFA
is enforced. Use `oidc-token` for stdio with MFA. HTTP mode uses the
authorization code flow, so Keycloak handles MFA in the browser.

For OIDC, the server gets a Keycloak access token. It sends the token to
Taiga's `openid` login type, which the
[taiga-contrib-openid-auth](https://github.com/robrotheram/taiga-contrib-openid-auth)
plugin provides. Taiga returns a normal auth token. The server does not use
the Keycloak token as the bearer token for later Taiga API calls.

### Logging

`LOG_LEVEL` sets the log threshold. All log output goes to stderr. In stdio
mode, stdout stays free for MCP protocol traffic.

| Level | Output |
|-------|--------|
| `error` | Failures only |
| `warn` | Recoverable problems |
| `info` | Startup and lifecycle events (default) |
| `debug` | HTTP requests, Taiga API calls, tool invocation times |
| `silent` | No output |

Set `LOG_LEVEL=debug` for troubleshooting. Debug output contains request
methods, paths, status codes, and durations. It does not contain headers,
bodies, or tokens.

### stdio client configuration

#### Claude Desktop

Add an entry to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mcp-taiga": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-taiga/src/index.js"],
      "env": {
        "TAIGA_API_URL": "https://taiga.example.com/api/v1",
        "TAIGA_USERNAME": "your_username",
        "TAIGA_PASSWORD": "your_password"
      }
    }
  }
}
```

For an OIDC instance, set `TAIGA_AUTH_MODE`, `TAIGA_OIDC_CLIENT_ID`,
`TAIGA_OIDC_ISSUER`, and the related variables instead. See docs/AUTHENTICATION.md.

#### Claude Code

```bash
claude mcp add taiga \
  --env TAIGA_API_URL=https://taiga.example.com/api/v1 \
  -- node /absolute/path/to/mcp-taiga/src/index.js
```

Put `--env` flags after the server name. Add more flags for your auth mode.

#### OpenCode

OpenCode V2 uses `mcp.servers`. Add an entry to `opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taiga": {
        "type": "local",
        "command": ["node", "/absolute/path/to/mcp-taiga/src/index.js"],
        "environment": {
          "TAIGA_API_URL": "https://taiga.example.com/api/v1",
          "TAIGA_USERNAME": "{env:TAIGA_USERNAME}",
          "TAIGA_PASSWORD": "{env:TAIGA_PASSWORD}"
        }
      }
    }
  }
}
```

Use `{env:NAME}` to read a variable from your shell. Do not write secrets into
the file.

#### Docker

```json
{
  "mcpServers": {
    "mcp-taiga": {
      "command": "docker",
      "args": [
        "run", "--rm", "-i",
        "--env-file", "/absolute/path/to/.env",
        "mcp-taiga:latest"
      ]
    }
  }
}
```

### HTTP client configuration

With the systemd service, the endpoint is `http://127.0.0.1:8766/mcp`.

#### OpenCode

OpenCode uses OAuth for remote servers. This configuration reuses the `taiga`
Keycloak client and pins the loopback callback port:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taiga": {
        "type": "remote",
        "url": "http://127.0.0.1:8766/mcp",
        "oauth": {
          "client_id": "taiga",
          "client_secret": "{env:TAIGA_OIDC_CLIENT_SECRET}",
          "scope": "openid email",
          "callback_port": 19876,
          "redirect_uri": "http://127.0.0.1:19876/callback"
        }
      }
    }
  }
}
```

Register `http://127.0.0.1:19876/callback` as a valid redirect URI of the
`taiga` client in Keycloak. Keep the client secret in an environment variable.
Run `/mcps` in OpenCode to sign in.

#### Claude Code

```bash
claude mcp add --transport http taiga http://127.0.0.1:8766/mcp
```

Then run `/mcp` and complete the sign-in. Claude Code registers a dynamic
client. Configure dynamic client registration or a pre-registered client in
Keycloak first.

### Where to find more

docs/AUTHENTICATION.md contains the full variable reference, the Keycloak setup,
all client configurations, verification steps, and troubleshooting.

The [Taiga API documentation](https://docs.taiga.io/api.html) describes the
REST API that this server calls.

## Usage examples

### Sprint management

```
"Show me all sprints in project MyApp"
→ List of sprints with status and dates

"Get details for Sprint 5"
→ Sprint info: timeline, metrics, ownership, user stories

"Create a new sprint called 'Q1 Release' from 2024-01-01 to 2024-03-31"
→ Created sprint details
```

### Issue tracking

```
"List all issues in project MyApp"
→ Issues with sprint assignments and status

"Update issue 838 status to 'In Progress'"
→ Status updated with confirmation

"Assign issue 838 to John Doe"
→ Issue assigned to a team member

"Add issue 838 to Sprint 1.0.95"
→ Issue moved to the sprint
```

### User stories and tasks

```
"List all user stories in project MyApp"
→ User stories with status and assignments

"Create these 5 issues in batch: Bug1, Bug2, Feature1, Task1, Task2"
→ Batch results with success status per item

"Show user stories with 5+ points created this week:
 points:>=5 AND created:this_week ORDER BY points DESC"
→ Filtered stories with point breakdown
```

### Comments and attachments

```
"Add comment to issue #123: 'This needs more testing'"
→ Comment added with timestamp

"Upload design.pdf to user story #456"
→ File uploaded with size and metadata

"Download attachment #123 to /Downloads/documents/"
→ File downloaded to the target path
```

### Epics and wiki

```
"Create epic 'API v2.0 Migration' in project MyApp"
→ Epic created with ID and color

"Link user story #456 to epic #789"
→ Story linked to the epic

"Create wiki page 'api-documentation' with content about API usage"
→ Wiki page created with slug
```

## Available tools (76)

### Authentication (1 tool)

| Tool | Description |
|------|-------------|
| `authenticate` | Authenticate with the Taiga API. Accepts username and password, or a Keycloak `accessToken` for OIDC instances. |

### Project management (6 tools)

| Tool | Description |
|------|-------------|
| `listProjects` | Get all accessible projects |
| `getProject` | View detailed project information |
| `listProjectMembers` | List project members with user IDs, membership IDs, and role names |
| `createProject` | Create a new project; module flags apply after creation |
| `editProject` | Update project name, description, privacy, or modules |
| `getProjectStats` | Get point and milestone statistics for a project |

### Sprint management (7 tools)

| Tool | Description |
|------|-------------|
| `listMilestones` | List all sprints in a project |
| `getMilestone` | Get complete sprint details including user stories, timeline, metrics, and full JSON data |
| `getMilestoneStats` | Get sprint progress and statistics |
| `createMilestone` | Create new sprints with dates |
| `editMilestone` | Update sprint name, description, dates, or closed state |
| `deleteMilestone` | Permanently delete a sprint |
| `getIssuesByMilestone` | View all issues in a sprint |

### Issue management (12 tools)

| Tool | Description |
|------|-------------|
| `listIssues` | List issues with sprint info |
| `getIssue` | Get detailed issue or user story information |
| `createIssue` | Create issues with priorities/types |
| `editIssue` | Update subject, description, tags, or assignee |
| `updateIssueStatus` | Update issue or user story status (e.g., "In Progress", "Done") |
| `addIssueToSprint` | Assign issues or user stories to sprints or remove from sprints |
| `assignIssue` | Assign issues or user stories to team members or unassign |
| `deleteIssue` | Permanently delete an issue or user story |
| `listIssueStatuses` | List issue statuses with their IDs |
| `listIssueTypes` | List issue types (bug, task, enhancement) with their IDs |
| `listIssuePriorities` | List issue priorities with their IDs |
| `listIssueSeverities` | List issue severities with their IDs |

### User story management (8 tools)

| Tool | Description |
|------|-------------|
| `listUserStories` | View user stories in a project |
| `getUserStory` | Get detailed user story information |
| `createUserStory` | Create new user stories |
| `updateUserStory` | Update subject, description, tags, or points |
| `updateUserStoryStatus` | Update user story status |
| `assignUserStoryToSprint` | Assign a user story to a sprint or unassign it |
| `deleteUserStory` | Permanently delete a user story |
| `listUserStoryStatuses` | List user story statuses with their IDs |

### Task management (6 tools)

| Tool | Description |
|------|-------------|
| `createTask` | Create tasks linked to user stories |
| `listTasks` | List all tasks in a project |
| `getTask` | Get detailed task information |
| `editTask` | Update task subject, description, status, or tags |
| `deleteTask` | Permanently delete a task |
| `listTaskStatuses` | List task statuses with their IDs |

### Batch operations (3 tools)

| Tool | Description |
|------|-------------|
| `batchCreateIssues` | Batch create multiple issues (up to 20) |
| `batchCreateUserStories` | Batch create multiple user stories |
| `batchCreateTasks` | Batch create multiple tasks for a user story |

### Advanced search (3 tools)

| Tool | Description |
|------|-------------|
| `advancedSearch` | Execute advanced SQL-like queries |
| `queryHelp` | Get query syntax help and examples |
| `validateQuery` | Validate query syntax before execution |

### Comment system (4 tools)

| Tool | Description |
|------|-------------|
| `addComment` | Add comments to issues, stories, or tasks |
| `listComments` | View comment history for items |
| `editComment` | Edit existing comments |
| `deleteComment` | Delete comments |

### File attachments (4 tools)

| Tool | Description |
|------|-------------|
| `uploadAttachment` | Upload files by path or Base64 to issues, stories, or tasks |
| `listAttachments` | View attachment list with file sizes and upload dates |
| `downloadAttachment` | Download attachments by ID |
| `deleteAttachment` | Delete an attachment by ID |

### Epic management (7 tools)

| Tool | Description |
|------|-------------|
| `createEpic` | Create large-scale epic features |
| `listEpics` | List all epics in a project |
| `getEpic` | Get epic details and progress stats |
| `updateEpic` | Update epic information and status |
| `linkStoryToEpic` | Link user stories to epics |
| `unlinkStoryFromEpic` | Unlink a story from an epic, or from all epics |
| `deleteEpic` | Permanently delete an epic |

### Wiki management (6 tools)

| Tool | Description |
|------|-------------|
| `createWikiPage` | Create project wiki pages with Markdown support |
| `listWikiPages` | List all wiki pages in a project |
| `getWikiPage` | Get wiki page details by ID or slug |
| `updateWikiPage` | Update wiki page content and settings |
| `deleteWikiPage` | Delete wiki pages (irreversible) |
| `watchWikiPage` | Watch or unwatch wiki pages for notifications |

### Tag management (4 tools)

| Tool | Description |
|------|-------------|
| `listProjectTags` | List project tags with their colors |
| `createProjectTag` | Create a tag in a project |
| `editProjectTag` | Rename or recolor a project tag |
| `deleteProjectTag` | Delete a tag definition from a project |

### Membership management (4 tools)

| Tool | Description |
|------|-------------|
| `createMembership` | Add a user to a project (the user must be a contact) |
| `editMembership` | Change the role of a project membership |
| `deleteMembership` | Remove a user from a project |
| `listRoles` | List roles with their IDs, optionally filtered by project |

### User management (1 tool)

| Tool | Description |
|------|-------------|
| `listUsers` | List Taiga users, optionally filtered by project |

## MCP resources

| Resource | Content |
|----------|---------|
| `taiga://data-types` | Index of the data type resources |
| `taiga://data-types/project` | Project fields, module flags, tools |
| `taiga://data-types/user-story` | Story fields, epics, points model |
| `taiga://data-types/issue` | Issue fields and metadata resolution |
| `taiga://data-types/task` | Task fields and parent story link |
| `taiga://data-types/epic` | Epic fields and the relation API |
| `taiga://data-types/sprint` | Milestone fields and stats shapes |
| `taiga://data-types/wiki-page` | Wiki page fields and pagination |
| `taiga://data-types/tag` | Tag fields and assignment rules |
| `taiga://data-types/membership` | Membership and role rules |
| `taiga://data-types/comment` | Comment lifecycle |
| `taiga://data-types/attachment` | Attachment endpoints and delete rules |
| `taiga://data-types/points` | Role-based story point estimation |
| `taiga://projects` | Your projects, listed live |
| `docs://taiga/api` | Server overview and conventions |

## Documentation

| Document | Content |
|----------|---------|
| [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md) | Install, all authentication modes, Keycloak setup, systemd service, client configs, troubleshooting |
| [CHANGELOG.md](CHANGELOG.md) | Release history and unreleased changes |
| [test/README.md](test/README.md) | Test suites and how to run them |
| [AGENTS.md](AGENTS.md) | Instructions for AI coding agents |
| [.agents/skill/taiga/SKILL.md](.agents/skill/taiga/SKILL.md) | Writing-style skill for Taiga content |

The upstream project keeps a historical wiki with translated guides:
[taigaMcpServer wiki](https://github.com/greddy7574/taigaMcpServer/wiki).
The guides describe older versions. Use the documents in this repository as
the current reference.

## Development

```bash
npm test              # unit, quick, HTTP auth, query parser, assignee rendering, logging
npm run test:unit     # unit tests only
npm run test:http     # offline HTTP and OAuth test
npm run test:full     # MCP protocol + integration suites
```

See [test/README.md](test/README.md) for the full test layout.

## Attribution and license

ISC License.

This project was **inspired by** [mcpTAIGA](https://github.com/adriapedralbes/mcpTAIGA)
by [adriapedralbes](https://github.com/adriapedralbes), and builds on the
[taigaMcpServer](https://github.com/greddy7574/taigaMcpServer) work by
greddy7574. This repository is a substantial fork with a new architecture,
the HTTP transport, OIDC integration, and additional tools. It keeps the same
ISC license terms.

Parts of the original work were developed collaboratively with Claude Code.