/**
 * User Story related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { RESPONSE_TEMPLATES, SUCCESS_MESSAGES } from '../constants.js';
import {
  resolveProjectId,
  resolveUserStory,
  findIdByName,
  formatUserStoryList,
  getSafeValue,
  formatUserName,
  formatTags,
  createErrorResponse,
  createSuccessResponse
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Tool to list user stories in a project
 */
export const listUserStoriesTool = {
  name: 'listUserStories',
  description: 'List all user stories of a project with their reference number, global ID, subject, and status. Use the global ID with getUserStory, updateUserStory, and deleteUserStory.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
  },
  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const userStories = await taigaService.listUserStories(projectId);

      if (userStories.length === 0) {
        return createSuccessResponse(RESPONSE_TEMPLATES.NO_USER_STORIES);
      }

      const userStoriesText = `User Stories in Project:\n\n${formatUserStoryList(userStories)}`;
      return createSuccessResponse(userStoriesText);
    } catch (error) {
      return createErrorResponse(`Failed to list user stories: ${error.message}`);
    }
  }
};

/**
 * Tool to get single user story details
 */
export const getUserStoryTool = {
  name: 'getUserStory',
  description: 'Get full details of one user story: status, epic, sprint, assignee, points, tasks, description, and tags. Accepts the per-project ref number (default), "#ref", or a global ID with idType "id" (with projectIdentifier).',
  schema: {
    userStoryId: z.string().describe('User story ref number (default), "#ref", or global ID with idType "id" (e.g., "1475", "#1475")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads userStoryId as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ userStoryId, projectIdentifier, idType }) => {
    try {
      const userStory = await resolveUserStory(userStoryId, projectIdentifier, idType);

      // Taiga does not embed tasks in the user story payload. Tasks point at
      // their parent story through user_story (the global story ID), so fetch
      // the project tasks and filter client-side, like QueryExecutor does.
      const projectTasks = await taigaService.listTasks(userStory.project);
      const storyTasks = projectTasks.filter(task => task.user_story === userStory.id);

      const tasksLabel = storyTasks.length
        ? storyTasks
            .map(task => `- #${task.ref} ${task.subject} (${getSafeValue(task.status_extra_info?.name, 'Unknown status')})`)
            .join('\n')
        : 'No tasks';

      const pointsLabel = userStory.total_points != null
        ? `${userStory.total_points} point(s)`
        : 'Not estimated';

      // Taiga GET/LIST user story responses carry the epic list and
      // milestone_name, not epic_extra_info / milestone_extra_info.
      const epicLabel = userStory.epics?.length
        ? userStory.epics.map(epic => `#${epic.ref} ${epic.subject}`).join(', ')
        : 'No Epic';
      const sprintLabel = userStory.milestone != null
        ? (userStory.milestone_name || `ID ${userStory.milestone}`)
        : 'No Sprint';

      const storyDetails = `User Story Details: #${userStory.ref} - ${userStory.subject}

📋 Basic Information:
- ID: ${userStory.id}
- Project: ${getSafeValue(userStory.project_extra_info?.name)}
- Status: ${getSafeValue(userStory.status_extra_info?.name)}
- Epic: ${epicLabel}

🎯 Assignment:
- Assigned to: ${getSafeValue(formatUserName(userStory.assigned_to_extra_info), 'Unassigned')}
- Sprint: ${sprintLabel}

📊 Metrics:
- Points: ${pointsLabel}
- Tasks: ${storyTasks.length}

📋 Tasks:
${tasksLabel}

📝 Description:
${getSafeValue(userStory.description, 'No description')}

🏷️ Tags: ${getSafeValue(formatTags(userStory.tags), 'No tags')}`;

      return createSuccessResponse(storyDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get user story details: ${error.message}`);
    }
  }
};

/**
 * Tool to create a new user story
 */
export const createUserStoryTool = {
  name: 'createUserStory',
  description: 'Create a user story in a project. projectIdentifier is the project ID or slug (see listProjects). status is a status name (see listUserStoryStatuses); points is an estimate, either a number matching a project point value or a point name (e.g. "3", "1/2", "?" to leave unestimated). Returns the new story with its reference number and global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    subject: z.string().describe('User story title/subject'),
    description: z.string().optional().describe('User story description'),
    status: z.string().optional().describe('Status name (e.g., "New", "In progress")'),
    points: z.union([z.number(), z.string()]).optional().describe('Story point estimate: a number (point value) or a point name (e.g. "3", "1/2", "?" for not estimated)'),
    tags: z.array(z.string()).optional().describe('Array of tags'),
  },
  handler: async ({ projectIdentifier, subject, description, status, points, tags }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      // Get status ID if a status name was provided
      let statusId = undefined;
      if (status) {
        const statuses = await taigaService.getUserStoryStatuses(projectId);
        statusId = findIdByName(statuses, status);
        if (statusId === undefined) {
          const available = statuses.map(s => s.name).join(', ');
          return createErrorResponse(`Invalid status "${status}". Available statuses: ${available}`);
        }
      }

      // Resolve the point estimate against the project's point definitions
      let pointsPayload;
      let pointName;
      if (points !== undefined) {
        const resolved = await taigaService.resolveStoryPointsPayload(projectId, points);
        pointsPayload = resolved.points;
        pointName = resolved.pointName;
      }

      // Create the user story
      const userStoryData = {
        project: projectId,
        subject,
        description,
        status: statusId,
        points: pointsPayload,
        tags,
      };

      const createdStory = await taigaService.createUserStory(userStoryData);

      const creationDetails = `${SUCCESS_MESSAGES.USER_STORY_CREATED}

Subject: ${createdStory.subject}
Reference: #${createdStory.ref}
Global ID: ${createdStory.id}
Status: ${getSafeValue(createdStory.status_extra_info?.name, 'Default status')}
Points: ${pointName != null ? pointName : (createdStory.total_points != null ? createdStory.total_points : 'Not estimated')}
Project: ${getSafeValue(createdStory.project_extra_info?.name)}`;

      return createSuccessResponse(creationDetails);
    } catch (error) {
      return createErrorResponse(`Failed to create user story: ${error.message}`);
    }
  }
};

/**
 * Tool to assign a user story to a sprint
 */
export const assignUserStoryToSprintTool = {
  name: 'assignUserStoryToSprint',
  description: 'Assign a user story to a sprint (milestone), or unassign it. userStoryId is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. milestoneId is the global sprint ID shown by listMilestones; pass "null" or omit it to remove the story from its sprint.',
  schema: {
    userStoryId: z.string().describe('User story ref number (default), "#ref", or global ID with idType "id" (e.g., "1475", "#1475")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads userStoryId as the per-project ref number, "id" reads it as the global ID'),
    milestoneId: z.union([z.number(), z.string()]).optional().describe('Sprint (milestone) ID, or "null" to unassign from the sprint'),
  },
  handler: async ({ userStoryId, projectIdentifier, idType, milestoneId }) => {
    try {
      const story = await resolveUserStory(userStoryId, projectIdentifier, idType);

      const unassign = milestoneId === undefined || milestoneId === null || String(milestoneId).toLowerCase() === 'null';
      const updateData = {
        milestone: unassign ? null : Number(milestoneId),
      };

      const updatedStory = await taigaService.updateUserStory(story.id, updateData);

      // PATCH responses carry milestone_name, not milestone_extra_info
      const sprintName = updatedStory.milestone_name || `ID ${updatedStory.milestone}`;
      const status = updatedStory.milestone ?
        `User story #${updatedStory.ref} assigned to sprint "${sprintName}"` :
        `User story #${updatedStory.ref} unassigned from sprint`;

      return createSuccessResponse(status);
    } catch (error) {
      return createErrorResponse(`Failed to assign user story to sprint: ${error.message}`);
    }
  }
};

/**
 * Tool to update the status of a user story
 * Mirrors updateIssueStatus functionality for user stories
 */
export const updateUserStoryStatusTool = {
  name: 'updateUserStoryStatus',
  description: 'Change the status of a user story by status name (e.g. "New", "Ready", "In progress", "Done"). userStoryId is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. Use listUserStoryStatuses for valid names.',
  schema: {
    userStoryId: z.string().describe('User story ref number (default), "#ref", or global ID with idType "id" (e.g., "1475", "#1475")'),
    status: z.string().describe('Name of the target status (e.g., "New", "Ready", "In Progress", "Done")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads userStoryId as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ userStoryId, status, projectIdentifier, idType }) => {
    try {
      // Resolve the story first; a ref needs the project, an ID does not.
      const userStory = await resolveUserStory(userStoryId, projectIdentifier, idType);
      const projectId = userStory.project;

      // Get available statuses for this project
      const statuses = await taigaService.getUserStoryStatuses(projectId);
      const statusId = findIdByName(statuses, status);

      if (!statusId) {
        const availableStatuses = statuses.map(s => `- ${s.name} (ID: ${s.id})`).join('\n');
        return createErrorResponse(
          `Invalid status name: "${status}". Available statuses for project "${userStory.project_extra_info?.name}":\n${availableStatuses}`
        );
      }

      // Update the user story status
      const updatedStory = await taigaService.updateUserStory(userStory.id, { status: statusId });

      const sprintName = updatedStory.milestone != null
        ? (updatedStory.milestone_name || `ID ${updatedStory.milestone}`)
        : 'No Sprint';

      const successMessage = `Successfully updated status for user story #${updatedStory.ref} to "${updatedStory.status_extra_info?.name}".

User Story Details:
- Subject: ${updatedStory.subject}
- Project: ${getSafeValue(updatedStory.project_extra_info?.name)}
- New Status: ${getSafeValue(updatedStory.status_extra_info?.name)}
- Assigned to: ${getSafeValue(formatUserName(updatedStory.assigned_to_extra_info), 'Unassigned')}
- Sprint: ${sprintName}`;

      return createSuccessResponse(successMessage);
    } catch (error) {
      return createErrorResponse(`Failed to update user story status: ${error.message}`);
    }
  }
};
/**
 * Update user story tool
 */
export const updateUserStoryTool = {
  name: 'updateUserStory',
  description: 'Update a user story\'s subject, description, tags, or points. userStoryId is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. Only provided fields are changed. points replaces the estimate: pass a number (point value) or a point name (e.g. "3", "1/2"); pass "?" to mark the story as not estimated.',
  schema: {
    userStoryId: z.string().describe('User story ref number (default), "#ref", or global ID with idType "id" (e.g., "1475", "#1475")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads userStoryId as the per-project ref number, "id" reads it as the global ID'),
    subject: z.string().optional().describe('New subject'),
    description: z.string().optional().describe('New description'),
    tags: z.array(z.string()).optional().describe('New tags (replaces the existing tag list)'),
    points: z.union([z.number(), z.string()]).optional().describe('New estimate: a number (point value) or point name (e.g. "3", "1/2", "?" for not estimated)')
  },

  handler: async ({ userStoryId, projectIdentifier, idType, subject, description, tags, points }) => {
    try {
      const story = await resolveUserStory(userStoryId, projectIdentifier, idType);

      const updateData = {};
      if (subject !== undefined) updateData.subject = subject;
      if (description !== undefined) updateData.description = description;
      if (tags !== undefined) updateData.tags = tags;

      let pointName;
      if (points !== undefined) {
        // Taiga stores estimates per role; resolve the value/name to the
        // project's point definitions and let the service build the payload.
        const resolved = await taigaService.resolveStoryPointsPayload(
          story.project,
          points,
          story.points
        );
        updateData.points = resolved.points;
        pointName = resolved.pointName;
      }

      if (Object.keys(updateData).length === 0) {
        return createErrorResponse('No update fields provided. Provide subject, description, tags, or points.');
      }

      const updatedStory = await taigaService.updateUserStory(story.id, updateData);

      const pointsLabel = points !== undefined
        ? (pointName === '?' || updatedStory.total_points == null ? 'Not estimated' : `${pointName} (total: ${updatedStory.total_points})`)
        : (updatedStory.total_points != null ? `${updatedStory.total_points} point(s)` : 'Not estimated');

      return createSuccessResponse(`User story updated successfully

User Story: #${updatedStory.ref} - ${updatedStory.subject}
Status: ${getSafeValue(updatedStory.status_extra_info?.name)}
Points: ${pointsLabel}
Tags: ${formatTags(updatedStory.tags) || 'None'}`);
    } catch (error) {
      return createErrorResponse(`Failed to update user story: ${error.message}`);
    }
  }
};

/**
 * Delete user story tool
 */
export const deleteUserStoryTool = {
  name: 'deleteUserStory',
  description: 'Permanently delete a user story (and its tasks) from the project. This action cannot be undone. userStoryId is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID.',
  schema: {
    userStoryId: z.string().describe('User story ref number (default), "#ref", or global ID with idType "id" (e.g., "1475", "#1475")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads userStoryId as the per-project ref number, "id" reads it as the global ID')
  },

  handler: async ({ userStoryId, projectIdentifier, idType }) => {
    try {
      const story = await resolveUserStory(userStoryId, projectIdentifier, idType);
      await taigaService.deleteUserStory(story.id);

      return createSuccessResponse(`User story deleted successfully

User Story: #${story.ref} - ${story.subject}
Project: ${getSafeValue(story.project_extra_info?.name)}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete user story: ${error.message}`);
    }
  }
};

/**
 * List user story statuses tool
 */
export const listUserStoryStatusesTool = {
  name: 'listUserStoryStatuses',
  description: 'List the user story statuses available in a project, with their IDs. Status names are what create/update tools expect (e.g. "New", "In progress", "Done"). projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const statuses = await taigaService.getUserStoryStatuses(projectId);

      if (!statuses || statuses.length === 0) {
        return createErrorResponse(`No user story statuses found for project #${projectId}`);
      }

      const list = statuses.map(s => `- ${s.name} (ID: ${s.id})`).join('\n');
      return createSuccessResponse(`User story statuses in project #${projectId}:\n\n${list}`);
    } catch (error) {
      return createErrorResponse(`Failed to list user story statuses: ${error.message}`);
    }
  }
};
