#!/usr/bin/env node

/**
 * Logger level and output tests. Captures stderr because stdio transport
 * requires stdout to stay clean for MCP protocol traffic.
 */

import { createLogger } from '../src/logger.js';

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

function capture(fn) {
  const chunks = [];
  const original = process.stderr.write;
  process.stderr.write = (chunk) => {
    chunks.push(String(chunk));
    return true;
  };
  try {
    fn();
  } finally {
    process.stderr.write = original;
  }
  return chunks.join('');
}

const savedLevel = process.env.LOG_LEVEL;

try {
  process.env.LOG_LEVEL = 'info';
  const infoLog = createLogger('test');
  const infoOut = capture(() => {
    infoLog.info('visible');
    infoLog.debug('hidden');
  });
  assert(
    'info level shows info and hides debug',
    infoOut.includes('INFO') && infoOut.includes('[test] visible') && !infoOut.includes('hidden'),
    infoOut
  );

  process.env.LOG_LEVEL = 'debug';
  const debugLog = createLogger('test');
  const debugOut = capture(() => debugLog.debug('detailed'));
  assert(
    'debug level shows debug',
    debugOut.includes('DEBUG') && debugOut.includes('[test] detailed'),
    debugOut
  );

  process.env.LOG_LEVEL = 'error';
  const errorLog = createLogger('test');
  const errorOut = capture(() => {
    errorLog.info('hidden');
    errorLog.warn('hidden');
    errorLog.error('boom');
  });
  assert(
    'error level shows errors only',
    errorOut.includes('ERROR') && errorOut.includes('boom') &&
      !errorOut.includes('hidden'),
    errorOut
  );

  process.env.LOG_LEVEL = 'silent';
  const silentLog = createLogger('test');
  const silentOut = capture(() => {
    silentLog.error('hidden');
    silentLog.debug('hidden');
  });
  assert('silent level suppresses all output', silentOut === '', JSON.stringify(silentOut));

  process.env.LOG_LEVEL = 'not-a-level';
  const fallbackLog = createLogger('test');
  const fallbackOut = capture(() => {
    fallbackLog.info('info');
    fallbackLog.debug('hidden');
  });
  assert(
    'invalid level falls back to info',
    fallbackOut.includes('info') && !fallbackOut.includes('hidden'),
    fallbackOut
  );

  process.env.LOG_LEVEL = 'error';
  const detailLog = createLogger('test');
  const detailOut = capture(() => detailLog.error('failed', new Error('nope')));
  assert(
    'error detail includes the message',
    detailOut.includes('failed: nope'),
    detailOut
  );

  const colonOut = capture(() => detailLog.error('failed:', new Error('nope')));
  assert(
    'trailing colon does not double up',
    colonOut.includes('failed: nope') && !colonOut.includes('failed::'),
    colonOut
  );

  process.env.LOG_LEVEL = 'info';
  const timestampOut = capture(() => createLogger('test').info('tick'));
  assert(
    'lines include an ISO timestamp and level',
    /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] INFO\s+\[test\] tick/m.test(timestampOut),
    timestampOut
  );
} finally {
  if (savedLevel === undefined) {
    delete process.env.LOG_LEVEL;
  } else {
    process.env.LOG_LEVEL = savedLevel;
  }
}

console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
