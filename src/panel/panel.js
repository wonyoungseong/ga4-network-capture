/**
 * GA4 Capture - DevTools Panel
 * Based on Omnibug's approach for reliable message passing
 */

import { parseGA4Request, flattenForCSV, GA4_PARAMS, PARAM_GROUPS } from '../utils/ga4-parser.js';
import { toCSV, downloadCSV, generateFilename } from '../utils/csv-export.js';
import { generateExcel, downloadExcel, generateExcelFilename, exportExcelWithImages, exportAsZip } from '../utils/excel-export.js';
import { parseGTMContainer, compareWithSchema, getAggregatedEventSchema, getVariableTrace, buildDependencyGraph } from '../utils/gtm-parser.js';
import { SchemaStorage, OptionalParamsStorage, readFileAsText, parseJSONSafely } from '../utils/schema-storage.js';
import {
  openDB as openScreenshotDB,
  saveScreenshot,
  getScreenshot,
  getScreenshotByVisitId,
  getAllScreenshots,
  clearAll as clearAllScreenshots,
  dataUrlToBlob,
  createBlobUrl,
  revokeBlobUrl
} from '../utils/screenshot-storage.js';
import {
  openDB as openRecordingDB,
  saveRecording,
  getRecording,
  getAllRecordings,
  updateRecording,
  deleteRecording,
  clearAllRecordings,
  checkAndCleanupStorage,
  getStorageStats,
  generateRecordingId,
  generateFilename as generateRecordingFilename,
  formatDuration,
  formatTimestamp
} from '../utils/qa-storage.js';
import { exportQAReportAsZip, exportVideoOnly, exportMetadataOnly, exportMultipleRecordingsAsZip } from '../utils/qa-export.js';

// State
let requests = [];
let selectedRequest = null;
let eventTypes = new Set();
let currentSchema = null;
let currentParamSettings = {}; // { _common: {...}, _items: {...}, eventName: {...} }

// Variable trace node data storage (for popup)
const traceNodeDataMap = new Map();
let traceNodeIdCounter = 0;

// Visit tracking state
const visits = new Map(); // visitId -> { screenshotId, url, timestamp, blobUrl, hasScreenshot }
let currentVisitId = null;

// ===== Item Funnel Tracking State =====

// Default ecommerce funnel steps
const DEFAULT_ECOMMERCE_STEPS = [
  {
    id: 'step_1',
    eventName: 'select_item',
    label: 'select_item',
    order: 1,
    splitBy: null
  },
  {
    id: 'step_2',
    eventName: 'view_item',
    label: 'view_item',
    order: 2,
    splitBy: null
  },
  {
    id: 'step_3',
    eventName: 'add_to_cart',
    label: 'add_to_cart',
    order: 3,
    splitBy: null
  },
  {
    id: 'step_4',
    eventName: 'begin_checkout',
    label: 'begin_checkout',
    order: 4,
    splitBy: {
      enabled: true,
      paramName: 'event_action',
      values: ['begin checkout1', 'begin checkout2', 'begin checkout3', 'begin checkout4']
    }
  },
  {
    id: 'step_5',
    eventName: 'purchase',
    label: 'purchase',
    order: 5,
    splitBy: null
  }
];

// Standard GA4 ecommerce events for GTM schema detection
const ECOMMERCE_EVENTS = [
  'select_item', 'view_item', 'add_to_cart', 'remove_from_cart',
  'view_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase'
];

// Funnel configuration
let funnelConfig = {
  name: 'ecommerce',
  steps: JSON.parse(JSON.stringify(DEFAULT_ECOMMERCE_STEPS)),
  source: 'default' // 'default' | 'gtm_schema' | 'custom'
};

// Item tracker - tracks items through funnel events
const itemTracker = {
  items: {},     // { item_id: { firstSeen, itemName, events: [] } }
  events: [],    // All ecommerce events list
  clientId: '',
  sessionId: ''
};

// Collected parameter values per event type for suggestions
// Structure: { eventName: { paramName: Set([value1, value2, ...]) } }
const collectedParamValues = {};

// Current active funnel sub-tab
let activeFunnelTab = 'flow';

// ===== Screen Recording State =====

// Recording state management
const recordingState = {
  isRecording: false,
  mediaRecorder: null,
  stream: null,
  chunks: [],
  startTime: null,
  capturedEvents: [],  // Events captured during recording
  timer: null,         // Max duration timer
  durationTimer: null, // UI update timer
  currentBlob: null,   // Current recording blob (for modal)
  recordingTabId: null, // Recording helper tab ID (for desktopCapture approach)
  storageListener: null, // Storage change listener (for cleanup)
  tabRemovedListener: null, // Tab removed listener (for cleanup)
  isStopping: false, // Flag to indicate intentional stop
  sessionId: null // Unique session ID to prevent race conditions between recordings
};

// QA Modal context - tracks which events array is currently being used
const currentQAContext = {
  capturedEvents: [],   // Events array for current modal session
  recordingId: null     // Recording ID if editing existing (null for new recording)
};

// Recording configuration
const RECORDING_CONFIG = {
  maxDuration: 5 * 60 * 1000,  // 5 minutes max
  chunkInterval: 1000,          // 1 second chunks
  videoConstraints: {
    mandatory: {
      maxWidth: 1920,
      maxHeight: 1080,
      maxFrameRate: 30
    }
  }
};

// DOM Elements
const elements = {
  // Tab navigation
  tabBtns: document.querySelectorAll('.tab-btn'),
  tabCapture: document.getElementById('tab-capture'),
  tabSchema: document.getElementById('tab-schema'),
  tabFunnel: document.getElementById('tab-funnel'),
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

  // Export dropdown elements
  exportMenu: document.getElementById('export-menu'),
  btnExportExcelImages: document.getElementById('btn-export-excel-images'),
  btnExportZip: document.getElementById('btn-export-zip'),

  // Screenshot modal elements
  screenshotModal: document.getElementById('screenshot-modal'),
  screenshotModalTitle: document.getElementById('screenshot-modal-title'),
  screenshotModalImage: document.getElementById('screenshot-modal-image'),
  screenshotModalUrl: document.getElementById('screenshot-modal-url'),
  screenshotModalTime: document.getElementById('screenshot-modal-time'),
  screenshotModalClose: document.getElementById('screenshot-modal-close'),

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
  schemaEventsList: document.getElementById('schema-events-list'),

  // Funnel tab elements
  funnelTabBtns: document.querySelectorAll('.funnel-tab-btn'),
  funnelStats: document.getElementById('funnel-stats'),
  btnFunnelSettings: document.getElementById('btn-funnel-settings'),

  // Funnel sub-tabs
  funnelTabFlow: document.getElementById('funnel-tab-flow'),
  funnelTabItems: document.getElementById('funnel-tab-items'),
  funnelTabDiff: document.getElementById('funnel-tab-diff'),

  // Funnel flow view
  funnelFlowEmpty: document.getElementById('funnel-flow-empty'),
  funnelFlowContent: document.getElementById('funnel-flow-content'),
  funnelMatrixHead: document.getElementById('funnel-matrix-head'),
  funnelMatrixBody: document.getElementById('funnel-matrix-body'),

  // Funnel items view
  funnelItemsEmpty: document.getElementById('funnel-items-empty'),
  funnelItemsContent: document.getElementById('funnel-items-content'),

  // Funnel diff view
  diffItemSearch: document.getElementById('diff-item-search'),
  diffItemSelect: document.getElementById('diff-item-select'),
  funnelDiffEmpty: document.getElementById('funnel-diff-empty'),
  funnelDiffContent: document.getElementById('funnel-diff-content'),

  // Funnel settings modal
  funnelSettingsModal: document.getElementById('funnel-settings-modal'),
  funnelSettingsClose: document.getElementById('funnel-settings-close'),
  funnelStepsList: document.getElementById('funnel-steps-list'),
  btnAddStep: document.getElementById('btn-add-step'),
  btnResetFunnel: document.getElementById('btn-reset-funnel'),
  btnSaveFunnel: document.getElementById('btn-save-funnel'),

  // Recording elements
  btnRecordStart: document.getElementById('btn-record-start'),
  btnRecordStop: document.getElementById('btn-record-stop'),
  recordTimer: document.querySelector('#btn-record-stop .record-timer'),
  btnRecordingList: document.getElementById('btn-recording-list'),
  recordingCount: document.querySelector('#btn-recording-list .recording-count'),

  // QA Report Modal
  qaReportModal: document.getElementById('qa-report-modal'),
  qaModalClose: document.getElementById('qa-modal-close'),
  qaPreviewVideo: document.getElementById('qa-preview-video'),
  qaDuration: document.getElementById('qa-duration'),
  qaEventName: document.getElementById('qa-event-name'),
  qaSummary: document.getElementById('qa-summary'),
  qaCurrentBehavior: document.getElementById('qa-current-behavior'),
  qaExpectedBehavior: document.getElementById('qa-expected-behavior'),
  qaVerificationSteps: document.getElementById('qa-verification-steps'),
  qaSeverityOptions: document.querySelectorAll('input[name="qa-severity"]'),
  qaEventsTable: document.getElementById('qa-events-table'),
  qaEventsCount: document.getElementById('qa-events-count'),
  btnQaCancel: document.getElementById('btn-qa-cancel'),
  btnQaSave: document.getElementById('btn-qa-save'),
  btnQaExport: document.getElementById('btn-qa-export'),

  // Recording List Modal
  recordingListModal: document.getElementById('recording-list-modal'),
  recordingListClose: document.getElementById('recording-list-close'),
  recordingListContent: document.getElementById('recording-list-content'),
  recordingListEmpty: document.getElementById('recording-list-empty'),
  recordingListFooter: document.getElementById('recording-list-footer'),
  recordingSelectAll: document.getElementById('recording-select-all'),
  selectedCount: document.getElementById('selected-count'),
  btnExportSelected: document.getElementById('btn-export-selected'),
  btnClearAllRecordings: document.getElementById('btn-clear-recordings'),

  // Storage Info
  storageCount: document.getElementById('storage-count'),
  storageUsed: document.getElementById('storage-used'),
  storageMax: document.getElementById('storage-max'),
  storageBarFill: document.getElementById('storage-bar-fill'),

  // Video Player Modal
  videoPlayerModal: document.getElementById('video-player-modal'),
  videoPlayerClose: document.getElementById('video-player-close'),
  videoPlayerTitle: document.getElementById('video-player-title'),
  videoPlayerVideo: document.getElementById('video-player-video'),
  videoPlayerMeta: document.getElementById('video-player-meta'),
  btnVideoFolder: document.getElementById('btn-video-folder'),
  btnVideoEdit: document.getElementById('btn-video-edit'),
  btnVideoExport: document.getElementById('btn-video-export'),

  // Toast container
  toastContainer: document.getElementById('toast-container')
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
  setupExportDropdown();
  setupScreenshotModal();
  setupFunnelListeners();
  setupRecordingListeners();

  // Initialize screenshot database
  try {
    await openScreenshotDB();
    console.log('[GA4 Capture] Screenshot database initialized');
  } catch (error) {
    console.error('[GA4 Capture] Failed to initialize screenshot database:', error);
  }

  // Initialize recording database
  try {
    await openRecordingDB();
    await checkAndCleanupStorage();
    await updateRecordingListCount();
    console.log('[GA4 Capture] Recording database initialized');
  } catch (error) {
    console.error('[GA4 Capture] Failed to initialize recording database:', error);
  }

  // Load saved schema
  await loadSavedSchema();

  // Load saved param settings
  await loadParamSettings();

  // Load saved funnel config
  loadFunnelConfig();

  // Initialize variable code popup
  initVariableCodePopup();

  console.log('[GA4 Capture] Panel initialized, waiting for messages from devtools.js');
}

/**
 * Load saved param settings from storage
 */
async function loadParamSettings() {
  try {
    currentParamSettings = await OptionalParamsStorage.load();
    console.log('[GA4 Capture] Param settings loaded:', Object.keys(currentParamSettings).length, 'events');
  } catch (error) {
    console.error('[GA4 Capture] Error loading param settings:', error);
    currentParamSettings = {};
  }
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
  elements.tabFunnel.classList.toggle('active', tabId === 'funnel');

  // Re-render funnel view when switching to funnel tab
  if (tabId === 'funnel') {
    renderCurrentFunnelView();
  }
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
 * Setup export dropdown
 */
function setupExportDropdown() {
  // Toggle dropdown on button click
  elements.btnExport.addEventListener('click', (e) => {
    e.stopPropagation();
    elements.exportMenu.classList.toggle('visible');
  });

  // Close dropdown when clicking outside
  document.addEventListener('click', () => {
    elements.exportMenu.classList.remove('visible');
  });

  // Export with images
  elements.btnExportExcelImages.addEventListener('click', async () => {
    elements.exportMenu.classList.remove('visible');
    await exportWithImages();
  });

  // Export as ZIP
  elements.btnExportZip.addEventListener('click', async () => {
    elements.exportMenu.classList.remove('visible');
    await exportAsZipFile();
  });
}

/**
 * Setup screenshot modal
 */
function setupScreenshotModal() {
  // Close modal on close button click
  elements.screenshotModalClose.addEventListener('click', () => {
    closeScreenshotModal();
  });

  // Close modal on background click
  elements.screenshotModal.addEventListener('click', (e) => {
    if (e.target === elements.screenshotModal) {
      closeScreenshotModal();
    }
  });

  // Close modal on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && elements.screenshotModal.classList.contains('visible')) {
      closeScreenshotModal();
    }
  });
}

/**
 * Show screenshot modal
 */
function showScreenshotModal(visitId) {
  const visit = visits.get(visitId);
  if (!visit || !visit.blobUrl) return;

  elements.screenshotModalImage.src = visit.blobUrl;
  elements.screenshotModalUrl.textContent = visit.url;
  elements.screenshotModalTime.textContent = new Date(visit.timestamp).toLocaleString();
  elements.screenshotModalTitle.textContent = `Screenshot - ${visitId.split(':')[1]?.substring(0, 8) || 'Unknown'}`;
  elements.screenshotModal.classList.add('visible');
}

/**
 * Close screenshot modal
 */
function closeScreenshotModal() {
  elements.screenshotModal.classList.remove('visible');
  elements.screenshotModalImage.src = '';
}

/**
 * Handle screenshot capture message
 */
async function handleScreenshotCaptured(message) {
  const { visitId, screenshotId, url, dataUrl, timestamp, documentId, transitionType } = message;

  try {
    // Convert data URL to blob
    const blob = dataUrlToBlob(dataUrl);
    const blobUrl = createBlobUrl(blob);

    // Save to IndexedDB
    await saveScreenshot({
      screenshotId,
      visitId,
      tabId: parseInt(visitId.split(':')[0]),
      documentId,
      url,
      blob,
      timestamp,
      transitionType
    });

    // Update visit tracking
    visits.set(visitId, {
      screenshotId,
      url,
      timestamp,
      blobUrl,
      hasScreenshot: true,
      documentId,
      transitionType
    });

    currentVisitId = visitId;

    // Update UI to show thumbnails
    updateScreenshotThumbnails(visitId);

    console.log('[GA4 Capture] Screenshot saved for visit:', visitId);
  } catch (error) {
    console.error('[GA4 Capture] Failed to save screenshot:', error);
  }
}

/**
 * Update screenshot thumbnails for a visit
 */
