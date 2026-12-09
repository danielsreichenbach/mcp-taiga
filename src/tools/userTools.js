/**
 * User tools for Taiga MCP Server
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { resolveProjectId, createSuccessResponse, createErrorResponse } from '../utils.js';

const taigaService = new TaigaService();

/**
 * List users tool
 */
export const listUsersTool = {
  name: 'listUsers',
  description: 'List Taiga users with their IDs, usernames, and email addresses. Pass projectIdentifier (project ID or slug) to list only that project\'s members; omit it to list all visible users.',
  schema: {
    projectIdentifier: z.string().optional().describe('Project ID or slug; omit to list all visible users')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      let projectId;
      if (projectIdentifier) {
        projectId = await resolveProjectId(projectIdentifier);
      }

      const users = await taigaService.listUsers(projectId);

      if (!users || users.length === 0) {
        return createSuccessResponse('No users found');
      }

      const list = users.map(u =>
        `- ${u.full_name || u.username} (@${u.username})${u.email ? ` <${u.email}>` : ''} - ID: ${u.id}`
      ).join('\n');

      const scope = projectId ? ` in project #${projectId}` : '';
      return createSuccessResponse(`Users${scope}:\n\n${list}\n\nTotal: ${users.length} users`);
    } catch (error) {
      return createErrorResponse(`Failed to list users: ${error.message}`);
    }
  }
};