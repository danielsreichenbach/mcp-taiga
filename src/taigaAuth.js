import axios from 'axios';
import dotenv from 'dotenv';
import { getAuthInfo } from './auth/context.js';
import { createLogger } from './logger.js';

dotenv.config();

const logger = createLogger('auth');

// Taiga API configuration
function getTaigaApiUrl() {
  const url = process.env.TAIGA_API_URL || 'https://api.taiga.io/api/v1';
  return url.replace(/\/+$/, '');
}

// Refresh a token shortly before it expires instead of waiting for a 401
const TOKEN_SAFETY_MS = 60 * 1000;
// Fallback when Taiga returns an opaque token without a JWT `exp` claim
const DEFAULT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const OIDC_SCOPE_DEFAULT = 'openid email';
const OIDC_DISCOVERY_TIMEOUT_MS = 15000;

// Store the auth token
let authToken = null;
let tokenExpiration = null;
let taigaRefreshToken = null;
let oidcRefreshToken = null;
let oidcTokenUser = null;
let oidcTokenEndpoint = null;
let activeMode = null;

// Per-user Taiga tokens for HTTP requests. Keyed by issuer + subject.
const USER_TOKEN_CACHE_MS = (() => {
  const seconds = Number.parseInt(
    process.env.TAIGA_MCP_TOKEN_CACHE_SECONDS || '300',
    10
  );
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 300) * 1000;
})();
const USER_TOKEN_TTL_CAP_MS = 60 * 60 * 1000;
const userTokens = new Map();
const userTokenRequests = new Map();

/**
 * Read the `exp` claim from a JWT without verifying the signature.
 * @param {string} token
 * @returns {number|null} - Expiry in milliseconds, or null if not a JWT
 */
