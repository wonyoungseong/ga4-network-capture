/**
 * Promo Funnel Module
 * Tracks promotions through view_promotion → select_promotion → view_promotion_detail
 * Groups by promotion_name, supports item_scope vs event_params cross-source comparison
 */

import { escapeHtml, showToast } from './ui-utils.js';
import {
  PROMOTION_EVENTS,
  DEFAULT_PROMO_COMPARE_FIELDS
} from '../../utils/ga4-constants.js';

// ===== Constants =====

const DEFAULT_PROMO_STEPS = [
  { id: 'promo_step_1', eventName: 'view_promotion', label: 'view_promotion', order: 1 },
  { id: 'promo_step_2', eventName: 'select_promotion', label: 'select_promotion', order: 2 },
  { id: 'promo_step_3', eventName: 'view_promotion_detail', label: 'view_promotion_detail', order: 3 }
];

// ===== Internal State =====

let promoFunnelConfig = {
  name: 'promotion',
  steps: JSON.parse(JSON.stringify(DEFAULT_PROMO_STEPS)),
  source: 'default'
};

const promoTracker = {
  promos: {},   // { promoName: { firstSeen, promoId, events[] } }
  events: []
};

let activePromoTab = 'flow';

// ===== DI references =====
let _elements = {};

/**
 * Initialize promo funnel module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references for promo funnel UI
 */
export function initPromoFunnel(deps) {
  _elements = deps.elements;
  setupPromoFunnelListeners();
}

// ===== Event Listeners =====

function setupPromoFunnelListeners() {
  _elements.promoTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.promoTab;
      switchPromoTab(tabId);
    });
  });

  _elements.btnPromoFunnelSettings.addEventListener('click', () => {
    openPromoSettingsModal();
  });

  _elements.promoFunnelSettingsClose.addEventListener('click', () => {
    closePromoSettingsModal();
  });

  _elements.promoFunnelSettingsModal.addEventListener('click', (e) => {
    if (e.target === _elements.promoFunnelSettingsModal) {
      closePromoSettingsModal();
    }
  });

  _elements.btnPromoAddStep.addEventListener('click', () => {
    addPromoStep();
    renderPromoSettingsModal();
  });

  _elements.btnPromoResetFunnel.addEventListener('click', () => {
    resetPromoFunnelConfig();
    renderPromoSettingsModal();
  });

  _elements.btnPromoSaveFunnel.addEventListener('click', () => {
    savePromoConfigFromModal();
    closePromoSettingsModal();
    renderCurrentPromoView();
  });

  _elements.promoDiffSearch.addEventListener('input', () => {
    updatePromoDiffSelect();
  });

  _elements.promoDiffSelect.addEventListener('change', () => {
    renderPromoDiffView();
  });
}

// ===== Tab Navigation =====

function switchPromoTab(tabId) {
  activePromoTab = tabId;

  _elements.promoTabBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.promoTab === tabId);
  });

  _elements.promoTabFlow.classList.toggle('active', tabId === 'flow');
  _elements.promoTabItems.classList.toggle('active', tabId === 'items');
  _elements.promoTabDiff.classList.toggle('active', tabId === 'diff');

  renderCurrentPromoView();
}

// ===== Config Persistence =====

export function loadPromoFunnelConfig() {
  const saved = localStorage.getItem('ga4_promo_funnel_config');
  if (saved) {
    try {
      promoFunnelConfig = JSON.parse(saved);
      promoFunnelConfig.source = 'custom';
      console.log('[GA4 Capture] Promo funnel config loaded from storage');
    } catch (e) {
      console.error('[GA4 Capture] Failed to load promo funnel config:', e);
      resetPromoFunnelConfig();
    }
  }
}

function savePromoFunnelConfig() {
  localStorage.setItem('ga4_promo_funnel_config', JSON.stringify(promoFunnelConfig));
}

