/**
 * Utility functions for Taiga MCP Server
 */

import { TaigaService } from './taigaService.js';
import { STATUS_LABELS } from './constants.js';

const taigaService = new TaigaService();

/**
 * Resolve project identifier to project ID
 * Numeric identifiers are returned as numbers so they compare equal to the
 * `project` field of Taiga objects (strict `!==` checks elsewhere depend on it).
 * @param {string|number} projectIdentifier - Project ID, slug, or name
 * @returns {Promise<number>} - Project ID
 */
export async function resolveProjectId(projectIdentifier) {
  const identifier = String(projectIdentifier ?? '').trim();

  if (identifier === '') {
    throw new Error('Project identifier cannot be empty');
  }

  if (!isNaN(identifier)) {
    return Number(identifier);
  }

  try {
    const project = await taigaService.getProjectBySlug(identifier, { silent: true });
    return project.id;
  } catch (error) {
    const project = await taigaService.getProjectByName(identifier);
    if (project) {
      return project.id;
    }
    throw new Error(`Project not found: ${identifier}`);
  }
}

/**
 * Resolve an issue identifier to a Taiga work item.
 * Taiga serves issues and user stories on separate endpoints, but a ref can
 * belong to either type, so lookups try issues first, then user stories.
 *
 * Taiga addresses work items twice: a per-project ref (the #NNNN shown in
 * the Taiga UI) and a global ID. The two number spaces interleave, so a
 * bare number cannot reveal which one the caller means. Bare numbers
 * therefore mean refs by default; pass idType "id" to address a work item
 * by its global ID. Exactly one number space is queried per call, so a
 * number can never silently resolve to an unrelated work item.
 * @param {string} issueIdentifier - Issue/user story ref (bare or "#123"), or global ID with idType "id"
 * @param {string} [projectIdentifier] - Project ID or slug (required for refs)
 * @param {string} [idType] - "ref" (default) or "id" for bare numbers
 * @returns {Promise<{ object: Object, kind: 'issue' | 'userStory' }>} - Resolved object and its kind
 */
export async function resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType = 'ref') {
  // Handle #-prefixed reference numbers
  if (issueIdentifier.startsWith('#')) {
    if (!projectIdentifier) {
      throw new Error('Project identifier is required when using issue reference number');
    }

    const projectId = await resolveProjectId(projectIdentifier);
    const ref = issueIdentifier.substring(1);

    try {
      return { object: await taigaService.getIssueByRef(ref, projectId), kind: 'issue' };
    } catch (issueError) {
      try {
        return { object: await taigaService.getUserStoryByRef(ref, projectId), kind: 'userStory' };
      } catch (userStoryError) {
        throw new Error(
          `Issue or user story not found by reference number "#${ref}" in project. ` +
          `Original errors: issue ref lookup: ${issueError.message}, user story ref lookup: ${userStoryError.message}`
        );
      }
    }
  }

  // For pure numbers: bare numbers mean refs (the Taiga UI shows refs);
  // idType "id" selects the global ID space. Only one space is queried per
  // call, so a number cannot silently resolve to an unrelated work item.
  if (/^\d+$/.test(issueIdentifier)) {
    if (projectIdentifier) {
      const projectId = await resolveProjectId(projectIdentifier);
      const errors = [];

      if (idType === 'id') {
        // Explicit global ID lookup
        for (const [kind, label, lookup] of [
          ['issue', 'Issue', id => taigaService.getIssue(id)],
          ['userStory', 'User story', id => taigaService.getUserStory(id)]
        ]) {
          try {
            const object = await lookup(issueIdentifier);
            if (object.project !== projectId) {
              throw new Error(
                `${label} ID ${issueIdentifier} belongs to project #${object.project}, not to the requested project #${projectId}`
              );
            }
            return { object, kind };
          } catch (error) {
            errors.push(`${kind} ID lookup: ${error.message}`);
          }
        }

        throw new Error(
          `No issue or user story with global ID "${issueIdentifier}" in project ${projectIdentifier}. Original errors: ${errors.join(', ')}`
        );
      }

      // Default: ref semantics. The ref names one work item, but not its type.
      for (const [kind, lookup] of [
        ['issue', ref => taigaService.getIssueByRef(ref, projectId)],
        ['userStory', ref => taigaService.getUserStoryByRef(ref, projectId)]
      ]) {
        try {
          return { object: await lookup(issueIdentifier), kind };
        } catch (error) {
          errors.push(`${kind} ref lookup: ${error.message}`);
        }
      }

      throw new Error(
        `Issue or user story not found by reference number "#${issueIdentifier}" in project ${projectIdentifier}. ` +
        `If ${issueIdentifier} is a global ID, pass idType "id". Original errors: ${errors.join(', ')}`
      );
    }

    // No project identifier available, can only try IDs
    try {
      return { object: await taigaService.getIssue(issueIdentifier), kind: 'issue' };
    } catch (issueError) {
      try {
        return { object: await taigaService.getUserStory(issueIdentifier), kind: 'userStory' };
      } catch (userStoryError) {
        throw new Error(
          `Issue ID "${issueIdentifier}" not found. If this is a reference number, please provide projectIdentifier or use "#${issueIdentifier}" format. ` +
          `Original errors: issue ID lookup: ${issueError.message}, user story ID lookup: ${userStoryError.message}`
        );
      }
    }
  }

  // For non-numeric strings, treat as direct issue ID
  return { object: await taigaService.getIssue(issueIdentifier), kind: 'issue' };
}

