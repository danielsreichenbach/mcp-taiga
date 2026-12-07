/**
 * Advanced Search MCP Tools for Taiga
 */

import { z } from 'zod';
import { TaigaService } from '../taigaService.js';
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../constants.js';
import { 
  resolveProjectId,
  createErrorResponse,
  createSuccessResponse,
  formatDateTime,
  formatUserName
} from '../utils.js';

import { QueryParser } from '../query/QueryParser.js';
import { QueryExecutor } from '../query/QueryExecutor.js';
import { QUERY_EXAMPLES } from '../query/queryGrammar.js';

const taigaService = new TaigaService();

/**
 * Advanced search tool
 */
export const advancedSearchTool = {
  name: 'advancedSearch',
  description: 'Search issues, user stories, or tasks in a project with the advanced query syntax (e.g. \'status:in-progress\', \'subject:contains:"api"\'). Use queryHelp for the syntax and validateQuery to check a query before running it.',
  schema: {
    projectIdentifier: z.string().describe('Project ID, slug, or name'),
    query: z.string().describe('Advanced search query using special syntax'),
    type: z.enum(['issues', 'user_stories', 'tasks']).optional().default('issues').describe('Type of items to search')
  },
  handler: async ({ projectIdentifier, query, type = 'issues' }) => {
    try {
      const projectId = await resolveProjectId(projectIdentifier);
      const parser = new QueryParser();
      const executor = new QueryExecutor(taigaService);
      
      // Map type
      const dataType = type === 'issues' ? 'ISSUE' : 
                       type === 'user_stories' ? 'USER_STORY' : 'TASK';
      
      // Parse query
      const parsedQuery = parser.parse(query, dataType);
      
      // Execute query
      const startTime = Date.now();
      const result = await executor.execute(parsedQuery, projectId);
      const endTime = Date.now();
      
      // Format results
      const formattedResults = formatAdvancedSearchResults(
        result.results, 
        type, 
        query, 
        endTime - startTime
      );
      
      return createSuccessResponse(formattedResults);
      
    } catch (error) {
      if (error.message.includes('Query parsing error') || error.message.includes('Query execution failed')) {
        return createErrorResponse(`${error.message}\n\n💡 Query syntax examples:\n${getQueryExamples()}`);
      }
      return createErrorResponse(`${ERROR_MESSAGES.FAILED_TO_LIST_ISSUES}: ${error.message}`);
    }
  }
};

/**
 * Query syntax help tool
 */
export const queryHelpTool = {
  name: 'queryHelp',
  description: 'Show documentation for the advanced query syntax used by advancedSearch: topics are syntax, operators, examples, or fields. Call without a topic for an overview.',
  schema: {
    topic: z.enum(['syntax', 'operators', 'examples', 'fields']).optional().describe('Help topic to show')
  },
  handler: async ({ topic }) => {
    try {
      let helpContent = '';
      
      switch (topic) {
        case 'syntax':
          helpContent = getQuerySyntaxHelp();
          break;
        case 'operators':
          helpContent = getOperatorsHelp();
          break;
        case 'examples':
          helpContent = getQueryExamplesHelp();
          break;
        case 'fields':
          helpContent = getFieldsHelp();
          break;
        default:
          helpContent = getGeneralHelp();
          break;
      }
      
      return createSuccessResponse(helpContent);
      
    } catch (error) {
      return createErrorResponse(`Failed to get help: ${error.message}`);
    }
  }
};

/**
 * Query syntax validation tool
 */