function resetPromoFunnelConfig() {
  promoFunnelConfig = {
    name: 'promotion',
    steps: JSON.parse(JSON.stringify(DEFAULT_PROMO_STEPS)),
    source: 'default'
  };
  localStorage.removeItem('ga4_promo_funnel_config');
}

// ===== Step Management =====

function addPromoStep(eventName = '', order = null) {
  const newStep = {
    id: `promo_step_${Date.now()}`,
    eventName: eventName,
    label: eventName,
    order: order || promoFunnelConfig.steps.length + 1
  };
  promoFunnelConfig.steps.push(newStep);
}

function removePromoStep(stepId) {
  promoFunnelConfig.steps = promoFunnelConfig.steps.filter(s => s.id !== stepId);
  promoFunnelConfig.steps.forEach((s, i) => s.order = i + 1);
}

// ===== Column / Event Helpers =====

function getPromoColumns() {
  return promoFunnelConfig.steps.map(step => ({
    key: step.eventName,
    label: step.label || step.eventName,
    eventName: step.eventName
  }));
}

function getPromoEventNames() {
  return [...new Set(promoFunnelConfig.steps.map(s => s.eventName))];
}

// ===== Tracking =====

/**
 * Helper: get a param value from event.params (handles {value:...} wrapper)
 */
function getParamValue(params, key) {
  if (!params || !params[key]) return '';
  const p = params[key];
  const v = p?.value !== undefined ? p.value : p;
  return v !== undefined && v !== null ? String(v) : '';
}

/**
 * GA4 compressed product promotion field abbreviations.
 * pr1=pi614164693280~pn프로모명~csMain Banner~cn크리에이티브
 * After PRODUCT_ABBREV_TO_DISPLAY mapping: promotion_id, promotion_name, creative_slot, creative_name
 * Before mapping (legacy/fallback): pi, pn, cs, cn
 */
const PROMO_FIELD_ABBREV = {
  promotion_id: 'pi',
  promotion_name: 'pn',
  creative_name: 'cn',
  creative_slot: 'cs',
  item_id: 'id',
  item_name: 'nm'
};

/**
 * Get a promotion-related field from a parsed product object.
 * Checks display name first (after PRODUCT_ABBREV_TO_DISPLAY mapping),
 * then falls back to raw abbreviated key (for older cached data).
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

/**
 * Extract promotion data from a captured request.
 *
 * Data sources vary by event:
 *  - view_promotion / select_promotion:
 *      1) item-scope custom dimensions (product.promotion_name)
 *      2) event params (ep.promotion_name)  ← fallback
 *  - view_promotion_detail:
 *      event params  view_event_name → promotion_name
 *                    view_event_code → promotion_id
 */
