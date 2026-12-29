/**
 * GA4 Capture - DevTools Panel (Orchestrator)
 * Based on Omnibug's approach for reliable message passing
 *
 * Module imports:
 * - ui-utils.js: Toast, confirm, clipboard, escapeHtml, truncateUrl
 * - variable-popup.js: Variable code popup modal
 * - item-funnel.js: Item funnel tracking & rendering
 * - consistency.js: Parameter consistency tracking
 * - recording.js: Screen recording, QA report, recording list
 * - detail-panel.js: Detail panel rendering, schema comparison, variable tracing
 * - schema-tab.js: GTM schema upload/rendering
 * - server-record.js: Sends this tab's events to the local record server
 */

import { parseGA4Request, flattenForCSV, GA4_PARAMS } from '../utils/ga4-parser.js';
import { toCSV, downloadCSV, generateFilename } from '../utils/csv-export.js';
import { generateExcel, downloadExcel, generateExcelFilename, exportExcelWithImages, exportAsZip } from '../utils/excel-export.js';
import { OptionalParamsStorage } from '../utils/schema-storage.js';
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

// Module imports
import { initUIUtils, showToast, showConfirmDialog, copyToClipboard, showCopyModal, escapeHtml, truncateUrl } from './modules/ui-utils.js';
import { initVariableCodePopup } from './modules/variable-popup.js';
import { initFunnel, ECOMMERCE_EVENTS, loadFunnelConfig, getFunnelEventNames, trackItemsFromRequest, clearItemTracker, renderCurrentFunnelView, generateFunnelFromSchema } from './modules/item-funnel.js';
import { initConsistency, loadConsistencyConfig, clearConsistencyTracker, trackParamConsistency, renderConsistencyView } from './modules/consistency.js';
import { initPromoFunnel, trackPromosFromRequest, clearPromoTracker, renderCurrentPromoView, loadPromoFunnelConfig } from './modules/promo-funnel.js';
import { initRecording, captureEventDuringRecording, updateRecordingListCount } from './modules/recording.js';
import { initDetailPanel, selectRequest, hideDetailPanel, refreshDetailPanel, getSchemaMatchInfo, compareEventWithSchema, getTraceNodeDataMap } from './modules/detail-panel.js';
import { initSchemaTab, loadSavedSchema } from './modules/schema-tab.js';
import { initServerRecord, recordRequest } from './modules/server-record.js';

// ===== Core State =====
let requests = [];
let eventTypes = new Set();
let measurementIds = new Set();
let savedMeasurementFilter = ''; // Persisted measurement ID filter
let currentSchema = null;
let currentParamSettings = {}; // { _common: {...}, _items: {...}, eventName: {...} }

// Visit tracking state
const visits = new Map(); // visitId -> { screenshotId, url, timestamp, blobUrl, hasScreenshot }
let currentVisitId = null;

// Flag to suppress confirm dialog during batch processing (INIT_DATA, ALL_REQUESTS)
let isBatchProcessing = false;

