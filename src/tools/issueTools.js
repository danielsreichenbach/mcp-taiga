/**
 * Issue-related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { RESPONSE_TEMPLATES, SUCCESS_MESSAGES, STATUS_LABELS } from '../constants.js';
import { 
  resolveProjectId,
  resolveIssueOrUserStory,
  findIdByName,
  formatIssueList,
  formatDateTime,
  getSafeValue,
  formatUserName,
  formatTags,
  getIssueMetadataMaps,
  issueDisplayNames,
  createErrorResponse,
  createSuccessResponse
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Update an issue or user story through the endpoint that matches its kind.
 * Taiga serves both types on separate endpoints with separate ID spaces.
 */
async function updateWorkItem(kind, id, updateData) {
  if (kind === 'userStory') {
    return taigaService.updateUserStory(id, updateData);
  }
  return taigaService.updateIssue(id, updateData);
}

/**
 * Tool to list issues in a project
 */
export const listIssuesTool = {
  name: 'listIssues',
  description: 'List all issues of a project with their reference number, global ID, subject, status, priority, type, sprint, and assignee. Use the ref number (or "#ref") with projectIdentifier for getIssue, updateIssueStatus, editIssue, and deleteIssue; pass idType "id" to address an issue by its global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
  },
  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const [issues, meta] = await Promise.all([
        taigaService.listIssues(projectId),
        getIssueMetadataMaps(projectId)
      ]);

      if (issues.length === 0) {
        return createSuccessResponse(RESPONSE_TEMPLATES.NO_ISSUES);
      }

      const issuesText = `Issues in Project:\n\n${formatIssueList(issues, meta)}`;
      return createSuccessResponse(issuesText);
    } catch (error) {
      return createErrorResponse(`Failed to list issues: ${error.message}`);
    }
  }
};

/**
 * Tool to update the status of an issue
 */
export const updateIssueStatusTool = {
  name: 'updateIssueStatus',
  description: 'Change the status of an issue or user story by status name (e.g. "New", "In progress", "Closed"). issueIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. Use listIssueStatuses or listUserStoryStatuses for valid names.',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    status: z.string().describe('Name of the target status (e.g., "In Progress", "Done")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ issueIdentifier, status, projectIdentifier, idType }) => {
    try {
      const { object: issue, kind } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
      const projectId = issue.project; // Get project ID from the resolved issue

      // User stories have their own status set (New, Ready, In progress, Done)
      const statuses = kind === 'userStory'
        ? await taigaService.getUserStoryStatuses(projectId)
        : await taigaService.getIssueStatuses(projectId);
      const statusId = findIdByName(statuses, status);

      if (!statusId) {
        const availableStatuses = statuses.map(s => `- ${s.name} (ID: ${s.id})`).join('\n');
        return createErrorResponse(
          `Invalid status name: "${status}". Available statuses for project "${issue.project_extra_info?.name}":\n${availableStatuses}`
        );
      }

      const meta = await getIssueMetadataMaps(projectId);
      const updatedIssue = await updateWorkItem(kind, issue.id, { status: statusId });
      const names = issueDisplayNames(updatedIssue, meta);
      const kindLabel = kind === 'userStory' ? 'user story' : 'issue';

      const successMessage = `Successfully updated status for ${kindLabel} #${updatedIssue.ref} to "${names.status}".

Issue Details:
- Subject: ${updatedIssue.subject}
- Project: ${getSafeValue(updatedIssue.project_extra_info?.name)}
- New Status: ${names.status}
- Assigned to: ${getSafeValue(formatUserName(updatedIssue.assigned_to_extra_info), STATUS_LABELS.UNASSIGNED)}
- Sprint: ${names.milestone}`;

      return createSuccessResponse(successMessage);
    } catch (error) {
      return createErrorResponse(`Failed to update issue status: ${error.message}`);
    }
  }
};

/**
 * Tool to get single issue details
 */
