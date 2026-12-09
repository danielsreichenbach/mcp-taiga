# Installation and Authentication

This guide shows how to install `mcp-taiga` from a git checkout and configure
it for every supported authentication method and transport.

The server has two transports:

- **stdio** (default): the MCP client starts the server as a child process.
  Credentials come from the environment.
- **Streamable HTTP**: the server runs as a remote service and acts as an
  OAuth 2.1 resource server. MCP OAuth authenticates the client. Each request
  then carries a user identity that the server exchanges for a Taiga token.

## How authentication works

### stdio

The MCP client starts the server as a child process. The server reads
credentials from its environment.

The MCP specification says this about authorization:

> Implementations using an STDIO transport **SHOULD NOT** follow this
> specification, and instead retrieve credentials from the environment.

The MCP OAuth 2.1 flow (protected resource metadata, dynamic client
registration, PKCE) applies to **HTTP-based** transports. A stdio server has no
HTTP endpoint and no bearer-token handshake. The client passes secrets through
its server configuration.

### Streamable HTTP with MCP OAuth

The MCP client sends a Keycloak access token in the `Authorization: Bearer`
header. The server validates the token against Keycloak's JWKS, then exchanges
it for a Taiga token for that user.

```
MCP client ──discover──> MCP server   (protected resource metadata)
           ──discover──> Keycloak     (authorization server metadata)
           ──register──> Keycloak     (DCR, or a pre-registered client)
           ──login─────> Keycloak     (authorization code + PKCE)
           ──Bearer────> MCP server   (JWT validated via JWKS)
                          └─ POST /api/v1/auth {type:"openid", access_token}
                             └─ Taiga token, cached per user
```

The server sends the Keycloak token only to Taiga's `/auth` exchange. It does
not use the Keycloak token as the bearer token for later Taiga API calls.
The MCP security best practices forbid token passthrough.

For stdio, the server uses this process:

1. Read the configured mode and credentials from environment variables.
2. Get a Taiga auth token.
3. Send the Taiga token in the `Authorization: Bearer` header on each Taiga API
   call.
4. Keep the token in memory. Renew it before it expires.

For OIDC in stdio mode, step 2 has two parts:

1. Get a Keycloak access token. The server uses the password grant or a
   supplied token.
2. Send the Keycloak access token to Taiga's `openid` login type. The
   `taiga-contrib-openid-auth` plugin calls the Keycloak userinfo endpoint and
   returns a normal Taiga auth token.

## Install

Node.js 22 or newer is required.

### Run from source (git)

```bash
git clone https://github.com/danielsreichenbach/mcp-taiga.git
cd mcp-taiga
npm ci
cp .env.example .env
```

Edit `.env`. Then point your MCP client at `node /absolute/path/src/index.js`.

### Run with Docker

stdio mode:

```bash
docker build -t mcp-taiga .
docker run --rm -i --env-file .env mcp-taiga
```

HTTP mode:

```bash
docker run --rm -p 3000:3000 \
  -e MCP_TRANSPORT=http \
  -e MCP_HTTP_HOST=0.0.0.0 \
  -e MCP_HTTP_PORT=3000 \
  --env-file .env \
  mcp-taiga
```

Or use the compose profile:

```bash
docker compose --profile http up --build
```

Set `MCP_PUBLIC_URL`, `TAIGA_OIDC_ISSUER`, and either `TAIGA_MCP_AUDIENCE` or
`TAIGA_MCP_ALLOWED_CLIENT_IDS` in `.env`.

## Choose an authentication mode

These modes apply to stdio. For HTTP, use MCP OAuth. The table below does not
apply to HTTP requests.

| Your situation | Mode | Required variables |
|---|---|---|
| Local Taiga account with a password | `normal` | `TAIGA_USERNAME`, `TAIGA_PASSWORD` |
| OIDC, Direct Access Grants on, no MFA | `oidc` | `TAIGA_USERNAME`, `TAIGA_PASSWORD`, `TAIGA_OIDC_CLIENT_ID`, `TAIGA_OIDC_ISSUER` or `TAIGA_OIDC_TOKEN_URL` |
| OIDC with MFA, or Direct Access Grants off | `oidc-token` | `TAIGA_OIDC_ACCESS_TOKEN` |
| You already have a Taiga auth token | `token` | `TAIGA_AUTH_TOKEN` |

