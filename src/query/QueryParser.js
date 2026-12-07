/**
 * Advanced Query Parser for Taiga MCP Server
 */

import { 
  OPERATORS, 
  LOGIC_OPERATORS, 
  SORT_DIRECTIONS,
  TIME_KEYWORDS,
  VALIDATION_RULES,
  FIELD_TYPES
} from './queryGrammar.js';
import { createLogger } from '../logger.js';

const logger = createLogger('query');

export class QueryParser {
  constructor() {
    this.tokens = [];
    this.position = 0;
    this.negateNext = false;
  }

  /**
   * Parse the query string
   * @param {string} queryString - query string
   * @param {string} type - data type (ISSUE, USER_STORY, TASK)
   * @returns {Object} parsed query object
   */
  parse(queryString, type = 'ISSUE') {
    if (!queryString || typeof queryString !== 'string') {
      throw new Error('Query string cannot be empty');
    }

    this.tokens = this.tokenize(queryString);
    this.position = 0;
    this.negateNext = false;
    this.dataType = type;

    // A query that yields no tokens (e.g. whitespace only) would otherwise
    // parse into zero filters and silently return every item.
    if (this.tokens.length === 0) {
      throw new Error('Query string cannot be empty');
    }

    const query = {
      filters: [],
      logic: 'AND',
      orderBy: null,
      limit: null,
      groupBy: null,
      type: type
    };

    try {
      this.parseExpression(query);
      return query;
    } catch (error) {
      throw new Error(`Query parsing error: ${error.message}`);
    }
  }

  /**
   * Tokenizer - breaks the query string into tokens
   */
  tokenize(queryString) {
    const tokens = [];
    // Field query: field[symbolic operator][named_operator:]:value
    // A named operator (contains, starts, ends, in, ...) is only captured when
    // followed by ":", so values like "in-progress" are not mistaken for the
    // "in" operator.
    // Value alternatives are anchored by their first character and MUST be
    // tried before the generic [^:\s()]+ class, which would otherwise cut
    // quoted/bracketed values at the first space ("a b" -> "a).
    const regex = /([A-Za-z_][A-Za-z0-9_]*):([><=!~]*)(?:(contains|starts|ends|not_in|in|exists|null|empty):)?("[^"]*"|'[^']*'|\[[^\]]*\]|\([^)]+\)|[^:\s()]+)|(\bAND\b|\bOR\b|\bNOT\b|\bORDER\s+BY\b|\bLIMIT\b|\bGROUP\s+BY\b)|([()])|(\S+)/gi;
    
    let match;
    while ((match = regex.exec(queryString)) !== null) {
      if (match[1] && match[4]) {
        // Field query: field:operator:value
        let operator = match[2] || match[3] || '=';
        let value = this.parseValue(match[4]);

        // No-value operators (field:exists, field:null, field:empty) have no
        // second colon. Treat the bare keyword as the operator, not a value.
        if (!match[2] && !match[3]) {
          const keyword = match[4].toLowerCase();
          if (keyword === 'exists' || keyword === 'null' || keyword === 'empty') {
            operator = keyword;
            value = null;
          } else if (/^\*[^*]+\*$/.test(match[4])) {
            // Wildcard match (field:*text*) is a contains match.
            operator = 'contains';
            value = match[4].slice(1, -1);
          }
        }

        tokens.push({
          type: 'FIELD_QUERY',
          field: match[1].toLowerCase(),
          operator,
          value
        });
      } else if (match[5]) {
        // Logic operator or keyword
        const keyword = match[5].toUpperCase().replace(/\s+/g, '_');
        if (keyword === 'ORDER_BY') {
          tokens.push({ type: 'ORDER_BY' });
        } else if (keyword === 'GROUP_BY') {
          tokens.push({ type: 'GROUP_BY' });
        } else if (keyword === 'LIMIT') {
          tokens.push({ type: 'LIMIT' });
        } else {
          tokens.push({ type: 'LOGIC', operator: keyword });
        }
      } else if (match[6]) {
        // Parentheses
        tokens.push({ type: 'PAREN', value: match[6] });
      } else if (match[7]) {
        // Other tokens
        tokens.push({ type: 'VALUE', value: match[7] });
      }
    }

    return tokens;
  }

