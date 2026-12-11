import { createAuthenticatedClient, hasAuthToken, isAuthConfigured } from './taigaAuth.js';
import { API_ENDPOINTS, ERROR_MESSAGES } from './constants.js';
import { fetchAllPaginated } from './pagination.js';
import { createLogger } from './logger.js';

const logger = createLogger('taiga');

/**
 * Build an Error that keeps Taiga's own message when the API provides one.
 * Taiga reports problems as field maps, plain strings, or `_error_message`.
 * Passing those details back lets agents correct their input instead of
 * guessing from a generic message.
 * @param {Error} error - Axios or other error, possibly with a response
 * @param {string} fallback - Generic message to use when Taiga gives none
 * @returns {Error}
 */
export function describeTaigaError(error, fallback) {
  const data = error?.response?.data;
  const status = error?.response?.status;
  let detail = null;

  if (typeof data === 'string' && data.trim()) {
    detail = data.trim();
  } else if (data && typeof data === 'object') {
    const parts = [];
    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith('_')) continue;
      if (value == null) continue;
      const text = Array.isArray(value) ? value.join('; ') : String(value);
      parts.push(key === 'non_field_errors' || key === 'error' ? text : `${key}: ${text}`);
    }
    if (parts.length > 0) detail = parts.join(', ');
  }

  let message = fallback;
  if (detail && detail !== fallback) message += `: ${detail}`;
  if (status) message += ` (HTTP ${status})`;

  // Preserve the HTTP response so callers can still branch on 404/403 after
  // the service has wrapped the error.
  const described = new Error(message);
  if (status !== undefined) described.status = status;
  if (error?.response) described.response = error.response;
  if (error instanceof Error) described.cause = error;
  return described;
}

/**
 * Service for interacting with the Taiga API
 */
export class TaigaService {
  /**
   * Check if user is authenticated
   * @returns {boolean} - Whether user has valid authentication
   */
  isAuthenticated() {
    try {
      return isAuthConfigured() || hasAuthToken();
    } catch (error) {
      return false;
    }
  }

