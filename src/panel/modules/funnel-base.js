/**
 * Funnel Base Module
 * Shared logic for item-funnel and promo-funnel: config management, tab switching,
 * matrix/items/diff rendering, and settings modal.
 *
 * Each concrete funnel creates an instance via createFunnelTracker(config)
 * and delegates rendering to the render* helpers.
 */

import { escapeHtml } from './ui-utils.js';

// ===================================================================
// createFunnelTracker  -- state + config management factory
// ===================================================================

/**
 * Factory that creates a funnel tracker with shared state management.
 *
 * @param {Object} config
 * @param {string}   config.name              - funnel name (e.g. 'ecommerce', 'promotion')
 * @param {string}   config.storageKey        - localStorage key for persistence
 * @param {Array}    config.defaultSteps      - default step definitions
 * @param {string}   config.stepIdPrefix      - prefix for generated step IDs (e.g. 'step_', 'promo_step_')
 * @param {boolean}  [config.supportsSplitBy] - whether steps can have splitBy configuration
 *
 * @returns {Object} tracker API
 */
export function createFunnelTracker(config) {
  const {
    name,
    storageKey,
    defaultSteps,
    stepIdPrefix = 'step_',
    supportsSplitBy = false
  } = config;

  // ----- Internal state -----
  let funnelConfig = {
    name,
    steps: JSON.parse(JSON.stringify(defaultSteps)),
    source: 'default'
  };

  const tracker = {
    items: {},   // keyed by item/promo identifier
    events: []
  };

  const collectedParamValues = {};  // only used when supportsSplitBy

  // ----- Config persistence -----

  function loadConfig() {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        funnelConfig = JSON.parse(saved);
        funnelConfig.source = 'custom';
        console.log(`[GA4 Capture] ${name} funnel config loaded from storage`);
      } catch (e) {
        console.error(`[GA4 Capture] Failed to load ${name} funnel config:`, e);
        resetConfig();
      }
    }
  }

  function saveConfig() {
    localStorage.setItem(storageKey, JSON.stringify(funnelConfig));
  }

  function resetConfig() {
    funnelConfig = {
      name,
      steps: JSON.parse(JSON.stringify(defaultSteps)),
      source: 'default'
    };
    localStorage.removeItem(storageKey);
  }

  // ----- Step management -----

  function addStep(eventName = '', order = null) {
    const newStep = {
      id: `${stepIdPrefix}${Date.now()}`,
      eventName,
      label: eventName,
      order: order || funnelConfig.steps.length + 1
    };
    if (supportsSplitBy) {
      newStep.splitBy = null;
    }
    funnelConfig.steps.push(newStep);
  }

  function removeStep(stepId) {
    funnelConfig.steps = funnelConfig.steps.filter(s => s.id !== stepId);
    funnelConfig.steps.forEach((s, i) => s.order = i + 1);
  }

  // ----- Column / Event helpers -----

  function getColumns() {
    const columns = [];
    funnelConfig.steps.forEach(step => {
      if (supportsSplitBy && step.splitBy?.enabled && step.splitBy.values?.length > 0) {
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

  function getEventNames() {
    return [...new Set(funnelConfig.steps.map(s => s.eventName))];
  }

  function getColumnKey(eventName, eventParams) {
    if (!supportsSplitBy) return eventName;

    const step = funnelConfig.steps.find(s => s.eventName === eventName);
    if (!step) return eventName;

    if (step.splitBy?.enabled && step.splitBy.paramName) {
      const paramData = eventParams?.[step.splitBy.paramName];
      const paramValue = paramData?.value !== undefined ? paramData.value : paramData;

      if (paramValue && step.splitBy.values.includes(paramValue)) {
        return paramValue;
      }
    }
    return eventName;
  }

  // ----- Collected param values (for splitBy suggestions) -----

  function collectParamValuesFromEvent(eventName, eventParams) {
    if (!supportsSplitBy || !eventName || !eventParams) return;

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

  // ----- Tracker data access -----

  function clearTracker() {
    tracker.items = {};
    tracker.events = [];
    for (const key in collectedParamValues) {
      delete collectedParamValues[key];
    }
  }

  function getTrackerData() {
    return tracker;
  }

  function getConfig() {
    return funnelConfig;
  }

  function setConfig(newConfig) {
    funnelConfig = newConfig;
  }

  // ----- Sort events by funnel order -----

  function sortEventsByFunnelOrder(events, fallbackEvents) {
    const stepOrder = {};
    funnelConfig.steps.forEach((step, idx) => {
      stepOrder[step.eventName] = idx;
    });

    if (fallbackEvents) {
      fallbackEvents.forEach((eventName, idx) => {
        if (stepOrder[eventName] === undefined) {
          stepOrder[eventName] = 100 + idx;
        }
      });
    }

    return [...events].sort((a, b) => {
      const orderA = stepOrder[a.eventName] !== undefined ? stepOrder[a.eventName] : 999;
      const orderB = stepOrder[b.eventName] !== undefined ? stepOrder[b.eventName] : 999;

      if (orderA === orderB) {
        return a.timestamp - b.timestamp;
      }
      return orderA - orderB;
    });
  }

  return {
    // Config
    loadConfig,
    saveConfig,
    resetConfig,
    getConfig,
    setConfig,
    // Steps
    addStep,
    removeStep,
    // Columns / Events
    getColumns,
    getEventNames,
    getColumnKey,
    // Param value collection (splitBy)
    collectParamValuesFromEvent,
    getCollectedParamValues,
    // Tracker
    clearTracker,
    getTrackerData,
    // Sorting
    sortEventsByFunnelOrder
  };
}

// ===================================================================
// setupFunnelTabs  -- common sub-tab switching logic
// ===================================================================

/**
 * Set up sub-tab click listeners and return a state accessor/mutator.
 *
 * @param {Object}   opts
 * @param {NodeList}  opts.tabBtns          - tab button elements
 * @param {Object}    opts.tabPanels        - { flow: el, items: el, diff: el }
 * @param {string}    opts.tabDataAttr      - dataset attribute name (e.g. 'funnelTab' or 'promoTab')
 * @param {Function}  opts.renderCallback   - called after tab switch
 * @returns {{ getActiveTab: Function, setActiveTab: Function }}
 */
export function setupFunnelTabs(opts) {
  const { tabBtns, tabPanels, tabDataAttr, renderCallback } = opts;
  let activeTab = 'flow';

  function switchTab(tabId) {
    activeTab = tabId;

    tabBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset[tabDataAttr] === tabId);
    });

    tabPanels.flow.classList.toggle('active', tabId === 'flow');
    tabPanels.items.classList.toggle('active', tabId === 'items');
    tabPanels.diff.classList.toggle('active', tabId === 'diff');

    renderCallback();
  }

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset[tabDataAttr]);
    });
  });

  return {
    getActiveTab: () => activeTab,
    setActiveTab: (id) => { activeTab = id; }
  };
}

