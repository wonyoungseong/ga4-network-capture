/**
 * GA4 Capture - DevTools Panel
 * Based on Omnibug's approach for reliable message passing
 */

import { parseGA4Request, flattenForCSV, GA4_PARAMS, PARAM_GROUPS } from '../utils/ga4-parser.js';
import { toCSV, downloadCSV, generateFilename } from '../utils/csv-export.js';
import { generateExcel, downloadExcel, generateExcelFilename } from '../utils/excel-export.js';
import { parseGTMContainer, compareWithSchema } from '../utils/gtm-parser.js';
import { SchemaStorage, readFileAsText, parseJSONSafely } from '../utils/schema-storage.js';

// State
let requests = [];
let selectedRequest = null;
let eventTypes = new Set();
let currentSchema = null;

// DOM Elements
const elements = {
  // Tab navigation
  tabBtns: document.querySelectorAll('.tab-btn'),
  tabCapture: document.getElementById('tab-capture'),
  tabSchema: document.getElementById('tab-schema'),
  schemaIndicator: document.getElementById('schema-indicator'),

  // Capture tab elements
  requestList: document.getElementById('request-list'),
  requestCount: document.getElementById('request-count'),
  emptyState: document.getElementById('empty-state'),
  detailPanel: document.getElementById('detail-panel'),
  detailTitle: document.getElementById('detail-title'),
  detailContent: document.getElementById('detail-content'),
  panelResizer: document.getElementById('panel-resizer'),
  filterInput: document.getElementById('filter-input'),
  filterEvent: document.getElementById('filter-event'),
  autoScroll: document.getElementById('auto-scroll'),
  btnClear: document.getElementById('btn-clear'),
  btnExport: document.getElementById('btn-export'),
  btnCloseDetail: document.getElementById('btn-close-detail'),

  // Schema tab elements
  btnUploadGtm: document.getElementById('btn-upload-gtm'),
  btnClearSchema: document.getElementById('btn-clear-schema'),
  gtmFileInput: document.getElementById('gtm-file-input'),
  schemaInfo: document.getElementById('schema-info'),
  schemaEmptyState: document.getElementById('schema-empty-state'),
  schemaView: document.getElementById('schema-view'),
  schemaContainerName: document.getElementById('schema-container-name'),
  schemaContainerId: document.getElementById('schema-container-id'),
  schemaEventCount: document.getElementById('schema-event-count'),
  commonParamsCount: document.getElementById('common-params-count'),
  commonParamsList: document.getElementById('common-params-list'),
  eventsCount: document.getElementById('events-count'),
  schemaEventsList: document.getElementById('schema-events-list')
};

/**
 * Initialize panel
 */
async function init() {
  // Setup event listeners
  setupEventListeners();
  setupTabNavigation();
  setupSchemaListeners();
  setupPanelResizer();

  // Load saved schema
  await loadSavedSchema();

  console.log('[GA4 Capture] Panel initialized, waiting for messages from devtools.js');
}

/**
 * Setup panel resizer for detail panel
 */
function setupPanelResizer() {
  const resizer = elements.panelResizer;
  const detailPanel = elements.detailPanel;

  if (!resizer || !detailPanel) return;

  let isResizing = false;
  let startX = 0;
  let startWidth = 0;

  resizer.addEventListener('mousedown', (e) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = detailPanel.offsetWidth;

    resizer.classList.add('resizing');
    document.body.classList.add('resizing');

    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;

    // Calculate new width (dragging left increases width, right decreases)
    const diff = startX - e.clientX;
    const newWidth = Math.max(250, Math.min(startWidth + diff, window.innerWidth * 0.7));

    detailPanel.style.width = newWidth + 'px';
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove('resizing');
      document.body.classList.remove('resizing');
    }
  });
}

/**
 * Setup tab navigation
 */
function setupTabNavigation() {
  elements.tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.tab;
      switchTab(tabId);
    });
  });
}

/**
 * Switch between tabs
 */
function switchTab(tabId) {
  // Update tab buttons
  elements.tabBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  // Update tab content
  elements.tabCapture.classList.toggle('active', tabId === 'capture');
  elements.tabSchema.classList.toggle('active', tabId === 'schema');
}

/**
 * Setup schema-related event listeners
 */
