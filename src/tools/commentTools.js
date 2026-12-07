/**
 * Comment System MCP Tools for Taiga
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../constants.js';
import { 
  resolveProjectId,
  createErrorResponse,
  createSuccessResponse,
  formatDateTime,
  getSafeValue
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Resolve and get the actual item
 * @param {string} itemType - Type of item
 * @param {number} itemId - Item ID
 * @param {string} projectIdentifier - Project identifier
 * @returns {Promise<Object>} - The actual item
 */
async function resolveAndGetItem(itemType, itemId, projectIdentifier) {
  // For issues, projectIdentifier is required
  if (itemType === 'issue' && !projectIdentifier) {
    throw new Error('Project identifier is required when working with issues. Please provide projectIdentifier parameter.');
  }

  // Resolve the project ID
  const projectId = projectIdentifier ? await resolveProjectId(projectIdentifier) : null;
  
  // Get the actual item based on itemType, ensuring it exists in the specified project
  let actualItem;
  if (itemType === 'issue') {
    // For issues, try ref number first, then direct ID
    try {
      // First try as reference number (e.g., #829)
      actualItem = await taigaService.getIssueByRef(itemId, projectId);
    } catch (refError) {
      try {
        // If ref lookup fails, try as direct ID
        actualItem = await taigaService.getIssue(itemId);
        // Check that it belongs to the correct project
        if (actualItem.project !== projectId) {
          throw new Error(`Issue #${itemId} does not belong to project ${projectIdentifier}`);
        }
      } catch (idError) {
        throw new Error(`Issue #${itemId} not found in project ${projectIdentifier}. Tried both ref and ID: ${refError.message}, ${idError.message}`);
      }
    }
  } else {
    // For user_story and task, use the ID directly
    actualItem = { id: itemId };
  }

  return actualItem;
}

/**
 * Add comment tool
 */
export const addCommentTool = {
  name: 'addComment',
  description: 'Add a comment to an issue, user story, or task. For issues, projectIdentifier is required; itemId is the global item ID (issues also accept a "#ref" style number via the ID fallback). Comment IDs shown by listComments are needed for editComment/deleteComment.',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item to comment on'),
    itemId: z.number().describe('ID of the issue, user story, or task'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required for issues)'),
    comment: z.string().min(1).describe('Comment content to add')
  },
  handler: async ({ itemType, itemId, projectIdentifier, comment }) => {
    try {
      // Check authentication status
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      // Resolve and get the actual item
      const actualItem = await resolveAndGetItem(itemType, itemId, projectIdentifier);

      // Build the comment data
      const commentData = {
        comment: comment
      };

      // Send the comment to Taiga (via the item's history API)
      const response = await taigaService.addComment(itemType, actualItem.id, commentData);

      // The PATCH response is the updated item, not the comment.
      // Fetch the history to get the created comment entry.
      const history = await taigaService.getItemHistory(itemType, actualItem.id);
      const historyComments = filterCommentsFromHistory(history);
      const entry = historyComments.find(c => c.comment === comment) || historyComments[0];

      // Format the response
      const result = entry ? formatCommentResponse(entry, 'added') : 'Comment added.';
      return createSuccessResponse(`${SUCCESS_MESSAGES.COMMENT_ADDED}\n\n${result}`);
      
    } catch (error) {
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_ADD_COMMENT}: ${error.message}`);
    }
  }
};

/**
 * List comments tool
 */
export const listCommentsTool = {
  name: 'listComments',
  description: 'List the comments of an issue, user story, or task with author, timestamp, and comment ID (UUID). The comment ID is required for editComment and deleteComment. For issues, projectIdentifier is required.',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item to get comments for'),
    itemId: z.number().describe('ID of the issue, user story, or task'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required for issues)')
  },
  handler: async ({ itemType, itemId, projectIdentifier }) => {
    try {
      // Check authentication status
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      // Resolve and get the actual item
      const actualItem = await resolveAndGetItem(itemType, itemId, projectIdentifier);

      // Get item history (includes comments)
      const history = await taigaService.getItemHistory(itemType, actualItem.id);
      
      // Filter out comment-related history entries
      const comments = filterCommentsFromHistory(history);
      
      if (!comments || comments.length === 0) {
        return createSuccessResponse(`**${itemType} #${itemId} Comments**\n\nNo comments yet`);
      }
      
      // Format the comments list
      const formattedComments = formatCommentsList(comments, itemType, itemId);
      return createSuccessResponse(formattedComments);
      
    } catch (error) {
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_LIST_COMMENTS}: ${error.message}`);
    }
  }
};

/**
 * Edit comment tool
 */
export const editCommentTool = {
  name: 'editComment',
  description: 'Edit the text of an existing comment. commentId is the UUID shown by listComments.',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item the comment belongs to'),
    itemId: z.number().describe('ID of the item the comment belongs to'),
    commentId: z.string().describe('Comment ID (UUID shown by listComments)'),
    newComment: z.string().min(1).describe('New comment content')
  },
  handler: async ({ itemType, itemId, commentId, newComment }) => {
    try {
      // Edit the comment (the API returns 204 with an empty body)
      await taigaService.editComment(itemType, itemId, commentId, newComment);

      return createSuccessResponse(`${SUCCESS_MESSAGES.COMMENT_EDITED}\n\nComment ${commentId} edited successfully`);

    } catch (error) {
      if (error.response?.status === 404) {
        return createErrorResponse(ERROR_MESSAGES.COMMENT_NOT_FOUND);
      }
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_EDIT_COMMENT}: ${error.message}`);
    }
  }
};