// ===================================================================
// renderFunnelMatrix  -- flow/matrix view
// ===================================================================

/**
 * @param {Object}   opts
 * @param {Object}   opts.trackerData        - { items: {...} }
 * @param {Function} opts.getColumns         - returns column definitions
 * @param {Object}   opts.elements           - { emptyEl, contentEl, theadEl, tbodyEl }
 * @param {Object}   opts.labels             - { idHeader, nameHeader }
 * @param {Function} opts.getItemId          - (itemId) => display id
 * @param {Function} opts.getItemName        - (item) => display name
 * @param {Function} opts.matchEvent         - (event, colKey) => boolean - matches event to column
 * @param {Function} [opts.renderCellExtra]  - (matchingEvents) => extra HTML for cell (e.g. source badges)
 */
export function renderFunnelMatrix(opts) {
  const {
    trackerData, getColumns, elements, labels,
    getItemId, getItemName, matchEvent,
    renderCellExtra
  } = opts;

  const items = Object.entries(trackerData.items);

  if (items.length === 0) {
    elements.emptyEl.style.display = 'block';
    elements.contentEl.style.display = 'none';
    return;
  }

  elements.emptyEl.style.display = 'none';
  elements.contentEl.style.display = 'block';

  const allColumns = getColumns();
  // Only show columns that have data
  const columns = allColumns.filter(col =>
    items.some(([, item]) => item.events.some(e => matchEvent(e, col.key)))
  );

  let headerHTML = `<tr><th class="col-item-id">${escapeHtml(labels.idHeader)}</th><th class="col-item-name">${escapeHtml(labels.nameHeader)}</th>`;
  columns.forEach(col => {
    headerHTML += `<th>${escapeHtml(col.label)}</th>`;
  });
  headerHTML += '</tr>';
  elements.theadEl.innerHTML = headerHTML;

  let bodyHTML = '';
  items.forEach(([itemId, item]) => {
    const displayId = getItemId(itemId);
    const displayName = getItemName(item);

    bodyHTML += `<tr>
      <td class="col-item-id" title="${escapeHtml(displayId)}">${escapeHtml(displayId)}</td>
      <td class="col-item-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName) || '-'}</td>`;

    columns.forEach(col => {
      const matchingEvents = item.events.filter(e => matchEvent(e, col.key));
      const count = matchingEvents.length;

      if (count > 0) {
        const extra = renderCellExtra ? renderCellExtra(matchingEvents) : '';
        if (count > 1) {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span> <span class="funnel-cell-count">(${count})</span> ${extra}</td>`;
        } else {
          bodyHTML += `<td><span class="funnel-cell-check">&#10003;</span> ${extra}</td>`;
        }
      } else {
        bodyHTML += `<td><span class="funnel-cell-empty">-</span></td>`;
      }
    });

    bodyHTML += '</tr>';
  });
  elements.tbodyEl.innerHTML = bodyHTML;
}

