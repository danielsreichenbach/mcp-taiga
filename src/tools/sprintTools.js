/**
 * Sprint (Milestone) related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { RESPONSE_TEMPLATES, SUCCESS_MESSAGES } from '../constants.js';
import { 
  resolveProjectId,
  formatSprintList,
  formatDate,
  formatSprintIssues,
  getStatusLabel,
  getSafeValue,
  calculateCompletionPercentage,
  createErrorResponse,
  createSuccessResponse
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Sum a points value from Taiga stats endpoints.
 * The milestone stats endpoint returns total_points as a {roleId: points}
 * map and completed_points as a list; the project stats endpoint returns
 * plain numbers. Handle all shapes so displays never show [object Object].
 * @param {*} value - Points value from a stats endpoint
 * @returns {number} - Total points
 */
function sumPoints(value) {
  if (value == null) return 0;
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + (typeof item === 'number' ? item : 0), 0);
  }
  if (typeof value === 'object') {
    return Object.values(value).reduce((sum, item) => sum + (typeof item === 'number' ? item : 0), 0);
  }
  return Number(value) || 0;
}

/**
 * Tool to list sprints in a project
 */
export const listSprintsTool = {
  name: 'listMilestones',
  description: 'List all sprints (milestones) of a project with their IDs, status, and dates. Sprint IDs are what getMilestone, editMilestone, deleteMilestone, and issue/story sprint assignment expect.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
  },
  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const milestones = await taigaService.listMilestones(projectId);

      if (milestones.length === 0) {
        return createErrorResponse(RESPONSE_TEMPLATES.NO_SPRINTS);
      }

      const sprintsList = `Sprints in Project:\n\n${formatSprintList(milestones)}`;
      return createSuccessResponse(sprintsList);
    } catch (error) {
      return createErrorResponse(`Failed to list sprints: ${error.message}`);
    }
  }
};

/**
 * Tool to get a single sprint's complete details
 */
