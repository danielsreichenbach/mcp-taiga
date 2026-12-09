/**
 * Advanced Query Grammar and Operators for Taiga MCP Server
 */

// Supported field types
export const FIELD_TYPES = {
  // Issue fields
  ISSUE: {
    subject: 'string',      // Title
    description: 'string',  // Description
    status: 'enum',        // Status
    priority: 'enum',      // Priority
    type: 'enum',          // Type
    severity: 'enum',      // Severity
    assignee: 'string',    // Assigned users
    reporter: 'string',    // Reporter
    tags: 'array',         // Tags
    created: 'date',       // Created
    updated: 'date',       // Modified
    closed: 'date',        // Closed
    due_date: 'date',      // Due date
    ref: 'number',         // Reference number
    milestone: 'string'    // Milestone (sprint)
  },
  
  // User Story fields
  USER_STORY: {
    subject: 'string',
    description: 'string', 
    status: 'enum',
    points: 'number',      // Points
    assignee: 'string',
    owner: 'string',       // Owner
    tags: 'array',
    created: 'date',
    updated: 'date',
    ref: 'number',
    milestone: 'string'
  },
  
  // Task fields
  TASK: {
    subject: 'string',
    description: 'string',
    status: 'enum', 
    assignee: 'string',
    user_story: 'string',  // Linked user story
    tags: 'array',
    created: 'date',
    updated: 'date',
    ref: 'number'
  }
};

// Comparison operators
export const OPERATORS = {
  // Equality comparison
  EQUAL: '=',
  NOT_EQUAL: '!=',
  
  // Numeric comparison
  GREATER_THAN: '>',
  GREATER_EQUAL: '>=', 
  LESS_THAN: '<',
  LESS_EQUAL: '<=',
  
  // Range queries
  RANGE: '..',           // e.g.: points:3..8
  
  // String matching
  CONTAINS: 'contains',  // description:contains:"API"
  STARTS_WITH: 'starts', // subject:starts:"fix"
  ENDS_WITH: 'ends',     // subject:ends:"Bug"
  FUZZY: '~',           // subject:~"login"
  WILDCARD: '*',        // subject:*login*
  
  // Array operations
  IN: 'in',             // tags:in:[frontend,backend]
  NOT_IN: 'not_in',     // tags:not_in:[deprecated]
  
  // Existence checks
  EXISTS: 'exists',     // assignee:exists
  NULL: 'null',         // assignee:null
  EMPTY: 'empty'        // tags:empty
};

// Sort directions
export const SORT_DIRECTIONS = {
  ASC: 'ASC',
  DESC: 'DESC'
};

// Predefined time keywords
export const TIME_KEYWORDS = {
  // Relative time
  today: () => new Date(),
  yesterday: () => new Date(Date.now() - 24 * 60 * 60 * 1000),
  this_week: () => getThisWeekStart(),
  last_week: () => getLastWeekStart(),
  this_month: () => getThisMonthStart(),
  last_month: () => getLastMonthStart(),
  
  // Relative time ranges
  '1d': () => new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
  '3d': () => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
  '7d': () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
  '30d': () => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
  '90d': () => new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
};

// Default status values. Projects can rename or add statuses, so these are
// hints only; the value check logs instead of rejecting.
export const STATUS_VALUES = {
  ISSUE: ['new', 'in-progress', 'ready-for-test', 'closed', 'needs-info', 'rejected', 'postponed'],
  USER_STORY: ['new', 'ready', 'in-progress', 'ready-for-test', 'done', 'archived'],
  TASK: ['new', 'in-progress', 'ready-for-test', 'closed']
};

// Default priority values (project-dependent)
export const PRIORITY_VALUES = ['low', 'normal', 'high'];

// Default issue type values (project-dependent)
export const TYPE_VALUES = ['bug', 'question', 'enhancement'];

// Default severity values (project-dependent)
export const SEVERITY_VALUES = ['wishlist', 'minor', 'normal', 'important', 'critical'];

// Helper functions
function getThisWeekStart() {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1); // week starts on Monday
  return new Date(now.setDate(diff));
}

function getLastWeekStart() {
  const thisWeek = getThisWeekStart();
  return new Date(thisWeek.getTime() - 7 * 24 * 60 * 60 * 1000);
}

function getThisMonthStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

function getLastMonthStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - 1, 1);
}

// Syntax validation rules
export const VALIDATION_RULES = {
  // Field name validation
  isValidField: (field, type) => {
    return FIELD_TYPES[type] && Object.keys(FIELD_TYPES[type]).includes(field);
  },
  
  // Operator validation
  isValidOperator: (operator) => {
    return Object.values(OPERATORS).includes(operator);
  },
  
  // Value type validation
  isValidValue: (field, value, type) => {
    const fieldType = FIELD_TYPES[type][field];
    
    switch (fieldType) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return !isNaN(Number(value));
      case 'date':
        return !isNaN(Date.parse(value)) || TIME_KEYWORDS[value];
      case 'enum':
        // Check enum values by field
        if (field === 'status') return STATUS_VALUES[type].includes(value);
        if (field === 'priority') return PRIORITY_VALUES.includes(value);
        if (field === 'type') return TYPE_VALUES.includes(value);
        if (field === 'severity') return SEVERITY_VALUES.includes(value);
        return true;
      case 'array':
        return true; // Tags can be any string
      default:
        return true;
    }
  }
};

export default {
  FIELD_TYPES,
  OPERATORS,
  SORT_DIRECTIONS,
  TIME_KEYWORDS,
  STATUS_VALUES,
  PRIORITY_VALUES,
  TYPE_VALUES,
  SEVERITY_VALUES,
  VALIDATION_RULES
};