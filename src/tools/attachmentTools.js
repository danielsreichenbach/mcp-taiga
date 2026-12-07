/**
 * Attachment management tools for Taiga MCP Server
 * Handles file uploads, downloads, listing, and deletion for Issues, User Stories, and Tasks
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { createSuccessResponse, createErrorResponse, resolveProjectId } from '../utils.js';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../constants.js';
import { createLogger } from '../logger.js';

const logger = createLogger('tools:attachment');
const taigaService = new TaigaService();

/**
 * Upload attachment tool
 * Uploads a file attachment to an Issue, User Story, or Task
 */
export const uploadAttachmentTool = {
  name: 'uploadAttachment',
  description: 'Upload a file attachment to an Issue, User Story, or Task. Provide either filePath (recommended) or fileData+fileName.',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item to attach file to'),
    itemId: z.union([z.number(), z.string()]).transform(val => typeof val === 'string' ? parseInt(val) : val).describe('ID of the item to attach file to'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required for issues)'),
    // Primary method: file path (supported by Claude Client)
    filePath: z.string().optional().describe('File path - supports absolute paths, relative paths, or just filename (will search common locations)'),
    // Advanced method: raw Base64 data (for programmatic use)
    fileData: z.string().optional().describe('Base64 encoded file data (for programmatic use)'),
    fileName: z.string().optional().describe('Original file name (required with fileData)'),
    mimeType: z.string().optional().describe('MIME type of the file (auto-detected if not provided)'),
    description: z.string().optional().describe('Optional description for the attachment')
  },
  
  handler: async ({ itemType, itemId, projectIdentifier, fileData, fileName, mimeType, filePath, description }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      // projectIdentifier is required for issues
      if (itemType === 'issue' && !projectIdentifier) {
        return createErrorResponse('Project identifier is required when uploading attachments to issues. Please provide projectIdentifier parameter.');
      }

      // Resolve project ID and verify the item exists
      let actualItemId = itemId;
      if (itemType === 'issue' && projectIdentifier) {
        const projectId = await resolveProjectId(projectIdentifier);
        // Try as ref number first, then as direct ID
        try {
          const actualItem = await taigaService.getIssueByRef(itemId, projectId);
          actualItemId = actualItem.id;
        } catch (refError) {
          try {
            const actualItem = await taigaService.getIssue(itemId);
            if (actualItem.project !== projectId) {
              throw new Error(`Issue #${itemId} does not belong to project ${projectIdentifier}`);
            }
            actualItemId = actualItem.id;
          } catch (idError) {
            throw new Error(`Issue #${itemId} not found in project ${projectIdentifier}`);
          }
        }
      }

      // Detect which upload mode to use
      let uploadResult;
      if (filePath) {
        // Primary method: file path (supported by Claude Client)
        uploadResult = await taigaService.uploadAttachmentFromPath(itemType, actualItemId, filePath, description);
      } else if (fileData && fileName) {
        // Advanced method: Base64 data (for programmatic use)
        uploadResult = await taigaService.uploadAttachment(itemType, actualItemId, fileData, fileName, mimeType, description);
      } else {
        throw new Error('Please provide either filePath (recommended for Claude Client) or fileData+fileName (for programmatic use)');
      }
      
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.ATTACHMENT_UPLOADED}\n\n` +
        `**Attachment info**\n` +
        `- File name: ${uploadResult.name}\n` +
        `- Size: ${(uploadResult.size / 1024).toFixed(2)} KB\n` +
        `- Attached to: ${itemType} #${itemId}\n` +
        `- Uploaded at: ${new Date(uploadResult.created_date).toLocaleString()}\n` +
        `${uploadResult.description ? `- Description: ${uploadResult.description}\n` : ''}`
      );
    } catch (error) {
      logger.error('Error uploading attachment:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_UPLOAD_ATTACHMENT}: ${error.message}`);
    }
  }
};

/**
 * List attachments tool
 * Lists all attachments for an Issue, User Story, or Task
 */