export const getMilestoneTool = {
  name: 'getMilestone',
  description: 'Get full details of one sprint (milestone): dates, status, point totals, and its assigned user stories. Requires the global sprint ID (shown by listMilestones).',
  schema: {
    milestoneId: z.string().describe('Milestone (Sprint) ID'),
  },
  handler: async ({ milestoneId }) => {
    try {
      const milestone = await taigaService.getMilestone(milestoneId);

      const startDate = formatDate(milestone.estimated_start);
      const endDate = formatDate(milestone.estimated_finish);
      const status = getStatusLabel(milestone.closed);

      // Format user stories list
      const userStoriesInfo = milestone.user_stories?.length > 0
        ? milestone.user_stories.map(story => `  • [#${story.ref}] ${story.subject} (${story.status_extra_info?.name || 'No status'})`).join('\n')
        : '  No user stories assigned';

      // Format watchers list
      const watchersInfo = milestone.watchers?.length > 0
        ? milestone.watchers.join(', ')
        : 'None';

      const milestoneDetails = `Sprint Details: ${milestone.name}

📋 Basic Information:
- ID: ${milestone.id}
- Slug: ${getSafeValue(milestone.slug, 'N/A')}
- Project: ${getSafeValue(milestone.project_extra_info?.name)}
- Project ID: ${milestone.project}
- Status: ${status}
- Order: ${getSafeValue(milestone.order, 'N/A')}

📅 Timeline:
- Start Date: ${startDate}
- End Date: ${endDate}
- Created: ${formatDate(milestone.created_date)}
- Modified: ${formatDate(milestone.modified_date)}

📊 Metrics:
- Total Points: ${getSafeValue(milestone.total_points, '0')}
- Closed Points: ${getSafeValue(milestone.closed_points, '0')}
- Total User Stories: ${milestone.user_stories?.length || 0}

👥 Team & Access:
- Owner: ${getSafeValue(milestone.owner_extra_info?.full_name_display, 'N/A')}
- Watchers: ${watchersInfo}
- Available Roles: ${milestone.available_roles?.join(', ') || 'None'}

📝 Description:
${getSafeValue(milestone.description, 'No description provided')}

📚 User Stories (${milestone.user_stories?.length || 0}):
${userStoriesInfo}

---
🔗 Permalink: ${milestone.permalink || 'N/A'}

📦 Complete Raw Data (JSON):
${JSON.stringify(milestone, null, 2)}`;

      return createSuccessResponse(milestoneDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get sprint details: ${error.message}`);
    }
  }
};


/**
 * Tool to get sprint details and statistics
 */
export const getSprintStatsTool = {
  name: 'getMilestoneStats',
  description: 'Get progress statistics for one sprint (milestone): completed vs total user stories, tasks, and points, plus the completion rate. Requires the global sprint ID (shown by listMilestones).',
  schema: {
    milestoneId: z.string().describe('Milestone (Sprint) ID'),
  },
  handler: async ({ milestoneId }) => {
    try {
      // Get both milestone details and statistics
      const [milestone, stats] = await Promise.all([
        taigaService.getMilestone(milestoneId),
        taigaService.getMilestoneStats(milestoneId)
      ]);

      const startDate = formatDate(milestone.estimated_start);
      const endDate = formatDate(milestone.estimated_finish);
      const status = getStatusLabel(milestone.closed);
      const completionRate = calculateCompletionPercentage(stats.completed_userstories || 0, stats.total_userstories || 0);

      const milestoneDetails = `Sprint Details: ${milestone.name}

📊 Basic Information:
- Status: ${status}
- Start Date: ${startDate}
- End Date: ${endDate}
- Project: ${getSafeValue(milestone.project_extra_info?.name)}

📈 Progress Statistics:
- User Stories: ${stats.completed_userstories || 0}/${stats.total_userstories || 0} completed
- Tasks: ${stats.completed_tasks || 0}/${stats.total_tasks || 0} completed
- Points: ${sumPoints(stats.completed_points)}/${sumPoints(stats.total_points)} completed

📋 User Stories Progress:
${(stats.completed_userstories || 0) > 0 ? `✅ Completed: ${stats.completed_userstories}` : '⚪ No completed stories'}
${(stats.total_userstories || 0) - (stats.completed_userstories || 0) > 0 ? `🔄 Remaining: ${(stats.total_userstories || 0) - (stats.completed_userstories || 0)}` : ''}

🎯 Completion Rate: ${completionRate}%`;

      return createSuccessResponse(milestoneDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get sprint details: ${error.message}`);
    }
  }
};

/**
 * Tool to create a new sprint
 */
export const createSprintTool = {
  name: 'createMilestone',
  description: 'Create a new sprint (milestone) in a project with optional start and finish dates (YYYY-MM-DD). Returns the new sprint with its global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    name: z.string().describe('Sprint name'),
    estimatedStart: z.string().optional().describe('Estimated start date (YYYY-MM-DD)'),
    estimatedFinish: z.string().optional().describe('Estimated finish date (YYYY-MM-DD)'),
  },
  handler: async ({ projectIdentifier, name, estimatedStart, estimatedFinish }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      // Create the milestone
      const milestoneData = {
        project: projectId,
        name,
        estimated_start: estimatedStart,
        estimated_finish: estimatedFinish,
      };

      const createdMilestone = await taigaService.createMilestone(milestoneData);

      const creationDetails = `${SUCCESS_MESSAGES.SPRINT_CREATED}

Name: ${createdMilestone.name}
ID: ${createdMilestone.id}
Start Date: ${getSafeValue(createdMilestone.estimated_start, 'Not set')}
End Date: ${getSafeValue(createdMilestone.estimated_finish, 'Not set')}
Project: ${getSafeValue(createdMilestone.project_extra_info?.name)}
Status: ${getStatusLabel(createdMilestone.closed)}`;

      return createSuccessResponse(creationDetails);
    } catch (error) {
      return createErrorResponse(`Failed to create sprint: ${error.message}`);
    }
  }
};