function updateScreenshotThumbnails(visitId) {
  const visit = visits.get(visitId);
  if (!visit || !visit.blobUrl) return;

  // Find all rows with this visitId and update their thumbnails
  const rows = document.querySelectorAll(`[data-visit-id="${visitId}"]`);
  rows.forEach(row => {
    const placeholder = row.querySelector('.screenshot-placeholder');
    if (placeholder) {
      const img = document.createElement('img');
      img.className = 'screenshot-thumbnail';
      img.src = visit.blobUrl;
      img.alt = 'Screenshot';
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        showScreenshotModal(visitId);
      });
      placeholder.replaceWith(img);
    }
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
        // Parse and track items for existing requests
        requests.forEach(request => {
          if (!request.parsed) {
            request.parsed = parseGA4Request(request.url, request.postData);
          }
          trackItemsFromRequest(request);
        });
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
        // Track new visit
        if (message.visitId) {
          currentVisitId = message.visitId;
          if (!visits.has(message.visitId)) {
            visits.set(message.visitId, {
              screenshotId: message.screenshotId,
              url: message.url,
              timestamp: Date.now(),
              blobUrl: null,
              hasScreenshot: false,
              documentId: message.documentId,
              transitionType: message.transitionType
            });
          }
        }
        break;

      case 'SCREENSHOT_CAPTURED':
        handleScreenshotCaptured(message);
        break;

      case 'SCREENSHOT_ERROR':
        console.warn('[GA4 Capture] Screenshot capture failed:', message.error);
        break;

      case 'ALL_REQUESTS':
        requests = message.requests || [];
        // Parse and track items for all requests
        clearItemTracker();
        requests.forEach(request => {
          if (!request.parsed) {
            request.parsed = parseGA4Request(request.url, request.postData);
          }
          trackItemsFromRequest(request);
        });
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
  elements.btnClear.addEventListener('click', async () => {
    requests = [];
    selectedRequest = null;
    eventTypes.clear();

    // Clear visits and revoke blob URLs
    visits.forEach(visit => {
      if (visit.blobUrl) {
        revokeBlobUrl(visit.blobUrl);
      }
    });
    visits.clear();
    currentVisitId = null;

    // Clear screenshots from IndexedDB
    try {
      await clearAllScreenshots();
    } catch (error) {
      console.error('[GA4 Capture] Failed to clear screenshots:', error);
    }

    // Clear item tracker for funnel tab
    clearItemTracker();

    // Clear diff search field
    if (elements.diffItemSearch) {
      elements.diffItemSearch.value = '';
    }

    renderRequests();
    hideDetailPanel();
    updateEventFilter();

    // Update funnel view if it's the active tab
    if (elements.tabFunnel.classList.contains('active')) {
      renderCurrentFunnelView();
    }

    // Send clear message to service worker via devtools.js
    if (window.GA4Capture.send_message) {
      window.GA4Capture.send_message({ type: 'CLEAR' });
    }
  });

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

  // Track items for funnel
  trackItemsFromRequest(request);

  // Capture events during recording
  captureEventDuringRecording(request);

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

  // Update funnel view if it's the active tab
  if (elements.tabFunnel.classList.contains('active')) {
    renderCurrentFunnelView();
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
 * Create visit separator row
 */
function createVisitSeparatorRow(visitId, url, timestamp) {
  const row = document.createElement('tr');
  row.className = 'visit-separator';
  row.dataset.visitSeparator = visitId;

  let displayUrl = url;
  try {
    const urlObj = new URL(url);
    displayUrl = urlObj.pathname + urlObj.search;
  } catch (e) {
    // Keep original URL
  }

  const timeStr = new Date(timestamp).toLocaleTimeString();

  row.innerHTML = `
    <td colspan="7">
      <div class="visit-separator-content">
        <span class="visit-separator-icon">&#128196;</span>
        <span class="visit-separator-time">${timeStr}</span>
        <span class="visit-separator-url" title="${url}">${displayUrl}</span>
      </div>
    </td>
  `;

  return row;
}

/**
 * Render all requests
 */
function renderRequests() {
  elements.requestList.innerHTML = '';

  const filteredRequests = requests.filter(shouldShowRequest);

  let lastVisitId = null;

  filteredRequests.forEach((request, index) => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
      request.parsed.events.forEach(e => {
        if (e.name) eventTypes.add(e.name);
      });
    }

    // Add visit separator if visitId changed
    if (request.visitId && request.visitId !== lastVisitId) {
      const visit = visits.get(request.visitId);
      if (visit || request.visitUrl) {
        const separatorRow = createVisitSeparatorRow(
          request.visitId,
          visit?.url || request.visitUrl,
          visit?.timestamp || Date.parse(request.timestamp)
        );
        elements.requestList.appendChild(separatorRow);
      }
      lastVisitId = request.visitId;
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

  // Use aggregated schema from all tags with same eventName
  const aggregatedSchema = getAggregatedEventSchema(eventName, currentSchema);
  if (!aggregatedSchema) {
    return { matched: false, status: 'none' };
  }

  return { matched: true, status: 'match', schema: aggregatedSchema };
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

  // Add visit ID for screenshot updates
  if (request.visitId) {
    row.dataset.visitId = request.visitId;
  }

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

  // Screenshot thumbnail
  let screenshotHTML = '<td class="col-screenshot"><span class="screenshot-placeholder">-</span></td>';
  if (request.visitId) {
    const visit = visits.get(request.visitId);
    if (visit && visit.blobUrl) {
      screenshotHTML = `<td class="col-screenshot"><img class="screenshot-thumbnail" src="${visit.blobUrl}" alt="Screenshot" data-visit-id="${request.visitId}"></td>`;
    } else {
      screenshotHTML = `<td class="col-screenshot"><span class="screenshot-placeholder" data-visit-id="${request.visitId}">...</span></td>`;
    }
  }

  row.innerHTML = `
    ${screenshotHTML}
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

  // Add click handler for screenshot thumbnail
  const thumbnail = row.querySelector('.screenshot-thumbnail');
  if (thumbnail) {
    thumbnail.addEventListener('click', (e) => {
      e.stopPropagation();
      showScreenshotModal(request.visitId);
    });
  }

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

      // Schema-based tabbed view (if schema exists)
      if (currentSchema) {
        const schemaMatch = getSchemaMatchInfo(eventName);
        if (schemaMatch.matched) {
          html += renderSchemaTabsHTML(event, schemaMatch.schema, parsed.products, parsed.common);
        } else {
          // No schema match - show raw parameters
          html += renderRawParamsHTML(event);
        }
      } else {
        // No schema loaded - show raw parameters
        html += renderRawParamsHTML(event);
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
  'tax': 'tt',
  // Campaign parameters
  'campaign_id': 'ci',
  'campaign_name': 'cn',
  'campaign_source': 'cs',
  'campaign_medium': 'cm',
  'campaign_keyword': 'ck',
  'campaign_content': 'cc',
  'campaign': 'cn',       // Alias for campaign_name
  'source': 'cs',         // Alias for campaign_source
  'medium': 'cm',         // Alias for campaign_medium
  'gclid': 'gclid',       // Google AdWords ID
  'dclid': 'dclid'        // Google Display Ads ID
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
 * Render raw parameters when no schema is available
 */
function renderRawParamsHTML(event) {
  const params = Object.entries(event.params || {});
  let html = '';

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

  return html;
}

/**
 * Render schema-based tabbed view for an event
 * Tabs: Common Parameters | Event Parameters | Items
 * @param {Object} event - Captured event data
 * @param {Object} eventSchema - Schema for this event
 * @param {Object} products - Products data from parsed request (pr[n] data)
 * @param {Object} ga4Common - Common GA4 parameters from parsed.common
 */
function renderSchemaTabsHTML(event, eventSchema, products = {}, ga4Common = {}) {
  const eventName = event.name || eventSchema.eventName;
  const actualParams = event.params || {};
  const uniqueId = `schema-tabs-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Get param settings from different scopes
  const commonSettings = currentParamSettings['_common'] || {};  // Global for all events
  const eventSettings = currentParamSettings[eventName] || {};   // Per-event
  const itemSettings = currentParamSettings['_items'] || {};     // Global for all items

  // 1. Common Parameters (from schema.commonParameters)
  const commonParams = (currentSchema.commonParameters || []).filter(p =>
    !p.isUserProperty && p.name !== 'items' && p.name !== 'ecommerce'
  );
  const commonParamNames = new Set(commonParams.map(p => p.name));
  const commonResults = analyzeParams(commonParams, actualParams, ga4Common, new Set(), commonSettings);

  // 2. Event Parameters (from eventSchema.parameters, excluding items/ecommerce)
  const eventParams = (eventSchema.parameters || []).filter(p =>
    p.name !== 'items' && p.name !== 'ecommerce' && !p.isUserProperty
  );
  const eventResults = analyzeParams(eventParams, actualParams, ga4Common, commonParamNames, eventSettings);

  // 3. Items (from eventSchema.itemsSchema)
  const itemsSchema = eventSchema.itemsSchema || [];
  const itemsResults = analyzeItems(itemsSchema, products, itemSettings);

  // Calculate adjusted counts (excluding excluded params from total, optional from error count)
  const commonAdjusted = getAdjustedCounts(commonResults);
  const eventAdjusted = getAdjustedCounts(eventResults);
  const itemsAdjusted = getAdjustedItemsCounts(itemsResults);

  let html = `
    <div class="schema-tabs-container" data-tabs-id="${uniqueId}" data-event-name="${eventName}">
      <div class="schema-tabs-title">Schema: ${eventSchema.tagName}</div>
      <div class="schema-tabs-header">
        <button class="schema-tab-btn active" data-schema-tab="common" data-tabs-id="${uniqueId}">
          공통변수 <span class="tab-count ${commonAdjusted.hasErrors ? 'has-missing' : ''}">${commonAdjusted.collected}/${commonAdjusted.total}</span>
        </button>
        <button class="schema-tab-btn" data-schema-tab="event" data-tabs-id="${uniqueId}">
          이벤트변수 <span class="tab-count ${eventAdjusted.hasErrors ? 'has-missing' : ''}">${eventAdjusted.collected}/${eventAdjusted.total}</span>
        </button>
        <button class="schema-tab-btn" data-schema-tab="items" data-tabs-id="${uniqueId}">
          아이템변수 <span class="tab-count ${itemsAdjusted.hasErrors ? 'has-missing' : ''}">${itemsAdjusted.collected}/${itemsAdjusted.total}</span>
        </button>
      </div>

      <!-- Common Parameters Panel -->
      <div class="schema-tab-panel active" data-schema-panel="common" data-tabs-id="${uniqueId}">
        ${renderParamsList(commonResults.params, eventName, 'common')}
      </div>

      <!-- Event Parameters Panel -->
      <div class="schema-tab-panel" data-schema-panel="event" data-tabs-id="${uniqueId}">
        ${renderParamsList(eventResults.params, eventName, 'event')}
        ${eventResults.extra.length > 0 ? renderExtraParams(eventResults.extra) : ''}
      </div>

      <!-- Items Panel -->
      <div class="schema-tab-panel" data-schema-panel="items" data-tabs-id="${uniqueId}">
        ${renderItemsPanel(itemsSchema, products, itemsResults, eventName)}
      </div>
    </div>`;

  return html;
}

/**
 * Get adjusted counts for display (excluding excluded params from total)
 * @param {Object} results - Analysis results from analyzeParams
 * @returns {Object} - { collected, total, hasErrors }
 */
function getAdjustedCounts(results) {
  let collected = 0;
  let total = 0;
  let errors = 0;

  results.params.forEach(p => {
    if (p.paramStatus === 'excluded') {
      // Excluded params don't count towards total
      return;
    }
    total++;
    if (p.status === 'present') {
      collected++;
    } else if (p.paramStatus !== 'optional') {
      // Missing and NOT optional = error
      errors++;
    }
  });

  return { collected, total, hasErrors: errors > 0 };
}

/**
 * Get adjusted counts for items
 */
function getAdjustedItemsCounts(itemsResults) {
  if (!itemsResults.products || itemsResults.products.length === 0) {
    return { collected: 0, total: itemsResults.schema?.length || 0, hasErrors: itemsResults.schema?.length > 0 };
  }

  let collected = 0;
  let total = 0;
  let errors = 0;

  itemsResults.products.forEach(product => {
    product.props.forEach(p => {
      if (p.paramStatus === 'excluded') {
        return;
      }
      total++;
      if (p.status === 'present') {
        collected++;
      } else if (p.paramStatus !== 'optional') {
        errors++;
      }
    });
  });

  return { collected, total, hasErrors: errors > 0 };
}

/**
 * Analyze parameters against schema
 * @param {Array} schemaParams - Schema parameters to check
 * @param {Object} actualParams - Actual event parameters
 * @param {Object} ga4Common - GA4 common parameters
 * @param {Set} excludeFromExtra - Parameter names to exclude from "extra" list (e.g., common params)
 * @param {Object} paramSettings - Saved param settings for this event { paramName: { status } }
 */
function analyzeParams(schemaParams, actualParams, ga4Common, excludeFromExtra = new Set(), paramSettings = {}) {
  const params = [];
  let collected = 0;
  const extra = [];

  schemaParams.forEach(sp => {
    const found = findActualParamValue(sp.name, actualParams, ga4Common);
    const savedStatus = paramSettings[sp.name]?.status || null; // 'optional', 'excluded', or null

    if (found && found.value !== null && found.value !== undefined && found.value !== '') {
      params.push({
        name: sp.name,
        value: found.value,
        expected: sp.value,
        status: 'present',
        paramStatus: savedStatus, // Keep status even if present for display purposes
        variableTrace: sp.variableTrace || null // Preserve variable trace from schema
      });
      collected++;
    } else {
      params.push({
        name: sp.name,
        value: '',
        expected: sp.value,
        status: 'missing',
        paramStatus: savedStatus, // 'optional' or 'excluded' or null (required)
        variableTrace: sp.variableTrace || null // Preserve variable trace from schema
      });
    }
  });

  // Find extra params not in schema (also exclude common params if provided)
  const schemaNames = new Set(schemaParams.map(p => p.name));
  Object.keys(actualParams).forEach(key => {
    if (!schemaNames.has(key) && !excludeFromExtra.has(key)) {
      const val = actualParams[key];
      extra.push({ name: key, value: val.value !== undefined ? val.value : val });
    }
  });

  return { params, collected, total: schemaParams.length, extra };
}

/**
 * Analyze items against schema
 * @param {Array} itemsSchema - Expected item properties from schema (can be strings or objects with name/source/variableTrace)
 * @param {Object} products - Products data from parsed request
 * @param {Object} paramSettings - Saved param settings for this event
 */
function analyzeItems(itemsSchema, products, paramSettings = {}) {
  const productEntries = Object.entries(products);
  let collected = 0;
  let total = 0;

  if (!itemsSchema || itemsSchema.length === 0) {
    return { collected: 0, total: 0, products: [], schema: [] };
  }

  // Normalize schema to always have objects with name property
  const normalizedSchema = itemsSchema.map(item => {
    if (typeof item === 'string') {
      return { name: item, source: null, sourceDescription: null, variableTrace: null };
    }
    return item;
  });

  const analyzedProducts = productEntries.map(([idx, product]) => {
    const props = [];
    let productCollected = 0;

    normalizedSchema.forEach(schemaProp => {
      const propName = schemaProp.name;
      // Use helper function that handles array mappings (e.g., index -> Position or List Position)
      const foundValue = getProductFieldValue(product, propName);

      // Get saved status for this item property (stored in _items scope by property name)
      const savedStatus = paramSettings[propName]?.status || null;

      if (foundValue !== undefined && foundValue !== null && foundValue !== '') {
        props.push({
          name: propName,
          value: foundValue,
          status: 'present',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
        productCollected++;
      } else {
        props.push({
          name: propName,
          value: '',
          status: 'missing',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
      }
    });

    collected += productCollected;
    total += normalizedSchema.length;

    return { idx, props, collected: productCollected, total: normalizedSchema.length };
  });

  // If no products captured but schema expects items
  if (productEntries.length === 0 && normalizedSchema.length > 0) {
    total = normalizedSchema.length;
  }

  return { collected, total, products: analyzedProducts, schema: normalizedSchema };
}

/**
 * Render parameters list
 * @param {Array} params - Analyzed parameters
 * @param {string} eventName - Event name for toggle functionality
 * @param {string} paramType - Parameter type: 'common', 'event', or 'item'
 */
function renderParamsList(params, eventName = '', paramType = 'event') {
  if (params.length === 0) {
    return '<div class="param-row"><span class="param-name" style="color: #6d6d6d;">No parameters defined in schema</span></div>';
  }

  return params.map(p => {
    // Determine row class based on status and paramStatus
    let rowClass = p.status;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        rowClass = 'missing optional';
      } else if (p.paramStatus === 'excluded') {
        rowClass = 'missing excluded';
      }
    }

    // Determine status icon
    let statusIcon = '&#10003;'; // checkmark for present
    let statusClass = p.status;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        statusIcon = '?'; // question mark for optional
        statusClass = 'optional';
      } else if (p.paramStatus === 'excluded') {
        statusIcon = '-'; // dash for excluded
        statusClass = 'excluded';
      } else {
        statusIcon = '&#10007;'; // X for required but missing
        statusClass = 'missing';
      }
    }

    // Variable trace info
    const hasTrace = p.variableTrace && p.variableTrace.length > 0;
    const traceId = hasTrace ? generateTraceId(eventName, paramType, p.name) : '';

    // Build source info for display
    let sourceInfo = '';
    let copyableSource = '';
    if (hasTrace) {
      const firstNode = p.variableTrace[0];
      // Find the most useful info to display
      if (firstNode.type === 'v' && firstNode.meta.dataLayerKey) {
        copyableSource = `dataLayer: ${firstNode.meta.dataLayerKey}`;
        sourceInfo = `<span class="param-source" data-copy="${firstNode.meta.dataLayerKey}" title="클릭하여 복사">📋 ${firstNode.meta.dataLayerKey}</span>`;
      } else if (firstNode.type === 'jsm') {
        copyableSource = `변수: {{${firstNode.name}}}`;
        sourceInfo = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="클릭하여 복사">📋 {{${firstNode.name}}}</span>`;
      } else if (firstNode.type === 'builtin') {
        copyableSource = `GTM 내장: ${firstNode.name}`;
        sourceInfo = `<span class="param-source" data-copy="${firstNode.name}" title="클릭하여 복사">📋 ${firstNode.name}</span>`;
      } else {
        copyableSource = `{{${firstNode.name}}}`;
        sourceInfo = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="클릭하여 복사">📋 {{${firstNode.name}}}</span>`;
      }
    } else if (p.expected && p.expected.startsWith('{{')) {
      // No trace but we have the expected variable reference
      const varName = p.expected.replace(/^\{\{|\}\}$/g, '');
      copyableSource = p.expected;
      sourceInfo = `<span class="param-source" data-copy="${p.expected}" title="클릭하여 복사">📋 {{${varName}}}</span>`;
    }

    // Expand button for full trace
    let traceExpandBtn = '';
    if (hasTrace && p.variableTrace.length > 1) {
      traceExpandBtn = `
        <button class="trace-toggle-btn" data-trace-id="${traceId}" title="전체 의존성 체인 보기 (${p.variableTrace.length}개)">
          <span class="trace-expand-icon">▶</span>
        </button>
      `;
    }

    // Toggle buttons (only show for missing params)
    let toggleButtons = '';
    if (p.status === 'missing' && eventName) {
      const optionalActive = p.paramStatus === 'optional' ? 'active' : '';
      const excludedActive = p.paramStatus === 'excluded' ? 'active' : '';
      // Different tooltips based on scope
      const scopeHint = paramType === 'common' ? ' (모든 이벤트에 적용)' : '';
      toggleButtons = `
        <span class="param-toggle-btns">
          <button class="param-toggle-btn optional ${optionalActive}"
                  data-event="${eventName}"
                  data-param="${p.name}"
                  data-type="${paramType}"
                  data-action="optional"
                  title="선택 수집${scopeHint}">선택</button>
          <button class="param-toggle-btn excluded ${excludedActive}"
                  data-event="${eventName}"
                  data-param="${p.name}"
                  data-type="${paramType}"
                  data-action="excluded"
                  title="미수집${scopeHint}">미수집</button>
        </span>
      `;
    }

    // Value display
    let valueDisplay = p.value;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        valueDisplay = '<span class="missing-value optional-value">(선택 수집)</span>';
      } else if (p.paramStatus === 'excluded') {
        valueDisplay = '<span class="missing-value excluded-value">(미수집)</span>';
      } else {
        valueDisplay = '<span class="missing-value">(미수집)</span>';
      }
    }

    // Include trace panel if available
    const tracePanel = hasTrace ? renderVariableTracePanel(p.variableTrace, traceId) : '';

    return `
      <div class="param-row ${rowClass}">
        <span class="param-status ${statusClass}">${statusIcon}</span>
        <span class="param-name">${p.name}</span>
        <span class="param-value">${valueDisplay}</span>
        ${sourceInfo}
        ${traceExpandBtn}
        ${toggleButtons}
      </div>
      ${tracePanel}
    `;
  }).join('');
}

/**
 * Render extra parameters (not in schema)
 */
function renderExtraParams(extra) {
  return `
    <div class="extra-params-section">
      <div class="param-section-label" style="color: #dcdcaa; margin-top: 12px;">스키마 외 추가 파라미터 (${extra.length})</div>
      ${extra.map(p => `
        <div class="param-row extra">
          <span class="param-status extra">?</span>
          <span class="param-name">${p.name}</span>
          <span class="param-value">${p.value}</span>
        </div>
      `).join('')}
    </div>
  `;
}

// ============================================================
// Variable Trace UI Functions
// ============================================================

/**
 * Generate a unique trace ID for a parameter
 */
function generateTraceId(eventName, scope, paramName) {
  return `trace-${eventName}-${scope}-${paramName}`.replace(/[^a-zA-Z0-9-]/g, '-');
}

/**
 * Render variable trace panel (collapsible)
 * @param {Array} trace - Array of dependency nodes
 * @param {string} traceId - Unique ID for the panel
 */
function renderVariableTracePanel(trace, traceId) {
  if (!trace || trace.length === 0) return '';

  return `
    <div class="variable-trace-panel" id="${traceId}" style="display: none;">
      <div class="trace-header">
        <span class="trace-title">📋 변수 의존성 체인</span>
        <span class="trace-count">${trace.length}개 변수</span>
      </div>
      <div class="trace-chain">
        ${trace.map((node, i) => renderTraceNode(node, i, trace.length)).join('')}
      </div>
    </div>
  `;
}

/**
 * Render a single trace node
 * @param {Object} node - Trace node object
 * @param {number} index - Node index
 * @param {number} total - Total node count
 */
function renderTraceNode(node, index, total) {
  const isLast = index === total - 1;

  let detailsHtml = '';
  let copyableValue = '';

  // DataLayer variable
  if (node.type === 'v' && node.meta.dataLayerKey) {
    copyableValue = node.meta.dataLayerKey;
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.dataLayerKey}" title="클릭하여 복사: ${node.meta.dataLayerKey}">
        📦 dataLayer.${node.meta.dataLayerKey}
        <span class="copy-hint">📋</span>
      </div>`;
  }
  // JavaScript with global variables
  else if (node.type === 'jsm' && node.meta.jsGlobals) {
    const globalsStr = node.meta.jsGlobals.join(', ');
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${globalsStr}" title="클릭하여 복사">
        🔧 JS 전역변수: ${globalsStr}
        <span class="copy-hint">📋</span>
      </div>`;
  }
  // RegEx or Lookup Table
  else if ((node.type === 'remm' || node.type === 'smm') && node.meta.mappings) {
    const preview = node.meta.mappings.slice(0, 3)
      .map(m => `${m.pattern} → ${m.output}`).join(', ');
    const moreCount = node.meta.mappings.length > 3 ? `... +${node.meta.mappings.length - 3}` : '';
    detailsHtml = `
      <div class="trace-detail">🔄 매핑: ${preview}${moreCount}</div>
      ${node.meta.defaultValue ? `<div class="trace-detail">📌 기본값: ${node.meta.defaultValue}</div>` : ''}
    `;
  }
  // Constant
  else if (node.type === 'c' && node.meta.constantValue) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.constantValue}" title="클릭하여 복사">
        💎 상수값: "${node.meta.constantValue}"
        <span class="copy-hint">📋</span>
      </div>`;
  }
  // Global JavaScript variable
  else if (node.type === 'j' && node.meta.globalVarName) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.globalVarName}" title="클릭하여 복사">
        🌐 window.${node.meta.globalVarName}
        <span class="copy-hint">📋</span>
      </div>`;
  }
  // Cookie
  else if (node.type === 'k' && node.meta.cookieName) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="document.cookie.match(/${node.meta.cookieName}=([^;]+)/)" title="클릭하여 복사">
        🍪 쿠키: ${node.meta.cookieName}
        <span class="copy-hint">📋</span>
      </div>`;
  }
  // Code snippet preview
  else if (node.type === 'jsm' && node.meta.codeSnippet) {
    const codePreview = node.meta.codeSnippet.length > 80
      ? node.meta.codeSnippet.substring(0, 80) + '...'
      : node.meta.codeSnippet;
    detailsHtml = `<div class="trace-detail trace-code-preview">📝 ${escapeHtml(codePreview)}</div>`;
  }

  // Add copy hint for the variable name
  const varNameCopy = `{{${node.name}}}`;

  // Store node data in global Map and use ID for reference (to avoid large HTML attributes)
  const nodeId = `trace-node-${traceNodeIdCounter++}`;
  traceNodeDataMap.set(nodeId, {
    name: node.name,
    type: node.type,
    typeLabel: node.typeLabel,
    description: node.description,
    meta: node.meta,
    usedInTags: node.usedInTags || []
  });

  return `
    <div class="trace-node trace-type-${node.type} clickable-node" data-node-id="${nodeId}" title="클릭하여 상세 보기">
      <div class="trace-node-header">
        <span class="trace-node-badge">${node.typeLabel}</span>
        <span class="trace-node-name trace-copyable" data-copy="${varNameCopy}" title="클릭하여 복사: ${varNameCopy}">
          ${escapeHtml(node.name)}
          <span class="copy-hint">📋</span>
        </span>
        <span class="trace-node-expand" title="전체 코드 보기">🔍</span>
      </div>
      <div class="trace-node-description">${escapeHtml(node.description)}</div>
      ${detailsHtml}
      ${node.usedInTags && node.usedInTags.length > 0 ? `
        <div class="trace-tags-info">
          🏷️ 사용 태그: ${node.usedInTags.slice(0, 3).map(t => t.tagName).join(', ')}${node.usedInTags.length > 3 ? ` 외 ${node.usedInTags.length - 3}개` : ''}
        </div>
      ` : ''}
      ${!isLast ? '<div class="trace-arrow">↓</div>' : ''}
    </div>
  `;
}

/**
 * Render items panel
 * @param {Array} itemsSchema - Expected item properties from schema
 * @param {Object} products - Products data
 * @param {Object} itemsResults - Analysis results
 * @param {string} eventName - Event name for toggle functionality
 */
function renderItemsPanel(itemsSchema, products, itemsResults, eventName = '') {
  if (!itemsSchema || itemsSchema.length === 0) {
    return '<div class="param-row"><span class="param-name" style="color: #6d6d6d;">No items defined in schema</span></div>';
  }

  // Normalize schema for display
  const normalizedSchema = itemsSchema.map(item =>
    typeof item === 'string' ? { name: item } : item
  );

  const productEntries = Object.entries(products);

  if (productEntries.length === 0) {
    // Show schema info with trace for empty items
    return `
      <div class="items-empty-state">
        <div class="param-row missing">
          <span class="param-status missing">&#10007;</span>
          <span class="param-name">아이템 미수집</span>
        </div>
        <div class="expected-items-schema">
          <div class="param-section-label">수집 예정 속성:</div>
          ${normalizedSchema.map(prop => {
            const hasTrace = prop.variableTrace && prop.variableTrace.length > 0;
            const traceId = hasTrace ? generateTraceId(eventName, 'item-empty', prop.name) : '';
            const sourceInfo = prop.sourceDescription ? ` (← ${prop.sourceDescription})` : '';
            return `
              <span class="items-prop-tag ${hasTrace ? 'has-trace' : ''}"
                    ${hasTrace ? `data-trace-id="${traceId}"` : ''}>
                ${prop.name}${sourceInfo}
              </span>
              ${hasTrace ? renderVariableTracePanel(prop.variableTrace, traceId) : ''}
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  return itemsResults.products.map(product => {
    // Calculate adjusted counts for this product
    let adjustedCollected = 0;
    let adjustedTotal = 0;
    let hasErrors = false;

    product.props.forEach(p => {
      if (p.paramStatus === 'excluded') return;
      adjustedTotal++;
      if (p.status === 'present') {
        adjustedCollected++;
      } else if (p.paramStatus !== 'optional') {
        hasErrors = true;
      }
    });

    return `
      <div class="item-entry">
        <div class="item-entry-header">
          Product ${product.idx}
          <span class="item-count ${hasErrors ? 'has-missing' : ''}">${adjustedCollected}/${adjustedTotal}</span>
        </div>
        ${product.props.map(p => {
          // Determine row class and status
          let rowClass = p.status;
          let statusIcon = '&#10003;';
          let statusClass = p.status;

          if (p.status === 'missing') {
            if (p.paramStatus === 'optional') {
              rowClass = 'missing optional';
              statusIcon = '?';
              statusClass = 'optional';
            } else if (p.paramStatus === 'excluded') {
              rowClass = 'missing excluded';
              statusIcon = '-';
              statusClass = 'excluded';
            } else {
              statusIcon = '&#10007;';
              statusClass = 'missing';
            }
          }

          // Variable trace button for items
          const hasTrace = p.variableTrace && p.variableTrace.length > 0;
          const traceId = hasTrace ? generateTraceId(eventName, `item-${product.idx}`, p.name) : '';
          let traceButton = '';
          if (hasTrace) {
            traceButton = `
              <button class="trace-toggle-btn" data-trace-id="${traceId}" title="변수 의존성 체인 보기 (${p.sourceDescription || p.source || ''})">
                <span class="trace-icon">🔗</span>
              </button>
            `;
          }

          // Source info tooltip
          const sourceTooltip = p.sourceDescription || p.source
            ? ` title="소스: ${p.sourceDescription || p.source}"`
            : '';

          // Toggle buttons for missing items (stored globally in _items scope)
          let toggleButtons = '';
          if (p.status === 'missing' && eventName) {
            const optionalActive = p.paramStatus === 'optional' ? 'active' : '';
            const excludedActive = p.paramStatus === 'excluded' ? 'active' : '';
            toggleButtons = `
              <span class="param-toggle-btns">
                <button class="param-toggle-btn optional ${optionalActive}"
                        data-event="${eventName}"
                        data-param="${p.name}"
                        data-type="item"
                        data-action="optional"
                        title="선택 수집 (모든 이벤트에 적용)">선택</button>
                <button class="param-toggle-btn excluded ${excludedActive}"
                        data-event="${eventName}"
                        data-param="${p.name}"
                        data-type="item"
                        data-action="excluded"
                        title="미수집 (모든 이벤트에 적용)">미수집</button>
              </span>
            `;
          }

          // Value display
          let valueDisplay = p.value;
          if (p.status === 'missing') {
            if (p.paramStatus === 'optional') {
              valueDisplay = '<span class="missing-value optional-value">(선택 수집)</span>';
            } else if (p.paramStatus === 'excluded') {
              valueDisplay = '<span class="missing-value excluded-value">(미수집)</span>';
            } else {
              valueDisplay = '<span class="missing-value">(미수집)</span>';
            }
          }

          // Include trace panel if available
          const tracePanel = hasTrace ? renderVariableTracePanel(p.variableTrace, traceId) : '';

          // Build source info for copy (similar to common/event params)
          let sourceInfoHtml = '';
          if (hasTrace && p.variableTrace.length > 0) {
            const firstNode = p.variableTrace[0];
            if (firstNode.type === 'v' && firstNode.meta.dataLayerKey) {
              sourceInfoHtml = `<span class="param-source" data-copy="${firstNode.meta.dataLayerKey}" title="클릭하여 복사">📋 ${firstNode.meta.dataLayerKey}</span>`;
            } else if (firstNode.type === 'jsm' || firstNode.type === 'builtin') {
              sourceInfoHtml = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="클릭하여 복사">📋 {{${firstNode.name}}}</span>`;
            }
          } else if (p.source && p.source !== 'direct') {
            // Show source mapping info for items (e.g., item.code → item_id)
            sourceInfoHtml = `<span class="param-source" data-copy="${p.source}" title="클릭하여 복사">📋 ${p.source}</span>`;
          }

          return `
            <div class="param-row ${rowClass}"${sourceTooltip}>
              <span class="param-status ${statusClass}">${statusIcon}</span>
              <span class="param-name">${p.name}</span>
              ${sourceInfoHtml}
              ${traceButton}
              <span class="param-value">${valueDisplay}</span>
              ${toggleButtons}
            </div>
            ${tracePanel}
          `;
        }).join('')}
      </div>
    `;
  }).join('');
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
 * These match the field names from parseCompressedProduct in ga4-parser.js
 * Array values mean multiple possible field names to check
 */
const ITEMS_TO_PR_MAP = {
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
  'index': ['Position', 'List Position'],  // ps -> Position, lp -> List Position
  'discount': 'Discount',
  'affiliation': 'Affiliation',
  'item_list_name': 'List Name',
  'item_list_id': 'List ID'
};

/**
 * Get product field value using ITEMS_TO_PR_MAP (handles array mappings)
 */
function getProductFieldValue(product, schemaProp) {
  const mapping = ITEMS_TO_PR_MAP[schemaProp];

  if (Array.isArray(mapping)) {
    // Check each possible field name
    for (const fieldName of mapping) {
      if (product[fieldName] !== undefined) {
        return product[fieldName];
      }
    }
  } else if (mapping && product[mapping] !== undefined) {
    return product[mapping];
  }

  // Also check direct schema property name
  if (product[schemaProp] !== undefined) {
    return product[schemaProp];
  }

  return undefined;
}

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

      // Check each schema property using helper function
      itemsSchema.forEach(schemaProp => {
        const foundValue = getProductFieldValue(product, schemaProp);

        if (foundValue !== undefined && foundValue !== null && foundValue !== '') {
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
  // Event tabs (for multiple events in one request)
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

  // Schema tabs (Common / Event / Items within each event)
  const schemaTabButtons = elements.detailContent.querySelectorAll('.schema-tab-btn');
  schemaTabButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tabType = btn.dataset.schemaTab;
      const tabsId = btn.dataset.tabsId;

      // Find the container for this tab group
      const container = elements.detailContent.querySelector(`[data-tabs-id="${tabsId}"].schema-tabs-container`);
      if (!container) return;

      // Update active tab button within this container
      const buttons = container.querySelectorAll('.schema-tab-btn');
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      // Update active panel within this container
      const panels = container.querySelectorAll('.schema-tab-panel');
      panels.forEach(p => p.classList.remove('active'));
      const activePanel = container.querySelector(`[data-schema-panel="${tabType}"]`);
      if (activePanel) {
        activePanel.classList.add('active');
      }
    });
  });

  // All copyable elements (param-source and trace-copyable)
  const copyableElements = elements.detailContent.querySelectorAll('.param-source, .trace-copyable');
  copyableElements.forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const copyText = el.dataset.copy;
      if (!copyText) return;

      const success = await copyToClipboard(copyText);
      if (success) {
        // Show feedback
        el.classList.add('copied');
        const copyHint = el.querySelector('.copy-hint');
        if (copyHint) {
          const originalHint = copyHint.textContent;
          copyHint.textContent = '✓';
          setTimeout(() => {
            copyHint.textContent = originalHint;
            el.classList.remove('copied');
          }, 1500);
        } else {
          const originalText = el.textContent;
          el.textContent = '✓ 복사됨';
          setTimeout(() => {
            el.textContent = originalText;
            el.classList.remove('copied');
          }, 1500);
        }
      } else {
        console.error('Copy failed');
      }
    });
  });

  // Variable trace toggle buttons
  const traceToggleButtons = elements.detailContent.querySelectorAll('.trace-toggle-btn');
  traceToggleButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const traceId = btn.dataset.traceId;
      if (!traceId) return;

      const tracePanel = document.getElementById(traceId);
      if (tracePanel) {
        const isVisible = tracePanel.style.display !== 'none';
        tracePanel.style.display = isVisible ? 'none' : 'block';
        btn.classList.toggle('active', !isVisible);
        // Update arrow icon
        const icon = btn.querySelector('.trace-expand-icon');
        if (icon) {
          icon.textContent = isVisible ? '▶' : '▼';
        }
      }
    });
  });

  // Param toggle buttons (Optional / Excluded)
  const toggleButtons = elements.detailContent.querySelectorAll('.param-toggle-btn');
  toggleButtons.forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const eventName = btn.dataset.event;
      const paramName = btn.dataset.param;
      const paramType = btn.dataset.type; // 'common', 'event', or 'item'
      const action = btn.dataset.action; // 'optional' or 'excluded'

      // Determine storage key based on param type
      const storageKey = paramType === 'common' ? '_common' :
                         paramType === 'item' ? '_items' : eventName;

      // Get current status from the correct scope
      const currentStatus = currentParamSettings[storageKey]?.[paramName]?.status || null;

      // Toggle: if same status, remove (reset to required); otherwise set new status
      if (currentStatus === action) {
        // Remove status (reset to required)
        await OptionalParamsStorage.removeParamStatus(eventName, paramName, paramType);
        // Update local state
        if (currentParamSettings[storageKey]) {
          delete currentParamSettings[storageKey][paramName];
          if (Object.keys(currentParamSettings[storageKey]).length === 0) {
            delete currentParamSettings[storageKey];
          }
        }
      } else {
        // Set new status
        await OptionalParamsStorage.setParamStatus(eventName, paramName, paramType, action);
        // Update local state
        if (!currentParamSettings[storageKey]) {
          currentParamSettings[storageKey] = {};
        }
        currentParamSettings[storageKey][paramName] = { status: action };
      }

      // Update UI directly without re-rendering (prevents screen jump)
      const paramRow = btn.closest('.param-row');
      if (paramRow) {
        const newStatus = currentStatus === action ? null : action;

        // Update row class
        paramRow.classList.remove('optional', 'excluded');
        if (newStatus) {
          paramRow.classList.add(newStatus);
        }

        // Update status icon
        const statusIcon = paramRow.querySelector('.param-status');
        if (statusIcon) {
          statusIcon.classList.remove('optional', 'excluded', 'missing');
          if (newStatus === 'optional') {
            statusIcon.innerHTML = '?';
            statusIcon.classList.add('optional');
          } else if (newStatus === 'excluded') {
            statusIcon.innerHTML = '-';
            statusIcon.classList.add('excluded');
          } else {
            statusIcon.innerHTML = '&#10007;';
            statusIcon.classList.add('missing');
          }
        }

        // Update value display
        const valueSpan = paramRow.querySelector('.param-value');
        if (valueSpan) {
          if (newStatus === 'optional') {
            valueSpan.innerHTML = '<span class="missing-value optional-value">(선택 수집)</span>';
          } else if (newStatus === 'excluded') {
            valueSpan.innerHTML = '<span class="missing-value excluded-value">(미수집)</span>';
          } else {
            valueSpan.innerHTML = '<span class="missing-value">(미수집)</span>';
          }
        }

        // Update button active states
        const btnsContainer = paramRow.querySelector('.param-toggle-btns');
        if (btnsContainer) {
          btnsContainer.querySelectorAll('.param-toggle-btn').forEach(b => {
            b.classList.remove('active');
            if (b.dataset.action === newStatus) {
              b.classList.add('active');
            }
          });
        }

        // Update tab counts
        updateTabCounts(btn.closest('.schema-tabs-container'));
      }
    });
  });
}

