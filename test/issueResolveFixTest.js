#!/usr/bin/env node

/**
 * Regression tests for the issue number resolution fix:
 * Taiga addresses work items twice — a per-project ref and a global ID —
 * and the two number spaces interleave within one project. On
 * a live instance, ref 1516 is issue #1516 ("Upgrade to Example Product 9",
 * global ID 1917) while global ID 1516 is issue #1325 ("web-011 failure").
 * The old resolveIssueOrUserStory preferred refs and silently fell back to
 * global IDs, so a bare number always resolved to the ref space, even for
 * callers holding a global ID. Bare numbers now mean refs by default;
 * idType "id" selects the global ID space. Exactly one space is queried
 * per call.
 */

import { TaigaService } from '../src/taigaService.js';
import { resolveIssueOrUserStory } from '../src/utils.js';
import {
  getIssueTool,
  updateIssueStatusTool,
  addIssueToSprintTool,
  assignIssueTool,
  editIssueTool,
  deleteIssueTool
} from '../src/tools/issueTools.js';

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

// Interleaving pattern reproduced from a live instance
const PROJECT = 122;
const upgradeIssue = { id: 1917, ref: 1516, subject: 'Upgrade to Example Product 9', project: PROJECT };
const web011Issue = { id: 1516, ref: 1325, subject: 'web-011.example.com failure', project: PROJECT };
const foreignIssue = { id: 777, ref: 500, subject: 'Issue in another project', project: 999 };
const storyIssue = { id: 1500, ref: 900, subject: 'A user story', project: PROJECT };

const calls = { ref: 0, id: 0, usRef: 0, usId: 0 };

TaigaService.prototype.getIssueByRef = async (ref, projectId) => {
  calls.ref++;
  if (ref === '1516' && projectId === PROJECT) return upgradeIssue;
  throw new Error(`404: no issue with ref ${ref}`);
};
TaigaService.prototype.getUserStoryByRef = async (ref, projectId) => {
  calls.usRef++;
  if (ref === '900' && projectId === PROJECT) return storyIssue;
  throw new Error(`404: no user story with ref ${ref}`);
};
TaigaService.prototype.getIssue = async (id) => {
  calls.id++;
  if (id === '1516') return web011Issue;
  if (id === '777') return foreignIssue;
  if (id === '4321') return { id: 4321, ref: 3000, subject: 'No project given', project: PROJECT };
  throw new Error(`404: no issue with id ${id}`);
};
TaigaService.prototype.getUserStory = async (id) => {
  calls.usId++;
  throw new Error(`404: no user story with id ${id}`);
};

// 1. Bare number + project (default): ref semantics, ID lookups never run
let r = await resolveIssueOrUserStory('1516', '122');
assert(
  'bare number resolves to the ref issue',
  r.object.id === upgradeIssue.id && r.kind === 'issue',
  JSON.stringify(r.object)
);
assert('bare number: no ID lookup ran', calls.id === 0 && calls.usId === 0, JSON.stringify(calls));

// 2. idType "id": the same number resolves to the issue with that global ID
calls.ref = 0; calls.id = 0;
r = await resolveIssueOrUserStory('1516', '122', 'id');
assert(
  'idType=id resolves to the issue with global ID 1516 (#1325)',
  r.object.id === web011Issue.id && r.kind === 'issue',
  JSON.stringify(r.object)
);
assert('idType=id: no ref lookup ran', calls.ref === 0 && calls.usRef === 0, JSON.stringify(calls));

// 3. idType "id" with an issue from another project: rejected with the reason
try {
  await resolveIssueOrUserStory('777', '122', 'id');
  assert('idType=id foreign project throws', false, 'no error thrown');
} catch (error) {
  assert('idType=id foreign project rejected with reason', error.message.includes('belongs to project #999'), error.message);
}

// 4. Ref not found, default: error suggests idType "id"; no silent ID fallback
calls.id = 0; calls.usId = 0;
try {
  await resolveIssueOrUserStory('9999', '122');
  assert('missing ref throws', false, 'no error thrown');
} catch (error) {
  assert(
    'missing ref error suggests idType "id"',
    error.message.includes('idType "id"'),
    error.message
  );
}
assert('missing ref: no silent ID fallback', calls.id === 0 && calls.usId === 0, JSON.stringify(calls));

// 5. "#ref" always means ref, even with idType "id"
r = await resolveIssueOrUserStory('#1516', '122', 'id');
assert(
  '"#1516" resolves by ref regardless of idType',
  r.object.id === upgradeIssue.id && r.kind === 'issue',
  JSON.stringify(r.object)
);

// 6. No project identifier: ID-only path, unchanged behaviour
r = await resolveIssueOrUserStory('4321');
assert(
  'no project: bare number resolves by ID',
  r.object.id === 4321 && r.kind === 'issue',
  JSON.stringify(r.object)
);

// 7. User story refs still resolve (issue ref misses, US ref hits)
r = await resolveIssueOrUserStory('900', '122');
assert(
  'user story ref resolves with kind userStory',
  r.object.id === storyIssue.id && r.kind === 'userStory',
  JSON.stringify(r.object)
);

// 8. Schema and description contract for the six issue tools
const tools = [getIssueTool, updateIssueStatusTool, addIssueToSprintTool, assignIssueTool, editIssueTool, deleteIssueTool];
for (const tool of tools) {
  assert(
    `${tool.name}: schema has idType`,
    tool.schema.idType !== undefined
  );
  assert(
    `${tool.name}: description no longer promises global ID first`,
    !tool.description.includes('is the global ID or'),
    tool.description
  );
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);