function setupSchemaListeners() {
  // Upload button
  elements.btnUploadGtm.addEventListener('click', () => {
    elements.gtmFileInput.click();
  });

  // File input change
  elements.gtmFileInput.addEventListener('change', handleFileUpload);

  // Clear schema button
  elements.btnClearSchema.addEventListener('click', clearSchema);

  // Section toggle
  document.querySelectorAll('.schema-section-header').forEach(header => {
    header.addEventListener('click', () => {
      const section = header.closest('.schema-section');
      section.classList.toggle('collapsed');
    });
  });
}

/**
 * Handle GTM file upload
 */
async function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const content = await readFileAsText(file);
    const jsonData = parseJSONSafely(content);
    const schema = parseGTMContainer(jsonData);

    // Save to storage
    await SchemaStorage.save(schema);

    // Update UI
    currentSchema = schema;
    renderSchemaView(schema);
    updateSchemaIndicator(true);

    // Re-render requests to show schema matching
    renderRequests();

    console.log('[GA4 Capture] Schema loaded:', schema.containerName);
  } catch (error) {
    console.error('[GA4 Capture] Error parsing GTM file:', error);
    alert(`Error parsing GTM file: ${error.message}`);
  }

  // Reset file input
  event.target.value = '';
}

/**
 * Load saved schema from storage
 */
async function loadSavedSchema() {
  try {
    const schema = await SchemaStorage.load();
    if (schema) {
      currentSchema = schema;
      renderSchemaView(schema);
      updateSchemaIndicator(true);
      console.log('[GA4 Capture] Schema loaded from storage:', schema.containerName);
    }
  } catch (error) {
    console.error('[GA4 Capture] Error loading schema:', error);
  }
}

/**
 * Clear schema
 */
async function clearSchema() {
  try {
    await SchemaStorage.clear();
    currentSchema = null;
    renderSchemaEmptyState();
    updateSchemaIndicator(false);
    renderRequests();
    console.log('[GA4 Capture] Schema cleared');
  } catch (error) {
    console.error('[GA4 Capture] Error clearing schema:', error);
  }
}

/**
 * Update schema indicator dot
 */
function updateSchemaIndicator(hasSchema) {
  elements.schemaIndicator.style.display = hasSchema ? 'inline-block' : 'none';
  elements.schemaInfo.textContent = hasSchema
    ? `${currentSchema.events.length} events`
    : 'No schema loaded';
}

/**
 * Render schema empty state
 */
function renderSchemaEmptyState() {
  elements.schemaEmptyState.style.display = 'block';
  elements.schemaView.style.display = 'none';
}

/**
 * Render schema view
 */
function renderSchemaView(schema) {
  elements.schemaEmptyState.style.display = 'none';
  elements.schemaView.style.display = 'block';

  // Header
  elements.schemaContainerName.textContent = schema.containerName;
  elements.schemaContainerId.textContent = schema.containerId;
  elements.schemaEventCount.textContent = `${schema.events.length} events`;

  // Common parameters
  elements.commonParamsCount.textContent = schema.commonParameters.length;
  renderCommonParameters(schema.commonParameters);

  // Events
  elements.eventsCount.textContent = schema.events.length;
  renderSchemaEvents(schema.events);
}

/**
 * Render common parameters list
 */
function renderCommonParameters(params) {
  if (params.length === 0) {
    elements.commonParamsList.innerHTML = '<div class="common-param-item"><span class="common-param-name">No common parameters</span></div>';
    return;
  }

  elements.commonParamsList.innerHTML = params.map(param => `
    <div class="common-param-item">
      <span class="common-param-name">${param.name}</span>
      <span class="common-param-value ${param.type === 'variable' ? 'variable' : ''}">${param.value}</span>
    </div>
  `).join('');
}

/**
 * Render schema events list
 */