/**
 * Resolve issue identifier to issue object. User story references and IDs
 * resolve as well; use resolveIssueOrUserStory when the kind matters.
 * @param {string} issueIdentifier - Issue/user story ref (bare or "#123"), or global ID with idType "id"
 * @param {string} [projectIdentifier] - Project ID or slug (required for refs)
 * @param {string} [idType] - "ref" (default) or "id" for bare numbers
 * @returns {Promise<Object>} - Resolved issue or user story object
 */
export async function resolveIssue(issueIdentifier, projectIdentifier, idType = 'ref') {
  const { object } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
  return object;
}

/**
 * Resolve a user story identifier to a Taiga user story.
 * A bare number can name the per-project ref or the global ID, exactly as
 * for issues. Bare numbers mean refs by default; pass idType "id" to
 * address the global ID space. Exactly one number space is queried per
 * call, so a number can never silently resolve to an unrelated story.
 * @param {string} userStoryIdentifier - User story ref (bare or "#123"), or global ID with idType "id"
 * @param {string} [projectIdentifier] - Project ID or slug (required for refs)
 * @param {string} [idType] - "ref" (default) or "id" for bare numbers
 * @returns {Promise<Object>} - Resolved user story
 */
export async function resolveUserStory(userStoryIdentifier, projectIdentifier, idType = 'ref') {
  // "#ref" always means the per-project ref space.
  if (userStoryIdentifier.startsWith('#')) {
    if (!projectIdentifier) {
      throw new Error('Project identifier is required when using a user story reference number');
    }

    const projectId = await resolveProjectId(projectIdentifier);
    const ref = userStoryIdentifier.substring(1);
    return taigaService.getUserStoryByRef(ref, projectId);
  }

  if (/^\d+$/.test(userStoryIdentifier)) {
    if (projectIdentifier) {
      const projectId = await resolveProjectId(projectIdentifier);

      if (idType === 'id') {
        // Explicit global ID lookup, verified against the given project.
        const story = await taigaService.getUserStory(userStoryIdentifier);
        if (story.project !== projectId) {
          throw new Error(
            `User story ID ${userStoryIdentifier} belongs to project #${story.project}, not to the requested project #${projectId}`
          );
        }
        return story;
      }

      // Default: ref semantics, as shown in the Taiga UI.
      try {
        return await taigaService.getUserStoryByRef(userStoryIdentifier, projectId);
      } catch (error) {
        throw new Error(
          `User story not found by reference number "#${userStoryIdentifier}" in project ${projectIdentifier}. ` +
          `If ${userStoryIdentifier} is a global ID, pass idType "id". Original error: ${error.message}`
        );
      }
    }

    // No project identifier available, can only try the global ID space.
    try {
      return await taigaService.getUserStory(userStoryIdentifier);
    } catch (error) {
      throw new Error(
        `User story ID "${userStoryIdentifier}" not found. If this is a reference number, provide projectIdentifier or use "#${userStoryIdentifier}" format. Original error: ${error.message}`
      );
    }
  }

  // For non-numeric strings, pass the identifier to the ID endpoint.
  return taigaService.getUserStory(userStoryIdentifier);
}

