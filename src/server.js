import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { TaigaService } from './taigaService.js';
import { SERVER_INFO, RESOURCE_URIS } from './constants.js';
import { registerAllTools } from './tools/index.js';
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
          text: `Taiga API Documentation

This MCP server allows you to interact with Taiga using natural language.
You can perform the following actions:

1. List your projects
2. Create user stories within a project
3. List user stories in a project
4. Create tasks within a user story
5. List tasks in a user story
6. Create issues in a project
7. List issues in a project
8. List sprints (milestones) in a project
9. Get sprint details and statistics
10. Create new sprints
11. Get single issue details (including sprint info)
12. Get issues by sprint
13. Authenticate with Taiga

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

  registerAllTools(server);

  return server;
}