// ===== DOM Elements =====
const elements = {
  // Tab navigation
  tabBtns: document.querySelectorAll('.tab-btn'),
  tabCapture: document.getElementById('tab-capture'),
  tabSchema: document.getElementById('tab-schema'),
  tabFunnel: document.getElementById('tab-funnel'),
  tabPromoFunnel: document.getElementById('tab-promo-funnel'),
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
  filterMeasurement: document.getElementById('filter-measurement'),
  btnSaveMidFilter: document.getElementById('btn-save-mid-filter'),
  autoScroll: document.getElementById('auto-scroll'),
  btnClear: document.getElementById('btn-clear'),
  btnExport: document.getElementById('btn-export'),
  btnCloseDetail: document.getElementById('btn-close-detail'),

  // Server record elements
  btnServerRecord: document.getElementById('btn-server-record'),
  serverRecordMemo: document.getElementById('server-record-memo'),
  serverRecordName: document.getElementById('server-record-name'),
  serverRecordStatus: document.getElementById('server-record-status'),
  serverRecordCount: document.getElementById('server-record-count'),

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

  // Promo Funnel tab elements
  promoTabBtns: document.querySelectorAll('.promo-tab-btn'),
  promoFunnelStats: document.getElementById('promo-funnel-stats'),
  btnPromoFunnelSettings: document.getElementById('btn-promo-funnel-settings'),

  // Promo Funnel sub-tabs
  promoTabFlow: document.getElementById('promo-tab-flow'),
  promoTabItems: document.getElementById('promo-tab-items'),
  promoTabDiff: document.getElementById('promo-tab-diff'),

  // Promo Funnel flow view
  promoFlowEmpty: document.getElementById('promo-flow-empty'),
  promoFlowContent: document.getElementById('promo-flow-content'),
  promoMatrixHead: document.getElementById('promo-matrix-head'),
  promoMatrixBody: document.getElementById('promo-matrix-body'),

  // Promo Funnel items view
  promoItemsEmpty: document.getElementById('promo-items-empty'),
  promoItemsContent: document.getElementById('promo-items-content'),

  // Promo Funnel diff view
  promoDiffSearch: document.getElementById('promo-diff-search'),
  promoDiffSelect: document.getElementById('promo-diff-select'),
  promoDiffEmpty: document.getElementById('promo-diff-empty'),
  promoDiffContent: document.getElementById('promo-diff-content'),

  // Promo Funnel settings modal
  promoFunnelSettingsModal: document.getElementById('promo-funnel-settings-modal'),
  promoFunnelSettingsClose: document.getElementById('promo-funnel-settings-close'),
  promoFunnelStepsList: document.getElementById('promo-funnel-steps-list'),
  btnPromoAddStep: document.getElementById('btn-promo-add-step'),
  btnPromoResetFunnel: document.getElementById('btn-promo-reset-funnel'),
  btnPromoSaveFunnel: document.getElementById('btn-promo-save-funnel'),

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

  // Consistency tab elements
  tabConsistency: document.getElementById('tab-consistency'),
  consistencyStats: document.getElementById('consistency-stats'),
  btnConsistencySettings: document.getElementById('btn-consistency-settings'),
  btnConsistencyNewGroup: document.getElementById('btn-consistency-new-group'),
  btnConsistencyClear: document.getElementById('btn-consistency-clear'),
  consistencyEmptyState: document.getElementById('consistency-empty-state'),
  consistencyView: document.getElementById('consistency-view'),
  consistencyTableBody: document.getElementById('consistency-table-body'),

  // Consistency history panel
  consistencyHistoryPanel: document.getElementById('consistency-history-panel'),
  historyPanelTitle: document.getElementById('history-panel-title'),
  historyPanelContent: document.getElementById('history-panel-content'),
  btnCloseHistory: document.getElementById('btn-close-history'),

  // Consistency settings modal
  consistencySettingsModal: document.getElementById('consistency-settings-modal'),
  consistencySettingsClose: document.getElementById('consistency-settings-close'),
  consistencyParamInput: document.getElementById('consistency-param-input'),
  btnAddConsistencyParam: document.getElementById('btn-add-consistency-param'),
  consistencyParamSuggestions: document.getElementById('consistency-param-suggestions'),
  trackedParamCount: document.getElementById('tracked-param-count'),
  trackedParamsList: document.getElementById('tracked-params-list'),
  btnConsistencySettingsCancel: document.getElementById('btn-consistency-settings-cancel'),
  btnConsistencySettingsSave: document.getElementById('btn-consistency-settings-save'),

  // History event filter
  historyEventFilter: document.getElementById('history-event-filter'),
  historyFilterCount: document.getElementById('history-filter-count'),

  // Share elements
  btnQaShare: document.getElementById('btn-qa-share'),
  btnShareSelected: document.getElementById('btn-share-selected'),
  uploadProgressModal: document.getElementById('upload-progress-modal'),
  uploadProgressFill: document.getElementById('upload-progress-fill'),
  uploadProgressText: document.getElementById('upload-progress-text'),
  shareUrlModal: document.getElementById('share-url-modal'),
  shareUrlClose: document.getElementById('share-url-close'),
  shareUrlInput: document.getElementById('share-url-input'),
  btnCopyShareUrl: document.getElementById('btn-copy-share-url'),
  btnOpenShareUrl: document.getElementById('btn-open-share-url'),
  btnCloseShareModal: document.getElementById('btn-close-share-modal'),
  shareConfigModal: document.getElementById('share-config-modal'),
  shareConfigClose: document.getElementById('share-config-close'),
  shareServerUrl: document.getElementById('share-server-url'),
  shareApiKey: document.getElementById('share-api-key'),
  btnShareConfigCancel: document.getElementById('btn-share-config-cancel'),
  btnShareConfigSave: document.getElementById('btn-share-config-save'),
  btnShareConfig: document.getElementById('btn-share-config'),

  // Confirm dialog modal
  confirmDialogModal: document.getElementById('confirm-dialog-modal'),
  confirmDialogTitle: document.getElementById('confirm-dialog-title'),
  confirmDialogMessage: document.getElementById('confirm-dialog-message'),
  confirmDialogOk: document.getElementById('confirm-dialog-ok'),
  confirmDialogCancel: document.getElementById('confirm-dialog-cancel'),

  // Toast container
  toastContainer: document.getElementById('toast-container')
};

