#!/usr/bin/env node

/**
 * Regression tests for query parser/executor fixes:
 * - named operators (contains, starts, ends, in, not_in) were parsed as the
 *   filter value instead of the operator
 * - square-bracket array values (tags:in:[a,b]) were not supported
 * - NOT was silently ignored
 * - quoted values were cut at the first space ("a b" -> "a)
 * - description filters silently matched nothing (the list payload carries
 *   no description); they now resolve via Taiga's full-text search endpoint
 * - query field names did not map to Taiga payload names (assignee, tags,
 *   created/updated, points, user_story), so those filters matched nothing
 * - task searches passed a user story id to the project task endpoint
 */

import { QueryParser } from '../src/query/QueryParser.js';
import { QueryExecutor } from '../src/query/QueryExecutor.js';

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

function parse(query, type = 'ISSUE') {
  return new QueryParser().parse(query, type);
}

// 1. contains operator with quoted value
{
  const q = parse('subject:contains:"Example"');
  const f = q.filters[0];
  assert(
    'contains: quoted value',
    f && f.field === 'subject' && f.operator === 'contains' && f.value === 'Example',
    JSON.stringify(f)
  );
}

// 2. contains operator with unquoted value
{
  const q = parse('subject:contains:Example');
  const f = q.filters[0];
  assert(
    'contains: unquoted value',
    f && f.operator === 'contains' && f.value === 'Example',
    JSON.stringify(f)
  );
}

// 3. contains with OR logic across fields
{
  const q = parse('subject:contains:"Example" OR tags:Example');
  assert(
    'contains: OR logic',
    q.filters.length === 2 &&
      q.logic === 'OR' &&
      q.filters[0].operator === 'contains' &&
      q.filters[0].value === 'Example' &&
      q.filters[1].operator === '=' &&
      q.filters[1].value === 'Example',
    JSON.stringify(q.filters)
  );
}

// 4. fuzzy operator still works
{
  const q = parse('subject:~"login"');
  const f = q.filters[0];
  assert(
    'fuzzy: ~ operator',
    f && f.operator === '~' && f.value === 'login',
    JSON.stringify(f)
  );
}

// 5. hyphenated value is not mistaken for the "in" operator
{
  const q = parse('status:in-progress');
  const f = q.filters[0];
  assert(
    'in operator: hyphenated value intact',
    f && f.operator === '=' && f.value === 'in-progress',
    JSON.stringify(f)
  );
}

// 6. in operator with square-bracket array
{
  const q = parse('tags:in:[frontend,backend]');
  const f = q.filters[0];
  assert(
    'in operator: bracket array',
    f && f.operator === 'in' && Array.isArray(f.value) &&
      f.value.length === 2 && f.value[0] === 'frontend' && f.value[1] === 'backend',
    JSON.stringify(f)
  );
}

// 7. starts / ends operators
{
  const a = parse('subject:starts:"fix"').filters[0];
  const b = parse('subject:ends:"Bug"').filters[0];
  assert(
    'starts/ends operators',
    a && a.operator === 'starts' && a.value === 'fix' &&
      b && b.operator === 'ends' && b.value === 'Bug',
    JSON.stringify([a, b])
  );
}

// 8. NOT marks the next filter as negated
{
  const q = parse('NOT status:closed');
  const f = q.filters[0];
  assert('NOT: filter negated', f && f.negated === true, JSON.stringify(f));
}

// 9. NOT combined with AND
{
  const q = parse('status:new AND NOT status:closed');
  assert(
    'NOT: combined with AND',
    q.filters.length === 2 && q.filters[0].negated !== true && q.filters[1].negated === true,
    JSON.stringify(q.filters)
  );
}

// 10. plain query without NOT is unaffected
{
  const q = parse('status:new AND priority:high');
  assert(
    'no NOT: filters not negated',
    q.filters.every(f => !f.negated),
    JSON.stringify(q.filters)
  );
}

