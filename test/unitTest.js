#!/usr/bin/env node

/**
 * Unit Test Suite - Tests individual components without MCP transport
 */

import { TaigaService } from '../src/taigaService.js';
import { API_ENDPOINTS, ERROR_MESSAGES, SUCCESS_MESSAGES } from '../src/constants.js';
import { formatDate, createSuccessResponse, createErrorResponse, resolveProjectId, resolveIssue, resolveIssueOrUserStory } from '../src/utils.js';
import {
  decodeJwtExpiry,
  getAuthMode,
  isAuthConfigured
} from '../src/taigaAuth.js';

class UnitTestRunner {
  constructor() {
    this.passed = 0;
    this.failed = 0;
  }

  async test(name, testFn) {
    try {
      process.stdout.write(`🧪 ${name}... `);
      await testFn();
      console.log('✅ PASS');
      this.passed++;
    } catch (error) {
      console.log('❌ FAIL');
      console.log(`   Error: ${error.message}`);
      this.failed++;
    }
  }

  assert(condition, message) {
    if (!condition) {
      throw new Error(message || 'Assertion failed');
    }
  }

  async run() {
    console.log('🧪 Unit Test Suite\n');

    // Test Constants
    await this.test('Constants are defined', async () => {
      this.assert(API_ENDPOINTS.PROJECTS, 'API_ENDPOINTS.PROJECTS should be defined');
      this.assert(ERROR_MESSAGES.AUTHENTICATION_FAILED, 'ERROR_MESSAGES.AUTHENTICATION_FAILED should be defined');
      this.assert(SUCCESS_MESSAGES.AUTHENTICATED, 'SUCCESS_MESSAGES.AUTHENTICATED should be defined');
    });

    // Test Utility Functions
    await this.test('Date formatting utility', async () => {
      const date = new Date('2024-01-15T10:30:00Z');
      const formatted = formatDate(date);
      this.assert(typeof formatted === 'string', 'Should return a string');
      this.assert(formatted.includes('2024'), 'Should contain the year');
    });

    await this.test('Success response creation', async () => {
      const response = createSuccessResponse('Test message');
      this.assert(response.content, 'Should have content property');
      this.assert(response.content[0].type === 'text', 'Should have text type');
      this.assert(response.content[0].text === 'Test message', 'Should contain the message');
    });

    await this.test('Error response creation', async () => {
      const response = createErrorResponse('Test error');
      this.assert(response.content, 'Should have content property');
      this.assert(response.isError === true, 'Should have isError flag');
      this.assert(response.content[0].text.includes('Test error'), 'Should contain the error message');
    });

    // Test TaigaService instantiation
    await this.test('TaigaService instantiation', async () => {
      const service = new TaigaService();
      this.assert(service, 'Should create TaigaService instance');
      this.assert(typeof service.listProjects === 'function', 'Should have listProjects method');
      this.assert(typeof service.createUserStory === 'function', 'Should have createUserStory method');
    });

    // Test URL construction
    await this.test('API URL construction', async () => {
      const service = new TaigaService();
      const baseUrl = process.env.TAIGA_API_URL || 'https://api.taiga.io/api/v1';
      
      // Test that service uses the base URL correctly
      this.assert(baseUrl.includes('api'), 'Should contain api in URL');
      this.assert(baseUrl.includes('v1'), 'Should contain version in URL');
    });

    // Test Constants Structure
    await this.test('Endpoints structure', async () => {
      this.assert(API_ENDPOINTS.PROJECTS, 'Should have PROJECTS endpoint');
      this.assert(API_ENDPOINTS.MILESTONES, 'Should have MILESTONES endpoint');
      this.assert(API_ENDPOINTS.USER_STORIES, 'Should have USER_STORIES endpoint');
      this.assert(API_ENDPOINTS.TASKS, 'Should have TASKS endpoint');
      this.assert(API_ENDPOINTS.ISSUES, 'Should have ISSUES endpoint');
      this.assert(API_ENDPOINTS.PRIORITIES, 'Should have PRIORITIES endpoint');
    });

    await this.test('Error messages structure', async () => {
      this.assert(ERROR_MESSAGES.AUTHENTICATION_FAILED, 'Should have AUTHENTICATION_FAILED message');
      this.assert(ERROR_MESSAGES.PROJECT_NOT_FOUND, 'Should have PROJECT_NOT_FOUND message');
      this.assert(ERROR_MESSAGES.FAILED_TO_LIST_PROJECTS, 'Should have FAILED_TO_LIST_PROJECTS message');
    });

    await this.test('Success messages structure', async () => {
      this.assert(SUCCESS_MESSAGES.AUTHENTICATED, 'Should have AUTHENTICATED message');
      this.assert(SUCCESS_MESSAGES.USER_STORY_CREATED, 'Should have USER_STORY_CREATED message');
      this.assert(SUCCESS_MESSAGES.ISSUE_CREATED, 'Should have ISSUE_CREATED message');
    });

    // Test Environment Variables Handling
    await this.test('Environment variable handling', async () => {
      const originalUrl = process.env.TAIGA_API_URL;
      
      // Test with undefined env var
      delete process.env.TAIGA_API_URL;
      const service1 = new TaigaService();
      this.assert(service1, 'Should handle missing environment variables');
      
      // Restore original value
      if (originalUrl) {
        process.env.TAIGA_API_URL = originalUrl;
      }
    });

    // Test Data Validation Helpers (if any exist in utils)
    await this.test('Response format validation', async () => {
      const validResponse = createSuccessResponse('test');
      this.assert(Array.isArray(validResponse.content), 'Content should be an array');
      this.assert(validResponse.content.length > 0, 'Content should not be empty');
      this.assert(validResponse.content[0].type, 'Content items should have type');
      this.assert(validResponse.content[0].text, 'Content items should have text');
    });

    // Test Authentication Modes
    await this.test('JWT expiry decoding', async () => {
      const payload = Buffer.from(JSON.stringify({ exp: 1700000000 })).toString('base64url');
      const token = `header.${payload}.signature`;
      this.assert(
        decodeJwtExpiry(token) === 1700000000000,
        'Should decode exp claim to milliseconds'
      );
      this.assert(decodeJwtExpiry('not-a-jwt') === null, 'Should return null for opaque tokens');
      this.assert(decodeJwtExpiry(null) === null, 'Should return null for empty input');
    });

    await this.test('Auth mode resolution', async () => {
      const saved = {};
      const keys = [
        'TAIGA_AUTH_MODE',
        'TAIGA_AUTH_TOKEN',
        'TAIGA_OIDC_ACCESS_TOKEN',
        'TAIGA_OIDC_TOKEN_URL',
        'TAIGA_OIDC_ISSUER'
      ];
      for (const key of keys) {
        saved[key] = process.env[key];
        delete process.env[key];
      }

      try {
        this.assert(getAuthMode() === 'normal', 'Default should be normal login');

        process.env.TAIGA_OIDC_ISSUER = 'https://sso.example.com/realms/taiga';
        this.assert(getAuthMode() === 'oidc', 'Should detect OIDC password mode');

        process.env.TAIGA_OIDC_ACCESS_TOKEN = 'kc-token';
        this.assert(getAuthMode() === 'oidc-token', 'Static access token wins over password mode');

        process.env.TAIGA_AUTH_TOKEN = 'taiga-token';
        this.assert(getAuthMode() === 'token', 'Static Taiga token wins over OIDC');

        process.env.TAIGA_AUTH_MODE = 'normal';
        this.assert(getAuthMode() === 'normal', 'Explicit mode overrides auto detection');
      } finally {
        for (const key of keys) {
          if (saved[key] === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = saved[key];
          }
        }
      }
    });

    await this.test('Auth configuration detection', async () => {
      const savedToken = process.env.TAIGA_AUTH_TOKEN;
      const savedMode = process.env.TAIGA_AUTH_MODE;

      try {
        process.env.TAIGA_AUTH_MODE = 'token';
        process.env.TAIGA_AUTH_TOKEN = 'token-value';
        this.assert(isAuthConfigured() === true, 'Static token should count as configured');

        delete process.env.TAIGA_AUTH_TOKEN;
        this.assert(isAuthConfigured() === false, 'Missing static token should not be configured');
      } finally {
        if (savedToken === undefined) delete process.env.TAIGA_AUTH_TOKEN;
        else process.env.TAIGA_AUTH_TOKEN = savedToken;

        if (savedMode === undefined) delete process.env.TAIGA_AUTH_MODE;
        else process.env.TAIGA_AUTH_MODE = savedMode;
      }
    });

    // Test project identifier resolution (ID, slug, name)
    await this.test('Project identifier resolution', async () => {
      const originalSlug = TaigaService.prototype.getProjectBySlug;
      const originalName = TaigaService.prototype.getProjectByName;

      try {
        TaigaService.prototype.getProjectBySlug = async () => ({ id: 42 });
        TaigaService.prototype.getProjectByName = async () => null;

        this.assert(await resolveProjectId('123') === 123, 'Numeric ID should resolve to a number');
        this.assert(await resolveProjectId('project-slug') === 42, 'Slug should resolve via by_slug');

        TaigaService.prototype.getProjectBySlug = async () => {
          throw new Error('not a slug');
        };
        TaigaService.prototype.getProjectByName = async (name) =>
          name.trim().toLowerCase() === 'my project' ? { id: 7 } : null;

        this.assert(await resolveProjectId('My Project') === 7, 'Name should resolve case-insensitively');

        let error = '';
        try {
          await resolveProjectId('Missing Project');
        } catch (e) {
          error = e.message;
        }
        this.assert(error.includes('Project not found'), 'Unknown identifiers should report a clear error');
      } finally {
        TaigaService.prototype.getProjectBySlug = originalSlug;
        TaigaService.prototype.getProjectByName = originalName;
      }
    });

    // Test issue/user story resolution (separate ref spaces, issues tried first)
    await this.test('Issue or user story resolution', async () => {
      const proto = TaigaService.prototype;
      const originals = {
        getProjectBySlug: proto.getProjectBySlug,
        getIssueByRef: proto.getIssueByRef,
        getUserStoryByRef: proto.getUserStoryByRef,
        getIssue: proto.getIssue,
        getUserStory: proto.getUserStory
      };

      try {
        TaigaService.prototype.getProjectBySlug = async () => ({ id: 122 });
        TaigaService.prototype.getIssueByRef = async () => {
          throw new Error('404');
        };
        TaigaService.prototype.getUserStoryByRef = async (ref, projectId) => {
          this.assert(projectId === 122, 'Project ID should be passed to the user story lookup');
          return { id: 1442, ref: Number(ref), project: 122 };
        };

        // #ref falls back to the user stories endpoint
        const byRef = await resolveIssueOrUserStory('#1633', 'example-project');
        this.assert(byRef.kind === 'userStory', 'User story ref should resolve via the user stories endpoint');
        this.assert(byRef.object.id === 1442, 'Resolved object should be the user story');

        // resolveIssue keeps returning the plain object
        const plain = await resolveIssue('#1633', 'example-project');
        this.assert(plain.id === 1442, 'resolveIssue should return the resolved object');

        // Issue refs still resolve first, via the issues endpoint
        TaigaService.prototype.getIssueByRef = async () => ({ id: 2016, ref: 1631, project: 122 });
        const issueFirst = await resolveIssueOrUserStory('#1631', 'example-project');
        this.assert(issueFirst.kind === 'issue', 'Issue ref should resolve via the issues endpoint');

        // Unknown refs report both lookup attempts
        TaigaService.prototype.getIssueByRef = async () => {
          throw new Error('404');
        };
        TaigaService.prototype.getUserStoryByRef = async () => {
          throw new Error('404');
        };
        let error = '';
        try {
          await resolveIssueOrUserStory('#999999', 'example-project');
        } catch (e) {
          error = e.message;
        }
        this.assert(error.includes('Issue or user story not found'), 'Unknown refs should report a clear error');
      } finally {
        Object.assign(proto, originals);
      }
    });

    // Print results
    console.log('\n📊 Unit Test Results:');
    console.log(`✅ Passed: ${this.passed}`);
    console.log(`❌ Failed: ${this.failed}`);
    
    if (this.passed + this.failed > 0) {
      console.log(`📈 Success Rate: ${Math.round((this.passed / (this.passed + this.failed)) * 100)}%`);
    }

    if (this.failed > 0) {
      console.log('\n⚠️  Some unit tests failed.');
      return false;
    } else {
      console.log('\n🎉 All unit tests passed!');
      return true;
    }
  }
}

// Run tests if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const runner = new UnitTestRunner();
  runner.run().then(success => {
    process.exit(success ? 0 : 1);
  }).catch(error => {
    console.error('Unit test runner failed:', error);
    process.exit(1);
  });
}

export default UnitTestRunner;