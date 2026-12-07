import express from 'express';
import cors from 'cors';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthMetadataRouter
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { createMcpServer } from './server.js';
import { createTokenVerifier, fetchOidcMetadata } from './auth/oidc.js';
import { createLogger } from './logger.js';

const logger = createLogger('http');

function splitList(value) {
  return (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function assertSecurePublicUrl(publicUrl) {
  const url = new URL(publicUrl);
  const local =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '::1' ||
    url.hostname === '[::1]';

  if (url.protocol !== 'https:' && !local) {
    throw new Error(
      `MCP_PUBLIC_URL must use HTTPS unless it points to localhost: ${publicUrl}`
    );
  }
}

function originGuard(allowedOrigins) {
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (!origin) return next();

    if (allowedOrigins.length > 0) {
      if (allowedOrigins.includes(origin)) return next();
      return res.status(403).json({ error: 'forbidden_origin' });
    }

    try {
      if (new URL(origin).host === req.headers.host) return next();
    } catch {
      // Fall through to the rejection below.
    }

    return res.status(403).json({ error: 'forbidden_origin' });
  };
}

/**
 * Start the Streamable HTTP server with MCP OAuth resource-server behaviour.
 * @returns {Promise<{ server: import('node:http').Server, publicUrl: string, issuer: string }>}
 */
export async function startHttpServer() {
  const host = process.env.MCP_HTTP_HOST || '127.0.0.1';
  const port = Number.parseInt(process.env.MCP_HTTP_PORT || '3000', 10);

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid MCP_HTTP_PORT: ${process.env.MCP_HTTP_PORT}`);
  }

  const issuer = (process.env.TAIGA_OIDC_ISSUER || '').trim().replace(/\/+$/, '');
  if (!issuer) {
    throw new Error('TAIGA_OIDC_ISSUER is required for MCP_TRANSPORT=http');
  }

  const defaultHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  const publicUrl = (
    process.env.MCP_PUBLIC_URL || `http://${defaultHost}:${port}/mcp`
  ).trim();
  assertSecurePublicUrl(publicUrl);

  const resourceUrl = new URL(publicUrl);
  const audience = (process.env.TAIGA_MCP_AUDIENCE || publicUrl).trim();
  const allowedClientIds = splitList(process.env.TAIGA_MCP_ALLOWED_CLIENT_IDS);
  const requiredScopes = splitList(process.env.TAIGA_MCP_REQUIRED_SCOPES);
  const allowedOrigins = splitList(process.env.MCP_ALLOWED_ORIGINS);

  if (!audience && allowedClientIds.length === 0) {
    throw new Error(
      'Set TAIGA_MCP_AUDIENCE, or TAIGA_MCP_ALLOWED_CLIENT_IDS as a fallback'
    );
  }

  const metadata = await fetchOidcMetadata(issuer);
  const verifier = createTokenVerifier({
    metadata,
    audience,
    allowedClientIds,
    requiredScopes
  });

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const startedAt = Date.now();
    // Keep the full path, but drop the query string.
    const path = (req.originalUrl || req.path).split('?')[0];
    res.on('finish', () => {
      logger.debug(`${req.method} ${path} ${res.statusCode} ${Date.now() - startedAt}ms`);
    });
    next();
  });
  app.use(originGuard(allowedOrigins));

  if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin: allowedOrigins,
        methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
          'Authorization',
          'Content-Type',
          'Mcp-Session-Id',
          'MCP-Protocol-Version'
        ],
        exposedHeaders: ['Mcp-Session-Id', 'WWW-Authenticate'],
        maxAge: 600
      })
    );
  }

  const jsonBody = express.json({
    limit: process.env.MCP_MAX_BODY_SIZE || '25mb'
  });

  app.get('/healthz', (req, res) => {
    res.status(200).json({ status: 'ok', transport: 'http' });
  });

  app.use(
    mcpAuthMetadataRouter({
      oauthMetadata: metadata,
      resourceServerUrl: resourceUrl,
      scopesSupported: metadata.scopes_supported || ['openid', 'email'],
      resourceName: 'Taiga MCP',
      serviceDocumentationUrl: new URL(
        process.env.MCP_DOCS_URL || `${resourceUrl.origin}/`
      )
    })
  );

  const bearer = requireBearerAuth({
    verifier,
    requiredScopes,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resourceUrl)
  });

  app.post('/mcp', bearer, jsonBody, async (req, res) => {
    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      transport.close().catch(() => {});
      server.close().catch(() => {});
    };
    res.on('close', cleanup);

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      logger.error('MCP HTTP request failed:', error.message);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32603, message: 'Internal server error' }
        });
      }
      cleanup();
    }
  });

  app.get('/mcp', bearer, (req, res) => {
    res.set('Allow', 'POST').status(405).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: 'Method not allowed' }
    });
  });

  app.delete('/mcp', bearer, (req, res) => {
    res.set('Allow', 'POST').status(405).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: 'Method not allowed' }
    });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || 500;
    res.status(status).json({
      error: status === 400 ? 'invalid_request' : 'server_error'
    });
  });

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(port, host, () => resolve(listener));
    listener.on('error', reject);
  });

  const actualPort = server.address().port;
  logger.info(`Taiga MCP HTTP server listening on http://${host}:${actualPort}/mcp`);
  logger.info(`OIDC issuer: ${metadata.issuer}`);
  logger.info(`Audience: ${audience}`);

  return { server, publicUrl, issuer: metadata.issuer };
}
