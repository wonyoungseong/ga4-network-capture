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

  // Get schema parameters and items schema for each event (including common parameters)
  const schemaParams = {};
  const schemaItemsMap = {};  // eventName -> itemsSchema array
  const schemaCommonParams = schema?.commonParameters?.map(p => p.name) || [];
  if (schema && schema.events) {
    schema.events.forEach(event => {
      // Combine event params with common params
      const eventParams = event.parameters.map(p => p.name);
      schemaParams[event.eventName] = [...eventParams, ...schemaCommonParams];
      // Store items schema if exists
      if (event.itemsSchema && event.itemsSchema.length > 0) {
        schemaItemsMap[event.eventName] = event.itemsSchema;
      }
    });
  }

  // 1. Create Overview sheet (schema validation)
  if (schema && schema.events) {
    const overviewData = createOverviewSheet(eventGroups, schema);
    const wsOverview = XLSX.utils.aoa_to_sheet(overviewData);
    wsOverview['!cols'] = getColumnWidths(overviewData[0] || ['Overview']);
    XLSX.utils.book_append_sheet(wb, wsOverview, 'Overview');
  }

  // 2. Create Raw Data sheet (all events, all parameters)
  const rawData = createRawDataSheet(requests);
  const wsRaw = XLSX.utils.aoa_to_sheet(rawData);
  wsRaw['!cols'] = getColumnWidths(rawData[0] || ['No Data']);
  XLSX.utils.book_append_sheet(wb, wsRaw, 'Raw Data');

  // 3. Create a sheet for each event type
  Object.entries(eventGroups).forEach(([eventName, events]) => {
    const sheetData = createSheetData(eventName, events, schemaParams[eventName] || [], schemaItemsMap[eventName] || null);
    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Set column widths
    ws['!cols'] = getColumnWidths(sheetData[0]);

    // Sanitize sheet name (Excel has 31 char limit and special char restrictions)
    const sheetName = sanitizeSheetName(eventName);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  // If no events, create an empty sheet
  if (Object.keys(eventGroups).length === 0 && !schema) {
    const ws = XLSX.utils.aoa_to_sheet([['No events captured']]);
    XLSX.utils.book_append_sheet(wb, ws, 'No Data');
  }

  // Generate Excel file
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/**
 * Create Overview sheet - shows O/X for each schema parameter per event
 * Format: Each event has its own section with its parameters
 */
function createOverviewSheet(eventGroups, schema) {
  const rows = [];

  // Title
  rows.push(['Schema Validation Overview']);
  rows.push(['Generated: ' + new Date().toLocaleString()]);
  rows.push([]);  // Empty row

  // Collect all captured parameter values per event type
  const capturedByEvent = {};
  Object.entries(eventGroups).forEach(([eventName, events]) => {
    capturedByEvent[eventName] = {
      count: events.length,
      params: new Set(),
      commonParams: {}
    };

    events.forEach(({ event, parsed }) => {
      // Event parameters
      if (event.params) {
        Object.keys(event.params).forEach(key => capturedByEvent[eventName].params.add(key));
      }
      // Common parameters (cu, ta, etc.)
      Object.keys(parsed.common).forEach(key => {
        capturedByEvent[eventName].commonParams[key] = true;
      });
    });
  });

  // Common parameter key to name mapping
  const commonKeyToName = {
    'cu': 'currency',
    'ta': 'affiliation',
    'tr': 'value',
    'ts': 'shipping',
    'tt': 'tax'
  };

  // For each schema event
  schema.events.forEach(schemaEvent => {
    const eventName = schemaEvent.eventName;
    const captured = capturedByEvent[eventName];

    // Event header
    rows.push([`Event: ${eventName}`, `Captured: ${captured ? captured.count : 0} times`]);
    rows.push(['Parameter', 'Status', 'Expected Value']);

    // Event parameters
    const eventParams = schemaEvent.parameters.filter(p =>
      p.name !== 'items' && p.name !== 'ecommerce' && !p.isUserProperty
    );

    eventParams.forEach(param => {
      let status = 'X';
      if (captured) {
        if (captured.params.has(param.name)) {
          status = 'O';
        }
        // Also check common params mapping
        const commonKey = Object.keys(commonKeyToName).find(k => commonKeyToName[k] === param.name);
        if (commonKey && captured.commonParams[commonKey]) {
          status = 'O';
        }
      }
      rows.push([param.name, status, param.value || '']);
    });

    // Common parameters
    if (schema.commonParameters && schema.commonParameters.length > 0) {
      rows.push(['--- Common Parameters ---', '', '']);
      schema.commonParameters.forEach(param => {
        let status = 'X';
        if (captured) {
          if (captured.params.has(param.name)) {
            status = 'O';
          }
          // Check common params by key
          const commonKey = Object.keys(commonKeyToName).find(k => commonKeyToName[k] === param.name);
          if (commonKey && captured.commonParams[commonKey]) {
            status = 'O';
          }
          // Direct check
          if (captured.commonParams[param.name]) {
            status = 'O';
          }
        }
        rows.push([param.name, status, param.value || '']);
      });
    }

    rows.push([]);  // Empty row between events
  });

  // Events captured but not in schema
  const schemaEventNames = new Set(schema.events.map(e => e.eventName));
  const uncapturedEvents = Object.keys(capturedByEvent).filter(name => !schemaEventNames.has(name));

  if (uncapturedEvents.length > 0) {
    rows.push(['=== Events NOT in Schema ===']);
    uncapturedEvents.forEach(eventName => {
      const captured = capturedByEvent[eventName];
      rows.push([eventName, `${captured.count} times`, Array.from(captured.params).join(', ')]);
    });
  }

  return rows;
}

/**
 * Create Raw Data sheet - all events with all parameters in one table
 */
function createRawDataSheet(requests) {
  // Collect all unique parameter names across all events
  const allParams = new Set();
  const allCommonKeys = new Set();

  requests.forEach(request => {
    if (!request.parsed) return;

    request.parsed.events.forEach(event => {
      if (event.params) {
        Object.keys(event.params).forEach(key => allParams.add(key));
      }
    });

    Object.keys(request.parsed.common).forEach(key => allCommonKeys.add(key));
  });

  // Sort parameters alphabetically
  const sortedParams = Array.from(allParams).sort();
  const sortedCommonKeys = Array.from(allCommonKeys).sort();

  // Common key labels
  const commonKeyLabels = {
    'cid': 'client_id',
    'sid': 'session_id',
    'dl': 'page_location',
    'dt': 'page_title',
    'dr': 'page_referrer',
    'cu': 'currency',
    'ta': 'affiliation',
    'tr': 'revenue',
    'ts': 'shipping',
    'tt': 'tax',
    'tid': 'measurement_id'
  };

  // Headers
  const baseHeaders = ['eventName', 'timestamp'];
  const commonHeaders = sortedCommonKeys.map(k => commonKeyLabels[k] || k);
  const paramHeaders = sortedParams.map(p => `ep.${p}`);
  const headers = [...baseHeaders, ...commonHeaders, ...paramHeaders];

  const rows = [headers];

  // Data rows
  requests.forEach(request => {
    if (!request.parsed) return;

    request.parsed.events.forEach(event => {
      const row = [];

      // Base columns
      row.push(event.name || '');
      row.push(formatTimestamp(request.timestamp));

      // Common parameters
      sortedCommonKeys.forEach(key => {
        row.push(request.parsed.common[key] || '');
      });

      // Event parameters
      sortedParams.forEach(paramName => {
        const paramData = event.params?.[paramName];
        if (paramData) {
          row.push(paramData.value !== undefined ? paramData.value : paramData);
        } else {
          row.push('');
        }
      });

      rows.push(row);
    });
  });

  return rows;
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
 * @param {string} eventName - Event name
 * @param {Array} events - Array of captured events
 * @param {Array} schemaParams - Schema parameters (from GTM JSON)
 * @param {Array|null} schemaItemsSchema - Schema items properties (from GTM JSON)
 */
function createSheetData(eventName, events, schemaParams, schemaItemsSchema = null) {
  // Base columns
  const baseColumns = ['eventName', 'timestamp', 'page_location', 'client_id', 'session_id'];

  // Parameters to exclude from param columns (handled separately or not applicable)
  const excludeParams = new Set(['items', 'ecommerce']);

  // Determine parameter columns: STRICTLY schema-based when schema is provided
  let paramColumns;
  const hasSchema = schemaParams && schemaParams.length > 0;

  if (hasSchema) {
    // Schema provided: use ONLY schema params (exclude items/ecommerce)
    // DO NOT add columns from actual data - this ensures uncaptured params show as empty cells
    paramColumns = schemaParams.filter(p => !excludeParams.has(p));
  } else {
    // No schema: collect all unique parameter names from actual events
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
    // Also collect ecommerce common params from actual data when no schema
    events.forEach(({ parsed }) => {
      ['cu', 'ta', 'tr', 'ts', 'tt', 'tcc'].forEach(key => {
        if (parsed.common[key]) {
          // Convert to readable name for display
          const names = { 'cu': 'currency', 'ta': 'transaction_affiliation', 'tr': 'transaction_revenue', 'ts': 'transaction_shipping', 'tt': 'transaction_tax', 'tcc': 'coupon_code' };
          actualParams.add(names[key] || key);
        }
      });
    });
    paramColumns = Array.from(actualParams);
  }

  // Determine item properties: STRICTLY schema-based when itemsSchema is provided
  let itemProperties = [];
  const hasItemsSchema = schemaItemsSchema && schemaItemsSchema.length > 0;

  if (hasItemsSchema) {
    // Use schema items properties ONLY - DO NOT add from actual data
    itemProperties = schemaItemsSchema.map(prop => ({
      key: getItemKeyFromSchemaName(prop),  // schema name -> actual data key
      name: prop  // Use schema name for header
    }));
  } else {
    // No items schema: fall back to collecting from actual data
    itemProperties = collectItemProperties(events);
  }

  // Determine max item count: use at least 1 if schema has items, otherwise from actual data
  let maxItemCount = getMaxItemCount(events);
  if (hasItemsSchema && maxItemCount === 0) {
    maxItemCount = 1;  // Show at least 1 item column set if schema expects items
  }

  // Generate items columns: items0_item_id, items0_item_name, items1_item_id, ...
  const itemColumns = [];
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => {
      itemColumns.push(`items${i}_${prop.name}`);
    });
  }

  // Header row - parameter columns include schema-defined ecommerce params (currency, etc.)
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

    // Parameter columns - use getParamValueWithMapping for schema name -> GA4 key mapping
    paramColumns.forEach(paramName => {
      const value = getParamValueWithMapping(paramName, event.params, parsed.common);
      row.push(value);
    });

    // Item columns - use per-event products for batched requests
    const products = event.products || parsed.products || {};
    for (let i = 0; i < maxItemCount; i++) {
      // GA4 products are 1-indexed (pr1, pr2, ...), convert to 0-indexed
      const product = products[i + 1] || {};
      itemProperties.forEach(prop => {
        // Use helper function to get value (handles array key mappings like index -> [Position, List Position])
        row.push(getProductFieldValueForExcel(product, prop.key));
      });
    }

    rows.push(row);
  });

  return rows;
}

