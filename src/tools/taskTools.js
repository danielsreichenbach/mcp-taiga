/**
 * Task related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { RESPONSE_TEMPLATES, SUCCESS_MESSAGES } from '../constants.js';
import {
  resolveProjectId,
  resolveTask,
  findIdByName,
  getSafeValue,
  formatUserName,
  formatTags,
  createErrorResponse,
  createSuccessResponse
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Tool to create a new task
 */
export const createTaskTool = {
  name: 'createTask',
  description: 'Create a task under a user story. userStoryIdentifier accepts the user story reference number ("1", "#1") or its global ID (shown by listUserStories). status is a task status name (see listTaskStatuses). Returns the new task with its reference number and global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    userStoryIdentifier: z.string().describe('User story reference number (e.g. "1", "#1") or global ID'),
    subject: z.string().describe('Task title/subject'),
    description: z.string().optional().describe('Task description'),
    status: z.string().optional().describe('Status name (e.g., "New", "In progress")'),
    tags: z.array(z.string()).optional().describe('Array of tags'),
  },
  handler: async ({ projectIdentifier, userStoryIdentifier, subject, description, status, tags }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      // Resolve the user story reference to a global ID.
      // Accept "#123", "123" (reference number), or a plain global ID.
      let userStoryId = userStoryIdentifier;
      const cleanedRef = String(userStoryIdentifier).replace(/^#/, '');
      if (!isNaN(cleanedRef)) {
        const userStories = await taigaService.listUserStories(projectId);
        const userStory = userStories.find(us => us.ref.toString() === cleanedRef);
        if (userStory) {
          userStoryId = userStory.id;
        } else {
          // Not a reference in this project; treat the number as a global ID
          userStoryId = parseInt(cleanedRef, 10);
        }
      }

      // Get status ID if a status name was provided
      let statusId;
      if (status) {
        const statuses = await taigaService.getTaskStatuses(projectId);
        statusId = findIdByName(statuses, status);
        if (statusId === undefined) {
          const available = statuses.map(item => item.name).join(', ');
          return createErrorResponse(`Invalid status "${status}". Available statuses: ${available}`);
        }
      }

      // Create the task
      const taskData = {
        project: projectId,
        user_story: userStoryId,
        subject,
        description,
        status: statusId,
        tags,
      };

      const createdTask = await taigaService.createTask(taskData);

      const creationDetails = `${SUCCESS_MESSAGES.TASK_CREATED}

Subject: ${createdTask.subject}
Reference: #${createdTask.ref}
Status: ${getSafeValue(createdTask.status_extra_info?.name, 'Default status')}
Project: ${getSafeValue(createdTask.project_extra_info?.name)}
User Story: #${createdTask.user_story_extra_info?.ref} - ${createdTask.user_story_extra_info?.subject}`;

      return createSuccessResponse(creationDetails);
    } catch (error) {
      return createErrorResponse(`Failed to create task: ${error.message}`);
    }
  }
};
/**
 * List tasks tool
 */
export const listTasksTool = {
  name: 'listTasks',
  description: 'List all tasks in a project with their reference number, global ID, subject, status, and assignee. Use the ref number (or "#ref") with projectIdentifier for getTask, editTask, and deleteTask; pass idType "id" to address a task by its global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const tasks = await taigaService.listTasks(projectId);

      if (!tasks || tasks.length === 0) {
        return createSuccessResponse(RESPONSE_TEMPLATES.NO_TASKS);
      }

      const taskList = tasks.map(task => {
        const status = task.status_extra_info?.name || 'No status';
        const assigned = task.assigned_to ? 'Assigned' : 'Unassigned';
        return `- #${task.ref}: ${task.subject} (ID: ${task.id}, Status: ${status}, ${assigned})`;
      }).join('\n');

      return createSuccessResponse(`Tasks in project:\n\n${taskList}\n\nTotal: ${tasks.length} tasks`);
    } catch (error) {
      return createErrorResponse(`Failed to list tasks: ${error.message}`);
    }
  }
};

/**
 * Get task tool
 */
