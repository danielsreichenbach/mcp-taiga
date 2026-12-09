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
 * Taiga serves issues and user stories on separate endpoints with separate
 * reference number spaces, so lookups try issues first, then user stories.
 * @param {string} issueIdentifier - Issue/user story ID or reference (#123)
 * @param {string} [projectIdentifier] - Project ID or slug (required for reference)
 * @returns {Promise<{ object: Object, kind: 'issue' | 'userStory' }>} - Resolved object and its kind
 */
export async function resolveIssueOrUserStory(issueIdentifier, projectIdentifier) {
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

  // For pure numbers: ambiguous between global ID and per-project ref.
  // When a project is given, prefer the ref lookup: bare numbers copied from
  // the Taiga UI are almost always refs. A global ID fallback is only valid
  // when the object belongs to the given project, otherwise the lookup would
  // silently return an unrelated object from another project.
  if (/^\d+$/.test(issueIdentifier)) {
    if (projectIdentifier) {
      const projectId = await resolveProjectId(projectIdentifier);
      const errors = [];

      // Ref lookups first: issues and user stories have separate ref spaces.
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

      // Global ID fallback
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
        `Issue or user story not found by reference number "#${issueIdentifier}" in project or by ID "${issueIdentifier}". Original errors: ${errors.join(', ')}`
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
 * @param {string} issueIdentifier - Issue/user story ID or reference (#123)
 * @param {string} [projectIdentifier] - Project ID or slug (required for reference)
 * @returns {Promise<Object>} - Resolved issue or user story object
 */
export async function resolveIssue(issueIdentifier, projectIdentifier) {
  const { object } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier);
  return object;
}

/**
 * Find status ID by name
 * @param {Array} statuses - Array of status objects
 * @param {string} statusName - Status name to find
 * @returns {number|undefined} - Status ID or undefined if not found
 */
export function findStatusIdByName(statuses, statusName) {
  if (!statusName) return undefined;
  
  const status = statuses.find(s => 
    s.name.toLowerCase() === statusName.toLowerCase()
  );
  return status?.id;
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