export const validateQueryTool = {
  name: 'validateQuery',
  description: 'Validate an advanced query string without executing it. Returns the parsed filters, order, limit, and complexity, or the syntax errors. Use before advancedSearch to check a query.',
  schema: {
    query: z.string().describe('Query string to validate'),
    type: z.enum(['issues', 'user_stories', 'tasks']).optional().default('issues').describe('Type of items to validate against')
  },
  handler: async ({ query, type = 'issues' }) => {
    try {
      const parser = new QueryParser();
      const dataType = type === 'issues' ? 'ISSUE' : 
                       type === 'user_stories' ? 'USER_STORY' : 'TASK';
      
      // Parse query (this validates syntax)
      const parsedQuery = parser.parse(query, dataType);
      const stats = parser.getQueryStats(parsedQuery);
      
      const validationResult = `
✅ **Query syntax validation passed**

🔍 **Parsed result:**
- Filter count: ${stats.filterCount}
- Logic operator: ${parsedQuery.logic}
- Order by: ${stats.hasOrderBy ? `${parsedQuery.orderBy.field} ${parsedQuery.orderBy.direction}` : 'none'}
- Limit: ${stats.hasLimit ? parsedQuery.limit : 'none'}
- Group by: ${stats.hasGroupBy ? parsedQuery.groupBy : 'none'}
- Complexity: ${stats.complexity}

📋 **Filter details:**
${parsedQuery.filters.map((filter, index) => 
  `${index + 1}. ${filter.field} ${filter.operator} ${JSON.stringify(filter.value)}`
).join('\n')}

🎯 **Query type:** ${type}
`;
      
      return createSuccessResponse(validationResult);
      
    } catch (error) {
      return createErrorResponse(`❌ **Query syntax validation failed**\n\n${error.message}\n\n💡 Use queryHelp for syntax help`);
    }
  }
};

/**
 * Format advanced search results
 */
function formatAdvancedSearchResults(results, type, query, executionTime) {
  if (!results || results.length === 0) {
    return `🔍 **Advanced search results**\n\nQuery: \`${query}\`\nType: ${type}\n\n❌ No matching results found`;
  }
  
  let output = `🔍 **Advanced search results**\n\n`;
  output += `📊 Query: \`${query}\`\n`;
  output += `📋 Type: ${type}\n`;
  output += `⚡ Execution time: ${executionTime}ms\n`;
  output += `🎯 Found ${results.length} results\n\n`;
  
  // Format results by type
  results.forEach((item, index) => {
    output += formatSearchItem(item, type, index + 1);
    output += '\n';
  });
  
  // If there are too many results, suggest using a limit
  if (results.length > 20) {
    output += `\n💡 Tip: Many results found. Consider using a LIMIT clause to limit the number of results, e.g.: \`${query} LIMIT 10\``;
  }
  
  return output;
}

/**
 * Format a single search result item
 */
function formatSearchItem(item, type, index) {
  const ref = item.ref ?? index;
  const subject = item.subject || 'Untitled';
  const status = item.status_extra_info?.name || item.status || 'Unknown';
  const created = formatDateTime(item.created_date);
  
  let output = `**${index}. #${ref}: ${subject}**\n`;
  output += `   📊 Status: ${status}\n`;
  
  if (type === 'issues') {
    const priority = item.priority_extra_info?.name || item.priority || 'Normal';
    const type_name = item.type_extra_info?.name || item.type || 'Issue';
    const assignee = formatUserName(item.assigned_to_extra_info) || 'Unassigned';
    
    output += `   🎯 Type: ${type_name} | Priority: ${priority}\n`;
    output += `   👤 Assigned: ${assignee}\n`;
  } else if (type === 'user_stories') {
    const points = item.total_points ?? 0;
    const assignee = formatUserName(item.assigned_to_extra_info) || 'Unassigned';
    
    output += `   ⭐ Points: ${points} | 👤 Assigned: ${assignee}\n`;
  } else if (type === 'tasks') {
    const assignee = formatUserName(item.assigned_to_extra_info) || 'Unassigned';
    const userStory = item.user_story_extra_info?.subject || 'No linked user story';
    
    output += `   👤 Assigned: ${assignee}\n`;
    output += `   📋 User story: ${userStory}\n`;
  }
  
  output += `   📅 Created: ${created}`;
  
  return output;
}

/**
 * Get query examples
 */
function getQueryExamples() {
  return `
Basic queries:
- status:open
- priority:high  
- assignee:john

Comparison queries:
- points:>=5
- created:>2024-01-01
- updated:<7d

Text search:
- subject:contains:"login"
- description:*API*
- tags:frontend

Logical combinations:
- status:open AND priority:high
- type:bug OR type:feature
- NOT status:closed
`;
}

/**
 * Get query syntax help
 */
