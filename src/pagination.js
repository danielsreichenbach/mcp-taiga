/**
 * Pagination utilities for Taiga API
 * Separated to avoid circular dependencies
 */

import { createLogger } from './logger.js';

const logger = createLogger('pagination');

/**
 * Fetch all paginated results from Taiga API
 * Taiga returns a plain JSON array and signals pagination through the
 * x-pagination-next HTTP header. Some deployments use a results/next
 * envelope instead; both formats are handled.
 * @param {Function} fetchFunction - Async function that fetches a page of data
 * @param {Object} initialParams - Initial query parameters
 * @param {number} maxPages - Maximum number of pages to fetch (default: 100, safety limit)
 * @returns {Promise<Array>} - Complete array of all items across all pages
 */
export async function fetchAllPaginated(fetchFunction, initialParams = {}, maxPages = 100) {
  let allItems = [];
  let currentPage = 1;
  let hasMore = true;

  while (hasMore && currentPage <= maxPages) {
    try {
      // Fetch current page
      const params = {
        ...initialParams,
        page: currentPage
      };

      const response = await fetchFunction(params);

      // Handle different response formats
      let items = [];
      let nextUrl = null;

      if (Array.isArray(response.data)) {
        // Taiga format: plain array, pagination via response headers
        items = response.data;
        nextUrl = response.headers?.['x-pagination-next'] || null;
      } else if (response.data && Array.isArray(response.data.results)) {
        // Envelope format: results array with a next link
        items = response.data.results;
        nextUrl = response.data.next || null;
      }

      // Add items to result
      allItems = allItems.concat(items);

      // Check if we should continue
      if (nextUrl && items.length > 0) {
        currentPage++;
      } else {
        hasMore = false;
      }
    } catch (error) {
      // If pagination fails, return what we have so far
      logger.warn(`Pagination stopped at page ${currentPage}: ${error.message}`);
      break;
    }
  }

  if (currentPage > maxPages) {
    logger.warn(`Reached maximum page limit (${maxPages}). Results may be incomplete.`);
  }

  return allItems;
}