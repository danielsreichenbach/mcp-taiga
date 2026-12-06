#!/usr/bin/env node

/**
 * Enhanced Taiga MCP Server
 * 
 * Inspired by mcpTAIGA project by adriapedralbes
 * Original: https://github.com/adriapedralbes/mcpTAIGA
 * 
 * Copyright (c) 2024 greddy7574@gmail.com
 * 
 * This project represents a substantial rewrite and reimplementation
 * with entirely new architecture, advanced sprint management, issue tracking,
 * and comprehensive Taiga API integration.
 * 
 * 🤖 Developed collaboratively with Claude Code (claude.ai/code)
 * 
 * Licensed under the ISC License
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import dotenv from 'dotenv';
import { createMcpServer } from './server.js';
import { getAuthToken, isAuthConfigured } from './taigaAuth.js';
import path from 'path';
import { fileURLToPath } from 'url';

// Get the directory of this file
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from the project root
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const transportMode = (process.env.MCP_TRANSPORT || 'stdio').toLowerCase();

if (transportMode === 'http') {
  const { startHttpServer } = await import('./http.js');
  let httpServer;

  try {
    ({ server: httpServer } = await startHttpServer());
  } catch (error) {
    console.error(`Failed to start HTTP server: ${error.message}`);
    process.exit(1);
  }

  const shutdown = () => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
} else if (transportMode === 'stdio') {
  const server = createMcpServer();

  // Pre-authenticate if credentials are available (optional initialization)
  if (isAuthConfigured()) {
    try {
      await getAuthToken();
    } catch (error) {
      // Ignore pre-auth errors, will retry when needed
    }
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
} else {
  console.error(`Unsupported MCP_TRANSPORT "${transportMode}". Use stdio or http.`);
  process.exit(1);
}
