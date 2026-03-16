/**
 * Parameter Consistency Tracking Module
 * Tracks parameter values across events, detects changes, group-based login tracking
 */

import { escapeHtml, showToast } from './ui-utils.js';

// ===== Constants =====

const DEFAULT_CONSISTENCY_PARAMS = ['login_id_gcid', 'login_id_cid'];
const LOGIN_ID_PARAM = 'login_id_gcid';
const SESSION_ID_KEY = 'sid'; // GA4 common parameter for session ID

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

// Suppressed login change transitions (don't show notification for these)
const suppressedTransitions = new Set(); // "oldId→newId" strings
let loginChangeNotificationTimer = null;

// Pending login change awaiting user confirmation
let pendingLoginChange = null; // { prevLoginId, newLoginId, sessionId }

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

function createNewGroup(loginId, timestamp, sessionId) {
  paramConsistencyTracker.groupCounter++;
  const groupKey = `group_${paramConsistencyTracker.groupCounter}`;
  const groupName = `\uc720\uc800ID ${paramConsistencyTracker.groupCounter}`;

  paramConsistencyTracker.groups[groupKey] = {
    loginId: loginId || 'unknown',
    sessionId: sessionId || null,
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

/**
 * Compare two values handling GA4 URL truncation (~100 chars).
 * If one is a prefix of the other, they're considered the same.
 */
function isTruncatedMatch(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a === 'undefined' || b === 'undefined') return a === b;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length > b.length ? a : b;
  return longer.startsWith(shorter);
}

/**
 * Compare two login IDs using truncation-aware matching.
 */
function isSameLoginId(a, b) {
  return isTruncatedMatch(a, b);
}

/**
 * Find existing group by loginId (to avoid duplicate groups for same login).
 * Uses prefix matching to handle truncated values.
 */
function findGroupByLoginId(loginId) {
  for (const group of Object.values(paramConsistencyTracker.groups)) {
    if (isSameLoginId(group.loginId, loginId)) {
      return group;
    }
  }
  return null;
}

// ===== Tracking =====

export function trackParamConsistency(request) {
  if (!request.parsed || consistencyConfig.trackedParams.length === 0) return;

  const isBatchProcessing = _getIsBatchProcessing();
  const parsed = request.parsed;
  const timestamp = Date.parse(request.timestamp) || Date.now();
  const pageUrl = parsed.common?.dl || request.url || '';

  let group = getCurrentGroup(timestamp);

  // Track session ID (no group separation, just store for display)
  const newSid = parsed.common?.[SESSION_ID_KEY];
  if (newSid && !group.sessionId) {
    group.sessionId = newSid;
  }

  parsed.events.forEach(event => {
    const eventName = event.name;
    const eventParams = event.params || {};

    // Check if login_id_gcid changed (for group separation)
    if (consistencyConfig.trackedParams.includes(LOGIN_ID_PARAM)) {
      const loginParamPresent = isParamPresent(LOGIN_ID_PARAM, eventParams, parsed.common);
      const rawLoginId = loginParamPresent
        ? findParamValue(LOGIN_ID_PARAM, eventParams, parsed.common)
        : undefined;
      const newLoginId = (rawLoginId === undefined || rawLoginId === null || rawLoginId === '')
        ? 'undefined' : String(rawLoginId);
      const currentLoginId = group.loginId;

      const isChanged = currentLoginId && currentLoginId !== 'unknown'
        && !isSameLoginId(currentLoginId, newLoginId);
      const isLoginAfterLogout = currentLoginId === 'undefined' && newLoginId !== 'undefined';

      if (isChanged || isLoginAfterLogout) {
        // login_id_gcid changed → show notification (only once per change)
        if (!isBatchProcessing && !pendingLoginChange) {
          pendingLoginChange = { prevLoginId: currentLoginId, newLoginId, sessionId: group.sessionId };
          showLoginChangeNotification(currentLoginId, newLoginId, group.sessionId);
        }
      } else if (currentLoginId === 'unknown') {
        group.loginId = newLoginId;
      } else if (currentLoginId && newLoginId.length > currentLoginId.length && isSameLoginId(currentLoginId, newLoginId)) {
        group.loginId = newLoginId;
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

      // Use prefix matching to handle GA4 URL truncation (~100 chars)
      const isSame = isTruncatedMatch(previousValue, value);

      tracker.history.push({
        value,
        eventName,
        timestamp,
        pageUrl,
        changed: !isSame
      });

      if (!isSame) {
        tracker.currentValue = value;
      } else if (value.length > previousValue.length) {
        // Keep the longer (full) value
        tracker.currentValue = value;
        if (isTruncatedMatch(tracker.firstValue, value)) {
          tracker.firstValue = value;
        }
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

      if (isTruncatedMatch(tracker.firstValue, tracker.currentValue)) {
        consistentCount++;
      } else {
        inconsistentCount++;
      }
    });
  }

  if (_elements.consistencyStats) {
    const groupInfo = groupCount > 0 ? ` | \uc720\uc800ID: ${groupCount}\uac1c` : '';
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
      const sidDisplay = group.sessionId ? `SID: ${group.sessionId}` : '';

      html += `
        <tr class="login-group-header-row">
          <td colspan="6">
            <div class="login-group-header-content">
              <span class="login-group-badge">${escapeHtml(group.groupName)}</span>
              <span class="login-group-id">Login: ${escapeHtml(loginIdDisplay)}</span>
              ${sidDisplay ? `<span class="login-group-id">${escapeHtml(sidDisplay)}</span>` : ''}
              <span class="login-group-time">${groupTime}</span>
              <button class="btn-delete-group" data-group="${escapeHtml(groupKey)}" title="\uc774 \uc138\uc158 \uc0ad\uc81c">&times;</button>
            </div>
          </td>
        </tr>
      `;

      consistencyConfig.trackedParams.forEach(paramName => {
        const tracker = group.params[paramName];
        const hasData = tracker && tracker.history.length > 0;
        const isConsistent = hasData && isTruncatedMatch(tracker.firstValue, tracker.currentValue);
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

  const group = createNewGroup(null, Date.now(), currentGroup.sessionId);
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

/**
 * Show non-blocking blinking notification for login ID or session change.
 * Appears below .tab-nav. Auto-disappears after 10 seconds.
 */
function showChangeNotification(label, prevDisplay, newDisplay, sessionId) {
  const transitionKey = `${prevDisplay}\u2192${newDisplay}`;

  // Skip if this transition is suppressed
  if (suppressedTransitions.has(transitionKey)) {
    pendingLoginChange = null;
    return;
  }

  // Remove existing notification if any
  dismissChangeNotification();

  const notifId = 'consistency-change-notification';

  const notif = document.createElement('div');
  notif.id = notifId;
  notif.className = 'login-change-notification blink';
  notif.innerHTML = `
    <div class="login-notif-content">
      <span class="login-notif-icon">${escapeHtml(label)}</span>
      <span class="login-notif-prev">${escapeHtml(prevDisplay)}</span>
      <span class="login-notif-arrow">\u2192</span>
      <span class="login-notif-new">${escapeHtml(newDisplay)}</span>
    </div>
    <div class="login-notif-actions">
      <button class="login-notif-confirm">\uc0c8 \uadf8\ub8f9 \uc0dd\uc131</button>
      <button class="login-notif-ignore">\uc0dd\uc131\ud558\uc9c0 \uc54a\uc74c</button>
      <label class="login-notif-suppress">
        <input type="checkbox" id="suppress-change-notif">
        <span>\ub2e4\uc2dc \ud45c\uc2dc \uc548 \ud568</span>
      </label>
    </div>
  `;

  // Insert right after .tab-nav
  const tabNav = document.querySelector('.tab-nav');
  if (tabNav && tabNav.parentNode) {
    tabNav.parentNode.insertBefore(notif, tabNav.nextSibling);
  }

  // Blink the Consistency tab button in tab-nav
  const consistencyTabBtn = document.querySelector('.tab-btn[data-tab="consistency"]');
  if (consistencyTabBtn) {
    consistencyTabBtn.classList.add('tab-alert-blink');
  }

  // Confirm button → always create NEW group
  notif.querySelector('.login-notif-confirm').addEventListener('click', () => {
    if (!pendingLoginChange) return;
    const { newLoginId: loginId, sessionId: sid } = pendingLoginChange;

    createNewGroup(loginId, Date.now(), sid);
    pendingLoginChange = null;
    dismissChangeNotification();
    renderConsistencyView();
    const displayId = loginId === 'undefined' ? '(logout)' : loginId.substring(0, 20) + '...';
    showToast(`\uc0c8 \uc720\uc800ID \uadf8\ub8f9 \uc0dd\uc131: ${displayId}`, 'success');
  });

  // Ignore button → don't create group, keep tracking in current group
  notif.querySelector('.login-notif-ignore').addEventListener('click', () => {
    applySuppressionIfChecked(transitionKey);
    pendingLoginChange = null;
    dismissChangeNotification();
    showToast('\uc720\uc800ID \ubcc0\uacbd \ubb34\uc2dc\ub428', 'info');
  });

  // No auto-dismiss — notification stays until user confirms or dismisses
}

/** Login change triggers notification with confirm button */
function showLoginChangeNotification(prevLoginId, newLoginId, sessionId) {
  const prevDisplay = prevLoginId === 'undefined' ? '(logout)' : prevLoginId;
  showChangeNotification('\uc0c8\ub85c\uc6b4 \uc720\uc800ID', prevDisplay, newLoginId, sessionId);
}

function applySuppressionIfChecked(transitionKey) {
  const checkbox = document.getElementById('suppress-change-notif');
  if (checkbox && checkbox.checked) {
    suppressedTransitions.add(transitionKey);
  }
}

function dismissChangeNotification() {
  if (loginChangeNotificationTimer) {
    clearTimeout(loginChangeNotificationTimer);
    loginChangeNotificationTimer = null;
  }
  const existing = document.getElementById('consistency-change-notification');
  if (existing) {
    existing.remove();
  }
  // Stop tab button blinking
  const consistencyTabBtn = document.querySelector('.tab-btn[data-tab="consistency"]');
  if (consistencyTabBtn) {
    consistencyTabBtn.classList.remove('tab-alert-blink');
  }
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