export function decodeJwtExpiry(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function isOidcPasswordConfigured() {
  return Boolean(process.env.TAIGA_OIDC_TOKEN_URL || process.env.TAIGA_OIDC_ISSUER);
}

/**
 * Resolve which authentication flow should be used.
 *
 * Modes:
 *   token       - TAIGA_AUTH_TOKEN holds a ready-made Taiga auth token
 *   oidc-token  - TAIGA_OIDC_ACCESS_TOKEN holds a Keycloak access token
 *   oidc        - username/password are traded for a Keycloak token
 *   normal      - Taiga's built-in username/password login
 *
 * @returns {'token'|'oidc-token'|'oidc'|'normal'}
 */
export function getAuthMode() {
  const configured = (process.env.TAIGA_AUTH_MODE || 'auto').trim().toLowerCase();

  if (configured && configured !== 'auto') {
    return configured;
  }

  if (process.env.TAIGA_AUTH_TOKEN) return 'token';
  if (process.env.TAIGA_OIDC_ACCESS_TOKEN) return 'oidc-token';
  if (isOidcPasswordConfigured()) return 'oidc';
  return 'normal';
}

/**
 * Check whether enough configuration exists for the selected auth mode.
 * @returns {boolean}
 */
export function isAuthConfigured() {
  if (getAuthInfo()?.token) return true;

  switch (getAuthMode()) {
    case 'token':
      return Boolean(process.env.TAIGA_AUTH_TOKEN);
    case 'oidc-token':
      return Boolean(process.env.TAIGA_OIDC_ACCESS_TOKEN);
    case 'oidc':
    case 'normal':
      return Boolean(process.env.TAIGA_USERNAME && process.env.TAIGA_PASSWORD);
    default:
      return false;
  }
}

/**
 * Human readable description of the active auth mode (no secrets included).
 * @returns {string}
 */
export function describeAuthMode() {
  switch (getAuthMode()) {
    case 'token':
      return 'static Taiga token (TAIGA_AUTH_TOKEN)';
    case 'oidc-token':
      return 'Keycloak access token (TAIGA_OIDC_ACCESS_TOKEN)';
    case 'oidc':
      return 'OIDC password grant via Keycloak (openid login type)';
    case 'normal':
      return 'Taiga username/password login';
    default:
      return 'unknown';
  }
}

function buildAuthError(error, fallback) {
  const status = error?.response?.status;
  const data = error?.response?.data;
  const detail =
    (typeof data === 'string' && data) ||
    data?._error_message ||
    data?.detail ||
    data?.error_description ||
    data?.error ||
    error?.message;

  let message = fallback;
  if (status) message += ` (HTTP ${status})`;
  if (detail && detail !== fallback) message += `: ${detail}`;
  return new Error(message);
}

/**
 * Resolve the Keycloak token endpoint, using OIDC discovery when possible.
 * Supports both modern (`/realms/...`) and legacy (`/auth/realms/...`) issuers.
 * @returns {Promise<string>}
 */
async function resolveOidcTokenEndpoint() {
  if (oidcTokenEndpoint) return oidcTokenEndpoint;

  if (process.env.TAIGA_OIDC_TOKEN_URL) {
    oidcTokenEndpoint = process.env.TAIGA_OIDC_TOKEN_URL.trim();
    return oidcTokenEndpoint;
  }

  const issuer = (process.env.TAIGA_OIDC_ISSUER || '').trim().replace(/\/+$/, '');
  if (!issuer) {
    throw new Error(
      'OIDC authentication requires TAIGA_OIDC_TOKEN_URL or TAIGA_OIDC_ISSUER'
    );
  }

  try {
    const { data } = await axios.get(`${issuer}/.well-known/openid-configuration`, {
      timeout: OIDC_DISCOVERY_TIMEOUT_MS
    });
    if (data?.token_endpoint) {
      oidcTokenEndpoint = data.token_endpoint;
      return oidcTokenEndpoint;
    }
  } catch {
    // Discovery can be blocked; fall back to the conventional Keycloak path.
  }

  oidcTokenEndpoint = `${issuer}/protocol/openid-connect/token`;
  return oidcTokenEndpoint;
}

function storeTaigaAuth(data, mode) {
  if (!data?.auth_token) {
    throw new Error('Taiga did not return an auth_token');
  }

  authToken = data.auth_token;
  taigaRefreshToken = data.refresh || null;
  tokenExpiration = decodeJwtExpiry(authToken) || Date.now() + DEFAULT_TOKEN_TTL_MS;
  activeMode = mode;

  return authToken;
}

async function postTaigaAuth(payload) {
  const response = await axios.post(`${getTaigaApiUrl()}/auth`, payload);
  return response.data;
}

/**
 * Authenticate with Taiga's built-in login (local accounts only).
 * @param {string} username
 * @param {string} password
 * @returns {Promise<string>} - Auth token
 */
export async function authenticateNormal(username, password) {
  try {
    const data = await postTaigaAuth({ type: 'normal', username, password });
    return storeTaigaAuth(data, 'normal');
  } catch (error) {
    throw buildAuthError(error, 'Failed to authenticate with Taiga');
  }
}

/**
 * Exchange a Keycloak access token for a Taiga auth token.
 * Requires taiga-contrib-openid-auth on the Taiga backend.
 * @param {string} accessToken - Keycloak access token
 * @returns {Promise<Object>} - Raw Taiga auth response
 */
async function requestOidcExchange(accessToken) {
  const data = await postTaigaAuth({ type: 'openid', access_token: accessToken });
  if (!data?.auth_token) {
    throw new Error('Taiga did not return an auth_token');
  }
  return data;
}

/**
 * Get a Taiga token for a validated HTTP request.
 * Caches tokens per issuer + subject so multi-user servers do not share state.
 * @param {Object} authInfo
 * @returns {Promise<string>}
 */
async function getTaigaTokenForAuthInfo(authInfo) {
  if (!authInfo?.extra?.sub) {
    throw new Error('Validated access token has no subject');
  }

  const key = `${authInfo.extra.iss || 'issuer'}|${authInfo.extra.sub}`;
  const cached = userTokens.get(key);

  if (cached && Date.now() < cached.cacheUntil - TOKEN_SAFETY_MS) {
    return cached.token;
  }

  const pending = userTokenRequests.get(key);
  if (pending) return pending;

  const request = (async () => {
    try {
      const data = await requestOidcExchange(authInfo.token);
      const tokenExpiry = decodeJwtExpiry(data.auth_token);
      const cacheUntil = Math.min(
        tokenExpiry || Date.now() + USER_TOKEN_TTL_CAP_MS,
        Date.now() + USER_TOKEN_CACHE_MS
      );
      userTokens.set(key, { token: data.auth_token, cacheUntil });

      if (userTokens.size > 5000) {
        const now = Date.now();
        for (const [cacheKey, entry] of userTokens) {
          if (now >= entry.cacheUntil) userTokens.delete(cacheKey);
        }
      }

      return data.auth_token;
    } catch (error) {
      throw buildAuthError(
        error,
        'Failed to exchange the Keycloak access token with Taiga (is taiga-contrib-openid-auth installed and is the token still valid?)'
      );
    }
  })().finally(() => userTokenRequests.delete(key));

  userTokenRequests.set(key, request);
  return request;
}

/**
 * Exchange a Keycloak access token for a Taiga auth token.
 * Requires taiga-contrib-openid-auth on the Taiga backend.
 * @param {string} accessToken - Keycloak access token
 * @param {string} [mode] - Internal auth mode to remember for renewal
 * @returns {Promise<string>} - Taiga auth token
 */
export async function authenticateWithOidcAccessToken(accessToken, mode = 'oidc-token') {
  if (!accessToken) {
    throw new Error('A Keycloak access token is required');
  }

  const expiry = decodeJwtExpiry(accessToken);
  if (expiry && expiry <= Date.now()) {
    throw new Error(
      'The Keycloak access token is expired. Get a new token, or use OIDC password mode.'
    );
  }

  try {
    const data = await requestOidcExchange(accessToken);
    return storeTaigaAuth(data, mode);
  } catch (error) {
    throw buildAuthError(
      error,
      'Failed to exchange the Keycloak access token with Taiga (is taiga-contrib-openid-auth installed and is the token still valid?)'
    );
  }
}

/**
 * Trade username/password for a Keycloak access token (direct access grant).
 * @returns {Promise<string>} - Keycloak access token
 */
async function requestOidcPasswordToken(username, password) {
  const clientId = process.env.TAIGA_OIDC_CLIENT_ID;
  const oidcUsername = username || process.env.TAIGA_OIDC_USERNAME || process.env.TAIGA_USERNAME;
  const oidcPassword = password || process.env.TAIGA_OIDC_PASSWORD || process.env.TAIGA_PASSWORD;

  if (!clientId) {
    throw new Error('TAIGA_OIDC_CLIENT_ID is required for OIDC password authentication');
  }
  if (!oidcUsername || !oidcPassword) {
    throw new Error('Taiga/OIDC credentials not found in environment variables');
  }

  const tokenUrl = await resolveOidcTokenEndpoint();
  const params = new URLSearchParams({
    grant_type: 'password',
    client_id: clientId,
    username: oidcUsername,
    password: oidcPassword,
    scope: process.env.TAIGA_OIDC_SCOPE || OIDC_SCOPE_DEFAULT
  });

  if (process.env.TAIGA_OIDC_CLIENT_SECRET) {
    params.set('client_secret', process.env.TAIGA_OIDC_CLIENT_SECRET);
  }

  try {
    const { data } = await axios.post(tokenUrl, params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });

    if (!data?.access_token) {
      throw new Error('Keycloak did not return an access_token');
    }

    oidcRefreshToken = data.refresh_token || oidcRefreshToken;
    oidcTokenUser = oidcUsername;
    return data.access_token;
  } catch (error) {
    throw buildAuthError(
      error,
      'Failed to obtain a Keycloak access token (check the realm URL, Direct Access Grants, and MFA policy; use oidc-token or HTTP mode when MFA is enforced)'
    );
  }
}

