/**
 * Promo Funnel Module
 * Tracks promotions through view_promotion -> select_promotion -> view_promotion_detail.
 * Groups by promotion_name, supports item_scope vs event_params cross-source comparison.
 * Thin wrapper around funnel-base.js with promo-specific extraction and config.
 */

import {
  PROMOTION_EVENTS,
  DEFAULT_PROMO_COMPARE_FIELDS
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

const DEFAULT_PROMO_STEPS = [
  { id: 'promo_step_1', eventName: 'view_promotion', label: 'view_promotion', order: 1 },
  { id: 'promo_step_2', eventName: 'select_promotion', label: 'select_promotion', order: 2 },
  { id: 'promo_step_3', eventName: 'view_promotion_detail', label: 'view_promotion_detail', order: 3 }
];

/**
 * GA4 compressed product promotion field abbreviations.
 */
const PROMO_FIELD_ABBREV = {
  promotion_id: 'pi',
  promotion_name: 'pn',
  creative_name: 'cn',
  creative_slot: 'cs',
  item_id: 'id',
  item_name: 'nm'
};

// ===== Tracker instance =====

const promoFunnel = createFunnelTracker({
  name: 'promotion',
  storageKey: 'ga4_promo_funnel_config',
  defaultSteps: DEFAULT_PROMO_STEPS,
  stepIdPrefix: 'promo_step_',
  supportsSplitBy: false
});

// ===== DI references =====
let _elements = {};
let _tabState = null;

/**
 * Initialize promo funnel module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references for promo funnel UI
 */
export function initPromoFunnel(deps) {
  _elements = deps.elements;

  // Tab switching
  _tabState = setupFunnelTabs({
    tabBtns: _elements.promoTabBtns,
    tabPanels: {
      flow: _elements.promoTabFlow,
      items: _elements.promoTabItems,
      diff: _elements.promoTabDiff
    },
    tabDataAttr: 'promoTab',
    renderCallback: () => renderCurrentPromoView()
  });

  // Settings modal
  setupFunnelSettings({
    elements: {
      modalEl: _elements.promoFunnelSettingsModal,
      closeBtn: _elements.promoFunnelSettingsClose,
      addStepBtn: _elements.btnPromoAddStep,
      resetBtn: _elements.btnPromoResetFunnel,
      saveBtn: _elements.btnPromoSaveFunnel,
      stepsListEl: _elements.promoFunnelStepsList
    },
    funnelTracker: promoFunnel,
    renderModal: renderPromoSettingsModal,
    renderView: () => renderCurrentPromoView(),
    saveFromModal: () => baseSaveFunnelConfigFromModal(_elements.promoFunnelStepsList, promoFunnel, false)
  });

  // Settings button
  _elements.btnPromoFunnelSettings.addEventListener('click', () => {
    openSettingsModal(_elements.promoFunnelSettingsModal, renderPromoSettingsModal);
  });

  // Diff controls
  _elements.promoDiffSearch.addEventListener('input', () => {
    doUpdatePromoDiffSelect();
  });

  _elements.promoDiffSelect.addEventListener('change', () => {
    renderPromoDiffView();
  });
}

// ===== Config Persistence =====

export function loadPromoFunnelConfig() {
  promoFunnel.loadConfig();
}

// ===== Promo-specific helpers =====

/**
 * Get a param value from event.params (handles {value:...} wrapper)
 */
function getParamValue(params, key) {
  if (!params || !params[key]) return '';
  const p = params[key];
  const v = p?.value !== undefined ? p.value : p;
  return v !== undefined && v !== null ? String(v) : '';
}

/**
 * Get a promotion-related field from a parsed product object.
 */
function getProductPromoField(product, displayKey, abbrevKey) {
  const v = product[displayKey];
  if (v !== undefined && v !== null && v !== '') return String(v);
  if (abbrevKey) {
    const v2 = product[abbrevKey];
    if (v2 !== undefined && v2 !== null && v2 !== '') return String(v2);
  }
  return '';
}

// ===== Tracking =====

export function trackPromosFromRequest(request) {
  if (!request.parsed) return;

  const parsed = request.parsed;
  const promoEventNames = promoFunnel.getEventNames();
  const tracker = promoFunnel.getTrackerData();

  parsed.events.forEach(event => {
    if (!promoEventNames.includes(event.name)) return;

    const timestamp = Date.parse(request.timestamp) || Date.now();
    const pageLocation = parsed.common.dl || '';

    if (event.name === 'view_promotion_detail') {
      // --- view_promotion_detail: event params only ---
      const promoName = (
        getParamValue(event.params, 'view_event_name') ||
        getParamValue(event.params, 'promotion_name')
      ).trim();
      const promoId = (
        getParamValue(event.params, 'view_event_code') ||
        getParamValue(event.params, 'promotion_id')
      ).trim();

      if (!promoName) return;

      if (!tracker.items[promoName]) {
        tracker.items[promoName] = { firstSeen: timestamp, promoId, events: [] };
      }

      const promoData = { promotion_id: promoId, promotion_name: promoName };
      for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
        if (promoData[field.key] !== undefined) continue;
        const val = getParamValue(event.params, field.key);
        if (val) promoData[field.key] = val;
      }

      tracker.items[promoName].events.push({
        eventName: event.name, timestamp, pageLocation, source: 'event_params', promoData
      });
      tracker.events.push({ eventName: event.name, promoName, timestamp });

    } else {
      // --- view_promotion / select_promotion ---
      const products = event.products || {};
      const productList = Object.values(products);

      const eventPromoName = (
        getParamValue(event.params, 'promotion_name') ||
        getParamValue(event.params, 'creative_name')
      ).trim();
      const eventPromoId = getParamValue(event.params, 'promotion_id').trim();

      let tracked = false;

      if (productList.length > 0) {
        productList.forEach(product => {
          let promoName = getProductPromoField(product, 'promotion_name', 'pn');
          let source = 'item_scope';

          if (!promoName && eventPromoName) {
            promoName = eventPromoName;
            source = 'event_params';
          }
          if (!promoName) return;

          const promoId = getProductPromoField(product, 'promotion_id', 'pi') || eventPromoId;

          if (!tracker.items[promoName]) {
            tracker.items[promoName] = { firstSeen: timestamp, promoId, events: [] };
          }

          const promoData = {};
          for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
            const val = getProductPromoField(product, field.key, PROMO_FIELD_ABBREV[field.key]);
            if (val) promoData[field.key] = val;
          }
          if (!promoData.item_id) {
            promoData.item_id = product.ID || product.id || product.item_id || '';
          }
          if (!promoData.item_name) {
            promoData.item_name = product.Name || product.nm || product.item_name || '';
          }
          for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
            if (promoData[field.key]) continue;
            const val = getParamValue(event.params, field.key);
            if (val) promoData[field.key] = val;
          }

          tracker.items[promoName].events.push({
            eventName: event.name, timestamp, pageLocation, source, promoData
          });
          tracker.events.push({ eventName: event.name, promoName, timestamp });
          tracked = true;
        });
      }

      if (!tracked && eventPromoName) {
        const promoName = eventPromoName;
        if (!tracker.items[promoName]) {
          tracker.items[promoName] = { firstSeen: timestamp, promoId: eventPromoId, events: [] };
        }

        const promoData = { promotion_name: promoName };
        if (eventPromoId) promoData.promotion_id = eventPromoId;
        for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
          if (promoData[field.key]) continue;
          const val = getParamValue(event.params, field.key);
          if (val) promoData[field.key] = val;
        }

        tracker.items[promoName].events.push({
          eventName: event.name, timestamp, pageLocation, source: 'event_params', promoData
        });
        tracker.events.push({ eventName: event.name, promoName, timestamp });
      }
    }
  });

  updatePromoStats();
}

