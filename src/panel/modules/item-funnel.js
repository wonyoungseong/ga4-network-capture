/**
 * Item Funnel Module
 * Tracks ecommerce items through funnel events, renders matrix/items/diff views.
 * Thin wrapper around funnel-base.js with item-specific extraction and config.
 */

import {
  ECOMMERCE_EVENTS as ECOMMERCE_EVENTS_CONST,
  SCHEMA_ITEM_TO_DATA_KEY,
  DEFAULT_ITEM_COMPARE_FIELDS
} from '../../utils/ga4-constants.js';

import {
  createFunnelTracker,
  setupFunnelTabs,
  setupFunnelSettings,
  openFunnelSettingsModal as openSettingsModal,
  renderFunnelMatrix,
  renderFunnelItems,
  renderFunnelDiff,
  updateDiffSelect,
  renderFunnelSettingsSteps,
  saveFunnelConfigFromModal as baseSaveFunnelConfigFromModal
} from './funnel-base.js';

// ===== Constants =====

const DEFAULT_ECOMMERCE_STEPS = [
  { id: 'step_1', eventName: 'select_item', label: 'select_item', order: 1, splitBy: null },
  { id: 'step_2', eventName: 'view_item', label: 'view_item', order: 2, splitBy: null },
  { id: 'step_3', eventName: 'add_to_cart', label: 'add_to_cart', order: 3, splitBy: null },
  {
    id: 'step_4', eventName: 'begin_checkout', label: 'begin_checkout', order: 4,
    splitBy: {
      enabled: true,
      paramName: 'event_action',
      values: ['begin checkout1', 'begin checkout2', 'begin checkout3', 'begin checkout4']
    }
  },
  { id: 'step_5', eventName: 'purchase', label: 'purchase', order: 5, splitBy: null }
];

const ECOMMERCE_EVENTS = ECOMMERCE_EVENTS_CONST;

// ===== Tracker instance =====

const itemFunnel = createFunnelTracker({
  name: 'ecommerce',
  storageKey: 'ga4_funnel_config',
  defaultSteps: DEFAULT_ECOMMERCE_STEPS,
  stepIdPrefix: 'step_',
  supportsSplitBy: true
});

// ===== DI references =====
let _elements = {};
let _getCurrentSchema = () => null;
let _tabState = null;

/**
 * Initialize funnel module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references for funnel UI
 * @param {Function} deps.getCurrentSchema - Getter for current GTM schema
 */
export function initFunnel(deps) {
  _elements = deps.elements;
  _getCurrentSchema = deps.getCurrentSchema;

  // Tab switching
  _tabState = setupFunnelTabs({
    tabBtns: _elements.funnelTabBtns,
    tabPanels: {
      flow: _elements.funnelTabFlow,
      items: _elements.funnelTabItems,
      diff: _elements.funnelTabDiff
    },
    tabDataAttr: 'funnelTab',
    renderCallback: () => renderCurrentFunnelView()
  });

  // Settings modal
  setupFunnelSettings({
    elements: {
      modalEl: _elements.funnelSettingsModal,
      closeBtn: _elements.funnelSettingsClose,
      addStepBtn: _elements.btnAddStep,
      resetBtn: _elements.btnResetFunnel,
      saveBtn: _elements.btnSaveFunnel,
      stepsListEl: _elements.funnelStepsList
    },
    funnelTracker: itemFunnel,
    renderModal: renderItemSettingsModal,
    renderView: () => renderCurrentFunnelView(),
    saveFromModal: () => baseSaveFunnelConfigFromModal(_elements.funnelStepsList, itemFunnel, true)
  });

  // Settings button
  _elements.btnFunnelSettings.addEventListener('click', () => {
    openSettingsModal(_elements.funnelSettingsModal, renderItemSettingsModal);
  });

  // Diff controls
  _elements.diffItemSearch.addEventListener('input', () => {
    doUpdateDiffItemSelect();
  });

  _elements.diffItemSelect.addEventListener('change', () => {
    renderFunnelDiffView();
  });
}

// ===== Exported for ECOMMERCE_EVENTS reference =====
export { ECOMMERCE_EVENTS };

// ===== Config Persistence =====

export function loadFunnelConfig() {
  itemFunnel.loadConfig();
}

export function getFunnelEventNames() {
  return itemFunnel.getEventNames();
}

// ===== Tracking =====

