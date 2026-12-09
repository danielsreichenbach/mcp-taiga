/**
 * Tag management tools for Taiga MCP Server
 * Project tags and tag colors
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { resolveProjectId, createSuccessResponse, createErrorResponse } from '../utils.js';

const taigaService = new TaigaService();

/**
 * List project tags tool
 */
export const listProjectTagsTool = {
  name: 'listProjectTags',
  description: 'List the tags defined in a project with their colors. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const tags = await taigaService.getProjectTags(projectId);
      const names = Object.keys(tags || {});

      if (names.length === 0) {
        return createSuccessResponse(`No tags defined in project #${projectId}`);
      }

      const list = names.map(name => `- ${name} (${tags[name] || 'no color'})`).join('\n');
      return createSuccessResponse(`Tags in project #${projectId}:\n\n${list}\n\nTotal: ${names.length} tags`);
    } catch (error) {
      return createErrorResponse(`Failed to list project tags: ${error.message}`);
    }
  }
};

/**
 * Create project tag tool
 */
export const createProjectTagTool = {
  name: 'createProjectTag',
  description: 'Create a tag in a project. projectIdentifier is the project ID or slug; tag is the new name; color is an optional hex code.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    tag: z.string().describe('Tag name'),
    color: z.string().optional().describe('Hex color code (e.g., #FC8EAC)')
  },

  handler: async ({ projectIdentifier, tag, color }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const tagData = { tag };
      if (color !== undefined) tagData.color = color;

      await taigaService.createProjectTag(projectId, tagData);
      return createSuccessResponse(`Tag "${tag}" created in project #${projectId}`);
    } catch (error) {
      return createErrorResponse(`Failed to create tag: ${error.message}`);
    }
  }
};

/**
 * Edit project tag tool
 */
export const editProjectTagTool = {
  name: 'editProjectTag',
  description: 'Rename or recolor a project tag. projectIdentifier is the project ID or slug; fromTag is the current name; toTag and color are optional.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    fromTag: z.string().describe('Current tag name'),
    toTag: z.string().optional().describe('New tag name (omit to keep the current name)'),
    color: z.string().optional().describe('New hex color code')
  },

  handler: async ({ projectIdentifier, fromTag, toTag, color }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const tagData = { from_tag: fromTag };
      if (toTag !== undefined) tagData.to_tag = toTag;
      if (color !== undefined) tagData.color = color;

      await taigaService.editProjectTag(projectId, tagData);

      const result = toTag && toTag !== fromTag
        ? `Tag renamed from "${fromTag}" to "${toTag}"`
        : `Tag "${fromTag}" updated`;
      return createSuccessResponse(`${result} in project #${projectId}`);
    } catch (error) {
      return createErrorResponse(`Failed to edit tag: ${error.message}`);
    }
  }
};

/**
 * Delete project tag tool
 */
export const deleteProjectTagTool = {
  name: 'deleteProjectTag',
  description: 'Delete a tag definition from a project. projectIdentifier is the project ID or slug; tag is the tag name (see listProjectTags).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    tag: z.string().describe('Tag name')
  },

  handler: async ({ projectIdentifier, tag }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      await taigaService.deleteProjectTag(projectId, tag);
      return createSuccessResponse(`Tag "${tag}" deleted from project #${projectId}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete tag: ${error.message}`);
    }
  }
};