`oidc` uses the OAuth password grant. Keycloak can reject this grant when MFA
is enforced. Use `oidc-token` for stdio with MFA.

HTTP mode does not use the password grant. It uses the authorization code flow.
Keycloak shows the MFA prompt in the browser. MFA does not block HTTP mode.

`TAIGA_AUTH_MODE` selects the mode. The default is `auto`. Auto detection uses
this order:

1. `TAIGA_AUTH_TOKEN` present: `token`
2. `TAIGA_OIDC_ACCESS_TOKEN` present: `oidc-token`
3. `TAIGA_OIDC_TOKEN_URL` or `TAIGA_OIDC_ISSUER` present: `oidc`
4. Otherwise: `normal`

Set `TAIGA_AUTH_MODE=normal` to force local login when OIDC is also configured.

For the `token` mode, see [Get a Taiga auth token from the browser](#get-a-taiga-auth-token-from-the-browser).

## Get a Taiga auth token from the browser

The `token` mode needs a Taiga auth token. Copy it from your browser after you
log in. This mode works when the password grant cannot work. An account that
requires MFA is one example.

1. Log in to your Taiga instance. Every login method works. OIDC with MFA
   works too.
2. Open the browser developer tools. Select the **Network** tab.
3. Find the request `POST /api/v1/auth`. It is the last request of the login
   flow.
4. Open the **Response** tab. The response body contains `auth_token` and
   `refresh`.
5. Copy both values.

If you do not find the request, log in again and repeat the steps.

Set `TAIGA_AUTH_TOKEN` to the value of `auth_token`. Set
`TAIGA_AUTH_REFRESH_TOKEN` to the value of `refresh`.

The server renews the auth token with the refresh token. You do not need to
copy a new token every day. Taiga auth tokens usually expire after 24 hours.

If you do not set a refresh token, the server stops when the auth token
expires. You must then copy a new token.

## Environment variable reference

These variables apply to stdio. HTTP mode adds `MCP_*` and `TAIGA_MCP_*`
variables. See [HTTP environment variables](#http-environment-variables).

| Variable | Required for | Default | Description |
|---|---|---|---|
| `TAIGA_API_URL` | All modes | `https://api.taiga.io/api/v1` | Taiga API base URL. Include `/api/v1`. Do not add a trailing slash. |
| `TAIGA_AUTH_MODE` | No | `auto` | `auto`, `normal`, `oidc`, `oidc-token`, or `token`. |
| `TAIGA_USERNAME` | `normal`, `oidc` | none | Taiga username or Keycloak username. |
| `TAIGA_PASSWORD` | `normal`, `oidc` | none | Taiga password or Keycloak password. |
| `TAIGA_AUTH_TOKEN` | `token` | none | A ready-made Taiga auth token. |
| `TAIGA_AUTH_REFRESH_TOKEN` | No | none | The Taiga refresh token that belongs to `TAIGA_AUTH_TOKEN`. The server uses it to renew the auth token. |
| `TAIGA_OIDC_ACCESS_TOKEN` | `oidc-token` | none | A ready-made Keycloak access token. |
| `TAIGA_OIDC_ISSUER` | `oidc` | none | Keycloak issuer URL, for example `https://sso.example.com/realms/taiga`. |
| `TAIGA_OIDC_TOKEN_URL` | `oidc` | none | Full token endpoint URL. Use this when discovery is blocked. |
| `TAIGA_OIDC_CLIENT_ID` | `oidc` | none | Keycloak client ID. Use the same client as the Taiga plugin. |
| `TAIGA_OIDC_CLIENT_SECRET` | No | none | Client secret. Required for confidential clients. |
| `TAIGA_OIDC_SCOPE` | No | `openid email` | Scopes for the password grant. Keep `email`. |
| `TAIGA_OIDC_USERNAME` | No | `TAIGA_USERNAME` | Keycloak username when it differs from the Taiga username. |
| `TAIGA_OIDC_PASSWORD` | No | `TAIGA_PASSWORD` | Keycloak password when it differs from the Taiga password. |
| `LOG_LEVEL` | No | `info` | Log threshold: `error`, `warn`, `info`, `debug`, or `silent`. All logs go to stderr. |

The server finds the token endpoint from
`{TAIGA_OIDC_ISSUER}/.well-known/openid-configuration`. If discovery fails, it
tries `{TAIGA_OIDC_ISSUER}/protocol/openid-connect/token`.

Keycloak 17 and newer use `/realms/...`. Older Keycloak versions use
`/auth/realms/...`. Set the issuer to match your server.

## Client configuration

These configurations use stdio. For remote HTTP, see
[Point a client at the server](#point-a-client-at-the-server).

### Claude Desktop

Edit `claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "taiga": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-taiga/src/index.js"],
      "env": {
        "TAIGA_API_URL": "https://taiga.example.com/api/v1",
        "TAIGA_AUTH_MODE": "oidc",
        "TAIGA_USERNAME": "your-keycloak-username",
        "TAIGA_PASSWORD": "your-keycloak-password",
        "TAIGA_OIDC_CLIENT_ID": "taiga",
        "TAIGA_OIDC_CLIENT_SECRET": "your-client-secret",
        "TAIGA_OIDC_ISSUER": "https://sso.example.com/realms/your-realm",
        "TAIGA_OIDC_SCOPE": "openid email"
      }
    }
  }
}
```

### Claude Code

Add the server with the CLI. Put `--env` flags after the server name.

```bash
claude mcp add taiga \
  --env TAIGA_API_URL=https://taiga.example.com/api/v1 \
  --env TAIGA_AUTH_MODE=oidc \
  --env TAIGA_USERNAME=your-keycloak-username \
  --env TAIGA_PASSWORD=your-keycloak-password \
  --env TAIGA_OIDC_CLIENT_ID=taiga \
  --env TAIGA_OIDC_CLIENT_SECRET=your-client-secret \
  --env TAIGA_OIDC_ISSUER=https://sso.example.com/realms/your-realm \
  --env TAIGA_OIDC_SCOPE="openid email" \
  -- node /absolute/path/to/mcp-taiga/src/index.js
```

Alternatively, add this entry to `.mcp.json`:

```json
{
  "mcpServers": {
    "taiga": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-taiga/src/index.js"],
      "env": {
        "TAIGA_API_URL": "https://taiga.example.com/api/v1",
        "TAIGA_AUTH_TOKEN": "your-taiga-token"
      }
    }
  }
}
```

### OpenCode

OpenCode V2 uses `mcp.servers`. Add this entry to `opencode.json` or
`opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taiga": {
        "type": "local",
        "command": ["node", "/absolute/path/to/mcp-taiga/src/index.js"],
        "environment": {
          "TAIGA_API_URL": "https://taiga.example.com/api/v1",
          "TAIGA_AUTH_MODE": "oidc",
          "TAIGA_USERNAME": "{env:TAIGA_USERNAME}",
          "TAIGA_PASSWORD": "{env:TAIGA_PASSWORD}",
          "TAIGA_OIDC_CLIENT_ID": "taiga",
          "TAIGA_OIDC_CLIENT_SECRET": "{env:TAIGA_OIDC_CLIENT_SECRET}",
          "TAIGA_OIDC_ISSUER": "https://sso.example.com/realms/your-realm",
          "TAIGA_OIDC_SCOPE": "openid email"
        }
      }
    }
  }
}
```

Use `{env:NAME}` to read a variable from your shell. Do not write secrets in
the file.

### Docker

```json
{
  "mcpServers": {
    "taiga": {
      "command": "docker",
      "args": [
        "run", "--rm", "-i",
        "--env-file", "/absolute/path/to/.env",
        "mcp-taiga:latest"
      ]
    }
  }
}
```

## Run as an HTTP server with MCP OAuth

Set `MCP_TRANSPORT=http`. The server starts Streamable HTTP at `/mcp`.

```bash
MCP_TRANSPORT=http \
MCP_HTTP_HOST=0.0.0.0 \
MCP_HTTP_PORT=3000 \
MCP_PUBLIC_URL=https://mcp.example.com/mcp \
TAIGA_API_URL=https://taiga.example.com/api/v1 \
TAIGA_OIDC_ISSUER=https://sso.example.com/realms/your-realm \
TAIGA_MCP_AUDIENCE=https://mcp.example.com/mcp \
node src/index.js
```

You can also run `npm run start:http`.

### Run as a systemd user service

On a workstation, run the server as a systemd user service. The service starts
when the user logs in. It restarts after a crash. Every MCP client on the
machine can then sign in through Keycloak.

**1. Create the environment file.**

Store the configuration in `~/.config/mcp-taiga/mcp-taiga.env`. Keep the file
outside the repository so it never reaches Git:

```bash
mkdir -p ~/.config/mcp-taiga
```

```ini
# ~/.config/mcp-taiga/mcp-taiga.env
MCP_TRANSPORT=http
MCP_HTTP_HOST=127.0.0.1
MCP_HTTP_PORT=8766
MCP_PUBLIC_URL=http://127.0.0.1:8766/mcp
TAIGA_API_URL=https://taiga.example.com/api/v1
TAIGA_OIDC_ISSUER=https://sso.example.com/realms/your-realm
TAIGA_MCP_ALLOWED_CLIENT_IDS=taiga
```

Restrict the file to the owner:

```bash
chmod 600 ~/.config/mcp-taiga/mcp-taiga.env
```

Notes on this file:

- `MCP_HTTP_HOST=127.0.0.1` keeps the server on the loopback interface. Only
  local clients can reach it. No TLS termination is required.
- The server accepts an `http` `MCP_PUBLIC_URL` only for a local address. A
  non-local public URL must use HTTPS.
- `TAIGA_MCP_ALLOWED_CLIENT_IDS=taiga` accepts tokens from the `taiga`
  Keycloak client. This is the minimal setup: the client needs only the
  `openid` and `email` scopes, no Keycloak scope changes. For stricter
  binding, set `TAIGA_MCP_AUDIENCE` and add an audience mapper (see
  [Restrict tokens to this server](#5-restrict-tokens-to-this-server-http-mode)).

**2. Create the unit file.**

Create `~/.config/systemd/user/mcp-taiga.service`:

```ini
[Unit]
Description=Taiga MCP Server (streamable-http, MCP OAuth)
After=network.target

[Service]
Type=simple
EnvironmentFile=%h/.config/mcp-taiga/mcp-taiga.env
ExecStart=%h/.local/share/mise/installs/node/24/bin/node %h/Repos/github.com/danielsreichenbach/mcp-taiga/src/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

`%h` expands to the home directory of the user. Adapt `ExecStart` to your
system:

- The first path is the Node.js binary. This example uses the Node.js 24
  installation managed by mise. Any Node.js 22 or newer binary works.
- The second path is the repository checkout that contains `src/index.js`.

**3. Enable and start the service.**

```bash
systemctl --user daemon-reload
systemctl --user enable --now mcp-taiga.service
```

**4. Verify the service.**

```bash
systemctl --user status mcp-taiga.service
journalctl --user -u mcp-taiga.service -n 20
curl -s http://127.0.0.1:8766/healthz
```

The startup log shows the listen URL, the OIDC issuer, and the audience:

```
Taiga MCP HTTP server listening on http://127.0.0.1:8766/mcp
OIDC issuer: https://sso.example.com/realms/your-realm
Audience: http://127.0.0.1:8766/mcp
```

A systemd user service runs inside the user session. It stops when the last
session of the user ends. MCP clients usually run in the same session, so this
is normally not a problem. Run `loginctl enable-linger $USER` when the service
must start before the first login.

### HTTP environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `MCP_TRANSPORT` | Yes | `stdio` | Set to `http`. |
| `MCP_HTTP_HOST` | No | `127.0.0.1` | Bind address. Use `0.0.0.0` in a container. |
| `MCP_HTTP_PORT` | No | `3000` | Listen port. |
| `MCP_PUBLIC_URL` | No | `http://host:port/mcp` | Public URL of the `/mcp` endpoint. Use HTTPS in production. |
| `MCP_ALLOWED_ORIGINS` | No | same origin | Comma-separated browser origins. |
| `MCP_MAX_BODY_SIZE` | No | `25mb` | Maximum JSON body size. Attachments use base64. |
| `MCP_ATTACHMENT_UPLOAD_DIR` | No | service working directory | Root for `filePath` uploads in HTTP mode. Paths outside it are rejected. |
| `MCP_ATTACHMENT_DOWNLOAD_DIR` | No | service working directory | Root for `downloadAttachment` save paths in HTTP mode. Paths outside it are rejected. |
| `MCP_DOCS_URL` | No | server root | Documentation URL in the metadata. |
| `TAIGA_OIDC_ISSUER` | Yes | none | Keycloak issuer URL. |
| `TAIGA_MCP_AUDIENCE` | No | `MCP_PUBLIC_URL` | Token audience. It must match the Keycloak audience mapper. |
| `TAIGA_MCP_ALLOWED_CLIENT_IDS` | No | none | Allowed `azp` values. Valid on its own; needs no Keycloak scope changes. |
| `TAIGA_MCP_REQUIRED_SCOPES` | No | none | Comma-separated scopes the token must contain. |
| `TAIGA_MCP_TOKEN_CACHE_SECONDS` | No | `300` | How long to cache a Taiga token per user. |
| `TAIGA_API_URL` | Yes | `https://api.taiga.io/api/v1` | Taiga API base URL. |

The server validates the token signature, issuer, expiry, audience, and
configured scopes. It rejects a token that has no `sub` claim.

### Endpoints

| Endpoint | Purpose |
|---|---|
| `POST /mcp` | Streamable HTTP MCP endpoint. Requires a bearer token. |
| `GET /healthz` | Health check. No authentication. |
| `GET /.well-known/oauth-protected-resource/mcp` | Protected resource metadata. |
| `GET /.well-known/oauth-authorization-server` | Keycloak authorization server metadata. |

The server is stateless. It does not issue `Mcp-Session-Id` headers. `GET` and
`DELETE` on `/mcp` return 405.

### Point a client at the server

OpenCode V2:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taiga": {
        "type": "remote",
        "url": "https://mcp.example.com/mcp"
      }
    }
  }
}
```

OpenCode uses OAuth by default for remote servers. Run `/mcps` to sign in. If
Keycloak dynamic registration is off, add `oauth.client_id`.

For the local systemd service, pre-register the client. This configuration
reuses the `taiga` Keycloak client and pins the loopback callback port:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "taiga": {
        "type": "remote",
        "url": "http://127.0.0.1:8766/mcp",
        "oauth": {
          "client_id": "taiga",
          "client_secret": "{env:TAIGA_OIDC_CLIENT_SECRET}",
          "scope": "openid email",
          "callback_port": 19876,
          "redirect_uri": "http://127.0.0.1:19876/callback"
        }
      }
    }
  }
}
```

Register `http://127.0.0.1:19876/callback` as a valid redirect URI of the
`taiga` client in Keycloak. Keep the client secret in an environment variable.
Do not write the secret into the configuration file.

Claude Code:

```bash
claude mcp add --transport http taiga https://mcp.example.com/mcp
```

Then run `/mcp` and complete the sign-in. For a local service, use the loopback
URL `http://127.0.0.1:8766/mcp`. Claude Code registers a dynamic client, so
configure dynamic client registration or a pre-registered client first (see
step 6).

#### Headless clients

The authorization code flow needs a browser once. MFA runs in that browser.

If a client cannot open a browser, pass a Keycloak token in a header. Disable
OAuth for that client.

OpenCode example:

```jsonc
{
  "mcp": {
    "servers": {
      "taiga": {
        "type": "remote",
        "url": "https://mcp.example.com/mcp",
        "oauth": false,
        "headers": {
          "Authorization": "Bearer {env:TAIGA_MCP_TOKEN}"
        }
      }
    }
  }
}
```

Get the token from a device flow or from the Taiga web session. The token must
contain the audience that `TAIGA_MCP_AUDIENCE` names. Replace the token when it
expires. For long-running jobs, refresh the token outside this server.

### TLS and network

Terminate TLS at a reverse proxy. Forward `/mcp` and the OAuth metadata paths
to this server. Do not expose the container port directly to the internet.

- Keep `MCP_HTTP_HOST=127.0.0.1` when a local proxy runs on the same host.
- Set `MCP_PUBLIC_URL` to the external HTTPS URL.
- Set `MCP_ALLOWED_ORIGINS` only for browser-based clients.
- The server rejects non-local `MCP_PUBLIC_URL` values that use HTTP.

Caddy example:

```
mcp.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Nginx example. Disable buffering for SSE responses:

```nginx
server {
  listen 443 ssl;
  server_name mcp.example.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 3600s;
  }
}
```

### Per-user Taiga tokens

The server caches one Taiga token per `issuer + subject`. The default cache
time is 300 seconds. The cache ends earlier when the Taiga token expires.

The cache avoids a Keycloak userinfo call and a Taiga login on every MCP call.
A disabled Keycloak user can still use a cached Taiga token until the cache
entry expires. Lower `TAIGA_MCP_TOKEN_CACHE_SECONDS` to shorten that window.

## Keycloak setup

These steps apply to the Taiga OIDC plugin and to this MCP server.

### 1. Get the issuer URL

Open the Keycloak admin console. Select your realm. Copy the realm URL:

```
https://sso.example.com/realms/your-realm
```

Check the discovery document:

```bash
curl -s https://sso.example.com/realms/your-realm/.well-known/openid-configuration
```

The response contains `token_endpoint` and `userinfo_endpoint`. The Taiga
plugin uses the userinfo endpoint. This server uses the token endpoint.

For a self-hosted Taiga instance, read `https://<taiga-host>/conf.json`.
`openidAuth` contains the realm. `openidClientId` contains the client ID. Both
values are public.