export function clearPromoTracker() {
  promoFunnel.clearTracker();
  updatePromoStats();
}

// ===== Stats =====

function updatePromoStats() {
  const tracker = promoFunnel.getTrackerData();
  const promoCount = Object.keys(tracker.items).length;
  const eventCount = tracker.events.length;
  if (_elements.promoFunnelStats) {
    _elements.promoFunnelStats.textContent = `\ud504\ub85c\ubaa8\uc158: ${promoCount}\uac1c | \uc774\ubca4\ud2b8: ${eventCount}\uac74`;
  }
}

// ===== Rendering =====

export function renderCurrentPromoView() {
  updatePromoStats();
  doUpdatePromoDiffSelect();

  const activeTab = _tabState ? _tabState.getActiveTab() : 'flow';

  switch (activeTab) {
    case 'flow':
      renderPromoFlowView();
      break;
    case 'items':
      renderPromoItemsView();
      break;
    case 'diff':
      renderPromoDiffView();
      break;
  }
}

// ----- Flow View (Matrix) -----

function renderPromoFlowView() {
  const tracker = promoFunnel.getTrackerData();

  renderFunnelMatrix({
    trackerData: tracker,
    getColumns: () => promoFunnel.getColumns(),
    elements: {
      emptyEl: _elements.promoFlowEmpty,
      contentEl: _elements.promoFlowContent,
      theadEl: _elements.promoMatrixHead,
      tbodyEl: _elements.promoMatrixBody
    },
    labels: { idHeader: 'Promotion Name', nameHeader: 'Promotion ID' },
    getItemId: (promoName) => promoName,
    getItemName: (promo) => promo.promoId || '',
    matchEvent: (event, colKey) => event.eventName === colKey,
    renderCellExtra: (matchingEvents) => {
      const sourceBadges = [...new Set(matchingEvents.map(e => e.source))].map(s =>
        `<span class="promo-source-badge ${s}">${s === 'item_scope' ? 'item' : 'param'}</span>`
      ).join('');
      return sourceBadges;
    }
  });
}

