/**
 * Epic management tools for Taiga MCP Server
 * Handles Epic creation, management, and User Story linking for large-scale project organization
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { createSuccessResponse, createErrorResponse, formatTags, formatUserName, getSafeValue } from '../utils.js';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../constants.js';
import { createLogger } from '../logger.js';

const logger = createLogger('tools:epic');
const taigaService = new TaigaService();

/**
 * Create Epic tool
 * Creates a new Epic for large-scale project organization
 */
export const createEpicTool = {
  name: 'createEpic',
  description: 'Create an epic for organizing large-scale project features. project is the numeric project ID shown by listProjects.',
  schema: {
    project: z.number().describe('Project ID where the Epic will be created'),
    subject: z.string().min(1).describe('Epic subject is required'),
    description: z.string().optional().describe('Optional detailed description of the Epic'),
    color: z.string().optional().describe('Optional color code for the Epic (e.g., #FF5733)'),
    tags: z.array(z.string()).optional().describe('Optional tags for categorization'),
  },
  
  handler: async ({ project, subject, description, color, tags }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const epicData = {
        project,
        subject,
        description: description || '',
        color: color || '#999999',
        tags: tags || []
      };

      const result = await taigaService.createEpic(epicData);
      
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.EPIC_CREATED}\n\n` +
        `🏛️ **Epic created successfully**\n` +
        `- Epic ID: ${result.id}\n` +
        `- Subject: ${result.subject}\n` +
        `- Project: ${result.project_extra_info?.name || project}\n` +
        `- Color: ${result.color}\n` +
        `- Created: ${new Date(result.created_date).toLocaleString()}\n` +
        `${result.description ? `- Description: ${result.description}\n` : ''}` +
        `${result.tags && result.tags.length > 0 ? `- Tags: ${formatTags(result.tags)}\n` : ''}`
      );
    } catch (error) {
      logger.error('Error creating epic:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_CREATE_EPIC}: ${error.message}`);
    }
  }
};

/**
 * List Epics tool
 * Lists all Epics in a project
 */
export const listEpicsTool = {
  name: 'listEpics',
  description: 'List all epics in a project with their IDs, status, linked story count, and color. project is the numeric project ID shown by listProjects.',
  schema: {
    project: z.number().describe('Project ID to list Epics from')
  },
  
  handler: async ({ project }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const epics = await taigaService.listEpics(project);
      
      if (epics.length === 0) {
        return createSuccessResponse(
          `🏛️ **Project #${project} Epics**\n\n` +
          `No Epics`
        );
      }

      const epicList = epics.map((epic, index) => {
        const createdDate = new Date(epic.created_date).toLocaleDateString();
        const storyCount = epic.user_stories_counts?.total || 0;
        const statusInfo = epic.status_extra_info?.name || 'Not set';
        
        return (
          `${index + 1}. **${epic.subject}** (ID: ${epic.id})\n` +
          `   - Status: ${statusInfo}\n` +
          `   - User Stories: ${storyCount}\n` +
          `   - Created: ${createdDate}\n` +
          `   - Color: ${epic.color}\n` +
          `${epic.description ? `   - Description: ${epic.description.substring(0, 100)}${epic.description.length > 100 ? '...' : ''}\n` : ''}` +
          `${epic.tags && epic.tags.length > 0 ? `   - Tags: ${formatTags(epic.tags)}\n` : ''}`
        );
      }).join('\n');

      return createSuccessResponse(
        `🏛️ **Project #${project} Epics** (${epics.length} total)\n\n` +
        epicList
      );
    } catch (error) {
      logger.error('Error listing epics:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_LIST_EPICS}: ${error.message}`);
    }
  }
};

/**
 * Get Epic details tool
 * Gets detailed information about a specific Epic
 */
export const getEpicTool = {
  name: 'getEpic',
  description: 'Get one epic: subject, description, status, owner, color, tags, and linked story count. epicId is the global epic ID shown by listEpics.',
  schema: {
    epicId: z.number().describe('ID of the Epic to get details for')
  },
  
  handler: async ({ epicId }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const epic = await taigaService.getEpic(epicId);
      
      const createdDate = new Date(epic.created_date).toLocaleString();
      const modifiedDate = new Date(epic.modified_date).toLocaleString();
      const storyCount = epic.user_stories_counts?.total || 0;
      const statusInfo = epic.status_extra_info?.name || 'Not set';
      const ownerInfo = formatUserName(epic.owner_extra_info) || 'Unassigned';
      
      return createSuccessResponse(
        `🏛️ **Epic details**\n\n` +
        `**Basic info**\n` +
        `- ID: ${epic.id}\n` +
        `- Subject: ${epic.subject}\n` +
        `- Project: ${epic.project_extra_info?.name || epic.project}\n` +
        `- Status: ${statusInfo}\n` +
        `- Owner: ${ownerInfo}\n` +
        `- Color: ${epic.color}\n\n` +
        `**Progress**\n` +
        `- Linked User Stories: ${storyCount}\n` +
        `- Created: ${createdDate}\n` +
        `- Last modified: ${modifiedDate}\n\n` +
        `${epic.description ? `**Description**\n${epic.description}\n\n` : ''}` +
        `${epic.tags && epic.tags.length > 0 ? `**Tags**\n${formatTags(epic.tags)}\n\n` : ''}` +
        `**Links**\n` +
        `- Taiga URL: ${epic.permalink || 'None'}`
      );
    } catch (error) {
      logger.error('Error getting epic:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_GET_EPIC}: ${error.message}`);
    }
  }
};