function renderSchemaEvents(events) {
  elements.schemaEventsList.innerHTML = events.map((event, index) => {
    const paramCount = event.parameters.length;
    const hasItems = event.itemsSchema && event.itemsSchema.length > 0;
    const tagTypeLabel = event.tagType === 'googtag' ? 'Config' : 'Event';
    const tagTypeClass = event.tagType === 'googtag' ? 'tag-type-config' : 'tag-type-event';

    return `
      <div class="schema-event-item" data-event-index="${index}">
        <div class="schema-event-header">
          <span class="event-expand-icon">&#9654;</span>
          <span class="event-name-label">${event.eventName}</span>
          <span class="event-param-count">${paramCount} parameters</span>
          <span class="event-tag-type ${tagTypeClass}">${tagTypeLabel}</span>
          <span class="event-tag-name">${event.tagName}</span>
        </div>
        <div class="schema-event-content">
          <div class="event-params-list">
            ${event.parameters.map(p => `
              <div class="event-param-item">
                <span class="event-param-name">${p.name}</span>
                <span class="event-param-value ${p.type}">${p.value}</span>
              </div>
            `).join('')}
          </div>
          ${hasItems ? `
            <div class="items-schema">
              <div class="items-schema-header">
                <span class="items-schema-title">items[] properties</span>
                <span class="items-schema-count">(${event.itemsSchema.length})</span>
              </div>
              <div class="items-schema-props">
                ${event.itemsSchema.map(prop => `<span class="items-prop-tag">${prop}</span>`).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');

  // Add click handlers for event expansion
  elements.schemaEventsList.querySelectorAll('.schema-event-header').forEach(header => {
    header.addEventListener('click', () => {
      const item = header.closest('.schema-event-item');
      item.classList.toggle('expanded');
    });
  });
}

/**
 * Receive message from devtools.js (Omnibug style)
 * This is called by devtools.js which handles the port connection
 */
function receive_message(message) {
  console.log('[GA4 Capture] Received message:', message.type);

  try {
    switch (message.type) {
      case 'INIT_DATA':
        requests = message.requests || [];
        renderRequests();
        break;

      case 'NEW_REQUEST':
        addRequest(message.request);
        break;

      case 'REQUEST_COMPLETED':
        updateRequestStatus(message.requestId, message.status, message.statusCode);
        break;

      case 'REQUEST_ERROR':
        updateRequestError(message.requestId, message.error);
        break;

      case 'NAVIGATION':
        // Optionally clear on navigation
        // requests = [];
        // renderRequests();
        break;

      case 'ALL_REQUESTS':
        requests = message.requests || [];
        renderRequests();
        break;

      default:
        console.log('[GA4 Capture] Unknown message type:', message.type);
    }
  } catch (e) {
    console.error('[GA4 Capture] Error handling message:', e);
  }
}

/**
 * Send message to service worker (injected by devtools.js)
 */
function send_message(...data) {
  // This function is overwritten by devtools.js
  console.log('[GA4 Capture] send_message called but not yet connected');
}

/**
 * Expose GA4Capture object to window for devtools.js access
 */
window.GA4Capture = {
  receive_message,
  send_message
};

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Clear button
  elements.btnClear.addEventListener('click', () => {
    requests = [];
    selectedRequest = null;
    eventTypes.clear();
    renderRequests();
    hideDetailPanel();
    updateEventFilter();

    // Send clear message to service worker via devtools.js
    if (window.GA4Capture.send_message) {
      window.GA4Capture.send_message({ type: 'CLEAR' });
    }
  });

  // Export button
  elements.btnExport.addEventListener('click', exportToExcel);

  // Close detail panel
  elements.btnCloseDetail.addEventListener('click', hideDetailPanel);

  // Filter input
  elements.filterInput.addEventListener('input', renderRequests);

  // Event filter
  elements.filterEvent.addEventListener('change', renderRequests);
}

/**
 * Add new request
 */
function addRequest(request) {
  // Parse the request
  request.parsed = parseGA4Request(request.url, request.postData);

  // Track event types
  request.parsed.events.forEach(e => {
    if (e.name) eventTypes.add(e.name);
  });
  updateEventFilter();

  requests.push(request);

  // Render the new row
  const row = createRequestRow(request, requests.length - 1);
  if (shouldShowRequest(request)) {
    elements.requestList.appendChild(row);
    updateUI();

    // Auto-scroll
    if (elements.autoScroll.checked) {
      row.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }
}

/**
 * Update request status
 */
function updateRequestStatus(requestId, status, statusCode) {
  const request = requests.find(r => r.id === requestId);
  if (request) {
    request.status = status;
    request.statusCode = statusCode;

    const row = document.querySelector(`[data-request-id="${requestId}"]`);
    if (row) {
      const statusCell = row.querySelector('.status-badge');
      if (statusCell) {
        statusCell.className = `status-badge status-${status === 'success' ? 'success' : 'error'}`;
        statusCell.textContent = statusCode || status;
      }
    }
  }
}

/**
 * Update request error
 */
function updateRequestError(requestId, error) {
  const request = requests.find(r => r.id === requestId);
  if (request) {
    request.status = 'error';
    request.error = error;

    const row = document.querySelector(`[data-request-id="${requestId}"]`);
    if (row) {
      const statusCell = row.querySelector('.status-badge');
      if (statusCell) {
        statusCell.className = 'status-badge status-error';
        statusCell.textContent = 'ERR';
        statusCell.title = error;
      }
    }
  }
}

/**
 * Render all requests
 */
function renderRequests() {
  elements.requestList.innerHTML = '';

  const filteredRequests = requests.filter(shouldShowRequest);

  filteredRequests.forEach((request, index) => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
      request.parsed.events.forEach(e => {
        if (e.name) eventTypes.add(e.name);
      });
    }

    const row = createRequestRow(request, index);
    elements.requestList.appendChild(row);
  });

  updateEventFilter();
  updateUI();
}

/**
 * Check if request should be shown based on filters
 */
function shouldShowRequest(request) {
  const filterText = elements.filterInput.value.toLowerCase();
  const filterEvent = elements.filterEvent.value;

  if (!request.parsed) {
    request.parsed = parseGA4Request(request.url, request.postData);
  }

  // Event type filter
  if (filterEvent) {
    const hasEvent = request.parsed.events.some(e => e.name === filterEvent);
    if (!hasEvent) return false;
  }

  // Text filter
  if (filterText) {
    const searchText = [
      request.url,
      request.parsed.measurementId,
      request.parsed.requestType,
      ...request.parsed.events.map(e => e.name),
      request.parsed.common.dl || ''
    ].join(' ').toLowerCase();

    if (!searchText.includes(filterText)) return false;
  }

  return true;
}

/**
 * Get schema match info for an event
 */
function getSchemaMatchInfo(eventName) {
  if (!currentSchema) {
    return { matched: false, status: 'none' };
  }

  const eventSchema = currentSchema.events.find(e => e.eventName === eventName);
  if (!eventSchema) {
    return { matched: false, status: 'none' };
  }

  return { matched: true, status: 'match', schema: eventSchema };
}

/**
 * Compare event with schema for row display
 */
function compareEventWithSchema(event, eventSchema) {
  if (!event || !eventSchema) {
    return { missingCount: 0, extraCount: 0 };
  }

  const actualParams = event.params || {};
  const expectedParams = eventSchema.parameters || [];

  let missingCount = 0;
  expectedParams.forEach(ep => {
    if (actualParams[ep.name] === undefined) {
      missingCount++;
    }
  });

  return { missingCount };
}

/**
 * Create request table row
 */
function createRequestRow(request, index) {
  const row = document.createElement('tr');
  row.dataset.requestId = request.id;
  row.dataset.index = index;

  const parsed = request.parsed;
  const eventNames = parsed.events.map(e => e.name).filter(Boolean).join(', ') || parsed.requestType;
  const time = new Date(request.timestamp).toLocaleTimeString();
  const pageUrl = parsed.common.dl || '';
  let pagePath = '';
  try {
    pagePath = pageUrl ? new URL(pageUrl).pathname : '';
  } catch (e) {
    pagePath = pageUrl;
  }

  // Status
  const statusClass = request.status === 'pending' ? 'pending' :
    request.status === 'success' ? 'success' : 'error';
  const statusText = request.status === 'pending' ? '...' :
    request.statusCode || (request.status === 'success' ? '204' : 'ERR');

  // Schema match - check first event
  const firstEventName = parsed.events[0]?.name || '';
  const schemaMatch = getSchemaMatchInfo(firstEventName);
  let schemaBadgeClass = 'schema-none';
  let schemaBadgeText = '-';

  if (schemaMatch.matched) {
    // Compare with actual params to determine if partial match
    const comparison = compareEventWithSchema(parsed.events[0], schemaMatch.schema);
    if (comparison.missingCount > 0) {
      schemaBadgeClass = 'schema-partial';
      schemaBadgeText = `! (${comparison.missingCount})`;
    } else {
      schemaBadgeClass = 'schema-match';
      schemaBadgeText = '&#10003;';
    }
  }

  row.innerHTML = `
    <td class="col-status">
      <span class="status-badge status-${statusClass}" title="${request.error || ''}">${statusText}</span>
    </td>
    <td class="col-time">${time}</td>
    <td class="col-event">
      <span class="event-name event-${firstEventName.replace(/[^a-z0-9]/gi, '_')}">${eventNames || 'Unknown'}</span>
    </td>
    <td class="col-schema">
      <span class="schema-badge ${schemaBadgeClass}">${schemaBadgeText}</span>
    </td>
    <td class="col-measurement">${parsed.measurementId}</td>
    <td class="col-page" title="${pageUrl}">${pagePath}</td>
  `;

  row.addEventListener('click', () => selectRequest(request, row));

  return row;
}

/**
 * Select request and show details
 */
function selectRequest(request, row) {
  // Update selection
  document.querySelectorAll('.request-table tbody tr').forEach(r => r.classList.remove('selected'));
  row.classList.add('selected');

  selectedRequest = request;
  showDetailPanel(request);
}

/**
 * Show detail panel (Omnibug style grouping)
 */
function showDetailPanel(request) {
  const parsed = request.parsed;
  elements.detailPanel.classList.add('visible');
  elements.panelResizer.classList.add('visible');

  elements.detailTitle.textContent = parsed.requestType || 'Request Details';

  let html = '';

  // Group parameters by group
  const groupedParams = {};
  PARAM_GROUPS.forEach(g => {
    groupedParams[g.key] = [];
  });
  groupedParams['other'] = [];

  parsed.params.forEach(param => {
    const group = param.group || 'other';
    if (groupedParams[group]) {
      groupedParams[group].push(param);
    } else {
      groupedParams['other'].push(param);
    }
  });

  // Events section - Tab UI for multiple events
  if (parsed.events.length > 0) {
    html += `<div class="event-tabs-container">
      <div class="detail-section-title">Events (${parsed.events.length})</div>`;

    // Tab header - only show if multiple events
    if (parsed.events.length > 1) {
      html += `<div class="event-tabs-header">`;
      parsed.events.forEach((event, idx) => {
        const eventName = event.name || `Event ${idx + 1}`;
        html += `<button class="event-tab-btn ${idx === 0 ? 'active' : ''}" data-event-tab="${idx}">${eventName}</button>`;
      });
      html += `</div>`;
    }

    // Tab panels for each event
    parsed.events.forEach((event, idx) => {
      const eventName = event.name || 'Unknown';
      html += `<div class="event-tab-panel ${idx === 0 ? 'active' : ''}" data-event-panel="${idx}">`;

      // Show event name as title only for single event
      if (parsed.events.length === 1) {
        html += `<div class="event-tab-title">${eventName}</div>`;
      }

      // Event parameters
      const params = Object.entries(event.params || {});
      if (params.length > 0) {
        params.forEach(([key, data]) => {
          html += `
            <div class="detail-row">
              <div class="detail-key">${key}</div>
              <div class="detail-value">${data.value} <span class="type-badge">${data.type}</span></div>
            </div>`;
        });
      } else {
        html += `<div class="detail-row"><div class="detail-value" style="color: #6d6d6d;">No parameters</div></div>`;
      }

      // Schema comparison for this event
      if (currentSchema) {
        const schemaMatch = getSchemaMatchInfo(eventName);
        if (schemaMatch.matched) {
          html += renderSchemaComparisonHTML(event, schemaMatch.schema, parsed.products, parsed.common);
        }
      }

      html += `</div>`;
    });

    html += `</div>`;
  }

  // Render each group
  PARAM_GROUPS.forEach(group => {
    const params = groupedParams[group.key];
    if (params && params.length > 0) {
      html += `
        <div class="detail-section">
          <div class="detail-section-title">${group.name}</div>
          ${params.map(p => `
            <div class="detail-row">
              <div class="detail-key" title="${p.key}">${p.field || p.key}</div>
              <div class="detail-value ${p.key === 'dl' ? 'url' : ''}">${p.value}</div>
            </div>
          `).join('')}
        </div>`;
    }
  });

  // User properties
  if (Object.keys(parsed.userProperties).length > 0) {
    html += `
      <div class="detail-section">
        <div class="detail-section-title">User Properties</div>
        ${Object.entries(parsed.userProperties).map(([key, data]) => `
          <div class="detail-row">
            <div class="detail-key">up.${key}</div>
            <div class="detail-value">${data.value} <span class="type-badge">${data.type}</span></div>
          </div>
        `).join('')}
      </div>`;
  }

  // Products
  if (Object.keys(parsed.products).length > 0) {
    html += `
      <div class="detail-section">
        <div class="detail-section-title">Products</div>
        ${Object.entries(parsed.products).map(([idx, product]) => `
          <div class="detail-row">
            <div class="detail-key">Product ${idx}</div>
            <div class="detail-value">${JSON.stringify(product)}</div>
          </div>
        `).join('')}
      </div>`;
  }

  // Raw request
  html += `
    <div class="detail-section">
      <div class="detail-section-title">Raw Request</div>
      <div class="detail-row">
        <div class="detail-key">URL</div>
        <div class="detail-value url">${request.url}</div>
      </div>
      ${request.postData ? `
        <div class="detail-row">
          <div class="detail-key">POST Body</div>
          <div class="detail-value url">${typeof request.postData === 'string' ? request.postData : JSON.stringify(request.postData)}</div>
        </div>
      ` : ''}
      ${request.error ? `
        <div class="detail-row">
          <div class="detail-key">Error</div>
          <div class="detail-value" style="color: #f48771;">${request.error}</div>
        </div>
      ` : ''}
    </div>`;

  elements.detailContent.innerHTML = html;

  // Setup event tab click handlers
  setupEventTabHandlers();
}

/**
 * Map between schema parameter names and GA4 common parameter keys
 * Schema name -> GA4 key (in parsed.common)
 */
const SCHEMA_TO_GA4_COMMON_MAP = {
  'currency': 'cu',
  'transaction_id': 'ti',
  'affiliation': 'ta',
  'value': 'tr',  // Transaction Revenue
  'shipping': 'ts',
  'tax': 'tt'
};

/**
 * Find actual value for a schema parameter
 * Checks event.params first, then falls back to common params with mapping
 * @param {string} schemaParamName - Parameter name from schema (e.g., 'currency')
 * @param {Object} eventParams - Event parameters (event.params)
 * @param {Object} commonParams - Common GA4 parameters (parsed.common)
 * @returns {Object|null} - { value, source } or null if not found
 */
function findActualParamValue(schemaParamName, eventParams, commonParams) {
  // First check in event params (ep.currency -> event.params.currency)
  if (eventParams[schemaParamName] !== undefined) {
    const val = eventParams[schemaParamName];
    return { value: val.value !== undefined ? val.value : val, source: 'event' };
  }

  // Check with GA4 common key mapping (currency -> cu in common)
  const ga4Key = SCHEMA_TO_GA4_COMMON_MAP[schemaParamName];
  if (ga4Key && commonParams[ga4Key] !== undefined) {
    return { value: commonParams[ga4Key], source: 'common' };
  }

  // Also check if the schema param name exists directly in common (unlikely but possible)
  if (commonParams[schemaParamName] !== undefined) {
    return { value: commonParams[schemaParamName], source: 'common' };
  }

  return null;
}

/**
 * Render schema comparison HTML for an event
 * @param {Object} event - Captured event data
 * @param {Object} eventSchema - Schema for this event
 * @param {Object} products - Products data from parsed request (pr[n] data)
 * @param {Object} ga4Common - Common GA4 parameters from parsed.common
 */
function renderSchemaComparisonHTML(event, eventSchema, products = {}, ga4Common = {}) {
  const actualParams = event.params || {};

  // Separate user properties from regular parameters
  const eventParams = (eventSchema.parameters || []).filter(p =>
    p.name !== 'items' && p.name !== 'ecommerce' && !p.isUserProperty
  );
  const userPropertyParams = (eventSchema.parameters || []).filter(p => p.isUserProperty);

  // Combine event parameters with common parameters (exclude user_scope variables)
  const commonParams = (currentSchema.commonParameters || []).filter(p =>
    !p.name.startsWith('user_') && !isUserScopeParam(p.name)
  );
  const userScopeCommonParams = (currentSchema.commonParameters || []).filter(p =>
    p.name.startsWith('user_') || isUserScopeParam(p.name)
  );

  const expectedParams = [...eventParams, ...commonParams];

  const present = [];
  const missing = [];
  const extra = [];
  const userScopePresent = [];
  const userScopeMissing = [];

  // Check expected params (regular)
  expectedParams.forEach(ep => {
    const found = findActualParamValue(ep.name, actualParams, ga4Common);
    if (found) {
      present.push({ name: ep.name, value: found.value, expected: ep.value, source: found.source });
    } else {
      missing.push({ name: ep.name, expected: ep.value });
    }
  });

  // Check user scope params (common + user properties from tag)
  const allUserScopeParams = [...userScopeCommonParams, ...userPropertyParams];
  allUserScopeParams.forEach(ep => {
    const paramName = ep.isUserProperty ? ep.name.replace('user_property:', '') : ep.name;
    const found = findActualParamValue(paramName, actualParams, ga4Common);
    if (found) {
      userScopePresent.push({ name: paramName, value: found.value, expected: ep.value, source: found.source });
    } else {
      userScopeMissing.push({ name: paramName, expected: ep.value });
    }
  });

  // Check extra params (exclude common parameters from "not in schema")
  const allExpectedNames = new Set([
    ...expectedParams.map(ep => ep.name),
    ...allUserScopeParams.map(ep => ep.isUserProperty ? ep.name.replace('user_property:', '') : ep.name),
    ...allUserScopeParams.map(ep => ep.name)
  ]);
  Object.keys(actualParams).forEach(key => {
    if (!allExpectedNames.has(key)) {
      const val = actualParams[key];
      extra.push({ name: key, value: val.value || val });
    }
  });

  let html = `
    <div class="schema-comparison">
      <div class="schema-comparison-title">Schema Match: ${eventSchema.tagName}</div>`;

  // Present parameters
  if (present.length > 0) {
    html += `<div class="param-section-label">Parameters (${present.length}/${expectedParams.length})</div>`;
    present.forEach(p => {
      html += `
        <div class="param-row">
          <span class="param-status present">&#10003;</span>
          <span class="param-name">${p.name}</span>
          <span class="param-value">${p.value}</span>
        </div>`;
    });
  }

  // Missing parameters
  if (missing.length > 0) {
    html += `<div class="param-section-label" style="color: #f48771;">Missing Parameters (${missing.length})</div>`;
    missing.forEach(p => {
      html += `
        <div class="param-row">
          <span class="param-status missing">&#10007;</span>
          <span class="param-name">${p.name}</span>
          <span class="param-expected">(missing)</span>
        </div>`;
    });
  }

  // User Scope parameters (optional - only sent on first hit)
  if (allUserScopeParams.length > 0) {
    const userScopeLabel = userScopePresent.length > 0
      ? `User Scope (${userScopePresent.length}/${allUserScopeParams.length} - optional)`
      : `User Scope (optional - not in this hit)`;
    html += `<div class="param-section-label" style="color: #9cdcfe;">${userScopeLabel}</div>`;

    userScopePresent.forEach(p => {
      html += `
        <div class="param-row">
          <span class="param-status present">&#10003;</span>
          <span class="param-name">${p.name}</span>
          <span class="param-value">${p.value}</span>
        </div>`;
    });

    // Only show missing user scope if some are present (indicates partial data)
    if (userScopePresent.length > 0 && userScopeMissing.length > 0) {
      userScopeMissing.forEach(p => {
        html += `
          <div class="param-row">
            <span class="param-status" style="color: #6d6d6d;">-</span>
            <span class="param-name" style="color: #6d6d6d;">${p.name}</span>
            <span class="param-expected" style="color: #6d6d6d;">(not in this hit)</span>
          </div>`;
      });
    }
  }

  // Extra parameters
  if (extra.length > 0) {
    html += `<div class="param-section-label" style="color: #dcdcaa;">Extra Parameters (${extra.length})</div>`;
    extra.forEach(p => {
      html += `
        <div class="param-row">
          <span class="param-status extra">?</span>
          <span class="param-name">${p.name}</span>
          <span class="param-value">${p.value}</span>
        </div>`;
    });
  }

  // Items comparison (if schema has itemsSchema)
  if (eventSchema.itemsSchema && eventSchema.itemsSchema.length > 0) {
    html += renderItemsComparisonHTML(eventSchema.itemsSchema, products);
  }

  html += '</div>';
  return html;
}

/**
 * Check if parameter name is a user scope parameter
 */
function isUserScopeParam(name) {
  const userScopePatterns = [
    'user_id', 'user_type', 'user_status', 'user_tier',
    'membership', 'login_status', 'customer_type'
  ];
  const lowerName = name.toLowerCase();
  return userScopePatterns.some(pattern => lowerName.includes(pattern));
}

/**
 * Map between items schema property names and pr[n] field names
 */
const ITEMS_TO_PR_MAP = {
  'item_id': 'ID',
  'item_name': 'Name',
  'item_brand': 'Brand',
  'item_category': 'Category',
  'item_category2': 'Category',  // Same field, different levels
  'item_category3': 'Category',
  'item_category4': 'Category',
  'item_category5': 'Category',
  'item_variant': 'Variant',
  'price': 'Price',
  'quantity': 'Quantity',
  'coupon': 'Coupon Code',
  'index': 'Position',
  'discount': 'Discount',
  'affiliation': 'Affiliation',
  'item_list_name': 'List Name',
  'item_list_id': 'List ID'
};

/**
 * Render items comparison HTML
 * @param {Array} itemsSchema - Expected item properties from schema
 * @param {Object} products - Products data from parsed request
 */
function renderItemsComparisonHTML(itemsSchema, products) {
  const productEntries = Object.entries(products);

  let html = `<div class="items-comparison-section">
    <div class="param-section-label">Items (${productEntries.length} products)</div>`;

  if (productEntries.length === 0) {
    html += `<div class="param-row">
      <span class="param-status missing">&#10007;</span>
      <span class="param-name">No products captured</span>
    </div>`;
  } else {
    // For each product, compare with schema
    productEntries.forEach(([idx, product]) => {
      html += `<div class="item-entry">
        <div class="item-entry-header">Product ${idx}</div>`;

      const presentProps = [];
      const missingProps = [];

      // Check each schema property
      itemsSchema.forEach(schemaProp => {
        const prFieldName = ITEMS_TO_PR_MAP[schemaProp];
        let found = false;
        let foundValue = null;

        if (prFieldName) {
          // Look for "Product N FieldName" in product data
          const fullFieldName = `Product ${idx} ${prFieldName}`;
          if (product[fullFieldName] !== undefined) {
            found = true;
            foundValue = product[fullFieldName];
          }
        }

        // Also check for custom properties (not in standard mapping)
        if (!found) {
          // Check if there's a matching field in product
          Object.keys(product).forEach(key => {
            if (key.toLowerCase().includes(schemaProp.toLowerCase().replace('item_', ''))) {
              found = true;
              foundValue = product[key];
            }
          });
        }

        if (found) {
          presentProps.push({ name: schemaProp, value: foundValue });
        } else {
          missingProps.push({ name: schemaProp });
        }
      });

      // Display present properties
      presentProps.forEach(p => {
        html += `
          <div class="param-row">
            <span class="param-status present">&#10003;</span>
            <span class="param-name">${p.name}</span>
            <span class="param-value">${p.value}</span>
          </div>`;
      });

      // Display missing properties
      missingProps.forEach(p => {
        html += `
          <div class="param-row">
            <span class="param-status missing">&#10007;</span>
            <span class="param-name">${p.name}</span>
            <span class="param-expected">(missing)</span>
          </div>`;
      });

      html += `</div>`; // .item-entry
    });
  }

  html += `</div>`; // .items-comparison-section
  return html;
}

/**
 * Setup event tab click handlers
 */
function setupEventTabHandlers() {
  const tabButtons = elements.detailContent.querySelectorAll('.event-tab-btn');
  tabButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tabIndex = e.target.dataset.eventTab;

      // Update active tab button
      tabButtons.forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');

      // Update active panel
      const panels = elements.detailContent.querySelectorAll('.event-tab-panel');
      panels.forEach(p => p.classList.remove('active'));
      const activePanel = elements.detailContent.querySelector(`[data-event-panel="${tabIndex}"]`);
      if (activePanel) {
        activePanel.classList.add('active');
      }
    });
  });
}

