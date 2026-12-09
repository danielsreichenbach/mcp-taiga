#!/usr/bin/env node

/**
 * Regression tests for the getUserStory task count fix:
 * Taiga does not embed tasks in the user story payload. Tasks point at
 * their parent story through user_story (the global story ID). The old
 * handler rendered userStory.tasks?.length, which is always undefined on
 * the GET /userstories/{id} response, so every story reported
 * "Tasks: 0". On a live instance, story #1475 (ID 1398) has tasks
 * while getMilestoneStats counts 8 tasks in sprint 26/23. The handler now
 * fetches the project tasks with listTasks() and filters them by
 * user_story, then lists each task with ref, subject, and status.
 */

import { TaigaService } from '../src/taigaService.js';
import { getUserStoryTool } from '../src/tools/userStoryTools.js';

let passed = 0;
let failed = 0;

function assert(name, condition, details = '') {
  if (condition) {
    console.log(`✅ ${name}`);
    passed++;
  } else {
    console.log(`❌ ${name}`);
    if (details) console.log(`   ${details}`);
    failed++;
  }
}

// Payload shapes mirror a live instance
const PROJECT = 122;
const storyWithTasks = {
  id: 1398,
  ref: 1475,
  subject: 'Migrate example cronjobs to the new cluster',
  project: PROJECT,
  description: 'example service still has cronjobs running.',
  tags: ['alpha'],
  total_points: 1,
};
const storyWithoutTasks = {
  id: 1442,
  ref: 1633,
  subject: 'Example stack migration',
  project: PROJECT,
  description: 'Sunset db-01.example.com.',
  tags: ['alpha'],
  total_points: null,
};

const tasks = [
  { id: 1691, ref: 1476, subject: 'Weekly test print for the example plotter', user_story: 1398, project: PROJECT, status_extra_info: { name: 'Done' } },
  { id: 1692, ref: 1484, subject: 'Example archive task', user_story: 1398, project: PROJECT, status_extra_info: { name: 'In progress' } },
  { id: 1790, ref: 1628, subject: 'Task of another story', user_story: 1441, project: PROJECT, status_extra_info: { name: 'New' } },
];

let listTasksCalls = 0;
TaigaService.prototype.getUserStory = async (id) => {
  if (String(id) === '1398') return storyWithTasks;
  if (String(id) === '1442') return storyWithoutTasks;
  throw new Error(`404: no user story with id ${id}`);
};
TaigaService.prototype.listTasks = async (projectId) => {
  listTasksCalls++;
  if (projectId === PROJECT) return tasks;
  return [];
};

// 1. Story with tasks: count and task list reflect the real tasks
let response = await getUserStoryTool.handler({ userStoryId: '1398' });
let text = response.content[0].text;
assert('task count is the real number, not 0', text.includes('- Tasks: 2'), text);
assert('task list names ref, subject, and status',
  text.includes('- #1476 Weekly test print for the example plotter (Done)') &&
  text.includes('- #1484 Example archive task (In progress)'),
  text);

// 2. Tasks of other stories are excluded
assert('tasks of other user stories are excluded', !text.includes('#1628'), text);

// 3. Tasks come from listTasks(project), one call per getUserStory
assert('listTasks ran once with the story project', listTasksCalls === 1, String(listTasksCalls));

// 4. Story without tasks: zero count and explicit "No tasks"
response = await getUserStoryTool.handler({ userStoryId: '1442' });
text = response.content[0].text;
assert('story without tasks shows Tasks: 0', text.includes('- Tasks: 0'), text);
assert('story without tasks shows "No tasks"', text.includes('No tasks'), text);

// 5. Unknown story still fails cleanly
response = await getUserStoryTool.handler({ userStoryId: '9999' });
assert('unknown story returns an error response',
  response.content[0].text.includes('Failed to get user story details'),
  response.content[0].text);

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