export function trackPromosFromRequest(request) {
  if (!request.parsed) return;

  const parsed = request.parsed;
  const promoEventNames = getPromoEventNames();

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

      if (!promoTracker.promos[promoName]) {
        promoTracker.promos[promoName] = { firstSeen: timestamp, promoId, events: [] };
      }

      const promoData = { promotion_id: promoId, promotion_name: promoName };
      for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
        if (promoData[field.key] !== undefined) continue;
        const val = getParamValue(event.params, field.key);
        if (val) promoData[field.key] = val;
      }

      promoTracker.promos[promoName].events.push({
        eventName: event.name, timestamp, pageLocation, source: 'event_params', promoData
      });
      promoTracker.events.push({ eventName: event.name, promoName, timestamp });

    } else {
      // --- view_promotion / select_promotion ---
      const products = event.products || {};
      const productList = Object.values(products);

      // Event-param fallback
      const eventPromoName = (
        getParamValue(event.params, 'promotion_name') ||
        getParamValue(event.params, 'creative_name')
      ).trim();
      const eventPromoId = getParamValue(event.params, 'promotion_id').trim();

      let tracked = false;

      if (productList.length > 0) {
        productList.forEach(product => {
          // Extract promotion_name: display name → abbreviated key → event param
          let promoName = getProductPromoField(product, 'promotion_name', 'pn');
          let source = 'item_scope';

          if (!promoName && eventPromoName) {
            promoName = eventPromoName;
            source = 'event_params';
          }
          if (!promoName) return;

          const promoId = getProductPromoField(product, 'promotion_id', 'pi') || eventPromoId;

          if (!promoTracker.promos[promoName]) {
            promoTracker.promos[promoName] = { firstSeen: timestamp, promoId, events: [] };
          }

          // Build promoData from product fields
          const promoData = {};
          for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
            const val = getProductPromoField(product, field.key, PROMO_FIELD_ABBREV[field.key]);
            if (val) promoData[field.key] = val;
          }
          // Display-name fallbacks for item_id / item_name
          if (!promoData.item_id) {
            promoData.item_id = product.ID || product.id || product.item_id || '';
          }
          if (!promoData.item_name) {
            promoData.item_name = product.Name || product.nm || product.item_name || '';
          }
          // Fill still-missing fields from event params
          for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
            if (promoData[field.key]) continue;
            const val = getParamValue(event.params, field.key);
            if (val) promoData[field.key] = val;
          }

          promoTracker.promos[promoName].events.push({
            eventName: event.name, timestamp, pageLocation, source, promoData
          });
          promoTracker.events.push({ eventName: event.name, promoName, timestamp });
          tracked = true;
        });
      }

      // No products matched → use event params only
      if (!tracked && eventPromoName) {
        const promoName = eventPromoName;
        if (!promoTracker.promos[promoName]) {
          promoTracker.promos[promoName] = { firstSeen: timestamp, promoId: eventPromoId, events: [] };
        }

        const promoData = { promotion_name: promoName };
        if (eventPromoId) promoData.promotion_id = eventPromoId;
        for (const field of DEFAULT_PROMO_COMPARE_FIELDS) {
          if (promoData[field.key]) continue;
          const val = getParamValue(event.params, field.key);
          if (val) promoData[field.key] = val;
        }

        promoTracker.promos[promoName].events.push({
          eventName: event.name, timestamp, pageLocation, source: 'event_params', promoData
        });
        promoTracker.events.push({ eventName: event.name, promoName, timestamp });
      }
    }
  });

  updatePromoStats();
}

export function clearPromoTracker() {
  promoTracker.promos = {};
  promoTracker.events = [];
  updatePromoStats();
}

// ===== Stats =====

function updatePromoStats() {
  const promoCount = Object.keys(promoTracker.promos).length;
  const eventCount = promoTracker.events.length;
  if (_elements.promoFunnelStats) {
    _elements.promoFunnelStats.textContent = `프로모션: ${promoCount}개 | 이벤트: ${eventCount}건`;
  }
}

// ===== Rendering =====