/**
 * Update tab counts after param status change
 */
function updateTabCounts(container) {
  if (!container) return;

  ['common', 'event', 'items'].forEach(tabType => {
    const panel = container.querySelector(`[data-schema-panel="${tabType}"]`);
    const tabBtn = container.querySelector(`[data-schema-tab="${tabType}"]`);
    if (!panel || !tabBtn) return;

    let collected = 0;
    let total = 0;
    let hasErrors = false;

    // Count params in this panel
    panel.querySelectorAll('.param-row').forEach(row => {
      // Skip extra params section
      if (row.closest('.extra-params-section')) return;

      const isPresent = row.classList.contains('present') ||
                       row.querySelector('.param-status.present');
      const isExcluded = row.classList.contains('excluded');
      const isOptional = row.classList.contains('optional');

      if (isExcluded) {
        // Excluded doesn't count towards total
        return;
      }

      total++;
      if (isPresent) {
        collected++;
      } else if (!isOptional) {
        hasErrors = true;
      }
    });

    // Update count display
    const countSpan = tabBtn.querySelector('.tab-count');
    if (countSpan) {
      countSpan.textContent = `${collected}/${total}`;
      countSpan.classList.toggle('has-missing', hasErrors);
    }
  });

  // Also update item entry counts if in items panel
  container.querySelectorAll('.item-entry').forEach(entry => {
    let collected = 0;
    let total = 0;
    let hasErrors = false;

    entry.querySelectorAll('.param-row').forEach(row => {
      const isPresent = row.classList.contains('present') ||
                       row.querySelector('.param-status.present');
      const isExcluded = row.classList.contains('excluded');
      const isOptional = row.classList.contains('optional');

      if (isExcluded) return;

      total++;
      if (isPresent) {
        collected++;
      } else if (!isOptional) {
        hasErrors = true;
      }
    });

    const countSpan = entry.querySelector('.item-count');
    if (countSpan) {
      countSpan.textContent = `${collected}/${total}`;
      countSpan.classList.toggle('has-missing', hasErrors);
    }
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
 * Extract site_name and site_country from captured requests
 * @returns {Object} { siteName, siteCountry }
 */
function extractSiteInfoFromRequests() {
  let siteName = '';
  let siteCountry = '';

  for (const request of requests) {
    if (!request.parsed) continue;

    for (const event of request.parsed.events) {
      if (event.params) {
        // Check for site_name
        if (!siteName && event.params.site_name) {
          siteName = event.params.site_name.value || event.params.site_name;
        }
        // Check for site_country
        if (!siteCountry && event.params.site_country) {
          siteCountry = event.params.site_country.value || event.params.site_country;
        }
        // Stop if both found
        if (siteName && siteCountry) break;
      }
    }
    if (siteName && siteCountry) break;
  }

  return { siteName, siteCountry };
}

/**
 * Export to Excel with event-based sheets (legacy function)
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
    // Extract site info from captured data
    const { siteName, siteCountry } = extractSiteInfoFromRequests();

    // Generate Excel file with current schema
    const blob = generateExcel(requests, currentSchema);
    const filename = generateExcelFilename(siteName, siteCountry);
    downloadExcel(blob, filename);
  } catch (error) {
    console.error('[GA4 Capture] Excel export error:', error);
    alert('Error exporting to Excel: ' + error.message);
  }
}

/**
 * Export to Excel with embedded images
 */
async function exportWithImages() {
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
    // Get all screenshots from IndexedDB
    const screenshots = await getAllScreenshots();
    const screenshotMap = new Map();
    screenshots.forEach(s => screenshotMap.set(s.visitId, s));

    // Export with images
    await exportExcelWithImages(requests, visits, screenshotMap, currentSchema);
  } catch (error) {
    console.error('[GA4 Capture] Excel export with images error:', error);
    alert('Error exporting to Excel: ' + error.message);
  }
}

/**
 * Export as ZIP (Excel + Screenshots folder)
 */
async function exportAsZipFile() {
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
    // Get all screenshots from IndexedDB
    const screenshots = await getAllScreenshots();
    const screenshotMap = new Map();
    screenshots.forEach(s => screenshotMap.set(s.visitId, s));

    // Export as ZIP
    await exportAsZip(requests, visits, screenshotMap, currentSchema);
  } catch (error) {
    console.error('[GA4 Capture] ZIP export error:', error);
    alert('Error exporting to ZIP: ' + error.message);
  }
}

// ===== Item Funnel Tracking Functions =====

/**
 * Setup funnel-related event listeners
 */
function setupFunnelListeners() {
  // Funnel sub-tab buttons
  elements.funnelTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.funnelTab;
      switchFunnelTab(tabId);
    });
  });

  // Funnel settings button
  elements.btnFunnelSettings.addEventListener('click', () => {
    openFunnelSettingsModal();
  });

  // Funnel settings modal close
  elements.funnelSettingsClose.addEventListener('click', () => {
    closeFunnelSettingsModal();
  });

  // Click outside modal to close
  elements.funnelSettingsModal.addEventListener('click', (e) => {
    if (e.target === elements.funnelSettingsModal) {
      closeFunnelSettingsModal();
    }
  });

  // Add step button
  elements.btnAddStep.addEventListener('click', () => {
    addFunnelStep();
    renderFunnelSettingsModal();
  });

  // Reset funnel button
  elements.btnResetFunnel.addEventListener('click', () => {
    resetFunnelConfig();
    renderFunnelSettingsModal();
  });

  // Save funnel button
  elements.btnSaveFunnel.addEventListener('click', () => {
    saveFunnelConfigFromModal();
    closeFunnelSettingsModal();
    renderCurrentFunnelView();
  });

  // Diff item search
  elements.diffItemSearch.addEventListener('input', () => {
    updateDiffItemSelect();
  });

  // Diff item select
  elements.diffItemSelect.addEventListener('change', () => {
    renderFunnelDiffView();
  });
}