/**
 * Resolve a task identifier to a Taiga task.
 * A bare number can name the per-project ref or the global ID, exactly as
 * for issues and user stories. Bare numbers mean refs by default; pass
 * idType "id" to address the global ID space. Exactly one number space is
 * queried per call, so a number can never silently resolve to an unrelated
 * task.
 * @param {string} taskIdentifier - Task ref (bare or "#123"), or global ID with idType "id"
 * @param {string} [projectIdentifier] - Project ID or slug (required for refs)
 * @param {string} [idType] - "ref" (default) or "id" for bare numbers
 * @returns {Promise<Object>} - Resolved task
 */
export async function resolveTask(taskIdentifier, projectIdentifier, idType = 'ref') {
  // "#ref" always means the per-project ref space.
  if (String(taskIdentifier).startsWith('#')) {
    if (!projectIdentifier) {
      throw new Error('Project identifier is required when using a task reference number');
    }

    const projectId = await resolveProjectId(projectIdentifier);
    const ref = String(taskIdentifier).substring(1);
    return taigaService.getTaskByRef(ref, projectId);
  }

  if (/^\d+$/.test(String(taskIdentifier))) {
    if (projectIdentifier) {
      const projectId = await resolveProjectId(projectIdentifier);

      if (idType === 'id') {
        // Explicit global ID lookup, verified against the given project.
        const task = await taigaService.getTask(taskIdentifier);
        if (task.project !== projectId) {
          throw new Error(
            `Task ID ${taskIdentifier} belongs to project #${task.project}, not to the requested project #${projectId}`
          );
        }
        return task;
      }

      // Default: ref semantics, as shown in the Taiga UI.
      try {
        return await taigaService.getTaskByRef(taskIdentifier, projectId);
      } catch (error) {
        throw new Error(
          `Task not found by reference number "#${taskIdentifier}" in project ${projectIdentifier}. ` +
          `If ${taskIdentifier} is a global ID, pass idType "id". Original error: ${error.message}`
        );
      }
    }

    // No project identifier available, can only try the global ID space.
    try {
      return await taigaService.getTask(taskIdentifier);
    } catch (error) {
      throw new Error(
        `Task ID "${taskIdentifier}" not found. If this is a reference number, provide projectIdentifier or use "#${taskIdentifier}" format. Original error: ${error.message}`
      );
    }
  }

  // For non-numeric strings, pass the identifier to the ID endpoint.
  return taigaService.getTask(taskIdentifier);
}

/**
 * Find ID by name in a collection
 * @param {Array} collection - Array of objects with name property
 * @param {string} name - Name to find
 * @returns {number|undefined} - ID or undefined if not found
 */
export function findIdByName(collection, name) {
  if (!name) return undefined;
  
  const item = collection.find(item => 
    item.name.toLowerCase() === name.toLowerCase()
  );
  return item?.id;
}

/**
 * Format date for display
 * @param {string} dateString - ISO date string
 * @returns {string} - Formatted date or 'Not set'
 */
export function formatDate(dateString) {
  if (!dateString) return 'Not set';
  return new Date(dateString).toLocaleDateString();
}

/**
 * Format datetime for display
 * @param {string} dateString - ISO date string
 * @returns {string} - Formatted datetime
 */
