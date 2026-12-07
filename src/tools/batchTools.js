/**
 * Batch operations MCP tools for Taiga
 * Enables bulk operations for efficient project management
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { 
  ERROR_MESSAGES, 
  SUCCESS_MESSAGES,
  BATCH_OPERATIONS,
  RESPONSE_TEMPLATES
} from '../constants.js';
import { 
  resolveProjectId,
  findIdByName,
  createErrorResponse,
  createSuccessResponse,
  formatDateTime,
  getSafeValue
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Resolve issue metadata names (type, priority, severity) to IDs.
 * Fetches the project's metadata lists once and resolves every batch item
 * against them; unknown names are reported per item, not fatal.
 * @param {number} projectId - Project ID
 * @returns {Promise<Object>} - { types, priorities, severities } id->name lists
 */
async function loadIssueMetadataLists(projectId) {
  const [types, priorities, severities] = await Promise.all([
    taigaService.getIssueTypes(projectId),
    taigaService.getIssuePriorities(projectId),
    taigaService.getIssueSeverities(projectId)
  ]);
  return { types, priorities, severities };
}

/**
 * Resolve one metadata name to an ID, or throw a helpful error listing
 * the valid names.
 */
function resolveMetadataName(items, kind, name) {
  const id = findIdByName(items, name);
  if (id === undefined) {
    const available = items.map(item => item.name).join(', ');
    throw new Error(`Invalid ${kind} "${name}". Available ${kind}s: ${available}`);
  }
  return id;
}

/**
 * Batch create multiple issues
 */