  /**
   * Parse value and handle special formats
   */
  parseValue(valueString) {
    // Remove quotes
    if ((valueString.startsWith('"') && valueString.endsWith('"')) ||
        (valueString.startsWith("'") && valueString.endsWith("'"))) {
      return valueString.slice(1, -1);
    }

    // Handle arrays in parentheses [item1,item2,item3]
    if (valueString.startsWith('(') && valueString.endsWith(')')) {
      const arrayContent = valueString.slice(1, -1);
      return arrayContent.split(',').map(item => item.trim());
    }

    // Handle arrays in square brackets [item1,item2,item3]
    if (valueString.startsWith('[') && valueString.endsWith(']')) {
      const arrayContent = valueString.slice(1, -1);
      return arrayContent.split(',').map(item => this.parseValue(item.trim()));
    }

    // Handle range queries 3..8
    if (valueString.includes('..')) {
      const [start, end] = valueString.split('..');
      return { range: [this.parseNumericValue(start), this.parseNumericValue(end)] };
    }

    // Handle numeric values
    if (!isNaN(valueString)) {
      return this.parseNumericValue(valueString);
    }

    // Handle time keywords
    if (TIME_KEYWORDS[valueString]) {
      return TIME_KEYWORDS[valueString]();
    }

    // Handle relative time <7d, >30d
    const timeMatch = valueString.match(/^([<>]=?)(\d+)([dwmy])$/);
    if (timeMatch) {
      const operator = timeMatch[1];
      const value = parseInt(timeMatch[2]);
      const unit = timeMatch[3];
      
      let milliseconds;
      switch (unit) {
        case 'd': milliseconds = value * 24 * 60 * 60 * 1000; break;
        case 'w': milliseconds = value * 7 * 24 * 60 * 60 * 1000; break;
        case 'm': milliseconds = value * 30 * 24 * 60 * 60 * 1000; break;
        case 'y': milliseconds = value * 365 * 24 * 60 * 60 * 1000; break;
      }
      
      const targetDate = new Date(Date.now() - milliseconds);
      return { relativeTime: operator, date: targetDate };
    }

    return valueString;
  }

  /**
   * Parse numeric value
   */
  parseNumericValue(value) {
    const num = Number(value);
    return isNaN(num) ? value : num;
  }

  /**
   * Parse expression
   */
  parseExpression(query) {
    while (this.position < this.tokens.length) {
      const token = this.tokens[this.position];

      switch (token.type) {
        case 'FIELD_QUERY':
          this.parseFieldQuery(query, token);
          break;
        case 'LOGIC':
          this.parseLogicOperator(query, token);
          break;
        case 'ORDER_BY':
          this.parseOrderBy(query);
          break;
        case 'LIMIT':
          this.parseLimit(query);
          break;
        case 'GROUP_BY':
          this.parseGroupBy(query);
          break;
        case 'PAREN':
          this.parseParentheses(query, token);
          break;
        default:
          // Unrecognized input (e.g. Taiga UI syntax like subject~"x") lands
          // here as a VALUE token. Skipping it would silently return
          // unfiltered results; fail loudly instead.
          throw new Error(
            `Unexpected token: ${token.value}. Use the grammar field:operator:value, e.g. subject:contains:"text" or subject:~"text"`
          );
      }
    }
  }

  /**
   * Parse field query
   */
  parseFieldQuery(query, token) {
    const { field, operator, value } = token;

    // Validate field
    if (!VALIDATION_RULES.isValidField(field, this.dataType)) {
      throw new Error(`Invalid field: ${field}`);
    }

    // Normalize operator
    let normalizedOperator = this.normalizeOperator(operator);
    
    // Validate operator
    if (!VALIDATION_RULES.isValidOperator(normalizedOperator)) {
      throw new Error(`Invalid operator: ${operator}`);
    }

    // Validate value
    if (!VALIDATION_RULES.isValidValue(field, value, this.dataType)) {
      logger.debug(`The value for field ${field} may be invalid: ${value}`);
    }

    query.filters.push({
      field,
      operator: normalizedOperator,
      value,
      originalOperator: operator,
      negated: this.negateNext
    });
    this.negateNext = false;

    this.position++;
  }