export const getIssueTool = {
  name: 'getIssue',
  description: 'Get full details of one issue: status, priority, severity, type, sprint, assignee, description, and tags. Accepts the per-project ref number (default), "#ref", or a global ID with idType "id" (with projectIdentifier).',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ issueIdentifier, projectIdentifier, idType }) => {
    try {
      const { object: issue } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
      const meta = await getIssueMetadataMaps(issue.project);
      const names = issueDisplayNames(issue, meta);

      const issueDetails = `Issue Details: #${issue.ref} - ${issue.subject}

📋 Basic Information:
- ID: ${issue.id}
- Project: ${getSafeValue(issue.project_extra_info?.name)}
- Status: ${names.status}
- Priority: ${names.priority}
- Severity: ${names.severity}
- Type: ${names.type}

🎯 Assignment:
- Assigned to: ${getSafeValue(formatUserName(issue.assigned_to_extra_info), STATUS_LABELS.UNASSIGNED)}
- Sprint: ${names.milestone}

📅 Timeline:
- Created: ${formatDateTime(issue.created_date)}
- Modified: ${formatDateTime(issue.modified_date)}

📝 Description:
${getSafeValue(issue.description, STATUS_LABELS.NO_DESCRIPTION)}

🏷️ Tags: ${getSafeValue(formatTags(issue.tags), STATUS_LABELS.NO_TAGS)}`;

      return createSuccessResponse(issueDetails);
    } catch (error) {
      return createErrorResponse(`Failed to get issue details: ${error.message}`);
    }
  }
};

/**
 * Tool to create a new issue
 */
export const createIssueTool = {
  name: 'createIssue',
  description: 'Create an issue in a project. projectIdentifier is the project ID or slug (see listProjects). status/priority/severity/type are names, resolved against the project\'s values (see listIssueStatuses, listIssuePriorities, listIssueSeverities, listIssueTypes); an unknown name is rejected instead of silently using the default. Returns the new issue with its reference number and global ID.',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug'),
    subject: z.string().describe('Issue title/subject'),
    description: z.string().optional().describe('Issue description'),
    status: z.string().optional().describe('Status name (e.g., "New", "In progress")'),
    priority: z.string().optional().describe('Priority name (e.g., "Low", "Normal", "High")'),
    severity: z.string().optional().describe('Severity name (e.g., "Minor", "Critical")'),
    type: z.string().optional().describe('Issue type name (e.g., "Bug", "Enhancement")'),
    tags: z.array(z.string()).optional().describe('Array of tags'),
  },
  handler: async ({ projectIdentifier, subject, description, status, priority, severity, type, tags }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);

      // Resolve names to IDs; reject unknown names instead of falling back
      // silently to the project defaults.
      const resolveName = async (kind, name, fetcher) => {
        if (!name) return undefined;
        const items = await fetcher();
        const id = findIdByName(items, name);
        if (id === undefined) {
          const available = items.map(item => item.name).join(', ');
          throw new Error(`Invalid ${kind} "${name}". Available ${kind} values: ${available}`);
        }
        return id;
      };

      const statusId = await resolveName('status', status, () => taigaService.getIssueStatuses(projectId));
      const priorityId = await resolveName('priority', priority, () => taigaService.getIssuePriorities(projectId));
      const severityId = await resolveName('severity', severity, () => taigaService.getIssueSeverities(projectId));
      const typeId = await resolveName('type', type, () => taigaService.getIssueTypes(projectId));

      // Create the issue
      const issueData = {
        project: projectId,
        subject,
        description,
        status: statusId,
        priority: priorityId,
        severity: severityId,
        type: typeId,
        tags,
      };

      const createdIssue = await taigaService.createIssue(issueData);
      const meta = await getIssueMetadataMaps(projectId);
      const names = issueDisplayNames(createdIssue, meta);

      const creationDetails = `${SUCCESS_MESSAGES.ISSUE_CREATED}

Subject: ${createdIssue.subject}
Reference: #${createdIssue.ref}
Global ID: ${createdIssue.id}
Status: ${names.status}
Priority: ${names.priority}
Severity: ${names.severity}
Type: ${names.type}
Project: ${getSafeValue(createdIssue.project_extra_info?.name)}`;

      return createSuccessResponse(creationDetails);
    } catch (error) {
      return createErrorResponse(`Failed to create issue: ${error.message}`);
    }
  }
};

/**
 * Tool to add issue to a sprint (milestone)
 */
