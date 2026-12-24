/**
 * CSV Export Utility
 */

import { downloadBlob } from './file-utils.js';

/**
 * Convert array of objects to CSV string
 */
export function toCSV(data, options = {}) {
  if (!data || !data.length) return '';
  
  const { delimiter = ',', includeHeader = true } = options;
  
  // Collect all unique keys across all rows
  const allKeys = new Set();
  data.forEach(row => {
    Object.keys(row).forEach(key => allKeys.add(key));
  });
  
  const headers = Array.from(allKeys);
  const lines = [];
  
  // Header row
  if (includeHeader) {
    lines.push(headers.map(h => escapeCSV(h, delimiter)).join(delimiter));
  }
  
  // Data rows
  for (const row of data) {
    const values = headers.map(h => escapeCSV(row[h] ?? '', delimiter));
    lines.push(values.join(delimiter));
  }
  
  return lines.join('\n');
}

/**
 * Escape value for CSV
 */
function escapeCSV(value, delimiter) {
  const str = String(value);
  
  // Escape if contains delimiter, quote, or newline
  if (str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  
  return str;
}

/**
 * Download CSV file
 */
export function downloadCSV(csvContent, filename = 'ga4-data.csv') {
  const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename);
}

/**
 * Generate timestamped filename
 */
export function generateFilename(prefix = 'ga4-capture') {
  const now = new Date();
  const timestamp = now.toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '_')
    .slice(0, 19);
  return `${prefix}_${timestamp}.csv`;
}