// ----- Items View (Cards per promotion) -----

function renderPromoItemsView() {
  const tracker = promoFunnel.getTrackerData();

  renderFunnelItems({
    trackerData: tracker,
    elements: {
      emptyEl: _elements.promoItemsEmpty,
      contentEl: _elements.promoItemsContent
    },
    getItemId: (promoName) => promoName,
    getItemName: (promo) => promo.promoId || '',
    renderEventDetails: (event) => {
      const sourceBadge = `<span class="promo-source-badge ${event.source}">${event.source === 'item_scope' ? 'item' : 'param'}</span>`;
      const params = [];
      if (event.promoData.creative_name) params.push(`creative=${event.promoData.creative_name}`);
      if (event.promoData.item_id) params.push(`item=${event.promoData.item_id}`);
      return { params, extraHtml: sourceBadge };
    }
  });
}

// ----- Diff View (Consistency Check) -----

function doUpdatePromoDiffSelect() {
  const tracker = promoFunnel.getTrackerData();

  updateDiffSelect({
    trackerData: tracker,
    elements: {
      selectEl: _elements.promoDiffSelect,
      searchEl: _elements.promoDiffSearch
    },
    placeholder: '\ud504\ub85c\ubaa8\uc158\uc744 \uc120\ud0dd\ud558\uc138\uc694',
    checkInconsistency: (promo) => checkPromoInconsistency(promo),
    getDisplayLabel: (promoName, promo) => {
      return `${promoName}${promo.promoId ? ` (${promo.promoId})` : ''}`;
    },
    filterMatch: (promoName, promo, searchText) => {
      return promoName.toLowerCase().includes(searchText);
    }
  });
}

function checkPromoInconsistency(promo) {
  if (promo.events.length < 2) return false;

  const sortedEvents = promoFunnel.sortEventsByFunnelOrder(promo.events);
  const firstData = sortedEvents[0].promoData;

  for (const event of sortedEvents.slice(1)) {
    for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
      const firstVal = firstData[field.key];
      const currVal = event.promoData[field.key];

      if (firstVal !== undefined && currVal !== undefined && firstVal !== currVal) {
        return true;
      }
    }
  }

  return false;
}

function renderPromoDiffView() {
  const tracker = promoFunnel.getTrackerData();

  renderFunnelDiff({
    trackerData: tracker,
    getColumns: () => promoFunnel.getColumns(),
    elements: {
      selectEl: _elements.promoDiffSelect,
      searchEl: _elements.promoDiffSearch,
      emptyEl: _elements.promoDiffEmpty,
      contentEl: _elements.promoDiffContent
    },
    compareFields: DEFAULT_PROMO_COMPARE_FIELDS,
    getItemDataField: (event, fieldKey) => event.promoData[fieldKey],
    getItemName: (promo) => promo.promoId || '',
    matchEventToColumn: (event, colKey) => event.eventName === colKey,
    checkInconsistency: (promo) => checkPromoInconsistency(promo),
    renderDiffHeaderExtra: (events) => {
      const sources = [...new Set(events.map(e => e.source))];
      const sourceBadges = sources.map(s =>
        `<span class="promo-source-badge ${s}">${s === 'item_scope' ? 'item_scope' : 'event_params'}</span>`
      ).join(' ');
      return `<div>${sourceBadges}</div>`;
    }
  });
}

// ===== Settings Modal =====

function renderPromoSettingsModal() {
  renderFunnelSettingsSteps({
    stepsListEl: _elements.promoFunnelStepsList,
    funnelTracker: promoFunnel,
    supportsSplitBy: false,
    onRerender: renderPromoSettingsModal
  });
}
