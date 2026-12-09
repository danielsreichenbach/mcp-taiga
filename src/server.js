import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { TaigaService } from './taigaService.js';
import { SERVER_INFO, RESOURCE_URIS } from './constants.js';
import { registerAllTools } from './tools/index.js';
import { registerDataTypeResources } from './resources.js';
import { runWithAuthInfo } from './auth/context.js';
import { describeAuthMode } from './taigaAuth.js';

/**
 * Build an MCP server with all tools and resources registered.
 * A new instance is created for each HTTP request.
 * @returns {McpServer}
 */
export function createMcpServer() {
  const server = new McpServer({
    name: SERVER_INFO.name,
    version: SERVER_INFO.version
  });

  const taigaService = new TaigaService();
  const authDescription =
    process.env.MCP_TRANSPORT === 'http'
      ? 'OIDC bearer token (per request)'
      : describeAuthMode();

  server.resource(
    'taiga-api-docs',
    RESOURCE_URIS.API_DOCS,
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          text: `Taiga MCP Server

This server exposes 76 tools over 15 categories: projects, user stories,
tasks, issues, sprints (milestones), epics, batch operations, advanced
search, comments, attachments, wiki pages, tags, memberships, and users.

Read taiga://data-types for the data model: one resource per Taiga data
type documents its fields, relationships, and the tools that operate on
it. taiga://projects lists your projects live.

Key conventions:
- Objects have a global id and, inside a project, a per-project ref
  (e.g. #1). All work-item types share one ref counter per project.
- Status, priority, severity, type, and role values are names resolved
  against the project; the list* metadata tools show the valid names.
- Story points are role-based estimates; see taiga://data-types/points.

The server connects to the Taiga API at ${process.env.TAIGA_API_URL || 'https://api.taiga.io/api/v1'}.

The server authenticates using: ${authDescription}.

You can also use the 'authenticate' tool to manually authenticate or use different credentials.
For HTTP with OIDC, the request bearer token is exchanged for a Taiga token.
`
        }
      ]
    })
  );

  server.resource(
    'projects',
    RESOURCE_URIS.PROJECTS,
    async (uri, extra) => {
      return runWithAuthInfo(extra?.authInfo, async () => {
        try {
          const projects = await taigaService.listProjects();
          return {
            contents: [
              {
                uri: uri.href,
                text: `Your Taiga Projects:

${projects.map(p => `- ${p.name} (ID: ${p.id}, Slug: ${p.slug})`).join('\n')}
            `
              }
            ]
          };
        } catch (error) {
          return {
            contents: [
              {
                uri: uri.href,
                text: `Error fetching projects: ${error.message}`
              }
            ]
          };
        }
      });
    }
  );

  registerDataTypeResources(server);
  registerAllTools(server);

  return server;
}