### 2. Configure the client

1. Open **Clients** and select the client that Taiga uses.
2. Set **Client authentication** to on for a confidential client.
3. Turn on **Direct access grants** only for stdio mode `oidc`.
4. Add `email` to the client scopes. Taiga matches users by email.
5. If the client is confidential, copy the secret to
   `TAIGA_OIDC_CLIENT_SECRET`.

If your organization enforces MFA, keep Direct Access Grants off. The direct
grant can bypass the browser MFA step. Use stdio mode `oidc-token` or HTTP mode.
HTTP mode uses the authorization code flow with PKCE. It does not use Direct
Access Grants.

### 3. Configure the Taiga backend

The Taiga backend needs these settings. They are part of
`taiga-contrib-openid-auth`:

```
ENABLE_OPENID=True
OPENID_CLIENT_ID=taiga
OPENID_CLIENT_SECRET=your-client-secret
OPENID_USER_URL=https://sso.example.com/realms/your-realm/protocol/openid-connect/userinfo
OPENID_TOKEN_URL=https://sso.example.com/realms/your-realm/protocol/openid-connect/token
OPENID_SCOPE=openid email
```

The MCP client ID must match `OPENID_CLIENT_ID`.

### 4. Allow the user

The Taiga plugin links users in this order:

1. By the Keycloak `sub` claim.
2. By the email address.
3. By creating a new Taiga user when `PUBLIC_REGISTER_ENABLED=True`.