  /**
   * Get a list of all projects the user has access to
   * @returns {Promise<Array>} - List of projects
   */
  async listProjects() {
    try {
      const client = await createAuthenticatedClient();

      // First get current user information
      const currentUser = await this.getCurrentUser();
      const userId = currentUser.id;

      // Fetch all projects with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.PROJECTS, {
          params: {
            member: userId,
            ...params
          }
        });
      };

      const allProjects = await fetchAllPaginated(fetchPage);
      return allProjects;
    } catch (error) {
      logger.error('Failed to list projects:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_LIST_PROJECTS);
    }
  }

  /**
   * Get details of a specific project
   * @param {string} projectId - Project ID or slug
   * @returns {Promise<Object>} - Project details
   */
  async getProject(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.PROJECTS}/${projectId}`);
      return response.data;
    } catch (error) {
      logger.error(`Failed to get project ${projectId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_PROJECT);
    }
  }

  /**
   * Get a project by its slug
   * @param {string} slug - Project slug
   * @param {Object} [options]
   * @param {boolean} [options.silent=false] - Do not log a failed lookup
   * @returns {Promise<Object>} - Project details
   */
  async getProjectBySlug(slug, { silent = false } = {}) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get('/projects/by_slug', {
        params: { slug }
      });
      return response.data;
    } catch (error) {
      if (!silent) {
        logger.error(`Failed to get project by slug ${slug}:`, error.message);
      }
      throw new Error(`Failed to get project details from Taiga`);
    }
  }

  /**
   * Get a project by its display name (case-insensitive exact match)
   * @param {string} name - Project name
   * @returns {Promise<Object|null>} - Project details, or null if not found
   */
  async getProjectByName(name) {
    const projects = await this.listProjects();
    const target = String(name).trim().toLowerCase();
    return projects.find(project => project.name?.trim().toLowerCase() === target) || null;
  }

  /**
   * List user stories for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of user stories
   */
  async listUserStories(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all user stories with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.USER_STORIES, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allUserStories = await fetchAllPaginated(fetchPage);
      return allUserStories;
    } catch (error) {
      logger.error(`Failed to list user stories for project ${projectId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_LIST_USER_STORIES);
    }
  }

  /**
   * Get details of a specific user story
   * @param {string} userStoryId - User Story ID
   * @returns {Promise<Object>} - User story details
   */
  async getUserStory(userStoryId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.USER_STORIES}/${userStoryId}`);
      return response.data;
    } catch (error) {
      logger.error(`Failed to get user story ${userStoryId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get user story details from Taiga');
    }
  }

  /**
   * Get a user story by its reference number
   * @param {string} ref - User story reference number
   * @param {string} projectId - Project ID
   * @returns {Promise<Object>} - User story details
   */
  async getUserStoryByRef(ref, projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.USER_STORIES}/by_ref`, {
        params: { ref, project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get user story by ref ${ref}:`, error.message);
      throw describeTaigaError(error, 'Failed to get user story by reference from Taiga');
    }
  }

  /**
   * Create a new user story in a project
   * @param {Object} userStoryData - User story data
   * @param {string} userStoryData.project - Project ID
   * @param {string} userStoryData.subject - User story subject/title
   * @param {string} [userStoryData.description] - User story description
   * @param {number} [userStoryData.status] - Status ID
   * @param {Array} [userStoryData.tags] - Array of tags
   * @returns {Promise<Object>} - Created user story
   */
  async createUserStory(userStoryData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.USER_STORIES, userStoryData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create user story:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_CREATE_USER_STORY);
    }
  }

  /**
   * Update a user story
   * @param {number} userStoryId - User Story ID
   * @param {Object} updateData - Data to update
   * @returns {Promise<Object>} - Updated user story
   */
  async updateUserStory(userStoryId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      
      // Get current user story to get version for update
      const currentUserStory = await this.getUserStory(userStoryId);
      const dataWithVersion = {
        ...updateData,
        version: currentUserStory.version
      };

      const response = await client.patch(`${API_ENDPOINTS.USER_STORIES}/${userStoryId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update user story:', error.message);
      throw describeTaigaError(error, 'Failed to update user story in Taiga');
    }
  }

  /**
   * Delete a user story
   * @param {number} userStoryId - User story ID
   * @returns {Promise<void>}
   */
  async deleteUserStory(userStoryId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.USER_STORIES}/${userStoryId}`);
    } catch (error) {
      logger.error('Failed to delete user story:', error.message);
      throw describeTaigaError(error, 'Failed to delete user story in Taiga');
    }
  }

  /**
   * Get user story statuses for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of user story statuses
   */
  async getUserStoryStatuses(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.USER_STORY_STATUSES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get user story statuses for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get user story statuses from Taiga');
    }
  }

  /**
   * Get the current user's information
   * @returns {Promise<Object>} - User information
   */
  async getCurrentUser() {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.USERS_ME);
      return response.data;
    } catch (error) {
      logger.error('Failed to get current user:', error.message);
      throw describeTaigaError(error, 'Failed to get user information from Taiga');
    }
  }

  /**
   * Create a new task associated with a user story
   * @param {Object} taskData - Task data
   * @param {string} taskData.project - Project ID
   * @param {string} taskData.subject - Task subject/title
   * @param {string} [taskData.description] - Task description
   * @param {string} [taskData.user_story] - User story ID
   * @param {string} [taskData.status] - Status ID
   * @param {Array} [taskData.tags] - Array of tags
   * @returns {Promise<Object>} - Created task
   */
  async createTask(taskData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.TASKS, taskData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create task:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_CREATE_TASK);
    }
  }

  /**
   * List tasks for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of tasks
   */
  async listTasks(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all tasks with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.TASKS, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allTasks = await fetchAllPaginated(fetchPage);
      return allTasks;
    } catch (error) {
      logger.error('Failed to list tasks:', error.message);
      throw describeTaigaError(error, 'Failed to list tasks in Taiga');
    }
  }

  /**
   * Get a single task
   * @param {number} taskId - Task ID
   * @returns {Promise<Object>} - Task object
   */
  async getTask(taskId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.TASKS}/${taskId}`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get task:', error.message);
      throw describeTaigaError(error, 'Failed to get task from Taiga');
    }
  }

  /**
   * Get a task by its reference number
   * @param {string} ref - Task reference number
   * @param {string} projectId - Project ID
   * @returns {Promise<Object>} - Task object
   */
  async getTaskByRef(ref, projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.TASKS}/by_ref`, {
        params: { ref, project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get task by ref ${ref}:`, error.message);
      throw describeTaigaError(error, 'Failed to get task by reference from Taiga');
    }
  }

  /**
   * Update a task
   * @param {number} taskId - Task ID
   * @param {Object} updateData - Data to update
   * @returns {Promise<Object>} - Updated task
   */
  async editTask(taskId, updateData) {
    try {
      const client = await createAuthenticatedClient();

      // Get current task to get version for update
      const currentTask = await this.getTask(taskId);
      const dataWithVersion = {
        ...updateData,
        version: currentTask.version
      };

      const response = await client.patch(`${API_ENDPOINTS.TASKS}/${taskId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update task:', error.message);
      throw describeTaigaError(error, 'Failed to update task in Taiga');
    }
  }

  /**
   * Delete a task
   * @param {number} taskId - Task ID
   * @returns {Promise<void>}
   */
  async deleteTask(taskId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.TASKS}/${taskId}`);
    } catch (error) {
      logger.error('Failed to delete task:', error.message);
      throw describeTaigaError(error, 'Failed to delete task in Taiga');
    }
  }

  /**
   * Get task statuses for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of task statuses
   */
  async getTaskStatuses(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.TASK_STATUSES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get task statuses for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get task statuses from Taiga');
    }
  }

  /**
   * Full-text search within a project. Taiga searches subject, description,
   * and tags, and groups the response by resource type.
   * @param {string} projectId - Project ID
   * @param {string} text - Search text
   * @param {string} typeKey - Response key to return: issues, userstories, or tasks
   * @returns {Promise<Array>} - Matching items of the requested type
   */
  async searchText(projectId, text, typeKey = 'issues') {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.SEARCH, {
        params: { project: projectId, text, get_all: true }
      });
      const data = response.data;
      // Older API versions return a flat list instead of a grouped object.
      if (Array.isArray(data)) return data;
      return data?.[typeKey] || [];
    } catch (error) {
      logger.error('Failed to search Taiga:', error.message);
      throw describeTaigaError(error, 'Failed to search Taiga');
    }
  }

  /**
   * List issues for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of issues
   */
  async listIssues(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all issues with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.ISSUES, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allIssues = await fetchAllPaginated(fetchPage);
      return allIssues;
    } catch (error) {
      logger.error(`Failed to list issues for project ${projectId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_LIST_ISSUES);
    }
  }

  /**
   * Create a new issue in a project
   * @param {Object} issueData - Issue data
   * @param {string} issueData.project - Project ID
   * @param {string} issueData.subject - Issue subject/title
   * @param {string} [issueData.description] - Issue description
   * @param {number} [issueData.status] - Status ID
   * @param {number} [issueData.priority] - Priority ID
   * @param {number} [issueData.severity] - Severity ID
   * @param {number} [issueData.type] - Issue type ID
   * @param {number} [issueData.assigned_to] - Assigned user ID
   * @param {Array} [issueData.tags] - Array of tags
   * @returns {Promise<Object>} - Created issue
   */
  async createIssue(issueData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.ISSUES, issueData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create issue:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_CREATE_ISSUE);
    }
  }

  /**
   * Get issue filter metadata for a project (statuses, priorities, severities,
   * types, roles, tags). The LIST endpoints return raw IDs without the
   * *_extra_info decorations, so list views use this to render names.
   * @param {string} projectId - Project ID
   * @returns {Promise<Object>} - Filters data object
   */
  async getIssueFiltersData(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.ISSUES}/filters_data`, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue filters data for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue filters data from Taiga');
    }
  }

  /**
   * Get issue statuses for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of issue statuses
   */
  async getIssueStatuses(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.ISSUE_STATUSES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue statuses for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue statuses from Taiga');
    }
  }

  /**
   * Get issue priorities for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of issue priorities
   */
  async getIssuePriorities(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.PRIORITIES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue priorities for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue priorities from Taiga');
    }
  }

  /**
   * Get issue severities for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of issue severities
   */
  async getIssueSeverities(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.SEVERITIES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue severities for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue severities from Taiga');
    }
  }

  /**
   * Get issue types for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of issue types
   */
  async getIssueTypes(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.ISSUE_TYPES, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue types for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue types from Taiga');
    }
  }

  /**
   * Get project members (for issue assignment)
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of project members
   */
  async getProjectMembers(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.MEMBERSHIPS, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get project members for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get project members from Taiga');
    }
  }

  /**
   * Update an issue
   * @param {number} issueId - Issue ID
   * @param {Object} updateData - Data to update
   * @returns {Promise<Object>} - Updated issue
   */
  async updateIssue(issueId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      
      // Get current issue to get version for update
      const currentIssue = await this.getIssue(issueId);
      const dataWithVersion = {
        ...updateData,
        version: currentIssue.version
      };

      const response = await client.patch(`${API_ENDPOINTS.ISSUES}/${issueId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update issue:', error.message);
      throw describeTaigaError(error, 'Failed to update issue in Taiga');
    }
  }

  /**
   * Delete an issue
   * @param {number} issueId - Issue ID
   * @returns {Promise<void>}
   */
  async deleteIssue(issueId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.ISSUES}/${issueId}`);
    } catch (error) {
      logger.error('Failed to delete issue:', error.message);
      throw describeTaigaError(error, 'Failed to delete issue in Taiga');
    }
  }

  /**
   * List milestones (sprints) for a project
   * @param {string} projectId - Project ID
   * @returns {Promise<Array>} - List of milestones
   */
  async listMilestones(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all milestones with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.MILESTONES, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allMilestones = await fetchAllPaginated(fetchPage);
      return allMilestones;
    } catch (error) {
      logger.error(`Failed to list milestones for project ${projectId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_LIST_MILESTONES);
    }
  }

  /**
   * Get details of a specific milestone (sprint)
   * @param {string} milestoneId - Milestone ID
   * @returns {Promise<Object>} - Milestone details
   */
  async getMilestone(milestoneId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.MILESTONES}/${milestoneId}`);
      return response.data;
    } catch (error) {
      logger.error(`Failed to get milestone ${milestoneId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_MILESTONE);
    }
  }

  /**
   * Get statistics for a specific milestone (sprint)
   * @param {string} milestoneId - Milestone ID
   * @returns {Promise<Object>} - Milestone statistics
   */
  async getMilestoneStats(milestoneId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.MILESTONES}/${milestoneId}/stats`);
      return response.data;
    } catch (error) {
      logger.error(`Failed to get milestone stats for ${milestoneId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_MILESTONE_STATS);
    }
  }

  /**
   * Get details of a specific issue
   * @param {string} issueId - Issue ID
   * @returns {Promise<Object>} - Issue details
   */
  async getIssue(issueId) {
    try {
      const client = await createAuthenticatedClient();
      const url = `${API_ENDPOINTS.ISSUES}/${issueId}`;
      const response = await client.get(url);
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue ${issueId}:`, error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_ISSUE);
    }
  }

  /**
   * Get issue by reference number
   * @param {string} ref - Issue reference number
   * @param {string} projectId - Project ID
   * @returns {Promise<Object>} - Issue details
   */
  async getIssueByRef(ref, projectId) {
    try {
      const client = await createAuthenticatedClient();
      const url = `${API_ENDPOINTS.ISSUES}/by_ref`;
      const params = { ref, project: projectId };
      const response = await client.get(url, { params });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get issue by ref ${ref}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issue by reference from Taiga');
    }
  }

  /**
   * List issues filtered by milestone (sprint)
   * @param {string} projectId - Project ID
   * @param {string} milestoneId - Milestone ID
   * @returns {Promise<Array>} - List of issues in the milestone
   */
  async getIssuesByMilestone(projectId, milestoneId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all issues for milestone with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.ISSUES, {
          params: {
            project: projectId,
            milestone: milestoneId,
            ...params
          }
        });
      };

      const allIssues = await fetchAllPaginated(fetchPage);
      return allIssues;
    } catch (error) {
      logger.error(`Failed to get issues for milestone ${milestoneId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get issues by milestone from Taiga');
    }
  }

  /**
   * Create a new milestone (sprint) in a project
   * @param {Object} milestoneData - Milestone data
   * @param {string} milestoneData.project - Project ID
   * @param {string} milestoneData.name - Milestone name
   * @param {string} [milestoneData.estimated_start] - Estimated start date (YYYY-MM-DD)
   * @param {string} [milestoneData.estimated_finish] - Estimated finish date (YYYY-MM-DD)
   * @param {boolean} [milestoneData.disponibility] - Availability percentage
   * @returns {Promise<Object>} - Created milestone
   */
  async createMilestone(milestoneData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.MILESTONES, milestoneData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create milestone:', error.message);
      throw describeTaigaError(error, 'Failed to create milestone in Taiga');
    }
  }

  /**
   * Update a milestone (sprint)
   * @param {number} milestoneId - Milestone ID
   * @param {Object} updateData - Data to update
   * @returns {Promise<Object>} - Updated milestone
   */
  async editMilestone(milestoneId, updateData) {
    try {
      const client = await createAuthenticatedClient();

      // Get current milestone to get version for update
      const currentMilestone = await this.getMilestone(milestoneId);
      const dataWithVersion = {
        ...updateData,
        version: currentMilestone.version
      };

      const response = await client.patch(`${API_ENDPOINTS.MILESTONES}/${milestoneId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update milestone:', error.message);
      throw describeTaigaError(error, 'Failed to update milestone in Taiga');
    }
  }

  /**
   * Delete a milestone (sprint)
   * @param {number} milestoneId - Milestone ID
   * @returns {Promise<void>}
   */
  async deleteMilestone(milestoneId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.MILESTONES}/${milestoneId}`);
    } catch (error) {
      logger.error('Failed to delete milestone:', error.message);
      throw describeTaigaError(error, 'Failed to delete milestone in Taiga');
    }
  }

  /**
   * Add comment to an item (issue, user story, or task)
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item
   * @param {Object} commentData - Comment data
   * @returns {Promise<Object>} - Created comment
   */
  async addComment(itemType, itemId, commentData) {
    try {
      const client = await createAuthenticatedClient();
      
      // First get the current item version (required for version control)
      const currentVersion = await this.getItemVersion(itemType, itemId);
      
      // Taiga uses the history API to handle comments
      // Create the comment record by updating the item and adding the comment
      const endpoint = this.getItemEndpoint(itemType);
      
      const updateData = {
        comment: commentData.comment,
        version: currentVersion
      };
      
      const response = await client.patch(`${endpoint}/${itemId}`, updateData);
      return response.data;
    } catch (error) {
      // Provide more specific error information
      if (error.response?.status === 400) {
        const errorMsg = error.response?.data?.version ? 
          'Version parameter is invalid. The item may have been modified by another user.' :
          'Bad request. Please check the comment data format.';
        throw new Error(`Failed to add comment to Taiga: ${errorMsg}`);
      } else if (error.response?.status === 403) {
        throw describeTaigaError(error, 'Failed to add comment to Taiga: Permission denied. Check your access rights.');
      } else if (error.response?.status === 404) {
        throw new Error(`Failed to add comment to Taiga: ${itemType} #${itemId} not found.`);
      } else {
        throw new Error(`Failed to add comment to Taiga: ${error.message}`);
      }
    }
  }

  /**
   * Get history/comments for an item
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')  
   * @param {number} itemId - ID of the item
   * @returns {Promise<Array>} - History entries including comments
   */
  async getItemHistory(itemType, itemId) {
    try {
      const client = await createAuthenticatedClient();
      const objectType = this.getHistoryObjectType(itemType);
      const response = await client.get(`${API_ENDPOINTS.HISTORY}/${objectType}/${itemId}`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get item history:', error.message);
      throw describeTaigaError(error, 'Failed to get item history from Taiga');
    }
  }

  /**
   * Edit a comment
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item the comment belongs to
   * @param {string} commentId - Comment ID (UUID from the history API)
   * @param {string} newComment - New comment content
   * @returns {Promise<void>}
   */
  async editComment(itemType, itemId, commentId, newComment) {
    try {
      const client = await createAuthenticatedClient();
      const objectType = this.getHistoryObjectType(itemType);
      await client.post(
        `${API_ENDPOINTS.HISTORY}/${objectType}/${itemId}/edit_comment`,
        { comment: newComment },
        { params: { id: commentId } }
      );
    } catch (error) {
      logger.error('Failed to edit comment:', error.message);
      throw describeTaigaError(error, 'Failed to edit comment in Taiga');
    }
  }

  /**
   * Delete a comment
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item the comment belongs to
   * @param {string} commentId - Comment ID (UUID from the history API)
   * @returns {Promise<void>}
   */
  async deleteComment(itemType, itemId, commentId) {
    try {
      const client = await createAuthenticatedClient();
      const objectType = this.getHistoryObjectType(itemType);
      await client.post(
        `${API_ENDPOINTS.HISTORY}/${objectType}/${itemId}/delete_comment`,
        {},
        { params: { id: commentId } }
      );
    } catch (error) {
      logger.error('Failed to delete comment:', error.message);
      throw describeTaigaError(error, 'Failed to delete comment from Taiga');
    }
  }

  /**
   * Get item endpoint based on type
   * @private
   */
  getItemEndpoint(itemType) {
    const endpoints = {
      'issue': API_ENDPOINTS.ISSUES,
      'user_story': API_ENDPOINTS.USER_STORIES,
      'task': API_ENDPOINTS.TASKS
    };
    return endpoints[itemType] || API_ENDPOINTS.ISSUES;
  }

  /**
   * Get history object type based on item type
   * @private
   */
  getHistoryObjectType(itemType) {
    const types = {
      'issue': 'issue',
      'user_story': 'userstory',
      'task': 'task'
    };
    return types[itemType] || 'issue';
  }

  /**
   * Get current version of an item (needed for comment updates)
   * @private
   */
  async getItemVersion(itemType, itemId) {
    try {
      const client = await createAuthenticatedClient();
      const endpoint = this.getItemEndpoint(itemType);
      const response = await client.get(`${endpoint}/${itemId}`);
      
      const version = response.data.version;
      
      if (typeof version !== 'number') {
        return 1; // Default version
      }
      
      return version;
    } catch (error) {
      if (error.response?.status === 404) {
        throw new Error(`${itemType} #${itemId} not found`);
      } else if (error.response?.status === 403) {
        throw new Error(`Permission denied accessing ${itemType} #${itemId}`);
      } else {
        throw new Error(`Failed to get ${itemType} version: ${error.message}`);
      }
    }
  }

  /**
   * Upload attachment to an item (issue, user story, or task)
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item
   * @param {string} fileData - Base64 encoded file data
   * @param {string} fileName - Original file name
   * @param {string} [mimeType] - MIME type of the file
   * @param {string} [description] - Optional description for the attachment
   * @returns {Promise<Object>} - Created attachment
   */
  async uploadAttachment(itemType, itemId, fileData, fileName, mimeType, description) {
    try {
      
      // Import required modules
      const FormData = (await import('form-data')).default;
      
      // Get authenticated client to ensure we have a valid token
      const client = await createAuthenticatedClient();
      
      // Get attachment endpoint based on item type
      const endpoint = this.getAttachmentEndpoint(itemType);
      
      // Validate required parameters
      if (!fileData || typeof fileData !== 'string') {
        throw new Error(`Invalid file data: fileData must be a base64 encoded string`);
      }
      
      if (!fileName || typeof fileName !== 'string') {
        throw new Error(`Invalid file name: fileName is required`);
      }
      
      // Convert base64 to buffer
      let fileBuffer;
      try {
        // Remove data URI prefix if present (e.g., "data:image/jpeg;base64,")
        const base64Data = fileData.includes(',') ? fileData.split(',')[1] : fileData;
        fileBuffer = Buffer.from(base64Data, 'base64');
      } catch (error) {
        throw new Error(`Invalid base64 data: ${error.message}`);
      }
      
      // Create FormData instance
      const formData = new FormData();
      formData.append('object_id', itemId.toString());
      
      // Append the file with its detected or supplied content type.
      const contentType = mimeType || this.detectMimeType(fileName);
      formData.append('attached_file', fileBuffer, {
        filename: fileName,
        contentType
      });
      
      if (description) {
        formData.append('description', description);
      }
      
      // Try to add the project ID (may be required)
      try {
        const itemData = await this.getItemData(itemType, itemId);
        if (itemData && itemData.project) {
          formData.append('project', itemData.project.toString());
        }
      } catch (projectError) {
        // Silently ignore project ID fetch failure and continue the upload
      }

      // Use axios with FormData (client already has auth headers)
      const response = await client.post(endpoint, formData, {
        headers: {
          ...formData.getHeaders()
          // Don't add Authorization header - client already has it
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      });
      
      return response.data;
      
    } catch (error) {
      
      // Provide more specific error information
      if (error.message.includes('Invalid base64')) {
        throw new Error(`Invalid file data format: ${error.message}`);
      } else if (error.message.includes('cb is not a function')) {
        logger.error('Callback error detected - this might be a form-data compatibility issue');
        throw new Error('Upload failed due to form-data callback issue');
      } else if (error.response?.status === 413) {
        throw new Error('File too large for upload');
      } else if (error.response?.status === 401) {
        throw new Error('Authentication failed - please check credentials');
      } else if (error.response?.status === 404) {
        throw new Error('Upload endpoint not found - check item ID and type');
      }
      
      throw new Error(`Failed to upload attachment to Taiga: ${error.message}`);
    }
  }

  /**
   * Upload an attachment by reading a local file path
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item
   * @param {string} filePath - Path to the file to upload
   * @param {string} [description] - Optional description for the attachment
   * @returns {Promise<Object>} - Created attachment
   */
  async uploadAttachmentFromPath(itemType, itemId, filePath, description) {
    try {
      
      // Import required modules
      const fs = await import('fs');
      const path = await import('path');
      
      // Validate filePath parameter
      if (!filePath || typeof filePath !== 'string') {
        throw new Error(`Invalid file path: ${filePath}`);
      }
      
      // Check if file exists - try multiple path resolution strategies.
      // In HTTP mode the service is shared, so only the configured upload
      // directory is searchable.
      const httpMode = process.env.MCP_TRANSPORT === 'http';
      const uploadRoot = path.default.resolve(
        process.env.MCP_ATTACHMENT_UPLOAD_DIR || process.cwd()
      );
      let absolutePath;
      let fileExists = false;
      let searchedPaths;

      if (httpMode) {
        absolutePath = path.default.isAbsolute(filePath)
          ? path.default.resolve(filePath)
          : path.default.resolve(uploadRoot, filePath);
        const relative = path.default.relative(uploadRoot, absolutePath);
        if (relative === '..' || relative.startsWith(`..${path.default.sep}`) || path.default.isAbsolute(relative)) {
          throw new Error(
            `Upload path must stay under ${uploadRoot} when MCP_TRANSPORT=http`
          );
        }
        searchedPaths = [absolutePath];
        fileExists = fs.default.existsSync(absolutePath);
      } else if (path.default.isAbsolute(filePath)) {
        absolutePath = filePath;
        searchedPaths = [filePath];
        fileExists = fs.default.existsSync(absolutePath);
      } else {
        const os = await import('os');
        const homeDir = process.env.HOME || process.env.USERPROFILE || os.default.homedir();
        searchedPaths = [
          path.default.resolve(process.cwd(), filePath),
          path.default.resolve(homeDir, filePath),
          path.default.resolve(homeDir, 'Desktop', filePath),
          path.default.resolve(homeDir, 'Downloads', filePath)
        ];
        for (const tryPath of searchedPaths) {
          if (fs.default.existsSync(tryPath)) {
            absolutePath = tryPath;
            fileExists = true;
            break;
          }
        }
      }

      if (!fileExists) {
        throw new Error(`File not found. Searched paths:\n${searchedPaths.join('\n')}`);
      }
      
      // Convert file to base64 and use the new method
      const fileBuffer = fs.default.readFileSync(absolutePath);
      const fileData = fileBuffer.toString('base64');
      const fileName = path.default.basename(absolutePath);
      
      // Detect MIME type
      const mimeType = this.detectMimeType(fileName);
      
      // Use the new base64 upload method
      return await this.uploadAttachment(itemType, itemId, fileData, fileName, mimeType, description);
      
    } catch (error) {
      throw new Error(`Failed to upload attachment from path: ${error.message}`);
    }
  }

  /**
   * Detect MIME type from file extension
   * @param {string} fileName - File name
   * @returns {string} - MIME type
   */
  detectMimeType(fileName) {
    const ext = fileName.toLowerCase().split('.').pop();
    const mimeTypes = {
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'gif': 'image/gif',
      'pdf': 'application/pdf',
      'txt': 'text/plain',
      'doc': 'application/msword',
      'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'xls': 'application/vnd.ms-excel',
      'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'zip': 'application/zip',
      'mp4': 'video/mp4',
      'mp3': 'audio/mpeg'
    };
    return mimeTypes[ext] || 'application/octet-stream';
  }

  /**
   * List attachments for an item
   * @param {string} itemType - Type of item ('issue', 'user_story', 'task')
   * @param {number} itemId - ID of the item
   * @returns {Promise<Array>} - List of attachments
   */
  async listAttachments(itemType, itemId) {
    try {
      const client = await createAuthenticatedClient();
      const endpoint = this.getAttachmentEndpoint(itemType);
      
      const response = await client.get(endpoint, {
        params: {
          object_id: itemId
        }
      });
      
      return response.data;
    } catch (error) {
      logger.error('Failed to list attachments:', error.message);
      throw describeTaigaError(error, 'Failed to list attachments from Taiga');
    }
  }

  /**
   * Download attachment by ID
   * @param {number} attachmentId - ID of the attachment
   * @param {string} [downloadPath] - Optional path to save the file
   * @returns {Promise<Object>} - Download result with filename and path
   */
  async downloadAttachment(attachmentId, downloadPath) {
    try {
      const client = await createAuthenticatedClient();
      const fs = await import('fs');
      const path = await import('path');
      
      // Taiga scopes attachment detail endpoints by item type. Probe all
      // three, like deleteAttachment does.
      const detailEndpoints = [
        API_ENDPOINTS.ISSUE_ATTACHMENTS,
        API_ENDPOINTS.USERSTORY_ATTACHMENTS,
        API_ENDPOINTS.TASK_ATTACHMENTS
      ];
      let attachment = null;
      let lookupError = null;
      for (const endpoint of detailEndpoints) {
        try {
          const response = await client.get(`${endpoint}/${attachmentId}`);
          attachment = response.data;
          break;
        } catch (error) {
          lookupError = error;
        }
      }
      if (!attachment) {
        throw lookupError || new Error(`Attachment #${attachmentId} not found`);
      }

      // Determine save path
      const filename = attachment.name || `attachment_${attachmentId}`;
      const downloadRoot = path.default.resolve(
        process.env.MCP_ATTACHMENT_DOWNLOAD_DIR || process.cwd()
      );
      let savedPath;
      if (downloadPath) {
        savedPath = path.default.isAbsolute(downloadPath)
          ? path.default.resolve(downloadPath)
          : path.default.resolve(downloadRoot, downloadPath);
      } else {
        savedPath = path.default.join(downloadRoot, filename);
      }

      if (process.env.MCP_TRANSPORT === 'http') {
        const relative = path.default.relative(downloadRoot, savedPath);
        if (relative === '..' || relative.startsWith(`..${path.default.sep}`) || path.default.isAbsolute(relative)) {
          throw new Error(
            `Download path must stay under ${downloadRoot} when MCP_TRANSPORT=http`
          );
        }
      }
      
      // Download the file only after the save path is validated.
      const fileResponse = await client.get(attachment.url, {
        responseType: 'stream'
      });

      // Save file. Attach all listeners before piping so early stream errors
      // reject the promise.
      const writer = fs.default.createWriteStream(savedPath);
      const fileStream = fileResponse.data;

      return new Promise((resolve, reject) => {
        fileStream.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', () => {
          resolve({
            filename,
            savedPath,
            size: attachment.size
          });
        });
        fileStream.pipe(writer);
      });
    } catch (error) {
      logger.error('Failed to download attachment:', error.message);
      throw describeTaigaError(error, 'Failed to download attachment from Taiga');
    }
  }

  /**
   * Delete attachment by ID.
   * The endpoint is type-specific: Taiga rejects a delete through the wrong
   * resource's endpoint (e.g. deleting a task attachment via /issues/attachments
   * returns 403), so the item type must match the attachment.
   * @param {string} itemType - Type of item the attachment belongs to ('issue', 'user_story', 'task')
   * @param {number} attachmentId - ID of the attachment to delete
   * @returns {Promise<void>}
   */
  async deleteAttachment(itemType, attachmentId) {
    try {
      const client = await createAuthenticatedClient();
      const endpoint = this.getAttachmentEndpoint(itemType);
      await client.delete(`${endpoint}/${attachmentId}`);
    } catch (error) {
      logger.error(`Failed to delete attachment ${attachmentId}:`, error.message);
      throw describeTaigaError(error, 'Failed to delete attachment');
    }
  }

  /**
   * Get item data (to extract project info)
   * @private
   */
  async getItemData(itemType, itemId) {
    const client = await createAuthenticatedClient();
    const endpoint = this.getItemEndpoint(itemType);
    const response = await client.get(`${endpoint}/${itemId}`);
    return response.data;
  }

  /**
   * Get attachment endpoint based on item type
   * @private
   */
  getAttachmentEndpoint(itemType) {
    const endpoints = {
      'issue': API_ENDPOINTS.ISSUE_ATTACHMENTS,
      'user_story': API_ENDPOINTS.USERSTORY_ATTACHMENTS,
      'task': API_ENDPOINTS.TASK_ATTACHMENTS
    };
    return endpoints[itemType] || API_ENDPOINTS.ISSUE_ATTACHMENTS;
  }

  /**
   * Create a new Epic
   * @param {Object} epicData - Epic data
   * @returns {Promise<Object>} - Created Epic
   */
  async createEpic(epicData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.EPICS, epicData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create epic:', error.message);
      throw describeTaigaError(error, 'Failed to create epic in Taiga');
    }
  }

  /**
   * List all Epics in a project
   * @param {number} projectId - Project ID
   * @returns {Promise<Array>} - List of Epics
   */
  async listEpics(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all epics with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.EPICS, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allEpics = await fetchAllPaginated(fetchPage);
      return allEpics;
    } catch (error) {
      logger.error('Failed to list epics:', error.message);
      throw describeTaigaError(error, 'Failed to list epics from Taiga');
    }
  }

  /**
   * Get Epic details by ID
   * @param {number} epicId - Epic ID
   * @returns {Promise<Object>} - Epic details
   */
  async getEpic(epicId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.EPICS}/${epicId}`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get epic:', error.message);
      throw describeTaigaError(error, 'Failed to get epic details from Taiga');
    }
  }

  /**
   * Update Epic
   * @param {number} epicId - Epic ID
   * @param {Object} updateData - Data to update
   * @returns {Promise<Object>} - Updated Epic
   */
  async updateEpic(epicId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      
      // Get current Epic to get version for update
      const currentEpic = await this.getEpic(epicId);
      const dataWithVersion = {
        ...updateData,
        version: currentEpic.version
      };
      
      const response = await client.patch(`${API_ENDPOINTS.EPICS}/${epicId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update epic:', error.message);
      throw describeTaigaError(error, 'Failed to update epic in Taiga');
    }
  }

  /**
   * Delete an Epic
   * @param {number} epicId - Epic ID
   * @returns {Promise<void>}
   */
  async deleteEpic(epicId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.EPICS}/${epicId}`);
    } catch (error) {
      logger.error('Failed to delete epic:', error.message);
      throw describeTaigaError(error, 'Failed to delete epic in Taiga');
    }
  }

  /**
   * Link User Story to Epic.
   * Taiga 6 models the epic <-> user story relation through
   * /epics/{epicId}/related_userstories. Patching the user story's `epic`
   * field is accepted but silently ignored, so this uses the relation API.
   * @param {number} userStoryId - User Story ID
   * @param {number} epicId - Epic ID
   * @returns {Promise<Object>} - Related user story object ({epic, user_story, order})
   */
  async linkStoryToEpic(userStoryId, epicId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(
        `${API_ENDPOINTS.EPICS}/${epicId}/related_userstories`,
        { epic: epicId, user_story: userStoryId }
      );
      return response.data;
    } catch (error) {
      logger.error(`Failed to link story ${userStoryId} to epic ${epicId}:`, error.message);
      throw describeTaigaError(error, 'Failed to link user story to epic');
    }
  }

  /**
   * Unlink User Story from Epic.
   * Without an epicId, every epic currently linked to the story is removed.
   * @param {number} userStoryId - User Story ID
   * @param {number} [epicId] - Epic ID; omit to unlink from all linked epics
   * @returns {Promise<void>}
   */
  async unlinkStoryFromEpic(userStoryId, epicId) {
    try {
      const client = await createAuthenticatedClient();

      let epicIds = epicId != null ? [epicId] : [];
      if (epicId == null) {
        const story = await client.get(`${API_ENDPOINTS.USER_STORIES}/${userStoryId}`);
        epicIds = (story.data.epics || []).map(epic => epic.id);
      }

      for (const id of epicIds) {
        await client.delete(`${API_ENDPOINTS.EPICS}/${id}/related_userstories/${userStoryId}`);
      }
    } catch (error) {
      logger.error(`Failed to unlink story ${userStoryId} from epic:`, error.message);
      throw describeTaigaError(error, 'Failed to unlink user story from epic');
    }
  }

  // ========================= WIKI MANAGEMENT =========================

  /**
   * Create a new Wiki page
   * @param {Object} wikiData - Wiki page data
   * @returns {Promise<Object>} - Created wiki page
   */
  async createWikiPage(wikiData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.WIKI, wikiData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create wiki page:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_CREATE_WIKI);
    }
  }

  /**
   * List all Wiki pages in a project
   * @param {number} projectId - Project ID
   * @returns {Promise<Array>} - List of wiki pages
   */
  async listWikiPages(projectId) {
    try {
      const client = await createAuthenticatedClient();

      // Fetch all wiki pages with pagination support
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.WIKI, {
          params: {
            project: projectId,
            ...params
          }
        });
      };

      const allWikiPages = await fetchAllPaginated(fetchPage);
      return allWikiPages;
    } catch (error) {
      logger.error('Failed to list wiki pages:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_LIST_WIKI);
    }
  }

  /**
   * Get Wiki page by ID
   * @param {number} wikiPageId - Wiki page ID
   * @returns {Promise<Object>} - Wiki page details
   */
  async getWikiPage(wikiPageId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.WIKI}/${wikiPageId}`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get wiki page:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_WIKI);
    }
  }

  /**
   * Get Wiki page by slug
   * @param {string} slug - Wiki page slug
   * @param {number} projectId - Project ID
   * @returns {Promise<Object>} - Wiki page details
   */
  async getWikiPageBySlug(slug, projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.WIKI}/by_slug`, {
        params: { 
          slug: slug,
          project: projectId
        }
      });
      return response.data;
    } catch (error) {
      logger.error('Failed to get wiki page by slug:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_GET_WIKI);
    }
  }

  /**
   * Update Wiki page
   * @param {number} wikiPageId - Wiki page ID
   * @param {Object} updateData - Update data
   * @returns {Promise<Object>} - Updated wiki page
   */
  async updateWikiPage(wikiPageId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      
      // Get current wiki page to get version for update
      const currentWiki = await client.get(`${API_ENDPOINTS.WIKI}/${wikiPageId}`);
      const dataWithVersion = {
        ...updateData,
        version: currentWiki.data.version
      };
      
      const response = await client.patch(`${API_ENDPOINTS.WIKI}/${wikiPageId}`, dataWithVersion);
      return response.data;
    } catch (error) {
      logger.error('Failed to update wiki page:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_UPDATE_WIKI);
    }
  }

  /**
   * Delete Wiki page
   * @param {number} wikiPageId - Wiki page ID
   * @returns {Promise<void>}
   */
  async deleteWikiPage(wikiPageId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.WIKI}/${wikiPageId}`);
    } catch (error) {
      logger.error('Failed to delete wiki page:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_DELETE_WIKI);
    }
  }

  /**
   * Watch/Unwatch Wiki page
   * @param {number} wikiPageId - Wiki page ID
   * @param {boolean} watch - True to watch, false to unwatch
   * @returns {Promise<Object>} - Response data
   */
  async watchWikiPage(wikiPageId, watch = true) {
    try {
      const client = await createAuthenticatedClient();
      const endpoint = watch ? 
        `${API_ENDPOINTS.WIKI}/${wikiPageId}/watch` : 
        `${API_ENDPOINTS.WIKI}/${wikiPageId}/unwatch`;
      
      const response = await client.post(endpoint);
      return response.data;
    } catch (error) {
      logger.error('Failed to watch/unwatch wiki page:', error.message);
      throw describeTaigaError(error, ERROR_MESSAGES.FAILED_TO_WATCH_WIKI);
    }
  }

  /**
   * Create a project
   * @param {Object} projectData - Project fields (name required)
   * @returns {Promise<Object>} - Created project
   */
  async createProject(projectData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.PROJECTS, projectData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create project:', error.message);
      throw describeTaigaError(error, 'Failed to create project in Taiga');
    }
  }

  /**
   * Update a project
   * @param {number} projectId - Project ID
   * @param {Object} updateData - Fields to update
   * @returns {Promise<Object>} - Updated project
   */
  async editProject(projectId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.patch(`${API_ENDPOINTS.PROJECTS}/${projectId}`, updateData);
      return response.data;
    } catch (error) {
      logger.error('Failed to update project:', error.message);
      throw describeTaigaError(error, 'Failed to update project in Taiga');
    }
  }

  /**
   * Get project stats
   * @param {number} projectId - Project ID
   * @returns {Promise<Object>} - Project stats object
   */
  async getProjectStats(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.PROJECTS}/${projectId}/stats`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get project stats:', error.message);
      throw describeTaigaError(error, 'Failed to get project stats from Taiga');
    }
  }

  /**
   * Get the project tag colors map
   * @param {number} projectId - Project ID
   * @returns {Promise<Object>} - Map of tag name to color
   */
  async getProjectTags(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(`${API_ENDPOINTS.PROJECTS}/${projectId}/tags_colors`);
      return response.data;
    } catch (error) {
      logger.error('Failed to get project tags:', error.message);
      throw describeTaigaError(error, 'Failed to get project tags from Taiga');
    }
  }

  /**
   * Create a project tag
   * @param {number} projectId - Project ID
   * @param {Object} tagData - { tag, color }
   * @returns {Promise<void>}
   */
  async createProjectTag(projectId, tagData) {
    try {
      const client = await createAuthenticatedClient();
      await client.post(`${API_ENDPOINTS.PROJECTS}/${projectId}/create_tag`, tagData);
    } catch (error) {
      logger.error('Failed to create project tag:', error.message);
      throw describeTaigaError(error, 'Failed to create project tag in Taiga');
    }
  }

  /**
   * Edit a project tag (rename and/or recolor)
   * @param {number} projectId - Project ID
   * @param {Object} tagData - { from_tag, to_tag, color }
   * @returns {Promise<void>}
   */
  async editProjectTag(projectId, tagData) {
    try {
      const client = await createAuthenticatedClient();
      await client.post(`${API_ENDPOINTS.PROJECTS}/${projectId}/edit_tag`, tagData);
    } catch (error) {
      logger.error('Failed to edit project tag:', error.message);
      throw describeTaigaError(error, 'Failed to edit project tag in Taiga');
    }
  }

  /**
   * Delete a project tag
   * @param {number} projectId - Project ID
   * @param {string} tag - Tag name
   * @returns {Promise<void>}
   */
  async deleteProjectTag(projectId, tag) {
    try {
      const client = await createAuthenticatedClient();
      await client.post(`${API_ENDPOINTS.PROJECTS}/${projectId}/delete_tag`, { tag });
    } catch (error) {
      logger.error('Failed to delete project tag:', error.message);
      throw describeTaigaError(error, 'Failed to delete project tag in Taiga');
    }
  }

  /**
   * Create a membership (add a user to a project).
   * Taiga requires the target user to be a contact of the authenticated user;
   * otherwise it rejects with "The user must be a valid contact".
   * @param {Object} membershipData - { project, role, username }
   * @returns {Promise<Object>} - Created membership
   */
  async createMembership(membershipData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.post(API_ENDPOINTS.MEMBERSHIPS, membershipData);
      return response.data;
    } catch (error) {
      logger.error('Failed to create membership:', error.message);
      throw describeTaigaError(error, 'Failed to create membership');
    }
  }

  /**
   * Edit a membership (change the role)
   * @param {number} membershipId - Membership ID
   * @param {Object} updateData - Fields to update
   * @returns {Promise<Object>} - Updated membership
   */
  async editMembership(membershipId, updateData) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.patch(`${API_ENDPOINTS.MEMBERSHIPS}/${membershipId}`, updateData);
      return response.data;
    } catch (error) {
      logger.error(`Failed to edit membership ${membershipId}:`, error.message);
      throw describeTaigaError(error, 'Failed to edit membership');
    }
  }

  /**
   * Delete a membership (remove a user from a project)
   * @param {number} membershipId - Membership ID
   * @returns {Promise<void>}
   */
  async deleteMembership(membershipId) {
    try {
      const client = await createAuthenticatedClient();
      await client.delete(`${API_ENDPOINTS.MEMBERSHIPS}/${membershipId}`);
    } catch (error) {
      logger.error(`Failed to delete membership ${membershipId}:`, error.message);
      throw describeTaigaError(error, 'Failed to delete membership');
    }
  }

  /**
   * List roles, optionally filtered by project. Project roles are the valid
   * ones for memberships in that project.
   * @param {number} [projectId] - Restrict to the roles of this project
   * @returns {Promise<Array>} - List of roles
   */
  async listRoles(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const params = projectId != null ? { project: projectId } : {};
      const fetchPage = async (pageParams) => {
        return await client.get(API_ENDPOINTS.ROLES, { params: { ...params, ...pageParams } });
      };
      return await fetchAllPaginated(fetchPage);
    } catch (error) {
      logger.error('Failed to list roles:', error.message);
      throw describeTaigaError(error, 'Failed to list roles from Taiga');
    }
  }

  /**
   * List users, optionally filtered by project
   * @param {number} [projectId] - Project ID filter
   * @returns {Promise<Array>} - List of users
   */
  async listUsers(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const baseParams = projectId ? { project: projectId } : {};
      const fetchPage = async (params) => {
        return await client.get(API_ENDPOINTS.USERS, {
          params: {
            ...baseParams,
            ...params
          }
        });
      };
      return await fetchAllPaginated(fetchPage);
    } catch (error) {
      logger.error('Failed to list users:', error.message);
      throw describeTaigaError(error, 'Failed to list users from Taiga');
    }
  }

  /**
   * Get the point definitions of a project (Taiga role-based estimation).
   * Each point has id, name (e.g. "1", "1/2", "?"), value (number or null),
   * and order. The "?" point (value null) means "not estimated".
   * @param {number} projectId - Project ID
   * @returns {Promise<Array>} - List of point definitions
   */
  async getProjectPoints(projectId) {
    try {
      const client = await createAuthenticatedClient();
      const response = await client.get(API_ENDPOINTS.POINTS, {
        params: { project: projectId }
      });
      return response.data;
    } catch (error) {
      logger.error(`Failed to get points for project ${projectId}:`, error.message);
      throw describeTaigaError(error, 'Failed to get story points from Taiga');
    }
  }

  /**
   * Resolve a points spec to the payload accepted by the user story API.
   *
   * Taiga stores estimates per role: points = {roleId: pointId}. total_points
   * is the sum across all computable roles, so the estimate is applied to a
   * single role and every other computable role is reset to the project's
   * "?" (not estimated) point. Without this, stale estimates on other roles
   * would inflate the total.
   *
   * @param {number} projectId - Project ID
   * @param {number|string|null} pointsSpec - Point value (number), point name
   *   (string, e.g. "3" or "1/2"), or null/"?" to clear the estimate
   * @param {Object} [currentPoints] - The story's current points map, used to
   *   keep the estimate on the same role when possible
   * @returns {Promise<Object>} - { points: {roleId: pointId}, pointName, pointValue }
   */
  async resolveStoryPointsPayload(projectId, pointsSpec, currentPoints) {
    const [pointDefs, computableRoles] = await Promise.all([
      this.getProjectPoints(projectId),
      this.listRoles(projectId).then(roles => roles.filter(role => role.computable))
    ]);

    if (computableRoles.length === 0) {
      throw new Error(
        `Project #${projectId} has no role with computable points; story points cannot be estimated there`
      );
    }

    const notEstimated = pointDefs.find(point => point.value == null);
    let target = null;

    if (pointsSpec == null || pointsSpec === '?') {
      target = notEstimated || null;
      if (!target) {
        throw new Error('Project has no "not estimated" (?) point to clear with');
      }
    } else if (typeof pointsSpec === 'number') {
      target = pointDefs.find(point => point.value === pointsSpec);
      if (!target) {
        const names = pointDefs.map(p => p.name).join(', ');
        throw new Error(
          `No point with value ${pointsSpec} in project #${projectId}. Available: ${names}`
        );
      }
    } else {
      const name = String(pointsSpec).toLowerCase();
      target = pointDefs.find(point => String(point.name).toLowerCase() === name);
      if (!target) {
        const numeric = Number(pointsSpec);
        if (!isNaN(numeric)) {
          target = pointDefs.find(point => point.value === numeric);
        }
      }
      if (!target) {
        const names = pointDefs.map(p => p.name).join(', ');
        throw new Error(
          `No point named "${pointsSpec}" in project #${projectId}. Available: ${names}`
        );
      }
    }

    // Keep the estimate on the role that already carries one when possible.
    const existingRoleKeys = Object.keys(currentPoints || {}).map(Number);
    const targetRole =
      computableRoles.find(role => existingRoleKeys.includes(role.id)) || computableRoles[0];

    const points = { [targetRole.id]: target.id };
    if (notEstimated) {
      for (const role of computableRoles) {
        if (role.id !== targetRole.id) {
          points[role.id] = notEstimated.id;
        }
      }
    }

    return { points, pointName: target.name, pointValue: target.value };
  }
}