/**
 * Hide detail panel
 */
function hideDetailPanel() {
  elements.detailPanel.classList.remove('visible');
  elements.panelResizer.classList.remove('visible');
  selectedRequest = null;
  document.querySelectorAll('.request-table tbody tr').forEach(r => r.classList.remove('selected'));
}

/**
 * Update event filter dropdown
 */
function updateEventFilter() {
  const currentValue = elements.filterEvent.value;

  elements.filterEvent.innerHTML = '<option value="">All Events</option>';

  Array.from(eventTypes).sort().forEach(eventName => {
    const option = document.createElement('option');
    option.value = eventName;
    option.textContent = eventName;
    elements.filterEvent.appendChild(option);
  });

  elements.filterEvent.value = currentValue;
}

/**
 * Update UI state
 */
function updateUI() {
  const visibleCount = elements.requestList.children.length;
  const totalCount = requests.length;

  elements.requestCount.textContent =
    visibleCount === totalCount
      ? `${totalCount} requests`
      : `${visibleCount} / ${totalCount} requests`;

  elements.emptyState.classList.toggle('hidden', totalCount > 0);
}

/**
 * Export to Excel with event-based sheets
 */
function exportToExcel() {
  if (!requests.length) {
    alert('No requests to export');
    return;
  }

  // Ensure all requests are parsed
  requests.forEach(request => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
    }
  });

  try {
    // Generate Excel file with current schema
    const blob = generateExcel(requests, currentSchema);
    const filename = generateExcelFilename('ga4-capture');
    downloadExcel(blob, filename);
  } catch (error) {
    console.error('[GA4 Capture] Excel export error:', error);
    alert('Error exporting to Excel: ' + error.message);
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