Set `PUBLIC_REGISTER_ENABLED=True`, or create the Taiga user with the same email
address first.

### 5. Restrict tokens to this server (HTTP mode)

The MCP server must reject tokens issued for other services. A token passes
when its `aud` claim contains the audience, or when its client ID (`azp`) is
allow-listed. Set at least one of the two.

**Client-ID allow-list (minimal setup).** Set `TAIGA_MCP_ALLOWED_CLIENT_IDS`
to the client IDs that may call the server. The server accepts any valid
token from those clients. No Keycloak scope changes are needed; the client
only needs the `openid` and `email` scopes.

**Audience mapper (stronger binding).** Set `TAIGA_MCP_AUDIENCE` to the
resource identifier and make Keycloak put it into the token's `aud` claim:

1. Open **Client scopes** and create a client scope named `mcp-taiga-audience`.
2. Add a mapper of type **Audience**.
3. Set **Included Custom Audience** to your `TAIGA_MCP_AUDIENCE` value.
4. Add the mapper to the access token only, not the ID token.
5. Open **Client scopes** and add `mcp-taiga-audience` to the realm default
   client scopes.

Use a realm default scope. Clients that register through DCR then get the
audience mapper automatically.

### 6. Allow MCP clients (HTTP mode)

Use one of these options:

**Pre-register each client.** Create a Keycloak client for the MCP client. Make
it a public client. Enable PKCE with `S256`. Add the client redirect URIs. Set
the client ID in the MCP client.

**Use dynamic client registration.** The realm discovery advertises the
registration endpoint. To enable it:

1. Open **Realm settings** then **Client registration** then **Anonymous**.
2. Add trusted hosts. Include `127.0.0.1`, `localhost`, and your client hosts.
3. Allow the `openid` and `email` scopes.
4. Restrict redirect URIs to the loopback and callback URLs your clients use.

Anonymous DCR is off by default in Keycloak. Do not enable it without trusted
hosts and a redirect policy.

MCP clients usually use a loopback callback with a random port. Add the exact
callback URL that the client shows during sign-in.

## Example for a Keycloak environment

These values are examples. The Keycloak realm is `example-realm`.
The client ID is `taiga`. You can confirm both in
`https://taiga.example.com/conf.json`.

```json
{
  "mcpServers": {
    "taiga": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-taiga/src/index.js"],
      "env": {
        "TAIGA_API_URL": "https://taiga.example.com/api/v1",
        "TAIGA_AUTH_MODE": "oidc",
        "TAIGA_USERNAME": "your-keycloak-username",
        "TAIGA_PASSWORD": "your-keycloak-password",
        "TAIGA_OIDC_CLIENT_ID": "taiga",
        "TAIGA_OIDC_CLIENT_SECRET": "your-client-secret",
        "TAIGA_OIDC_ISSUER": "https://sso.example.com/realms/example-realm",
        "TAIGA_OIDC_SCOPE": "openid email"
      }
    }
  }
}
```