/**
 * Switch funnel sub-tabs
 */
function switchFunnelTab(tabId) {
  activeFunnelTab = tabId;

  // Update tab buttons
  elements.funnelTabBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.funnelTab === tabId);
  });

  // Update tab panels
  elements.funnelTabFlow.classList.toggle('active', tabId === 'flow');
  elements.funnelTabItems.classList.toggle('active', tabId === 'items');
  elements.funnelTabDiff.classList.toggle('active', tabId === 'diff');

  // Render the active view
  renderCurrentFunnelView();
}

/**
 * Load funnel config from localStorage
 */
function loadFunnelConfig() {
  const saved = localStorage.getItem('ga4_funnel_config');
  if (saved) {
    try {
      funnelConfig = JSON.parse(saved);
      funnelConfig.source = 'custom';
      console.log('[GA4 Capture] Funnel config loaded from storage');
    } catch (e) {
      console.error('[GA4 Capture] Failed to load funnel config:', e);
      resetFunnelConfig();
    }
  }
}

/**
 * Save funnel config to localStorage
 */
function saveFunnelConfig() {
  localStorage.setItem('ga4_funnel_config', JSON.stringify(funnelConfig));
}

/**
 * Reset funnel config to defaults
 */
function resetFunnelConfig() {
  funnelConfig = {
    name: 'ecommerce',
    steps: JSON.parse(JSON.stringify(DEFAULT_ECOMMERCE_STEPS)),
    source: 'default'
  };
  localStorage.removeItem('ga4_funnel_config');
}

/**
 * Add a new funnel step
 */
function addFunnelStep(eventName = '', order = null) {
  const newStep = {
    id: `step_${Date.now()}`,
    eventName: eventName,
    label: eventName,
    order: order || funnelConfig.steps.length + 1,
    splitBy: null
  };
  funnelConfig.steps.push(newStep);
}

/**
 * Remove a funnel step
 */
function removeFunnelStep(stepId) {
  funnelConfig.steps = funnelConfig.steps.filter(s => s.id !== stepId);
  // Reorder
  funnelConfig.steps.forEach((s, i) => s.order = i + 1);
}

/**
 * Get funnel columns for display (including split columns)
 */
function getFunnelColumns() {
  const columns = [];
  funnelConfig.steps.forEach(step => {
    if (step.splitBy?.enabled && step.splitBy.values?.length > 0) {
      // Split into multiple columns for each value
      step.splitBy.values.forEach(val => {
        columns.push({
          key: val,
          label: val,
          eventName: step.eventName,
          paramName: step.splitBy.paramName,
          paramValue: val
        });
      });
      // Also add a fallback column for events without the split param or with unknown values
      columns.push({
        key: step.eventName,
        label: `${step.eventName} (기타)`,
        eventName: step.eventName,
        paramName: step.splitBy.paramName,
        paramValue: null,  // null means "any other value"
        isFallback: true
      });
    } else {
      // Single column
      columns.push({
        key: step.eventName,
        label: step.label || step.eventName,
        eventName: step.eventName,
        paramName: null,
        paramValue: null
      });
    }
  });
  return columns;
}

/**
 * Get funnel event names
 */
function getFunnelEventNames() {
  return [...new Set(funnelConfig.steps.map(s => s.eventName))];
}

/**
 * Get column key for an event (handles splitBy)
 */
function getColumnKey(eventName, eventParams) {
  const step = funnelConfig.steps.find(s => s.eventName === eventName);
  if (!step) return eventName;

  if (step.splitBy?.enabled && step.splitBy.paramName) {
    // Look for the split parameter value
    // eventParams structure: { paramName: { value: '...', type: '...' } }
    const paramData = eventParams?.[step.splitBy.paramName];
    const paramValue = paramData?.value !== undefined ? paramData.value : paramData;

    console.log(`[GA4 Capture] getColumnKey: event=${eventName}, paramName=${step.splitBy.paramName}, paramValue=${paramValue}, allowedValues=${step.splitBy.values.join(',')}`);

    if (paramValue && step.splitBy.values.includes(paramValue)) {
      return paramValue;
    }
    // If splitBy is enabled but value not in list, return eventName (will match fallback column)
  }
  return eventName;
}

/**
 * Collect parameter values from event for suggestions
 */
function collectParamValuesFromEvent(eventName, eventParams) {
  if (!eventName || !eventParams) return;

  // Initialize storage for this event if needed
  if (!collectedParamValues[eventName]) {
    collectedParamValues[eventName] = {};
  }

  // Collect all parameter values
  for (const [paramName, paramData] of Object.entries(eventParams)) {
    const value = paramData?.value !== undefined ? paramData.value : paramData;
    if (value === undefined || value === null || value === '') continue;

    if (!collectedParamValues[eventName][paramName]) {
      collectedParamValues[eventName][paramName] = new Set();
    }
    collectedParamValues[eventName][paramName].add(String(value));
  }
}

/**
 * Get collected values for a specific event and parameter
 */
function getCollectedParamValues(eventName, paramName) {
  const eventData = collectedParamValues[eventName];
  if (!eventData || !eventData[paramName]) return [];
  return Array.from(eventData[paramName]).sort();
}

/**
 * Track items from a request
 */
function trackItemsFromRequest(request) {
  if (!request.parsed) return;

  const parsed = request.parsed;
  const products = parsed.products || {};
  const funnelEvents = getFunnelEventNames();

  // Process each event in the request
  parsed.events.forEach(event => {
    // Collect parameter values for suggestions (for all ecommerce events)
    if (ECOMMERCE_EVENTS.includes(event.name)) {
      collectParamValuesFromEvent(event.name, event.params);
    }

    // Only track funnel events
    if (!funnelEvents.includes(event.name)) return;
    // Only track events with products
    if (Object.keys(products).length === 0) return;

    const columnKey = getColumnKey(event.name, event.params);

    // Track each product
    Object.values(products).forEach(product => {
      const itemId = product.ID || product.id;
      if (!itemId) return;

      // Initialize item if not exists
      if (!itemTracker.items[itemId]) {
        itemTracker.items[itemId] = {
          firstSeen: Date.now(),
          itemName: product.Name || product.nm || '',
          events: []
        };
      }

      // Add event to item
      itemTracker.items[itemId].events.push({
        eventName: event.name,
        columnKey: columnKey,
        eventAction: event.params?.event_action?.value || event.params?.event_action || '',
        pageLocation: parsed.common.dl || '',
        timestamp: Date.parse(request.timestamp) || Date.now(),
        itemData: { ...product }
      });
    });

    // Track in global events list
    itemTracker.events.push({
      eventName: event.name,
      columnKey: columnKey,
      timestamp: Date.parse(request.timestamp) || Date.now(),
      products: { ...products }
    });
  });

  // Update stats
  updateFunnelStats();
}

/**
 * Clear item tracker
 */
function clearItemTracker() {
  itemTracker.items = {};
  itemTracker.events = [];
  itemTracker.clientId = '';
  itemTracker.sessionId = '';
  // Clear collected param values
  for (const key in collectedParamValues) {
    delete collectedParamValues[key];
  }
  updateFunnelStats();
}

/**
 * Update funnel stats display
 */
function updateFunnelStats() {
  const itemCount = Object.keys(itemTracker.items).length;
  const eventCount = itemTracker.events.length;
  elements.funnelStats.textContent = `아이템: ${itemCount}개 | 이벤트: ${eventCount}건`;
}

/**
 * Render current funnel view
 */
function renderCurrentFunnelView() {
  updateFunnelStats();
  updateDiffItemSelect();

  switch (activeFunnelTab) {
    case 'flow':
      renderFunnelFlowView();
      break;
    case 'items':
      renderFunnelItemsView();
      break;
    case 'diff':
      renderFunnelDiffView();
      break;
  }
}

/**
 * Render funnel flow view (matrix)
 */
function renderFunnelFlowView() {
  const items = Object.entries(itemTracker.items);

  if (items.length === 0) {
    elements.funnelFlowEmpty.style.display = 'block';
    elements.funnelFlowContent.style.display = 'none';
    return;
  }

  elements.funnelFlowEmpty.style.display = 'none';
  elements.funnelFlowContent.style.display = 'block';

  const columns = getFunnelColumns();

  // Render header
  let headerHTML = '<tr><th class="col-item-id">Item ID</th><th class="col-item-name">Item Name</th>';
  columns.forEach(col => {
    headerHTML += `<th>${col.label}</th>`;
  });
  headerHTML += '</tr>';
  elements.funnelMatrixHead.innerHTML = headerHTML;

  // Render body
  let bodyHTML = '';
  items.forEach(([itemId, item]) => {
    bodyHTML += `<tr>
      <td class="col-item-id" title="${itemId}">${itemId}</td>
      <td class="col-item-name" title="${item.itemName}">${item.itemName || '-'}</td>`;

    columns.forEach(col => {
      // Count events matching this column
      const matchingEvents = item.events.filter(e => e.columnKey === col.key);
      const count = matchingEvents.length;

      if (count > 0) {
        if (count > 1) {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span> <span class="funnel-cell-count">(${count})</span></td>`;
        } else {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span></td>`;
        }
      } else {
        bodyHTML += `<td><span class="funnel-cell-empty">-</span></td>`;
      }
    });

    bodyHTML += '</tr>';
  });
  elements.funnelMatrixBody.innerHTML = bodyHTML;
}

/**
 * Render funnel items view (cards)
 */
