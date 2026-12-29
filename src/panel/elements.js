/**
 * DOM Elements Registry
 * Centralized getElementById/querySelector calls for all tabs and modals
 */

export function getElements() {
  return {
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
    funnelTabFlow: document.getElementById('funnel-tab-flow'),
    funnelTabItems: document.getElementById('funnel-tab-items'),
    funnelTabDiff: document.getElementById('funnel-tab-diff'),
    funnelFlowEmpty: document.getElementById('funnel-flow-empty'),
    funnelFlowContent: document.getElementById('funnel-flow-content'),
    funnelMatrixHead: document.getElementById('funnel-matrix-head'),
    funnelMatrixBody: document.getElementById('funnel-matrix-body'),
    funnelItemsEmpty: document.getElementById('funnel-items-empty'),
    funnelItemsContent: document.getElementById('funnel-items-content'),
    diffItemSearch: document.getElementById('diff-item-search'),
    diffItemSelect: document.getElementById('diff-item-select'),
    funnelDiffEmpty: document.getElementById('funnel-diff-empty'),
    funnelDiffContent: document.getElementById('funnel-diff-content'),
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
    promoTabFlow: document.getElementById('promo-tab-flow'),
    promoTabItems: document.getElementById('promo-tab-items'),
    promoTabDiff: document.getElementById('promo-tab-diff'),
    promoFlowEmpty: document.getElementById('promo-flow-empty'),
    promoFlowContent: document.getElementById('promo-flow-content'),
    promoMatrixHead: document.getElementById('promo-matrix-head'),
    promoMatrixBody: document.getElementById('promo-matrix-body'),
    promoItemsEmpty: document.getElementById('promo-items-empty'),
    promoItemsContent: document.getElementById('promo-items-content'),
    promoDiffSearch: document.getElementById('promo-diff-search'),
    promoDiffSelect: document.getElementById('promo-diff-select'),
    promoDiffEmpty: document.getElementById('promo-diff-empty'),
    promoDiffContent: document.getElementById('promo-diff-content'),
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
}