For mode `oidc-token`, use this environment:

```json
{
  "TAIGA_API_URL": "https://taiga.example.com/api/v1",
  "TAIGA_AUTH_MODE": "oidc-token",
  "TAIGA_OIDC_ACCESS_TOKEN": "eyJhbGciOi..."
}
```

Get the token from the browser:

1. Log in to `https://taiga.example.com`.
2. Open the browser developer tools.
3. Open the **Network** tab.
4. Find the request to `https://sso.example.com/realms/example-realm/protocol/openid-connect/token`.
5. Copy `access_token` from the response.

Keycloak access tokens are short-lived. Repeat this step when the token
expires. You can also call the `authenticate` tool and pass `accessToken`.

### HTTP with OAuth

Run the server with these values:

```bash
MCP_TRANSPORT=http
MCP_HTTP_HOST=127.0.0.1
MCP_HTTP_PORT=3000
MCP_PUBLIC_URL=https://<MCP_HOST>/mcp
TAIGA_API_URL=https://taiga.example.com/api/v1
TAIGA_OIDC_ISSUER=https://sso.example.com/realms/example-realm
TAIGA_MCP_AUDIENCE=https://<MCP_HOST>/mcp
```

Set `MCP_ALLOWED_ORIGINS` only if a browser-based MCP client connects.

