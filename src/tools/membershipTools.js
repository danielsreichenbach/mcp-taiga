/**
 * Membership and role tools for Taiga MCP Server
 * Manage project memberships and list available roles
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { resolveProjectId, createSuccessResponse, createErrorResponse } from '../utils.js';

const taigaService = new TaigaService();

/**
 * Create membership tool
 */
export const createMembershipTool = {
  name: 'createMembership',
  description: 'Add a user to a project. projectIdentifier is the project ID or slug; role is a role ID from listRoles; username is the Taiga username or email. Taiga requires the user to already be a contact of the authenticated user; otherwise it rejects with "The user must be a valid contact".',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    role: z.number().describe('Role ID (use listRoles to find valid roles)'),
    username: z.string().describe('Username or email of the user to add')
  },

  handler: async ({ projectIdentifier, role, username }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const membership = await taigaService.createMembership({ project: projectId, role, username });

      return createSuccessResponse(`Membership created successfully

Project ID: ${projectId}
User: ${username}
Role ID: ${role}
Membership ID: ${membership?.id ?? 'n/a (invitation sent)'}`);
    } catch (error) {
      return createErrorResponse(`Failed to create membership: ${error.message}`);
    }
  }
};

/**
 * Edit membership tool
 */
export const editMembershipTool = {
  name: 'editMembership',
  description: 'Change the role of a project membership. membershipId is shown by listProjectMembers; role is a role ID from listRoles.',
  schema: {
    membershipId: z.number().describe('Membership ID (shown by listProjectMembers)'),
    role: z.number().describe('New role ID (use listRoles to find valid roles)')
  },

  handler: async ({ membershipId, role }) => {
    try {
      await taigaService.editMembership(membershipId, { role });
      return createSuccessResponse(`Membership updated successfully

Membership ID: ${membershipId}
New role ID: ${role}`);
    } catch (error) {
      return createErrorResponse(`Failed to edit membership: ${error.message}`);
    }
  }
};

/**
 * Delete membership tool
 */
export const deleteMembershipTool = {
  name: 'deleteMembership',
  description: 'Remove a user from a project. membershipId is shown by listProjectMembers.',
  schema: {
    membershipId: z.number().describe('Membership ID (shown by listProjectMembers)')
  },

  handler: async ({ membershipId }) => {
    try {
      await taigaService.deleteMembership(membershipId);
      return createSuccessResponse(`Membership ${membershipId} removed successfully`);
    } catch (error) {
      return createErrorResponse(`Failed to delete membership: ${error.message}`);
    }
  }
};

/**
 * List roles tool
 */
export const listRolesTool = {
  name: 'listRoles',
  description: 'List roles with their IDs, needed for memberships. Pass projectIdentifier to list only that project\'s roles — those are the valid ones for createMembership/editMembership in the project. Without it, all instance-wide roles are returned.',
  schema: {
    projectIdentifier: z.string().optional().describe('Project ID or slug; omit to list all roles')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = projectIdentifier ? await resolveProjectId(projectIdentifier) : undefined;
      const roles = await taigaService.listRoles(projectId);

      if (!roles || roles.length === 0) {
        return createErrorResponse('No roles found');
      }

      const list = roles.map(r => `- ${r.name} (ID: ${r.id})${r.description ? `: ${r.description}` : ''}${r.computable ? ' [computable points]' : ''}`).join('\n');
      const scope = projectId != null ? ` in project #${projectId}` : '';
      return createSuccessResponse(`Available roles${scope}:\n\n${list}`);
    } catch (error) {
      return createErrorResponse(`Failed to list roles: ${error.message}`);
    }
  }
};