  /**
   * Normalize operator
   */
  normalizeOperator(operator) {
    switch (operator) {
      case '':
      case '=':
        return OPERATORS.EQUAL;
      case '!=':
        return OPERATORS.NOT_EQUAL;
      case '>':
        return OPERATORS.GREATER_THAN;
      case '>=':
        return OPERATORS.GREATER_EQUAL;
      case '<':
        return OPERATORS.LESS_THAN;
      case '<=':
        return OPERATORS.LESS_EQUAL;
      case '~':
        return OPERATORS.FUZZY;
      default:
        return operator;
    }
  }

  /**
   * Parse logic operator
   */
  parseLogicOperator(query, token) {
    if (token.operator === 'AND' || token.operator === 'OR') {
      query.logic = token.operator;
    } else if (token.operator === 'NOT') {
      // Negate the next field query
      this.negateNext = true;
    }
    this.position++;
  }

  /**
   * Parse ORDER BY clause
   */
  parseOrderBy(query) {
    this.position++; // skip ORDER BY
    
    if (this.position < this.tokens.length) {
      const fieldToken = this.tokens[this.position];
      const field = fieldToken.value || fieldToken.field;
      
      let direction = SORT_DIRECTIONS.ASC;
      if (this.position + 1 < this.tokens.length) {
        const directionToken = this.tokens[this.position + 1];
        if (directionToken.value && 
            (directionToken.value.toUpperCase() === 'DESC' || 
             directionToken.value.toUpperCase() === 'ASC')) {
          direction = directionToken.value.toUpperCase();
          this.position++;
        }
      }

      query.orderBy = { field, direction };
      this.position++;
    }
  }

  /**
   * Parse LIMIT clause
   */
  parseLimit(query) {
    this.position++; // skip LIMIT
    
    if (this.position < this.tokens.length) {
      const limitToken = this.tokens[this.position];
      const limit = parseInt(limitToken.value);
      
      if (!isNaN(limit) && limit > 0) {
        query.limit = limit;
      }
      
      this.position++;
    }
  }

  /**
   * Parse GROUP BY clause
   */
  parseGroupBy(query) {
    this.position++; // skip GROUP BY
    
    if (this.position < this.tokens.length) {
      const fieldToken = this.tokens[this.position];
      query.groupBy = fieldToken.value || fieldToken.field;
      this.position++;
    }
  }

  /**
   * Parse parentheses (used for logic grouping)
   */
  parseParentheses(query, token) {
    // Simplified handling: skip parentheses for now
    // A full implementation would need to handle nested logic expressions
    this.position++;
  }

  /**
   * Validate query object
   */
  validateQuery(query) {
    if (!query.filters || query.filters.length === 0) {
      throw new Error('Query must contain at least one filter');
    }

    // Validate each filter
    for (const filter of query.filters) {
      if (!filter.field || !filter.operator) {
        throw new Error('Filter must contain a field and an operator');
      }
    }

    return true;
  }

  /**
   * Get query statistics
   */
  getQueryStats(query) {
    return {
      filterCount: query.filters.length,
      hasOrderBy: !!query.orderBy,
      hasLimit: !!query.limit,
      hasGroupBy: !!query.groupBy,
      complexity: this.calculateComplexity(query)
    };
  }

  /**
   * Calculate query complexity
   */
  calculateComplexity(query) {
    let complexity = query.filters.length;
    
    if (query.orderBy) complexity += 1;
    if (query.limit) complexity += 0.5;
    if (query.groupBy) complexity += 2;
    
    return Math.round(complexity * 10) / 10;
  }
}

export default QueryParser;