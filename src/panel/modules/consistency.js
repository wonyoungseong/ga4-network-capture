/**
 * Parameter Consistency Tracking Module
 * Tracks parameter values across events, detects changes, group-based login tracking
 */

import { escapeHtml, showToast, showConfirmDialog } from './ui-utils.js';

// ===== Constants =====

const DEFAULT_CONSISTENCY_PARAMS = ['login_id_gcid', 'login_id_cid'];
const LOGIN_ID_PARAM = 'login_id_gcid';

// ===== Internal State =====

let consistencyConfig = {
  trackedParams: []
};

const paramConsistencyTracker = {
  groups: {},
  currentGroupKey: null,
  groupCounter: 0
};

let currentHistoryParam = null;
let currentHistoryGroup = null;
let consistencyRenderTimer = null;
let consistencyConfigSnapshot = null;

// ===== DI references =====
let _elements = {};
let _getIsBatchProcessing = () => false;
let _getRequests = () => [];

/**
 * Initialize consistency module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.getIsBatchProcessing - Getter for batch processing flag
 * @param {Function} deps.getRequests - Getter for requests array
 */
export function initConsistency(deps) {
  _elements = deps.elements;
  _getIsBatchProcessing = deps.getIsBatchProcessing;
  _getRequests = deps.getRequests;
  setupConsistencyListeners();
}

// ===== Event Listeners =====

