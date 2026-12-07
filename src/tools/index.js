/**
 * MCP Tools Registry
 * Centralizes all tool definitions for easy management
 */

// Import all tool modules
import { authenticateTool } from './authTools.js';
import { listProjectsTool, getProjectTool, listProjectMembersTool, createProjectTool, editProjectTool, getProjectStatsTool } from './projectTools.js';
import { listUserStoriesTool, getUserStoryTool, createUserStoryTool, assignUserStoryToSprintTool, updateUserStoryStatusTool, updateUserStoryTool, deleteUserStoryTool, listUserStoryStatusesTool } from './userStoryTools.js';
import { createTaskTool, listTasksTool, getTaskTool, editTaskTool, deleteTaskTool, listTaskStatusesTool } from './taskTools.js';
import { listIssuesTool, getIssueTool, createIssueTool, addIssueToSprintTool, assignIssueTool, updateIssueStatusTool, editIssueTool, deleteIssueTool, listIssueStatusesTool, listIssueTypesTool, listIssuePrioritiesTool, listIssueSeveritiesTool } from './issueTools.js';
import { listSprintsTool, getSprintStatsTool, createSprintTool, getIssuesBySprintTool, getMilestoneTool, editMilestoneTool, deleteMilestoneTool } from './sprintTools.js';
import { batchCreateIssuesTool, batchCreateUserStoriesTool, batchCreateTasksTool } from './batchTools.js';
import { advancedSearchTool, queryHelpTool, validateQueryTool } from './advancedSearchTools.js';
import { addCommentTool, listCommentsTool, editCommentTool, deleteCommentTool } from './commentTools.js';
import { uploadAttachmentTool, listAttachmentsTool, downloadAttachmentTool, deleteAttachmentTool } from './attachmentTools.js';
import { createEpicTool, listEpicsTool, getEpicTool, updateEpicTool, linkStoryToEpicTool, unlinkStoryFromEpicTool, deleteEpicTool } from './epicTools.js';
import { createWikiPageTool, listWikiPagesTool, getWikiPageTool, updateWikiPageTool, deleteWikiPageTool, watchWikiPageTool } from './wikiTools.js';
import { listProjectTagsTool, createProjectTagTool, editProjectTagTool, deleteProjectTagTool } from './tagTools.js';
import { createMembershipTool, editMembershipTool, deleteMembershipTool, listRolesTool } from './membershipTools.js';
import { listUsersTool } from './userTools.js';
import { runWithAuthInfo } from '../auth/context.js';
import { createLogger } from '../logger.js';

const logger = createLogger('tools');

/**
 * Registry of all available MCP tools
 * Organized by category for easy maintenance
 */
export const toolRegistry = {
  // Authentication tools
  auth: [
    authenticateTool
  ],
  
  // Project management tools
  projects: [
    listProjectsTool,
    getProjectTool,
    listProjectMembersTool,
    createProjectTool,
    editProjectTool,
    getProjectStatsTool
  ],
  
  // User story tools
  userStories: [
    listUserStoriesTool,
    getUserStoryTool,
    createUserStoryTool,
    assignUserStoryToSprintTool,
    updateUserStoryStatusTool,
    updateUserStoryTool,
    deleteUserStoryTool,
    listUserStoryStatusesTool
  ],
  
  // Task tools
  tasks: [
    createTaskTool,
    listTasksTool,
    getTaskTool,
    editTaskTool,
    deleteTaskTool,
    listTaskStatusesTool
  ],
  
  // Issue tools
  issues: [
    listIssuesTool,
    getIssueTool,
    createIssueTool,
    addIssueToSprintTool,
    assignIssueTool,
    updateIssueStatusTool,
    editIssueTool,
    deleteIssueTool,
    listIssueStatusesTool,
    listIssueTypesTool,
    listIssuePrioritiesTool,
    listIssueSeveritiesTool
  ],
  
  // Sprint (milestone) tools
  sprints: [
    listSprintsTool,
    getSprintStatsTool,
    createSprintTool,
    getIssuesBySprintTool,
    getMilestoneTool,
    editMilestoneTool,
    deleteMilestoneTool
  ],
  
  // Batch operation tools
  batch: [
    batchCreateIssuesTool,
    batchCreateUserStoriesTool,
    batchCreateTasksTool
  ],
  
  // Advanced search tools
  search: [
    advancedSearchTool,
    queryHelpTool,
    validateQueryTool
  ],
  
  // Comment system tools
  comments: [
    addCommentTool,
    listCommentsTool,
    editCommentTool,
    deleteCommentTool
  ],
  
  // Attachment management tools
  attachments: [
    uploadAttachmentTool,
    listAttachmentsTool,
    downloadAttachmentTool,
    deleteAttachmentTool
  ],
  
  // Epic management tools
  epics: [
    createEpicTool,
    listEpicsTool,
    getEpicTool,
    updateEpicTool,
    linkStoryToEpicTool,
    unlinkStoryFromEpicTool,
    deleteEpicTool
  ],
  
  // Wiki management tools
  wiki: [
    createWikiPageTool,
    listWikiPagesTool,
    getWikiPageTool,
    updateWikiPageTool,
    deleteWikiPageTool,
    watchWikiPageTool
  ],

  // Tag management tools
  tags: [
    listProjectTagsTool,
    createProjectTagTool,
    editProjectTagTool,
    deleteProjectTagTool
  ],

  // Membership and role tools
  memberships: [
    createMembershipTool,
    editMembershipTool,
    deleteMembershipTool,
    listRolesTool
  ],

  // User tools
  users: [
    listUsersTool
  ]
};

/**
 * Get all tools as a flat array
 * @returns {Array} - Array of all tool definitions
 */
export function getAllTools() {
  const allTools = [];
  
  for (const category in toolRegistry) {
    allTools.push(...toolRegistry[category]);
  }
  
  return allTools;
}

/**
 * Get tools by category
 * @param {string} category - Category name
 * @returns {Array} - Array of tools in the category
 */
export function getToolsByCategory(category) {
  return toolRegistry[category] || [];
}

/**
 * Register a tool with the MCP server
 * @param {Object} server - MCP server instance
 * @param {Object} tool - Tool definition
 */
export function registerTool(server, tool) {
  const handler = async (args, extra) => {
    const startedAt = Date.now();

    try {
      const result = await runWithAuthInfo(extra?.authInfo, () => tool.handler(args, extra));
      const elapsed = Date.now() - startedAt;

      if (result?.isError) {
        logger.warn(`tool ${tool.name} returned an error (${elapsed}ms)`);
      } else {
        logger.debug(`tool ${tool.name} ok (${elapsed}ms)`);
      }

      return result;
    } catch (error) {
      logger.error(`tool ${tool.name} failed after ${Date.now() - startedAt}ms`, error);
      throw error;
    }
  };

  // Pass the description through; without it clients see an empty tool list.
  if (tool.description) {
    server.tool(tool.name, tool.description, tool.schema, handler);
  } else {
    server.tool(tool.name, tool.schema, handler);
  }
}

/**
 * Register all tools with the MCP server
 * @param {Object} server - MCP server instance
 */
export function registerAllTools(server) {
  const tools = getAllTools();
  
  tools.forEach(tool => {
    registerTool(server, tool);
  });
  
  if (process.env.MCP_TRANSPORT !== 'http') {
    logger.info(`Registered ${tools.length} MCP tools across ${Object.keys(toolRegistry).length} categories`);
  }
}