/**
 * Convert schema item property name to actual data key(s)
 * Schema uses item_id, item_name, etc. - data uses ID, Name, Category, etc.
 * Returns array of possible keys for properties that can have multiple mappings
 */
function getItemKeyFromSchemaName(schemaName) {
  const schemaToDataKey = {
    'item_id': 'ID',
    'item_name': 'Name',
    'item_brand': 'Brand',
    'item_category': 'Category',
    'item_category2': 'Category2',
    'item_category3': 'Category3',
    'item_category4': 'Category4',
    'item_category5': 'Category5',
    'item_variant': 'Variant',
    'price': 'Price',
    'quantity': 'Quantity',
    'coupon': 'Coupon Code',
    'discount': 'Discount',
    'index': ['Position', 'List Position'],  // ps -> Position, lp -> List Position
    'affiliation': 'Affiliation',
    'item_list_name': 'List Name',
    'item_list_id': 'List ID',
    'location_id': 'Location ID'
  };
  return schemaToDataKey[schemaName] || schemaName;
}

/**
 * Get product field value handling array mappings
 */
function getProductFieldValueForExcel(product, keyOrKeys) {
  if (Array.isArray(keyOrKeys)) {
    for (const key of keyOrKeys) {
      if (product[key] !== undefined && product[key] !== null && product[key] !== '') {
        return product[key];
      }
    }
    return '';
  }
  return product[keyOrKeys] || '';
}

