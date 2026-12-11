#!/usr/bin/env node

/**
 * Tests for task tag support in src/tools/taskTools.js:
 * - getTask renders the task's tags. Before, task tags were invisible:
 *   the handler never printed them, so a sprint tag review could not
 *   read them.
 * - editTask accepts tags and replaces the whole tag list. Before,
 *   editTask had no tags field, so task tags could only be set at
 *   creation time (createTask), never corrected afterwards.
 */

import { TaigaService } from '../src/taigaService.js';
import { getTaskTool, editTaskTool } from '../src/tools/taskTools.js';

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

const PROJECT = 122;
const taskWithTag = {
  id: 1691,
  ref: 1476,
  subject: 'Weekly test print for the example plotter',
  description: 'Script found under crontab.',
  status_extra_info: { name: 'Done' },
  user_story_extra_info: { ref: 1475, subject: 'Migrate example cronjobs to the new cluster' },
  project_extra_info: { name: 'Example Project' },
  project: PROJECT,
  tags: ['alpha'],
  created_date: '2026-09-22T17:35:59Z',
  modified_date: '2026-10-22T16:28:15Z',
};
const taskWithoutTag = { ...taskWithTag, id: 1692, ref: 1484, subject: 'Example archive task', tags: [] };

let editCalls = [];
TaigaService.prototype.getTask = async (id) => {
  if (Number(id) === 1691) return taskWithTag;
  if (Number(id) === 1692) return taskWithoutTag;
  throw new Error(`404: no task with id ${id}`);
};
TaigaService.prototype.getTaskByRef = async (ref, projectId) => {
  if (ref === '1476' && projectId === PROJECT) return taskWithTag;
  throw new Error(`404: no task with ref ${ref}`);
};
TaigaService.prototype.editTask = async (id, updateData) => {
  editCalls.push({ id, updateData });
  return { ...taskWithTag, tags: updateData.tags ?? taskWithTag.tags };
};
TaigaService.prototype.getTaskStatuses = async () => [
  { id: 1, name: 'New' },
  { id: 2, name: 'In progress' },
  { id: 3, name: 'Done' },
];

// 1. getTask renders the tags (by global ID)
let response = await getTaskTool.handler({ taskIdentifier: '1691', idType: 'id' });
let text = response.content[0].text;
assert('getTask renders tags', text.includes('Tags: alpha'), text);

// 2. getTask shows "No tags" for a tagless task
response = await getTaskTool.handler({ taskIdentifier: '1692', idType: 'id' });
text = response.content[0].text;
assert('getTask shows "No tags" when empty', text.includes('Tags: No tags'), text);

// 2b. getTask resolves by per-project ref (the Taiga UI number)
response = await getTaskTool.handler({ taskIdentifier: '1476', projectIdentifier: '122' });
text = response.content[0].text;
assert('getTask resolves by ref', text.includes('Weekly test print for the example plotter'), text);

// 3. editTask passes tags through to the service
response = await editTaskTool.handler({ taskIdentifier: '1691', idType: 'id', tags: ['alpha', 'beta'] });
text = response.content[0].text;
assert('editTask sends tags to the service',
  editCalls.length === 1 && JSON.stringify(editCalls[0].updateData) === JSON.stringify({ tags: ['alpha', 'beta'] }),
  JSON.stringify(editCalls));
assert('editTask result renders the new tags', text.includes('Tags: alpha, beta'), text);

// 4. editTask combines tags with other fields
editCalls = [];
response = await editTaskTool.handler({ taskIdentifier: '1691', idType: 'id', status: 'Done', tags: ['gamma'] });
text = response.content[0].text;
assert('editTask combines status and tags',
  editCalls.length === 1 && editCalls[0].updateData.status === 3 && JSON.stringify(editCalls[0].updateData.tags) === JSON.stringify(['gamma']),
  JSON.stringify(editCalls));

// 5. editTask with no fields still fails, and the message names tags
response = await editTaskTool.handler({ taskIdentifier: '1691', idType: 'id' });
text = response.content[0].text;
assert('editTask without fields fails and names tags',
  text.includes('No update fields provided') && text.includes('tags'),
  text);

// 6. Schema and description contract
assert('editTask schema has tags', editTaskTool.schema.tags !== undefined);
assert('editTask schema has idType', editTaskTool.schema.idType !== undefined);
assert('getTask schema has idType', getTaskTool.schema.idType !== undefined);
assert('editTask description mentions tags', editTaskTool.description.includes('tags'), editTaskTool.description);
assert('getTask description mentions tags', getTaskTool.description.includes('tags'), getTaskTool.description);
assert('getTask description documents ref support', getTaskTool.description.includes('ref'), getTaskTool.description);

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