async function requestOidcRefreshToken() {
  const clientId = process.env.TAIGA_OIDC_CLIENT_ID;
  if (!clientId || !oidcRefreshToken) {
    throw new Error('No OIDC refresh token available');
  }

  const tokenUrl = await resolveOidcTokenEndpoint();
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: oidcRefreshToken
  });

  if (process.env.TAIGA_OIDC_CLIENT_SECRET) {
    params.set('client_secret', process.env.TAIGA_OIDC_CLIENT_SECRET);
  }

  const { data } = await axios.post(tokenUrl, params, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  });

  if (!data?.access_token) {
    throw new Error('Keycloak did not return an access_token');
  }

  oidcRefreshToken = data.refresh_token || oidcRefreshToken;
  return data.access_token;
}

/**
 * Authenticate through Keycloak using username/password, then exchange the
 * Keycloak access token for a Taiga auth token.
 * @param {string} [username]
 * @param {string} [password]
 * @returns {Promise<string>} - Taiga auth token
 */
export async function authenticateOidc(username, password) {
  const user = username || process.env.TAIGA_OIDC_USERNAME || process.env.TAIGA_USERNAME;

  // Do not reuse a refresh token that belongs to a different user.
  if (user && oidcTokenUser && user !== oidcTokenUser) {
    oidcRefreshToken = null;
  }

  let accessToken;
  try {
    accessToken = await requestOidcRefreshToken();
  } catch {
    accessToken = await requestOidcPasswordToken(username, password);
  }

  return authenticateWithOidcAccessToken(accessToken, 'oidc');
}

