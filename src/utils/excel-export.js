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

  // Ecommerce common parameters from parsed.common (not event.params)
  const ecommerceCommonParams = ['cu', 'ta', 'tr', 'ts', 'tt', 'tcc'];
  const ecommerceParamNames = {
    'cu': 'currency',
    'ta': 'transaction_affiliation',
    'tr': 'transaction_revenue',
    'ts': 'transaction_shipping',
    'tt': 'transaction_tax',
    'tcc': 'coupon_code'
  };

  // Parameters to exclude from param columns (handled separately)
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

  // Collect ecommerce common params - always include if schema has them or if present in data
  const presentEcommerceParams = [];
  // First check if any are in schema params
  ecommerceCommonParams.forEach(key => {
    const schemaName = ecommerceParamNames[key];
    if (schemaParams.includes(schemaName) || schemaParams.includes(key)) {
      if (!presentEcommerceParams.includes(key)) {
        presentEcommerceParams.push(key);
      }
    }
  });
  // Then add any that are present in actual data
  events.forEach(({ parsed }) => {
    ecommerceCommonParams.forEach(key => {
      if (parsed.common[key] && !presentEcommerceParams.includes(key)) {
        presentEcommerceParams.push(key);
      }
    });
  });

  // Determine item properties: use schema if available, otherwise collect from actual data
  let itemProperties = [];
  if (schemaItemsSchema && schemaItemsSchema.length > 0) {
    // Use schema items properties - convert to standard format
    itemProperties = schemaItemsSchema.map(prop => ({
      key: getItemKeyFromSchemaName(prop),  // schema name -> actual data key
      name: prop  // Use schema name for header
    }));
  } else {
    // Fall back to collecting from actual data
    itemProperties = collectItemProperties(events);
  }

  // Determine max item count: use at least 1 if schema has items, otherwise from actual data
  let maxItemCount = getMaxItemCount(events);
  if (schemaItemsSchema && schemaItemsSchema.length > 0 && maxItemCount === 0) {
    maxItemCount = 1;  // Show at least 1 item column set if schema expects items
  }

  // Generate items columns: items0_item_id, items0_item_name, items1_item_id, ...
  const itemColumns = [];
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => {
      itemColumns.push(`items${i}_${prop.name}`);
    });
  }

  // Header row - add ecommerce common params between base and param columns
  const ecommerceHeaders = presentEcommerceParams.map(key => ecommerceParamNames[key] || key);
  const headers = [...baseColumns, ...ecommerceHeaders, ...paramColumns, ...itemColumns];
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

    // Ecommerce common params (cu, ta, tr, etc.)
    presentEcommerceParams.forEach(key => {
      row.push(parsed.common[key] || '');
    });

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
        // Use key to get value from product
        row.push(product[prop.key] || '');
      });
    }

    rows.push(row);
  });

  return rows;
}

/**
 * Convert schema item property name to actual data key
 * Schema uses item_id, item_name, etc. - data uses ID, Name, Category, etc.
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
    'index': 'Position',
    'affiliation': 'Affiliation',
    'item_list_name': 'List Name',
    'item_list_id': 'List ID',
    'location_id': 'Location ID'
  };
  return schemaToDataKey[schemaName] || schemaName;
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
 * Generate filename with timestamp
 */
export function generateExcelFilename(prefix = 'ga4-export') {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').substring(0, 19);
  return `${prefix}_${timestamp}.xlsx`;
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
  const filename = generateExcelFilename('ga4-capture-with-images');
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
  const filename = `ga4-export_${new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19)}.zip`;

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

  const schemaParams = {};
  if (schema?.events) {
    schema.events.forEach(event => {
      schemaParams[event.eventName] = event.parameters.map(p => p.name);
    });
  }

  Object.entries(eventGroups).forEach(([eventName, events]) => {
    const sheetData = createSheetDataWithVisitId(eventName, events, schemaParams[eventName] || []);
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

function createSheetDataWithVisitId(eventName, events, schemaParams) {
  const baseColumns = ['visitId', 'eventName', 'timestamp', 'page_location', 'client_id', 'session_id'];
  const ecommerceCommonParams = ['cu', 'ta', 'tr', 'ts', 'tt', 'tcc'];
  const ecommerceParamNames = {
    'cu': 'currency', 'ta': 'transaction_affiliation', 'tr': 'transaction_revenue',
    'ts': 'transaction_shipping', 'tt': 'transaction_tax', 'tcc': 'coupon_code'
  };

  const excludeParams = new Set(['items', 'ecommerce']);
  const actualParams = new Set();
  events.forEach(({ event }) => {
    if (event.params) {
      Object.keys(event.params).forEach(key => {
        if (!excludeParams.has(key)) actualParams.add(key);
      });
    }
  });

  const paramColumns = schemaParams.filter(p => !excludeParams.has(p));
  actualParams.forEach(param => {
    if (!paramColumns.includes(param)) paramColumns.push(param);
  });

  const presentEcommerceParams = [];
  events.forEach(({ parsed }) => {
    ecommerceCommonParams.forEach(key => {
      if (parsed.common[key] && !presentEcommerceParams.includes(key)) {
        presentEcommerceParams.push(key);
      }
    });
  });

  const itemProperties = collectItemProperties(events);
  const maxItemCount = getMaxItemCount(events);
  const itemColumns = [];
  for (let i = 0; i < maxItemCount; i++) {
    itemProperties.forEach(prop => itemColumns.push(`items${i}_${prop.name}`));
  }

  const ecommerceHeaders = presentEcommerceParams.map(key => ecommerceParamNames[key] || key);
  const headers = [...baseColumns, ...ecommerceHeaders, ...paramColumns, ...itemColumns];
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

    presentEcommerceParams.forEach(key => row.push(parsed.common[key] || ''));

    paramColumns.forEach(paramName => {
      const paramData = event.params?.[paramName];
      row.push(paramData ? (paramData.value !== undefined ? paramData.value : paramData) : '');
    });

    const products = parsed.products || {};
    for (let i = 0; i < maxItemCount; i++) {
      const product = products[i + 1] || {};
      itemProperties.forEach(prop => row.push(product[prop.key] || ''));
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