export function formatDateTime(dateString) {
  if (!dateString) return 'Not set';
  return new Date(dateString).toLocaleString();
}

/**
 * Calculate completion percentage
 * @param {number} completed - Completed items
 * @param {number} total - Total items
 * @returns {number} - Percentage (0-100)
 */
export function calculateCompletionPercentage(completed, total) {
  if (!total || total === 0) return 0;
  return Math.round((completed / total) * 100);
}

/**
 * Create MCP error response
 * @param {string} message - Error message
 * @returns {Object} - MCP error response
 */
export function createErrorResponse(message) {
  return {
    content: [
      {
        type: 'text',
        text: `❌ Error: ${message}`,
      },
    ],
    isError: true,
  };
}

/**
 * Create MCP success response
 * @param {string} text - Response text
 * @returns {Object} - MCP success response
 */
export function createSuccessResponse(text) {
  return {
    content: [
      {
        type: 'text',
        text,
      },
    ],
  };
}

/**
 * Get status label (Active/Closed)
 * @param {boolean} closed - Whether item is closed
 * @returns {string} - Status label
 */
export function getStatusLabel(closed) {
  return closed ? STATUS_LABELS.CLOSED : STATUS_LABELS.ACTIVE;
}

/**
 * Get safe value or default
 * @param {any} value - Value to check
 * @param {string} defaultValue - Default value if null/undefined
 * @returns {string} - Safe value
 */
export function getSafeValue(value, defaultValue = STATUS_LABELS.UNKNOWN) {
  return value || defaultValue;
}

/**
 * Display name of a user carried in a Taiga `*_extra_info` object.
 * Taiga provides `full_name_display` and `username` there — not `full_name`.
 * @param {Object} extraInfo - assigned_to_extra_info / owner_extra_info object
 * @returns {string|null} - Best available name, or null when nothing is set
 */
export function formatUserName(extraInfo) {
  return extraInfo?.full_name_display || extraInfo?.full_name || extraInfo?.username || null;
}

/**
 * Format a tags list for display.
 * Taiga may return tags as strings or as [name, color] pairs.
 * @param {Array} tags - Array of tags
 * @returns {string} - Comma-separated tag names
 */
export function formatTags(tags) {
  if (!tags || tags.length === 0) return '';
  return tags.map(tag => Array.isArray(tag) ? tag[0] : tag).join(', ');
}

/**
 * Build id -> name maps for issue metadata (priorities, severities, types,
 * statuses, milestones). Taiga LIST endpoints return raw IDs without the
 * *_extra_info decorations that GET endpoints provide, so list views need
 * these maps to show names instead of bare numbers.
 * @param {number} projectId - Project ID
 * @returns {Promise<Object>} - Maps keyed by metadata id
 */
export async function getIssueMetadataMaps(projectId) {
  const toMap = list =>
    Object.fromEntries((list || []).map(item => [item.id, item.name]));

  const [filters, milestones] = await Promise.all([
    taigaService.getIssueFiltersData(projectId).catch(() => ({})),
    taigaService.listMilestones(projectId).catch(() => [])
  ]);

  return {
    priority: toMap(filters.priorities),
    severity: toMap(filters.severities),
    type: toMap(filters.types),
    status: toMap(filters.statuses),
    milestone: toMap(milestones)
  };
}

/**
 * Resolve a display name for an issue field.
 * Prefers the *_extra_info decoration, then the metadata map, then the raw id.
 */
function issueFieldName(extraInfo, metaMap, rawId) {
  const fromExtra = extraInfo?.name;
  if (fromExtra) return fromExtra;
  const fromMap = metaMap?.[rawId];
  if (fromMap) return fromMap;
  return rawId != null ? `ID ${rawId}` : STATUS_LABELS.UNKNOWN;
}