Point OpenCode at the server:

```jsonc
{
  "mcp": {
    "servers": {
      "taiga": {
        "type": "remote",
        "url": "https://<MCP_HOST>/mcp"
      }
    }
  }
}
```

Point Claude Code at the server:

```bash
claude mcp add --transport http taiga https://<MCP_HOST>/mcp
```

## Verify the configuration

### Check credentials without an MCP client

Run this command from the repository. It loads `.env`, gets a token, and prints
a short prefix.

```bash
node --env-file=.env -e "import('./src/taigaAuth.js').then(async (m) => { const t = await m.getAuthToken(); console.log(m.describeAuthMode(), t.slice(0, 24) + '...'); })"
```

### Check through the MCP client

1. Start your MCP client.
2. Ask the agent to call `authenticate`.
3. Ask the agent to call `listProjects`.

A successful call returns the current Taiga user. A failed call returns the
reason.

### Check the HTTP endpoint

```bash
curl -s https://mcp.example.com/healthz
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/mcp
curl -si -X POST https://mcp.example.com/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The last command must return 401. The response must include a
`WWW-Authenticate` header with `resource_metadata=`.

Run the offline HTTP and OAuth test:

```bash
npm run test:http
```

### Check the Keycloak token endpoint

```bash
curl -s -X POST \
  "https://sso.example.com/realms/your-realm/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=password" \
  -d "client_id=taiga" \
  -d "client_secret=your-client-secret" \
  -d "username=your-keycloak-username" \
  -d "password=your-keycloak-password" \
  -d "scope=openid email"