// 11. Executor: contains filter against mock issues
{
  const executor = new QueryExecutor({});
  const data = [
    { subject: 'Upgrade to Example Product 9' },
    { subject: 'Install letsencrypt certificate' },
  ];
  const q = parse('subject:contains:"Example"');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: contains filter',
    filtered.length === 1 && filtered[0].subject === 'Upgrade to Example Product 9',
    JSON.stringify(filtered)
  );
}

// 12. Executor: NOT filter against mock issues
{
  const executor = new QueryExecutor({});
  const data = [
    { status: 'new' },
    { status: 'closed' },
  ];
  const q = parse('NOT status:closed');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: NOT filter excludes matches',
    filtered.length === 1 && filtered[0].status === 'new',
    JSON.stringify(filtered)
  );
}

// 13. Executor: in operator with array value
{
  const executor = new QueryExecutor({});
  const data = [
    { tags: ['frontend'] },
    { tags: ['database'] },
  ];
  const q = parse('tags:in:[frontend,backend]');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: in filter',
    filtered.length === 1 && filtered[0].tags[0] === 'frontend',
    JSON.stringify(filtered)
  );
}

// 14. Executor: enum fields match by display name via *_extra_info
{
  const executor = new QueryExecutor({});
  const data = [
    { status: 251, status_extra_info: { name: 'Done' } },
    { status: 248, status_extra_info: { name: 'New' } },
  ];
  const q = parse('status:Done');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: status name filter',
    filtered.length === 1 && filtered[0].status === 251,
    JSON.stringify(filtered)
  );
}

// 15. Executor: raw enum value still used when extra_info is absent
{
  const executor = new QueryExecutor({});
  const data = [{ status: 'new' }, { status: 'closed' }];
  const q = parse('status:new');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: status raw value fallback',
    filtered.length === 1 && filtered[0].status === 'new',
    JSON.stringify(filtered)
  );
}

// 16. Quoted value with spaces stays intact (was cut at the first space)
{
  const q = parse('subject:contains:"Example Product 9"');
  const f = q.filters[0];
  assert(
    'contains: quoted value with spaces',
    f && f.operator === 'contains' && f.value === 'Example Product 9',
    JSON.stringify(f)
  );
}

// 17. Single-quoted value with spaces
{
  const q = parse("subject:contains:'Example database migration'");
  const f = q.filters[0];
  assert(
    'contains: single-quoted value with spaces',
    f && f.value === 'Example database migration',
    JSON.stringify(f)
  );
}

// 18. Bracket array with spaces inside elements
{
  const q = parse('tags:in:["region a","region b"]');
  const f = q.filters[0];
  assert(
    'in: bracket array with spaces',
    f && Array.isArray(f.value) &&
      f.value.length === 2 && f.value[0] === 'region a' && f.value[1] === 'region b',
    JSON.stringify(f)
  );
}

// 19. Executor: multi-word contains matches the full phrase
{
  const executor = new QueryExecutor({});
  const data = [
    { subject: 'Upgrade to Example Product 9' },
    { subject: 'Upgrade to Example Product 8' },
  ];
  const q = parse('subject:contains:"Example Product 9"');
  const filtered = executor.applyFilters(data, q.filters, q.logic);
  assert(
    'executor: multi-word contains',
    filtered.length === 1 && filtered[0].subject === 'Upgrade to Example Product 9',
    JSON.stringify(filtered)
  );
}

// 20. Executor: description filters resolve server-side via searchText
{
  const calls = [];
  const service = {
    listIssues: async () => [
      { id: 1, ref: 101, subject: 'a' },
      { id: 2, ref: 102, subject: 'b' },
      { id: 3, ref: 103, subject: 'c' },
    ],
    searchText: async (projectId, text, typeKey) => {
      calls.push({ projectId, text, typeKey });
      return [{ id: 1 }, { id: 3 }];
    },
  };
  const executor = new QueryExecutor(service);
  const q = parse('description:contains:"Example"', 'ISSUE');
  const result = await executor.execute(q, 122);
  const ids = result.results.map(i => i.id);
  assert(
    'executor: description filter via searchText',
    ids.length === 2 && ids[0] === 1 && ids[1] === 3 &&
      calls.length === 1 && calls[0].text === 'Example' && calls[0].typeKey === 'issues',
    JSON.stringify({ ids, calls })
  );
}