function renderFunnelItemsView() {
  const items = Object.entries(itemTracker.items);

  if (items.length === 0) {
    elements.funnelItemsEmpty.style.display = 'block';
    elements.funnelItemsContent.style.display = 'none';
    return;
  }

  elements.funnelItemsEmpty.style.display = 'none';
  elements.funnelItemsContent.style.display = 'block';

  let html = '';
  items.forEach(([itemId, item]) => {
    // Sort events by timestamp
    const sortedEvents = [...item.events].sort((a, b) => a.timestamp - b.timestamp);

    html += `
      <div class="funnel-item-card">
        <div class="funnel-item-card-header">
          <div class="funnel-item-card-title">
            <span class="funnel-item-id">${itemId}</span>
            <span class="funnel-item-name">${item.itemName || ''}</span>
          </div>
          <span class="funnel-item-event-count">${sortedEvents.length}건의 이벤트</span>
        </div>
        <div class="funnel-item-card-body">
          <div class="funnel-event-timeline">
            ${sortedEvents.map(event => {
              const time = new Date(event.timestamp).toLocaleTimeString();
              let pagePath = event.pageLocation;
              try {
                pagePath = new URL(event.pageLocation).pathname;
              } catch (e) {}

              const params = [];
              if (event.itemData.Price) params.push(`price=${event.itemData.Price}`);
              if (event.itemData.Quantity) params.push(`qty=${event.itemData.Quantity}`);

              return `
                <div class="funnel-event-item">
                  <span class="funnel-event-time">${time}</span>
                  <span class="funnel-event-name">[${event.eventName}]</span>
                  <span class="funnel-event-page">${pagePath}</span>
                  ${params.length > 0 ? `<span class="funnel-event-params">${params.join(', ')}</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  });

  elements.funnelItemsContent.innerHTML = html;
}

/**
 * Update diff item select dropdown
 */
function updateDiffItemSelect() {
  // Save current selection
  const currentSelection = elements.diffItemSelect.value;

  // Get search filter
  const searchText = (elements.diffItemSearch.value || '').toLowerCase().trim();

  const items = Object.entries(itemTracker.items);

  // Filter items by search text
  const filteredItems = items.filter(([itemId, item]) => {
    if (!searchText) return true;
    const itemIdLower = itemId.toLowerCase();
    const itemNameLower = (item.itemName || '').toLowerCase();
    return itemIdLower.includes(searchText) || itemNameLower.includes(searchText);
  });

  let optionsHTML = `<option value="">-- 아이템을 선택하세요 (${filteredItems.length}/${items.length}) --</option>`;

  filteredItems.forEach(([itemId, item]) => {
    // Check for inconsistencies
    const hasInconsistency = checkItemInconsistency(item);
    const inconsistencyLabel = hasInconsistency ? '(불일치) ' : '';
    const eventCountLabel = `[${item.events.length}건]`;

    optionsHTML += `<option value="${itemId}" ${hasInconsistency ? 'class="has-inconsistency"' : ''}>
      ${inconsistencyLabel}${itemId} ${item.itemName ? `(${item.itemName})` : ''} ${eventCountLabel}
    </option>`;
  });

  elements.diffItemSelect.innerHTML = optionsHTML;

  // Restore selection if the item still exists and is in filtered list
  if (currentSelection && itemTracker.items[currentSelection]) {
    const isInFiltered = filteredItems.some(([id]) => id === currentSelection);
    if (isInFiltered) {
      elements.diffItemSelect.value = currentSelection;
    }
  }
}

/**
 * Get compare fields from schema or use defaults
 * Returns { fields: [...], source: 'schema' | 'default' }
 */
function getCompareFieldsFromSchema() {
  // Map schema property names to PR field names (GA4 parser uses these keys)
  const schemaToKeyMap = {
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
    'index': 'Position',
    'discount': 'Discount',
    'affiliation': 'Affiliation',
    'item_list_name': 'List Name',
    'item_list_id': 'List ID',
    // Additional mappings for direct field names
    'id': 'ID',
    'name': 'Name',
    'brand': 'Brand',
    'category': 'Category',
    'variant': 'Variant'
  };

  // Default fields if no schema
  const defaultFields = [
    { key: 'ID', label: 'item_id' },
    { key: 'Name', label: 'item_name' },
    { key: 'Brand', label: 'item_brand' },
    { key: 'Category', label: 'item_category' },
    { key: 'Price', label: 'price' },
    { key: 'Quantity', label: 'quantity' },
    { key: 'Variant', label: 'item_variant' }
  ];

  // If no schema, return defaults
  if (!currentSchema || !currentSchema.events) {
    console.log('[GA4 Capture] No schema loaded, using default item fields');
    return { fields: defaultFields, source: 'default' };
  }

  // Collect all unique item properties from schema events
  const schemaItemProps = new Set();
  currentSchema.events.forEach(event => {
    if (event.itemsSchema && Array.isArray(event.itemsSchema) && event.itemsSchema.length > 0) {
      event.itemsSchema.forEach(prop => {
        // Normalize property name (handle both 'item_id' and 'id' formats)
        const normalizedProp = prop.toLowerCase().trim();
        schemaItemProps.add(normalizedProp);
      });
    }
  });

  console.log('[GA4 Capture] Schema item properties found:', [...schemaItemProps]);

  // If no item properties in schema, return defaults
  if (schemaItemProps.size === 0) {
    console.log('[GA4 Capture] No item properties in schema, using default fields');
    return { fields: defaultFields, source: 'default' };
  }

  // Convert schema properties to compare fields
  const fields = [];
  schemaItemProps.forEach(prop => {
    const key = schemaToKeyMap[prop] || prop;
    fields.push({ key: key, label: prop });
  });

  // Sort fields in a logical order (item_id first, then name, etc.)
  const orderPriority = ['item_id', 'id', 'item_name', 'name', 'item_brand', 'brand', 'item_category', 'category', 'price', 'quantity'];
  fields.sort((a, b) => {
    const aIdx = orderPriority.indexOf(a.label);
    const bIdx = orderPriority.indexOf(b.label);
    if (aIdx === -1 && bIdx === -1) return a.label.localeCompare(b.label);
    if (aIdx === -1) return 1;
    if (bIdx === -1) return -1;
    return aIdx - bIdx;
  });

  console.log('[GA4 Capture] Using schema item fields:', fields.map(f => f.label));
  return { fields, source: 'schema' };
}

/**
 * Sort events by funnel order (not by timestamp)
 * Events are ordered according to ECOMMERCE_EVENTS or funnelConfig.steps
 */
function sortEventsByFunnelOrder(events) {
  // Get the order from funnelConfig.steps
  const stepOrder = {};
  funnelConfig.steps.forEach((step, idx) => {
    stepOrder[step.eventName] = idx;
  });

  // Also include ECOMMERCE_EVENTS for fallback
  ECOMMERCE_EVENTS.forEach((eventName, idx) => {
    if (stepOrder[eventName] === undefined) {
      stepOrder[eventName] = 100 + idx; // Put after configured steps
    }
  });

  return [...events].sort((a, b) => {
    const orderA = stepOrder[a.eventName] !== undefined ? stepOrder[a.eventName] : 999;
    const orderB = stepOrder[b.eventName] !== undefined ? stepOrder[b.eventName] : 999;

    // If same event type, sort by timestamp
    if (orderA === orderB) {
      return a.timestamp - b.timestamp;
    }
    return orderA - orderB;
  });
}

/**
 * Check if item has any parameter inconsistencies
 * Uses schema-based fields for comparison
 */
function checkItemInconsistency(item) {
  if (item.events.length < 2) return false;

  const { fields: compareFields } = getCompareFieldsFromSchema();
  const sortedEvents = sortEventsByFunnelOrder(item.events);
  const firstEvent = sortedEvents[0].itemData;

  for (const event of sortedEvents.slice(1)) {
    for (const field of compareFields) {
      const firstVal = firstEvent[field.key];
      const currVal = event.itemData[field.key];

      // Only compare if both have values
      if (firstVal !== undefined && currVal !== undefined && firstVal !== currVal) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Render funnel diff view (consistency check)
 */
function renderFunnelDiffView() {
  const selectedItemId = elements.diffItemSelect.value;

  if (!selectedItemId || !itemTracker.items[selectedItemId]) {
    elements.funnelDiffEmpty.style.display = 'block';
    elements.funnelDiffContent.style.display = 'none';
    return;
  }

  elements.funnelDiffEmpty.style.display = 'none';
  elements.funnelDiffContent.style.display = 'block';

  const item = itemTracker.items[selectedItemId];

  // Sort events by funnel order (not by timestamp)
  const sortedEvents = sortEventsByFunnelOrder(item.events);

  // Get compare fields from schema
  const { fields: compareFields, source: fieldSource } = getCompareFieldsFromSchema();

  // Check for inconsistencies
  const hasInconsistency = checkItemInconsistency(item);
  const statusClass = hasInconsistency ? 'inconsistent' : 'consistent';
  const statusText = hasInconsistency ? '불일치 발견' : '일관성 확인됨';

  // Schema info text
  const schemaInfo = fieldSource === 'schema'
    ? `(스키마: ${currentSchema.containerName}, ${compareFields.length}개 필드)`
    : '(기본 필드 사용 - 스키마에 items 정의 없음)';

  let html = `
    <div class="funnel-diff-card">
      <div class="funnel-diff-card-header">
        <div class="funnel-diff-title">
          <span class="funnel-item-id">${selectedItemId}</span>
          <span class="funnel-item-name">${item.itemName || ''}</span>
          <span class="funnel-diff-schema-info">${schemaInfo}</span>
        </div>
        <span class="funnel-diff-status ${statusClass}">${hasInconsistency ? '&#9888; ' : '&#10003; '}${statusText}</span>
      </div>
      <table class="funnel-diff-table">
        <thead>
          <tr>
            <th class="param-col">파라미터</th>
            ${sortedEvents.map(event => {
              let pagePath = event.pageLocation;
              try {
                pagePath = new URL(event.pageLocation).pathname;
              } catch (e) {}
              return `
                <th class="event-header-cell">
                  <span class="event-name-label">${event.eventName}</span>
                  <span class="event-page-label">${pagePath}</span>
                </th>
              `;
            }).join('')}
          </tr>
        </thead>
        <tbody>
          ${compareFields.map(field => {
            // Get all values for this field
            const values = sortedEvents.map(e => e.itemData[field.key]);
            // Check if all non-empty values are the same
            const nonEmptyValues = values.filter(v => v !== undefined && v !== '');
            const uniqueValues = [...new Set(nonEmptyValues)];
            const isInconsistent = uniqueValues.length > 1;

            return `
              <tr>
                <td class="param-col">${field.label}</td>
                ${values.map((val, idx) => {
                  if (val === undefined || val === '') {
                    return `<td class="event-col"><span class="diff-value missing">(미수집)</span></td>`;
                  }
                  const isMismatch = isInconsistent && idx > 0 && val !== values[0];
                  return `<td class="event-col"><span class="diff-value ${isMismatch ? 'mismatch' : 'match'}">${val}</span></td>`;
                }).join('')}
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  elements.funnelDiffContent.innerHTML = html;
}

/**
 * Open funnel settings modal
 */
function openFunnelSettingsModal() {
  renderFunnelSettingsModal();
  elements.funnelSettingsModal.classList.add('visible');
}

/**
 * Close funnel settings modal
 */
function closeFunnelSettingsModal() {
  elements.funnelSettingsModal.classList.remove('visible');
}

/**
 * Render funnel settings modal content
 */
function renderFunnelSettingsModal() {
  let html = '';

  funnelConfig.steps.forEach((step, index) => {
    const splitEnabled = step.splitBy?.enabled || false;
    const splitParamName = step.splitBy?.paramName || 'event_action';
    const splitValues = step.splitBy?.values || [];

    // Get suggested values from collected data
    const suggestedValues = getCollectedParamValues(step.eventName, splitParamName)
      .filter(v => !splitValues.includes(v)); // Exclude already added values

    html += `
      <div class="funnel-step-item" data-step-id="${step.id}" data-event-name="${step.eventName}">
        <div class="step-drag-handle">&#8942;&#8942;</div>
        <div class="step-main">
          <input type="text" class="step-event-name" value="${step.eventName}" placeholder="이벤트 이름">
          <label class="step-split-toggle">
            <input type="checkbox" class="step-split-enabled" ${splitEnabled ? 'checked' : ''}>
            <span>파라미터로 구분</span>
          </label>
          <div class="step-split-config ${splitEnabled ? 'visible' : ''}">
            <input type="text" class="step-param-name" value="${splitParamName}" placeholder="파라미터 이름">
            <div class="step-values">
              ${splitValues.map(val => `
                <span class="step-value-tag">${val} <button class="btn-remove-value" data-value="${val}">&times;</button></span>
              `).join('')}
              <input type="text" class="step-add-value" placeholder="값 추가 (Enter)">
            </div>
            ${suggestedValues.length > 0 ? `
              <div class="step-suggestions">
                <span class="suggestions-label">수집된 값:</span>
                ${suggestedValues.map(val => `
                  <button class="btn-suggestion" data-value="${val}" title="클릭하여 추가">${val}</button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </div>
        <button class="btn-remove-step" data-step-id="${step.id}">&#128465;</button>
      </div>
    `;
  });

  elements.funnelStepsList.innerHTML = html;

  // Setup event listeners for modal elements
  setupFunnelSettingsModalListeners();
}

/**
 * Setup event listeners for funnel settings modal
 */
function setupFunnelSettingsModalListeners() {
  // Remove step buttons
  elements.funnelStepsList.querySelectorAll('.btn-remove-step').forEach(btn => {
    btn.addEventListener('click', () => {
      const stepId = btn.dataset.stepId;
      removeFunnelStep(stepId);
      renderFunnelSettingsModal();
    });
  });

  // Split toggle checkboxes
  elements.funnelStepsList.querySelectorAll('.step-split-enabled').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      const stepItem = e.target.closest('.funnel-step-item');
      const configDiv = stepItem.querySelector('.step-split-config');
      configDiv.classList.toggle('visible', e.target.checked);
    });
  });

  // Remove value buttons
  elements.funnelStepsList.querySelectorAll('.btn-remove-value').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const stepItem = e.target.closest('.funnel-step-item');
      const stepId = stepItem.dataset.stepId;
      const value = btn.dataset.value;

      const step = funnelConfig.steps.find(s => s.id === stepId);
      if (step && step.splitBy) {
        step.splitBy.values = step.splitBy.values.filter(v => v !== value);
      }
      renderFunnelSettingsModal();
    });
  });

  // Add value inputs (Enter key)
  elements.funnelStepsList.querySelectorAll('.step-add-value').forEach(input => {
    input.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && input.value.trim()) {
        const stepItem = e.target.closest('.funnel-step-item');
        const stepId = stepItem.dataset.stepId;
        const value = input.value.trim();

        const step = funnelConfig.steps.find(s => s.id === stepId);
        if (step) {
          if (!step.splitBy) {
            step.splitBy = { enabled: true, paramName: 'event_action', values: [] };
          }
          if (!step.splitBy.values.includes(value)) {
            step.splitBy.values.push(value);
          }
        }
        renderFunnelSettingsModal();
      }
    });
  });

  // Suggestion buttons - click to add value
  elements.funnelStepsList.querySelectorAll('.btn-suggestion').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const stepItem = e.target.closest('.funnel-step-item');
      const stepId = stepItem.dataset.stepId;
      const value = btn.dataset.value;

      const step = funnelConfig.steps.find(s => s.id === stepId);
      if (step) {
        if (!step.splitBy) {
          const paramNameInput = stepItem.querySelector('.step-param-name');
          step.splitBy = { enabled: true, paramName: paramNameInput?.value || 'event_action', values: [] };
        }
        if (!step.splitBy.values.includes(value)) {
          step.splitBy.values.push(value);
        }
      }
      renderFunnelSettingsModal();
    });
  });

  // Update suggestions when param name changes
  elements.funnelStepsList.querySelectorAll('.step-param-name').forEach(input => {
    input.addEventListener('change', (e) => {
      const stepItem = e.target.closest('.funnel-step-item');
      const stepId = stepItem.dataset.stepId;
      const paramName = input.value.trim();

      const step = funnelConfig.steps.find(s => s.id === stepId);
      if (step && step.splitBy) {
        step.splitBy.paramName = paramName;
      }
      renderFunnelSettingsModal();
    });
  });
}

/**
 * Save funnel config from modal inputs
 */
function saveFunnelConfigFromModal() {
  const stepItems = elements.funnelStepsList.querySelectorAll('.funnel-step-item');

  const newSteps = [];
  stepItems.forEach((item, index) => {
    const stepId = item.dataset.stepId;
    const eventName = item.querySelector('.step-event-name').value.trim();
    const splitEnabled = item.querySelector('.step-split-enabled').checked;
    const paramName = item.querySelector('.step-param-name').value.trim() || 'event_action';

    // Get values from tags
    const values = [];
    item.querySelectorAll('.step-value-tag').forEach(tag => {
      const removeBtn = tag.querySelector('.btn-remove-value');
      if (removeBtn) {
        values.push(removeBtn.dataset.value);
      }
    });

    if (eventName) {
      newSteps.push({
        id: stepId,
        eventName: eventName,
        label: eventName,
        order: index + 1,
        splitBy: splitEnabled ? {
          enabled: true,
          paramName: paramName,
          values: values
        } : null
      });
    }
  });

  funnelConfig.steps = newSteps;
  funnelConfig.source = 'custom';
  saveFunnelConfig();
}

/**
 * Generate funnel from GTM schema
 */
function generateFunnelFromSchema() {
  if (!currentSchema || !currentSchema.events) return;

  const ecommerceEvents = currentSchema.events
    .filter(e => ECOMMERCE_EVENTS.includes(e.eventName))
    .sort((a, b) => {
      const orderA = ECOMMERCE_EVENTS.indexOf(a.eventName);
      const orderB = ECOMMERCE_EVENTS.indexOf(b.eventName);
      return orderA - orderB;
    });

  if (ecommerceEvents.length > 0) {
    funnelConfig.steps = ecommerceEvents.map((e, idx) => ({
      id: `step_${idx + 1}`,
      eventName: e.eventName,
      label: e.eventName,
      order: idx + 1,
      splitBy: null
    }));
    funnelConfig.source = 'gtm_schema';
    saveFunnelConfig();
    renderCurrentFunnelView();
  }
}

// ===== Screen Recording Functions =====

/**
 * Setup recording-related event listeners
 */
function setupRecordingListeners() {
  // Record Start button
  if (elements.btnRecordStart) {
    elements.btnRecordStart.addEventListener('click', () => {
      if (!recordingState.isRecording) {
        startRecording();
      }
    });
  }

  // Record Stop button
  if (elements.btnRecordStop) {
    elements.btnRecordStop.addEventListener('click', () => {
      if (recordingState.isRecording) {
        stopRecording();
      }
    });
  }

  // Recording list button
  if (elements.btnRecordingList) {
    elements.btnRecordingList.addEventListener('click', showRecordingListModal);
  }

  // QA Modal close
  if (elements.qaModalClose) {
    elements.qaModalClose.addEventListener('click', closeQAModal);
  }

  // QA Modal buttons
  if (elements.btnQaCancel) {
    elements.btnQaCancel.addEventListener('click', closeQAModal);
  }

  if (elements.btnQaSave) {
    elements.btnQaSave.addEventListener('click', saveQAReport);
  }

  if (elements.btnQaExport) {
    elements.btnQaExport.addEventListener('click', exportQAReport);
  }

  // QA Event dropdown change - sync with table accordion
  if (elements.qaEventName) {
    elements.qaEventName.addEventListener('change', (e) => {
      const index = parseInt(e.target.value, 10);
      if (!isNaN(index) && index >= 0) {
        selectEventByIndex(index);
      }
    });
  }

  // Recording List Modal close
  if (elements.recordingListClose) {
    elements.recordingListClose.addEventListener('click', closeRecordingListModal);
  }

  // Select all checkbox
  if (elements.recordingSelectAll) {
    elements.recordingSelectAll.addEventListener('change', (e) => {
      toggleSelectAll(e.target.checked);
    });
  }

  // Export selected button
  if (elements.btnExportSelected) {
    elements.btnExportSelected.addEventListener('click', exportSelectedRecordings);
  }

  if (elements.btnClearAllRecordings) {
    elements.btnClearAllRecordings.addEventListener('click', confirmClearAllRecordings);
  }

  // Video Player Modal close
  if (elements.videoPlayerClose) {
    elements.videoPlayerClose.addEventListener('click', closeVideoPlayerModal);
  }

  if (elements.btnVideoEdit) {
    elements.btnVideoEdit.addEventListener('click', editCurrentRecording);
  }

  if (elements.btnVideoExport) {
    elements.btnVideoExport.addEventListener('click', exportCurrentRecording);
  }

  // Close modals on background click
  [elements.qaReportModal, elements.recordingListModal, elements.videoPlayerModal].forEach(modal => {
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('visible');
          // Stop video when closing video player
          if (modal === elements.videoPlayerModal && elements.videoPlayerVideo) {
            elements.videoPlayerVideo.pause();
            elements.videoPlayerVideo.src = '';
          }
        }
      });
    }
  });
}

/**
 * Check Chrome version for tabCapture support
 */
function checkChromeVersion() {
  const match = navigator.userAgent.match(/Chrome\/(\d+)/);
  return match ? parseInt(match[1]) : 0;
}

/**
 * Start recording the current tab using desktopCapture API
 * Opens a helper tab to handle the recording (bypasses DevTools context limitations)
 */
async function startRecording() {
  // Chrome version check
  const chromeVersion = checkChromeVersion();
  if (chromeVersion < 116) {
    showToast('녹화 기능은 Chrome 116 이상에서 지원됩니다.', 'error');
    return;
  }

  try {
    // Get the inspected tab ID from devtools
    const inspectedTabId = window.GA4Capture?.inspectedTabId;

    if (!inspectedTabId) {
      throw new Error('검사 중인 탭 ID를 가져올 수 없습니다. 페이지를 새로고침 후 다시 시도해 주세요.');
    }

    // Check if the inspected tab is a capturable page
    const tabInfo = await new Promise((resolve) => {
      chrome.tabs.get(inspectedTabId, (tab) => {
        resolve(tab);
      });
    });

    // Check for restricted URLs
    if (tabInfo?.url) {
      const url = tabInfo.url;
      if (url.startsWith('chrome://') ||
          url.startsWith('chrome-extension://') ||
          url.startsWith('devtools://') ||
          url.startsWith('edge://') ||
          url.startsWith('about:') ||
          url.includes('chrome.google.com/webstore')) {
        throw new Error('이 페이지는 녹화할 수 없습니다. 일반 웹 페이지에서 시도해 주세요.');
      }
    }

    // Clear any previous recording result
    await chrome.storage.local.remove('ga4_recording_result');

    // Clean up any existing listeners from previous recordings
    if (recordingState.storageListener) {
      chrome.storage.onChanged.removeListener(recordingState.storageListener);
      recordingState.storageListener = null;
    }
    if (recordingState.tabRemovedListener) {
      chrome.tabs.onRemoved.removeListener(recordingState.tabRemovedListener);
      recordingState.tabRemovedListener = null;
    }

    // Initialize recording state for event capture
    recordingState.startTime = Date.now();
    recordingState.capturedEvents = [];
    recordingState.isRecording = true;
    recordingState.recordingTabId = null;
    recordingState.isStopping = false;
    // Generate unique session ID to prevent race conditions between recordings
    recordingState.sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Open recording helper tab
    const recordingTab = await chrome.tabs.create({
      url: chrome.runtime.getURL('recording/recording.html'),
      pinned: true,
      active: true
    });

    recordingState.recordingTabId = recordingTab.id;

    // Wait for recording tab to load and send start message
    const sendStartMessage = () => {
      return new Promise((resolve, reject) => {
        const listener = (tabId, info) => {
          if (tabId === recordingTab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);

            // Small delay to ensure page scripts are loaded
            setTimeout(() => {
              chrome.tabs.sendMessage(recordingTab.id, {
                name: 'startRecording',
                config: {
                  sourceTabId: inspectedTabId,
                  maxDuration: RECORDING_CONFIG.maxDuration
                }
              }, (response) => {
                if (chrome.runtime.lastError) {
                  reject(new Error(chrome.runtime.lastError.message));
                } else {
                  resolve(response);
                }
              });
            }, 300);
          }
        };
        chrome.tabs.onUpdated.addListener(listener);

        // Timeout after 10 seconds
        setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          reject(new Error('녹화 페이지 로드 시간 초과'));
        }, 10000);
      });
    };

    await sendStartMessage();

    // Update UI
    updateRecordButton(true);
    showToast('화면 선택 창에서 녹화할 탭을 선택하세요.');

    // Clear any previous recording state
    await chrome.storage.local.remove(['ga4_recording_started', 'ga4_recording_result']);

    // Listen for recording start and result in storage
    recordingState.storageListener = async (changes, areaName) => {
      if (areaName !== 'local') return;

      // Handle recording actually started (after user selects screen)
      if (changes.ga4_recording_started) {
        const startData = changes.ga4_recording_started.newValue;
        if (startData) {
          // Update start time to actual recording start
          recordingState.startTime = startData.startTime;
          recordingState.capturedEvents = []; // Reset events from actual start

          // Start timer display now
          if (recordingState.durationTimer) {
            clearInterval(recordingState.durationTimer);
          }
          recordingState.durationTimer = setInterval(() => {
            const elapsed = Math.floor((Date.now() - recordingState.startTime) / 1000);
            updateRecordingTimer(elapsed);
          }, 1000);

          showToast('녹화가 시작되었습니다.');
        }
      }

      // Handle recording result
      if (changes.ga4_recording_result) {
        const result = changes.ga4_recording_result.newValue;
        if (result) {
          // Clean up listeners
          if (recordingState.storageListener) {
            chrome.storage.onChanged.removeListener(recordingState.storageListener);
            recordingState.storageListener = null;
          }
          if (recordingState.tabRemovedListener) {
            chrome.tabs.onRemoved.removeListener(recordingState.tabRemovedListener);
            recordingState.tabRemovedListener = null;
          }
          await handleRecordingResult(result);
        }
      }
    };
    chrome.storage.onChanged.addListener(recordingState.storageListener);

    // Also listen for recording tab close
    recordingState.tabRemovedListener = (tabId) => {
      if (tabId === recordingState.recordingTabId) {
        // Capture current session ID in closure to detect if new recording started
        const currentSessionId = recordingState.sessionId;

        // Clean up this listener
        if (recordingState.tabRemovedListener) {
          chrome.tabs.onRemoved.removeListener(recordingState.tabRemovedListener);
          recordingState.tabRemovedListener = null;
        }

        // If we're intentionally stopping, wait for storage result
        // Add delay to allow storage write to complete
        setTimeout(async () => {
          // If session ID changed, a new recording has started - ignore this callback
          if (currentSessionId !== recordingState.sessionId) {
            console.log('[GA4 Capture] Session changed, ignoring old callback');
            return;
          }

          const data = await chrome.storage.local.get('ga4_recording_result');
          if (!data.ga4_recording_result && !recordingState.isStopping) {
            // Recording was cancelled (not intentionally stopped)
            if (recordingState.storageListener) {
              chrome.storage.onChanged.removeListener(recordingState.storageListener);
              recordingState.storageListener = null;
            }
            recordingState.isRecording = false;
            if (recordingState.durationTimer) {
              clearInterval(recordingState.durationTimer);
            }
            updateRecordButton(false);
            showToast('녹화가 취소되었습니다.');
          }
        }, 500); // Wait 500ms for storage write
      }
    };
    chrome.tabs.onRemoved.addListener(recordingState.tabRemovedListener);

  } catch (error) {
    console.error('[GA4 Capture] Failed to start recording:', error);

    // Provide user-friendly error messages
    let userMessage = '녹화를 시작할 수 없습니다.';

    if (error.message?.includes('녹화할 수 없습니다') ||
        error.message?.includes('탭 ID를 가져올 수 없습니다') ||
        error.message?.includes('새로고침') ||
        error.message?.includes('시간 초과')) {
      userMessage = error.message;
    } else if (error.message?.includes('Permission denied')) {
      userMessage = '녹화 권한이 거부되었습니다. 확장 프로그램 권한을 확인해 주세요.';
    } else {
      userMessage = '녹화를 시작할 수 없습니다: ' + error.message;
    }

    showToast(userMessage, 'error');
    recordingState.isRecording = false;
    updateRecordButton(false);
  }
}

/**
 * Handle recording result from storage
 */
async function handleRecordingResult(result) {
  // Cleanup timer
  if (recordingState.durationTimer) {
    clearInterval(recordingState.durationTimer);
  }
  recordingState.isRecording = false;
  updateRecordButton(false);

  // Clear result from storage
  await chrome.storage.local.remove('ga4_recording_result');

  if (!result.success) {
    showToast('녹화 실패: ' + (result.error || '알 수 없는 오류'), 'error');
    return;
  }

  try {
    // Convert base64 back to blob
    const response = await fetch(result.data);
    const blob = await response.blob();
    const duration = result.duration || Math.round((Date.now() - recordingState.startTime) / 1000);

    // Store blob for modal
    recordingState.currentBlob = blob;

    // Auto-save recording and show QA modal (no confirmation dialog)
    await autoSaveRecording(blob, duration);
    showQAReportModal(blob, recordingState.capturedEvents, duration);
  } catch (error) {
    console.error('[GA4 Capture] Failed to process recording:', error);
    showToast('녹화 처리 중 오류가 발생했습니다.', 'error');
  }
}

/**
 * Stop recording
 */
function stopRecording() {
  if (recordingState.isRecording) {
    // Set flag to indicate intentional stop (prevents "cancelled" message)
    recordingState.isStopping = true;

    // If using the new recording tab approach
    if (recordingState.recordingTabId) {
      // Send stop message to recording tab
      chrome.tabs.sendMessage(recordingState.recordingTabId, { name: 'stopRecording' }, () => {
        // Ignore errors if tab was already closed
        if (chrome.runtime.lastError) {
          console.log('Recording tab may have been closed:', chrome.runtime.lastError.message);
        }
      });
    }
    // Legacy approach with mediaRecorder
    else if (recordingState.mediaRecorder) {
      recordingState.mediaRecorder.stop();
    }

    recordingState.isRecording = false;
    updateRecordButton(false);
  }
}

/**
 * Capture events during recording
 */
function captureEventDuringRecording(request) {
  if (!recordingState.isRecording || !request.parsed?.events) return;

  const elapsed = Date.now() - recordingState.startTime;

  request.parsed.events.forEach(event => {
    recordingState.capturedEvents.push({
      timestamp: elapsed,
      eventName: event.name,
      params: event.params,
      url: request.url,
      products: request.parsed.products,
      common: request.parsed.common  // cid, sid, cu, ta, etc.
    });
  });
}

/**
 * Update record button UI - show/hide start/stop buttons
 */
function updateRecordButton(isRecording) {
  if (isRecording) {
    // Hide start button, show stop button
    if (elements.btnRecordStart) elements.btnRecordStart.style.display = 'none';
    if (elements.btnRecordStop) {
      elements.btnRecordStop.style.display = 'flex';
      if (elements.recordTimer) elements.recordTimer.textContent = '0:00';
    }
  } else {
    // Show start button, hide stop button
    if (elements.btnRecordStart) elements.btnRecordStart.style.display = 'flex';
    if (elements.btnRecordStop) elements.btnRecordStop.style.display = 'none';
  }
}

/**
 * Update recording timer display
 */
function updateRecordingTimer(seconds) {
  if (!elements.recordTimer) return;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  elements.recordTimer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
}


/**
 * Auto-save recording to IndexedDB
 */
async function autoSaveRecording(blob, duration) {
  const id = generateRecordingId();
  const recording = {
    id,
    videoBlob: blob,
    createdAt: Date.now(),
    duration,
    capturedEvents: [...recordingState.capturedEvents],
    status: 'saved',
    issue: null,
    environment: {
      url: requests.length > 0 ? requests[requests.length - 1].url : '',
      measurementId: currentSchema?.containerId || '',
      userAgent: navigator.userAgent
    }
  };

  try {
    await saveRecording(recording);
    await updateRecordingListCount();
    console.log('[GA4 Capture] Recording saved:', id);
  } catch (error) {
    console.error('[GA4 Capture] Failed to save recording:', error);
    showToast('녹화 저장에 실패했습니다.', 'error');
  }
}

/**
 * Update recording list count in button
 */
async function updateRecordingListCount() {
  if (!elements.recordingCount) return;

  try {
    const recordings = await getAllRecordings();
    elements.recordingCount.textContent = `(${recordings.length})`;
  } catch (error) {
    console.error('[GA4 Capture] Failed to get recording count:', error);
    elements.recordingCount.textContent = '(0)';
  }
}

/**
 * Show QA Report Modal
 */
function showQAReportModal(blob, capturedEvents, duration) {
  if (!elements.qaReportModal) return;

  // Save modal context for later use
  currentQAContext.capturedEvents = capturedEvents;
  currentQAContext.recordingId = null;  // New recording

  // Set video preview
  if (elements.qaPreviewVideo && blob) {
    const blobUrl = URL.createObjectURL(blob);
    elements.qaPreviewVideo.src = blobUrl;
  }

  // Set duration
  if (elements.qaDuration) {
    elements.qaDuration.textContent = formatDuration(duration || 0);
  }

  // Populate event select dropdown
  populateEventSelect(capturedEvents);

  // Populate events table
  populateEventsTable(capturedEvents);

  // Reset form fields
  if (elements.qaSummary) elements.qaSummary.value = '';
  if (elements.qaCurrentBehavior) elements.qaCurrentBehavior.value = '';
  if (elements.qaExpectedBehavior) elements.qaExpectedBehavior.value = '';
  if (elements.qaVerificationSteps) elements.qaVerificationSteps.value = '';

  // Reset severity to medium
  const mediumRadio = document.querySelector('input[name="qa-severity"][value="medium"]');
  if (mediumRadio) mediumRadio.checked = true;

  // Show modal
  elements.qaReportModal.classList.add('visible');
}

/**
 * Populate event select dropdown with captured events
 * Shows each event with index to distinguish same-named events
 */
function populateEventSelect(capturedEvents) {
  if (!elements.qaEventName) return;

  elements.qaEventName.innerHTML = '<option value="">-- 이벤트 선택 --</option>';

  // Show each event individually with index (not deduplicated by name)
  capturedEvents.forEach((event, index) => {
    const option = document.createElement('option');
    // Store index as value to uniquely identify the event
    option.value = index;
    // Display format: "#1 page_view (0:05)" - index, name, timestamp
    const timeStr = formatTimestamp(event.timestamp);
    option.textContent = `#${index + 1} ${event.eventName} (${timeStr})`;
    elements.qaEventName.appendChild(option);
  });
}

/**
 * Populate events table in QA modal with accordion-style detail expansion
 */
function populateEventsTable(capturedEvents) {
  if (!elements.qaEventsTable) return;

  const tbody = elements.qaEventsTable.querySelector('tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  // Update event count badge
  if (elements.qaEventsCount) {
    elements.qaEventsCount.textContent = `${capturedEvents.length}건`;
  }

  capturedEvents.forEach((event, index) => {
    // Main event row
    const tr = document.createElement('tr');
    tr.dataset.eventIndex = index;
    tr.classList.add('qa-event-row');
    tr.innerHTML = `
      <td><span class="expand-icon">▶</span> ${index + 1}</td>
      <td>${formatTimestamp(event.timestamp)}</td>
      <td>${escapeHtml(event.eventName || 'Unknown')}</td>
      <td title="${escapeHtml(event.url || '')}">${truncateUrl(event.url)}</td>
    `;

    // Detail row (hidden by default)
    const detailTr = document.createElement('tr');
    detailTr.classList.add('qa-event-detail-row');
    detailTr.innerHTML = `
      <td colspan="4">
        <div class="event-detail-content">
          ${generateEventDetailHTML(event, index)}
        </div>
      </td>
    `;

    // Click handler: toggle accordion + sync dropdown
    tr.addEventListener('click', () => {
      toggleEventDetail(tr, detailTr, index);
    });

    tbody.appendChild(tr);
    tbody.appendChild(detailTr);
  });
}

/**
 * Generate HTML for event detail accordion content
 */
function generateEventDetailHTML(event, index) {
  const params = event.params || {};
  const products = event.products || {};
  const productCount = Object.keys(products).length;

  let html = `
    <div class="detail-section">
      <div class="detail-label">URL</div>
      <div class="detail-url">${escapeHtml(event.url || 'N/A')}</div>
    </div>
    <div class="detail-section">
      <div class="detail-label">Parameters (${Object.keys(params).length})</div>
      <div class="detail-params">
  `;

  if (Object.keys(params).length > 0) {
    html += Object.entries(params).map(([key, val]) => {
      const value = typeof val === 'object' ? (val.value || JSON.stringify(val)) : val;
      return `<div class="param-item"><span class="param-key">${escapeHtml(key)}</span>: <span class="param-val">${escapeHtml(String(value))}</span></div>`;
    }).join('');
  } else {
    html += '<span class="no-data">No parameters</span>';
  }

  html += '</div></div>';

  // Items section
  if (productCount > 0) {
    html += `
      <div class="detail-section">
        <div class="detail-label">Items (${productCount})</div>
        <div class="detail-items">
    `;
    html += Object.entries(products).map(([idx, product]) => {
      return `<div class="item-card">
        <div class="item-header">Item ${idx}</div>
        ${Object.entries(product).map(([k, v]) =>
          `<div class="item-prop"><span class="param-key">${escapeHtml(k)}</span>: <span class="param-val">${escapeHtml(String(v))}</span></div>`
        ).join('')}
      </div>`;
    }).join('');
    html += '</div></div>';
  }

  return html;
}

/**
 * Toggle event detail accordion and sync dropdown
 */
function toggleEventDetail(eventRow, detailRow, index) {
  const tbody = elements.qaEventsTable?.querySelector('tbody');
  if (!tbody) return;

  const isExpanded = eventRow.classList.contains('expanded');

  // Close all other expanded rows
  tbody.querySelectorAll('.qa-event-row.expanded').forEach(row => {
    row.classList.remove('expanded');
    row.querySelector('.expand-icon').textContent = '▶';
  });
  tbody.querySelectorAll('.qa-event-detail-row.expanded').forEach(row => {
    row.classList.remove('expanded');
  });

  // Toggle current row
  if (!isExpanded) {
    eventRow.classList.add('expanded');
    eventRow.querySelector('.expand-icon').textContent = '▼';
    detailRow.classList.add('expanded');

    // Sync dropdown selection
    if (elements.qaEventName) {
      elements.qaEventName.value = index;
    }

    // Scroll detail into view
    detailRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

/**
 * Select event by index - syncs dropdown and expands accordion
 */
function selectEventByIndex(index) {
  // Update dropdown selection
  if (elements.qaEventName) {
    elements.qaEventName.value = index;
  }

  // Find and expand the corresponding row
  const tbody = elements.qaEventsTable?.querySelector('tbody');
  if (tbody) {
    const eventRows = tbody.querySelectorAll('.qa-event-row');
    const detailRows = tbody.querySelectorAll('.qa-event-detail-row');

    // Close all expanded
    eventRows.forEach(row => {
      row.classList.remove('expanded');
      const icon = row.querySelector('.expand-icon');
      if (icon) icon.textContent = '▶';
    });
    detailRows.forEach(row => row.classList.remove('expanded'));

    // Expand selected
    if (eventRows[index] && detailRows[index]) {
      eventRows[index].classList.add('expanded');
      const icon = eventRows[index].querySelector('.expand-icon');
      if (icon) icon.textContent = '▼';
      detailRows[index].classList.add('expanded');

      // Scroll into view
      eventRows[index].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

/**
 * Close QA Modal
 */
function closeQAModal() {
  if (!elements.qaReportModal) return;

  // Clear modal context
  currentQAContext.capturedEvents = [];
  currentQAContext.recordingId = null;

  // Revoke video URL
  if (elements.qaPreviewVideo && elements.qaPreviewVideo.src) {
    URL.revokeObjectURL(elements.qaPreviewVideo.src);
    elements.qaPreviewVideo.src = '';
  }

  elements.qaReportModal.classList.remove('visible');
}

/**
 * Save QA Report (metadata only)
 */
async function saveQAReport() {
  const issue = collectQAFormData();
  if (!issue) return;

  try {
    // Get most recent recording
    const recordings = await getAllRecordings();
    if (recordings.length === 0) {
      showToast('저장된 녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    const latestRecording = recordings[0];
    await updateRecording(latestRecording.id, { issue });

    showToast('QA 정보가 저장되었습니다.');
    closeQAModal();
    await updateRecordingListCount();

  } catch (error) {
    console.error('[GA4 Capture] Failed to save QA report:', error);
    showToast('저장에 실패했습니다.', 'error');
  }
}

/**
 * Export QA Report as ZIP
 */
async function exportQAReport() {
  const issue = collectQAFormData();
  if (!issue) return;

  try {
    // Get most recent recording
    const recordings = await getAllRecordings();
    if (recordings.length === 0) {
      showToast('저장된 녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    const latestRecording = recordings[0];

    // Update issue data
    await updateRecording(latestRecording.id, { issue, status: 'exported' });

    // Get updated recording
    const updatedRecording = await getRecording(latestRecording.id);

    // Build report object
    const report = {
      id: updatedRecording.id,
      createdAt: updatedRecording.createdAt,
      duration: updatedRecording.duration,
      videoBlob: updatedRecording.videoBlob,
      issue: updatedRecording.issue,
      capturedEvents: updatedRecording.capturedEvents || [],
      environment: updatedRecording.environment || {}
    };

    // Export as ZIP
    const result = await exportQAReportAsZip(report);

    showToast(`ZIP이 다운로드되었습니다: ${result.filename}`);
    closeQAModal();
    await updateRecordingListCount();

  } catch (error) {
    console.error('[GA4 Capture] Failed to export QA report:', error);
    showToast('Export에 실패했습니다: ' + error.message, 'error');
  }
}

/**
 * Collect QA form data
 */
function collectQAFormData() {
  const eventIndexStr = elements.qaEventName?.value;
  const summary = elements.qaSummary?.value?.trim();
  const currentBehavior = elements.qaCurrentBehavior?.value?.trim();
  const expectedBehavior = elements.qaExpectedBehavior?.value?.trim();
  const verificationSteps = elements.qaVerificationSteps?.value?.trim();
  const severity = document.querySelector('input[name="qa-severity"]:checked')?.value || 'medium';

  // Validate required fields
  if (eventIndexStr === '' || eventIndexStr === undefined) {
    showToast('이벤트를 선택해주세요.', 'warning');
    return null;
  }

  if (!summary) {
    showToast('이슈 요약을 입력해주세요.', 'warning');
    return null;
  }

  // Parse event index and get event name from context's captured events
  const eventIndex = parseInt(eventIndexStr, 10);
  const selectedEvent = currentQAContext.capturedEvents[eventIndex];
  const eventName = selectedEvent?.eventName || 'Unknown';

  return {
    eventName,
    eventIndex,  // Store index for exact event identification
    summary,
    severity,
    currentBehavior: currentBehavior || '',
    expectedBehavior: expectedBehavior || '',
    verificationSteps: verificationSteps ? verificationSteps.split('\n').filter(s => s.trim()) : []
  };
}

/**
 * Show Recording List Modal
 */
async function showRecordingListModal() {
  if (!elements.recordingListModal) {
    console.error('[GA4 Capture] recordingListModal element not found!');
    return;
  }

  try {
    await renderRecordingList();
    elements.recordingListModal.classList.add('visible');
  } catch (error) {
    console.error('[GA4 Capture] Error showing recording list modal:', error);
  }
}

/**
 * Close Recording List Modal
 */
function closeRecordingListModal() {
  if (!elements.recordingListModal) return;
  elements.recordingListModal.classList.remove('visible');
}

// Selected recordings for batch export
let selectedRecordings = new Set();

/**
 * Update selection UI (count, buttons, etc.)
 */
function updateSelectionUI() {
  const count = selectedRecordings.size;

  // Update selected count
  if (elements.selectedCount) {
    elements.selectedCount.textContent = count;
  }

  // Show/hide footer based on selection
  if (elements.recordingListFooter) {
    elements.recordingListFooter.style.display = count > 0 ? 'flex' : 'none';
  }

  // Enable/disable export button
  if (elements.btnExportSelected) {
    elements.btnExportSelected.disabled = count === 0;
  }

  // Update select all checkbox state
  if (elements.recordingSelectAll) {
    const allCheckboxes = elements.recordingListContent.querySelectorAll('.recording-checkbox input');
    const allChecked = allCheckboxes.length > 0 &&
                       Array.from(allCheckboxes).every(cb => cb.checked);
    const someChecked = Array.from(allCheckboxes).some(cb => cb.checked);

    elements.recordingSelectAll.checked = allChecked;
    elements.recordingSelectAll.indeterminate = someChecked && !allChecked;
  }

  // Update item visual state
  elements.recordingListContent.querySelectorAll('.recording-list-item').forEach(item => {
    const id = item.dataset.id;
    if (selectedRecordings.has(id)) {
      item.classList.add('selected');
    } else {
      item.classList.remove('selected');
    }
  });
}

/**
 * Toggle recording selection
 */
function toggleRecordingSelection(id, checked) {
  if (checked) {
    selectedRecordings.add(id);
  } else {
    selectedRecordings.delete(id);
  }
  updateSelectionUI();
}

/**
 * Select/deselect all recordings
 */
function toggleSelectAll(checked) {
  const checkboxes = elements.recordingListContent.querySelectorAll('.recording-checkbox input');
  checkboxes.forEach(cb => {
    cb.checked = checked;
    const id = cb.dataset.id;
    if (checked) {
      selectedRecordings.add(id);
    } else {
      selectedRecordings.delete(id);
    }
  });
  updateSelectionUI();
}

/**
 * Export selected recordings as combined ZIP
 */
async function exportSelectedRecordings() {
  if (selectedRecordings.size === 0) {
    showToast('선택된 녹화가 없습니다.', 'error');
    return;
  }

  try {
    showToast(`${selectedRecordings.size}개 녹화 내보내기 준비 중...`, 'info');

    // Get all selected recordings from IndexedDB
    const recordings = [];
    for (const id of selectedRecordings) {
      const recording = await getRecording(id);
      if (recording) {
        recordings.push(recording);
      }
    }

    if (recordings.length === 0) {
      showToast('녹화 데이터를 찾을 수 없습니다.', 'error');
      return;
    }

    // Sort by creation time
    recordings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    // Export as combined ZIP
    await exportMultipleRecordingsAsZip(recordings);

    showToast(`${recordings.length}개 녹화가 ZIP으로 내보내기 완료!`, 'success');

    // Clear selection after export
    selectedRecordings.clear();
    updateSelectionUI();
    if (elements.recordingSelectAll) {
      elements.recordingSelectAll.checked = false;
    }
    document.querySelectorAll('.recording-checkbox input').forEach(cb => {
      cb.checked = false;
    });
    document.querySelectorAll('.recording-list-item').forEach(item => {
      item.classList.remove('selected');
    });

  } catch (error) {
    console.error('Export failed:', error);
    showToast(`내보내기 실패: ${error.message}`, 'error');
  }
}

/**
 * Update storage info display
 */
async function updateStorageInfo() {
  try {
    const stats = await getStorageStats();

    if (elements.storageCount) {
      elements.storageCount.textContent = stats.count;
    }
    if (elements.storageUsed) {
      elements.storageUsed.textContent = stats.totalSizeMB;
    }
    if (elements.storageMax) {
      elements.storageMax.textContent = stats.maxStorageMB;
    }
    if (elements.storageBarFill) {
      const percentage = Math.min((stats.totalSizeMB / stats.maxStorageMB) * 100, 100);
      elements.storageBarFill.style.width = `${percentage}%`;

      // Update bar color based on usage
      elements.storageBarFill.classList.remove('warning', 'danger');
      if (percentage >= 90) {
        elements.storageBarFill.classList.add('danger');
      } else if (percentage >= 70) {
        elements.storageBarFill.classList.add('warning');
      }
    }
  } catch (error) {
    console.error('[GA4 Capture] Failed to get storage stats:', error);
  }
}

/**
 * Render recording list
 */
async function renderRecordingList() {
  if (!elements.recordingListContent) return;

  // Reset selection when rendering
  selectedRecordings.clear();

  // Update storage info
  await updateStorageInfo();

  try {
    const recordings = await getAllRecordings();

    if (recordings.length === 0) {
      // Show empty state, hide content and footer
      if (elements.recordingListEmpty) {
        elements.recordingListEmpty.style.display = 'block';
      }
      if (elements.recordingListFooter) {
        elements.recordingListFooter.style.display = 'none';
      }
      elements.recordingListContent.style.display = 'none';
      elements.recordingListContent.innerHTML = '';
      return;
    }

    // Hide empty state, show content
    if (elements.recordingListEmpty) {
      elements.recordingListEmpty.style.display = 'none';
    }
    elements.recordingListContent.style.display = 'block';

    let html = '';
    for (const rec of recordings) {
      const statusClass = rec.status === 'exported' ? 'status-exported' :
                          rec.issue ? 'status-meta' : 'status-video';
      const statusText = rec.status === 'exported' ? 'ZIP 완료' :
                         rec.issue ? '메타 있음' : '영상만';

      html += `
        <div class="recording-list-item" data-id="${rec.id}">
          <div class="recording-checkbox">
            <input type="checkbox" data-id="${rec.id}" title="선택">
          </div>
          <div class="recording-item-content">
            <div class="recording-item-header">
              <span class="recording-item-title">📹 ${new Date(rec.createdAt).toLocaleString('ko-KR')}</span>
              <span class="recording-item-status ${statusClass}">${statusText}</span>
            </div>
            <div class="recording-item-meta">
              ${rec.issue ? `<span class="recording-item-event">🏷️ ${escapeHtml(rec.issue.eventName)}</span>` : ''}
              ${rec.issue?.severity ? `<span class="severity-badge severity-${rec.issue.severity}">${rec.issue.severity}</span>` : ''}
              <span>${formatDuration(rec.duration || 0)}</span>
              <span>${(rec.capturedEvents?.length || 0)}개 이벤트</span>
            </div>
            ${rec.issue?.summary ? `<div class="recording-item-summary">${escapeHtml(rec.issue.summary)}</div>` : ''}
            <div class="recording-item-actions">
              <button class="btn btn-sm btn-play" data-id="${rec.id}" title="재생">▶ 재생</button>
              <button class="btn btn-sm btn-edit" data-id="${rec.id}" title="편집">✏️ 편집</button>
              <button class="btn btn-sm btn-delete" data-id="${rec.id}" title="삭제">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }

    elements.recordingListContent.innerHTML = html;

    // Add checkbox event listeners
    elements.recordingListContent.querySelectorAll('.recording-checkbox input').forEach(cb => {
      cb.addEventListener('change', (e) => {
        e.stopPropagation();
        toggleRecordingSelection(cb.dataset.id, cb.checked);
      });
    });

    // Add click on row to toggle checkbox
    elements.recordingListContent.querySelectorAll('.recording-list-item').forEach(item => {
      item.addEventListener('click', (e) => {
        // Don't toggle if clicking on buttons or checkbox itself
        if (e.target.closest('button') || e.target.closest('.recording-checkbox')) return;
        const cb = item.querySelector('.recording-checkbox input');
        if (cb) {
          cb.checked = !cb.checked;
          toggleRecordingSelection(item.dataset.id, cb.checked);
        }
      });
    });

    // Add button event listeners
    elements.recordingListContent.querySelectorAll('.btn-play').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        playRecording(btn.dataset.id);
      });
    });

    elements.recordingListContent.querySelectorAll('.btn-edit').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        editRecording(btn.dataset.id);
      });
    });

    elements.recordingListContent.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeleteRecording(btn.dataset.id);
      });
    });

    // Reset select all checkbox
    if (elements.recordingSelectAll) {
      elements.recordingSelectAll.checked = false;
      elements.recordingSelectAll.indeterminate = false;
    }

    updateSelectionUI();

  } catch (error) {
    console.error('[GA4 Capture] Failed to render recording list:', error);
    // Show error in content area
    if (elements.recordingListEmpty) {
      elements.recordingListEmpty.style.display = 'none';
    }
    if (elements.recordingListFooter) {
      elements.recordingListFooter.style.display = 'none';
    }
    elements.recordingListContent.style.display = 'block';
    elements.recordingListContent.innerHTML = `
      <div class="recording-list-error">
        <p>녹화 목록을 불러오는데 실패했습니다.</p>
        <p style="font-size: 12px; color: #999;">${error.message}</p>
      </div>
    `;
  }
}

/**
 * Play recording in video player modal
 */
async function playRecording(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording || !recording.videoBlob) {
      showToast('비디오를 찾을 수 없습니다.', 'error');
      return;
    }

    // Store current recording ID for edit/export
    elements.videoPlayerModal.dataset.recordingId = recordingId;

    // Set video source
    const blobUrl = URL.createObjectURL(recording.videoBlob);
    if (elements.videoPlayerVideo) {
      elements.videoPlayerVideo.src = blobUrl;
    }

    // Set title
    if (elements.videoPlayerTitle) {
      elements.videoPlayerTitle.textContent = new Date(recording.createdAt).toLocaleString('ko-KR');
    }

    // Set meta info
    if (elements.videoPlayerMeta) {
      const issue = recording.issue;
      elements.videoPlayerMeta.innerHTML = issue
        ? `🏷️ ${escapeHtml(issue.eventName)} | <span class="severity-badge severity-${issue.severity}">${issue.severity}</span> | ${escapeHtml(issue.summary || '')}`
        : `📹 ${formatDuration(recording.duration || 0)} | ${(recording.capturedEvents?.length || 0)}개 이벤트`;
    }

    // Show modal
    elements.videoPlayerModal.classList.add('visible');

    // Close recording list modal
    closeRecordingListModal();

  } catch (error) {
    console.error('[GA4 Capture] Failed to play recording:', error);
    showToast('비디오 재생에 실패했습니다.', 'error');
  }
}

/**
 * Close video player modal
 */
function closeVideoPlayerModal() {
  if (!elements.videoPlayerModal) return;

  // Stop and clear video
  if (elements.videoPlayerVideo) {
    elements.videoPlayerVideo.pause();
    if (elements.videoPlayerVideo.src) {
      URL.revokeObjectURL(elements.videoPlayerVideo.src);
    }
    elements.videoPlayerVideo.src = '';
  }

  elements.videoPlayerModal.classList.remove('visible');
}

/**
 * Edit recording from video player
 */
async function editCurrentRecording() {
  const recordingId = elements.videoPlayerModal?.dataset?.recordingId;
  if (!recordingId) return;

  closeVideoPlayerModal();
  await editRecording(recordingId);
}

/**
 * Export recording from video player
 */
async function exportCurrentRecording() {
  const recordingId = elements.videoPlayerModal?.dataset?.recordingId;
  if (!recordingId) return;

  closeVideoPlayerModal();
  await exportRecordingZip(recordingId);
}

/**
 * Edit recording metadata
 */
async function editRecording(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording) {
      showToast('녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    // Store recording ID for save
    elements.qaReportModal.dataset.recordingId = recordingId;

    // Save modal context for collectQAFormData
    currentQAContext.capturedEvents = recording.capturedEvents || [];
    currentQAContext.recordingId = recordingId;

    // Set video preview
    if (elements.qaPreviewVideo && recording.videoBlob) {
      const blobUrl = URL.createObjectURL(recording.videoBlob);
      elements.qaPreviewVideo.src = blobUrl;
    }

    // Set duration
    if (elements.qaDuration) {
      elements.qaDuration.textContent = formatDuration(recording.duration || 0);
    }

    // Populate event select
    populateEventSelect(recording.capturedEvents || []);

    // Populate events table
    populateEventsTable(recording.capturedEvents || []);

    // Fill in existing issue data
    const issue = recording.issue || {};
    // Use eventIndex if available, fallback to finding by eventName for backward compatibility
    if (elements.qaEventName) {
      if (issue.eventIndex !== undefined && issue.eventIndex !== null) {
        elements.qaEventName.value = issue.eventIndex;
      } else if (issue.eventName) {
        // Legacy data: find index by event name
        const capturedEvents = recording.capturedEvents || [];
        const foundIndex = capturedEvents.findIndex(e => e.eventName === issue.eventName);
        elements.qaEventName.value = foundIndex >= 0 ? foundIndex : '';
      }
    }
    if (elements.qaSummary) elements.qaSummary.value = issue.summary || '';
    if (elements.qaCurrentBehavior) elements.qaCurrentBehavior.value = issue.currentBehavior || '';
    if (elements.qaExpectedBehavior) elements.qaExpectedBehavior.value = issue.expectedBehavior || '';
    if (elements.qaVerificationSteps) {
      elements.qaVerificationSteps.value = (issue.verificationSteps || []).join('\n');
    }

    // Set severity
    const severityRadio = document.querySelector(`input[name="qa-severity"][value="${issue.severity || 'medium'}"]`);
    if (severityRadio) severityRadio.checked = true;

    // Close list modal and show QA modal
    closeRecordingListModal();
    elements.qaReportModal.classList.add('visible');

  } catch (error) {
    console.error('[GA4 Capture] Failed to edit recording:', error);
    showToast('녹화 편집에 실패했습니다.', 'error');
  }
}

/**
 * Export recording as ZIP
 */
async function exportRecordingZip(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording) {
      showToast('녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    // Check if issue data exists
    if (!recording.issue) {
      showToast('먼저 QA 정보를 입력해주세요.', 'warning');
      await editRecording(recordingId);
      return;
    }

    // Update status
    await updateRecording(recordingId, { status: 'exported' });

    // Build report object
    const report = {
      id: recording.id,
      createdAt: recording.createdAt,
      duration: recording.duration,
      videoBlob: recording.videoBlob,
      issue: recording.issue,
      capturedEvents: recording.capturedEvents || [],
      environment: recording.environment || {}
    };

    // Export as ZIP
    const result = await exportQAReportAsZip(report);

    showToast(`ZIP이 다운로드되었습니다: ${result.filename}`);
    await renderRecordingList();

  } catch (error) {
    console.error('[GA4 Capture] Failed to export recording:', error);
    showToast('Export에 실패했습니다: ' + error.message, 'error');
  }
}

/**
 * Confirm delete recording
 */
async function confirmDeleteRecording(recordingId) {
  if (!confirm('이 녹화를 삭제하시겠습니까?')) return;

  try {
    await deleteRecording(recordingId);
    showToast('녹화가 삭제되었습니다.');
    await renderRecordingList();
    await updateRecordingListCount();
  } catch (error) {
    console.error('[GA4 Capture] Failed to delete recording:', error);
    showToast('삭제에 실패했습니다.', 'error');
  }
}

/**
 * Confirm clear all recordings
 */
async function confirmClearAllRecordings() {
  if (!confirm('모든 녹화를 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.')) return;

  try {
    await clearAllRecordings();
    showToast('모든 녹화가 삭제되었습니다.');
    await renderRecordingList();
    await updateRecordingListCount();
  } catch (error) {
    console.error('[GA4 Capture] Failed to clear recordings:', error);
    showToast('삭제에 실패했습니다.', 'error');
  }
}

/**
 * Show toast notification
 */
function showToast(message, type = 'info') {
  if (!elements.toastContainer) {
    // Fallback to console
    console.log(`[Toast ${type}] ${message}`);
    return;
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;

  elements.toastContainer.appendChild(toast);

  // Trigger animation
  setTimeout(() => toast.classList.add('show'), 10);

  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/**
 * Copy text to clipboard with fallback for DevTools panel
 * DevTools panels block all clipboard APIs due to permissions policy
 * Shows a modal with selectable text for manual Ctrl+C
 */
async function copyToClipboard(text) {
  // DevTools panels block navigator.clipboard and execCommand('copy')
  // Skip directly to manual copy modal to avoid console errors
  showCopyModal(text);
  return true;
}

/**
 * Show modal with selectable text for manual copying (Ctrl+C)
 */
function showCopyModal(text) {
  // Remove existing modal if any
  const existing = document.getElementById('copy-helper-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'copy-helper-modal';
  modal.className = 'modal visible';
  modal.innerHTML = `
    <div class="modal-content" style="max-width: 600px;">
      <div class="modal-header">
        <span>📋 복사하기 (Ctrl+C)</span>
        <button class="btn-close" id="copy-modal-close">&times;</button>
      </div>
      <div class="modal-body">
        <p style="margin-bottom: 10px; color: #9cdcfe; font-size: 12px;">
          아래 텍스트가 선택되어 있습니다. <strong>Ctrl+C</strong> (Mac: Cmd+C)를 눌러 복사하세요.
        </p>
        <textarea id="copy-modal-text" readonly style="
          width: 100%;
          height: 200px;
          padding: 10px;
          background: #1e1e1e;
          color: #d4d4d4;
          border: 1px solid #3c3c3c;
          border-radius: 4px;
          font-family: 'Consolas', 'Monaco', monospace;
          font-size: 11px;
          resize: vertical;
        ">${escapeHtml(text)}</textarea>
      </div>
      <div class="modal-footer">
        <button id="copy-modal-done" class="btn btn-primary">완료</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Auto-select text
  const textarea = document.getElementById('copy-modal-text');
  textarea.focus();
  textarea.select();

  // Close handlers
  const closeModal = () => modal.remove();
  document.getElementById('copy-modal-close').addEventListener('click', closeModal);
  document.getElementById('copy-modal-done').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
}

/**
 * Escape HTML special characters
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Truncate URL for display
 */
function truncateUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const path = parsed.pathname + (parsed.search ? '...' : '');
    return path.length > 40 ? path.substring(0, 40) + '...' : path;
  } catch {
    return url.length > 40 ? url.substring(0, 40) + '...' : url;
  }
}

// ===== Variable Code Popup Functions =====

let currentVariableData = null;

/**
 * Show variable code popup modal
 */
function showVariableCodePopup(nodeData) {
  currentVariableData = nodeData;
  const modal = document.getElementById('variable-code-modal');
  const title = document.getElementById('variable-code-title');
  const body = document.getElementById('variable-code-body');

  // Ensure meta exists
  const meta = nodeData.meta || {};

  title.textContent = `{{${nodeData.name}}} - ${nodeData.typeLabel}`;

  // Build popup content
  let content = '';

  // 1. Basic Info
  content += `
    <div class="var-popup-section">
      <div class="var-popup-section-title">📋 기본 정보</div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">변수명:</span>
        <span class="var-popup-value var-popup-copyable" data-copy="{{${nodeData.name}}}">{{${nodeData.name}}} 📋</span>
      </div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">타입:</span>
        <span class="var-popup-value">${nodeData.typeLabel} (${nodeData.type})</span>
      </div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">설명:</span>
        <span class="var-popup-value">${escapeHtml(nodeData.description)}</span>
      </div>
    </div>
  `;

  // 2. Full Code (for JavaScript variables)
  if (meta.fullCode) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">💻 전체 코드</div>
        <pre class="var-popup-code">${escapeHtml(meta.fullCode)}</pre>
      </div>
    `;
  }

  // 3. DataLayer info
  if (meta.dataLayerKey) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">📦 DataLayer 경로</div>
        <div class="var-popup-info-row">
          <span class="var-popup-label">경로:</span>
          <span class="var-popup-value var-popup-copyable" data-copy="dataLayer.push({${meta.dataLayerKey}: 'value'})">
            dataLayer.${meta.dataLayerKey} 📋
          </span>
        </div>
        <div class="var-popup-code-hint">
          콘솔에서 확인: <code class="var-popup-copyable" data-copy="dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey}">dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey} 📋</code>
        </div>
      </div>
    `;
  }

  // 4. Mappings (for RegEx/Lookup tables)
  if (meta.mappings && meta.mappings.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">🔄 매핑 테이블</div>
        <table class="var-popup-mapping-table">
          <thead>
            <tr><th>패턴</th><th>결과값</th></tr>
          </thead>
          <tbody>
            ${meta.mappings.map(m => `
              <tr>
                <td><code>${escapeHtml(m.pattern)}</code></td>
                <td><code>${escapeHtml(m.output)}</code></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        ${meta.defaultValue ? `<div class="var-popup-default">기본값: <code>${escapeHtml(meta.defaultValue)}</code></div>` : ''}
      </div>
    `;
  }

  // 5. Global variables
  if (meta.jsGlobals && meta.jsGlobals.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">🌐 참조하는 전역변수</div>
        <div class="var-popup-globals">
          ${meta.jsGlobals.map(g => `
            <span class="var-popup-global-tag var-popup-copyable" data-copy="console.log(window.${g})">
              ${g} 📋
            </span>
          `).join('')}
        </div>
        <div class="var-popup-code-hint">
          콘솔에서 확인: <code class="var-popup-copyable" data-copy="${meta.jsGlobals.map(g => `console.log('${g}:', window.${g});`).join(' ')}">
            ${meta.jsGlobals.map(g => `window.${g}`).join(', ')} 📋
          </code>
        </div>
      </div>
    `;
  }

  // 6. Cookie info
  if (meta.cookieName) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">🍪 쿠키 정보</div>
        <div class="var-popup-info-row">
          <span class="var-popup-label">쿠키명:</span>
          <span class="var-popup-value">${meta.cookieName}</span>
        </div>
        <div class="var-popup-code-hint">
          콘솔에서 확인: <code class="var-popup-copyable" data-copy="document.cookie.match(/${meta.cookieName}=([^;]+)/)?.[1]">
            document.cookie.match(/${meta.cookieName}=([^;]+)/)?.[1] 📋
          </code>
        </div>
      </div>
    `;
  }

  // 7. Used in Tags
  if (nodeData.usedInTags && nodeData.usedInTags.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">🏷️ 사용되는 태그 (${nodeData.usedInTags.length}개)</div>
        <div class="var-popup-tags-list">
          ${nodeData.usedInTags.map(tag => `
            <div class="var-popup-tag-item ${tag.indirect ? 'indirect' : ''}">
              <span class="var-popup-tag-name">${escapeHtml(tag.tagName)}</span>
              ${tag.eventName ? `<span class="var-popup-tag-event">${escapeHtml(tag.eventName)}</span>` : ''}
              ${tag.indirect ? '<span class="var-popup-tag-indirect">(간접 참조)</span>' : ''}
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  body.innerHTML = content;

  // Add click listeners for copyable elements
  body.querySelectorAll('.var-popup-copyable').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const text = el.dataset.copy;
      const success = await copyToClipboard(text);
      if (success) {
        el.classList.add('copied');
        setTimeout(() => el.classList.remove('copied'), 1500);
        showToast('복사되었습니다', 'success');
      } else {
        showToast('복사 실패', 'error');
      }
    });
  });

  modal.classList.add('visible');
}

/**
 * Generate development guide text for copying
 */
function generateDevGuide(nodeData) {
  const meta = nodeData.meta || {};
  let guide = `===== GTM 변수 확인 가이드 =====\n\n`;
  guide += `변수명: {{${nodeData.name}}}\n`;
  guide += `타입: ${nodeData.typeLabel}\n`;
  guide += `설명: ${nodeData.description}\n\n`;

  if (meta.dataLayerKey) {
    guide += `[DataLayer 확인]\n`;
    guide += `1. 콘솔에서 다음 명령어 실행:\n`;
    guide += `   dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey}\n\n`;
    guide += `2. dataLayer에 올바른 값 전달 필요:\n`;
    guide += `   dataLayer.push({${meta.dataLayerKey}: '올바른값'});\n\n`;
  }

  if (meta.jsGlobals && meta.jsGlobals.length > 0) {
    guide += `[전역변수 확인]\n`;
    meta.jsGlobals.forEach(g => {
      guide += `   console.log('${g}:', window.${g});\n`;
    });
    guide += `\n`;
  }

  if (meta.fullCode) {
    guide += `[전체 코드]\n`;
    guide += `${meta.fullCode}\n\n`;
  }

  if (meta.mappings && meta.mappings.length > 0) {
    guide += `[매핑 테이블]\n`;
    meta.mappings.forEach(m => {
      guide += `   "${m.pattern}" → "${m.output}"\n`;
    });
    if (meta.defaultValue) {
      guide += `   기본값: "${meta.defaultValue}"\n`;
    }
    guide += `\n`;
  }

  if (nodeData.usedInTags && nodeData.usedInTags.length > 0) {
    guide += `[사용되는 태그]\n`;
    nodeData.usedInTags.forEach(tag => {
      guide += `   - ${tag.tagName}${tag.eventName ? ` (${tag.eventName})` : ''}\n`;
    });
  }

  return guide;
}

/**
 * Initialize variable code popup event listeners
 */
function initVariableCodePopup() {
  const modal = document.getElementById('variable-code-modal');
  const closeBtn = document.getElementById('variable-code-close');
  const copyCodeBtn = document.getElementById('btn-copy-variable-code');
  const copyGuideBtn = document.getElementById('btn-copy-dev-guide');

  // Close button
  closeBtn.addEventListener('click', () => {
    modal.classList.remove('visible');
    currentVariableData = null;
  });

  // Close on backdrop click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.remove('visible');
      currentVariableData = null;
    }
  });

  // Copy full code button
  copyCodeBtn.addEventListener('click', async () => {
    if (!currentVariableData) return;
    const meta = currentVariableData.meta || {};
    const code = meta.fullCode || JSON.stringify(meta.rawVariable || {}, null, 2);
    const success = await copyToClipboard(code);
    if (success) {
      showToast('전체 코드가 복사되었습니다', 'success');
    } else {
      showToast('복사 실패', 'error');
    }
  });

  // Copy dev guide button
  copyGuideBtn.addEventListener('click', async () => {
    if (!currentVariableData) return;
    const guide = generateDevGuide(currentVariableData);
    const success = await copyToClipboard(guide);
    if (success) {
      showToast('개발 가이드가 복사되었습니다', 'success');
    } else {
      showToast('복사 실패', 'error');
    }
  });

  // Listen for clicks on trace nodes (delegated)
  document.addEventListener('click', (e) => {
    // Check if clicked on a trace node (but not on copyable elements)
    const traceNode = e.target.closest('.clickable-node');
    if (traceNode && !e.target.closest('.trace-copyable')) {
      const nodeId = traceNode.dataset.nodeId;
      if (nodeId && traceNodeDataMap.has(nodeId)) {
        const nodeData = traceNodeDataMap.get(nodeId);
        showVariableCodePopup(nodeData);
      }
    }
  });
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