export const listAttachmentsTool = {
  name: 'listAttachments',
  description: 'List all attachments for an Issue, User Story, or Task',
  schema: {
    itemType: z.enum(['issue', 'user_story', 'task']).describe('Type of item to list attachments for'),
    itemId: z.number().describe('ID of the item to list attachments for')
  },
  
  handler: async ({ itemType, itemId }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const attachments = await taigaService.listAttachments(itemType, itemId);
      
      if (attachments.length === 0) {
        return createSuccessResponse(
          `**${itemType} #${itemId} attachments**\n\n` +
          `No attachments`
        );
      }

      // Attachments carry only the owner's user ID; resolve names once
      let userNames = new Map();
      try {
        const users = await taigaService.listUsers();
        userNames = new Map(users.map(u => [u.id, u.full_name || u.username]));
      } catch {
        // Fall back to showing IDs without names
      }

      const attachmentList = attachments.map(att => {
        const sizeKB = (att.size / 1024).toFixed(2);
        const uploadDate = new Date(att.created_date).toLocaleDateString();
        const ownerName = userNames.get(att.owner) || (att.owner != null ? `User ${att.owner}` : 'Unknown');
        return (
          `**${att.name}**\n` +
          `   - ID: ${att.id}\n` +
          `   - Size: ${sizeKB} KB\n` +
          `   - Uploaded: ${uploadDate}\n` +
          `   - Uploaded by: ${ownerName}\n` +
          `${att.description ? `   - Description: ${att.description}\n` : ''}`
        );
      }).join('\n');

      return createSuccessResponse(
        `**${itemType} #${itemId} attachments** (${attachments.length} total)\n\n` +
        attachmentList
      );
    } catch (error) {
      logger.error('Error listing attachments:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_LIST_ATTACHMENTS}: ${error.message}`);
    }
  }
};

/**
 * Download attachment tool
 * Downloads an attachment by ID
 */
export const downloadAttachmentTool = {
  name: 'downloadAttachment',
  description: 'Download an attachment by ID',
  schema: {
    attachmentId: z.number().describe('ID of the attachment to download'),
    downloadPath: z.string().optional().describe('Optional local path to save the file')
  },
  
  handler: async ({ attachmentId, downloadPath }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      const result = await taigaService.downloadAttachment(attachmentId, downloadPath);
      
      return createSuccessResponse(
        `${SUCCESS_MESSAGES.ATTACHMENT_DOWNLOADED}\n\n` +
        `**Download info**\n` +
        `- File name: ${result.filename}\n` +
        `- Saved to: ${result.savedPath}\n` +
        `- File size: ${(result.size / 1024).toFixed(2)} KB`
      );
    } catch (error) {
      logger.error('Error downloading attachment:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_DOWNLOAD_ATTACHMENT}: ${error.message}`);
    }
  }
};

/**
 * Delete attachment tool
 * Deletes an attachment by ID
 */
export const deleteAttachmentTool = {
  name: 'deleteAttachment',
  description: 'Delete an attachment by its ID (shown by listAttachments). Taiga scopes attachments to their item type; this tool probes the issue, user story, and task attachment endpoints until one accepts the delete.',
  schema: {
    attachmentId: z.number().describe('ID of the attachment to delete (shown by listAttachments)')
  },
  
  handler: async ({ attachmentId }) => {
    try {
      if (!taigaService.isAuthenticated()) {
        return createErrorResponse(ERROR_MESSAGES.AUTHENTICATION_FAILED);
      }

      // Taiga has no global attachment endpoint and rejects a delete through
      // the wrong item type's endpoint (403), so probe each type in turn.
      const itemTypes = ['issue', 'user_story', 'task'];
      let lastError;
      for (const itemType of itemTypes) {
        try {
          await taigaService.deleteAttachment(itemType, attachmentId);
          return createSuccessResponse(
            `${SUCCESS_MESSAGES.ATTACHMENT_DELETED}\n\n` +
            `Attachment ID: ${attachmentId} (${itemType}) deleted successfully`
          );
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError;
    } catch (error) {
      logger.error('Error deleting attachment:', error);
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_DELETE_ATTACHMENT}: ${error.message}`);
    }
  }
};

/**
 * Register all attachment tools with the MCP server
 */
export function registerAttachmentTools(server) {
  server.tool(uploadAttachmentTool.name, uploadAttachmentTool.schema, uploadAttachmentTool.handler);
  server.tool(listAttachmentsTool.name, listAttachmentsTool.schema, listAttachmentsTool.handler);
  server.tool(downloadAttachmentTool.name, downloadAttachmentTool.schema, downloadAttachmentTool.handler);
  server.tool(deleteAttachmentTool.name, deleteAttachmentTool.schema, deleteAttachmentTool.handler);
}