// ===== Initialization =====

/**
 * Initialize panel
 */
async function init() {
  // Initialize UI utilities
  initUIUtils({
    toastContainer: elements.toastContainer,
    confirmDialogModal: elements.confirmDialogModal,
    confirmDialogTitle: elements.confirmDialogTitle,
    confirmDialogMessage: elements.confirmDialogMessage,
    confirmDialogOk: elements.confirmDialogOk,
    confirmDialogCancel: elements.confirmDialogCancel
  });

  // Setup core event listeners
  setupEventListeners();
  setupTabNavigation();
  setupPanelResizer();
  setupExportDropdown();
  setupScreenshotModal();
  initServerRecord({
    toggle: elements.btnServerRecord,
    memo: elements.serverRecordMemo,
    name: elements.serverRecordName,
    status: elements.serverRecordStatus,
    count: elements.serverRecordCount
  });

  // Initialize detail panel module
  initDetailPanel({
    elements: {
      detailPanel: elements.detailPanel,
      detailTitle: elements.detailTitle,
      detailContent: elements.detailContent,
      panelResizer: elements.panelResizer
    },
    getCurrentSchema: () => currentSchema,
    getCurrentParamSettings: () => currentParamSettings,
    updateParamSettings: (storageKey, paramName, status) => {
      if (status === null) {
        if (currentParamSettings[storageKey]) {
          delete currentParamSettings[storageKey][paramName];
          if (Object.keys(currentParamSettings[storageKey]).length === 0) {
            delete currentParamSettings[storageKey];
          }
        }
      } else {
        if (!currentParamSettings[storageKey]) {
          currentParamSettings[storageKey] = {};
        }
        currentParamSettings[storageKey][paramName] = { status };
      }
    }
  });

  // Initialize schema tab module
  initSchemaTab({
    elements: {
      btnUploadGtm: elements.btnUploadGtm,
      btnClearSchema: elements.btnClearSchema,
      gtmFileInput: elements.gtmFileInput,
      schemaInfo: elements.schemaInfo,
      schemaEmptyState: elements.schemaEmptyState,
      schemaView: elements.schemaView,
      schemaContainerName: elements.schemaContainerName,
      schemaContainerId: elements.schemaContainerId,
      schemaEventCount: elements.schemaEventCount,
      commonParamsCount: elements.commonParamsCount,
      commonParamsList: elements.commonParamsList,
      eventsCount: elements.eventsCount,
      schemaEventsList: elements.schemaEventsList,
      schemaIndicator: elements.schemaIndicator
    },
    setCurrentSchema: (schema) => { currentSchema = schema; },
    getCurrentSchema: () => currentSchema,
    onSchemaChange: () => { renderRequests(); refreshDetailPanel(); }
  });

  // Initialize modules with DI
  initFunnel({
    elements: {
      funnelTabBtns: elements.funnelTabBtns,
      funnelStats: elements.funnelStats,
      btnFunnelSettings: elements.btnFunnelSettings,
      funnelTabFlow: elements.funnelTabFlow,
      funnelTabItems: elements.funnelTabItems,
      funnelTabDiff: elements.funnelTabDiff,
      funnelFlowEmpty: elements.funnelFlowEmpty,
      funnelFlowContent: elements.funnelFlowContent,
      funnelMatrixHead: elements.funnelMatrixHead,
      funnelMatrixBody: elements.funnelMatrixBody,
      funnelItemsEmpty: elements.funnelItemsEmpty,
      funnelItemsContent: elements.funnelItemsContent,
      diffItemSearch: elements.diffItemSearch,
      diffItemSelect: elements.diffItemSelect,
      funnelDiffEmpty: elements.funnelDiffEmpty,
      funnelDiffContent: elements.funnelDiffContent,
      funnelSettingsModal: elements.funnelSettingsModal,
      funnelSettingsClose: elements.funnelSettingsClose,
      funnelStepsList: elements.funnelStepsList,
      btnAddStep: elements.btnAddStep,
      btnResetFunnel: elements.btnResetFunnel,
      btnSaveFunnel: elements.btnSaveFunnel
    },
    getCurrentSchema: () => currentSchema
  });

  initConsistency({
    elements: {
      tabConsistency: elements.tabConsistency,
      consistencyStats: elements.consistencyStats,
      btnConsistencySettings: elements.btnConsistencySettings,
      btnConsistencyNewGroup: elements.btnConsistencyNewGroup,
      btnConsistencyClear: elements.btnConsistencyClear,
      consistencyEmptyState: elements.consistencyEmptyState,
      consistencyView: elements.consistencyView,
      consistencyTableBody: elements.consistencyTableBody,
      consistencyHistoryPanel: elements.consistencyHistoryPanel,
      historyPanelTitle: elements.historyPanelTitle,
      historyPanelContent: elements.historyPanelContent,
      btnCloseHistory: elements.btnCloseHistory,
      consistencySettingsModal: elements.consistencySettingsModal,
      consistencySettingsClose: elements.consistencySettingsClose,
      consistencyParamInput: elements.consistencyParamInput,
      btnAddConsistencyParam: elements.btnAddConsistencyParam,
      consistencyParamSuggestions: elements.consistencyParamSuggestions,
      trackedParamCount: elements.trackedParamCount,
      trackedParamsList: elements.trackedParamsList,
      btnConsistencySettingsCancel: elements.btnConsistencySettingsCancel,
      btnConsistencySettingsSave: elements.btnConsistencySettingsSave,
      historyEventFilter: elements.historyEventFilter,
      historyFilterCount: elements.historyFilterCount
    },
    getIsBatchProcessing: () => isBatchProcessing,
    getRequests: () => requests
  });

  initPromoFunnel({
    elements: {
      promoTabBtns: elements.promoTabBtns,
      promoFunnelStats: elements.promoFunnelStats,
      btnPromoFunnelSettings: elements.btnPromoFunnelSettings,
      promoTabFlow: elements.promoTabFlow,
      promoTabItems: elements.promoTabItems,
      promoTabDiff: elements.promoTabDiff,
      promoFlowEmpty: elements.promoFlowEmpty,
      promoFlowContent: elements.promoFlowContent,
      promoMatrixHead: elements.promoMatrixHead,
      promoMatrixBody: elements.promoMatrixBody,
      promoItemsEmpty: elements.promoItemsEmpty,
      promoItemsContent: elements.promoItemsContent,
      promoDiffSearch: elements.promoDiffSearch,
      promoDiffSelect: elements.promoDiffSelect,
      promoDiffEmpty: elements.promoDiffEmpty,
      promoDiffContent: elements.promoDiffContent,
      promoFunnelSettingsModal: elements.promoFunnelSettingsModal,
      promoFunnelSettingsClose: elements.promoFunnelSettingsClose,
      promoFunnelStepsList: elements.promoFunnelStepsList,
      btnPromoAddStep: elements.btnPromoAddStep,
      btnPromoResetFunnel: elements.btnPromoResetFunnel,
      btnPromoSaveFunnel: elements.btnPromoSaveFunnel
    }
  });

  await initRecording({
    elements: {
      btnRecordStart: elements.btnRecordStart,
      btnRecordStop: elements.btnRecordStop,
      recordTimer: elements.recordTimer,
      btnRecordingList: elements.btnRecordingList,
      recordingCount: elements.recordingCount,
      qaReportModal: elements.qaReportModal,
      qaModalClose: elements.qaModalClose,
      qaPreviewVideo: elements.qaPreviewVideo,
      qaDuration: elements.qaDuration,
      qaEventName: elements.qaEventName,
      qaSummary: elements.qaSummary,
      qaCurrentBehavior: elements.qaCurrentBehavior,
      qaExpectedBehavior: elements.qaExpectedBehavior,
      qaVerificationSteps: elements.qaVerificationSteps,
      qaSeverityOptions: elements.qaSeverityOptions,
      qaEventsTable: elements.qaEventsTable,
      qaEventsCount: elements.qaEventsCount,
      btnQaCancel: elements.btnQaCancel,
      btnQaSave: elements.btnQaSave,
      btnQaExport: elements.btnQaExport,
      recordingListModal: elements.recordingListModal,
      recordingListClose: elements.recordingListClose,
      recordingListContent: elements.recordingListContent,
      recordingListEmpty: elements.recordingListEmpty,
      recordingListFooter: elements.recordingListFooter,
      recordingSelectAll: elements.recordingSelectAll,
      selectedCount: elements.selectedCount,
      btnExportSelected: elements.btnExportSelected,
      btnClearAllRecordings: elements.btnClearAllRecordings,
      storageCount: elements.storageCount,
      storageUsed: elements.storageUsed,
      storageMax: elements.storageMax,
      storageBarFill: elements.storageBarFill,
      videoPlayerModal: elements.videoPlayerModal,
      videoPlayerClose: elements.videoPlayerClose,
      videoPlayerTitle: elements.videoPlayerTitle,
      videoPlayerVideo: elements.videoPlayerVideo,
      videoPlayerMeta: elements.videoPlayerMeta,
      btnVideoFolder: elements.btnVideoFolder,
      btnVideoEdit: elements.btnVideoEdit,
      btnVideoExport: elements.btnVideoExport,
      // Share elements
      btnQaShare: elements.btnQaShare,
      btnShareSelected: elements.btnShareSelected,
      uploadProgressModal: elements.uploadProgressModal,
      uploadProgressFill: elements.uploadProgressFill,
      uploadProgressText: elements.uploadProgressText,
      shareUrlModal: elements.shareUrlModal,
      shareUrlClose: elements.shareUrlClose,
      shareUrlInput: elements.shareUrlInput,
      btnCopyShareUrl: elements.btnCopyShareUrl,
      btnOpenShareUrl: elements.btnOpenShareUrl,
      btnCloseShareModal: elements.btnCloseShareModal,
      shareConfigModal: elements.shareConfigModal,
      shareConfigClose: elements.shareConfigClose,
      shareServerUrl: elements.shareServerUrl,
      shareApiKey: elements.shareApiKey,
      btnShareConfigCancel: elements.btnShareConfigCancel,
      btnShareConfigSave: elements.btnShareConfigSave,
      btnShareConfig: elements.btnShareConfig
    },
    getRequests: () => requests,
    getCurrentSchema: () => currentSchema
  });

  // Initialize screenshot database
  try {
    await openScreenshotDB();
    console.log('[GA4 Capture] Screenshot database initialized');
  } catch (error) {
    console.error('[GA4 Capture] Failed to initialize screenshot database:', error);
  }

  // Load saved measurement ID filter
  savedMeasurementFilter = await loadMeasurementFilter();
  if (savedMeasurementFilter) {
    elements.filterMeasurement.innerHTML = `<option value="">All MIDs</option><option value="${savedMeasurementFilter}" selected>${savedMeasurementFilter}</option>`;
    elements.filterMeasurement.value = savedMeasurementFilter;
  }
  updateSaveMidButtonState();

  // Load saved schema
  await loadSavedSchema();

  // Load saved param settings
  await loadParamSettings();

  // Load saved funnel config
  loadFunnelConfig();

  // Load saved promo funnel config
  loadPromoFunnelConfig();

  // Load saved consistency config
  loadConsistencyConfig();

  // Initialize variable code popup (must be after initDetailPanel)
  initVariableCodePopup(getTraceNodeDataMap());

  console.log('[GA4 Capture] Panel initialized, waiting for messages from devtools.js');
}