function getQuerySyntaxHelp() {
  return `
🔍 **Advanced query syntax guide**

## Basic syntax
\`field:value\` - field equals value
\`field:operator:value\` - field operator value

## Operators
- \`=\` equals (default)
- \`!=\` not equals  
- \`>\`, \`>=\` greater than, greater than or equal
- \`<\`, \`<=\` less than, less than or equal
- \`contains\` contains text
- \`~\` fuzzy match

## Logic operators
- \`AND\` both conditions
- \`OR\` either condition  
- \`NOT\` negated condition

## Sorting and limits
- \`ORDER BY field ASC/DESC\` sorting
- \`LIMIT number\` limit the number of results

## Time keywords
- \`today\`, \`yesterday\`
- \`this_week\`, \`last_month\`
- \`7d\`, \`30d\` (relative time)
`;
}

/**
 * Get operators help
 */
function getOperatorsHelp() {
  return `
⚙️ **Query operators explained**

## Comparison operators
- \`field:value\` - equals
- \`field:!=value\` - not equals
- \`field:>value\` - greater than
- \`field:>=value\` - greater than or equal
- \`field:<value\` - less than
- \`field:<=value\` - less than or equal

## Text operators
- \`field:contains:"text"\` - contains text
- \`field:~"text"\` - fuzzy match
- \`field:*text*\` - wildcard match

## Special operators
- \`field:null\` - field is null
- \`field:exists\` - field exists
- \`field:empty\` - field is empty

## Range queries
- \`points:3..8\` - points between 3 and 8
- \`created:2024-01-01..2024-12-31\` - date range
`;
}

/**
 * Get query examples help
 */
function getQueryExamplesHelp() {
  return `
📚 **Query examples**

## Issue queries
\`\`\`
status:open AND priority:high
type:bug AND assignee:john
created:>7d AND NOT status:closed
priority:urgent OR severity:critical
\`\`\`

## User story queries  
\`\`\`
points:>=5 AND status:in-progress
assignee:team-lead AND points:3..8
milestone:"Sprint 3" AND status:!=done
\`\`\`

## Task queries
\`\`\`
assignee:developer AND status:open
user_story:contains:"API" ORDER BY created DESC
status:in-progress LIMIT 5
\`\`\`

## Complex queries
\`\`\`
(status:open OR status:in-progress) AND priority:high AND updated:this_week
assignee:john AND (type:bug OR priority:urgent) ORDER BY created ASC LIMIT 10
\`\`\`
`;
}

/**
 * Get fields help  
 */
function getFieldsHelp() {
  return `
📋 **Queryable fields**

## Issues fields
- \`subject\` - title
- \`description\` - description
- \`status\` - status
- \`priority\` - priority
- \`type\` - type
- \`assignee\` - assigned users
- \`tags\` - tags
- \`created\` - created
- \`updated\` - modified

## User Stories fields
- \`subject\` - title  
- \`status\` - status
- \`points\` - points
- \`assignee\` - assigned users
- \`milestone\` - milestone (sprint)
- \`tags\` - tags

## Tasks fields
- \`subject\` - title
- \`status\` - status
- \`assignee\` - assigned users
- \`user_story\` - linked user story
- \`tags\` - tags
`;
}

/**
 * Get general help
 */
function getGeneralHelp() {
  return `
🎯 **Advanced query features overview**

Welcome to the advanced query features of Taiga MCP Server! This powerful search engine lets you find project data precisely with SQL-like syntax.

## 🚀 Main features
- **Precise filtering**: filter data precisely with many operators
- **Logical combinations**: combine complex conditions with AND/OR/NOT  
- **Text search**: fuzzy match and wildcard search
- **Sorting and limits**: custom sorting and result count limits
- **Time queries**: flexible date and time range queries

## 🔧 Available tools
- \`advancedSearch\` - run advanced queries
- \`queryHelp\` - get syntax help
- \`validateQuery\` - validate query syntax

## 💡 Quick start
1. Use \`queryHelp syntax\` to learn the basic syntax
2. Use \`queryHelp examples\` to see examples
3. Use \`validateQuery\` to validate your query
4. Use \`advancedSearch\` to run a search

Start your advanced querying journey! 🔍
`;
}

/**
 * Register advanced search tools
 */
export function registerAdvancedSearchTools(server) {
  server.tool(advancedSearchTool.name, advancedSearchTool.schema, advancedSearchTool.handler);
  server.tool(queryHelpTool.name, queryHelpTool.schema, queryHelpTool.handler);
  server.tool(validateQueryTool.name, validateQueryTool.schema, validateQueryTool.handler);
}