/**
 * Tool to get issues by sprint
 */
export const getIssuesBySprintTool = {
  name: 'getIssuesByMilestone',
  description: 'List all issues assigned to one sprint (milestone), with the sprint overview (status, dates, issue count). Requires the project and the global sprint ID (shown by listMilestones).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    milestoneId: z.string().describe('Sprint (Milestone) ID'),
  },
  handler: async ({ projectIdentifier, milestoneId }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      // Get milestone details and issues
      const [milestone, issues] = await Promise.all([
        taigaService.getMilestone(milestoneId),
        taigaService.getIssuesByMilestone(projectId, milestoneId)
      ]);

      if (issues.length === 0) {
        return createErrorResponse(`No issues found in Sprint: ${milestone.name}`);
      }

      const sprintOverview = `Issues in Sprint: ${milestone.name}

📊 Sprint Overview:
- Sprint: ${milestone.name}
- Status: ${getStatusLabel(milestone.closed)}
- Duration: ${formatDate(milestone.estimated_start)} ~ ${formatDate(milestone.estimated_finish)}
- Total Issues: ${issues.length}

📋 Issues List:
${formatSprintIssues(issues)}`;

      return createSuccessResponse(sprintOverview);
    } catch (error) {
      return createErrorResponse(`Failed to get issues by sprint: ${error.message}`);
    }
  }
};
/**
 * Edit milestone (sprint) tool
 */
export const editMilestoneTool = {
  name: 'editMilestone',
  description: 'Update a sprint\'s name, description, dates, or closed state. Only provided fields are changed.',
  schema: {
    milestoneId: z.number().describe('Sprint (milestone) ID'),
    name: z.string().optional().describe('New sprint name'),
    description: z.string().optional().describe('New description'),
    estimatedStart: z.string().optional().describe('New estimated start date (YYYY-MM-DD)'),
    estimatedFinish: z.string().optional().describe('New estimated finish date (YYYY-MM-DD)'),
    closed: z.boolean().optional().describe('Set to true to close the sprint, false to reopen it')
  },

  handler: async ({ milestoneId, name, description, estimatedStart, estimatedFinish, closed }) => {
    try {
      const updateData = {};
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (estimatedStart !== undefined) updateData.estimated_start = estimatedStart;
      if (estimatedFinish !== undefined) updateData.estimated_finish = estimatedFinish;
      if (closed !== undefined) updateData.closed = closed;

      if (Object.keys(updateData).length === 0) {
        return createErrorResponse('No update fields provided. Provide name, description, estimatedStart, estimatedFinish, or closed.');
      }

      const updatedMilestone = await taigaService.editMilestone(milestoneId, updateData);

      return createSuccessResponse(`Sprint updated successfully

Sprint: ${updatedMilestone.name} (ID: ${updatedMilestone.id})
Status: ${getStatusLabel(updatedMilestone.closed)}
Estimated start: ${formatDate(updatedMilestone.estimated_start)}
Estimated finish: ${formatDate(updatedMilestone.estimated_finish)}`);
    } catch (error) {
      return createErrorResponse(`Failed to update sprint: ${error.message}`);
    }
  }
};

/**
 * Delete milestone (sprint) tool
 */
export const deleteMilestoneTool = {
  name: 'deleteMilestone',
  description: 'Permanently delete a sprint. This action cannot be undone.',
  schema: {
    milestoneId: z.number().describe('Sprint (milestone) ID')
  },

  handler: async ({ milestoneId }) => {
    try {
      const milestone = await taigaService.getMilestone(milestoneId);
      await taigaService.deleteMilestone(milestoneId);

      return createSuccessResponse(`Sprint deleted successfully

Sprint: ${milestone.name} (ID: ${milestone.id})
Project: ${getSafeValue(milestone.project_extra_info?.name)}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete sprint: ${error.message}`);
    }
  }
};
