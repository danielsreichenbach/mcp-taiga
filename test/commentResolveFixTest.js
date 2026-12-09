#!/usr/bin/env node

/**
 * Regression tests for the comment item resolution fix:
 * Taiga addresses issues twice — a per-project ref and a global ID — and
 * the two number spaces interleave within one project. On
 * a live instance, ref 1516 is issue #1516 ("Upgrade to Example Product 9",
 * global ID 1917) while global ID 1516 is issue #1325 ("web-011 failure").
 * An earlier fix tried to detect such collisions and fail loudly, but that
 * broke plain ref calls: listComments(1516) failed as "ambiguous" even
 * though the caller meant the ref. The tools now take an explicit idType
 * ("ref" default, "id") and run exactly one lookup per call.
 */

import { TaigaService } from '../src/taigaService.js';
import {
  addCommentTool,
  listCommentsTool,
  editCommentTool,
  deleteCommentTool
} from '../src/tools/commentTools.js';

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

let idLookupCalls = 0;

TaigaService.prototype.isAuthenticated = () => true;
TaigaService.prototype.getIssueByRef = async (ref, projectId) => {
  if (ref === 1516 && projectId === PROJECT) return upgradeIssue;
  throw new Error(`404: no issue with ref ${ref} in project ${projectId}`);
};
TaigaService.prototype.getIssue = async (id) => {
  idLookupCalls++;
  if (id === 1516) return web011Issue;
  if (id === 777) return foreignIssue;
  throw new Error(`404: no issue with id ${id}`);
};
TaigaService.prototype.getItemHistory = async (type, id) => {
  if (id === upgradeIssue.id) {
    return [{ type: 1, comment: 'Comment of issue #1516.', created_at: '2026-12-01T10:00:00Z', user: { full_name_display: 'Example User' }, id: 'uuid-1516' }];
  }
  if (id === web011Issue.id) {
    return [{ type: 1, comment: 'Comment of issue #1325.', created_at: '2026-11-01T10:00:00Z', user: { full_name_display: 'Steffen Kockel' }, id: 'uuid-1325' }];
  }
  return [];
};
TaigaService.prototype.addComment = async () => ({});

const text = (r) => JSON.stringify(r);

// 1. Default (no idType): ref semantics. Ref 1516 resolves to #1516 and the
//    global ID lookup must never run — this is the case the collision guard
//    broke.
idLookupCalls = 0;
const r1 = await listCommentsTool.handler({ itemType: 'issue', itemId: 1516, projectIdentifier: '122' });
const t1 = text(r1);
assert(
  'listComments default: ref 1516 returns issue #1516 comments',
  t1.includes('Comment of issue #1516.'),
  t1.slice(0, 300)
);
assert('listComments default: global ID lookup never runs', idLookupCalls === 0, `calls: ${idLookupCalls}`);

// 2. Explicit idType "id": the same number resolves to the issue with
//    global ID 1516 (#1325).
const r2 = await listCommentsTool.handler({ itemType: 'issue', itemId: 1516, projectIdentifier: '122', idType: 'id' });
const t2 = text(r2);
assert(
  'listComments idType=id: global ID 1516 returns issue #1325 comments',
  t2.includes('Comment of issue #1325.'),
  t2.slice(0, 300)
);

// 3. idType "id" with an issue from another project: rejected with the reason
const r3 = await listCommentsTool.handler({ itemType: 'issue', itemId: 777, projectIdentifier: '122', idType: 'id' });
const t3 = text(r3);
assert(
  'listComments idType=id: foreign project rejected with reason',
  t3.includes('belongs to project #999'),
  t3.slice(0, 300)
);

// 4. Ref not found: error points to idType "id" as the alternative
const r4 = await listCommentsTool.handler({ itemType: 'issue', itemId: 9999, projectIdentifier: '122' });
const t4 = text(r4);
assert(
  'listComments: missing ref error suggests idType "id"',
  t4.includes('idType') && t4.includes('global ID'),
  t4.slice(0, 300)
);

// 5. addComment with a colliding number and explicit idType "id" writes to
//    the issue with that global ID (#1325), not to ref 1516.
let addedTo = null;
TaigaService.prototype.addComment = async (itemType, itemId, data) => { addedTo = itemId; return {}; };
const r5 = await addCommentTool.handler({ itemType: 'issue', itemId: 1516, projectIdentifier: '122', idType: 'id', comment: 'test' });
assert(
  'addComment idType=id: writes to the issue with global ID 1516 (#1325)',
  addedTo === web011Issue.id && !text(r5).includes('Error'),
  `addedTo=${addedTo}`
);

// 6. User stories and tasks: itemId is the global ID, no ref resolution
let storyHistoryId = null;
TaigaService.prototype.getItemHistory = async (type, id) => { storyHistoryId = id; return []; };
await listCommentsTool.handler({ itemType: 'user_story', itemId: 4321, projectIdentifier: '122' });
assert('listComments user_story: itemId used directly as global ID', storyHistoryId === 4321, `historyId=${storyHistoryId}`);

// 7. Schema and description contract: all four tools expose idType and
//    projectIdentifier, and describe both identifier types
const tools = [addCommentTool, listCommentsTool, editCommentTool, deleteCommentTool];
for (const tool of tools) {
  assert(
    `${tool.name}: schema has idType and projectIdentifier`,
    tool.schema.idType !== undefined && tool.schema.projectIdentifier !== undefined
  );
  assert(
    `${tool.name}: description names both identifier types`,
    tool.description.includes('ref') && /global ID/.test(tool.description),
    tool.description
  );
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);