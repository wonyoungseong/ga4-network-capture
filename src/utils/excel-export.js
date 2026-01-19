/**
 * Excel Export Utility
 * Exports GA4 requests to Excel with separate sheets per event type
 */

/**
 * Generate Excel file with event-based sheets
 * @param {Array} requests - Array of captured requests
 * @param {Object} schema - Current schema (optional)
 * @returns {Blob} Excel file blob
 */
export function generateExcel(requests, schema = null) {
  // Group requests by event name
  const eventGroups = groupRequestsByEvent(requests);

  // Create workbook
  const wb = XLSX.utils.book_new();

  // Get schema parameters for each event
  const schemaParams = {};
  if (schema && schema.events) {
    schema.events.forEach(event => {
      schemaParams[event.eventName] = event.parameters.map(p => p.name);
    });
  }

  // Create a sheet for each event type
  Object.entries(eventGroups).forEach(([eventName, events]) => {
    const sheetData = createSheetData(eventName, events, schemaParams[eventName] || []);
    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Set column widths
    ws['!cols'] = getColumnWidths(sheetData[0]);

    // Sanitize sheet name (Excel has 31 char limit and special char restrictions)
    const sheetName = sanitizeSheetName(eventName);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  // If no events, create an empty sheet
  if (Object.keys(eventGroups).length === 0) {
    const ws = XLSX.utils.aoa_to_sheet([['No events captured']]);
    XLSX.utils.book_append_sheet(wb, ws, 'No Data');
  }

  // Generate Excel file
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/**
 * Group requests by event name
 */
function groupRequestsByEvent(requests) {
  const groups = {};

  requests.forEach(request => {
    if (!request.parsed) return;

    request.parsed.events.forEach(event => {
      const eventName = event.name || 'unknown';
      if (!groups[eventName]) {
        groups[eventName] = [];
      }

      groups[eventName].push({
        event,
        request,
        parsed: request.parsed
      });
    });
  });

  return groups;
}

/**
 * Create sheet data for an event type
 */
function createSheetData(eventName, events, schemaParams) {
  // Base columns
  const baseColumns = ['eventName', 'timestamp', 'page_location', 'client_id', 'session_id'];

  // Parameters to exclude
  const excludeParams = new Set(['items', 'ecommerce']);

  // Collect all unique parameter names from actual events (excluding items)
  const actualParams = new Set();
  events.forEach(({ event }) => {
    if (event.params) {
      Object.keys(event.params).forEach(key => {
        if (!excludeParams.has(key)) {
          actualParams.add(key);
        }
      });
    }
  });

  // Combine schema params and actual params (schema first, then additional actual params)
  // Exclude 'items' from schema params as well
  const paramColumns = schemaParams.filter(p => !excludeParams.has(p));
  actualParams.forEach(param => {
    if (!paramColumns.includes(param)) {
      paramColumns.push(param);
    }
  });

  // Collect all unique item properties across all events
  const itemProperties = collectItemProperties(events);
  const maxItemCount = getMaxItemCount(events);

  // Generate items columns: items0_item_id, items0_item_name, items1_item_id, ...
  const itemColumns = [];
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => {
      const propName = getItemPropName(prop);
      itemColumns.push(`items${i}_${propName}`);
    });
  }

  // Header row
  const headers = [...baseColumns, ...paramColumns, ...itemColumns];
  const rows = [headers];

  // Data rows
  events.forEach(({ event, request, parsed }) => {
    const row = [];

    // Base columns
    row.push(event.name || eventName); // eventName
    row.push(formatTimestamp(request.timestamp)); // timestamp
    row.push(parsed.common.dl || ''); // page_location
    row.push(parsed.common.cid || ''); // client_id
    row.push(parsed.common.sid || ''); // session_id

    // Parameter columns (excluding items)
    paramColumns.forEach(paramName => {
      const paramData = event.params?.[paramName];
      if (paramData) {
        row.push(paramData.value !== undefined ? paramData.value : paramData);
      } else {
        row.push(''); // Empty if not present
      }
    });

    // Item columns
    const products = parsed.products || {};
    for (let i = 0; i < maxItemCount; i++) {
      // GA4 products are 1-indexed (pr1, pr2, ...), convert to 0-indexed
      const product = products[i + 1] || {};
      itemProperties.forEach(prop => {
        row.push(product[prop] || '');
      });
    }

    rows.push(row);
  });

  return rows;
}

/**
 * GA4 item property abbreviation to full name mapping
 */
const ITEM_PROP_NAMES = {
  'id': 'item_id',
  'nm': 'item_name',
  'br': 'item_brand',
  'ca': 'item_category',
  'ca2': 'item_category2',
  'ca3': 'item_category3',
  'ca4': 'item_category4',
  'ca5': 'item_category5',
  'va': 'item_variant',
  'pr': 'price',
  'qt': 'quantity',
  'cp': 'coupon',
  'ds': 'discount',
  'af': 'affiliation',
  'lo': 'item_list_name',
  'li': 'item_list_id',
  'lp': 'index',
  'ln': 'location_id'
};

/**
 * Get readable item property name
 */
function getItemPropName(abbrev) {
  return ITEM_PROP_NAMES[abbrev] || abbrev;
}

/**
 * Collect all unique item properties from events
 */
function collectItemProperties(events) {
  const properties = new Set();

  // Standard GA4 item properties in preferred order
  const standardProps = ['id', 'nm', 'br', 'ca', 'va', 'pr', 'qt', 'cp', 'ds', 'af', 'lo'];

  events.forEach(({ parsed }) => {
    const products = parsed.products || {};
    Object.values(products).forEach(product => {
      Object.keys(product).forEach(key => properties.add(key));
    });
  });

  // Sort: standard properties first, then others alphabetically
  const sortedProps = [];
  standardProps.forEach(prop => {
    if (properties.has(prop)) {
      sortedProps.push(prop);
      properties.delete(prop);
    }
  });
  // Add remaining properties
  Array.from(properties).sort().forEach(prop => sortedProps.push(prop));

  return sortedProps;
}

/**
 * Get maximum number of items across all events
 */
function getMaxItemCount(events) {
  let maxCount = 0;
  events.forEach(({ parsed }) => {
    const products = parsed.products || {};
    const indices = Object.keys(products).map(k => parseInt(k)).filter(n => !isNaN(n));
    if (indices.length > 0) {
      maxCount = Math.max(maxCount, Math.max(...indices));
    }
  });
  return maxCount;
}

/**
 * Format timestamp for Excel
 */
function formatTimestamp(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return date.toISOString().replace('T', ' ').replace('Z', '');
}

/**
 * Sanitize sheet name for Excel compatibility
 */
function sanitizeSheetName(name) {
  // Excel sheet name rules:
  // - Max 31 characters
  // - Cannot contain: \ / ? * [ ]
  // - Cannot be empty
  let sanitized = name
    .replace(/[\\\/\?\*\[\]]/g, '_')
    .substring(0, 31);

  return sanitized || 'Sheet';
}

/**
 * Calculate column widths based on content
 */
function getColumnWidths(headers) {
  return headers.map(header => {
    const len = String(header).length;
    return { wch: Math.max(len + 2, 12) };
  });
}

/**
 * Download Excel file
 */
export function downloadExcel(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generate filename with timestamp
 */
export function generateExcelFilename(prefix = 'ga4-export') {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').substring(0, 19);
  return `${prefix}_${timestamp}.xlsx`;
}