// ===== Param Settings =====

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

// ===== Panel Resizer =====

/**
 * Setup panel resizer for detail panel
 */
function setupPanelResizer() {
  const resizer = elements.panelResizer;
  const detailPanel = elements.detailPanel;
  const requestListContainer = document.querySelector('.request-list-container');

  if (!resizer || !detailPanel) return;

  let isResizing = false;
  let startX = 0;
  let startWidth = 0;

  resizer.addEventListener('mousedown', (e) => {
    isResizing = true;
    startX = e.clientX;
    // In compact mode, resize the request list; otherwise resize detail panel
    if (requestListContainer && requestListContainer.classList.contains('compact')) {
      startWidth = requestListContainer.offsetWidth;
    } else {
      startWidth = detailPanel.offsetWidth;
    }

    resizer.classList.add('resizing');
    document.body.classList.add('resizing');

    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;

    if (requestListContainer && requestListContainer.classList.contains('compact')) {
      // Compact mode: drag right increases request list width
      const diff = e.clientX - startX;
      const newWidth = Math.max(120, Math.min(startWidth + diff, window.innerWidth * 0.5));
      requestListContainer.style.width = newWidth + 'px';
    } else {
      // Normal mode: drag left increases detail panel width
      const diff = startX - e.clientX;
      const newWidth = Math.max(250, Math.min(startWidth + diff, window.innerWidth * 0.7));
      detailPanel.style.width = newWidth + 'px';
    }
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove('resizing');
      document.body.classList.remove('resizing');
    }
  });
}

