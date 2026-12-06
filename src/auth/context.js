import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

/**
 * Run a function with the validated auth info of the current request.
 * @param {import('@modelcontextprotocol/sdk/server/auth/types.js').AuthInfo|undefined} authInfo
 * @param {() => any} fn
 */
export function runWithAuthInfo(authInfo, fn) {
  return storage.run({ authInfo }, fn);
}

/**
 * Auth info for the current tool or resource call.
 * Returns undefined for stdio requests.
 * @returns {import('@modelcontextprotocol/sdk/server/auth/types.js').AuthInfo|undefined}
 */
export function getAuthInfo() {
  return storage.getStore()?.authInfo;
}
