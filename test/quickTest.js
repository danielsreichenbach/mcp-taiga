#!/usr/bin/env node

/**
 * Quick Test - Simplified test that doesn't use child process
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAllTools, getAllTools } from '../src/tools/index.js';
import { SERVER_INFO } from '../src/constants.js';

async function quickTest() {
  console.log('🧪 Quick MCP Server Test\n');

  try {
    // Test 1: Server Creation
    console.log('📝 Test 1: Creating MCP server...');
    const server = new McpServer({
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
    });
    console.log('✅ Server created successfully');

    // Test 2: Tool Registration
    console.log('📝 Test 2: Registering tools...');
    registerAllTools(server);
    const toolCount = getAllTools().length;
    if (toolCount !== 76) {
      throw new Error(`Expected 76 tools in the registry, found ${toolCount}`);
    }
    console.log(`   Registered ${toolCount} tools`);
    console.log('✅ Tools registered successfully');

    // Test 3: Validate tool definitions
    console.log('📝 Test 3: Validating tool definitions...');
    const invalidTools = getAllTools().filter(tool =>
      !tool.name ||
      typeof tool.handler !== 'function' ||
      !tool.description ||
      typeof tool.schema !== 'object'
    );
    if (invalidTools.length > 0) {
      throw new Error(
        `Tools missing name, description, schema, or handler: ${invalidTools.map(t => t.name || '<unnamed>').join(', ')}`
      );
    }
    console.log(`✅ All ${toolCount} tools have a name, description, schema, and handler`);

    // Test 4: Environment check
    console.log('📝 Test 4: Checking environment...');
    const hasEnvFile = process.env.TAIGA_API_URL || process.env.TAIGA_USERNAME;
    if (hasEnvFile) {
      console.log('✅ Environment variables detected');
    } else {
      console.log('⚠️  No environment variables found (this is OK for testing)');
    }

    console.log('\n🎉 All quick tests passed!');
    console.log('💡 For full testing with actual MCP connections, run: npm run test:basic');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    process.exit(1);
  }
}

quickTest();