/**
 * Leveled logger.
 *
 * MCP stdio uses stdout for protocol traffic, so every log line goes to
 * stderr. LOG_LEVEL sets the threshold:
 *
 *   error  - failures only
 *   warn   - recoverable problems
 *   info   - startup and lifecycle events (default)
 *   debug  - HTTP requests, Taiga API calls, and tool invocation times
 *   silent - no output
 */

const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
  silent: 4,
};

const DEFAULT_LEVEL = 'info';

function threshold() {
  const name = String(process.env.LOG_LEVEL || DEFAULT_LEVEL).toLowerCase();
  return LEVELS[name] ?? LEVELS[DEFAULT_LEVEL];
}

function write(level, scope, message, detail) {
  const limit = threshold();
  if (limit === LEVELS.silent || LEVELS[level] > limit) return;

  const timestamp = new Date().toISOString();
  let line = `[${timestamp}] ${level.toUpperCase().padEnd(5)} [${scope}] ${message}`;

  if (detail !== undefined) {
    const separator = message.endsWith(':') ? ' ' : ': ';
    if (detail instanceof Error) {
      line += `${separator}${detail.message}`;
      // Stack traces add detail without leaking request bodies or tokens.
      if (level === 'debug' && detail.stack) {
        line += `\n${detail.stack}`;
      }
    } else {
      line += `${separator}${String(detail)}`;
    }
  }

  process.stderr.write(`${line}\n`);
}

/**
 * Create a logger with a fixed scope label.
 * @param {string} scope - Short subsystem name, e.g. "http" or "taiga"
 * @returns {{error: Function, warn: Function, info: Function, debug: Function}}
 */
export function createLogger(scope = 'app') {
  return {
    error: (message, detail) => write('error', scope, message, detail),
    warn: (message, detail) => write('warn', scope, message, detail),
    info: (message, detail) => write('info', scope, message, detail),
    debug: (message, detail) => write('debug', scope, message, detail),
  };
}

export const logger = createLogger('app');

export default logger;
