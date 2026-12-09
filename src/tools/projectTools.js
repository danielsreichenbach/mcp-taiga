/**
 * Project-related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { RESPONSE_TEMPLATES } from '../constants.js';
import { 
  formatProjectList,
  formatDateTime,
  createErrorResponse,
  createSuccessResponse,
  getSafeValue,
  resolveProjectId
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Tool to list all user projects
 */
export const listProjectsTool = {
  name: 'listProjects',
  description: 'List all Taiga projects the authenticated user can see, with their IDs and slugs. Use the ID or slug as projectIdentifier for tools that take it; epic tools take the numeric project ID.',
  schema: {},
  handler: async () => {
    try {
      const projects = await taigaService.listProjects();

      if (projects.length === 0) {
        return createSuccessResponse(RESPONSE_TEMPLATES.NO_PROJECTS);
      }

      const projectsText = `Your Taiga Projects:\n\n${formatProjectList(projects)}`;
      return createSuccessResponse(projectsText);
    } catch (error) {
      return createErrorResponse(`Failed to list projects: ${error.message}`);
    }
  }
};

/**
 * Tool to get project details
 */
export const getProjectTool = {
  name: 'getProject',
  description: 'Get details of one project: name, ID, slug, description, member count, and which modules (issues, kanban, backlog, wiki, epics) are activated. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
  },
  handler: async ({ projectIdentifier }) => {
    try {
      let project;

      // Try to get project by ID first
      if (!isNaN(projectIdentifier)) {
        try {
          project = await taigaService.getProject(projectIdentifier);
        } catch (error) {
          // If that fails, try by slug
          project = await taigaService.getProjectBySlug(projectIdentifier);
        }
      } else {
        // If it's not a number, try by slug
        project = await taigaService.getProjectBySlug(projectIdentifier);
      }

      const yesNo = value => (value ? 'Yes' : 'No');

      const projectDetails = `Project Details:

Name: ${project.name}
ID: ${project.id}
Slug: ${project.slug}
Description: ${getSafeValue(project.description, 'No description')}
Created: ${formatDateTime(project.created_date)}
Total Members: ${project.total_memberships}
Private: ${yesNo(project.is_private)}

Modules:
- Issues: ${yesNo(project.is_issues_activated)}
- Kanban: ${yesNo(project.is_kanban_activated)}
- Backlog: ${yesNo(project.is_backlog_activated)}
- Wiki: ${yesNo(project.is_wiki_activated)}
- Epics: ${yesNo(project.is_epics_activated)}`;

      return createSuccessResponse(projectDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get project details: ${error.message}`);
    }
  }
};
/**
 * Tool to list project members
 */
export const listProjectMembersTool = {
  name: 'listProjectMembers',
  description: 'List the members of a project with their user IDs, membership IDs, and role names, useful for assigning issues or user stories. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const members = await taigaService.getProjectMembers(projectId);

      if (!members || members.length === 0) {
        return createSuccessResponse(`No members found for project #${projectId}`);
      }

      // Role names are decoration; fall back to IDs if the lookup fails.
      // Project-scoped roles match the role IDs used by memberships.
      let roles = [];
      try {
        roles = await taigaService.listRoles(projectId);
      } catch {
        // Keep going without role names
      }
      const roleName = roleId => roles.find(r => r.id === roleId)?.name || 'unknown';

      const memberList = members.map(m =>
        `- ${getSafeValue(m.full_name)} (${m.user_email || m.email || 'no email'}) - User ID: ${m.user}, Membership ID: ${m.id}, Role: ${roleName(m.role)} (ID: ${m.role})`
      ).join('\n');

      return createSuccessResponse(`Members of project #${projectId}:\n\n${memberList}\n\nTotal: ${members.length} members`);
    } catch (error) {
      return createErrorResponse(`Failed to list project members: ${error.message}`);
    }
  }
};

/**
 * Tool to create a project
 */
