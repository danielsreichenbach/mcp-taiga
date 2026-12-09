/**
 * Static MCP resources describing the Taiga data types.
 *
 * The field shapes and relationships documented here were verified against
 * the live Taiga 6 API. Agents can read these resources to understand the
 * data model before calling tools.
 */

const BASE_URI = 'taiga://data-types';

/**
 * Resource definitions. Each entry becomes one MCP resource.
 */
export const dataTypeResources = [
  {
    name: 'data-types-index',
    uri: BASE_URI,
    title: 'Taiga data types',
    description: 'Index of the Taiga data type resources',
    text: `# Taiga data types

This server exposes one resource per Taiga data type. Each resource
documents the fields, relationships, and tools for that type.

## Identity model

- Every object has a global **id**. Use global IDs with get/update/delete
  tools.
- Projects also number their items with a per-project **ref** (e.g. #1,
  #2). All work-item types share one ref counter per project. Issue tools
  accept "#ref" together with a projectIdentifier, or a bare number
  (resolved as ref first, then as global ID).

## Types

- taiga://data-types/project
- taiga://data-types/user-story
- taiga://data-types/issue
- taiga://data-types/task
- taiga://data-types/epic
- taiga://data-types/sprint
- taiga://data-types/wiki-page
- taiga://data-types/tag
- taiga://data-types/membership
- taiga://data-types/comment
- taiga://data-types/attachment
- taiga://data-types/points`
  },
  {
    name: 'data-type-project',
    uri: `${BASE_URI}/project`,
    title: 'Taiga project',
    description: 'Fields and relationships of a Taiga project',
    text: `# Project

A project is the container for all other objects.

## Fields

- id: global project ID. Accepted as projectIdentifier by the project-scoped
  tools that take projectIdentifier.
- name, slug, description
- owner: user ID of the project owner
- is_private: boolean
- total_memberships: number of members
- Module flags (booleans): is_issues_activated, is_kanban_activated,
  is_backlog_activated, is_wiki_activated, is_epics_activated

## Notes

- Taiga ignores module flags during creation and applies the creation
  template defaults instead. This server applies them with a follow-up
  PATCH in createProject, so the flags take effect.
- Project stats (getProjectStats) report points as plain numbers plus
  per-role maps (defined_points_per_role and similar).

## Tools

listProjects, getProject, createProject, editProject, getProjectStats,
listProjectMembers`
  },
  {
    name: 'data-type-user-story',
    uri: `${BASE_URI}/user-story`,
    title: 'Taiga user story',
    description: 'Fields and relationships of a Taiga user story',
    text: `# User story

User stories live in a project backlog and carry the story point estimate.

## Fields

- id: global ID. Use it with getUserStory, updateUserStory, and
  deleteUserStory.
- ref: per-project reference number (display only)
- project: project ID
- subject, description
- status: user story status (New, Ready, In progress, Ready for test,
  Done, Archived; names depend on the project)
- assigned_to: user ID
- milestone: sprint ID (null when not in a sprint)
- epics: array of linked epics (see taiga://data-types/epic)
- points: estimate map {roleId: pointId} (see taiga://data-types/points)
- total_points: sum of the computable-role point values
- tasks: array of child tasks
- tags: array of tag names
- version: optimistic locking counter (tools handle it automatically)

## Notes

- GET and LIST responses carry milestone_name and the epics array, but
  not milestone_extra_info or epic_extra_info.
- Setting points applies the estimate to one computable role and resets
  the other computable roles to the "?" (not estimated) point, so
  total_points stays correct.

## Tools

listUserStories, getUserStory, createUserStory, updateUserStory,
updateUserStoryStatus, assignUserStoryToSprint, deleteUserStory,
listUserStoryStatuses`
  },
  {
    name: 'data-type-issue',
    uri: `${BASE_URI}/issue`,
    title: 'Taiga issue',
    description: 'Fields and relationships of a Taiga issue',
    text: `# Issue

Issues are bugs, questions, and enhancements tracked in a project.

## Fields

- id: global ID
- ref: per-project reference number; shared by all work-item types
- project: project ID
- subject, description
- status: issue status (e.g. New, In progress, Ready for test, Closed,
  Needs Info, Rejected, Postponed; names depend on the project)
- priority: Low, Normal, High (project-dependent)
- severity: Wishlist, Minor, Normal, Important, Critical
- type: Bug, Question, Enhancement (project-dependent)
- milestone: sprint ID (null when not in a sprint)
- assigned_to: user ID
- tags: array of tag names
- version: optimistic locking counter

## Notes

- LIST and PATCH responses return raw IDs for status, priority, severity,
  type, and milestone without name decorations. This server resolves the
  names through the issues filters_data endpoint.
- createIssue rejects unknown status/priority/severity/type names instead
  of silently falling back to project defaults.

## Tools

listIssues, getIssue, createIssue, updateIssueStatus, editIssue,
deleteIssue, addIssueToSprint, assignIssue, listIssueStatuses,
listIssueTypes, listIssuePriorities, listIssueSeverities`
  },
  {
    name: 'data-type-task',
    uri: `${BASE_URI}/task`,
    title: 'Taiga task',
    description: 'Fields and relationships of a Taiga task',
    text: `# Task

Tasks are the work items under a user story.

## Fields

- id: global ID
- ref: per-project reference number; shared by all work-item types
- project: project ID
- user_story: global ID of the parent user story (required)
- subject, description
- status: task status (project-dependent names)
- assigned_to: user ID
- tags: array of tag names

## Tools

createTask, listTasks, getTask, editTask, deleteTask, listTaskStatuses,
batchCreateTasks`
  },
  {
    name: 'data-type-epic',
    uri: `${BASE_URI}/epic`,
    title: 'Taiga epic',
    description: 'Fields, relationships, and link API of a Taiga epic',
    text: `# Epic

Epics group user stories for large-scale planning. The epics module
must be activated in the project (is_epics_activated).

## Fields

- id: global ID
- ref: per-project reference number
- project: project ID
- subject, description, color (hex), tags
- status: epic status
- owner: user ID
- user_stories_counts: {total: number} of linked user stories

## Linking user stories

Taiga 6 models the epic relation through a dedicated endpoint:

- Link: POST /epics/{epicId}/related_userstories with body
  {"epic": epicId, "user_story": userStoryId}
- Unlink: DELETE /epics/{epicId}/related_userstories/{userStoryId}
- A user story GET returns its epics in the epics array.

Patching a user story's epic field is accepted by Taiga but silently
ignored. This server uses the relation API, so linkStoryToEpic and
unlinkStoryFromEpic work.

## Tools

createEpic, listEpics, getEpic, updateEpic, linkStoryToEpic,
unlinkStoryFromEpic, deleteEpic`
  },
  {
    name: 'data-type-sprint',
    uri: `${BASE_URI}/sprint`,
    title: 'Taiga sprint (milestone)',
    description: 'Fields and relationships of a Taiga sprint',
    text: `# Sprint (milestone)

Sprints are called milestones in the Taiga API.

## Fields

- id: global sprint ID
- name, slug, description
- project: project ID
- estimated_start, estimated_finish (YYYY-MM-DD)
- closed: boolean (an open sprint is "Active")
- user_stories: array of stories in the sprint (GET only)
- total_points: number (GET only)

## Notes

- Issues and user stories reference a sprint through their milestone
  field. addIssueToSprint and assignUserStoryToSprint set it.
- The stats endpoint (getMilestoneStats) returns total_points as a
  {roleId: points} map and completed_points as a list; this server sums
  them for display.

## Tools

listMilestones, getMilestone, getMilestoneStats, createMilestone,
editMilestone, deleteMilestone, getIssuesByMilestone, addIssueToSprint,
assignUserStoryToSprint`
  },
  {
    name: 'data-type-wiki-page',
    uri: `${BASE_URI}/wiki-page`,
    title: 'Taiga wiki page',
    description: 'Fields and relationships of a Taiga wiki page',
    text: `# Wiki page

Project documentation pages with markdown content.

## Fields

- id: global wiki page ID
- slug: unique within the project; identifies the page in get/update
- project: project ID
- content: markdown text
- owner: user ID of the creator
- last_modifier: user ID of the last editor, or null
- total_watchers: number of users who watch the page
- is_watcher: whether the current user watches the page
- version: optimistic locking counter (tools handle it automatically)

## Notes

- Wiki listings are paginated (30 per page); tools fetch all pages.
- The payload has no watchers array; watcher IDs come from
  GET /wiki/{id}/watchers.

## Tools

createWikiPage, listWikiPages, getWikiPage, updateWikiPage,
deleteWikiPage, watchWikiPage`
  },
  {
    name: 'data-type-tag',
    uri: `${BASE_URI}/tag`,
    title: 'Taiga tag',
    description: 'Fields and usage of Taiga project tags',
    text: `# Tag

Tags are project-level labels with a color.

## Fields

- name: tag name, unique within the project
- color: hex color code (e.g. #00AAFF)

## Usage

Issues, user stories, and tasks store tags as an array of tag names.
A tag must exist in the project before it can be assigned; the assign
tools replace the whole tag list, not a single tag.

## Tools

listProjectTags, createProjectTag, editProjectTag, deleteProjectTag`
  },
  {
    name: 'data-type-membership',
    uri: `${BASE_URI}/membership`,
    title: 'Taiga membership and roles',
    description: 'Fields and rules of project memberships and roles',
    text: `# Membership

A membership connects a user to a project with a role.

## Fields

- id: membership ID (shown by listProjectMembers)
- project: project ID
- user: user ID
- role: role ID

## Roles

- Roles have id, name, and computable (boolean). Only roles with
  computable=true contribute to story point totals.
- Use listRoles with a projectIdentifier to get the roles valid for a
  project's memberships.

## Rules

- createMembership requires the target user to be a contact of the
  authenticated user. Taiga rejects others with "The user must be a
  valid contact".
- deleteMembership removes the user from the project.

## Tools

createMembership, editMembership, deleteMembership, listRoles,
listProjectMembers`
  },
  {
    name: 'data-type-comment',
    uri: `${BASE_URI}/comment`,
    title: 'Taiga comment',
    description: 'Fields and lifecycle of Taiga comments',
    text: `# Comment

Comments attach to issues, user stories, and tasks through the item
history.

## Fields

- id: UUID (shown by listComments)
- user: author information
- comment: the comment text
- created_at: timestamp

## Lifecycle

- Adding a comment patches the item and appears in its history.
- Comments are listed from the item history endpoint.
- editComment and deleteComment need the comment UUID.
- Taiga soft-deletes comments (delete_comment_date); deleted comments
  disappear from listings.

## Tools

addComment, listComments, editComment, deleteComment`
  },
  {
    name: 'data-type-attachment',
    uri: `${BASE_URI}/attachment`,
    title: 'Taiga attachment',
    description: 'Fields and endpoints of Taiga attachments',
    text: `# Attachment

Attachments are files linked to an issue, user story, or task.

## Fields

- id: attachment ID
- name, size, url, attached_file
- description (optional), created_date, modified_date
- is_deprecated, from_comment
- owner: user ID of the uploader
- object_id: ID of the referenced item
- project: project ID

## Endpoints

- Upload: multipart POST to /{item_type}/attachments (issues, userstories,
  tasks) with project, object_id, and attached_file. description is
  optional.
- There is no global attachment lookup endpoint. Detail, download, and
  delete must use the endpoint of the matching item type; Taiga rejects a
  delete through the wrong type with 403. The attachment tools probe the
  typed endpoints in turn.

## Tools

uploadAttachment, listAttachments, downloadAttachment, deleteAttachment`
  },
  {
    name: 'data-type-points',
    uri: `${BASE_URI}/points`,
    title: 'Taiga story points',
    description: 'The role-based story point estimation model',
    text: `# Story points

Taiga stores story estimates per role, not as a single number.

## Point definitions

Each project defines its point values via GET /points?project=X:

- id: point definition ID
- name: display name ("?", "0", "1/2", "1", "2", "3", "5", "8", ...)
- value: numeric value; null for the "?" point
- order: sort order

The "?" point (value null) means "not estimated".

## Estimate storage

- A user story stores points as {roleId: pointId}.
- Only roles with computable=true are counted. total_points is the sum
  of their point values.
- Setting an estimate applies it to one computable role and resets the
  other computable roles to "?", so stale estimates cannot inflate
  total_points.

## Usage

createUserStory, updateUserStory, and batchCreateUserStories accept
points as a number (matching a point value) or a point name (e.g. "3",
"1/2"). Pass "?" to mark the story as not estimated. Invalid values are
rejected with the list of available points.`
  }
];

/**
 * Register all data type resources with the MCP server.
 * @param {Object} server - MCP server instance
 */
export function registerDataTypeResources(server) {
  for (const resource of dataTypeResources) {
    server.registerResource(
      resource.name,
      resource.uri,
      {
        title: resource.title,
        description: resource.description,
        mimeType: 'text/markdown'
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            text: resource.text
          }
        ]
      })
    );
  }
}