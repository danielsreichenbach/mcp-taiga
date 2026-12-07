#!/usr/bin/env node

/**
 * Regression tests for query parser/executor fixes:
 * - named operators (contains, starts, ends, in, not_in) were parsed as the
 *   filter value instead of the operator
 * - square-bracket array values (tags:in:[a,b]) were not supported
 * - NOT was silently ignored
 * - quoted values were cut at the first space ("a b" -> "a)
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

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);