#!/usr/bin/env node

/**
 * HTTP + MCP OAuth integration test.
 * Uses a local mock issuer and a local mock Taiga API. No external network.
 */

import http from 'node:http';
import net from 'node:net';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => resolve(server.address().port));
    server.on('error', reject);
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function taigaToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `e30.${payload}.sig`;
}

async function readRpcResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    const text = await response.text();
    const messages = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => JSON.parse(line.slice(5).trim()));
    return messages[messages.length - 1];
  }
  return response.json();
}

async function callTool(baseUrl, token, name, args = {}) {
  return fetch(baseUrl, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args }
    })
  });
}

const results = [];
function check(name, condition, extra = '') {
  results.push(`${condition ? 'PASS' : 'FAIL'} ${name}${condition ? '' : ` :: ${extra}`}`);
}

const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = await exportJWK(publicKey);
jwk.kid = 'test-key';
jwk.alg = 'RS256';
jwk.use = 'sig';

const issuerPort = await getFreePort();
const issuer = `http://127.0.0.1:${issuerPort}/realms/test`;

const issuerServer = http.createServer((req, res) => {
  const send = (body) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  if (req.url.endsWith('/.well-known/openid-configuration')) {
    return send({
      issuer,
      authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
      token_endpoint: `${issuer}/protocol/openid-connect/token`,
      userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
      jwks_uri: `${issuer}/protocol/openid-connect/certs`,
      registration_endpoint: `${issuer}/clients-registrations/openid-connect`,
      scopes_supported: ['openid', 'email'],
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['none']
    });
  }

  if (req.url.endsWith('/protocol/openid-connect/certs')) {
    return send({ keys: [jwk] });
  }

  res.writeHead(404).end();
});
await listen(issuerServer, issuerPort);

let taigaExchanges = 0;
const taigaServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && req.url === '/api/v1/auth') {
      const payload = JSON.parse(body || '{}');
      if (payload.type === 'openid' && payload.access_token) {
        taigaExchanges += 1;
        return send(200, { auth_token: taigaToken(), refresh: 'taiga-refresh' });
      }
      return send(400, { _error_message: 'invalid login type' });
    }

    if (req.method === 'GET' && req.url === '/api/v1/users/me') {
      return send(200, { id: 1, username: 'testuser', full_name: 'Test User' });
    }

    if (req.method === 'GET' && req.url.startsWith('/api/v1/projects')) {
      return send(200, [{ id: 1, name: 'Proj', slug: 'proj' }]);
    }

    send(404, { detail: 'not found' });
  });
});
const taigaPort = await listen(taigaServer);

const mcpPort = await getFreePort();
const publicUrl = `http://127.0.0.1:${mcpPort}/mcp`;
const audience = publicUrl;

process.env.MCP_TRANSPORT = 'http';
process.env.MCP_HTTP_HOST = '127.0.0.1';
process.env.MCP_HTTP_PORT = String(mcpPort);
process.env.MCP_PUBLIC_URL = publicUrl;
process.env.TAIGA_OIDC_ISSUER = issuer;
process.env.TAIGA_MCP_AUDIENCE = audience;
process.env.TAIGA_API_URL = `http://127.0.0.1:${taigaPort}/api/v1/`;
delete process.env.TAIGA_AUTH_MODE;
delete process.env.TAIGA_AUTH_TOKEN;
delete process.env.TAIGA_OIDC_ACCESS_TOKEN;
delete process.env.TAIGA_USERNAME;
delete process.env.TAIGA_PASSWORD;

const { startHttpServer } = await import('../src/http.js');
const { server } = await startHttpServer();

async function signToken({ aud = audience, exp = '5m', sub = 'user-1' } = {}) {
  return new SignJWT({
    scope: 'openid email',
    preferred_username: 'testuser',
    email: 'testuser@example.com'
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(issuer)
    .setAudience(aud)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(privateKey);
}

try {
  const prm = await fetch(
    `${publicUrl.replace('/mcp', '')}/.well-known/oauth-protected-resource/mcp`
  );
  const prmBody = await prm.json();
  check('protected resource metadata responds', prm.status === 200, prm.status);
  check('metadata names this resource', prmBody.resource === publicUrl, prmBody.resource);
  check(
    'metadata points at Keycloak',
    prmBody.authorization_servers?.[0] === issuer,
    JSON.stringify(prmBody.authorization_servers)
  );

  const asMetadata = await fetch(
    `${publicUrl.replace('/mcp', '')}/.well-known/oauth-authorization-server`
  );
  const asBody = await asMetadata.json();
  check('authorization server metadata is proxied', asBody.issuer === issuer, asBody.issuer);

  const health = await fetch(`${publicUrl.replace('/mcp', '')}/healthz`);
  check('health endpoint responds', health.status === 200, health.status);

  const crossOrigin = await fetch(publicUrl, {
    method: 'POST',
    headers: {
      origin: 'https://evil.example',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  check('cross-origin request is rejected', crossOrigin.status === 403, crossOrigin.status);

  const noAuth = await fetch(`${publicUrl}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'listProjects', arguments: {} } })
  });
  check('missing token returns 401', noAuth.status === 401, noAuth.status);
  check(
    '401 points at protected resource metadata',
    (noAuth.headers.get('www-authenticate') || '').includes('resource_metadata='),
    noAuth.headers.get('www-authenticate')
  );

  const wrongAudience = await signToken({ aud: 'https://other.example.com' });
  const wrongAud = await callTool(publicUrl, wrongAudience, 'listProjects');
  check('wrong audience returns 401', wrongAud.status === 401, wrongAud.status);

  const expired = await signToken({ exp: Math.floor(Date.now() / 1000) - 60 });
  const expiredResponse = await callTool(publicUrl, expired, 'listProjects');
  check('expired token returns 401', expiredResponse.status === 401, expiredResponse.status);

  const token = await signToken();
  const first = await callTool(publicUrl, token, 'listProjects');
  const firstBody = await readRpcResponse(first);
  check('valid token reaches the tool', first.status === 200, first.status);
  check(
    'tool returns Taiga data',
    JSON.stringify(firstBody).includes('Proj'),
    JSON.stringify(firstBody)
  );

  const second = await callTool(publicUrl, token, 'listProjects');
  await readRpcResponse(second);
  check('Taiga token is cached per user', taigaExchanges === 1, `exchanges=${taigaExchanges}`);

  const secondUser = await signToken({ sub: 'user-2' });
  const third = await callTool(publicUrl, secondUser, 'listProjects');
  await readRpcResponse(third);
  check('a second user gets a separate exchange', taigaExchanges === 2, `exchanges=${taigaExchanges}`);

  const client = new Client({ name: 'http-auth-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(publicUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }
  });

  await client.connect(transport);
  const tools = await client.listTools();
  check('SDK client completes initialize', tools.tools.length === 46, tools.tools.length);

  const sdkResult = await client.callTool({ name: 'listProjects', arguments: {} });
  check(
    'SDK client calls a tool',
    JSON.stringify(sdkResult).includes('Proj'),
    JSON.stringify(sdkResult)
  );

  const resource = await client.readResource({ uri: 'taiga://projects' });
  check(
    'SDK client reads a resource',
    JSON.stringify(resource).includes('Proj'),
    JSON.stringify(resource)
  );
  await client.close();
} finally {
  server.close();
  issuerServer.close();
  taigaServer.close();
}

console.log(results.join('\n'));
process.exit(results.some((line) => line.startsWith('FAIL')) ? 1 : 0);
