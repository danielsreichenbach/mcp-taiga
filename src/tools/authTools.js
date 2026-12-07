/**
 * Authentication related MCP tools
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import {
  authenticate,
  authenticateWithOidcAccessToken,
  describeAuthMode
} from '../taigaAuth.js';
import { getAuthInfo } from '../auth/context.js';
import { SUCCESS_MESSAGES } from '../constants.js';
import { 
  createErrorResponse,
  createSuccessResponse
} from '../utils.js';

const taigaService = new TaigaService();

/**
 * Tool to authenticate with Taiga
 */
export const authenticateTool = {
  name: 'authenticate',
  description: 'Check or switch the Taiga authentication used by this server. In HTTP/OIDC mode the request bearer token is authoritative and this tool only reports the active identity. In stdio mode it can log in with username/password or an access token, or fall back to environment credentials.',
  schema: {
    username: z.string().optional(),
    password: z.string().optional(),
    accessToken: z.string().optional(),
  },
  handler: async ({ username, password, accessToken }) => {
    try {
      const authInfo = getAuthInfo();
      let mode;

      if (authInfo?.token) {
        // HTTP request: the request bearer token is authoritative.
        // Credentials or tokens passed to this tool cannot change the identity.
        mode = 'OIDC bearer token (per request)';
      } else if (accessToken) {
        // Keycloak access token, exchanged through the openid login type
        await authenticateWithOidcAccessToken(accessToken);
        mode = describeAuthMode();
      } else {
        // Use provided credentials or fall back to environment variables
        const user = username || process.env.TAIGA_USERNAME;
        const pass = password || process.env.TAIGA_PASSWORD;

        if (!user || !pass) {
          return createErrorResponse(
            'Error: Username and password are required. Please provide them, pass a Keycloak access token, or set the credentials in the environment variables.'
          );
        }

        await authenticate(user, pass);
        mode = describeAuthMode();
      }

      const currentUser = await taigaService.getCurrentUser();

      return createSuccessResponse(
        `${SUCCESS_MESSAGES.AUTHENTICATED} as ${currentUser.full_name} (${currentUser.username}) via ${mode}.`
      );
    } catch (error) {
      return createErrorResponse(`Authentication failed: ${error.message}`);
    }
  }
};