/**
 * Authenticate with Taiga. Honors TAIGA_AUTH_MODE: with OIDC configured the
 * username/password is sent to Keycloak, otherwise to Taiga's local login.
 * @param {string} username - Taiga username/email or Keycloak username
 * @param {string} password - Password
 * @returns {Promise<string>} - Auth token
 */
export async function authenticate(username, password) {
  if (getAuthMode() === 'oidc') {
    return authenticateOidc(username, password);
  }
  return authenticateNormal(username, password);
}

async function refreshTaigaToken() {
  if (!taigaRefreshToken) {
    throw new Error('No Taiga refresh token available');
  }

  const response = await axios.post(`${getTaigaApiUrl()}/auth/refresh`, {
    refresh: taigaRefreshToken
  });

  if (!response.data?.auth_token) {
    throw new Error('Taiga did not return an auth_token');
  }

  authToken = response.data.auth_token;
  taigaRefreshToken = response.data.refresh || taigaRefreshToken;
  tokenExpiration = decodeJwtExpiry(authToken) || Date.now() + DEFAULT_TOKEN_TTL_MS;

  return authToken;
}

async function loginWithConfiguredMode() {
  const mode = getAuthMode();

  switch (mode) {
    case 'token': {
      const token = process.env.TAIGA_AUTH_TOKEN;
      const refresh = process.env.TAIGA_AUTH_REFRESH_TOKEN || null;
      const expiry = token ? decodeJwtExpiry(token) : null;
      const valid = token && (!expiry || expiry > Date.now());

      if (valid) {
        authToken = token;
        taigaRefreshToken = refresh;
        tokenExpiration = expiry || Date.now() + DEFAULT_TOKEN_TTL_MS;
        activeMode = 'token';
        return authToken;
      }

      // Static token is expired or missing: try the refresh token before
      // giving up, otherwise every process restart fails with an expired
      // TAIGA_AUTH_TOKEN even though TAIGA_AUTH_REFRESH_TOKEN is usable.
      if (refresh) {
        taigaRefreshToken = refresh;
        try {
          const refreshed = await refreshTaigaToken();
          activeMode = 'token';
          return refreshed;
        } catch (error) {
          throw new Error(
            `TAIGA_AUTH_TOKEN is expired and refreshing with TAIGA_AUTH_REFRESH_TOKEN failed: ${error.message}`
          );
        }
      }

      if (!token) {
        throw new Error('TAIGA_AUTH_TOKEN is not set');
      }
      throw new Error(
        'TAIGA_AUTH_TOKEN is expired. Provide a new Taiga auth token or set TAIGA_AUTH_REFRESH_TOKEN.'
      );
    }

    case 'oidc-token': {
      const token = process.env.TAIGA_OIDC_ACCESS_TOKEN;
      if (!token) {
        throw new Error('TAIGA_OIDC_ACCESS_TOKEN is not set');
      }
      return authenticateWithOidcAccessToken(token, 'oidc-token');
    }

    case 'oidc':
      return authenticateOidc(
        process.env.TAIGA_OIDC_USERNAME || process.env.TAIGA_USERNAME,
        process.env.TAIGA_OIDC_PASSWORD || process.env.TAIGA_PASSWORD
      );

    case 'normal':
      return authenticateNormal(
        process.env.TAIGA_USERNAME,
        process.env.TAIGA_PASSWORD
      );

    default:
      throw new Error(
        `Unsupported TAIGA_AUTH_MODE "${mode}". Use auto, normal, oidc, oidc-token or token.`
      );
  }
}

