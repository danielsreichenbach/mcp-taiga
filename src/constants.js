/**
 * Constants and configuration for Taiga MCP Server
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

export const SERVER_INFO = {
  name: 'Taiga MCP',
  version: pkg.version,
};

export const RESOURCE_URIS = {
  API_DOCS: 'docs://taiga/api',
  PROJECTS: 'taiga://projects',
};

export const ERROR_MESSAGES = {
  AUTHENTICATION_FAILED: 'Authentication failed',
  PROJECT_NOT_FOUND: 'Project not found',
  FAILED_TO_LIST_PROJECTS: 'Failed to list projects from Taiga',
  FAILED_TO_GET_PROJECT: 'Failed to get project details from Taiga',
  FAILED_TO_CREATE_USER_STORY: 'Failed to create user story in Taiga',
  FAILED_TO_LIST_USER_STORIES: 'Failed to list user stories from Taiga',
  FAILED_TO_CREATE_TASK: 'Failed to create task in Taiga',
  FAILED_TO_CREATE_ISSUE: 'Failed to create issue in Taiga',
  FAILED_TO_LIST_ISSUES: 'Failed to list issues from Taiga',
  FAILED_TO_GET_ISSUE: 'Failed to get issue details from Taiga',
  FAILED_TO_LIST_MILESTONES: 'Failed to list milestones from Taiga',
  FAILED_TO_GET_MILESTONE: 'Failed to get milestone details from Taiga',
  FAILED_TO_GET_MILESTONE_STATS: 'Failed to get milestone statistics from Taiga',
  FAILED_TO_ADD_COMMENT: 'Failed to add comment to Taiga',
  FAILED_TO_LIST_COMMENTS: 'Failed to list comments from Taiga',
  FAILED_TO_EDIT_COMMENT: 'Failed to edit comment in Taiga',
  FAILED_TO_DELETE_COMMENT: 'Failed to delete comment from Taiga',
  COMMENT_NOT_FOUND: 'Comment not found',
  FAILED_TO_UPLOAD_ATTACHMENT: 'Failed to upload attachment to Taiga',
  FAILED_TO_LIST_ATTACHMENTS: 'Failed to list attachments from Taiga',
  FAILED_TO_DOWNLOAD_ATTACHMENT: 'Failed to download attachment from Taiga',
  FAILED_TO_DELETE_ATTACHMENT: 'Failed to delete attachment from Taiga',
  FAILED_TO_CREATE_EPIC: 'Failed to create epic in Taiga',
  FAILED_TO_LIST_EPICS: 'Failed to list epics from Taiga',
  FAILED_TO_GET_EPIC: 'Failed to get epic details from Taiga',
  FAILED_TO_UPDATE_EPIC: 'Failed to update epic in Taiga',
  FAILED_TO_LINK_STORY: 'Failed to link user story to epic',
  FAILED_TO_UNLINK_STORY: 'Failed to unlink user story from epic',
  FAILED_TO_CREATE_WIKI: 'Failed to create wiki page in Taiga',
  FAILED_TO_LIST_WIKI: 'Failed to list wiki pages from Taiga',
  FAILED_TO_GET_WIKI: 'Failed to get wiki page details from Taiga',
  FAILED_TO_UPDATE_WIKI: 'Failed to update wiki page in Taiga',
  FAILED_TO_DELETE_WIKI: 'Failed to delete wiki page from Taiga',
  FAILED_TO_WATCH_WIKI: 'Failed to watch/unwatch wiki page',
};

export const SUCCESS_MESSAGES = {
  AUTHENTICATED: 'Successfully authenticated',
  USER_STORY_CREATED: 'User story created successfully!',
  TASK_CREATED: 'Task created successfully!',
  ISSUE_CREATED: 'Issue created successfully!',
  SPRINT_CREATED: 'Sprint created successfully!',
  COMMENT_ADDED: 'Comment added successfully!',
  COMMENT_EDITED: 'Comment edited successfully!',
  COMMENT_DELETED: 'Comment deleted successfully!',
  ATTACHMENT_UPLOADED: 'Attachment uploaded successfully!',
  ATTACHMENT_DOWNLOADED: 'Attachment downloaded successfully!',
  ATTACHMENT_DELETED: 'Attachment deleted successfully!',
  EPIC_CREATED: 'Epic created successfully!',
  EPIC_UPDATED: 'Epic updated successfully!',
  STORY_LINKED_TO_EPIC: 'User story linked to epic successfully!',
  STORY_UNLINKED_FROM_EPIC: 'User story unlinked from epic successfully!',
  WIKI_PAGE_CREATED: 'Wiki page created successfully!',
  WIKI_PAGE_UPDATED: 'Wiki page updated successfully!',
  WIKI_PAGE_DELETED: 'Wiki page deleted successfully!',
  WIKI_PAGE_WATCHED: 'Wiki page watch status updated successfully!',
};

export const BATCH_OPERATIONS = {
  MAX_BATCH_SIZE: 20,
  ERROR_EMPTY_BATCH: 'Batch array cannot be empty',
  ERROR_BATCH_TOO_LARGE: 'Batch size exceeds maximum limit',
  SUCCESS_BATCH_CREATED_ISSUES: '🚀 Batch Issues created',
  SUCCESS_BATCH_CREATED_STORIES: '🚀 Batch User Stories created', 
  SUCCESS_BATCH_CREATED_TASKS: '🚀 Batch Tasks created',
};

export const API_ENDPOINTS = {
  PROJECTS: '/projects',
  USER_STORIES: '/userstories',
  TASKS: '/tasks',
  ISSUES: '/issues',
  SEARCH: '/search',
  MILESTONES: '/milestones',
  USER_STORY_STATUSES: '/userstory-statuses',
  TASK_STATUSES: '/task-statuses',
  ISSUE_STATUSES: '/issue-statuses',
  PRIORITIES: '/priorities',
  SEVERITIES: '/severities',
  ISSUE_TYPES: '/issue-types',
  USERS_ME: '/users/me',
  HISTORY: '/history',
  ISSUE_ATTACHMENTS: '/issues/attachments',
  USERSTORY_ATTACHMENTS: '/userstories/attachments',
  TASK_ATTACHMENTS: '/tasks/attachments',
  EPICS: '/epics',
  WIKI: '/wiki',
  MEMBERSHIPS: '/memberships',
  USERS: '/users',
  ROLES: '/roles',
  POINTS: '/points',
};

export const RESPONSE_TEMPLATES = {
  NO_PROJECTS: 'No projects found.',
  NO_USER_STORIES: 'No user stories found in this project.',
  NO_TASKS: 'No tasks found.',
  NO_ISSUES: 'No issues found in this project.',
  NO_SPRINTS: 'No sprints found in this project.',
  NO_WIKI_PAGES: 'No wiki pages found in this project.',
};

export const STATUS_LABELS = {
  ACTIVE: 'Active',
  CLOSED: 'Closed',
  UNKNOWN: 'Unknown',
  UNASSIGNED: 'Unassigned',
  NO_SPRINT: 'No Sprint',
  NO_DESCRIPTION: 'No description provided',
  NO_TAGS: 'No tags',
};