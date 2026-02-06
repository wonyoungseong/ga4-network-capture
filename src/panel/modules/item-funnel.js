/**
 * Item Funnel Module
 * Tracks ecommerce items through funnel events, renders matrix/items/diff views
 */

import { escapeHtml, showToast } from './ui-utils.js';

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

const ECOMMERCE_EVENTS = [
  'select_item', 'view_item', 'add_to_cart', 'remove_from_cart',
  'view_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase'
];

// ===== Internal State =====

let funnelConfig = {
  name: 'ecommerce',
  steps: JSON.parse(JSON.stringify(DEFAULT_ECOMMERCE_STEPS)),
  source: 'default'
};

const itemTracker = {
  items: {},
  events: [],
  clientId: '',
  sessionId: ''
};

const collectedParamValues = {};

let activeFunnelTab = 'flow';

// ===== DI references =====
let _elements = {};
let _getCurrentSchema = () => null;

/**
 * Initialize funnel module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references for funnel UI
 * @param {Function} deps.getCurrentSchema - Getter for current GTM schema
 */
export function initFunnel(deps) {
  _elements = deps.elements;
  _getCurrentSchema = deps.getCurrentSchema;
  setupFunnelListeners();
}

// ===== Exported for ECOMMERCE_EVENTS reference =====
export { ECOMMERCE_EVENTS };

// ===== Event Listeners =====

function setupFunnelListeners() {
  _elements.funnelTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.funnelTab;
      switchFunnelTab(tabId);
    });
  });

  _elements.btnFunnelSettings.addEventListener('click', () => {
    openFunnelSettingsModal();
  });

  _elements.funnelSettingsClose.addEventListener('click', () => {
    closeFunnelSettingsModal();
  });

  _elements.funnelSettingsModal.addEventListener('click', (e) => {
    if (e.target === _elements.funnelSettingsModal) {
      closeFunnelSettingsModal();
    }
  });

  _elements.btnAddStep.addEventListener('click', () => {
    addFunnelStep();
    renderFunnelSettingsModal();
  });

  _elements.btnResetFunnel.addEventListener('click', () => {
    resetFunnelConfig();
    renderFunnelSettingsModal();
  });

  _elements.btnSaveFunnel.addEventListener('click', () => {
    saveFunnelConfigFromModal();
    closeFunnelSettingsModal();
    renderCurrentFunnelView();
  });

  _elements.diffItemSearch.addEventListener('input', () => {
    updateDiffItemSelect();
  });

  _elements.diffItemSelect.addEventListener('change', () => {
    renderFunnelDiffView();
  });
}

// ===== Tab Navigation =====

function switchFunnelTab(tabId) {
  activeFunnelTab = tabId;

  _elements.funnelTabBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.funnelTab === tabId);
  });

  _elements.funnelTabFlow.classList.toggle('active', tabId === 'flow');
  _elements.funnelTabItems.classList.toggle('active', tabId === 'items');
  _elements.funnelTabDiff.classList.toggle('active', tabId === 'diff');

  renderCurrentFunnelView();
}

// ===== Config Persistence =====