// ===== Tab Navigation =====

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
  elements.tabPromoFunnel.classList.toggle('active', tabId === 'promo-funnel');
  elements.tabConsistency.classList.toggle('active', tabId === 'consistency');

  // Re-render funnel view when switching to funnel tab
  if (tabId === 'funnel') {
    renderCurrentFunnelView();
  }

  // Re-render promo funnel view when switching to promo funnel tab
  if (tabId === 'promo-funnel') {
    renderCurrentPromoView();
  }

  // Re-render consistency view when switching to consistency tab
  if (tabId === 'consistency') {
    renderConsistencyView();
  }
}

// ===== Export =====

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

// ===== Screenshot Modal =====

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

// ===== Message Handling =====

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
        // Requests captured while the port was reconnecting arrive only here
        requests.forEach(recordRequest);
        // Parse and track items for existing requests
        clearConsistencyTracker();
        isBatchProcessing = true;
        requests.forEach(request => {
          if (!request.parsed) {
            request.parsed = parseGA4Request(request.url, request.postData);
          }
          trackItemsFromRequest(request);
          trackParamConsistency(request);
        });
        isBatchProcessing = false;
        renderRequests();
        break;

      case 'NEW_REQUEST':
        recordRequest(message.request);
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
        // Parse and track items/promos for all requests
        clearItemTracker();
        clearPromoTracker();
        clearConsistencyTracker();
        isBatchProcessing = true;
        requests.forEach(request => {
          if (!request.parsed) {
            request.parsed = parseGA4Request(request.url, request.postData);
          }
          trackItemsFromRequest(request);
          trackPromosFromRequest(request);
          trackParamConsistency(request);
        });
        isBatchProcessing = false;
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