export function trackItemsFromRequest(request) {
  if (!request.parsed) return;

  const parsed = request.parsed;
  const funnelEvents = itemFunnel.getEventNames();
  const tracker = itemFunnel.getTrackerData();

  parsed.events.forEach(event => {
    if (ECOMMERCE_EVENTS.includes(event.name)) {
      itemFunnel.collectParamValuesFromEvent(event.name, event.params);
    }

    if (!funnelEvents.includes(event.name)) return;
    const products = event.products || {};
    if (Object.keys(products).length === 0) return;

    const columnKey = itemFunnel.getColumnKey(event.name, event.params);

    Object.values(products).forEach(product => {
      const itemId = product.ID || product.id || product.item_id || product['Item ID'];
      if (!itemId) return;

      if (!tracker.items[itemId]) {
        tracker.items[itemId] = {
          firstSeen: Date.now(),
          itemName: product.Name || product.nm || '',
          events: []
        };
      }

      tracker.items[itemId].events.push({
        eventName: event.name,
        columnKey: columnKey,
        eventAction: event.params?.event_action?.value || event.params?.event_action || '',
        pageLocation: parsed.common.dl || '',
        timestamp: Date.parse(request.timestamp) || Date.now(),
        itemData: { ...product }
      });
    });

    tracker.events.push({
      eventName: event.name,
      columnKey: columnKey,
      timestamp: Date.parse(request.timestamp) || Date.now(),
      products: { ...products }
    });
  });

  updateFunnelStats();
}

export function clearItemTracker() {
  itemFunnel.clearTracker();
  updateFunnelStats();
}

// ===== Stats =====

function updateFunnelStats() {
  const tracker = itemFunnel.getTrackerData();
  const itemCount = Object.keys(tracker.items).length;
  const eventCount = tracker.events.length;
  _elements.funnelStats.textContent = `\uc544\uc774\ud15c: ${itemCount}\uac1c | \uc774\ubca4\ud2b8: ${eventCount}\uac74`;
}

// ===== Rendering =====