// ===================================================================
// renderFunnelItems  -- item cards / timeline view
// ===================================================================

/**
 * @param {Object}   opts
 * @param {Object}   opts.trackerData          - { items: {...} }
 * @param {Object}   opts.elements             - { emptyEl, contentEl }
 * @param {Function} opts.getItemId            - (itemId) => display id
 * @param {Function} opts.getItemName          - (item) => display name
 * @param {Function} opts.renderEventDetails   - (event) => { params: string[], extraHtml: string }
 */
export function renderFunnelItems(opts) {
  const { trackerData, elements, getItemId, getItemName, renderEventDetails } = opts;

  const items = Object.entries(trackerData.items);

  if (items.length === 0) {
    elements.emptyEl.style.display = 'block';
    elements.contentEl.style.display = 'none';
    return;
  }

  elements.emptyEl.style.display = 'none';
  elements.contentEl.style.display = 'block';

  let html = '';
  items.forEach(([itemId, item]) => {
    const sortedEvents = [...item.events].sort((a, b) => a.timestamp - b.timestamp);
    const displayId = getItemId(itemId);
    const displayName = getItemName(item);

    html += `
      <div class="funnel-item-card">
        <div class="funnel-item-card-header">
          <div class="funnel-item-card-title">
            <span class="funnel-item-id">${escapeHtml(displayId)}</span>
            <span class="funnel-item-name">${escapeHtml(displayName)}</span>
          </div>
          <span class="funnel-item-event-count">${sortedEvents.length}\uac74\uc758 \uc774\ubca4\ud2b8</span>
        </div>
        <div class="funnel-item-card-body">
          <div class="funnel-event-timeline">
            ${sortedEvents.map(event => {
              const time = new Date(event.timestamp).toLocaleTimeString();
              let pagePath = event.pageLocation;
              try { pagePath = new URL(event.pageLocation).pathname; } catch (e) { /* keep raw */ }

              const details = renderEventDetails(event);
              const params = details.params || [];
              const extraHtml = details.extraHtml || '';

              return `
                <div class="funnel-event-item">
                  <span class="funnel-event-time">${time}</span>
                  <span class="funnel-event-name">[${escapeHtml(event.eventName)}]</span>
                  ${extraHtml}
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

  elements.contentEl.innerHTML = html;
}

// ===================================================================
// renderFunnelDiff  -- consistency comparison view
// ===================================================================

/**
 * @param {Object}   opts
 * @param {Object}   opts.trackerData            - { items: {...} }
 * @param {Function} opts.getColumns             - returns column definitions
 * @param {Object}   opts.elements               - { selectEl, searchEl, emptyEl, contentEl }
 * @param {Array}    opts.compareFields          - [{ key, label }, ...]
 * @param {Function} opts.getItemDataField       - (event, fieldKey) => value
 * @param {Function} opts.getItemName            - (item) => display name
 * @param {Function} opts.matchEventToColumn     - (event, colKey) => boolean
 * @param {Function} opts.checkInconsistency     - (item) => boolean
 * @param {string}   [opts.schemaInfo]           - schema info text for header
 * @param {Function} [opts.renderDiffHeaderExtra] - (colEvents) => extra HTML for header cell
 */
export function renderFunnelDiff(opts) {
  const {
    trackerData, getColumns, elements, compareFields,
    getItemDataField, getItemName, matchEventToColumn,
    checkInconsistency, schemaInfo,
    renderDiffHeaderExtra
  } = opts;

  const selectedId = elements.selectEl.value;

  if (!selectedId || !trackerData.items[selectedId]) {
    elements.emptyEl.style.display = 'block';
    elements.contentEl.style.display = 'none';
    return;
  }

  elements.emptyEl.style.display = 'none';
  elements.contentEl.style.display = 'block';

  const item = trackerData.items[selectedId];
  const funnelColumns = getColumns();

  // Group events by column key
  const eventGroups = {};
  item.events.forEach(event => {
    for (const col of funnelColumns) {
      if (matchEventToColumn(event, col.key)) {
        if (!eventGroups[col.key]) {
          eventGroups[col.key] = [];
        }
        eventGroups[col.key].push(event);
        break;
      }
    }
  });

  const activeColumns = funnelColumns.filter(col => eventGroups[col.key]);

  const hasInconsistency = checkInconsistency(item);
  const statusClass = hasInconsistency ? 'inconsistent' : 'consistent';
  const statusText = hasInconsistency ? '\ubd88\uc77c\uce58 \ubc1c\uacac' : '\uc77c\uad00\uc131 \ud655\uc778\ub428';

  const schemaLine = schemaInfo || '';

  // Header cells
  const headerCells = activeColumns.map(col => {
    const events = eventGroups[col.key];
    const count = events.length;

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
          <summary class="event-page-label">${uniquePaths.length}\uac1c \ud398\uc774\uc9c0</summary>
          <ul class="event-url-list">
            ${uniquePaths.map(p => `<li>${escapeHtml(p)}</li>`).join('')}
          </ul>
        </details>
      `;
    }

    const extraHtml = renderDiffHeaderExtra ? renderDiffHeaderExtra(events) : '';

    return `
      <th class="event-header-cell">
        <span class="event-name-label">${escapeHtml(col.label)}${count > 1 ? ` (${count})` : ''}</span>
        ${extraHtml}
        ${urlDisplay}
      </th>
    `;
  }).join('');

  // Body rows
  const bodyRows = compareFields.map(field => {
    const cellValues = activeColumns.map(col => {
      const events = eventGroups[col.key];
      const values = events.map(e => getItemDataField(e, field.key)).filter(v => v !== undefined && v !== '');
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
        <td class="param-col">${escapeHtml(field.label)}</td>
        ${cellValues.map((cell, idx) => {
          if (cell.value === null) {
            return `<td class="event-col"><span class="diff-value missing">(\ubbf8\uc218\uc9d1)</span></td>`;
          }
          const isMismatch = cell.isInconsistent || (hasCrossEventInconsistency && idx > 0);
          return `<td class="event-col"><span class="diff-value ${isMismatch ? 'mismatch' : 'match'}">${escapeHtml(String(cell.value))}</span></td>`;
        }).join('')}
      </tr>
    `;
  }).join('');

  const displayName = getItemName(item);

  const html = `
    <div class="funnel-diff-card">
      <div class="funnel-diff-card-header">
        <div class="funnel-diff-title">
          <span class="funnel-item-id">${escapeHtml(selectedId)}</span>
          <span class="funnel-item-name">${escapeHtml(displayName)}</span>
          ${schemaLine ? `<span class="funnel-diff-schema-info">${schemaLine}</span>` : ''}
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

  elements.contentEl.innerHTML = html;
}

// ===================================================================
// updateDiffSelect  -- populate the diff item dropdown
// ===================================================================

/**
 * @param {Object}   opts
 * @param {Object}   opts.trackerData        - { items: {...} }
 * @param {Object}   opts.elements           - { selectEl, searchEl }
 * @param {string}   opts.placeholder        - placeholder text for empty option
 * @param {Function} opts.checkInconsistency - (item) => boolean
 * @param {Function} opts.getDisplayLabel    - (itemId, item) => string for option text
 * @param {Function} opts.filterMatch        - (itemId, item, searchText) => boolean
 */
export function updateDiffSelect(opts) {
  const { trackerData, elements, placeholder, checkInconsistency, getDisplayLabel, filterMatch } = opts;

  const currentSelection = elements.selectEl.value;
  const searchText = (elements.searchEl.value || '').toLowerCase().trim();
  const items = Object.entries(trackerData.items);

  const filtered = items.filter(([id, item]) => {
    if (!searchText) return true;
    return filterMatch(id, item, searchText);
  });

  let optionsHTML = `<option value="">-- ${placeholder} (${filtered.length}/${items.length}) --</option>`;

  filtered.forEach(([itemId, item]) => {
    const hasInconsistency = checkInconsistency(item);
    const inconsistencyLabel = hasInconsistency ? '(\ubd88\uc77c\uce58) ' : '';
    const eventCountLabel = `[${item.events.length}\uac74]`;
    const label = getDisplayLabel(itemId, item);

    optionsHTML += `<option value="${escapeHtml(itemId)}" ${hasInconsistency ? 'class="has-inconsistency"' : ''}>
      ${inconsistencyLabel}${escapeHtml(label)} ${eventCountLabel}
    </option>`;
  });

  elements.selectEl.innerHTML = optionsHTML;

  if (currentSelection && trackerData.items[currentSelection]) {
    const isInFiltered = filtered.some(([id]) => id === currentSelection);
    if (isInFiltered) {
      elements.selectEl.value = currentSelection;
    }
  }
}

// ===================================================================
// setupFunnelSettings  -- settings modal setup
// ===================================================================

/**
 * @param {Object}   opts
 * @param {Object}   opts.elements         - { modalEl, closeBtn, addStepBtn, resetBtn, saveBtn, stepsListEl }
 * @param {Object}   opts.funnelTracker    - tracker instance from createFunnelTracker
 * @param {Function} opts.renderModal      - function to render modal content
 * @param {Function} opts.renderView       - function to re-render the current view
 * @param {Function} opts.saveFromModal    - function to save config from modal inputs
 */
export function setupFunnelSettings(opts) {
  const { elements, funnelTracker, renderModal, renderView, saveFromModal } = opts;

  elements.addStepBtn.addEventListener('click', () => {
    funnelTracker.addStep();
    renderModal();
  });

  elements.resetBtn.addEventListener('click', () => {
    funnelTracker.resetConfig();
    renderModal();
  });

  elements.saveBtn.addEventListener('click', () => {
    saveFromModal();
    elements.modalEl.classList.remove('visible');
    renderView();
  });

  elements.closeBtn.addEventListener('click', () => {
    elements.modalEl.classList.remove('visible');
  });

  elements.modalEl.addEventListener('click', (e) => {
    if (e.target === elements.modalEl) {
      elements.modalEl.classList.remove('visible');
    }
  });
}

/**
 * Open a funnel settings modal.
 * @param {HTMLElement} modalEl
 * @param {Function} renderModal
 */
export function openFunnelSettingsModal(modalEl, renderModal) {
  renderModal();
  modalEl.classList.add('visible');
}

// ===================================================================
// renderFunnelSettingsSteps  -- render step list inside settings modal
// ===================================================================

/**
 * Render the step list for the settings modal. Supports optional splitBy UI.
 *
 * @param {Object}   opts
 * @param {HTMLElement} opts.stepsListEl        - container for step items
 * @param {Object}      opts.funnelTracker      - tracker instance
 * @param {boolean}     opts.supportsSplitBy    - show splitBy controls
 * @param {Function}    opts.onRerender         - callback to re-render the modal
 */
export function renderFunnelSettingsSteps(opts) {
  const { stepsListEl, funnelTracker, supportsSplitBy, onRerender } = opts;
  const config = funnelTracker.getConfig();

  let html = '';

  config.steps.forEach((step) => {
    if (supportsSplitBy) {
      const splitEnabled = step.splitBy?.enabled || false;
      const splitParamName = step.splitBy?.paramName || 'event_action';
      const splitValues = step.splitBy?.values || [];

      const suggestedValues = funnelTracker.getCollectedParamValues(step.eventName, splitParamName)
        .filter(v => !splitValues.includes(v));

      html += `
        <div class="funnel-step-item" data-step-id="${step.id}" data-event-name="${step.eventName}">
          <div class="step-drag-handle">&#8942;&#8942;</div>
          <div class="step-main">
            <input type="text" class="step-event-name" value="${escapeHtml(step.eventName)}" placeholder="\uc774\ubca4\ud2b8 \uc774\ub984">
            <label class="step-split-toggle">
              <input type="checkbox" class="step-split-enabled" ${splitEnabled ? 'checked' : ''}>
              <span>\ud30c\ub77c\ubbf8\ud130\ub85c \uad6c\ubd84</span>
            </label>
            <div class="step-split-config ${splitEnabled ? 'visible' : ''}">
              <input type="text" class="step-param-name" value="${escapeHtml(splitParamName)}" placeholder="\ud30c\ub77c\ubbf8\ud130 \uc774\ub984">
              <div class="step-values">
                ${splitValues.map(val => `
                  <span class="step-value-tag">${escapeHtml(val)} <button class="btn-remove-value" data-value="${escapeHtml(val)}">&times;</button></span>
                `).join('')}
                <input type="text" class="step-add-value" placeholder="\uac12 \ucd94\uac00 (Enter)">
              </div>
              ${suggestedValues.length > 0 ? `
                <div class="step-suggestions">
                  <span class="suggestions-label">\uc218\uc9d1\ub41c \uac12:</span>
                  ${suggestedValues.map(val => `
                    <button class="btn-suggestion" data-value="${escapeHtml(val)}" title="\ud074\ub9ad\ud558\uc5ec \ucd94\uac00">${escapeHtml(val)}</button>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          </div>
          <button class="btn-remove-step" data-step-id="${step.id}">&#128465;</button>
        </div>
      `;
    } else {
      html += `
        <div class="funnel-step-item" data-step-id="${step.id}">
          <div class="step-drag-handle">&#8942;&#8942;</div>
          <div class="step-main">
            <input type="text" class="step-event-name" value="${escapeHtml(step.eventName)}" placeholder="\uc774\ubca4\ud2b8 \uc774\ub984">
          </div>
          <button class="btn-remove-step" data-step-id="${step.id}">&#128465;</button>
        </div>
      `;
    }
  });

  stepsListEl.innerHTML = html;

  // ----- Attach listeners -----

  // Remove step
  stepsListEl.querySelectorAll('.btn-remove-step').forEach(btn => {
    btn.addEventListener('click', () => {
      funnelTracker.removeStep(btn.dataset.stepId);
      onRerender();
    });
  });

  if (supportsSplitBy) {
    // Split toggle
    stepsListEl.querySelectorAll('.step-split-enabled').forEach(checkbox => {
      checkbox.addEventListener('change', (e) => {
        const stepItem = e.target.closest('.funnel-step-item');
        const configDiv = stepItem.querySelector('.step-split-config');
        configDiv.classList.toggle('visible', e.target.checked);
      });
    });

    // Remove split value
    stepsListEl.querySelectorAll('.btn-remove-value').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const stepItem = e.target.closest('.funnel-step-item');
        const stepId = stepItem.dataset.stepId;
        const value = btn.dataset.value;

        const step = config.steps.find(s => s.id === stepId);
        if (step && step.splitBy) {
          step.splitBy.values = step.splitBy.values.filter(v => v !== value);
        }
        onRerender();
      });
    });

    // Add split value on Enter
    stepsListEl.querySelectorAll('.step-add-value').forEach(input => {
      input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && input.value.trim()) {
          const stepItem = e.target.closest('.funnel-step-item');
          const stepId = stepItem.dataset.stepId;
          const value = input.value.trim();

          const step = config.steps.find(s => s.id === stepId);
          if (step) {
            if (!step.splitBy) {
              step.splitBy = { enabled: true, paramName: 'event_action', values: [] };
            }
            if (!step.splitBy.values.includes(value)) {
              step.splitBy.values.push(value);
            }
          }
          onRerender();
        }
      });
    });

    // Suggestion buttons
    stepsListEl.querySelectorAll('.btn-suggestion').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const stepItem = e.target.closest('.funnel-step-item');
        const stepId = stepItem.dataset.stepId;
        const value = btn.dataset.value;

        const step = config.steps.find(s => s.id === stepId);
        if (step) {
          if (!step.splitBy) {
            const paramNameInput = stepItem.querySelector('.step-param-name');
            step.splitBy = { enabled: true, paramName: paramNameInput?.value || 'event_action', values: [] };
          }
          if (!step.splitBy.values.includes(value)) {
            step.splitBy.values.push(value);
          }
        }
        onRerender();
      });
    });

    // Param name change
    stepsListEl.querySelectorAll('.step-param-name').forEach(input => {
      input.addEventListener('change', (e) => {
        const stepItem = e.target.closest('.funnel-step-item');
        const stepId = stepItem.dataset.stepId;
        const paramName = input.value.trim();

        const step = config.steps.find(s => s.id === stepId);
        if (step && step.splitBy) {
          step.splitBy.paramName = paramName;
        }
        onRerender();
      });
    });
  }
}

// ===================================================================
// saveFunnelConfigFromModal  -- generic save from modal inputs
// ===================================================================

/**
 * Read step data from modal DOM and write back to tracker config.
 *
 * @param {HTMLElement} stepsListEl
 * @param {Object}     funnelTracker
 * @param {boolean}    supportsSplitBy
 */
export function saveFunnelConfigFromModal(stepsListEl, funnelTracker, supportsSplitBy) {
  const stepItems = stepsListEl.querySelectorAll('.funnel-step-item');

  const newSteps = [];
  stepItems.forEach((item, index) => {
    const stepId = item.dataset.stepId;
    const eventName = item.querySelector('.step-event-name').value.trim();

    if (!eventName) return;

    const step = {
      id: stepId,
      eventName,
      label: eventName,
      order: index + 1
    };

    if (supportsSplitBy) {
      const splitEnabled = item.querySelector('.step-split-enabled').checked;
      const paramName = item.querySelector('.step-param-name').value.trim() || 'event_action';
      const values = [];
      item.querySelectorAll('.step-value-tag').forEach(tag => {
        const removeBtn = tag.querySelector('.btn-remove-value');
        if (removeBtn) {
          values.push(removeBtn.dataset.value);
        }
      });

      step.splitBy = splitEnabled ? { enabled: true, paramName, values } : null;
    }

    newSteps.push(step);
  });

  const config = funnelTracker.getConfig();
  config.steps = newSteps;
  config.source = 'custom';
  funnelTracker.saveConfig();
}
