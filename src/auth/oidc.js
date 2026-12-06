import { createRemoteJWKSet, jwtVerify } from 'jose';
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';

const DISCOVERY_TIMEOUT_MS = 10000;

/**
 * Fetch the OpenID Connect discovery document for an issuer.
 * @param {string} issuer
 * @returns {Promise<Object>}
 */
export async function fetchOidcMetadata(issuer) {
  const base = issuer.replace(/\/+$/, '');
  const url = `${base}/.well-known/openid-configuration`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' }
    });

    if (!response.ok) {
      throw new Error(`OIDC discovery failed (HTTP ${response.status}) at ${url}`);
    }

    const metadata = await response.json();
    if (!metadata.issuer || !metadata.jwks_uri) {
      throw new Error(`OIDC metadata at ${url} has no issuer or jwks_uri`);
    }

    return metadata;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create an MCP token verifier backed by the issuer's JWKS.
 *
 * A token is accepted when its issuer and signature are valid, it has not
 * expired, and either its audience contains `audience` or its client ID is in
 * `allowedClientIds`. One of these checks must be configured.
 *
 * @param {Object} options
 * @param {Object} options.metadata - OIDC discovery document
 * @param {string} [options.audience] - Required audience (resource identifier)
 * @param {string[]} [options.allowedClientIds] - Allowed `azp`/`client_id` values
 * @param {string[]} [options.requiredScopes]
 * @returns {{ verifyAccessToken: (token: string) => Promise<Object> }}
 */
export function createTokenVerifier({
  metadata,
  audience,
  allowedClientIds = [],
  requiredScopes = []
}) {
  if (!audience && allowedClientIds.length === 0) {
    throw new Error(
      'Token verification needs TAIGA_MCP_AUDIENCE or TAIGA_MCP_ALLOWED_CLIENT_IDS'
    );
  }

  const jwks = createRemoteJWKSet(new URL(metadata.jwks_uri));

  return {
    async verifyAccessToken(token) {
      let payload;

      try {
        ({ payload } = await jwtVerify(token, jwks, {
          issuer: metadata.issuer,
          clockTolerance: 5
        }));
      } catch (error) {
        throw new InvalidTokenError(`Invalid access token: ${error.message}`);
      }

      if (!payload.sub) {
        throw new InvalidTokenError('Access token has no sub claim');
      }

      const audiences = Array.isArray(payload.aud)
        ? payload.aud
        : payload.aud
          ? [payload.aud]
          : [];
      const clientId = payload.azp || payload.client_id || '';
      const audienceOk = audience ? audiences.includes(audience) : false;
      const clientOk = allowedClientIds.includes(clientId);

      if (!audienceOk && !clientOk) {
        throw new InvalidTokenError(
          `Access token is not intended for this server (aud=${audiences.join(',') || 'none'}, azp=${clientId || 'none'})`
        );
      }

      const scopes =
        typeof payload.scope === 'string'
          ? payload.scope.split(' ').filter(Boolean)
          : [];
      const missingScopes = requiredScopes.filter((scope) => !scopes.includes(scope));

      if (missingScopes.length > 0) {
        throw new InvalidTokenError(
          `Access token is missing scopes: ${missingScopes.join(', ')}`
        );
      }

      return {
        token,
        clientId,
        scopes,
        expiresAt: typeof payload.exp === 'number' ? payload.exp : undefined,
        extra: {
          sub: payload.sub,
          iss: payload.iss,
          username: payload.preferred_username,
          email: payload.email,
          name: payload.name
        }
      };
    }
  };
}