export const batchCreateIssuesTool = {
  name: 'batchCreateIssues',
  description: 'Create multiple issues in one call. type/priority/severity are names resolved against the project (see listIssueTypes, listIssuePriorities, listIssueSeverities); an invalid name fails only that item. Returns per-item success with reference numbers and global IDs.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    issues: z.array(z.object({
      subject: z.string().describe('Issue title/subject'),
      description: z.string().optional().describe('Issue description'),
      type: z.string().optional().describe('Issue type name (e.g. "Bug", "Question", "Enhancement")'),
      priority: z.string().optional().describe('Priority name (e.g. "Low", "Normal", "High")'),
      severity: z.string().optional().describe('Severity name (e.g. "Minor", "Critical")'),
      tags: z.array(z.string()).optional().describe('Issue tags')
    })).describe('Array of issues to create')
  },
  handler: async ({ projectIdentifier, issues }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      
      if (issues.length === 0) {
        return createErrorResponse(BATCH_OPERATIONS.ERROR_EMPTY_BATCH);
      }

      if (issues.length > BATCH_OPERATIONS.MAX_BATCH_SIZE) {
        return createErrorResponse(`${BATCH_OPERATIONS.ERROR_BATCH_TOO_LARGE} (max: ${BATCH_OPERATIONS.MAX_BATCH_SIZE})`);
      }

      const meta = await loadIssueMetadataLists(projectId);
      const results = [];
      const errors = [];
      
      for (let i = 0; i < issues.length; i++) {
        const issue = issues[i];
        try {
          const issueData = {
            project: projectId,
            subject: issue.subject,
            description: issue.description || '',
            tags: issue.tags || []
          };
          if (issue.type) issueData.type = resolveMetadataName(meta.types, 'type', issue.type);
          if (issue.priority) issueData.priority = resolveMetadataName(meta.priorities, 'priority', issue.priority);
          if (issue.severity) issueData.severity = resolveMetadataName(meta.severities, 'severity', issue.severity);

          const createdIssue = await taigaService.createIssue(issueData);
          
          results.push({
            index: i + 1,
            subject: issue.subject,
            ref: createdIssue.ref,
            id: createdIssue.id,
            status: 'success'
          });
        } catch (error) {
          errors.push({
            index: i + 1,
            subject: issue.subject,
            error: error.message,
            status: 'failed'
          });
        }
      }

      // Format response
      let responseText = `${BATCH_OPERATIONS.SUCCESS_BATCH_CREATED_ISSUES}\n\n`;
      
      if (results.length > 0) {
        responseText += `✅ **Successfully created ${results.length} Issues:**\n`;
        results.forEach(result => {
          responseText += `${result.index}. ${result.subject} (#${result.ref}, ID: ${result.id})\n`;
        });
      }
      
      if (errors.length > 0) {
        responseText += `\n❌ **Failed ${errors.length} Issues:**\n`;
        errors.forEach(error => {
          responseText += `${error.index}. ${error.subject} - ${error.error}\n`;
        });
      }

      responseText += `\n📊 **Summary:** ${results.length}/${issues.length} succeeded`;
      
      return createSuccessResponse(responseText);
    } catch (error) {
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_CREATE_ISSUE}: ${error.message}`);
    }
  }
};

/**
 * Batch create multiple user stories
 */
export const batchCreateUserStoriesTool = {
  name: 'batchCreateUserStories',
  description: 'Create multiple user stories in one call. points is an estimate: a number matching a project point value or a point name (e.g. "3", "1/2"); an invalid estimate fails only that item. Returns per-item success with reference numbers and global IDs.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    userStories: z.array(z.object({
      subject: z.string().describe('User story title'),
      description: z.string().optional().describe('User story description'),
      points: z.union([z.number(), z.string()]).optional().describe('Story point estimate: a number (point value) or point name (e.g. "3", "1/2", "?" for not estimated)'),
      tags: z.array(z.string()).optional().describe('User story tags')
    })).describe('Array of user stories to create')
  },
  handler: async ({ projectIdentifier, userStories }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      
      if (userStories.length === 0) {
        return createErrorResponse(BATCH_OPERATIONS.ERROR_EMPTY_BATCH);
      }

      if (userStories.length > BATCH_OPERATIONS.MAX_BATCH_SIZE) {
        return createErrorResponse(`${BATCH_OPERATIONS.ERROR_BATCH_TOO_LARGE} (max: ${BATCH_OPERATIONS.MAX_BATCH_SIZE})`);
      }

      const results = [];
      const errors = [];
      
      for (let i = 0; i < userStories.length; i++) {
        const story = userStories[i];
        try {
          const storyData = {
            project: projectId,
            subject: story.subject,
            description: story.description || '',
            tags: story.tags || []
          };

          // Resolve the estimate against the project's point definitions
          if (story.points !== undefined) {
            const resolved = await taigaService.resolveStoryPointsPayload(projectId, story.points);
            storyData.points = resolved.points;
          }

          const createdStory = await taigaService.createUserStory(storyData);
          
          results.push({
            index: i + 1,
            subject: story.subject,
            ref: createdStory.ref,
            id: createdStory.id,
            status: 'success'
          });
        } catch (error) {
          errors.push({
            index: i + 1,
            subject: story.subject,
            error: error.message,
            status: 'failed'
          });
        }
      }

      // Format response
      let responseText = `${BATCH_OPERATIONS.SUCCESS_BATCH_CREATED_STORIES}\n\n`;
      
      if (results.length > 0) {
        responseText += `✅ **Successfully created ${results.length} User Stories:**\n`;
        results.forEach(result => {
          responseText += `${result.index}. ${result.subject} (#${result.ref}, ID: ${result.id})\n`;
        });
      }
      
      if (errors.length > 0) {
        responseText += `\n❌ **Failed ${errors.length} User Stories:**\n`;
        errors.forEach(error => {
          responseText += `${error.index}. ${error.subject} - ${error.error}\n`;
        });
      }

      responseText += `\n📊 **Summary:** ${results.length}/${userStories.length} succeeded`;
      
      return createSuccessResponse(responseText);
    } catch (error) {
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_CREATE_USER_STORY}: ${error.message}`);
    }
  }
};

/**
 * Batch create multiple tasks
 */
export const batchCreateTasksTool = {
  name: 'batchCreateTasks',
  description: 'Create multiple tasks under one user story in a single call. userStoryRef is the user story reference number (e.g. "1" or "#1") as shown by listUserStories. Returns per-item success with reference numbers and global IDs.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    userStoryRef: z.string().describe('User story reference number (e.g., "123" or "#123")'),
    tasks: z.array(z.object({
      subject: z.string().describe('Task title'),
      description: z.string().optional().describe('Task description'),
      tags: z.array(z.string()).optional().describe('Task tags')
    })).describe('Array of tasks to create')
  },
  handler: async ({ projectIdentifier, userStoryRef, tasks }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      
      if (tasks.length === 0) {
        return createErrorResponse(BATCH_OPERATIONS.ERROR_EMPTY_BATCH);
      }

      if (tasks.length > BATCH_OPERATIONS.MAX_BATCH_SIZE) {
        return createErrorResponse(`${BATCH_OPERATIONS.ERROR_BATCH_TOO_LARGE} (max: ${BATCH_OPERATIONS.MAX_BATCH_SIZE})`);
      }

      // Find user story by reference
      const userStories = await taigaService.listUserStories(projectId);
      const refNumber = userStoryRef.replace('#', '');
      const userStory = userStories.find(story => story.ref === parseInt(refNumber));
      
      if (!userStory) {
        const available = userStories.map(story => `#${story.ref} ${story.subject}`).join(', ') || 'none';
        return createErrorResponse(`User story ${userStoryRef} not found in project. Available user stories: ${available}`);
      }

      const results = [];
      const errors = [];
      
      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        try {
          const createdTask = await taigaService.createTask({
            project: projectId,
            user_story: userStory.id,
            subject: task.subject,
            description: task.description || '',
            tags: task.tags || []
          });
          
          results.push({
            index: i + 1,
            subject: task.subject,
            ref: createdTask.ref,
            id: createdTask.id,
            status: 'success'
          });
        } catch (error) {
          errors.push({
            index: i + 1,
            subject: task.subject,
            error: error.message,
            status: 'failed'
          });
        }
      }

      // Format response
      let responseText = `${BATCH_OPERATIONS.SUCCESS_BATCH_CREATED_TASKS}\n\n`;
      responseText += `📋 **User Story:** ${userStory.subject} (#${userStory.ref}, ID: ${userStory.id})\n\n`;
      
      if (results.length > 0) {
        responseText += `✅ **Successfully created ${results.length} Tasks:**\n`;
        results.forEach(result => {
          responseText += `${result.index}. ${result.subject} (#${result.ref}, ID: ${result.id})\n`;
        });
      }
      
      if (errors.length > 0) {
        responseText += `\n❌ **Failed ${errors.length} Tasks:**\n`;
        errors.forEach(error => {
          responseText += `${error.index}. ${error.subject} - ${error.error}\n`;
        });
      }

      responseText += `\n📊 **Summary:** ${results.length}/${tasks.length} succeeded`;
      
      return createSuccessResponse(responseText);
    } catch (error) {
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_CREATE_TASK}: ${error.message}`);
    }
  }
};

/**
 * Register all batch tools
 */
export function registerBatchTools(server) {
  server.tool(batchCreateIssuesTool.name, batchCreateIssuesTool.schema, batchCreateIssuesTool.handler);
  server.tool(batchCreateUserStoriesTool.name, batchCreateUserStoriesTool.schema, batchCreateUserStoriesTool.handler);
  server.tool(batchCreateTasksTool.name, batchCreateTasksTool.schema, batchCreateTasksTool.handler);
}