export const addIssueToSprintTool = {
  name: 'addIssueToSprint',
  description: 'Move an issue or user story into a sprint (milestone), or remove it. issueIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. sprintIdentifier is a sprint name or ID from listMilestones; pass "remove" or "none" to take it out of its sprint.',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    sprintIdentifier: z.string().describe('Sprint name or ID (or "remove"/"none" to remove from sprint)'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ issueIdentifier, sprintIdentifier, projectIdentifier, idType }) => {
    try {
      // Resolve the issue first
      const { object: issue, kind } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
      
      let milestoneId = null;
      let sprintName = null;
      
      // Handle sprint removal
      if (sprintIdentifier.toLowerCase() === 'remove' || sprintIdentifier.toLowerCase() === 'none') {
        milestoneId = null;
      } else {
        // Get project ID for sprint lookup
        const projectId = issue.project || (projectIdentifier ? await resolveProjectId(projectIdentifier) : null);
        if (!projectId) {
          return createErrorResponse('Could not determine project ID for sprint lookup');
        }
        
        // Try to find sprint by ID first, then by name
        let sprint = null;
        
        // If it's a number, try to get sprint by ID
        if (!isNaN(sprintIdentifier)) {
          try {
            sprint = await taigaService.getMilestone(sprintIdentifier);
          } catch (error) {
            // If getting by ID fails, we'll try by name below
          }
        }
        
        // If not found by ID or not a number, search by name
        if (!sprint) {
          const sprints = await taigaService.listMilestones(projectId);
          sprint = sprints.find(s => 
            s.name === sprintIdentifier || 
            s.name.toLowerCase() === sprintIdentifier.toLowerCase()
          );
        }
        
        if (!sprint) {
          const sprints = await taigaService.listMilestones(projectId);
          const availableSprints = sprints.map(s => 
            `- ${s.name} (ID: ${s.id})`
          ).join('\n');
          
          return createErrorResponse(
            `Sprint "${sprintIdentifier}" not found in project. Available sprints:\n${availableSprints}`
          );
        }
        
        milestoneId = sprint.id;
        sprintName = sprint.name;
      }
      
      // Update the issue with the new milestone
      const updateData = {
        milestone: milestoneId
      };
      
      const updatedIssue = await updateWorkItem(kind, issue.id, updateData);
      
      // PATCH responses carry the milestone ID only; use the resolved name.
      const sprintDetails = `${SUCCESS_MESSAGES.ISSUE_CREATED.replace('created', 'sprint assignment updated')}

Issue: #${updatedIssue.ref} - ${updatedIssue.subject}
Sprint: ${milestoneId ? (sprintName || `ID ${milestoneId}`) : 'Removed from sprint'}
Project: ${getSafeValue(updatedIssue.project_extra_info?.name)}`;

      return createSuccessResponse(sprintDetails);
    } catch (error) {
      return createErrorResponse(`Failed to add issue to sprint: ${error.message}`);
    }
  }
};

/**
 * Tool to assign issue to a user
 */