export function renderCurrentFunnelView() {
  updateFunnelStats();
  doUpdateDiffItemSelect();

  const activeTab = _tabState ? _tabState.getActiveTab() : 'flow';

  switch (activeTab) {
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

function renderFunnelFlowView() {
  const tracker = itemFunnel.getTrackerData();

  renderFunnelMatrix({
    trackerData: tracker,
    getColumns: () => itemFunnel.getColumns(),
    elements: {
      emptyEl: _elements.funnelFlowEmpty,
      contentEl: _elements.funnelFlowContent,
      theadEl: _elements.funnelMatrixHead,
      tbodyEl: _elements.funnelMatrixBody
    },
    labels: { idHeader: 'Item ID', nameHeader: 'Item Name' },
    getItemId: (itemId) => itemId,
    getItemName: (item) => item.itemName || '',
    matchEvent: (event, colKey) => event.columnKey === colKey
  });
}

function renderFunnelItemsView() {
  const tracker = itemFunnel.getTrackerData();

  renderFunnelItems({
    trackerData: tracker,
    elements: {
      emptyEl: _elements.funnelItemsEmpty,
      contentEl: _elements.funnelItemsContent
    },
    getItemId: (itemId) => itemId,
    getItemName: (item) => item.itemName || '',
    renderEventDetails: (event) => {
      const params = [];
      if (event.itemData.Price) params.push(`price=${event.itemData.Price}`);
      if (event.itemData.Quantity) params.push(`qty=${event.itemData.Quantity}`);
      return { params, extraHtml: '' };
    }
  });
}

// ===== Diff View =====

function doUpdateDiffItemSelect() {
  const tracker = itemFunnel.getTrackerData();

  updateDiffSelect({
    trackerData: tracker,
    elements: {
      selectEl: _elements.diffItemSelect,
      searchEl: _elements.diffItemSearch
    },
    placeholder: '\uc544\uc774\ud15c\uc744 \uc120\ud0dd\ud558\uc138\uc694',
    checkInconsistency: (item) => checkItemInconsistency(item),
    getDisplayLabel: (itemId, item) => {
      return `${itemId}${item.itemName ? ` (${item.itemName})` : ''}`;
    },
    filterMatch: (itemId, item, searchText) => {
      const itemIdLower = itemId.toLowerCase();
      const itemNameLower = (item.itemName || '').toLowerCase();
      return itemIdLower.includes(searchText) || itemNameLower.includes(searchText);
    }
  });
}

function getCompareFieldsFromSchema() {
  const currentSchema = _getCurrentSchema();
  if (!currentSchema || !currentSchema.events) {
    console.log('[GA4 Capture] No schema loaded, using default item fields');
    return { fields: DEFAULT_ITEM_COMPARE_FIELDS, source: 'default' };
  }

  const schemaItemProps = new Set();
  currentSchema.events.forEach(event => {
    if (event.itemsSchema && Array.isArray(event.itemsSchema) && event.itemsSchema.length > 0) {
      event.itemsSchema.forEach(prop => {
        let propName;
        if (typeof prop === 'object' && prop !== null) {
          propName = prop.name || '';
        } else if (typeof prop === 'string') {
          propName = prop;
        } else {
          return;
        }

        if (propName) {
          const normalizedProp = propName.toLowerCase().trim();
          schemaItemProps.add(normalizedProp);
        }
      });
    }
  });

  console.log('[GA4 Capture] Schema item properties found:', [...schemaItemProps]);

  if (schemaItemProps.size === 0) {
    console.log('[GA4 Capture] No item properties in schema, using default fields');
    return { fields: DEFAULT_ITEM_COMPARE_FIELDS, source: 'default' };
  }

  const fields = [];
  schemaItemProps.forEach(prop => {
    const mapping = SCHEMA_ITEM_TO_DATA_KEY[prop];
    const key = Array.isArray(mapping) ? mapping[0] : (mapping || prop);
    fields.push({ key, label: prop });
  });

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

function checkItemInconsistency(item) {
  if (item.events.length < 2) return false;

  const { fields: compareFields } = getCompareFieldsFromSchema();
  const sortedEvents = itemFunnel.sortEventsByFunnelOrder(item.events, ECOMMERCE_EVENTS);
  const firstEvent = sortedEvents[0].itemData;

  for (const event of sortedEvents.slice(1)) {
    for (const field of compareFields) {
      const firstVal = firstEvent[field.key];
      const currVal = event.itemData[field.key];

      if (firstVal !== undefined && currVal !== undefined && firstVal !== currVal) {
        return true;
      }
    }
  }

  return false;
}

function renderFunnelDiffView() {
  const tracker = itemFunnel.getTrackerData();
  const currentSchema = _getCurrentSchema();
  const { fields: compareFields, source: fieldSource } = getCompareFieldsFromSchema();

  const schemaInfo = fieldSource === 'schema'
    ? `(\uc2a4\ud0a4\ub9c8: ${currentSchema.containerName}, ${compareFields.length}\uac1c \ud544\ub4dc)`
    : '(\uae30\ubcf8 \ud544\ub4dc \uc0ac\uc6a9 - \uc2a4\ud0a4\ub9c8\uc5d0 items \uc815\uc758 \uc5c6\uc74c)';

  renderFunnelDiff({
    trackerData: tracker,
    getColumns: () => itemFunnel.getColumns(),
    elements: {
      selectEl: _elements.diffItemSelect,
      searchEl: _elements.diffItemSearch,
      emptyEl: _elements.funnelDiffEmpty,
      contentEl: _elements.funnelDiffContent
    },
    compareFields,
    getItemDataField: (event, fieldKey) => event.itemData[fieldKey],
    getItemName: (item) => item.itemName || '',
    matchEventToColumn: (event, colKey) => event.columnKey === colKey,
    checkInconsistency: (item) => checkItemInconsistency(item),
    schemaInfo
  });
}

// ===== Settings Modal =====

function renderItemSettingsModal() {
  renderFunnelSettingsSteps({
    stepsListEl: _elements.funnelStepsList,
    funnelTracker: itemFunnel,
    supportsSplitBy: true,
    onRerender: renderItemSettingsModal
  });
}

// ===== Generate From Schema =====

export function generateFunnelFromSchema() {
  const currentSchema = _getCurrentSchema();
  if (!currentSchema || !currentSchema.events) return;

  const ecommerceEvents = currentSchema.events
    .filter(e => ECOMMERCE_EVENTS.includes(e.eventName))
    .sort((a, b) => {
      const orderA = ECOMMERCE_EVENTS.indexOf(a.eventName);
      const orderB = ECOMMERCE_EVENTS.indexOf(b.eventName);
      return orderA - orderB;
    });

  if (ecommerceEvents.length > 0) {
    const config = itemFunnel.getConfig();
    config.steps = ecommerceEvents.map((e, idx) => ({
      id: `step_${idx + 1}`,
      eventName: e.eventName,
      label: e.eventName,
      order: idx + 1,
      splitBy: null
    }));
    config.source = 'gtm_schema';
    itemFunnel.saveConfig();
    renderCurrentFunnelView();
  }
}