export function renderCurrentPromoView() {
  updatePromoStats();
  updatePromoDiffSelect();

  switch (activePromoTab) {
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
  const promos = Object.entries(promoTracker.promos);

  if (promos.length === 0) {
    _elements.promoFlowEmpty.style.display = 'block';
    _elements.promoFlowContent.style.display = 'none';
    return;
  }

  _elements.promoFlowEmpty.style.display = 'none';
  _elements.promoFlowContent.style.display = 'block';

  const allColumns = getPromoColumns();
  // Only show columns that have data
  const columns = allColumns.filter(col => {
    return promos.some(([, promo]) => promo.events.some(e => e.eventName === col.key));
  });

  let headerHTML = '<tr><th class="col-item-id">Promotion Name</th><th class="col-item-name">Promotion ID</th>';
  columns.forEach(col => {
    headerHTML += `<th>${escapeHtml(col.label)}</th>`;
  });
  headerHTML += '</tr>';
  _elements.promoMatrixHead.innerHTML = headerHTML;

  let bodyHTML = '';
  promos.forEach(([promoName, promo]) => {
    bodyHTML += `<tr>
      <td class="col-item-id" title="${escapeHtml(promoName)}">${escapeHtml(promoName)}</td>
      <td class="col-item-name" title="${escapeHtml(promo.promoId)}">${escapeHtml(promo.promoId) || '-'}</td>`;

    columns.forEach(col => {
      const matchingEvents = promo.events.filter(e => e.eventName === col.key);
      const count = matchingEvents.length;

      if (count > 0) {
        const sourceBadges = [...new Set(matchingEvents.map(e => e.source))].map(s =>
          `<span class="promo-source-badge ${s}">${s === 'item_scope' ? 'item' : 'param'}</span>`
        ).join('');
        if (count > 1) {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span> <span class="funnel-cell-count">(${count})</span> ${sourceBadges}</td>`;
        } else {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span> ${sourceBadges}</td>`;
        }
      } else {
        bodyHTML += `<td><span class="funnel-cell-empty">-</span></td>`;
      }
    });

    bodyHTML += '</tr>';
  });
  _elements.promoMatrixBody.innerHTML = bodyHTML;
}

// ----- Items View (Cards per promotion) -----

function renderPromoItemsView() {
  const promos = Object.entries(promoTracker.promos);

  if (promos.length === 0) {
    _elements.promoItemsEmpty.style.display = 'block';
    _elements.promoItemsContent.style.display = 'none';
    return;
  }

  _elements.promoItemsEmpty.style.display = 'none';
  _elements.promoItemsContent.style.display = 'block';

  let html = '';
  promos.forEach(([promoName, promo]) => {
    const sortedEvents = [...promo.events].sort((a, b) => a.timestamp - b.timestamp);

    html += `
      <div class="funnel-item-card">
        <div class="funnel-item-card-header">
          <div class="funnel-item-card-title">
            <span class="funnel-item-id">${escapeHtml(promoName)}</span>
            <span class="funnel-item-name">${escapeHtml(promo.promoId) || ''}</span>
          </div>
          <span class="funnel-item-event-count">${sortedEvents.length}건의 이벤트</span>
        </div>
        <div class="funnel-item-card-body">
          <div class="funnel-event-timeline">
            ${sortedEvents.map(event => {
              const time = new Date(event.timestamp).toLocaleTimeString();
              let pagePath = event.pageLocation;
              try { pagePath = new URL(event.pageLocation).pathname; } catch (e) {}

              const sourceBadge = `<span class="promo-source-badge ${event.source}">${event.source === 'item_scope' ? 'item' : 'param'}</span>`;

              const params = [];
              if (event.promoData.creative_name) params.push(`creative=${event.promoData.creative_name}`);
              if (event.promoData.item_id) params.push(`item=${event.promoData.item_id}`);

              return `
                <div class="funnel-event-item">
                  <span class="funnel-event-time">${time}</span>
                  <span class="funnel-event-name">[${escapeHtml(event.eventName)}]</span>
                  ${sourceBadge}
                  <span class="funnel-event-page">${escapeHtml(pagePath)}</span>
                  ${params.length > 0 ? `<span class="funnel-event-params">${escapeHtml(params.join(', '))}</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  });

  _elements.promoItemsContent.innerHTML = html;
}

// ----- Diff View (Consistency Check) -----

function updatePromoDiffSelect() {
  const currentSelection = _elements.promoDiffSelect.value;
  const searchText = (_elements.promoDiffSearch.value || '').toLowerCase().trim();
  const promos = Object.entries(promoTracker.promos);

  const filteredPromos = promos.filter(([promoName]) => {
    if (!searchText) return true;
    return promoName.toLowerCase().includes(searchText);
  });

  let optionsHTML = `<option value="">-- 프로모션을 선택하세요 (${filteredPromos.length}/${promos.length}) --</option>`;

  filteredPromos.forEach(([promoName, promo]) => {
    const hasInconsistency = checkPromoInconsistency(promo);
    const inconsistencyLabel = hasInconsistency ? '(불일치) ' : '';
    const eventCountLabel = `[${promo.events.length}건]`;

    optionsHTML += `<option value="${escapeHtml(promoName)}" ${hasInconsistency ? 'class="has-inconsistency"' : ''}>
      ${inconsistencyLabel}${escapeHtml(promoName)} ${promo.promoId ? `(${escapeHtml(promo.promoId)})` : ''} ${eventCountLabel}
    </option>`;
  });

  _elements.promoDiffSelect.innerHTML = optionsHTML;

  if (currentSelection && promoTracker.promos[currentSelection]) {
    const isInFiltered = filteredPromos.some(([name]) => name === currentSelection);
    if (isInFiltered) {
      _elements.promoDiffSelect.value = currentSelection;
    }
  }
}

function checkPromoInconsistency(promo) {
  if (promo.events.length < 2) return false;

  const sortedEvents = sortPromoEventsByOrder(promo.events);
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

function sortPromoEventsByOrder(events) {
  const stepOrder = {};
  promoFunnelConfig.steps.forEach((step, idx) => {
    stepOrder[step.eventName] = idx;
  });

  return [...events].sort((a, b) => {
    const orderA = stepOrder[a.eventName] !== undefined ? stepOrder[a.eventName] : 999;
    const orderB = stepOrder[b.eventName] !== undefined ? stepOrder[b.eventName] : 999;

    if (orderA === orderB) {
      return a.timestamp - b.timestamp;
    }
    return orderA - orderB;
  });
}

function renderPromoDiffView() {
  const selectedPromoName = _elements.promoDiffSelect.value;

  if (!selectedPromoName || !promoTracker.promos[selectedPromoName]) {
    _elements.promoDiffEmpty.style.display = 'block';
    _elements.promoDiffContent.style.display = 'none';
    return;
  }

  _elements.promoDiffEmpty.style.display = 'none';
  _elements.promoDiffContent.style.display = 'block';

  const promo = promoTracker.promos[selectedPromoName];
  const promoColumns = getPromoColumns();

  // Group events by eventName
  const eventGroups = {};
  promo.events.forEach(event => {
    const key = event.eventName;
    const matchingColumn = promoColumns.find(col => col.key === key);
    if (!matchingColumn) return;

    if (!eventGroups[key]) {
      eventGroups[key] = [];
    }
    eventGroups[key].push(event);
  });

  const activeColumns = promoColumns.filter(col => eventGroups[col.key]);
  const compareFields = DEFAULT_PROMO_COMPARE_FIELDS;

  const hasInconsistency = checkPromoInconsistency(promo);
  const statusClass = hasInconsistency ? 'inconsistent' : 'consistent';
  const statusText = hasInconsistency ? '불일치 발견' : '일관성 확인됨';

  const headerCells = activeColumns.map(col => {
    const events = eventGroups[col.key];
    const count = events.length;
    const sources = [...new Set(events.map(e => e.source))];
    const sourceBadges = sources.map(s =>
      `<span class="promo-source-badge ${s}">${s === 'item_scope' ? 'item_scope' : 'event_params'}</span>`
    ).join(' ');

    const paths = events.map(e => {
      try { return new URL(e.pageLocation).pathname; } catch { return e.pageLocation; }
    });
    const uniquePaths = [...new Set(paths)];

    let urlDisplay = '';
    if (uniquePaths.length === 1) {
      urlDisplay = `<span class="event-page-label">${escapeHtml(uniquePaths[0])}</span>`;
    } else if (uniquePaths.length > 1) {
      urlDisplay = `
        <details class="event-url-dropdown">
          <summary class="event-page-label">${uniquePaths.length}개 페이지</summary>
          <ul class="event-url-list">
            ${uniquePaths.map(p => `<li>${escapeHtml(p)}</li>`).join('')}
          </ul>
        </details>
      `;
    }

    return `
      <th class="event-header-cell">
        <span class="event-name-label">${escapeHtml(col.label)}${count > 1 ? ` (${count})` : ''}</span>
        <div>${sourceBadges}</div>
        ${urlDisplay}
      </th>
    `;
  }).join('');

  const bodyRows = compareFields.map(field => {
    const cellValues = activeColumns.map(col => {
      const events = eventGroups[col.key];
      const values = events.map(e => e.promoData[field.key]).filter(v => v !== undefined && v !== '');
      const uniqueValues = [...new Set(values)];
      const sources = [...new Set(events.map(e => e.source))];

      if (uniqueValues.length === 0) {
        return { value: null, isInconsistent: false, sources };
      } else if (uniqueValues.length === 1) {
        return { value: uniqueValues[0], isInconsistent: false, sources };
      } else {
        return { value: uniqueValues.join(' / '), isInconsistent: true, sources };
      }
    });

    const allNonEmpty = cellValues.filter(c => c.value !== null).map(c => c.value);
    const uniqueAcrossEvents = [...new Set(allNonEmpty)];
    const hasCrossEventInconsistency = uniqueAcrossEvents.length > 1;

    return `
      <tr>
        <td class="param-col">${escapeHtml(field.label)}</td>
        ${cellValues.map((cell, idx) => {
          if (cell.value === null) {
            return `<td class="event-col"><span class="diff-value missing">(미수집)</span></td>`;
          }
          const isMismatch = cell.isInconsistent || (hasCrossEventInconsistency && idx > 0);
          return `<td class="event-col"><span class="diff-value ${isMismatch ? 'mismatch' : 'match'}">${escapeHtml(String(cell.value))}</span></td>`;
        }).join('')}
      </tr>
    `;
  }).join('');

  const html = `
    <div class="funnel-diff-card">
      <div class="funnel-diff-card-header">
        <div class="funnel-diff-title">
          <span class="funnel-item-id">${escapeHtml(selectedPromoName)}</span>
          <span class="funnel-item-name">${escapeHtml(promo.promoId) || ''}</span>
        </div>
        <span class="funnel-diff-status ${statusClass}">${hasInconsistency ? '&#9888; ' : '&#10003; '}${statusText}</span>
      </div>
      <table class="funnel-diff-table">
        <thead>
          <tr>
            <th class="param-col">파라미터</th>
            ${headerCells}
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
        </tbody>
      </table>
    </div>
  `;

  _elements.promoDiffContent.innerHTML = html;
}

// ===== Settings Modal =====

function openPromoSettingsModal() {
  renderPromoSettingsModal();
  _elements.promoFunnelSettingsModal.classList.add('visible');
}

function closePromoSettingsModal() {
  _elements.promoFunnelSettingsModal.classList.remove('visible');
}

function renderPromoSettingsModal() {
  let html = '';

  promoFunnelConfig.steps.forEach((step) => {
    html += `
      <div class="funnel-step-item" data-step-id="${step.id}">
        <div class="step-drag-handle">&#8942;&#8942;</div>
        <div class="step-main">
          <input type="text" class="step-event-name" value="${escapeHtml(step.eventName)}" placeholder="이벤트 이름">
        </div>
        <button class="btn-remove-step" data-step-id="${step.id}">&#128465;</button>
      </div>
    `;
  });

  _elements.promoFunnelStepsList.innerHTML = html;
  setupPromoSettingsModalListeners();
}

function setupPromoSettingsModalListeners() {
  _elements.promoFunnelStepsList.querySelectorAll('.btn-remove-step').forEach(btn => {
    btn.addEventListener('click', () => {
      removePromoStep(btn.dataset.stepId);
      renderPromoSettingsModal();
    });
  });
}

function savePromoConfigFromModal() {
  const stepItems = _elements.promoFunnelStepsList.querySelectorAll('.funnel-step-item');

  const newSteps = [];
  stepItems.forEach((item, index) => {
    const stepId = item.dataset.stepId;
    const eventName = item.querySelector('.step-event-name').value.trim();

    if (eventName) {
      newSteps.push({
        id: stepId,
        eventName: eventName,
        label: eventName,
        order: index + 1
      });
    }
  });

  promoFunnelConfig.steps = newSteps;
  promoFunnelConfig.source = 'custom';
  savePromoFunnelConfig();
}
