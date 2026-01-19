/**
 * GA4 Capture - DevTools Panel
 */

import { parseGA4Request, flattenForCSV, GA4_PARAMS, PARAM_GROUPS } from '../utils/ga4-parser.js';
import { toCSV, downloadCSV, generateFilename } from '../utils/csv-export.js';

// State
let requests = [];
let selectedRequest = null;
let port = null;
let eventTypes = new Set();

// DOM Elements
const elements = {
  requestList: document.getElementById('request-list'),
  requestCount: document.getElementById('request-count'),
  emptyState: document.getElementById('empty-state'),
  detailPanel: document.getElementById('detail-panel'),
  detailTitle: document.getElementById('detail-title'),
  detailContent: document.getElementById('detail-content'),
  filterInput: document.getElementById('filter-input'),
  filterEvent: document.getElementById('filter-event'),
  autoScroll: document.getElementById('auto-scroll'),
  btnClear: document.getElementById('btn-clear'),
  btnExport: document.getElementById('btn-export'),
  btnCloseDetail: document.getElementById('btn-close-detail')
};

/**
 * Initialize panel
 */
function init() {
  // Connect to background service worker
  connectToBackground();
  
  // Setup event listeners
  setupEventListeners();
  
  // Keep-alive ping every 30 seconds
  setInterval(() => {
    sendPortMessage({ type: 'PING' });
  }, 30000);
}

/**
 * Connect to background service worker
 * With robust error handling for context invalidation
 */
function connectToBackground() {
  try {
    // Check if extension context is still valid
    if (!chrome.runtime?.id) {
      console.error('[GA4 Capture] Extension context invalidated. Please reload the extension.');
      showConnectionError();
      return;
    }
    
    port = chrome.runtime.connect({ name: 'ga4-capture-panel' });
    
    port.onMessage.addListener((msg) => {
      try {
        switch (msg.type) {
          case 'INIT_DATA':
            requests = msg.requests || [];
            renderRequests();
            break;
            
          case 'NEW_REQUEST':
            addRequest(msg.request);
            break;
            
          case 'REQUEST_COMPLETED':
            updateRequestStatus(msg.requestId, msg.status, msg.statusCode);
            break;
            
          case 'REQUEST_ERROR':
            updateRequestError(msg.requestId, msg.error);
            break;
            
          case 'NAVIGATION':
            // Optionally clear on navigation
            // requests = [];
            // renderRequests();
            break;
            
          case 'ALL_REQUESTS':
            requests = msg.requests || [];
            renderRequests();
            break;
        }
      } catch (e) {
        console.error('[GA4 Capture] Error handling message:', e);
      }
    });
    
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      console.log('[GA4 Capture] Disconnected:', error?.message || 'unknown reason');
      
      port = null;
      
      // Check if context is still valid before reconnecting
      if (chrome.runtime?.id) {
        setTimeout(connectToBackground, 1000);
      } else {
        showConnectionError();
      }
    });
    
    // Send init message with current tab ID
    port.postMessage({
      type: 'INIT',
      tabId: chrome.devtools.inspectedWindow.tabId
    });
    
  } catch (e) {
    console.error('[GA4 Capture] Connection error:', e);
    
    // Retry if context is still valid
    if (chrome.runtime?.id) {
      setTimeout(connectToBackground, 2000);
    } else {
      showConnectionError();
    }
  }
}

/**
 * Show connection error in UI
 */
function showConnectionError() {
  const emptyState = document.getElementById('empty-state');
  if (emptyState) {
    emptyState.innerHTML = `
      <div class="empty-icon">⚠️</div>
      <div class="empty-title">Extension context invalidated</div>
      <div class="empty-subtitle">Please close and reopen DevTools, or reload the extension</div>
    `;
    emptyState.classList.remove('hidden');
  }
}

/**
 * Safe port message sender
 */
function sendPortMessage(message) {
  try {
    if (port && chrome.runtime?.id) {
      port.postMessage(message);
    }
  } catch (e) {
    console.error('[GA4 Capture] Failed to send message:', e);
  }
}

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
    
    sendPortMessage({
      type: 'CLEAR',
      tabId: chrome.devtools.inspectedWindow.tabId
    });
  });
  
  // Export button
  elements.btnExport.addEventListener('click', exportToCSV);
  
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
  
  // Event class for coloring
  const firstEventName = parsed.events[0]?.name || '';
  
  row.innerHTML = `
    <td class="col-status">
      <span class="status-badge status-${statusClass}" title="${request.error || ''}">${statusText}</span>
    </td>
    <td class="col-time">${time}</td>
    <td class="col-event">
      <span class="event-name event-${firstEventName.replace(/[^a-z0-9]/gi, '_')}">${eventNames || 'Unknown'}</span>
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
  
  // Events section (special handling)
  if (parsed.events.length > 0) {
    html += `<div class="detail-section">
      <div class="detail-section-title">Events (${parsed.events.length})</div>`;
    
    parsed.events.forEach((event, idx) => {
      html += `
        <div class="detail-row event-header">
          <div class="detail-key">Event ${idx + 1}</div>
          <div class="detail-value event-name">${event.name || 'Unknown'}</div>
        </div>`;
      
      Object.entries(event.params || {}).forEach(([key, data]) => {
        html += `
          <div class="detail-row">
            <div class="detail-key">&nbsp;&nbsp;${key}</div>
            <div class="detail-value">${data.value} <span class="type-badge">${data.type}</span></div>
          </div>`;
      });
    });
    html += '</div>';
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
}

/**
 * Hide detail panel
 */
function hideDetailPanel() {
  elements.detailPanel.classList.remove('visible');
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
 * Export to CSV
 */
function exportToCSV() {
  if (!requests.length) {
    alert('No requests to export');
    return;
  }
  
  // Flatten all requests for CSV
  const allRows = [];
  
  requests.forEach(request => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
    }
    const rows = flattenForCSV(request.parsed);
    allRows.push(...rows);
  });
  
  if (!allRows.length) {
    alert('No events to export');
    return;
  }
  
  const csvContent = toCSV(allRows);
  const filename = generateFilename('ga4-capture');
  downloadCSV(csvContent, filename);
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