/**
 * Update Epic tool
 * Updates an existing Epic's information
 */
export const updateEpicTool = {
  name: 'updateEpic',
  description: 'Update an epic\'s subject, description, color, tags, or status ID. Only provided fields change. epicId is the global epic ID shown by listEpics.',
  schema: {
    epicId: z.number().describe('ID of the Epic to update'),
    subject: z.string().optional().describe('New subject/title for the Epic'),
    description: z.string().optional().describe('New description for the Epic'),
    color: z.string().optional().describe('New color code for the Epic'),
    tags: z.array(z.string()).optional().describe('New tags for the Epic'),
    status: z.number().optional().describe('New status ID for the Epic')
  },
  
  handler: async ({ epicId, subject, description, color, tags, status }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const updateData = {};
      if (subject !== undefined) updateData.subject = subject;
      if (description !== undefined) updateData.description = description;
      if (color !== undefined) updateData.color = color;
      if (tags !== undefined) updateData.tags = tags;
      if (status !== undefined) updateData.status = status;

      const result = await taigaService.updateEpic(epicId, updateData);
      
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.EPIC_UPDATED}\n\n` +
        `🏛️ **Epic updated successfully**\n` +
        `- Epic ID: ${result.id}\n` +
        `- Subject: ${result.subject}\n` +
        `- Status: ${result.status_extra_info?.name || 'Not set'}\n` +
        `- Last modified: ${new Date(result.modified_date).toLocaleString()}\n` +
        `${result.description ? `- Description: ${result.description.substring(0, 150)}${result.description.length > 150 ? '...' : ''}\n` : ''}`
      );
    } catch (error) {
      logger.error('Error updating epic:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_UPDATE_EPIC}: ${error.message}`);
    }
  }
};

/**
 * Link User Story to Epic tool
 * Links a User Story to an Epic for organization
 */
export const linkStoryToEpicTool = {
  name: 'linkStoryToEpic',
  description: 'Link a user story to an epic. Uses Taiga\'s epic relation API; the link shows up in getUserStory\'s epic list. Both IDs are global IDs (listUserStories, listEpics).',
  schema: {
    userStoryId: z.number().describe('Global ID of the user story to link (shown by listUserStories)'),
    epicId: z.number().describe('ID of the epic to link the story to (shown by listEpics)')
  },
  
  handler: async ({ userStoryId, epicId }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      // Validate both objects first so a bad ID gives a clear error
      const [story, epic] = await Promise.all([
        taigaService.getUserStory(userStoryId),
        taigaService.getEpic(epicId)
      ]);

      await taigaService.linkStoryToEpic(userStoryId, epicId);
      
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.STORY_LINKED_TO_EPIC}\n\n` +
        `🔗 **User Story linked successfully**\n` +
        `- User Story: #${story.ref} "${story.subject}" (ID: ${story.id})\n` +
        `- Epic: "${epic.subject}" (ID: ${epic.id})\n` +
        `- Project: ${getSafeValue(story.project_extra_info?.name)}`
      );
    } catch (error) {
      logger.error('Error linking story to epic:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_LINK_STORY}: ${error.message}`);
    }
  }
};

/**
 * Unlink User Story from Epic tool
 * Removes the link between a User Story and Epic
 */
export const unlinkStoryFromEpicTool = {
  name: 'unlinkStoryFromEpic',
  description: 'Remove a user story from an epic. Without epicId, the story is unlinked from every epic it belongs to. IDs are global IDs (listUserStories, listEpics).',
  schema: {
    userStoryId: z.number().describe('Global ID of the user story to unlink (shown by listUserStories)'),
    epicId: z.number().optional().describe('ID of the epic to unlink from; omit to unlink from all epics')
  },
  
  handler: async ({ userStoryId, epicId }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const story = await taigaService.getUserStory(userStoryId);
      await taigaService.unlinkStoryFromEpic(userStoryId, epicId);
      
      const scope = epicId != null ? `epic ID ${epicId}` : 'all linked epics';
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.STORY_UNLINKED_FROM_EPIC}\n\n` +
        `🔓 **User Story unlinked**\n` +
        `- User Story: #${story.ref} "${story.subject}" (ID: ${story.id})\n` +
        `- Removed from: ${scope}\n` +
        `- Project: ${getSafeValue(story.project_extra_info?.name)}`
      );
    } catch (error) {
      logger.error('Error unlinking story from epic:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_UNLINK_STORY}: ${error.message}`);
    }
  }
};
/**
 * Delete Epic tool
 * Permanently deletes an Epic
 */
export const deleteEpicTool = {
  name: 'deleteEpic',
  description: 'Permanently delete an epic. This action cannot be undone. epicId is the global epic ID shown by listEpics.',
  schema: {
    epicId: z.number().describe('ID of the Epic to delete')
  },

  handler: async ({ epicId }) => {
    try {
      const epic = await taigaService.getEpic(epicId);
      await taigaService.deleteEpic(epicId);

      return createSuccessResponse(`Epic deleted successfully

Epic: ${epic.subject} (ID: ${epic.id})
Project: ${epic.project_extra_info?.name || 'Unknown'}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete Epic: ${error.message}`);
    }
  }
};