```

The response must contain `access_token`. Use shell variables for the password
to keep it out of your shell history.

## Troubleshooting

| Error | Cause | Fix |
|---|---|---|
| `invalid login type` | Taiga does not have the `openid` login type. | Install and enable `taiga-contrib-openid-auth`. Restart the Taiga backend. |
| `Failed to obtain a Keycloak access token (HTTP 400): invalid_grant` | Wrong username or password, MFA is enforced, or the account is not fully set up. | Check the credentials. With MFA, use `oidc-token` for stdio, or use HTTP mode. |
| `unauthorized_client` | Direct Access Grants are off for the client. | Turn them on for stdio `oidc`, or use `oidc-token` or HTTP mode. |
| `invalid_client` | Wrong client ID or secret. | Check `TAIGA_OIDC_CLIENT_ID` and `TAIGA_OIDC_CLIENT_SECRET`. |
| `Failed to exchange the Keycloak access token with Taiga` | The token expired, or Taiga rejected it. | Get a new token. Check the Taiga backend logs. |
| `Sorry, was unable to locate user` | Taiga has no matching user and public registration is off. | Set `PUBLIC_REGISTER_ENABLED=True`, or create the Taiga user with the same email. |
| `401` from Taiga API calls | The token expired, or the token is for another Taiga instance. | Check `TAIGA_API_URL`. Renew static tokens. |
| Discovery returns 404 | Wrong issuer, or discovery is blocked. | Set `TAIGA_OIDC_TOKEN_URL` to the full token endpoint. |
| `self-signed certificate` | Node.js rejects the internal CA. | Set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. |
| `TAIGA_AUTH_TOKEN is expired` | A static token passed its `exp` time. | Set `TAIGA_AUTH_REFRESH_TOKEN` so the server renews the token. Or get a new Taiga token. |
| `The Keycloak access token is expired` | A static Keycloak token passed its `exp` time. | Get a new Keycloak token. |
| `Access token is not intended for this server` | The `aud` claim has no MCP resource, or `TAIGA_MCP_AUDIENCE` does not match the mapper. | Add the audience mapper. Or set `TAIGA_MCP_ALLOWED_CLIENT_IDS`. |
| `Invalid access token: "iss" claim` | The token comes from another issuer. | Check `TAIGA_OIDC_ISSUER` and the realm. |
| `Client registration not permitted` | Anonymous DCR is off in Keycloak. | Enable the registration policy, or pre-register the client. |
| `invalid_redirect_uri` | The client callback is not registered. | Add the exact callback URL to the Keycloak client. |
| `OIDC discovery failed` | The issuer URL is wrong, or Keycloak is unreachable. | Test the discovery URL with `curl`. |
| `MCP_PUBLIC_URL must use HTTPS` | A non-local public URL uses HTTP. | Use HTTPS, or a localhost URL for development. |
| `405 Method Not Allowed` on `GET /mcp` | The HTTP server is stateless. | Use `POST /mcp`. |
| `401` with a valid login | Audience or scope check failed. | Check `TAIGA_MCP_AUDIENCE` and `TAIGA_MCP_REQUIRED_SCOPES`. |

## Security notes

- The server keeps tokens in memory. It does not write tokens to disk.
- Treat every token and password as a secret. Do not commit `.env`.
- Prefer client environment injection over a file on shared machines.
- Use short-lived Keycloak tokens where possible.
- Use HTTPS for `TAIGA_API_URL`, the issuer, and the token endpoint.
- `oidc` mode stores a password in the client configuration. `oidc-token` mode
  avoids this. `oidc-token` needs a new token when it expires.
- In HTTP mode, terminate TLS at a reverse proxy.
- In HTTP mode, file uploads and downloads are limited to
  `MCP_ATTACHMENT_UPLOAD_DIR` and `MCP_ATTACHMENT_DOWNLOAD_DIR`. Set both to
  dedicated directories.
- Keep `MCP_HTTP_HOST=127.0.0.1` when a local proxy runs on the same host.
- Keep at least one token check on: the audience mapper or the client-ID
  allow-list.
- Restrict Keycloak DCR with trusted hosts and allowed redirect URIs.
- The Taiga token cache keeps working after a Keycloak user is disabled. Lower
  `TAIGA_MCP_TOKEN_CACHE_SECONDS` to shorten this window.
