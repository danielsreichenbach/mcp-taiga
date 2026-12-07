#!/usr/bin/env node

/**
 * Regression tests for the assignee rendering fix:
 * Taiga's `*_extra_info` objects carry `full_name_display` and `username`,
 * not `full_name`. Renderers that read `.full_name` always fell back to
 * "Unassigned", hiding real assignees (e.g. issue #1466 showed as unassigned
 * while actually assigned to exuser).
 */

import { formatUserName, formatIssueList } from '../src/utils.js';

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

// Taiga payload shape, mirroring a live instance
const taigaExtra = {
  username: 'exuser',
  full_name_display: 'Example User',
  photo: 'https://example.invalid/p.png',
  big_photo: 'https://example.invalid/big.png',
  gravatar_id: '00000000000000000000000000000000',
  is_active: true,
  id: 238,
};

// 1. Taiga shape: full_name_display wins over username
assert(
  'formatUserName: full_name_display preferred',
  formatUserName(taigaExtra) === 'Example User',
  String(formatUserName(taigaExtra))
);

// 2. Legacy/other shape: full_name still honored
assert(
  'formatUserName: full_name fallback',
  formatUserName({ full_name: 'Jane Doe', username: 'jdoe' }) === 'Jane Doe',
  String(formatUserName({ full_name: 'Jane Doe', username: 'jdoe' }))
);

// 3. Username-only payload
assert(
  'formatUserName: username fallback',
  formatUserName({ username: 'exuser' }) === 'exuser',
  String(formatUserName({ username: 'exuser' }))
);

// 4. Empty/missing objects yield null (callers apply their own fallback)
assert('formatUserName: null -> null', formatUserName(null) === null);
assert('formatUserName: undefined -> null', formatUserName(undefined) === null);
assert('formatUserName: empty object -> null', formatUserName({}) === null);

// 5. Issue list rendering shows the real assignee (was "Unassigned")
{
  const issues = [
    {
      ref: 1466,
      subject: 'Upgrade to Example Product 9',
      status_extra_info: { name: 'New' },
      priority_extra_info: { name: 'Normal' },
      milestone_extra_info: null,
      assigned_to_extra_info: taigaExtra,
    },
  ];
  const text = formatIssueList(issues);
  assert(
    'formatIssueList: shows full name, not Unassigned',
    text.includes('Example User') && !text.includes('Unassigned'),
    text
  );
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);