export const createProjectTool = {
  name: 'createProject',
  description: 'Create a new Taiga project. Module flags (issues, kanban, backlog, wiki, epics) are applied after creation, because Taiga ignores them during creation and uses the template defaults.',
  schema: {
    name: z.string().describe('Project name'),
    description: z.string().optional().describe('Project description'),
    isPrivate: z.boolean().optional().describe('Make the project private (default: public)'),
    isIssuesActivated: z.boolean().optional().describe('Activate the issues module'),
    isKanbanActivated: z.boolean().optional().describe('Activate the kanban module'),
    isBacklogActivated: z.boolean().optional().describe('Activate the backlog module'),
    isWikiActivated: z.boolean().optional().describe('Activate the wiki module'),
    isEpicsActivated: z.boolean().optional().describe('Activate the epics module')
  },

  handler: async ({ name, description, isPrivate, isIssuesActivated, isKanbanActivated, isBacklogActivated, isWikiActivated, isEpicsActivated }) => {
    try {
      const projectData = { name };
      if (description !== undefined) projectData.description = description;
      if (isPrivate !== undefined) projectData.is_private = isPrivate;

      const project = await taigaService.createProject(projectData);

      // Taiga ignores module flags at creation (the creation template wins);
      // a follow-up PATCH honors them.
      const moduleFlags = {};
      if (isIssuesActivated !== undefined) moduleFlags.is_issues_activated = isIssuesActivated;
      if (isKanbanActivated !== undefined) moduleFlags.is_kanban_activated = isKanbanActivated;
      if (isBacklogActivated !== undefined) moduleFlags.is_backlog_activated = isBacklogActivated;
      if (isWikiActivated !== undefined) moduleFlags.is_wiki_activated = isWikiActivated;
      if (isEpicsActivated !== undefined) moduleFlags.is_epics_activated = isEpicsActivated;

      let updated = project;
      if (Object.keys(moduleFlags).length > 0) {
        updated = await taigaService.editProject(project.id, moduleFlags);
      }

      return createSuccessResponse(`Project created successfully

Name: ${updated.name}
ID: ${updated.id}
Slug: ${updated.slug}
Private: ${updated.is_private ? 'Yes' : 'No'}`);
    } catch (error) {
      return createErrorResponse(`Failed to create project: ${error.message}`);
    }
  }
};

/**
 * Tool to edit a project
 */
export const editProjectTool = {
  name: 'editProject',
  description: 'Update a project\'s name, description, privacy, or module activation. Only provided fields are changed. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    name: z.string().optional().describe('New project name'),
    description: z.string().optional().describe('New project description'),
    isPrivate: z.boolean().optional().describe('New privacy setting'),
    isIssuesActivated: z.boolean().optional().describe('Activate or deactivate the issues module'),
    isKanbanActivated: z.boolean().optional().describe('Activate or deactivate the kanban module'),
    isBacklogActivated: z.boolean().optional().describe('Activate or deactivate the backlog module'),
    isWikiActivated: z.boolean().optional().describe('Activate or deactivate the wiki module'),
    isEpicsActivated: z.boolean().optional().describe('Activate or deactivate the epics module')
  },

  handler: async ({ projectIdentifier, name, description, isPrivate, isIssuesActivated, isKanbanActivated, isBacklogActivated, isWikiActivated, isEpicsActivated }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      const updateData = {};
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (isPrivate !== undefined) updateData.is_private = isPrivate;
      if (isIssuesActivated !== undefined) updateData.is_issues_activated = isIssuesActivated;
      if (isKanbanActivated !== undefined) updateData.is_kanban_activated = isKanbanActivated;
      if (isBacklogActivated !== undefined) updateData.is_backlog_activated = isBacklogActivated;
      if (isWikiActivated !== undefined) updateData.is_wiki_activated = isWikiActivated;
      if (isEpicsActivated !== undefined) updateData.is_epics_activated = isEpicsActivated;

      if (Object.keys(updateData).length === 0) {
        return createErrorResponse('No update fields provided.');
      }

      const project = await taigaService.editProject(projectId, updateData);

      return createSuccessResponse(`Project updated successfully

Name: ${project.name}
ID: ${project.id}
Slug: ${project.slug}`);
    } catch (error) {
      return createErrorResponse(`Failed to edit project: ${error.message}`);
    }
  }
};

/**
 * Tool to get project stats
 */
export const getProjectStatsTool = {
  name: 'getProjectStats',
  description: 'Get point and milestone statistics for a project. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const stats = await taigaService.getProjectStats(projectId);

      const fmt = value => (value === null || value === undefined ? 'n/a' : value);

      const statsDetails = `Project stats for ${getSafeValue(stats.name)}

Total points: ${fmt(stats.total_points)}
Defined points: ${fmt(stats.defined_points)}
Assigned points: ${fmt(stats.assigned_points)}
Closed points: ${fmt(stats.closed_points)}
Total milestones: ${fmt(stats.total_milestones)}`;

      return createSuccessResponse(statsDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get project stats: ${error.message}`);
    }
  }
};
