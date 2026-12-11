#!/usr/bin/env node

/**
 * Regression tests for the user story reference resolution fix:
 * the user story tools accepted only global IDs. A bare number copied
 * from the Taiga UI is a per-project ref, so getUserStory("1475")
 * failed with 404 on a live instance: story #1475 has global ID
 * 1398 (service log, 2026-12-11). The user story tools now share the
 * issue tools' contract: bare numbers mean refs by default, idType "id"
 * selects the global ID space, and exactly one number space is queried
 * per call. The two number spaces interleave, so a bare number can name
 * one story's ref and another story's global ID at the same time.
 */

import { TaigaService } from '../src/taigaService.js';
import { resolveUserStory } from '../src/utils.js';
import {
  getUserStoryTool,
  assignUserStoryToSprintTool,
  updateUserStoryStatusTool,
  updateUserStoryTool,
  deleteUserStoryTool
} from '../src/tools/userStoryTools.js';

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

// Fixture data mirrors a live instance.
// storyB is synthetic: its ref (1398) collides with storyA's global ID,
// the interleaving that makes bare numbers ambiguous.
const PROJECT = 122;
const storyA = { id: 1398, ref: 1475, subject: 'Migrate example cronjobs to the new cluster', project: PROJECT };
const storyB = { id: 1500, ref: 1398, subject: 'Story whose ref collides with a global ID', project: PROJECT };
const foreignStory = { id: 777, ref: 500, subject: 'Story in another project', project: 999 };

const calls = { ref: 0, id: 0 };

TaigaService.prototype.getUserStoryByRef = async (ref, projectId) => {
  calls.ref++;
  if (ref === '1475' && projectId === PROJECT) return storyA;
  if (ref === '1398' && projectId === PROJECT) return storyB;
  throw new Error(`404: no user story with ref ${ref}`);
};
TaigaService.prototype.getUserStory = async (id) => {
  calls.id++;
  if (String(id) === '1398') return storyA;
  if (String(id) === '777') return foreignStory;
  throw new Error(`404: no user story with id ${id}`);
};
TaigaService.prototype.listTasks = async () => [];

// 1. Bare number + project (default): ref semantics, ID lookups never run
let r = await resolveUserStory('1475', '122');
assert('bare number resolves to the story with ref 1475', r.id === storyA.id, JSON.stringify(r));
assert('bare number: no ID lookup ran', calls.id === 0, JSON.stringify(calls));

// 2. Interleaving: bare 1398 means the story with ref 1398, not global ID 1398
calls.ref = 0; calls.id = 0;
r = await resolveUserStory('1398', '122');
assert(
  'bare 1398 resolves to the ref space (storyB), not the global ID',
  r.id === storyB.id,
  JSON.stringify(r)
);
assert('interleaved bare number: no ID lookup ran', calls.id === 0, JSON.stringify(calls));

// 3. idType "id": the same number resolves to the story with that global ID
calls.ref = 0; calls.id = 0;
r = await resolveUserStory('1398', '122', 'id');
assert(
  'idType=id resolves to the story with global ID 1398 (#1475)',
  r.id === storyA.id,
  JSON.stringify(r)
);
assert('idType=id: no ref lookup ran', calls.ref === 0, JSON.stringify(calls));

// 4. idType "id" with a story from another project: rejected with the reason
try {
  await resolveUserStory('777', '122', 'id');
  assert('idType=id foreign project throws', false, 'no error thrown');
} catch (error) {
  assert('idType=id foreign project rejected with reason', error.message.includes('belongs to project #999'), error.message);
}

// 5. Ref not found, default: error suggests idType "id"; no silent ID fallback
calls.id = 0;
try {
  await resolveUserStory('9999', '122');
  assert('missing ref throws', false, 'no error thrown');
} catch (error) {
  assert(
    'missing ref error suggests idType "id"',
    error.message.includes('idType "id"'),
    error.message
  );
}
assert('missing ref: no silent ID fallback', calls.id === 0, JSON.stringify(calls));

// 6. "#ref" always means ref, even with idType "id"
r = await resolveUserStory('#1475', '122', 'id');
assert('"#1475" resolves by ref regardless of idType', r.id === storyA.id, JSON.stringify(r));

// 7. "#ref" without a project is rejected
try {
  await resolveUserStory('#1475');
  assert('"#ref" without project throws', false, 'no error thrown');
} catch (error) {
  assert('"#ref" without project rejected', error.message.includes('Project identifier is required'), error.message);
}

// 8. No project identifier: ID-only path, unchanged behaviour
calls.ref = 0;
r = await resolveUserStory('1398');
assert('no project: bare number resolves by global ID', r.id === storyA.id, JSON.stringify(r));
assert('no project: no ref lookup ran', calls.ref === 0, JSON.stringify(calls));

// 9. Handler end-to-end: the reported failure case now works
const response = await getUserStoryTool.handler({ userStoryId: '1475', projectIdentifier: '122' });
const text = response.content[0].text;
assert(
  'getUserStory handler resolves UI ref 1475',
  !response.isError && text.includes('#1475'),
  text
);

// 10. Mutations address the resolved global ID, not the ref
let patchedId = null;
TaigaService.prototype.getUserStoryStatuses = async () => [{ id: 5, name: 'In progress' }];
TaigaService.prototype.updateUserStory = async (id, data) => {
  patchedId = id;
  return { ...storyA, status: 5, status_extra_info: { name: 'In progress' }, milestone: null };
};
const statusResponse = await updateUserStoryStatusTool.handler({
  userStoryId: '1475',
  status: 'In progress',
  projectIdentifier: '122'
});
assert(
  'updateUserStoryStatus patches the global ID, not the ref',
  patchedId === 1398 && !statusResponse.isError,
  `patchedId=${patchedId}`
);

// 11. Schema and description contract for the five user story tools
const tools = [
  getUserStoryTool,
  assignUserStoryToSprintTool,
  updateUserStoryStatusTool,
  updateUserStoryTool,
  deleteUserStoryTool
];
for (const tool of tools) {
  assert(
    `${tool.name}: schema has idType and projectIdentifier`,
    tool.schema.idType !== undefined && tool.schema.projectIdentifier !== undefined
  );
  assert(
    `${tool.name}: description states the ref/id contract`,
    tool.description.includes('idType') && !tool.description.includes('Requires the global user story ID'),
    tool.description
  );
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);