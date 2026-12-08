# Taiga MCP Server — Documentation

This folder once held a wiki mirror of the upstream project. The wiki pages
became out of date and linked to files that no longer exist here. The
canonical documentation now lives in the repository root.

## Current documentation

| Document | Content |
|----------|---------|
| [README.md](../README.md) | Overview, features, installation, all configuration variants, tool list |
| [AUTHENTICATION.md](AUTHENTICATION.md) | Authentication modes, Keycloak setup, systemd service, client configurations, troubleshooting |
| [AGENTS.md](../AGENTS.md) | Instructions for AI coding agents |
| [CHANGELOG.md](../CHANGELOG.md) | Release history and unreleased changes |
| [test/README.md](../test/README.md) | Test suites and how to run them |
| [.agents/skill/taiga/SKILL.md](../.agents/skill/taiga/SKILL.md) | Writing-style rules for Taiga content |

## Quick start

1. Install Node.js 22 or newer.
2. Clone the repository and run `npm ci`.
3. Copy `.env.example` to `.env` and set your Taiga values.
4. Choose a transport and an authentication mode. README.md documents every
   variant.

## Recommended deployment

Run the server as a systemd user service with the Streamable HTTP transport
and MCP OAuth. This setup gives full OIDC authentication to every MCP client
on the machine. AUTHENTICATION.md contains the unit file, the environment
file, and the client configurations.

## Upstream project

This repository is a fork of
[taigaMcpServer](https://github.com/greddy7574/taigaMcpServer) by greddy7574.
The upstream wiki keeps historical, translated guides:
[taigaMcpServer wiki](https://github.com/greddy7574/taigaMcpServer/wiki).
Those guides describe older versions. Use the documents in this repository as
the current reference.