function setupConsistencyListeners() {
  if (_elements.btnConsistencySettings) {
    _elements.btnConsistencySettings.addEventListener('click', openConsistencySettingsModal);
  }

  if (_elements.btnConsistencyNewGroup) {
    _elements.btnConsistencyNewGroup.addEventListener('click', () => {
      startManualNewGroup();
    });
  }

  if (_elements.btnConsistencyClear) {
    _elements.btnConsistencyClear.addEventListener('click', () => {
      clearConsistencyTracker();
      closeConsistencyHistoryPanel();
      renderConsistencyView();
      showToast('\ucd94\uc801 \ub370\uc774\ud130\uac00 \ucd08\uae30\ud654\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    });
  }

  if (_elements.btnCloseHistory) {
    _elements.btnCloseHistory.addEventListener('click', closeConsistencyHistoryPanel);
  }

  if (_elements.consistencySettingsClose) {
    _elements.consistencySettingsClose.addEventListener('click', closeConsistencySettingsModal);
  }

  if (_elements.btnConsistencySettingsCancel) {
    _elements.btnConsistencySettingsCancel.addEventListener('click', closeConsistencySettingsModal);
  }

  if (_elements.btnConsistencySettingsSave) {
    _elements.btnConsistencySettingsSave.addEventListener('click', () => {
      consistencyConfigSnapshot = null;
      saveConsistencyConfig();
      closeConsistencySettingsModal();
      renderConsistencyView();
      showToast('\ud30c\ub77c\ubbf8\ud130 \uc124\uc815\uc774 \uc800\uc7a5\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    });
  }

  if (_elements.btnAddConsistencyParam) {
    _elements.btnAddConsistencyParam.addEventListener('click', () => {
      const input = _elements.consistencyParamInput;
      const paramName = input.value.trim();
      if (paramName && !consistencyConfig.trackedParams.includes(paramName)) {
        consistencyConfig.trackedParams.push(paramName);
        input.value = '';
        renderTrackedParamsList();
      }
    });
  }

  if (_elements.consistencyParamInput) {
    _elements.consistencyParamInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        _elements.btnAddConsistencyParam.click();
      }
    });
  }

  if (_elements.historyEventFilter) {
    _elements.historyEventFilter.addEventListener('change', () => {
      if (currentHistoryParam && currentHistoryGroup) {
        renderHistoryEntries(currentHistoryParam, currentHistoryGroup, _elements.historyEventFilter.value);
      }
    });
  }
}

// ===== Config Persistence =====

export function loadConsistencyConfig() {
  const saved = localStorage.getItem('ga4_consistency_config');
  if (saved) {
    try {
      consistencyConfig = JSON.parse(saved);
      console.log('[GA4 Capture] Consistency config loaded:', consistencyConfig.trackedParams.length, 'params');
    } catch (e) {
      console.error('[GA4 Capture] Error loading consistency config:', e);
      consistencyConfig = { trackedParams: [] };
    }
  }
}

function saveConsistencyConfig() {
  localStorage.setItem('ga4_consistency_config', JSON.stringify(consistencyConfig));
}

// ===== Tracker Management =====

export function clearConsistencyTracker() {
  paramConsistencyTracker.groups = {};
  paramConsistencyTracker.currentGroupKey = null;
  paramConsistencyTracker.groupCounter = 0;
  updateConsistencyStats();
}

function createNewGroup(loginId, timestamp) {
  paramConsistencyTracker.groupCounter++;
  const groupKey = `group_${paramConsistencyTracker.groupCounter}`;
  const groupName = `\ub85c\uadf8\uc778 ${paramConsistencyTracker.groupCounter}`;

  paramConsistencyTracker.groups[groupKey] = {
    loginId: loginId || 'unknown',
    groupKey,
    groupName,
    startTime: timestamp,
    params: {}
  };

  paramConsistencyTracker.currentGroupKey = groupKey;
  return paramConsistencyTracker.groups[groupKey];
}

function getCurrentGroup(timestamp) {
  if (paramConsistencyTracker.currentGroupKey) {
    return paramConsistencyTracker.groups[paramConsistencyTracker.currentGroupKey];
  }
  return createNewGroup(null, timestamp);
}

// ===== Tracking =====

export function trackParamConsistency(request) {
  if (!request.parsed || consistencyConfig.trackedParams.length === 0) return;

  const isBatchProcessing = _getIsBatchProcessing();
  const parsed = request.parsed;
  const timestamp = Date.parse(request.timestamp) || Date.now();
  const pageUrl = parsed.common?.dl || request.url || '';

  let group = getCurrentGroup(timestamp);

  parsed.events.forEach(event => {
    const eventName = event.name;
    const eventParams = event.params || {};

    // Check if login_id_gcid changed (for group separation)
    if (consistencyConfig.trackedParams.includes(LOGIN_ID_PARAM)) {
      if (isParamPresent(LOGIN_ID_PARAM, eventParams, parsed.common)) {
        const rawLoginId = findParamValue(LOGIN_ID_PARAM, eventParams, parsed.common);
        const newLoginId = (rawLoginId === undefined || rawLoginId === null || rawLoginId === '')
          ? 'undefined' : String(rawLoginId);

        const currentLoginId = group.loginId;

        if (currentLoginId && currentLoginId !== 'unknown' && currentLoginId !== newLoginId) {
          if (newLoginId === 'undefined') {
            group.loginId = 'undefined';
          } else if (isBatchProcessing) {
            group = createNewGroup(newLoginId, timestamp);
          } else {
            showLoginChangeConfirm(currentLoginId, newLoginId, timestamp);
          }
        } else if (!currentLoginId || currentLoginId === 'unknown') {
          if (newLoginId !== 'undefined') {
            group.loginId = newLoginId;
          }
        }
      }
    }

    // Check each tracked parameter
    consistencyConfig.trackedParams.forEach(paramName => {
      let value = findParamValue(paramName, eventParams, parsed.common);

      if (value === undefined || value === null) {
        value = 'undefined';
      } else {
        value = String(value);
      }

      if (!group.params[paramName]) {
        group.params[paramName] = {
          firstValue: value,
          firstEventName: eventName,
          firstTimestamp: timestamp,
          currentValue: value,
          history: []
        };
      }

      const tracker = group.params[paramName];
      const previousValue = tracker.currentValue;

      tracker.history.push({
        value,
        eventName,
        timestamp,
        pageUrl,
        changed: previousValue !== value
      });

      if (previousValue !== value) {
        tracker.currentValue = value;
      }
    });
  });

  // Debounced rendering
  if (_elements.tabConsistency.classList.contains('active')) {
    if (consistencyRenderTimer) clearTimeout(consistencyRenderTimer);
    consistencyRenderTimer = setTimeout(() => {
      renderConsistencyView();
      consistencyRenderTimer = null;
    }, 300);
  } else {
    updateConsistencyStats();
  }
}

// ===== Param Helpers =====

function isParamPresent(paramName, eventParams, commonParams) {
  if (eventParams && paramName in eventParams) return true;
  if (commonParams && paramName in commonParams) return true;
  return false;
}

function findParamValue(paramName, eventParams, commonParams) {
  if (eventParams && paramName in eventParams) {
    const param = eventParams[paramName];
    return param?.value !== undefined ? param.value : param;
  }
  if (commonParams && paramName in commonParams) {
    return commonParams[paramName];
  }
  return undefined;
}

// ===== Stats =====

function updateConsistencyStats() {
  const trackedCount = consistencyConfig.trackedParams.length;
  const groups = paramConsistencyTracker.groups;
  const groupCount = Object.keys(groups).length;

  let consistentCount = 0;
  let inconsistentCount = 0;

  const currentKey = paramConsistencyTracker.currentGroupKey;
  const currentGroup = currentKey ? groups[currentKey] : null;

  if (currentGroup) {
    consistencyConfig.trackedParams.forEach(paramName => {
      const tracker = currentGroup.params[paramName];
      if (!tracker || tracker.history.length === 0) return;

      if (tracker.firstValue === tracker.currentValue) {
        consistentCount++;
      } else {
        inconsistentCount++;
      }
    });
  }

  if (_elements.consistencyStats) {
    const groupInfo = groupCount > 0 ? ` | \ub85c\uadf8\uc778: ${groupCount}\uac1c` : '';
    _elements.consistencyStats.textContent = `\ucd94\uc801: ${trackedCount}\uac1c | \uc77c\uad00: ${consistentCount}\uac1c | \ubd88\uc77c\uce58: ${inconsistentCount}\uac1c${groupInfo}`;
  }
}

// ===== Rendering =====

export function renderConsistencyView() {
  updateConsistencyStats();

  const hasTrackedParams = consistencyConfig.trackedParams.length > 0;

  if (_elements.consistencyEmptyState) {
    _elements.consistencyEmptyState.style.display = hasTrackedParams ? 'none' : '';
  }
  if (_elements.consistencyView) {
    _elements.consistencyView.style.display = hasTrackedParams ? '' : 'none';
  }

  if (!hasTrackedParams || !_elements.consistencyTableBody) return;

  const groups = paramConsistencyTracker.groups;
  const groupKeys = Object.keys(groups);

  let html = '';

  if (groupKeys.length === 0) {
    html = consistencyConfig.trackedParams.map(paramName => `
      <tr>
        <td class="col-param">${escapeHtml(paramName)}</td>
        <td class="col-first-value">-</td>
        <td class="col-current-value">-</td>
        <td class="col-status">
          <span class="consistency-status-badge no-data">\ub370\uc774\ud130 \uc5c6\uc74c</span>
        </td>
        <td class="col-changes">
          <span class="change-count no-changes">0</span>
        </td>
        <td class="col-actions">-</td>
      </tr>
    `).join('');
  } else {
    groupKeys.forEach((groupKey, groupIndex) => {
      const group = groups[groupKey];
      const groupTime = new Date(group.startTime).toLocaleTimeString();
      const loginIdDisplay = group.loginId && group.loginId !== 'unknown'
        ? group.loginId.substring(0, 20) + (group.loginId.length > 20 ? '...' : '')
        : '(\ubbf8\ud655\uc778)';

      html += `
        <tr class="login-group-header-row">
          <td colspan="6">
            <div class="login-group-header-content">
              <span class="login-group-badge">${escapeHtml(group.groupName)}</span>
              <span class="login-group-id">Login ID: ${escapeHtml(loginIdDisplay)}</span>
              <span class="login-group-time">${groupTime}</span>
              <button class="btn-delete-group" data-group="${escapeHtml(groupKey)}" title="\uc774 \uc138\uc158 \uc0ad\uc81c">&times;</button>
            </div>
          </td>
        </tr>
      `;

      consistencyConfig.trackedParams.forEach(paramName => {
        const tracker = group.params[paramName];
        const hasData = tracker && tracker.history.length > 0;
        const isConsistent = hasData && tracker.firstValue === tracker.currentValue;
        const changeCount = hasData ? tracker.history.filter(h => h.changed).length : 0;

        let statusBadge, statusClass;
        if (!hasData) {
          statusBadge = '\ub370\uc774\ud130 \uc5c6\uc74c';
          statusClass = 'no-data';
        } else if (isConsistent) {
          statusBadge = '\uc77c\uad00';
          statusClass = 'consistent';
        } else {
          statusBadge = '\ubd88\uc77c\uce58';
          statusClass = 'inconsistent';
        }

        const formatValue = (val) => {
          if (val === undefined || val === null) return '-';
          if (val === 'undefined') return '<span class="undefined-value">undefined</span>';
          if (val === '') return '<span class="undefined-value">(\ube48 \uac12)</span>';
          return escapeHtml(val);
        };

        html += `
          <tr>
            <td class="col-param">${escapeHtml(paramName)}</td>
            <td class="col-first-value" title="${hasData ? escapeHtml(tracker.firstValue) : ''}">${hasData ? formatValue(tracker.firstValue) : '-'}</td>
            <td class="col-current-value" title="${hasData ? escapeHtml(tracker.currentValue) : ''}">${hasData ? formatValue(tracker.currentValue) : '-'}</td>
            <td class="col-status">
              <span class="consistency-status-badge ${statusClass}">${statusBadge}</span>
            </td>
            <td class="col-changes">
              <span class="change-count ${changeCount > 0 ? 'has-changes' : 'no-changes'}">${changeCount}</span>
            </td>
            <td class="col-actions">
              ${hasData ? `<button class="btn-history-detail" data-param="${escapeHtml(paramName)}" data-group="${escapeHtml(groupKey)}">\uc0c1\uc138</button>` : '-'}
            </td>
          </tr>
        `;
      });
    });
  }

  _elements.consistencyTableBody.innerHTML = html;

  _elements.consistencyTableBody.querySelectorAll('.btn-history-detail').forEach(btn => {
    btn.addEventListener('click', () => {
      const paramName = btn.dataset.param;
      const groupKey = btn.dataset.group;
      showConsistencyHistory(paramName, groupKey);
    });
  });

  _elements.consistencyTableBody.querySelectorAll('.btn-delete-group').forEach(btn => {
    btn.addEventListener('click', () => {
      deleteConsistencyGroup(btn.dataset.group);
    });
  });
}

// ===== History Panel =====

function showConsistencyHistory(paramName, groupKey) {
  const group = paramConsistencyTracker.groups[groupKey];
  if (!group) return;

  const tracker = group.params[paramName];
  if (!tracker) return;

  currentHistoryParam = paramName;
  currentHistoryGroup = groupKey;

  if (_elements.historyPanelTitle) {
    const loginIdDisplay = group.loginId && group.loginId !== 'unknown'
      ? group.loginId.substring(0, 15) + (group.loginId.length > 15 ? '...' : '')
      : '\ubbf8\ud655\uc778';
    _elements.historyPanelTitle.textContent = `${paramName} \ud788\uc2a4\ud1a0\ub9ac (${group.groupName}: ${loginIdDisplay})`;
  }

  if (_elements.historyEventFilter) {
    const uniqueEvents = [...new Set(tracker.history.map(h => h.eventName))].sort();
    _elements.historyEventFilter.innerHTML = `
      <option value="">\uc804\uccb4 \uc774\ubca4\ud2b8 (${tracker.history.length}\uac74)</option>
      ${uniqueEvents.map(eventName => {
        const count = tracker.history.filter(h => h.eventName === eventName).length;
        return `<option value="${escapeHtml(eventName)}">${escapeHtml(eventName)} (${count}\uac74)</option>`;
      }).join('')}
    `;
    _elements.historyEventFilter.value = '';
  }

  renderHistoryEntries(paramName, groupKey, '');

  if (_elements.consistencyHistoryPanel) {
    _elements.consistencyHistoryPanel.style.display = 'flex';
  }
}

function renderHistoryEntries(paramName, groupKey, eventFilter) {
  const group = paramConsistencyTracker.groups[groupKey];
  if (!group) return;

  const tracker = group.params[paramName];
  if (!tracker) return;

  let filteredHistory = tracker.history;
  if (eventFilter) {
    filteredHistory = tracker.history.filter(h => h.eventName === eventFilter);
  }

  if (_elements.historyFilterCount) {
    _elements.historyFilterCount.textContent = `${filteredHistory.length}\uac74`;
  }

  const entries = filteredHistory.map((entry, index) => {
    const time = new Date(entry.timestamp).toLocaleTimeString();

    const fullIndex = tracker.history.indexOf(entry);
    const prevEntry = fullIndex > 0 ? tracker.history[fullIndex - 1] : null;
    const isChanged = entry.changed;

    let changeIndicator = '';
    if (isChanged && prevEntry) {
      changeIndicator = `
        <div class="history-change-indicator">
          <span class="old-value">${escapeHtml(prevEntry.value)}</span>
          <span class="arrow">\u2192</span>
          <span class="new-value">${escapeHtml(entry.value)}</span>
        </div>
      `;
    }

    const displayValue = entry.value === 'undefined' ?
      '<span class="undefined-value">undefined</span>' :
      escapeHtml(entry.value);

    return `
      <div class="history-entry ${isChanged ? 'changed' : ''} ${entry.value === 'undefined' ? 'undefined-entry' : ''}">
        <div class="history-entry-header">
          <span class="history-entry-event">${escapeHtml(entry.eventName)}</span>
          <span class="history-entry-time">${time}</span>
        </div>
        <div class="history-entry-value">${displayValue}</div>
        ${changeIndicator}
        <div class="history-entry-page" title="${escapeHtml(entry.pageUrl)}">${escapeHtml(entry.pageUrl)}</div>
      </div>
    `;
  }).join('');

  if (_elements.historyPanelContent) {
    _elements.historyPanelContent.innerHTML = entries || '<div class="empty-state" style="position:relative;top:auto;left:auto;transform:none;padding:20px;">\ud788\uc2a4\ud1a0\ub9ac\uac00 \uc5c6\uc2b5\ub2c8\ub2e4</div>';
  }
}

// ===== Group Management =====

function startManualNewGroup() {
  const currentGroup = paramConsistencyTracker.currentGroupKey
    ? paramConsistencyTracker.groups[paramConsistencyTracker.currentGroupKey]
    : null;

  if (!currentGroup) {
    showToast('\ucd94\uc801 \ub370\uc774\ud130\uac00 \uc5c6\uc2b5\ub2c8\ub2e4. \uba3c\uc800 \uc774\ubca4\ud2b8\ub97c \uce90\ud328\ud558\uc138\uc694.', 'error');
    return;
  }

  const group = createNewGroup(null, Date.now());
  showToast(`${group.groupName} \uc2dc\uc791`, 'success');
  closeConsistencyHistoryPanel();
  renderConsistencyView();
}

function deleteConsistencyGroup(groupKey) {
  const group = paramConsistencyTracker.groups[groupKey];
  if (!group) return;

  if (paramConsistencyTracker.currentGroupKey === groupKey) {
    const keys = Object.keys(paramConsistencyTracker.groups);
    const idx = keys.indexOf(groupKey);
    if (idx > 0) {
      paramConsistencyTracker.currentGroupKey = keys[idx - 1];
    } else if (keys.length > 1) {
      paramConsistencyTracker.currentGroupKey = keys[1];
    } else {
      paramConsistencyTracker.currentGroupKey = null;
    }
  }

  delete paramConsistencyTracker.groups[groupKey];

  if (currentHistoryGroup === groupKey) {
    closeConsistencyHistoryPanel();
  }

  renderConsistencyView();
  showToast(`${group.groupName} \uc0ad\uc81c\ub428`);
}

function showLoginChangeConfirm(prevLoginId, newLoginId, timestamp) {
  const isFromLogout = prevLoginId === 'undefined';
  const prevDisplay = isFromLogout ? '(\ub85c\uadf8\uc544\uc6c3 \uc0c1\ud0dc)' : escapeHtml(prevLoginId);
  const prevClass = isFromLogout ? ' logout' : '';

  const messageHTML = `
    <div>\ub85c\uadf8\uc778 ID\uac00 \ubcc0\uacbd\ub418\uc5c8\uc2b5\ub2c8\ub2e4.</div>
    <div class="confirm-values">
      <span class="confirm-label">\uc774\uc804 \uac12</span>
      <span class="confirm-value${prevClass}">${prevDisplay}</span>
      <div class="confirm-arrow">\u2193</div>
      <span class="confirm-label">\uc0c8 \uac12</span>
      <span class="confirm-value">${escapeHtml(newLoginId)}</span>
    </div>
    <div>\uc0c8\ub85c\uc6b4 \uc0ac\uc6a9\uc790\ub85c \ub85c\uadf8\uc778\ud55c \uacbd\uc6b0 <b>\uc0c8 \uadf8\ub8f9 \uc0dd\uc131</b>\uc744 \uc120\ud0dd\ud558\uc138\uc694.</div>
    <div>\ub3d9\uc77c \uc0ac\uc6a9\uc790\uc778\ub370 \uac12\uc774 \ubc14\ub010 \uacbd\uc6b0 <b>\ud604\uc7ac \uadf8\ub8f9 \uc720\uc9c0</b>\ub97c \uc120\ud0dd\ud558\uba74 \ubd88\uc77c\uce58\ub85c \uae30\ub85d\ub429\ub2c8\ub2e4.</div>
  `;

  showConfirmDialog('\ud83d\udd04 \ub85c\uadf8\uc778 ID \ubcc0\uacbd \uac10\uc9c0', messageHTML, '\uc0c8 \uadf8\ub8f9 \uc0dd\uc131', '\ud604\uc7ac \uadf8\ub8f9 \uc720\uc9c0')
    .then(shouldCreate => {
      if (shouldCreate) {
        createNewGroup(newLoginId, timestamp);
        showToast(`\uc0c8 \ub85c\uadf8\uc778 \uadf8\ub8f9 \uc0dd\uc131`, 'success');
      }
      renderConsistencyView();
    });
}

function closeConsistencyHistoryPanel() {
  if (_elements.consistencyHistoryPanel) {
    _elements.consistencyHistoryPanel.style.display = 'none';
  }
}

// ===== Settings Modal =====

function openConsistencySettingsModal() {
  consistencyConfigSnapshot = [...consistencyConfig.trackedParams];
  renderTrackedParamsList();
  renderParamSuggestions();
  if (_elements.consistencySettingsModal) {
    _elements.consistencySettingsModal.classList.add('visible');
  }
}

function closeConsistencySettingsModal() {
  if (consistencyConfigSnapshot !== null) {
    consistencyConfig.trackedParams = consistencyConfigSnapshot;
    consistencyConfigSnapshot = null;
  }
  if (_elements.consistencySettingsModal) {
    _elements.consistencySettingsModal.classList.remove('visible');
  }
}

function renderTrackedParamsList() {
  if (!_elements.trackedParamsList) return;

  if (consistencyConfig.trackedParams.length === 0) {
    _elements.trackedParamsList.innerHTML = '<div class="tracked-params-empty">\ub4f1\ub85d\ub41c \ud30c\ub77c\ubbf8\ud130\uac00 \uc5c6\uc2b5\ub2c8\ub2e4</div>';
  } else {
    const items = consistencyConfig.trackedParams.map(paramName => `
      <div class="tracked-param-item">
        <span class="tracked-param-name">${escapeHtml(paramName)}</span>
        <button class="btn-remove-param" data-param="${escapeHtml(paramName)}" title="\uc0ad\uc81c">&times;</button>
      </div>
    `).join('');

    _elements.trackedParamsList.innerHTML = items;

    _elements.trackedParamsList.querySelectorAll('.btn-remove-param').forEach(btn => {
      btn.addEventListener('click', () => {
        const paramName = btn.dataset.param;
        consistencyConfig.trackedParams = consistencyConfig.trackedParams.filter(p => p !== paramName);
        renderTrackedParamsList();
      });
    });
  }

  if (_elements.trackedParamCount) {
    _elements.trackedParamCount.textContent = consistencyConfig.trackedParams.length;
  }
}

function renderParamSuggestions() {
  if (!_elements.consistencyParamSuggestions) return;

  const requests = _getRequests();

  const defaultSuggestions = DEFAULT_CONSISTENCY_PARAMS.filter(
    p => !consistencyConfig.trackedParams.includes(p)
  );

  const allParams = new Set();
  // Collect from collectedParamValues is not available here,
  // so collect directly from requests
  requests.forEach(request => {
    if (request.parsed) {
      if (request.parsed.common) {
        Object.keys(request.parsed.common).forEach(key => allParams.add(key));
      }
      request.parsed.events.forEach(event => {
        if (event.params) {
          Object.keys(event.params).forEach(key => allParams.add(key));
        }
      });
    }
  });

  const commonExcludes = ['en', 'v', 'tid', '_s', '_p', '_z', 'cid', 'sid', 'sct', 'seg', 'dl', 'dr', 'dt', 'ul', 'sr', '_fv', '_nsi', '_ss', '_ee'];
  const otherSuggestions = Array.from(allParams)
    .filter(p => !consistencyConfig.trackedParams.includes(p) &&
                 !DEFAULT_CONSISTENCY_PARAMS.includes(p) &&
                 !commonExcludes.includes(p))
    .sort()
    .slice(0, 8);

  const allSuggestions = [...defaultSuggestions, ...otherSuggestions];

  if (allSuggestions.length === 0) {
    _elements.consistencyParamSuggestions.innerHTML = '<span class="suggestions-label">\ucd94\ucc9c: \ubaa8\ub4e0 \uae30\ubcf8 \ud30c\ub77c\ubbf8\ud130\uac00 \uc774\ubbf8 \ucd94\uac00\ub428</span>';
    return;
  }

  const html = `
    <span class="suggestions-label">\ucd94\ucc9c:</span>
    ${allSuggestions.map(param => {
      const isDefault = DEFAULT_CONSISTENCY_PARAMS.includes(param);
      return `<button class="btn-param-suggestion ${isDefault ? 'default-param' : ''}" data-param="${escapeHtml(param)}" title="${isDefault ? '\uc554\ud638\ud654 \uad00\ub828 \uae30\ubcf8 \ucd94\ucc9c' : '\uc218\uc9d1\ub41c \ud30c\ub77c\ubbf8\ud130'}">${escapeHtml(param)}</button>`;
    }).join('')}
  `;

  _elements.consistencyParamSuggestions.innerHTML = html;

  _elements.consistencyParamSuggestions.querySelectorAll('.btn-param-suggestion').forEach(btn => {
    btn.addEventListener('click', () => {
      const paramName = btn.dataset.param;
      if (!consistencyConfig.trackedParams.includes(paramName)) {
        consistencyConfig.trackedParams.push(paramName);
        renderTrackedParamsList();
        renderParamSuggestions();
      }
    });
  });
}