/**
 * Get the current auth token, refreshing or re-authenticating if necessary.
 * @returns {Promise<string>} - Auth token
 */
export async function getAuthToken() {
  // HTTP requests carry a validated bearer token. Use it per user.
  const authInfo = getAuthInfo();
  if (authInfo?.token) {
    return getTaigaTokenForAuthInfo(authInfo);
  }

  const fresh =
    authToken && tokenExpiration && Date.now() < tokenExpiration - TOKEN_SAFETY_MS;

  if (fresh) {
    return authToken;
  }

  if (authToken && taigaRefreshToken) {
    try {
      return await refreshTaigaToken();
    } catch {
      // Fall through to a full login below.
    }
  }

  if (!isAuthConfigured()) {
    throw new Error(
      'Taiga authentication is not configured. Set one of: ' +
      'TAIGA_USERNAME+TAIGA_PASSWORD (local), ' +
      'TAIGA_OIDC_USERNAME+TAIGA_OIDC_PASSWORD+TAIGA_OIDC_CLIENT_ID+TAIGA_OIDC_TOKEN_URL (OIDC), ' +
      'TAIGA_OIDC_ACCESS_TOKEN, or TAIGA_AUTH_TOKEN.'
    );
  }

  return loginWithConfiguredMode();
}

/**
 * Current auth mode, including the resolved mode after a login.
 * @returns {string|null}
 */
export function getActiveMode() {
  return activeMode;
}

/**
 * Create an axios instance with auth headers
 * @returns {Promise<import('axios').AxiosInstance>} - Axios instance with auth headers
 */
export async function createAuthenticatedClient() {
  const token = await getAuthToken();

  const client = axios.create({
    baseURL: getTaigaApiUrl(),
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  });

  // Debug-level request tracing. Method, path, status, and duration only:
  // headers and bodies can contain tokens and user content.
  client.interceptors.request.use((config) => {
    config._taigaStartedAt = Date.now();
    logger.debug(`-> ${String(config.method).toUpperCase()} ${config.url}`);
    return config;
  });

  client.interceptors.response.use(
    (response) => {
      const config = response.config;
      const elapsed = Date.now() - (config._taigaStartedAt || Date.now());
      logger.debug(
        `<- ${response.status} ${String(config.method).toUpperCase()} ${config.url} ${elapsed}ms`
      );
      return response;
    },
    (error) => {
      const config = error.config || {};
      const elapsed = Date.now() - (config._taigaStartedAt || Date.now());
      const status = error.response?.status || 'ERR';
      logger.debug(
        `<- ${status} ${String(config.method || '').toUpperCase()} ${config.url || ''} ${elapsed}ms`
          .replace(/\s+/g, ' ')
      );
      return Promise.reject(error);
    }
  );

  return client;
}
