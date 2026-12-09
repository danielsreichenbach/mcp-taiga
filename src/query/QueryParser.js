/**
 * Advanced Query Parser for Taiga MCP Server
 */

import {
  OPERATORS,
  SORT_DIRECTIONS,
  TIME_KEYWORDS,
  VALIDATION_RULES
} from './queryGrammar.js';
import { createLogger } from '../logger.js';

const logger = createLogger('query');

// Clause tokens end the boolean expression. They may only appear once, after
// the filters.
const CLAUSE_TOKENS = new Set(['ORDER_BY', 'LIMIT', 'GROUP_BY']);

export class QueryParser {
  constructor() {
    this.tokens = [];
    this.position = 0;
    this.expressionTokens = [];
    this.expressionPosition = 0;
    this.dataType = 'ISSUE';
    this.currentQuery = null;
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

    const tokens = this.tokenize(queryString);

    // A query that yields no tokens (e.g. whitespace only) would otherwise
    // parse into zero filters and silently return every item.
    if (tokens.length === 0) {
      throw new Error('Query string cannot be empty');
    }

    this.dataType = type;
    const query = {
      filters: [],
      logic: 'AND',
      expression: null,
      orderBy: null,
      limit: null,
      groupBy: null,
      type
    };
    this.currentQuery = query;

    try {
      const clauseIndex = tokens.findIndex((token) => CLAUSE_TOKENS.has(token.type));
      const expressionTokens = clauseIndex === -1 ? tokens : tokens.slice(0, clauseIndex);
      const clauseTokens = clauseIndex === -1 ? [] : tokens.slice(clauseIndex);

      if (expressionTokens.length === 0) {
        throw new Error('Query must contain at least one filter');
      }

      this.expressionTokens = expressionTokens;
      this.expressionPosition = 0;
      query.expression = this.parseOrExpression();

      if (this.expressionPosition < expressionTokens.length) {
        throw new Error(
          `Unexpected token: ${this.describeToken(expressionTokens[this.expressionPosition])}`
        );
      }

      // The flat filter list keeps the legacy contract for callers that use
      // applyFilters(); the expression tree carries the real boolean shape.
      this.assignNegation(query.expression, false);
      query.logic = this.expressionLogic(query.expression);

      this.tokens = clauseTokens;
      this.position = 0;
      while (this.position < this.tokens.length) {
        const token = this.tokens[this.position];
        switch (token.type) {
          case 'ORDER_BY':
            this.parseOrderBy(query);
            break;
          case 'LIMIT':
            this.parseLimit(query);
            break;
          case 'GROUP_BY':
            this.parseGroupBy(query);
            break;
          default:
            throw new Error(`Unexpected token: ${this.describeToken(token)}`);
        }
      }

      return query;
    } catch (error) {
      throw new Error(`Query parsing error: ${error.message}`);
    } finally {
      this.currentQuery = null;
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
   * OR has the lowest precedence; AND binds tighter; NOT binds tightest.
   */
  parseOrExpression() {
    let left = this.parseAndExpression();

    while (this.peekLogic('OR')) {
      this.consumeExpressionToken();
      const right = this.parseAndExpression();
      left = { type: 'or', left, right };
    }

    return left;
  }

  parseAndExpression() {
    let left = this.parseNotExpression();

    while (true) {
      if (this.peekLogic('AND')) {
        this.consumeExpressionToken();
      } else if (!this.startsPrimary(this.peekExpressionToken())) {
        break;
      }

      const right = this.parseNotExpression();
      left = { type: 'and', left, right };
    }

    return left;
  }

  parseNotExpression() {
    if (this.peekLogic('NOT')) {
      this.consumeExpressionToken();
      return { type: 'not', operand: this.parseNotExpression() };
    }

    return this.parsePrimaryExpression();
  }

  parsePrimaryExpression() {
    const token = this.peekExpressionToken();

    if (!token) {
      throw new Error('Unexpected end of query');
    }

    if (token.type === 'PAREN' && token.value === '(') {
      this.consumeExpressionToken();
      const expression = this.parseOrExpression();
      const closing = this.peekExpressionToken();

      if (!closing || closing.type !== 'PAREN' || closing.value !== ')') {
        throw new Error('Unbalanced parentheses');
      }

      this.consumeExpressionToken();
      return expression;
    }

    if (token.type === 'FIELD_QUERY') {
      this.consumeExpressionToken();
      return { type: 'filter', filter: this.buildFilter(token) };
    }

    throw new Error(`Unexpected token: ${this.describeToken(token)}`);
  }

  /**
   * Validate one field query and add its filter to the flat list.
   */
  buildFilter(token) {
    const { field, operator, value } = token;

    if (!VALIDATION_RULES.isValidField(field, this.dataType)) {
      throw new Error(`Invalid field: ${field}`);
    }

    let normalizedOperator = this.normalizeOperator(operator);

    // Range values are parsed into { range: [start, end] } and need the
    // dedicated range operator, not equality.
    if (value && typeof value === 'object' && Array.isArray(value.range)) {
      normalizedOperator = OPERATORS.RANGE;
    }

    if (!VALIDATION_RULES.isValidOperator(normalizedOperator)) {
      throw new Error(`Invalid operator: ${operator}`);
    }

    if (!VALIDATION_RULES.isValidValue(field, value, this.dataType)) {
      logger.debug(`The value for field ${field} may be invalid: ${value}`);
    }

    const filter = {
      field,
      operator: normalizedOperator,
      value,
      originalOperator: operator,
      negated: false
    };
    this.currentQuery.filters.push(filter);
    return filter;
  }

  peekExpressionToken() {
    return this.expressionTokens[this.expressionPosition];
  }

  consumeExpressionToken() {
    const token = this.expressionTokens[this.expressionPosition];
    this.expressionPosition++;
    return token;
  }

  peekLogic(operator) {
    const token = this.peekExpressionToken();
    return Boolean(token) && token.type === 'LOGIC' && token.operator === operator;
  }

  startsPrimary(token) {
    return Boolean(token) && (
      token.type === 'FIELD_QUERY' ||
      (token.type === 'PAREN' && token.value === '(') ||
      (token.type === 'LOGIC' && token.operator === 'NOT')
    );
  }

  describeToken(token) {
    if (!token) return 'end of query';
    return token.value ?? token.field ?? token.operator ?? token.type;
  }

  /**
   * Set each filter's legacy negated flag from the number of NOT ancestors.
   */
  assignNegation(node, negated) {
    if (!node) return;

    if (node.type === 'filter') {
      node.filter.negated = negated;
    } else if (node.type === 'not') {
      this.assignNegation(node.operand, !negated);
    } else if (node.type === 'and' || node.type === 'or') {
      this.assignNegation(node.left, negated);
      this.assignNegation(node.right, negated);
    }
  }

  /**
   * Summarize the expression for the legacy logic field and validateQuery.
   */
  expressionLogic(node) {
    const operators = new Set();
    this.collectLogicOperators(node, operators);

    if (operators.has('AND') && operators.has('OR')) return 'MIXED';
    if (operators.has('OR')) return 'OR';
    return 'AND';
  }

  collectLogicOperators(node, operators) {
    if (!node) return;

    if (node.type === 'and' || node.type === 'or') {
      operators.add(node.type.toUpperCase());
      this.collectLogicOperators(node.left, operators);
      this.collectLogicOperators(node.right, operators);
    } else if (node.type === 'not') {
      this.collectLogicOperators(node.operand, operators);
    }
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