/**
 * Schema name to GA4 common parameter key mapping
 * Used to find actual data when schema uses human-readable names
 */
const SCHEMA_TO_GA4_COMMON_MAP = {
  'currency': 'cu',
  'transaction_id': 'ti',
  'affiliation': 'ta',
  'transaction_affiliation': 'ta',
  'value': 'tr',
  'transaction_revenue': 'tr',
  'shipping': 'ts',
  'transaction_shipping': 'ts',
  'tax': 'tt',
  'transaction_tax': 'tt',
  'coupon': 'tcc',
  'coupon_code': 'tcc'
};

/**
 * Get parameter value with schema-to-GA4 mapping support
 * Checks event params first, then common params with mapping
 * @param {string} paramName - Schema parameter name
 * @param {Object} eventParams - Event parameters object
 * @param {Object} commonParams - Common parameters object (parsed.common)
 * @returns {any} Parameter value or empty string
 */
function getParamValueWithMapping(paramName, eventParams, commonParams) {
  // 1. Check event params first (direct match)
  if (eventParams && eventParams[paramName]) {
    const paramData = eventParams[paramName];
    return paramData.value !== undefined ? paramData.value : paramData;
  }

  // 2. Check GA4 common mapping (schema name -> GA4 key)
  const ga4Key = SCHEMA_TO_GA4_COMMON_MAP[paramName];
  if (ga4Key && commonParams && commonParams[ga4Key]) {
    return commonParams[ga4Key];
  }

  // 3. Direct check in common params
  if (commonParams && commonParams[paramName]) {
    return commonParams[paramName];
  }

  return '';  // Not found
}

/**
 * GA4 item property to standard name mapping
 * Handles both abbreviated keys (id, nm, ca) and full names (ID, Name, Category)
 */
const ITEM_PROP_NAMES = {
  // Abbreviated keys (from non-compressed format)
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
  'ln': 'location_id',
  // Full names (from compressed format parsing)
  'ID': 'item_id',
  'Name': 'item_name',
  'Brand': 'item_brand',
  'Category': 'item_category',
  'Category2': 'item_category2',
  'Category3': 'item_category3',
  'Category4': 'item_category4',
  'Category5': 'item_category5',
  'Variant': 'item_variant',
  'Price': 'price',
  'Quantity': 'quantity',
  'Coupon Code': 'coupon',
  'Discount': 'discount',
  'Affiliation': 'affiliation',
  'List Name': 'item_list_name',
  'List ID': 'item_list_id',
  'List Position': 'index',
  'Position': 'position'
};

/**
 * Get readable item property name
 */
function getItemPropName(abbrev) {
  return ITEM_PROP_NAMES[abbrev] || abbrev;
}