export function loadFunnelConfig() {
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

function saveFunnelConfig() {
  localStorage.setItem('ga4_funnel_config', JSON.stringify(funnelConfig));
}

function resetFunnelConfig() {
  funnelConfig = {
    name: 'ecommerce',
    steps: JSON.parse(JSON.stringify(DEFAULT_ECOMMERCE_STEPS)),
    source: 'default'
  };
  localStorage.removeItem('ga4_funnel_config');
}

// ===== Step Management =====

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

function removeFunnelStep(stepId) {
  funnelConfig.steps = funnelConfig.steps.filter(s => s.id !== stepId);
  funnelConfig.steps.forEach((s, i) => s.order = i + 1);
}

// ===== Column / Event Helpers =====

function getFunnelColumns() {
  const columns = [];
  funnelConfig.steps.forEach(step => {
    if (step.splitBy?.enabled && step.splitBy.values?.length > 0) {
      step.splitBy.values.forEach(val => {
        columns.push({
          key: val, label: val, eventName: step.eventName,
          paramName: step.splitBy.paramName, paramValue: val
        });
      });
      columns.push({
        key: step.eventName, label: `${step.eventName} (\uae30\ud0c0)`,
        eventName: step.eventName, paramName: step.splitBy.paramName,
        paramValue: null, isFallback: true
      });
    } else {
      columns.push({
        key: step.eventName, label: step.label || step.eventName,
        eventName: step.eventName, paramName: null, paramValue: null
      });
    }
  });
  return columns;
}

export function getFunnelEventNames() {
  return [...new Set(funnelConfig.steps.map(s => s.eventName))];
}

function getColumnKey(eventName, eventParams) {
  const step = funnelConfig.steps.find(s => s.eventName === eventName);
  if (!step) return eventName;

  if (step.splitBy?.enabled && step.splitBy.paramName) {
    const paramData = eventParams?.[step.splitBy.paramName];
    const paramValue = paramData?.value !== undefined ? paramData.value : paramData;

    console.log(`[GA4 Capture] getColumnKey: event=${eventName}, paramName=${step.splitBy.paramName}, paramValue=${paramValue}, allowedValues=${step.splitBy.values.join(',')}`);

    if (paramValue && step.splitBy.values.includes(paramValue)) {
      return paramValue;
    }
  }
  return eventName;
}

function collectParamValuesFromEvent(eventName, eventParams) {
  if (!eventName || !eventParams) return;

  if (!collectedParamValues[eventName]) {
    collectedParamValues[eventName] = {};
  }

  for (const [paramName, paramData] of Object.entries(eventParams)) {
    const value = paramData?.value !== undefined ? paramData.value : paramData;
    if (value === undefined || value === null || value === '') continue;

    if (!collectedParamValues[eventName][paramName]) {
      collectedParamValues[eventName][paramName] = new Set();
    }
    collectedParamValues[eventName][paramName].add(String(value));
  }
}

function getCollectedParamValues(eventName, paramName) {
  const eventData = collectedParamValues[eventName];
  if (!eventData || !eventData[paramName]) return [];
  return Array.from(eventData[paramName]).sort();
}

// ===== Tracking =====

export function trackItemsFromRequest(request) {
  if (!request.parsed) return;

  const parsed = request.parsed;
  const funnelEvents = getFunnelEventNames();

  parsed.events.forEach(event => {
    if (ECOMMERCE_EVENTS.includes(event.name)) {
      collectParamValuesFromEvent(event.name, event.params);
    }

    if (!funnelEvents.includes(event.name)) return;
    const products = event.products || {};
    if (Object.keys(products).length === 0) return;

    const columnKey = getColumnKey(event.name, event.params);

    Object.values(products).forEach(product => {
      const itemId = product.ID || product.id || product.item_id || product['Item ID'];
      if (!itemId) return;

      if (!itemTracker.items[itemId]) {
        itemTracker.items[itemId] = {
          firstSeen: Date.now(),
          itemName: product.Name || product.nm || '',
          events: []
        };
      }

      itemTracker.items[itemId].events.push({
        eventName: event.name,
        columnKey: columnKey,
        eventAction: event.params?.event_action?.value || event.params?.event_action || '',
        pageLocation: parsed.common.dl || '',
        timestamp: Date.parse(request.timestamp) || Date.now(),
        itemData: { ...product }
      });
    });

    itemTracker.events.push({
      eventName: event.name,
      columnKey: columnKey,
      timestamp: Date.parse(request.timestamp) || Date.now(),
      products: { ...products }
    });
  });

  updateFunnelStats();
}

export function clearItemTracker() {
  itemTracker.items = {};
  itemTracker.events = [];
  itemTracker.clientId = '';
  itemTracker.sessionId = '';
  for (const key in collectedParamValues) {
    delete collectedParamValues[key];
  }
  updateFunnelStats();
}

// ===== Stats =====

function updateFunnelStats() {
  const itemCount = Object.keys(itemTracker.items).length;
  const eventCount = itemTracker.events.length;
  _elements.funnelStats.textContent = `\uc544\uc774\ud15c: ${itemCount}\uac1c | \uc774\ubca4\ud2b8: ${eventCount}\uac74`;
}

// ===== Rendering =====

export function renderCurrentFunnelView() {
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

function renderFunnelFlowView() {
  const items = Object.entries(itemTracker.items);

  if (items.length === 0) {
    _elements.funnelFlowEmpty.style.display = 'block';
    _elements.funnelFlowContent.style.display = 'none';
    return;
  }

  _elements.funnelFlowEmpty.style.display = 'none';
  _elements.funnelFlowContent.style.display = 'block';

  const allColumns = getFunnelColumns();
  const columns = allColumns.filter(col => {
    return items.some(([, item]) => item.events.some(e => e.columnKey === col.key));
  });

  let headerHTML = '<tr><th class="col-item-id">Item ID</th><th class="col-item-name">Item Name</th>';
  columns.forEach(col => {
    headerHTML += `<th>${col.label}</th>`;
  });
  headerHTML += '</tr>';
  _elements.funnelMatrixHead.innerHTML = headerHTML;

  let bodyHTML = '';
  items.forEach(([itemId, item]) => {
    bodyHTML += `<tr>
      <td class="col-item-id" title="${itemId}">${itemId}</td>
      <td class="col-item-name" title="${item.itemName}">${item.itemName || '-'}</td>`;

    columns.forEach(col => {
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
  _elements.funnelMatrixBody.innerHTML = bodyHTML;
}

function renderFunnelItemsView() {
  const items = Object.entries(itemTracker.items);

  if (items.length === 0) {
    _elements.funnelItemsEmpty.style.display = 'block';
    _elements.funnelItemsContent.style.display = 'none';
    return;
  }

  _elements.funnelItemsEmpty.style.display = 'none';
  _elements.funnelItemsContent.style.display = 'block';

  let html = '';
  items.forEach(([itemId, item]) => {
    const sortedEvents = [...item.events].sort((a, b) => a.timestamp - b.timestamp);

    html += `
      <div class="funnel-item-card">
        <div class="funnel-item-card-header">
          <div class="funnel-item-card-title">
            <span class="funnel-item-id">${itemId}</span>
            <span class="funnel-item-name">${item.itemName || ''}</span>
          </div>
          <span class="funnel-item-event-count">${sortedEvents.length}\uac74\uc758 \uc774\ubca4\ud2b8</span>
        </div>
        <div class="funnel-item-card-body">
          <div class="funnel-event-timeline">
            ${sortedEvents.map(event => {
              const time = new Date(event.timestamp).toLocaleTimeString();
              let pagePath = event.pageLocation;
              try { pagePath = new URL(event.pageLocation).pathname; } catch (e) {}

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

  _elements.funnelItemsContent.innerHTML = html;
}

// ===== Diff View =====

function updateDiffItemSelect() {
  const currentSelection = _elements.diffItemSelect.value;
  const searchText = (_elements.diffItemSearch.value || '').toLowerCase().trim();
  const items = Object.entries(itemTracker.items);

  const filteredItems = items.filter(([itemId, item]) => {
    if (!searchText) return true;
    const itemIdLower = itemId.toLowerCase();
    const itemNameLower = (item.itemName || '').toLowerCase();
    return itemIdLower.includes(searchText) || itemNameLower.includes(searchText);
  });

  let optionsHTML = `<option value="">-- \uc544\uc774\ud15c\uc744 \uc120\ud0dd\ud558\uc138\uc694 (${filteredItems.length}/${items.length}) --</option>`;

  filteredItems.forEach(([itemId, item]) => {
    const hasInconsistency = checkItemInconsistency(item);
    const inconsistencyLabel = hasInconsistency ? '(\ubd88\uc77c\uce58) ' : '';
    const eventCountLabel = `[${item.events.length}\uac74]`;

    optionsHTML += `<option value="${itemId}" ${hasInconsistency ? 'class="has-inconsistency"' : ''}>
      ${inconsistencyLabel}${itemId} ${item.itemName ? `(${item.itemName})` : ''} ${eventCountLabel}
    </option>`;
  });

  _elements.diffItemSelect.innerHTML = optionsHTML;

  if (currentSelection && itemTracker.items[currentSelection]) {
    const isInFiltered = filteredItems.some(([id]) => id === currentSelection);
    if (isInFiltered) {
      _elements.diffItemSelect.value = currentSelection;
    }
  }
}

function getCompareFieldsFromSchema() {
  const schemaToKeyMap = {
    'item_id': 'ID', 'item_name': 'Name', 'item_brand': 'Brand',
    'item_category': 'Category', 'item_category2': 'Category2', 'item_category3': 'Category3',
    'item_category4': 'Category4', 'item_category5': 'Category5',
    'item_variant': 'Variant', 'price': 'Price', 'quantity': 'Quantity',
    'coupon': 'Coupon Code', 'index': 'Position', 'discount': 'Discount',
    'affiliation': 'Affiliation', 'item_list_name': 'List Name', 'item_list_id': 'List ID',
    'id': 'ID', 'name': 'Name', 'brand': 'Brand', 'category': 'Category', 'variant': 'Variant'
  };

  const defaultFields = [
    { key: 'ID', label: 'item_id' },
    { key: 'Name', label: 'item_name' },
    { key: 'Brand', label: 'item_brand' },
    { key: 'Category', label: 'item_category' },
    { key: 'Price', label: 'price' },
    { key: 'Quantity', label: 'quantity' },
    { key: 'Variant', label: 'item_variant' }
  ];

  const currentSchema = _getCurrentSchema();
  if (!currentSchema || !currentSchema.events) {
    console.log('[GA4 Capture] No schema loaded, using default item fields');
    return { fields: defaultFields, source: 'default' };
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
    return { fields: defaultFields, source: 'default' };
  }

  const fields = [];
  schemaItemProps.forEach(prop => {
    const key = schemaToKeyMap[prop] || prop;
    fields.push({ key: key, label: prop });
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

function sortEventsByFunnelOrder(events) {
  const stepOrder = {};
  funnelConfig.steps.forEach((step, idx) => {
    stepOrder[step.eventName] = idx;
  });

  ECOMMERCE_EVENTS.forEach((eventName, idx) => {
    if (stepOrder[eventName] === undefined) {
      stepOrder[eventName] = 100 + idx;
    }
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

function checkItemInconsistency(item) {
  if (item.events.length < 2) return false;

  const { fields: compareFields } = getCompareFieldsFromSchema();
  const sortedEvents = sortEventsByFunnelOrder(item.events);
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
  const selectedItemId = _elements.diffItemSelect.value;
  const currentSchema = _getCurrentSchema();

  if (!selectedItemId || !itemTracker.items[selectedItemId]) {
    _elements.funnelDiffEmpty.style.display = 'block';
    _elements.funnelDiffContent.style.display = 'none';
    return;
  }

  _elements.funnelDiffEmpty.style.display = 'none';
  _elements.funnelDiffContent.style.display = 'block';

  const item = itemTracker.items[selectedItemId];
  const funnelColumns = getFunnelColumns();

  const eventGroups = {};
  item.events.forEach(event => {
    const key = event.columnKey;
    const matchingColumn = funnelColumns.find(col => col.key === key);
    if (!matchingColumn) return;

    if (!eventGroups[key]) {
      eventGroups[key] = [];
    }
    eventGroups[key].push(event);
  });

  const activeColumns = funnelColumns.filter(col => eventGroups[col.key]);
  const { fields: compareFields, source: fieldSource } = getCompareFieldsFromSchema();

  const hasInconsistency = checkItemInconsistency(item);
  const statusClass = hasInconsistency ? 'inconsistent' : 'consistent';
  const statusText = hasInconsistency ? '\ubd88\uc77c\uce58 \ubc1c\uacac' : '\uc77c\uad00\uc131 \ud655\uc778\ub428';

  const schemaInfo = fieldSource === 'schema'
    ? `(\uc2a4\ud0a4\ub9c8: ${currentSchema.containerName}, ${compareFields.length}\uac1c \ud544\ub4dc)`
    : '(\uae30\ubcf8 \ud544\ub4dc \uc0ac\uc6a9 - \uc2a4\ud0a4\ub9c8\uc5d0 items \uc815\uc758 \uc5c6\uc74c)';

  const headerCells = activeColumns.map(col => {
    const events = eventGroups[col.key];
    const count = events.length;
    const paths = events.map(e => {
      try { return new URL(e.pageLocation).pathname; } catch { return e.pageLocation; }
    });
    const uniquePaths = [...new Set(paths)];

    let urlDisplay = '';
    if (uniquePaths.length === 1) {
      urlDisplay = `<span class="event-page-label">${uniquePaths[0]}</span>`;
    } else if (uniquePaths.length > 1) {
      urlDisplay = `
        <details class="event-url-dropdown">
          <summary class="event-page-label">${uniquePaths.length}\uac1c \ud398\uc774\uc9c0</summary>
          <ul class="event-url-list">
            ${uniquePaths.map(p => `<li>${p}</li>`).join('')}
          </ul>
        </details>
      `;
    }

    return `
      <th class="event-header-cell">
        <span class="event-name-label">${col.label}${count > 1 ? ` (${count})` : ''}</span>
        ${urlDisplay}
      </th>
    `;
  }).join('');

  const bodyRows = compareFields.map(field => {
    const cellValues = activeColumns.map(col => {
      const events = eventGroups[col.key];
      const values = events.map(e => e.itemData[field.key]).filter(v => v !== undefined && v !== '');
      const uniqueValues = [...new Set(values)];

      if (uniqueValues.length === 0) {
        return { value: null, isInconsistent: false };
      } else if (uniqueValues.length === 1) {
        return { value: uniqueValues[0], isInconsistent: false };
      } else {
        return { value: uniqueValues.join(' / '), isInconsistent: true };
      }
    });

    const allNonEmpty = cellValues.filter(c => c.value !== null).map(c => c.value);
    const uniqueAcrossEvents = [...new Set(allNonEmpty)];
    const hasCrossEventInconsistency = uniqueAcrossEvents.length > 1;

    return `
      <tr>
        <td class="param-col">${field.label}</td>
        ${cellValues.map((cell, idx) => {
          if (cell.value === null) {
            return `<td class="event-col"><span class="diff-value missing">(\ubbf8\uc218\uc9d1)</span></td>`;
          }
          const isMismatch = cell.isInconsistent || (hasCrossEventInconsistency && idx > 0);
          return `<td class="event-col"><span class="diff-value ${isMismatch ? 'mismatch' : 'match'}">${cell.value}</span></td>`;
        }).join('')}
      </tr>
    `;
  }).join('');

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
            <th class="param-col">\ud30c\ub77c\ubbf8\ud130</th>
            ${headerCells}
          </tr>
        </thead>
        <tbody>
          ${bodyRows}
        </tbody>
      </table>
    </div>
  `;

  _elements.funnelDiffContent.innerHTML = html;
}

// ===== Settings Modal =====

function openFunnelSettingsModal() {
  renderFunnelSettingsModal();
  _elements.funnelSettingsModal.classList.add('visible');
}

function closeFunnelSettingsModal() {
  _elements.funnelSettingsModal.classList.remove('visible');
}

function renderFunnelSettingsModal() {
  let html = '';

  funnelConfig.steps.forEach((step, index) => {
    const splitEnabled = step.splitBy?.enabled || false;
    const splitParamName = step.splitBy?.paramName || 'event_action';
    const splitValues = step.splitBy?.values || [];

    const suggestedValues = getCollectedParamValues(step.eventName, splitParamName)
      .filter(v => !splitValues.includes(v));

    html += `
      <div class="funnel-step-item" data-step-id="${step.id}" data-event-name="${step.eventName}">
        <div class="step-drag-handle">&#8942;&#8942;</div>
        <div class="step-main">
          <input type="text" class="step-event-name" value="${step.eventName}" placeholder="\uc774\ubca4\ud2b8 \uc774\ub984">
          <label class="step-split-toggle">
            <input type="checkbox" class="step-split-enabled" ${splitEnabled ? 'checked' : ''}>
            <span>\ud30c\ub77c\ubbf8\ud130\ub85c \uad6c\ubd84</span>
          </label>
          <div class="step-split-config ${splitEnabled ? 'visible' : ''}">
            <input type="text" class="step-param-name" value="${splitParamName}" placeholder="\ud30c\ub77c\ubbf8\ud130 \uc774\ub984">
            <div class="step-values">
              ${splitValues.map(val => `
                <span class="step-value-tag">${val} <button class="btn-remove-value" data-value="${val}">&times;</button></span>
              `).join('')}
              <input type="text" class="step-add-value" placeholder="\uac12 \ucd94\uac00 (Enter)">
            </div>
            ${suggestedValues.length > 0 ? `
              <div class="step-suggestions">
                <span class="suggestions-label">\uc218\uc9d1\ub41c \uac12:</span>
                ${suggestedValues.map(val => `
                  <button class="btn-suggestion" data-value="${val}" title="\ud074\ub9ad\ud558\uc5ec \ucd94\uac00">${val}</button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        </div>
        <button class="btn-remove-step" data-step-id="${step.id}">&#128465;</button>
      </div>
    `;
  });

  _elements.funnelStepsList.innerHTML = html;
  setupFunnelSettingsModalListeners();
}

function setupFunnelSettingsModalListeners() {
  _elements.funnelStepsList.querySelectorAll('.btn-remove-step').forEach(btn => {
    btn.addEventListener('click', () => {
      const stepId = btn.dataset.stepId;
      removeFunnelStep(stepId);
      renderFunnelSettingsModal();
    });
  });

  _elements.funnelStepsList.querySelectorAll('.step-split-enabled').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
      const stepItem = e.target.closest('.funnel-step-item');
      const configDiv = stepItem.querySelector('.step-split-config');
      configDiv.classList.toggle('visible', e.target.checked);
    });
  });

  _elements.funnelStepsList.querySelectorAll('.btn-remove-value').forEach(btn => {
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

  _elements.funnelStepsList.querySelectorAll('.step-add-value').forEach(input => {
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

  _elements.funnelStepsList.querySelectorAll('.btn-suggestion').forEach(btn => {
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

  _elements.funnelStepsList.querySelectorAll('.step-param-name').forEach(input => {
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

function saveFunnelConfigFromModal() {
  const stepItems = _elements.funnelStepsList.querySelectorAll('.funnel-step-item');

  const newSteps = [];
  stepItems.forEach((item, index) => {
    const stepId = item.dataset.stepId;
    const eventName = item.querySelector('.step-event-name').value.trim();
    const splitEnabled = item.querySelector('.step-split-enabled').checked;
    const paramName = item.querySelector('.step-param-name').value.trim() || 'event_action';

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