export const assignIssueTool = {
  name: 'assignIssue',
  description: 'Assign an issue or user story to a project member by full name, email, or user ID, or unassign it ("unassign"/"none"). issueIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. Use listProjectMembers for valid assignees.',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    assignee: z.string().describe('Username or user ID to assign the issue to (or "unassign" to remove assignment)'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID'),
  },
  handler: async ({ issueIdentifier, assignee, projectIdentifier, idType }) => {
    try {
      // Resolve the issue first
      const { object: issue, kind } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
      
      let assignedToId = null;
      
      // Handle unassignment
      if (assignee.toLowerCase() === 'unassign' || assignee.toLowerCase() === 'none') {
        assignedToId = null;
      } else {
        // Get project members to find the assignee
        const projectId = issue.project || (projectIdentifier ? await resolveProjectId(projectIdentifier) : null);
        if (!projectId) {
          return createErrorResponse('Could not determine project ID for member lookup');
        }
        
        const members = await taigaService.getProjectMembers(projectId);
        
        // Try to find user by full name, email, or user ID
        const member = members.find(m => 
          m.full_name === assignee || 
          m.user === parseInt(assignee) ||
          m.email === assignee ||
          m.user_email === assignee ||
          m.full_name?.toLowerCase() === assignee.toLowerCase()
        );
        
        if (!member) {
          const availableMembers = members.map(m => 
            `- ${m.full_name} (${m.user_email || m.email}) - ID: ${m.user}`
          ).join('\n');
          
          return createErrorResponse(
            `User "${assignee}" not found in project. Available members:\n${availableMembers}`
          );
        }
        
        assignedToId = member.user;
      }
      
      // Update the issue
      const updateData = {
        assigned_to: assignedToId
      };
      
      const updatedIssue = await updateWorkItem(kind, issue.id, updateData);
      
      const assignmentDetails = `${SUCCESS_MESSAGES.ISSUE_CREATED.replace('created', 'assignment updated')}

Issue: #${updatedIssue.ref} - ${updatedIssue.subject}
Assigned to: ${assignedToId ? 
  (formatUserName(updatedIssue.assigned_to_extra_info) || 'Unknown user') : 
  'Unassigned'
}
Project: ${getSafeValue(updatedIssue.project_extra_info?.name)}`;

      return createSuccessResponse(assignmentDetails);
    } catch (error) {
      return createErrorResponse(`Failed to assign issue: ${error.message}`);
    }
  }
};
/**
 * Edit issue tool
 * Updates an issue's subject, description, tags, or assignee
 */
export const editIssueTool = {
  name: 'editIssue',
  description: 'Update an issue or user story subject, description, tags, or assignee. issueIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID. Only provided fields are changed; tags replaces the whole tag list; assignee accepts "unassign" to clear it.',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    subject: z.string().optional().describe('New subject'),
    description: z.string().optional().describe('New description'),
    tags: z.array(z.string()).optional().describe('New tags (replaces the existing tag list)'),
    assignee: z.string().optional().describe('Username, email, or user ID of the new assignee (or "unassign" to remove the assignee)'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID')
  },

  handler: async ({ issueIdentifier, subject, description, tags, assignee, projectIdentifier, idType }) => {
    try {
      const { object: issue, kind } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);

      const updateData = {};
      if (subject !== undefined) updateData.subject = subject;
      if (description !== undefined) updateData.description = description;
      if (tags !== undefined) updateData.tags = tags;

      if (assignee !== undefined) {
        let assignedToId = null;

        if (assignee.toLowerCase() === 'unassign' || assignee.toLowerCase() === 'none') {
          assignedToId = null;
        } else {
          const projectId = issue.project || (projectIdentifier ? await resolveProjectId(projectIdentifier) : null);
          if (!projectId) {
            return createErrorResponse('Could not determine project ID for member lookup');
          }

          const members = await taigaService.getProjectMembers(projectId);
          const member = members.find(m =>
            m.full_name === assignee ||
            m.user === parseInt(assignee) ||
            m.email === assignee ||
            m.user_email === assignee ||
            m.full_name?.toLowerCase() === assignee.toLowerCase()
          );

          if (!member) {
            const availableMembers = members.map(m =>
              `- ${m.full_name} (${m.user_email || m.email}) - ID: ${m.user}`
            ).join('\n');
            return createErrorResponse(`User "${assignee}" not found in project. Available members:\n${availableMembers}`);
          }

          assignedToId = member.user;
        }

        updateData.assigned_to = assignedToId;
      }

      if (Object.keys(updateData).length === 0) {
        return createErrorResponse('No update fields provided. Provide subject, description, tags, or assignee.');
      }

      const meta = await getIssueMetadataMaps(issue.project);
      const updatedIssue = await updateWorkItem(kind, issue.id, updateData);
      const names = issueDisplayNames(updatedIssue, meta);

      const updateDetails = `Issue updated successfully

Issue: #${updatedIssue.ref} - ${updatedIssue.subject}
Status: ${names.status}
Assigned to: ${updatedIssue.assigned_to ? (formatUserName(updatedIssue.assigned_to_extra_info) || 'Unknown user') : 'Unassigned'}
Tags: ${formatTags(updatedIssue.tags) || 'None'}`;

      return createSuccessResponse(updateDetails);
    } catch (error) {
      return createErrorResponse(`Failed to edit issue: ${error.message}`);
    }
  }
};