// ===== Event Listeners =====

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Clear button
  elements.btnClear.addEventListener('click', async () => {
    requests = [];
    eventTypes.clear();
    measurementIds.clear();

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

    // Clear promo tracker for promo funnel tab
    clearPromoTracker();

    // Clear consistency tracker
    clearConsistencyTracker();

    // Clear diff search fields
    if (elements.diffItemSearch) {
      elements.diffItemSearch.value = '';
    }
    if (elements.promoDiffSearch) {
      elements.promoDiffSearch.value = '';
    }

    renderRequests();
    hideDetailPanel();
    updateEventFilter();
    updateMeasurementIdFilter();

    // Update funnel view if it's the active tab
    if (elements.tabFunnel.classList.contains('active')) {
      renderCurrentFunnelView();
    }

    // Update consistency view if it's the active tab
    if (elements.tabConsistency.classList.contains('active')) {
      renderConsistencyView();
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

  // Measurement ID filter (filter only, no save)
  elements.filterMeasurement.addEventListener('change', renderRequests);

  // Save MID filter button
  elements.btnSaveMidFilter.addEventListener('click', () => {
    const mid = elements.filterMeasurement.value;
    savedMeasurementFilter = mid;
    saveMeasurementFilter(mid);
    if (mid) {
      showToast(`${mid} 필터가 저장되었습니다.`, 'success');
    } else {
      showToast('MID 필터 저장이 해제되었습니다.', 'info');
    }
    updateSaveMidButtonState();
  });
}

// ===== Request Handling =====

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

  // Track measurement IDs
  if (request.parsed.measurementId) {
    measurementIds.add(request.parsed.measurementId);
  }
  updateMeasurementIdFilter();

  // Track items for funnel
  trackItemsFromRequest(request);

  // Track promotions for promo funnel
  trackPromosFromRequest(request);

  // Track parameter consistency
  trackParamConsistency(request);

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

  // Update promo funnel view if it's the active tab
  if (elements.tabPromoFunnel.classList.contains('active')) {
    renderCurrentPromoView();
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
  const filterMeasurement = elements.filterMeasurement.value;

  if (!request.parsed) {
    request.parsed = parseGA4Request(request.url, request.postData);
  }

  // Measurement ID filter
  if (filterMeasurement) {
    if (request.parsed.measurementId !== filterMeasurement) return false;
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
    <td class="col-event" data-batch-events="${parsed.events.length > 1 ? escapeHtml(parsed.events.map(e => e.name).filter(Boolean).join(', ')) : ''}">
      <span class="event-name-full event-${firstEventName.replace(/[^a-z0-9]/gi, '_')}">${eventNames || 'Unknown'}</span><span class="event-name-compact event-${firstEventName.replace(/[^a-z0-9]/gi, '_')}">${firstEventName || 'Unknown'}${parsed.events.length > 1 ? `<span class="batch-count">+${parsed.events.length - 1}</span>` : ''}</span>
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

// ===== UI Helpers =====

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
 * Update measurement ID filter dropdown
 * Restores saved filter if available
 */
function updateMeasurementIdFilter() {
  // Use saved filter if no current selection yet
  const currentValue = elements.filterMeasurement.value || savedMeasurementFilter;
  elements.filterMeasurement.innerHTML = '<option value="">All MIDs</option>';
  Array.from(measurementIds).sort().forEach(mid => {
    const option = document.createElement('option');
    option.value = mid;
    option.textContent = mid;
    elements.filterMeasurement.appendChild(option);
  });
  // Restore saved filter if the MID exists in current options
  if (currentValue && measurementIds.has(currentValue)) {
    elements.filterMeasurement.value = currentValue;
  } else {
    elements.filterMeasurement.value = '';
  }
}

/**
 * Save measurement ID filter to chrome.storage.local
 */
function saveMeasurementFilter(mid) {
  try {
    chrome.storage.local.set({ ga4_measurement_filter: mid });
  } catch (e) {
    // Ignore storage errors
  }
}

/**
 * Load saved measurement ID filter from chrome.storage.local
 */
async function loadMeasurementFilter() {
  try {
    return new Promise((resolve) => {
      chrome.storage.local.get('ga4_measurement_filter', (result) => {
        resolve(result.ga4_measurement_filter || '');
      });
    });
  } catch (e) {
    return '';
  }
}

/**
 * Update save MID button state to reflect saved status
 */
function updateSaveMidButtonState() {
  if (!elements.btnSaveMidFilter) return;
  if (savedMeasurementFilter) {
    elements.btnSaveMidFilter.textContent = `✓ ${savedMeasurementFilter}`;
    elements.btnSaveMidFilter.title = `저장됨: ${savedMeasurementFilter} (클릭하여 현재 선택으로 변경)`;
    elements.btnSaveMidFilter.classList.add('active');
  } else {
    elements.btnSaveMidFilter.textContent = 'MID 저장';
    elements.btnSaveMidFilter.title = '현재 선택된 MID를 기본 필터로 저장';
    elements.btnSaveMidFilter.classList.remove('active');
  }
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

// ===== Export Functions =====

/**
 * Extract site_name and site_country from captured requests
 */
function extractSiteInfoFromRequests() {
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
 * Export to Excel with event-based sheets
 */
function exportToExcel() {
  if (!requests.length) {
    alert('No requests to export');
    return;
  }

  requests.forEach(request => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
    }
  });

  try {
    const { siteName, siteCountry } = extractSiteInfoFromRequests();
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

  requests.forEach(request => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
    }
  });

  try {
    const screenshots = await getAllScreenshots();
    const screenshotMap = new Map();
    screenshots.forEach(s => screenshotMap.set(s.visitId, s));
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

  requests.forEach(request => {
    if (!request.parsed) {
      request.parsed = parseGA4Request(request.url, request.postData);
    }
  });

  try {
    const screenshots = await getAllScreenshots();
    const screenshotMap = new Map();
    screenshots.forEach(s => screenshotMap.set(s.visitId, s));
    await exportAsZip(requests, visits, screenshotMap, currentSchema);
  } catch (error) {
    console.error('[GA4 Capture] ZIP export error:', error);
    alert('Error exporting to ZIP: ' + error.message);
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