// 21. Executor: NOT description:contains excludes the search matches
{
  const service = {
    listIssues: async () => [
      { id: 1, subject: 'a' },
      { id: 2, subject: 'b' },
    ],
    searchText: async () => [{ id: 1 }],
  };
  const executor = new QueryExecutor(service);
  const q = parse('NOT description:contains:"Example"', 'ISSUE');
  const result = await executor.execute(q, 122);
  assert(
    'executor: NOT description excludes search matches',
    result.results.length === 1 && result.results[0].id === 2,
    JSON.stringify(result.results.map(i => i.id))
  );
}

// 22. Executor: description filter works under OR logic
{
  const service = {
    listIssues: async () => [
      { id: 1, status: 'new' },
      { id: 2, status: 'closed' },
      { id: 3, status: 'new' },
    ],
    searchText: async () => [{ id: 1 }],
  };
  const executor = new QueryExecutor(service);
  const q = parse('description:contains:"Example" OR status:closed', 'ISSUE');
  const result = await executor.execute(q, 122);
  const ids = result.results.map(i => i.id).sort();
  assert(
    'executor: description OR status',
    ids.length === 2 && ids[0] === 1 && ids[1] === 2,
    JSON.stringify(ids)
  );
}

// 23. Executor: non-contains description operators are rejected with guidance
{
  const service = {
    listIssues: async () => [],
    searchText: async () => { throw new Error('searchText must not be called'); },
  };
  const executor = new QueryExecutor(service);
  const q = parse('description:starts:"Example"', 'ISSUE');
  let errMsg = '';
  try {
    await executor.execute(q, 122);
  } catch (e) {
    errMsg = e.message;
  }
  assert(
    'executor: description:starts rejected with guidance',
    /description:contains/.test(errMsg),
    errMsg
  );
}

// 24. Executor: queries without description never hit the search endpoint
{
  const service = {
    listIssues: async () => [{ id: 1, subject: 'Example stuff' }],
    searchText: async () => { throw new Error('searchText must not be called'); },
  };
  const executor = new QueryExecutor(service);
  const q = parse('subject:contains:"Example"', 'ISSUE');
  const result = await executor.execute(q, 122);
  assert(
    'executor: no searchText call without description filter',
    result.results.length === 1,
    ''
  );
}

// 25. No-value operators (field:exists, field:null, field:empty) parse as
// operators, not as the literal value
{
  const exists = parse('assignee:exists').filters[0];
  const nul = parse('tags:null').filters[0];
  const empty = parse('tags:empty').filters[0];
  assert(
    'parser: no-value operators',
    exists && exists.operator === 'exists' &&
      nul && nul.operator === 'null' &&
      empty && empty.operator === 'empty',
    JSON.stringify([exists, nul, empty])
  );
}

// 26. Executor: assignee resolves assigned_to_extra_info (username, display
// name, email, id); the raw `assignee` field does not exist in Taiga
{
  const executor = new QueryExecutor({});
  const data = [
    {
      id: 1,
      assigned_to: 7,
      assigned_to_extra_info: {
        id: 7,
        username: 'testuser',
        full_name: 'Example Person',
        full_name_display: 'Example Person',
        email: 'testuser@example.com',
      },
    },
    { id: 2, assigned_to: null, assigned_to_extra_info: null },
  ];
  const byUsername = executor.applyFilters(data, parse('assignee:testuser').filters);
  const byDisplayName = executor.applyFilters(data, parse('assignee:"Example Person"').filters);
  const byEmail = executor.applyFilters(data, parse('assignee:testuser@example.com').filters);
  assert(
    'executor: assignee filter',
    byUsername.length === 1 && byUsername[0].id === 1 &&
      byDisplayName.length === 1 && byDisplayName[0].id === 1 &&
      byEmail.length === 1 && byEmail[0].id === 1,
    JSON.stringify({ byUsername, byDisplayName, byEmail })
  );
}