/**
 * Collect all unique item properties from events and normalize them
 * Returns array of { key: originalKey, name: standardName } objects
 */
function collectItemProperties(events) {
  const propertiesMap = new Map(); // standardName -> originalKey

  // Standard GA4 item properties in preferred order
  const standardOrder = [
    'item_id', 'item_name', 'item_brand', 'item_category',
    'item_category2', 'item_category3', 'item_category4', 'item_category5',
    'item_variant', 'price', 'quantity', 'coupon', 'discount',
    'affiliation', 'item_list_name', 'item_list_id', 'index', 'position'
  ];

  events.forEach(({ parsed }) => {
    const products = parsed.products || {};
    Object.values(products).forEach(product => {
      Object.keys(product).forEach(key => {
        const standardName = ITEM_PROP_NAMES[key] || key;
        if (!propertiesMap.has(standardName)) {
          propertiesMap.set(standardName, key);
        }
      });
    });
  });

  // Sort: standard properties first, then others alphabetically
  const sortedProps = [];
  standardOrder.forEach(standardName => {
    if (propertiesMap.has(standardName)) {
      sortedProps.push({
        key: propertiesMap.get(standardName),
        name: standardName
      });
      propertiesMap.delete(standardName);
    }
  });

  // Add remaining (custom) properties
  Array.from(propertiesMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([standardName, originalKey]) => {
      sortedProps.push({
        key: originalKey,
        name: standardName
      });
    });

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
 * Generate filename with Korean timestamp and site info
 * Format: GA4 DEBUGGING_{{site_name}}_{{site_country}}_{{YYYYMMDD}}_{{HHmmss}}.xlsx
 * @param {string} siteName - Site name from captured data
 * @param {string} siteCountry - Site country from captured data
 */
export function generateExcelFilename(siteName = '', siteCountry = '') {
  // Korean time (UTC + 9)
  const now = new Date();
  const koreaOffset = 9 * 60; // Korea is UTC+9
  const koreaTime = new Date(now.getTime() + (koreaOffset + now.getTimezoneOffset()) * 60 * 1000);

  const year = koreaTime.getFullYear();
  const month = String(koreaTime.getMonth() + 1).padStart(2, '0');
  const day = String(koreaTime.getDate()).padStart(2, '0');
  const hours = String(koreaTime.getHours()).padStart(2, '0');
  const minutes = String(koreaTime.getMinutes()).padStart(2, '0');
  const seconds = String(koreaTime.getSeconds()).padStart(2, '0');

  const dateStr = `${year}${month}${day}`;
  const timeStr = `${hours}${minutes}${seconds}`;

  // Sanitize site name and country for filename
  const safeSiteName = (siteName || 'Unknown').replace(/[\\/:*?"<>|]/g, '_');
  const safeSiteCountry = (siteCountry || 'Unknown').replace(/[\\/:*?"<>|]/g, '_');

  return `GA4 DEBUGGING_${safeSiteName}_${safeSiteCountry}_${dateStr}_${timeStr}.xlsx`;
}

/**
 * Extract site_name and site_country from requests
 * @param {Array} requests - Array of captured requests
 * @returns {Object} { siteName, siteCountry }
 */
function extractSiteInfo(requests) {
  let siteName = '';
  let siteCountry = '';

  for (const request of requests) {
    if (!request.parsed) continue;

    for (const event of request.parsed.events) {
      if (event.params) {
        if (!siteName && event.params.site_name) {
          siteName = event.params.site_name.value || event.params.site_name;
        }
        if (!siteCountry && event.params.site_country) {
          siteCountry = event.params.site_country.value || event.params.site_country;
        }
        if (siteName && siteCountry) break;
      }
    }
    if (siteName && siteCountry) break;
  }

  return { siteName, siteCountry };
}

/**
 * Export Excel with embedded images using ExcelJS
 * @param {Array} requests - Array of captured requests
 * @param {Map} visits - Visit tracking map
 * @param {Map} screenshotMap - Map of visitId -> screenshot data
 * @param {Object} schema - Current schema (optional)
 */
export async function exportExcelWithImages(requests, visits, screenshotMap, schema = null) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GA4 Network Capture';
  workbook.created = new Date();

  const eventGroups = groupRequestsByEventWithVisit(requests);

  const schemaParams = {};
  if (schema && schema.events) {
    schema.events.forEach(event => {
      schemaParams[event.eventName] = event.parameters.map(p => p.name);
    });
  }

  for (const [eventName, events] of Object.entries(eventGroups)) {
    await createEventSheetWithImages(workbook, eventName, events, schemaParams[eventName] || [], screenshotMap);
  }

  await createAllEventsSheetWithImages(workbook, requests, screenshotMap);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

  // Extract site info from requests for filename
  const { siteName, siteCountry } = extractSiteInfo(requests);
  const filename = generateExcelFilename(siteName, siteCountry);
  downloadExcel(blob, filename);
}

function groupRequestsByEventWithVisit(requests) {
  const groups = {};
  requests.forEach(request => {
    if (!request.parsed) return;
    request.parsed.events.forEach(event => {
      const eventName = event.name || 'unknown';
      if (!groups[eventName]) groups[eventName] = [];
      groups[eventName].push({
        event,
        request,
        parsed: request.parsed,
        visitId: request.visitId,
        screenshotId: request.screenshotId
      });
    });
  });
  return groups;
}

async function createEventSheetWithImages(workbook, eventName, events, schemaParams, screenshotMap) {
  const sheetName = sanitizeSheetName(eventName);
  const worksheet = workbook.addWorksheet(sheetName);

  const baseColumns = [
    { header: 'Screenshot', key: 'screenshot', width: 15 },
    { header: 'visitId', key: 'visitId', width: 25 },
    { header: 'eventName', key: 'eventName', width: 15 },
    { header: 'timestamp', key: 'timestamp', width: 20 },
    { header: 'page_location', key: 'page_location', width: 30 },
    { header: 'client_id', key: 'client_id', width: 20 },
    { header: 'session_id', key: 'session_id', width: 15 }
  ];

  const paramNames = new Set(schemaParams);
  events.forEach(({ event }) => {
    if (event.params) {
      Object.keys(event.params).forEach(key => {
        if (key !== 'items' && key !== 'ecommerce') paramNames.add(key);
      });
    }
  });

  const paramColumns = Array.from(paramNames).map(name => ({
    header: name, key: name, width: 15
  }));

  worksheet.columns = [...baseColumns, ...paramColumns];
  worksheet.getRow(1).font = { bold: true, color: { argb: 'FF9CDCFE' } };
  worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2D2D' } };

  let rowIndex = 2;
  const addedImages = new Map();

  for (const { event, request, parsed, visitId } of events) {
    const row = worksheet.getRow(rowIndex);
    row.height = 50;

    row.getCell('visitId').value = visitId || '';
    row.getCell('eventName').value = event.name || eventName;
    row.getCell('timestamp').value = formatTimestamp(request.timestamp);
    row.getCell('page_location').value = parsed.common.dl || '';
    row.getCell('client_id').value = parsed.common.cid || '';
    row.getCell('session_id').value = parsed.common.sid || '';

    paramNames.forEach(paramName => {
      const paramData = event.params?.[paramName];
      if (paramData) {
        row.getCell(paramName).value = paramData.value !== undefined ? paramData.value : paramData;
      }
    });

    if (visitId && screenshotMap.has(visitId)) {
      const screenshot = screenshotMap.get(visitId);
      if (screenshot?.blob) {
        try {
          let imageId;
          if (addedImages.has(visitId)) {
            imageId = addedImages.get(visitId);
          } else {
            const arrayBuffer = await screenshot.blob.arrayBuffer();
            imageId = workbook.addImage({ buffer: arrayBuffer, extension: 'png' });
            addedImages.set(visitId, imageId);
          }
          worksheet.addImage(imageId, { tl: { col: 0, row: rowIndex - 1 }, ext: { width: 100, height: 60 } });
        } catch (e) {
          console.error('Failed to add image:', e);
        }
      }
    }
    rowIndex++;
  }
  return worksheet;
}

async function createAllEventsSheetWithImages(workbook, requests, screenshotMap) {
  const worksheet = workbook.addWorksheet('All Events');

  const columns = [
    { header: 'Screenshot', key: 'screenshot', width: 15 },
    { header: 'visitId', key: 'visitId', width: 25 },
    { header: 'URL', key: 'url', width: 30 },
    { header: 'eventName', key: 'eventName', width: 15 },
    { header: 'timestamp', key: 'timestamp', width: 20 },
    { header: 'page_location', key: 'page_location', width: 30 },
    { header: 'client_id', key: 'client_id', width: 20 },
    { header: 'session_id', key: 'session_id', width: 15 }
  ];

  const allParamNames = new Set();
  requests.forEach(request => {
    if (request.parsed) {
      request.parsed.events.forEach(event => {
        if (event.params) {
          Object.keys(event.params).forEach(key => {
            if (key !== 'items' && key !== 'ecommerce') allParamNames.add(key);
          });
        }
      });
    }
  });

  const paramColumns = Array.from(allParamNames).map(name => ({
    header: name, key: name, width: 15
  }));

  worksheet.columns = [...columns, ...paramColumns];
  worksheet.getRow(1).font = { bold: true, color: { argb: 'FF9CDCFE' } };
  worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2D2D' } };

  const allEvents = [];
  requests.forEach(request => {
    if (request.parsed) {
      request.parsed.events.forEach(event => {
        allEvents.push({
          event,
          request,
          parsed: request.parsed,
          visitId: request.visitId,
          timestamp: new Date(request.timestamp).getTime()
        });
      });
    }
  });

  allEvents.sort((a, b) => {
    if (a.visitId !== b.visitId) return (a.visitId || '').localeCompare(b.visitId || '');
    return a.timestamp - b.timestamp;
  });

  let rowIndex = 2;
  let lastVisitId = null;
  const addedImages = new Map();

  for (const { event, request, parsed, visitId } of allEvents) {
    if (lastVisitId && lastVisitId !== visitId) {
      const separatorRow = worksheet.getRow(rowIndex);
      separatorRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A1A1A' } };
      rowIndex++;
    }
    lastVisitId = visitId;

    const row = worksheet.getRow(rowIndex);
    row.height = 50;

    row.getCell('visitId').value = visitId || '';
    row.getCell('url').value = request.visitUrl || parsed.common.dl || '';
    row.getCell('eventName').value = event.name || '';
    row.getCell('timestamp').value = formatTimestamp(request.timestamp);
    row.getCell('page_location').value = parsed.common.dl || '';
    row.getCell('client_id').value = parsed.common.cid || '';
    row.getCell('session_id').value = parsed.common.sid || '';

    allParamNames.forEach(paramName => {
      const paramData = event.params?.[paramName];
      if (paramData) {
        row.getCell(paramName).value = paramData.value !== undefined ? paramData.value : paramData;
      }
    });

    if (visitId && screenshotMap.has(visitId)) {
      const screenshot = screenshotMap.get(visitId);
      if (screenshot?.blob) {
        try {
          let imageId;
          if (addedImages.has(visitId)) {
            imageId = addedImages.get(visitId);
          } else {
            const arrayBuffer = await screenshot.blob.arrayBuffer();
            imageId = workbook.addImage({ buffer: arrayBuffer, extension: 'png' });
            addedImages.set(visitId, imageId);
          }
          worksheet.addImage(imageId, { tl: { col: 0, row: rowIndex - 1 }, ext: { width: 100, height: 60 } });
        } catch (e) {
          console.error('Failed to add image:', e);
        }
      }
    }
    rowIndex++;
  }
  return worksheet;
}

/**
 * Export as ZIP (Excel + Screenshots folder) using JSZip
 */
export async function exportAsZip(requests, visits, screenshotMap, schema = null) {
  const zip = new JSZip();

  const excelBlob = generateExcelWithVisitId(requests, schema);
  zip.file('ga4-export.xlsx', excelBlob);

  const screenshotsFolder = zip.folder('screenshots');
  for (const [visitId, screenshot] of screenshotMap) {
    if (screenshot?.blob) {
      const safeFilename = visitId.replace(/[^a-zA-Z0-9-_]/g, '_') + '.png';
      screenshotsFolder.file(safeFilename, screenshot.blob);
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });

  // Extract site info and generate filename with Korean time
  const { siteName, siteCountry } = extractSiteInfo(requests);
  const excelFilename = generateExcelFilename(siteName, siteCountry);
  const filename = excelFilename.replace('.xlsx', '.zip');

  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function generateExcelWithVisitId(requests, schema = null) {
  const eventGroups = groupRequestsByEventWithVisit(requests);
  const wb = XLSX.utils.book_new();

  // Get schema parameters and items schema for each event (including common parameters)
  const schemaParams = {};
  const schemaItemsMap = {};  // eventName -> itemsSchema array
  const schemaCommonParams = schema?.commonParameters?.map(p => p.name) || [];
  if (schema?.events) {
    schema.events.forEach(event => {
      // Combine event params with common params
      const eventParams = event.parameters.map(p => p.name);
      schemaParams[event.eventName] = [...eventParams, ...schemaCommonParams];
      // Store items schema if exists
      if (event.itemsSchema && event.itemsSchema.length > 0) {
        schemaItemsMap[event.eventName] = event.itemsSchema;
      }
    });
  }

  Object.entries(eventGroups).forEach(([eventName, events]) => {
    const sheetData = createSheetDataWithVisitId(eventName, events, schemaParams[eventName] || [], schemaItemsMap[eventName] || null);
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws['!cols'] = getColumnWidths(sheetData[0]);
    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(eventName));
  });

  const allEventsData = createAllEventsSheetData(requests);
  const allEventsWs = XLSX.utils.aoa_to_sheet(allEventsData);
  allEventsWs['!cols'] = getColumnWidths(allEventsData[0]);
  XLSX.utils.book_append_sheet(wb, allEventsWs, 'All Events');

  if (Object.keys(eventGroups).length === 0) {
    const ws = XLSX.utils.aoa_to_sheet([['No events captured']]);
    XLSX.utils.book_append_sheet(wb, ws, 'No Data');
  }

  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function createSheetDataWithVisitId(eventName, events, schemaParams, schemaItemsSchema = null) {
  const baseColumns = ['visitId', 'eventName', 'timestamp', 'page_location', 'client_id', 'session_id'];

  // Parameters to exclude from param columns (handled separately or not applicable)
  const excludeParams = new Set(['items', 'ecommerce']);

  // Determine parameter columns: STRICTLY schema-based when schema is provided
  let paramColumns;
  const hasSchema = schemaParams && schemaParams.length > 0;

  if (hasSchema) {
    // Schema provided: use ONLY schema params (exclude items/ecommerce)
    // DO NOT add columns from actual data - this ensures uncaptured params show as empty cells
    paramColumns = schemaParams.filter(p => !excludeParams.has(p));
  } else {
    // No schema: collect all unique parameter names from actual events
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
    // Also collect ecommerce common params from actual data when no schema
    events.forEach(({ parsed }) => {
      ['cu', 'ta', 'tr', 'ts', 'tt', 'tcc'].forEach(key => {
        if (parsed.common[key]) {
          const names = { 'cu': 'currency', 'ta': 'transaction_affiliation', 'tr': 'transaction_revenue', 'ts': 'transaction_shipping', 'tt': 'transaction_tax', 'tcc': 'coupon_code' };
          actualParams.add(names[key] || key);
        }
      });
    });
    paramColumns = Array.from(actualParams);
  }

  // Determine item properties: STRICTLY schema-based when itemsSchema is provided
  let itemProperties = [];
  const hasItemsSchema = schemaItemsSchema && schemaItemsSchema.length > 0;

  if (hasItemsSchema) {
    // Use schema items properties ONLY - DO NOT add from actual data
    itemProperties = schemaItemsSchema.map(prop => ({
      key: getItemKeyFromSchemaName(prop),
      name: prop
    }));
  } else {
    // No items schema: fall back to collecting from actual data
    itemProperties = collectItemProperties(events);
  }

  // Determine max item count: use at least 1 if schema has items, otherwise from actual data
  let maxItemCount = getMaxItemCount(events);
  if (hasItemsSchema && maxItemCount === 0) {
    maxItemCount = 1;  // Show at least 1 item column set if schema expects items
  }

  // Generate items columns: items0_item_id, items0_item_name, items1_item_id, ...
  const itemColumns = [];
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => itemColumns.push(`items${i}_${prop.name}`));
  }

  // Header row - parameter columns include schema-defined ecommerce params (currency, etc.)
  const headers = [...baseColumns, ...paramColumns, ...itemColumns];
  const rows = [headers];

  events.forEach(({ event, request, parsed, visitId }) => {
    const row = [
      visitId || '',
      event.name || eventName,
      formatTimestamp(request.timestamp),
      parsed.common.dl || '',
      parsed.common.cid || '',
      parsed.common.sid || ''
    ];

    // Parameter columns - use getParamValueWithMapping for schema name -> GA4 key mapping
    paramColumns.forEach(paramName => {
      const value = getParamValueWithMapping(paramName, event.params, parsed.common);
      row.push(value);
    });

    // Item columns - use per-event products for batched requests
    const products = event.products || parsed.products || {};
    for (let i = 0; i < maxItemCount; i++) {
      const product = products[i + 1] || {};
      itemProperties.forEach(prop => row.push(getProductFieldValueForExcel(product, prop.key)));
    }

    rows.push(row);
  });

  return rows;
}

function createAllEventsSheetData(requests) {
  const allEvents = [];
  requests.forEach(request => {
    if (request.parsed) {
      request.parsed.events.forEach(event => {
        allEvents.push({
          event,
          request,
          parsed: request.parsed,
          visitId: request.visitId,
          timestamp: new Date(request.timestamp).getTime()
        });
      });
    }
  });

  allEvents.sort((a, b) => {
    if (a.visitId !== b.visitId) return (a.visitId || '').localeCompare(b.visitId || '');
    return a.timestamp - b.timestamp;
  });

  const allParamNames = new Set();
  allEvents.forEach(({ event }) => {
    if (event.params) {
      Object.keys(event.params).forEach(key => {
        if (key !== 'items' && key !== 'ecommerce') allParamNames.add(key);
      });
    }
  });

  const paramColumns = Array.from(allParamNames);
  const headers = ['visitId', 'URL', 'eventName', 'timestamp', 'page_location', 'client_id', 'session_id', ...paramColumns];
  const rows = [headers];

  let lastVisitId = null;
  allEvents.forEach(({ event, request, parsed, visitId }) => {
    if (lastVisitId && lastVisitId !== visitId) {
      rows.push(new Array(headers.length).fill(''));
    }
    lastVisitId = visitId;

    const row = [
      visitId || '',
      request.visitUrl || parsed.common.dl || '',
      event.name || '',
      formatTimestamp(request.timestamp),
      parsed.common.dl || '',
      parsed.common.cid || '',
      parsed.common.sid || ''
    ];

    paramColumns.forEach(paramName => {
      const paramData = event.params?.[paramName];
      row.push(paramData ? (paramData.value !== undefined ? paramData.value : paramData) : '');
    });

    rows.push(row);
  });

  return rows;
}

// ============================================================
// QA Export Utilities - Shared functions for qa-export.js
// ============================================================

/**
 * Build event columns for QA export (base + params + items)
 * @param {Array} events - capturedEvents from QA recording
 * @returns {Object} { paramColumns, itemProperties, maxItemCount }
 */
export function buildEventColumnsForQA(events) {
  const excludeParams = new Set(['items', 'ecommerce']);

  // Collect all unique parameter names
  const paramSet = new Set();
  events.forEach(event => {
    if (event.params) {
      Object.keys(event.params).forEach(key => {
        if (!excludeParams.has(key)) {
          paramSet.add(key);
        }
      });
    }
  });

  // Also collect ecommerce common params
  events.forEach(event => {
    const common = event.common || {};
    ['cu', 'ta', 'tr', 'ts', 'tt', 'tcc'].forEach(key => {
      if (common[key]) {
        const names = {
          'cu': 'currency',
          'ta': 'transaction_affiliation',
          'tr': 'transaction_revenue',
          'ts': 'transaction_shipping',
          'tt': 'transaction_tax',
          'tcc': 'coupon_code'
        };
        paramSet.add(names[key] || key);
      }
    });
  });

  const paramColumns = Array.from(paramSet).sort();

  // Collect item properties from events (convert to excel-export format)
  const eventsForItems = events.map(e => ({
    parsed: { products: e.products || {} }
  }));
  const itemProperties = collectItemProperties(eventsForItems);
  const maxItemCount = getMaxItemCountFromQA(events);

  return { paramColumns, itemProperties, maxItemCount };
}

/**
 * Get max item count from QA capturedEvents
 */
function getMaxItemCountFromQA(events) {
  let maxCount = 0;
  events.forEach(event => {
    const products = event.products || {};
    const indices = Object.keys(products).map(k => parseInt(k)).filter(n => !isNaN(n));
    if (indices.length > 0) {
      maxCount = Math.max(maxCount, Math.max(...indices));
    }
  });
  return maxCount;
}

/**
 * Build event row data for QA export
 * @param {Object} event - Single capturedEvent from QA recording
 * @param {Array} paramColumns - Parameter column names
 * @param {Array} itemProperties - Item property definitions [{key, name}]
 * @param {number} maxItemCount - Max item count for columns
 * @returns {Object} Row data object
 */
export function buildEventRowDataForQA(event, paramColumns, itemProperties, maxItemCount) {
  const common = event.common || {};
  const rowData = {};

  // Base columns
  rowData.page_location = common.dl || event.url || '';
  rowData.client_id = common.cid || '';
  rowData.session_id = common.sid || '';

  // Parameter columns - use getParamValueWithMapping for schema name -> GA4 key mapping
  paramColumns.forEach(paramName => {
    const value = getParamValueWithMapping(paramName, event.params || {}, common);
    rowData[`ep.${paramName}`] = value;
  });

  // Item columns
  const products = event.products || {};
  for (let i = 0; i < maxItemCount; i++) {
    const product = products[i + 1] || {};
    itemProperties.forEach(prop => {
      rowData[`items${i}_${prop.name}`] = getProductFieldValueForExcel(product, prop.key);
    });
  }

  return rowData;
}

/**
 * Generate all column headers for QA export
 * @param {Array} paramColumns - Parameter column names
 * @param {Array} itemProperties - Item property definitions [{key, name}]
 * @param {number} maxItemCount - Max item count
 * @returns {Array} Array of column header objects for ExcelJS
 */
export function generateQAExcelColumns(paramColumns, itemProperties, maxItemCount) {
  const columns = [];

  // Base columns (QA-specific)
  columns.push({ header: '#', key: 'index', width: 5 });
  columns.push({ header: 'Issue', key: 'issue', width: 8 });
  columns.push({ header: 'Time', key: 'timestamp', width: 10 });
  columns.push({ header: 'eventName', key: 'eventName', width: 20 });
  columns.push({ header: 'page_location', key: 'page_location', width: 40 });
  columns.push({ header: 'client_id', key: 'client_id', width: 15 });
  columns.push({ header: 'session_id', key: 'session_id', width: 15 });

  // Parameter columns (ep.xxx)
  paramColumns.forEach(paramName => {
    columns.push({ header: `ep.${paramName}`, key: `ep.${paramName}`, width: 15 });
  });

  // Item columns (items{N}_{property})
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => {
      columns.push({ header: `items${i}_${prop.name}`, key: `items${i}_${prop.name}`, width: 15 });
    });
  }

  return columns;
}

/**
 * Generate combined QA Excel columns (for multiple recordings)
 */
export function generateCombinedQAExcelColumns(paramColumns, itemProperties, maxItemCount) {
  const columns = [];

  // QA-specific meta columns
  columns.push({ header: 'Recording #', key: 'recordingIndex', width: 12 });
  columns.push({ header: 'Issue', key: 'issueMarker', width: 8 });
  columns.push({ header: 'Video Time', key: 'videoTime', width: 12 });

  // Standard columns
  columns.push({ header: 'eventName', key: 'eventName', width: 20 });
  columns.push({ header: 'page_location', key: 'page_location', width: 40 });
  columns.push({ header: 'client_id', key: 'client_id', width: 15 });
  columns.push({ header: 'session_id', key: 'session_id', width: 15 });

  // Parameter columns (ep.xxx)
  paramColumns.forEach(paramName => {
    columns.push({ header: `ep.${paramName}`, key: `ep.${paramName}`, width: 15 });
  });

  // Item columns (items{N}_{property})
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => {
      columns.push({ header: `items${i}_${prop.name}`, key: `items${i}_${prop.name}`, width: 15 });
    });
  }

  return columns;
}

// Export constants and utility functions for qa-export.js
export {
  SCHEMA_TO_GA4_COMMON_MAP,
  ITEM_PROP_NAMES,
  getItemKeyFromSchemaName,
  getProductFieldValueForExcel,
  collectItemProperties,
  getParamValueWithMapping,
  formatTimestamp,
  sanitizeSheetName
};