/**
 * Resolve display names for an issue's fields.
 * Taiga issue responses (GET, LIST, PATCH) carry raw IDs for priority,
 * severity, type, and milestone — only status, assignee, and owner come with
 * *_extra_info decorations. Pass the maps from getIssueMetadataMaps() to
 * render names instead of bare numbers.
 * @param {Object} issue - Issue object
 * @param {Object} [meta] - Maps from getIssueMetadataMaps()
 * @returns {Object} - Display names: status, priority, severity, type, milestone
 */
export function issueDisplayNames(issue, meta = {}) {
  return {
    status: issueFieldName(issue.status_extra_info, meta.status, issue.status),
    priority: issueFieldName(issue.priority_extra_info, meta.priority, issue.priority),
    severity: issueFieldName(issue.severity_extra_info, meta.severity, issue.severity),
    type: issueFieldName(issue.type_extra_info, meta.type, issue.type),
    milestone: issue.milestone != null
      ? issueFieldName(issue.milestone_extra_info, meta.milestone, issue.milestone)
      : STATUS_LABELS.NO_SPRINT
  };
}

/**
 * Format project list for display
 * @param {Array} projects - Array of project objects
 * @returns {string} - Formatted project list
 */
export function formatProjectList(projects) {
  return projects.map(p => `- ${p.name} (ID: ${p.id}, Slug: ${p.slug})`).join('\n');
}

/**
 * Format user story list for display
 * @param {Array} userStories - Array of user story objects
 * @param {Object} [meta] - Optional id -> name maps (status, milestone)
 * @returns {string} - Formatted user story list
 */
export function formatUserStoryList(userStories, meta = {}) {
  return userStories.map(us => {
    const sprint = us.milestone != null
      ? `, Sprint: ${us.milestone_name || `ID ${us.milestone}`}`
      : '';
    return `- #${us.ref} (ID: ${us.id}): ${us.subject} (Status: ${issueFieldName(us.status_extra_info, meta.status, us.status)}${sprint})`;
  }).join('\n');
}

/**
 * Format issue list for display
 * @param {Array} issues - Array of issue objects
 * @param {Object} [meta] - Optional id -> name maps (status, priority, type, milestone)
 * @returns {string} - Formatted issue list
 */
export function formatIssueList(issues, meta = {}) {
  return issues.map(issue => `- #${issue.ref} (ID: ${issue.id}): ${issue.subject}
  Status: ${issueFieldName(issue.status_extra_info, meta.status, issue.status)}
  Priority: ${issueFieldName(issue.priority_extra_info, meta.priority, issue.priority)}
  Type: ${issueFieldName(issue.type_extra_info, meta.type, issue.type)}
  Sprint: ${issue.milestone != null ? issueFieldName(issue.milestone_extra_info, meta.milestone, issue.milestone) : STATUS_LABELS.NO_SPRINT}
  Assigned: ${getSafeValue(formatUserName(issue.assigned_to_extra_info), STATUS_LABELS.UNASSIGNED)}`).join('\n\n');
}

/**
 * Format sprint list for display
 * @param {Array} sprints - Array of sprint objects
 * @returns {string} - Formatted sprint list
 */
export function formatSprintList(sprints) {
  return sprints.map(sprint => {
    const startDate = formatDate(sprint.estimated_start);
    const endDate = formatDate(sprint.estimated_finish);
    const status = getStatusLabel(sprint.closed);
    return `- ${sprint.name} (ID: ${sprint.id})
  Status: ${status}
  Duration: ${startDate} ~ ${endDate}`;
  }).join('\n\n');
}

/**
 * Format sprint issues for display
 * @param {Array} issues - Array of issue objects
 * @returns {string} - Formatted issue list for sprint
 */
export function formatSprintIssues(issues) {
  return issues.map(issue => `🔸 #${issue.ref}: ${issue.subject}
   Status: ${getSafeValue(issue.status_extra_info?.name)}
   Priority: ${getSafeValue(issue.priority_extra_info?.name)}
   Assigned: ${getSafeValue(formatUserName(issue.assigned_to_extra_info), STATUS_LABELS.UNASSIGNED)}`).join('\n\n');
}