// 27. Executor: equality against an array field (tags) is a containment check
{
  const executor = new QueryExecutor({});
  const data = [{ tags: ['frontend'] }, { tags: ['database'] }, { tags: [] }];
  const filtered = executor.applyFilters(data, parse('tags:frontend').filters);
  assert(
    'executor: tags equality',
    filtered.length === 1 && filtered[0].tags[0] === 'frontend',
    JSON.stringify(filtered)
  );
}

// 28. Executor: created/updated map to created_date/modified_date
{
  const executor = new QueryExecutor({});
  const data = [
    { created_date: '2026-01-01T00:00:00Z', modified_date: '2026-02-01T00:00:00Z' },
    { created_date: '2025-01-01T00:00:00Z', modified_date: '2025-02-01T00:00:00Z' },
  ];
  const created = executor.applyFilters(data, parse('created:>2025-06-01').filters);
  const updated = executor.applyFilters(data, parse('updated:<2025-06-01').filters);
  assert(
    'executor: created/updated fields',
    created.length === 1 && created[0].created_date.startsWith('2026') &&
      updated.length === 1 && updated[0].modified_date.startsWith('2025'),
    JSON.stringify({ created, updated })
  );
}

// 29. Executor: points map to total_points
{
  const executor = new QueryExecutor({});
  const data = [{ total_points: 8 }, { total_points: 2 }, { total_points: null }];
  const filtered = executor.applyFilters(data, parse('points:>=5', 'USER_STORY').filters);
  assert(
    'executor: points field',
    filtered.length === 1 && filtered[0].total_points === 8,
    JSON.stringify(filtered)
  );
}

// 30. Executor: user_story matches the linked story subject and ref
{
  const executor = new QueryExecutor({});
  const data = [
    {
      user_story: 5,
      user_story_extra_info: { ref: 3, subject: 'API endpoints' },
    },
    { user_story: 6, user_story_extra_info: { ref: 4, subject: 'Billing' } },
  ];
  const bySubject = executor.applyFilters(data, parse('user_story:contains:"API"', 'TASK').filters);
  const byRef = executor.applyFilters(data, parse('user_story:3', 'TASK').filters);
  assert(
    'executor: user_story field',
    bySubject.length === 1 && bySubject[0].user_story === 5 &&
      byRef.length === 1 && byRef[0].user_story === 5,
    JSON.stringify({ bySubject, byRef })
  );
}

// 31. Executor: task searches fetch project tasks once by project id, not per
// user story (the old code passed a user story id as the project filter)
{
  const calls = [];
  const service = {
    listUserStories: async () => { throw new Error('must not enumerate user stories'); },
    listTasks: async (id) => {
      calls.push(id);
      return [{ id: 30, subject: 'a' }];
    },
  };
  const executor = new QueryExecutor(service);
  const result = await executor.execute(parse('subject:contains:"a"', 'TASK'), 122);
  assert(
    'executor: task fetch by project',
    calls.length === 1 && calls[0] === 122 && result.results.length === 1,
    JSON.stringify(calls)
  );
}

// 32. Wildcard value (field:*text*) is a contains match
{
  const q = parse('description:*API*');
  const f = q.filters[0];
  assert(
    'parser: wildcard value',
    f && f.operator === 'contains' && f.value === 'API',
    JSON.stringify(f)
  );
}

// 33. Taiga UI advanced-search syntax (subject~"x") is not part of this
// grammar. It must fail loudly instead of silently returning unfiltered
// results.
{
  let threw = false;
  try {
    parse('subject~"node-001"');
  } catch {
    threw = true;
  }
  assert('parser: rejects Taiga UI syntax subject~"x"', threw);
}

// 34. A whitespace-only query must fail instead of returning every item
{
  let threw = false;
  try {
    parse('   ');
  } catch {
    threw = true;
  }
  assert('parser: rejects whitespace-only query', threw);
}

// 35. The valid fuzzy syntax must keep parsing (guard against over-correction)
{
  const q = parse('subject:~"node-001"');
  const f = q.filters[0];
  assert(
    'parser: fuzzy operator subject:~"x"',
    f && f.field === 'subject' && f.operator === '~' && f.value === 'node-001',
    JSON.stringify(f)
  );
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);