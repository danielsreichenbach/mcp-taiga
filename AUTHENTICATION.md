# Installation and Authentication

This guide shows how to install `taiga-mcp-server` and configure it for every
supported authentication method. It also explains why this MCP server uses
environment variables instead of MCP OAuth.

## How authentication works

`taiga-mcp-server` uses the MCP **stdio** transport. The MCP client starts the
server as a child process. The server reads credentials from its environment.

The MCP specification says this about authorization:

> Implementations using an STDIO transport **SHOULD NOT** follow this
> specification, and instead retrieve credentials from the environment.

The MCP OAuth 2.1 flow (protected resource metadata, dynamic client
registration, PKCE) applies to **HTTP-based** transports. A stdio server has no
HTTP endpoint and no bearer-token handshake. The client passes secrets through
its server configuration.

The server uses this process:

1. Read the configured mode and credentials from environment variables.
2. Get a Taiga auth token.
3. Send the Taiga token in the `Authorization: Bearer` header on each Taiga API
   call.
4. Keep the token in memory. Renew it before it expires.

For OIDC, step 2 has two parts:

1. Get a Keycloak access token. The server uses the password grant or a
   supplied token.
2. Send the Keycloak access token to Taiga's `openid` login type. The
   `taiga-contrib-openid-auth` plugin calls the Keycloak userinfo endpoint and
   returns a normal Taiga auth token.

The server exchanges the Keycloak token. It does not pass the Keycloak token to
the Taiga API. The MCP security best practices forbid token passthrough.

### Remote HTTP deployments

This server does not implement the Streamable HTTP transport. It cannot run as
a remote MCP server. If you add an HTTP transport later, that transport must
implement OAuth 2.1 as a resource server. The Taiga credential remains separate.

## Install

Node.js 18 or newer is required. The MCP SDK requires Node.js 18.

### Run with npx (no install)

```bash
npx -y taiga-mcp-server
```

The process waits for MCP messages on stdin. You do not run it by hand. Your
MCP client starts it.

### Install globally

```bash
npm install -g taiga-mcp-server
taiga-mcp
```

### Run from source

```bash
git clone https://github.com/greddy7574/taigaMcpServer.git
cd taigaMcpServer
npm ci
cp .env.example .env
```

Edit `.env`. Then point your MCP client at `node /absolute/path/src/index.js`.

### Run with Docker

```bash
docker build -t taiga-mcp-server .
docker run --rm -i --env-file .env taiga-mcp-server
```

## Choose an authentication mode

| Your situation | Mode | Required variables |
|---|---|---|
| Local Taiga account with a password | `normal` | `TAIGA_USERNAME`, `TAIGA_PASSWORD` |
| OIDC, Keycloak client allows Direct Access Grants | `oidc` | `TAIGA_USERNAME`, `TAIGA_PASSWORD`, `TAIGA_OIDC_CLIENT_ID`, `TAIGA_OIDC_ISSUER` or `TAIGA_OIDC_TOKEN_URL` |
| OIDC with MFA, or Direct Access Grants disabled | `oidc-token` | `TAIGA_OIDC_ACCESS_TOKEN` |
| You already have a Taiga auth token | `token` | `TAIGA_AUTH_TOKEN` |

`TAIGA_AUTH_MODE` selects the mode. The default is `auto`. Auto detection uses
this order:

1. `TAIGA_AUTH_TOKEN` present: `token`
2. `TAIGA_OIDC_ACCESS_TOKEN` present: `oidc-token`
3. `TAIGA_OIDC_TOKEN_URL` or `TAIGA_OIDC_ISSUER` present: `oidc`
4. Otherwise: `normal`

Set `TAIGA_AUTH_MODE=normal` to force local login when OIDC is also configured.

## Environment variable reference

| Variable | Required for | Default | Description |
|---|---|---|---|
| `TAIGA_API_URL` | All modes | `https://api.taiga.io/api/v1` | Taiga API base URL. Include `/api/v1`. Do not add a trailing slash. |
| `TAIGA_AUTH_MODE` | No | `auto` | `auto`, `normal`, `oidc`, `oidc-token`, or `token`. |
| `TAIGA_USERNAME` | `normal`, `oidc` | none | Taiga username or Keycloak username. |
| `TAIGA_PASSWORD` | `normal`, `oidc` | none | Taiga password or Keycloak password. |
| `TAIGA_AUTH_TOKEN` | `token` | none | A ready-made Taiga auth token. |
| `TAIGA_OIDC_ACCESS_TOKEN` | `oidc-token` | none | A ready-made Keycloak access token. |
| `TAIGA_OIDC_ISSUER` | `oidc` | none | Keycloak issuer URL, for example `https://sso.example.com/realms/taiga`. |
| `TAIGA_OIDC_TOKEN_URL` | `oidc` | none | Full token endpoint URL. Use this when discovery is blocked. |
| `TAIGA_OIDC_CLIENT_ID` | `oidc` | none | Keycloak client ID. Use the same client as the Taiga plugin. |
| `TAIGA_OIDC_CLIENT_SECRET` | No | none | Client secret. Required for confidential clients. |
| `TAIGA_OIDC_SCOPE` | No | `openid email` | Scopes for the password grant. Keep `email`. |
| `TAIGA_OIDC_USERNAME` | No | `TAIGA_USERNAME` | Keycloak username when it differs from the Taiga username. |
| `TAIGA_OIDC_PASSWORD` | No | `TAIGA_PASSWORD` | Keycloak password when it differs from the Taiga password. |