/**
 * Delete comment tool
 */
export const deleteCommentTool = {
  name: 'deleteComment',
  description: 'Delete a comment. commentId is the UUID shown by listComments. Taiga soft-deletes comments.',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item the comment belongs to'),
    itemId: z.number().describe('ID of the item the comment belongs to'),
    commentId: z.string().describe('Comment ID (UUID shown by listComments)')
  },
  handler: async ({ itemType, itemId, commentId }) => {
    try {
      // Delete the comment (the API returns 204 with an empty body)
      await taigaService.deleteComment(itemType, itemId, commentId);

      return createSuccessResponse(`${SUCCESS_MESSAGES.COMMENT_DELETED}\n\nComment ${commentId} deleted successfully`);

    } catch (error) {
      if (error.response?.status === 404) {
        return createErrorResponse(ERROR_MESSAGES.COMMENT_NOT_FOUND);
      }
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_DELETE_COMMENT}: ${error.message}`);
    }
  }
};


/**
 * Filter comments from history
 */
function filterCommentsFromHistory(history) {
  if (!Array.isArray(history)) return [];
  
  return history.filter(entry => 
    // Taiga API returns type as number 1 for changes, not string 'change'
    entry.type === 1 && 
    entry.comment && 
    entry.comment.trim().length > 0 &&
    // Taiga soft-deletes comments; skip deleted or hidden ones
    !entry.delete_comment_date &&
    !entry.is_hidden
  );
}

/**
 * Format the comments list
 */
function formatCommentsList(comments, itemType, itemId) {
  let output = `**${itemType.replace('_', ' ')} #${itemId} Comments**\n\n`;
  output += `Total ${comments.length} comments\n\n`;
  
  comments.forEach((comment, index) => {
    const user = comment.user?.name || comment.user?.full_name || comment.user?.username || 'Unknown user';
    const createdDate = formatDateTime(comment.created_at);
    const commentText = comment.comment || 'No content';
    
    output += `**${index + 1}. ${user}** ${createdDate}\n`;
    output += `${commentText}\n`;
    if (comment.id) {
      output += `Comment ID: ${comment.id}\n`;
    }
    output += '\n';
  });
  
  return output;
}

/**
 * Format a single comment response
 */
function formatCommentResponse(response, action) {
  const user = response.user?.name || response.user?.full_name || response.user?.username || 'Unknown user';
  const createdDate = formatDateTime(response.created_at);
  const commentText = response.comment || 'No content';
  
  let output = `**Comment ${action === 'added' ? 'added' : 'edited'}**\n\n`;
  output += `User: ${user}\n`;
  output += `Time: ${createdDate}\n`;
  output += `Content: ${commentText}\n`;
  if (response.id) {
    output += `Comment ID: ${response.id}`;
  }
  
  return output;
}

/**
 * Register comment system tools
 */
export function registerCommentTools(server) {
  server.tool(addCommentTool.name, addCommentTool.schema, addCommentTool.handler);
  server.tool(listCommentsTool.name, listCommentsTool.schema, listCommentsTool.handler);
  server.tool(editCommentTool.name, editCommentTool.schema, editCommentTool.handler);
  server.tool(deleteCommentTool.name, deleteCommentTool.schema, deleteCommentTool.handler);
}