/**
 * Delete issue tool
 * Permanently deletes an issue
 */
export const deleteIssueTool = {
  name: 'deleteIssue',
  description: 'Permanently delete an issue or user story. This action cannot be undone. issueIdentifier is the per-project ref number (default) or "#ref" with projectIdentifier; pass idType "id" for a global ID.',
  schema: {
    issueIdentifier: z.string().describe('Issue or user story ref number (default), "#ref", or global ID with idType "id" (e.g., "1516", "#1516")'),
    projectIdentifier: z.string().optional().describe('Project ID or slug (required if using reference number)'),
    idType: z.enum(['ref', 'id']).optional().describe('For bare numbers: "ref" (default) reads issueIdentifier as the per-project ref number, "id" reads it as the global ID')
  },

  handler: async ({ issueIdentifier, projectIdentifier, idType }) => {
    try {
      const { object: issue, kind } = await resolveIssueOrUserStory(issueIdentifier, projectIdentifier, idType);
      if (kind === 'userStory') {
        await taigaService.deleteUserStory(issue.id);
      } else {
        await taigaService.deleteIssue(issue.id);
      }

      return createSuccessResponse(`Issue deleted successfully

Issue: #${issue.ref} - ${issue.subject}
Project: ${getSafeValue(issue.project_extra_info?.name)}`);
    } catch (error) {
      return createErrorResponse(`Failed to delete issue: ${error.message}`);
    }
  }
};

/**
 * Format a metadata list (statuses, types, priorities, severities)
 */
function formatMetadataList(items, kind, projectId) {
  if (!items || items.length === 0) {
    return createErrorResponse(`No ${kind} found for project #${projectId}`);
  }
  const list = items.map(item => `- ${item.name} (ID: ${item.id})`).join('\n');
  return createSuccessResponse(`${kind} in project #${projectId}:\n\n${list}`);
}

/**
 * List issue statuses tool
 */
export const listIssueStatusesTool = {
  name: 'listIssueStatuses',
  description: 'List the issue statuses available in a project, with their IDs. Status names are what createIssue/updateIssueStatus expect (e.g. "New", "In progress", "Closed"). projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const statuses = await taigaService.getIssueStatuses(projectId);
      return formatMetadataList(statuses, 'Issue statuses', projectId);
    } catch (error) {
      return createErrorResponse(`Failed to list issue statuses: ${error.message}`);
    }
  }
};

/**
 * List issue types tool
 */
export const listIssueTypesTool = {
  name: 'listIssueTypes',
  description: 'List the issue types available in a project (e.g. Bug, Question, Enhancement), with their IDs. Type names are what createIssue expects. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const types = await taigaService.getIssueTypes(projectId);
      return formatMetadataList(types, 'Issue types', projectId);
    } catch (error) {
      return createErrorResponse(`Failed to list issue types: ${error.message}`);
    }
  }
};

/**
 * List issue priorities tool
 */
export const listIssuePrioritiesTool = {
  name: 'listIssuePriorities',
  description: 'List the issue priorities available in a project (e.g. Low, Normal, High), with their IDs. Priority names are what createIssue expects. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const priorities = await taigaService.getIssuePriorities(projectId);
      return formatMetadataList(priorities, 'Issue priorities', projectId);
    } catch (error) {
      return createErrorResponse(`Failed to list issue priorities: ${error.message}`);
    }
  }
};

/**
 * List issue severities tool
 */
export const listIssueSeveritiesTool = {
  name: 'listIssueSeverities',
  description: 'List the issue severities available in a project (e.g. Wishlist, Minor, Normal, Important, Critical), with their IDs. Severity names are what createIssue expects. projectIdentifier is the project ID or slug (see listProjects).',
  schema: {
    projectIdentifier: z.string().describe('Project ID or slug')
  },

  handler: async ({ projectIdentifier }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const severities = await taigaService.getIssueSeverities(projectId);
      return formatMetadataList(severities, 'Issue severities', projectId);
    } catch (error) {
      return createErrorResponse(`Failed to list issue severities: ${error.message}`);
    }
  }
};