The server finds the token endpoint from
`{TAIGA_OIDC_ISSUER}/.well-known/openid-configuration`. If discovery fails, it
tries `{TAIGA_OIDC_ISSUER}/protocol/openid-connect/token`.

Keycloak 17 and newer use `/realms/...`. Older Keycloak versions use
`/auth/realms/...`. Set the issuer to match your server.

## Client configuration

### Claude Desktop

Edit `claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "taiga": {
      "command": "npx",
      "args": ["-y", "taiga-mcp-server"],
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
  -- npx -y taiga-mcp-server
```

Alternatively, add this entry to `.mcp.json`:

```json
{
  "mcpServers": {
    "taiga": {
      "command": "npx",
      "args": ["-y", "taiga-mcp-server"],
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
        "command": ["npx", "-y", "taiga-mcp-server"],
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
        "taiga-mcp-server:latest"
      ]
    }
  }
}
```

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

### 2. Configure the client

1. Open **Clients** and select the client that Taiga uses.
2. Set **Client authentication** to on for a confidential client.
3. Turn on **Direct access grants**. This step is required for mode `oidc`.
4. Add `email` to the client scopes. Taiga matches users by email.
5. If the client is confidential, copy the secret to
   `TAIGA_OIDC_CLIENT_SECRET`.

If your organization requires MFA, keep Direct Access Grants off. Use mode
`oidc-token` instead.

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

## Example for a Keycloak environment

These values are examples. Replace `<REALM>` with your
Keycloak realm name.

```json
{
  "mcpServers": {
    "taiga": {
      "command": "npx",
      "args": ["-y", "taiga-mcp-server"],
      "env": {
        "TAIGA_API_URL": "https://taiga.example.com/api/v1",
        "TAIGA_AUTH_MODE": "oidc",
        "TAIGA_USERNAME": "your-keycloak-username",
        "TAIGA_PASSWORD": "your-keycloak-password",
        "TAIGA_OIDC_CLIENT_ID": "taiga",
        "TAIGA_OIDC_CLIENT_SECRET": "your-client-secret",
        "TAIGA_OIDC_ISSUER": "https://sso.example.com/realms/<REALM>",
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
4. Find the request to `https://sso.example.com/realms/<REALM>/protocol/openid-connect/token`.
5. Copy `access_token` from the response.

Keycloak access tokens are short-lived. Repeat this step when the token
expires. You can also call the `authenticate` tool and pass `accessToken`.

## Verify the configuration

### Check credentials without an MCP client

Run this command from the repository. It loads `.env`, gets a token, and prints
a short prefix.

```bash
node --env-file=.env -e "import('./src/taigaAuth.js').then(async (m) => { const t = await m.getAuthToken(); console.log(m.describeAuthMode(), t.slice(0, 24) + '...'); })"
```

Node.js 18 does not support `--env-file`. Use this form instead:

```bash
set -a; . ./.env; set +a
node -e "import('./src/taigaAuth.js').then(async (m) => { const t = await m.getAuthToken(); console.log(m.describeAuthMode(), t.slice(0, 24) + '...'); })"
```

### Check through the MCP client

1. Start your MCP client.
2. Ask the agent to call `authenticate`.
3. Ask the agent to call `listProjects`.

A successful call returns the current Taiga user. A failed call returns the
reason.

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
| `Failed to obtain a Keycloak access token (HTTP 400): invalid_grant` | Wrong username or password, or the user must complete MFA. | Check the credentials. If MFA is required, use mode `oidc-token`. |
| `unauthorized_client` | Direct Access Grants are off for the client. | Turn on Direct Access Grants, or use mode `oidc-token`. |
| `invalid_client` | Wrong client ID or secret. | Check `TAIGA_OIDC_CLIENT_ID` and `TAIGA_OIDC_CLIENT_SECRET`. |
| `Failed to exchange the Keycloak access token with Taiga` | The token expired, or Taiga rejected it. | Get a new token. Check the Taiga backend logs. |
| `Sorry, was unable to locate user` | Taiga has no matching user and public registration is off. | Set `PUBLIC_REGISTER_ENABLED=True`, or create the Taiga user with the same email. |
| `401` from Taiga API calls | The token expired, or the token is for another Taiga instance. | Check `TAIGA_API_URL`. Renew static tokens. |
| Discovery returns 404 | Wrong issuer, or discovery is blocked. | Set `TAIGA_OIDC_TOKEN_URL` to the full token endpoint. |
| `self-signed certificate` | Node.js rejects the internal CA. | Set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. |
| `TAIGA_AUTH_TOKEN is expired` | A static token passed its `exp` time. | Get a new Taiga token. |
| `The Keycloak access token is expired` | A static Keycloak token passed its `exp` time. | Get a new Keycloak token. |

## Security notes

- The server keeps tokens in memory. It does not write tokens to disk.
- Treat every token and password as a secret. Do not commit `.env`.
- Prefer client environment injection over a file on shared machines.
- Use short-lived Keycloak tokens where possible.
- Use HTTPS for `TAIGA_API_URL`, the issuer, and the token endpoint.
- `oidc` mode stores a password in the client configuration. `oidc-token` mode
  avoids this. `oidc-token` needs a new token when it expires.