export const getTaskTool = {
  name: 'getTask',
  description: 'Get one task: subject, description, status, assignee, parent user story, project, tags, and dates. taskIdentifier is the per-project ref number (default), "#ref", or a global ID with idType "id" (with projectIdentifier).',
  schema: {
    taskIdentifier: z.string().describe('Task ref number (default), "#ref", or global ID with idType "id" (e.g., "1548", "#1548")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads taskIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },

  handler: async ({ taskIdentifier, projectIdentifier, idType }) => {
    try {
      const task = await resolveTask(taskIdentifier, projectIdentifier, idType);

      const assignedNames = formatUserName(task.assigned_to_extra_info) || 'Unassigned';

      const taskDetails = `Task Details:

ID: ${task.id}
Reference: #${task.ref}
Subject: ${getSafeValue(task.subject)}
Description: ${getSafeValue(task.description) || 'No description'}
Status: ${getSafeValue(task.status_extra_info?.name)}
Assigned to: ${assignedNames}
User Story: ${task.user_story_extra_info?.ref ? `#${task.user_story_extra_info.ref}` : (task.user_story ? `ID ${task.user_story}` : 'None')}
Project: ${getSafeValue(task.project_extra_info?.name)}
Tags: ${getSafeValue(formatTags(task.tags), 'No tags')}
Created: ${new Date(task.created_date).toLocaleString()}
Modified: ${new Date(task.modified_date).toLocaleString()}`;

      return createSuccessResponse(taskDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get task: ${error.message}`);
    }
  }
};

/**
 * Edit task tool
 */
export const editTaskTool = {
  name: 'editTask',
  description: 'Update a task\'s subject, description, status, or tags. Only provided fields are changed. taskIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. status is a name from listTaskStatuses; tags replaces the whole tag list.',
  schema: {
    taskIdentifier: z.string().describe('Task ref number (default), "#ref", or global ID with idType "id" (e.g., "1548", "#1548")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads taskIdentifier as the per-project ref number, "id" reads it as the global ID'),
    subject: z.string().optional().describe('New subject'),
    description: z.string().optional().describe('New description'),
    status: z.string().optional().describe('New status name (e.g., "Done"). Use listTaskStatuses to see available statuses.'),
    tags: z.array(z.string()).optional().describe('New tags (replaces the existing tag list)')
  },

  handler: async ({ taskIdentifier, projectIdentifier, idType, subject, description, status, tags }) => {
    try {
      const task = await resolveTask(taskIdentifier, projectIdentifier, idType);

      const updateData = {};
      if (subject !== undefined) updateData.subject = subject;
      if (description !== undefined) updateData.description = description;
      if (tags !== undefined) updateData.tags = tags;

      if (status !== undefined) {
        const statuses = await taigaService.getTaskStatuses(task.project);
        const statusId = findIdByName(statuses, status);

        if (!statusId) {
          const availableStatuses = statuses.map(s => `- ${s.name} (ID: ${s.id})`).join('\n');
          return createErrorResponse(`Invalid status name: "${status}". Available statuses:\n${availableStatuses}`);
        }

        updateData.status = statusId;
      }

      if (Object.keys(updateData).length === 0) {
        return createErrorResponse('No update fields provided. Provide subject, description, status, or tags.');
      }

      const updatedTask = await taigaService.editTask(task.id, updateData);

      return createSuccessResponse(`Task updated successfully

Task: #${updatedTask.ref} - ${updatedTask.subject}
Status: ${getSafeValue(updatedTask.status_extra_info?.name)}
Tags: ${getSafeValue(formatTags(updatedTask.tags), 'No tags')}`);
    } catch (error) {
      return createErrorResponse(`Failed to edit task: ${error.message}`);
    }
  }
};

/**
 * Delete task tool
 */
export const deleteTaskTool = {
  name: 'deleteTask',
  description: 'Permanently delete a task. This action cannot be undone. taskIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID.',
  schema: {
    taskIdentifier: z.string().describe('Task ref number (default), "#ref", or global ID with idType "id" (e.g., "1548", "#1548")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads taskIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },

  handler: async ({ taskIdentifier, projectIdentifier, idType }) => {
    try {
      const task = await resolveTask(taskIdentifier, projectIdentifier, idType);
      await taigaService.deleteTask(task.id);

      return createSuccessResponse(`Task deleted successfully

Task: #${task.ref} - ${task.subject}
Project: ${getSafeValue(task.project_extra_info?.name)}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete task: ${error.message}`);
    }
  }
};

/**
 * List task statuses tool
 */
export const listTaskStatusesTool = {
  name: 'listTaskStatuses',
  description: 'List the task statuses available in a project, with their IDs. Status names are what createTask and editTask expect. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const statuses = await taigaService.getTaskStatuses(projectId);

      if (!statuses || statuses.length === 0) {
        return createErrorResponse(`No task statuses found for project #${projectId}`);
      }

      const list = statuses.map(s => `- ${s.name} (ID: ${s.id})`).join('\n');
      return createSuccessResponse(`Task statuses in project #${projectId}:\n\n${list}`);
    } catch (error) {
      return createErrorResponse(`Failed to list task statuses: ${error.message}`);
    }
  }
};
