/**
 * Recording Module
 * Screen recording, QA report modal, recording list management
 */

import { escapeHtml, showToast, showConfirmDialog, truncateUrl } from './ui-utils.js';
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
  formatDuration,
  formatTimestamp
} from '../../utils/qa-storage.js';
import { exportQAReportAsZip, exportMultipleRecordingsAsZip } from '../../utils/qa-export.js';
import { uploadQAReport, uploadMultipleRecordings, loadShareConfig, saveShareConfig } from '../../utils/report-share.js';

// ===== Internal State =====

const recordingState = {
  isRecording: false,
  mediaRecorder: null,
  stream: null,
  chunks: [],
  startTime: null,
  capturedEvents: [],
  timer: null,
  durationTimer: null,
  currentBlob: null,
  recordingTabId: null,
  storageListener: null,
  tabRemovedListener: null,
  isStopping: false,
  sessionId: null
};

const currentQAContext = {
  capturedEvents: [],
  recordingId: null
};

const RECORDING_CONFIG = {
  maxDuration: 5 * 60 * 1000,
  chunkInterval: 1000,
  videoConstraints: {
    mandatory: { maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 }
  }
};

let selectedRecordings = new Set();
let _pendingShareRecordingId = null;

// ===== DI references =====
let _elements = {};
let _getRequests = () => [];
let _getCurrentSchema = () => null;

/**
 * Initialize recording module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.getRequests - Getter for requests array
 * @param {Function} deps.getCurrentSchema - Getter for current schema
 */
export async function initRecording(deps) {
  _elements = deps.elements;
  _getRequests = deps.getRequests || (() => []);
  _getCurrentSchema = deps.getCurrentSchema || (() => null);

  setupRecordingListeners();

  try {
    await openRecordingDB();
    await checkAndCleanupStorage();
    await updateRecordingListCount();
    console.log('[GA4 Capture] Recording database initialized');
  } catch (error) {
    console.error('[GA4 Capture] Failed to initialize recording database:', error);
  }
}

// ===== Event Listeners =====

function setupRecordingListeners() {
  if (_elements.btnRecordStart) {
    _elements.btnRecordStart.addEventListener('click', () => {
      if (!recordingState.isRecording) {
        startRecording();
      }
    });
  }

  if (_elements.btnRecordStop) {
    _elements.btnRecordStop.addEventListener('click', () => {
      if (recordingState.isRecording) {
        stopRecording();
      }
    });
  }

  if (_elements.btnRecordingList) {
    _elements.btnRecordingList.addEventListener('click', showRecordingListModal);
  }

  if (_elements.qaModalClose) {
    _elements.qaModalClose.addEventListener('click', closeQAModal);
  }

  if (_elements.btnQaCancel) {
    _elements.btnQaCancel.addEventListener('click', closeQAModal);
  }

  if (_elements.btnQaSave) {
    _elements.btnQaSave.addEventListener('click', saveQAReport);
  }

  if (_elements.btnQaExport) {
    _elements.btnQaExport.addEventListener('click', exportQAReport);
  }

  if (_elements.qaEventName) {
    _elements.qaEventName.addEventListener('change', (e) => {
      const index = parseInt(e.target.value, 10);
      if (!isNaN(index) && index >= 0) {
        selectEventByIndex(index);
      }
    });
  }

  if (_elements.recordingListClose) {
    _elements.recordingListClose.addEventListener('click', closeRecordingListModal);
  }

  if (_elements.recordingSelectAll) {
    _elements.recordingSelectAll.addEventListener('change', (e) => {
      toggleSelectAll(e.target.checked);
    });
  }

  if (_elements.btnExportSelected) {
    _elements.btnExportSelected.addEventListener('click', exportSelectedRecordings);
  }

  if (_elements.btnClearAllRecordings) {
    _elements.btnClearAllRecordings.addEventListener('click', confirmClearAllRecordings);
  }

  if (_elements.videoPlayerClose) {
    _elements.videoPlayerClose.addEventListener('click', closeVideoPlayerModal);
  }

  if (_elements.btnVideoEdit) {
    _elements.btnVideoEdit.addEventListener('click', editCurrentRecording);
  }

  if (_elements.btnVideoExport) {
    _elements.btnVideoExport.addEventListener('click', exportCurrentRecording);
  }

  // Share buttons
  if (_elements.btnQaShare) {
    _elements.btnQaShare.addEventListener('click', shareQAReport);
  }

  if (_elements.btnShareSelected) {
    _elements.btnShareSelected.addEventListener('click', shareSelectedRecording);
  }

  // Share URL modal
  if (_elements.shareUrlClose) {
    _elements.shareUrlClose.addEventListener('click', closeShareUrlModal);
  }
  if (_elements.btnCloseShareModal) {
    _elements.btnCloseShareModal.addEventListener('click', closeShareUrlModal);
  }
  if (_elements.btnCopyShareUrl) {
    _elements.btnCopyShareUrl.addEventListener('click', copyShareUrl);
  }
  if (_elements.btnOpenShareUrl) {
    _elements.btnOpenShareUrl.addEventListener('click', openShareUrl);
  }

  // Share config modal
  if (_elements.shareConfigClose) {
    _elements.shareConfigClose.addEventListener('click', closeShareConfigModal);
  }
  if (_elements.btnShareConfigCancel) {
    _elements.btnShareConfigCancel.addEventListener('click', closeShareConfigModal);
  }
  if (_elements.btnShareConfigSave) {
    _elements.btnShareConfigSave.addEventListener('click', saveShareConfigAndUpload);
  }
  // Direct config button (in recording list header)
  if (_elements.btnShareConfig) {
    _elements.btnShareConfig.addEventListener('click', () => {
      _pendingShareRecordingId = null; // No pending upload, just settings
      showShareConfigModal();
    });
  }

  [_elements.qaReportModal, _elements.recordingListModal, _elements.videoPlayerModal].forEach(modal => {
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('visible');
          if (modal === _elements.videoPlayerModal && _elements.videoPlayerVideo) {
            _elements.videoPlayerVideo.pause();
            _elements.videoPlayerVideo.src = '';
          }
        }
      });
    }
  });
}

// ===== Chrome Version Check =====

function checkChromeVersion() {
  const match = navigator.userAgent.match(/Chrome\/(\d+)/);
  return match ? parseInt(match[1]) : 0;
}

// ===== Start / Stop Recording =====

async function startRecording() {
  const chromeVersion = checkChromeVersion();
  if (chromeVersion < 116) {
    showToast('\ub179\ud654 \uae30\ub2a5\uc740 Chrome 116 \uc774\uc0c1\uc5d0\uc11c \uc9c0\uc6d0\ub429\ub2c8\ub2e4.', 'error');
    return;
  }

  try {
    const inspectedTabId = window.GA4Capture?.inspectedTabId;

    if (!inspectedTabId) {
      throw new Error('\uac80\uc0ac \uc911\uc778 \ud0ed ID\ub97c \uac00\uc838\uc62c \uc218 \uc5c6\uc2b5\ub2c8\ub2e4. \ud398\uc774\uc9c0\ub97c \uc0c8\ub85c\uace0\uce68 \ud6c4 \ub2e4\uc2dc \uc2dc\ub3c4\ud574 \uc8fc\uc138\uc694.');
    }

    const tabInfo = await new Promise((resolve) => {
      chrome.tabs.get(inspectedTabId, (tab) => { resolve(tab); });
    });

    if (tabInfo?.url) {
      const url = tabInfo.url;
      if (url.startsWith('chrome://') || url.startsWith('chrome-extension://') ||
          url.startsWith('devtools://') || url.startsWith('edge://') ||
          url.startsWith('about:') || url.includes('chrome.google.com/webstore')) {
        throw new Error('\uc774 \ud398\uc774\uc9c0\ub294 \ub179\ud654\ud560 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4. \uc77c\ubc18 \uc6f9 \ud398\uc774\uc9c0\uc5d0\uc11c \uc2dc\ub3c4\ud574 \uc8fc\uc138\uc694.');
      }
    }

    await chrome.storage.local.remove('ga4_recording_result');

    if (recordingState.storageListener) {
      chrome.storage.onChanged.removeListener(recordingState.storageListener);
      recordingState.storageListener = null;
    }
    if (recordingState.tabRemovedListener) {
      chrome.tabs.onRemoved.removeListener(recordingState.tabRemovedListener);
      recordingState.tabRemovedListener = null;
    }

    recordingState.startTime = Date.now();
    recordingState.capturedEvents = [];
    recordingState.isRecording = true;
    recordingState.recordingTabId = null;
    recordingState.isStopping = false;
    recordingState.sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const recordingTab = await chrome.tabs.create({
      url: chrome.runtime.getURL('recording/recording.html'),
      pinned: true,
      active: true
    });

    recordingState.recordingTabId = recordingTab.id;

    const sendStartMessage = () => {
      return new Promise((resolve, reject) => {
        const listener = (tabId, info) => {
          if (tabId === recordingTab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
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
        setTimeout(() => {
          chrome.tabs.onUpdated.removeListener(listener);
          reject(new Error('\ub179\ud654 \ud398\uc774\uc9c0 \ub85c\ub4dc \uc2dc\uac04 \ucd08\uacfc'));
        }, 10000);
      });
    };

    await sendStartMessage();

    updateRecordButton(true);
    showToast('\ud654\uba74 \uc120\ud0dd \ucc3d\uc5d0\uc11c \ub179\ud654\ud560 \ud0ed\uc744 \uc120\ud0dd\ud558\uc138\uc694.');

    await chrome.storage.local.remove(['ga4_recording_started', 'ga4_recording_result']);

    recordingState.storageListener = async (changes, areaName) => {
      if (areaName !== 'local') return;

      if (changes.ga4_recording_started) {
        const startData = changes.ga4_recording_started.newValue;
        if (startData) {
          recordingState.startTime = startData.startTime;
          recordingState.capturedEvents = [];

          if (recordingState.durationTimer) {
            clearInterval(recordingState.durationTimer);
          }
          recordingState.durationTimer = setInterval(() => {
            const elapsed = Math.floor((Date.now() - recordingState.startTime) / 1000);
            updateRecordingTimer(elapsed);
          }, 1000);

          showToast('\ub179\ud654\uac00 \uc2dc\uc791\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
        }
      }

      if (changes.ga4_recording_result) {
        const result = changes.ga4_recording_result.newValue;
        if (result) {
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

    recordingState.tabRemovedListener = (tabId) => {
      if (tabId === recordingState.recordingTabId) {
        const currentSessionId = recordingState.sessionId;

        if (recordingState.tabRemovedListener) {
          chrome.tabs.onRemoved.removeListener(recordingState.tabRemovedListener);
          recordingState.tabRemovedListener = null;
        }

        setTimeout(async () => {
          if (currentSessionId !== recordingState.sessionId) {
            console.log('[GA4 Capture] Session changed, ignoring old callback');
            return;
          }

          const data = await chrome.storage.local.get('ga4_recording_result');
          if (!data.ga4_recording_result && !recordingState.isStopping) {
            if (recordingState.storageListener) {
              chrome.storage.onChanged.removeListener(recordingState.storageListener);
              recordingState.storageListener = null;
            }
            recordingState.isRecording = false;
            if (recordingState.durationTimer) {
              clearInterval(recordingState.durationTimer);
            }
            updateRecordButton(false);
            showToast('\ub179\ud654\uac00 \ucde8\uc18c\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
          }
        }, 500);
      }
    };
    chrome.tabs.onRemoved.addListener(recordingState.tabRemovedListener);

  } catch (error) {
    console.error('[GA4 Capture] Failed to start recording:', error);

    let userMessage = '\ub179\ud654\ub97c \uc2dc\uc791\ud560 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.';

    if (error.message?.includes('\ub179\ud654\ud560 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4') ||
        error.message?.includes('\ud0ed ID\ub97c \uac00\uc838\uc62c \uc218 \uc5c6\uc2b5\ub2c8\ub2e4') ||
        error.message?.includes('\uc0c8\ub85c\uace0\uce68') ||
        error.message?.includes('\uc2dc\uac04 \ucd08\uacfc')) {
      userMessage = error.message;
    } else if (error.message?.includes('Permission denied')) {
      userMessage = '\ub179\ud654 \uad8c\ud55c\uc774 \uac70\ubd80\ub418\uc5c8\uc2b5\ub2c8\ub2e4. \ud655\uc7a5 \ud504\ub85c\uadf8\ub7a8 \uad8c\ud55c\uc744 \ud655\uc778\ud574 \uc8fc\uc138\uc694.';
    } else {
      userMessage = '\ub179\ud654\ub97c \uc2dc\uc791\ud560 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4: ' + error.message;
    }

    showToast(userMessage, 'error');
    recordingState.isRecording = false;
    updateRecordButton(false);
  }
}

async function handleRecordingResult(result) {
  if (recordingState.durationTimer) {
    clearInterval(recordingState.durationTimer);
  }
  recordingState.isRecording = false;
  updateRecordButton(false);

  await chrome.storage.local.remove('ga4_recording_result');

  if (!result.success) {
    showToast('\ub179\ud654 \uc2e4\ud328: ' + (result.error || '\uc54c \uc218 \uc5c6\ub294 \uc624\ub958'), 'error');
    return;
  }

  try {
    const response = await fetch(result.data);
    const blob = await response.blob();
    const duration = result.duration || Math.round((Date.now() - recordingState.startTime) / 1000);

    recordingState.currentBlob = blob;

    await autoSaveRecording(blob, duration);
    showQAReportModal(blob, recordingState.capturedEvents, duration);
  } catch (error) {
    console.error('[GA4 Capture] Failed to process recording:', error);
    showToast('\ub179\ud654 \ucc98\ub9ac \uc911 \uc624\ub958\uac00 \ubc1c\uc0dd\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

function stopRecording() {
  if (recordingState.isRecording) {
    recordingState.isStopping = true;

    if (recordingState.recordingTabId) {
      chrome.tabs.sendMessage(recordingState.recordingTabId, { name: 'stopRecording' }, () => {
        if (chrome.runtime.lastError) {
          console.log('Recording tab may have been closed:', chrome.runtime.lastError.message);
        }
      });
    } else if (recordingState.mediaRecorder) {
      recordingState.mediaRecorder.stop();
    }

    recordingState.isRecording = false;
    updateRecordButton(false);
  }
}

// ===== Event Capture =====

export function captureEventDuringRecording(request) {
  if (!recordingState.isRecording || !request.parsed?.events) return;

  const elapsed = Date.now() - recordingState.startTime;

  request.parsed.events.forEach(event => {
    recordingState.capturedEvents.push({
      timestamp: elapsed,
      eventName: event.name,
      params: event.params,
      url: request.url,
      products: event.products || {},
      common: request.parsed.common
    });
  });
}

// ===== UI Helpers =====

function updateRecordButton(isRecording) {
  if (isRecording) {
    if (_elements.btnRecordStart) _elements.btnRecordStart.style.display = 'none';
    if (_elements.btnRecordStop) {
      _elements.btnRecordStop.style.display = 'flex';
      if (_elements.recordTimer) _elements.recordTimer.textContent = '0:00';
    }
  } else {
    if (_elements.btnRecordStart) _elements.btnRecordStart.style.display = 'flex';
    if (_elements.btnRecordStop) _elements.btnRecordStop.style.display = 'none';
  }
}

function updateRecordingTimer(seconds) {
  if (!_elements.recordTimer) return;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  _elements.recordTimer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ===== Auto-save =====

async function autoSaveRecording(blob, duration) {
  const requests = _getRequests();
  const currentSchema = _getCurrentSchema();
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
    showToast('\ub179\ud654 \uc800\uc7a5\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

// ===== Recording List Count =====

export async function updateRecordingListCount() {
  if (!_elements.recordingCount) return;

  try {
    const recordings = await getAllRecordings();
    _elements.recordingCount.textContent = `(${recordings.length})`;
  } catch (error) {
    console.error('[GA4 Capture] Failed to get recording count:', error);
    _elements.recordingCount.textContent = '(0)';
  }
}

// ===== QA Report Modal =====

function showQAReportModal(blob, capturedEvents, duration) {
  if (!_elements.qaReportModal) return;

  currentQAContext.capturedEvents = capturedEvents;
  currentQAContext.recordingId = null;

  if (_elements.qaPreviewVideo && blob) {
    const blobUrl = URL.createObjectURL(blob);
    _elements.qaPreviewVideo.src = blobUrl;
  }

  if (_elements.qaDuration) {
    _elements.qaDuration.textContent = formatDuration(duration || 0);
  }

  populateEventSelect(capturedEvents);
  populateEventsTable(capturedEvents);

  if (_elements.qaSummary) _elements.qaSummary.value = '';
  if (_elements.qaCurrentBehavior) _elements.qaCurrentBehavior.value = '';
  if (_elements.qaExpectedBehavior) _elements.qaExpectedBehavior.value = '';
  if (_elements.qaVerificationSteps) _elements.qaVerificationSteps.value = '';

  const mediumRadio = document.querySelector('input[name="qa-severity"][value="medium"]');
  if (mediumRadio) mediumRadio.checked = true;

  _elements.qaReportModal.classList.add('visible');
}

function populateEventSelect(capturedEvents) {
  if (!_elements.qaEventName) return;

  _elements.qaEventName.innerHTML = '<option value="">-- \uc774\ubca4\ud2b8 \uc120\ud0dd --</option>';

  capturedEvents.forEach((event, index) => {
    const option = document.createElement('option');
    option.value = index;
    const timeStr = formatTimestamp(event.timestamp);
    option.textContent = `#${index + 1} ${event.eventName} (${timeStr})`;
    _elements.qaEventName.appendChild(option);
  });
}

function populateEventsTable(capturedEvents) {
  if (!_elements.qaEventsTable) return;

  const tbody = _elements.qaEventsTable.querySelector('tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (_elements.qaEventsCount) {
    _elements.qaEventsCount.textContent = `${capturedEvents.length}\uac74`;
  }

  capturedEvents.forEach((event, index) => {
    const tr = document.createElement('tr');
    tr.dataset.eventIndex = index;
    tr.classList.add('qa-event-row');
    tr.innerHTML = `
      <td><span class="expand-icon">\u25b6</span> ${index + 1}</td>
      <td>${formatTimestamp(event.timestamp)}</td>
      <td>${escapeHtml(event.eventName || 'Unknown')}</td>
      <td title="${escapeHtml(event.url || '')}">${truncateUrl(event.url)}</td>
    `;

    const detailTr = document.createElement('tr');
    detailTr.classList.add('qa-event-detail-row');
    detailTr.innerHTML = `
      <td colspan="4">
        <div class="event-detail-content">
          ${generateEventDetailHTML(event, index)}
        </div>
      </td>
    `;

    tr.addEventListener('click', () => {
      toggleEventDetail(tr, detailTr, index);
    });

    tbody.appendChild(tr);
    tbody.appendChild(detailTr);
  });
}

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

function toggleEventDetail(eventRow, detailRow, index) {
  const tbody = _elements.qaEventsTable?.querySelector('tbody');
  if (!tbody) return;

  const isExpanded = eventRow.classList.contains('expanded');

  tbody.querySelectorAll('.qa-event-row.expanded').forEach(row => {
    row.classList.remove('expanded');
    row.querySelector('.expand-icon').textContent = '\u25b6';
  });
  tbody.querySelectorAll('.qa-event-detail-row.expanded').forEach(row => {
    row.classList.remove('expanded');
  });

  if (!isExpanded) {
    eventRow.classList.add('expanded');
    eventRow.querySelector('.expand-icon').textContent = '\u25bc';
    detailRow.classList.add('expanded');

    if (_elements.qaEventName) {
      _elements.qaEventName.value = index;
    }

    detailRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function selectEventByIndex(index) {
  if (_elements.qaEventName) {
    _elements.qaEventName.value = index;
  }

  const tbody = _elements.qaEventsTable?.querySelector('tbody');
  if (tbody) {
    const eventRows = tbody.querySelectorAll('.qa-event-row');
    const detailRows = tbody.querySelectorAll('.qa-event-detail-row');

    eventRows.forEach(row => {
      row.classList.remove('expanded');
      const icon = row.querySelector('.expand-icon');
      if (icon) icon.textContent = '\u25b6';
    });
    detailRows.forEach(row => row.classList.remove('expanded'));

    if (eventRows[index] && detailRows[index]) {
      eventRows[index].classList.add('expanded');
      const icon = eventRows[index].querySelector('.expand-icon');
      if (icon) icon.textContent = '\u25bc';
      detailRows[index].classList.add('expanded');

      eventRows[index].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

function closeQAModal() {
  if (!_elements.qaReportModal) return;

  currentQAContext.capturedEvents = [];
  currentQAContext.recordingId = null;

  if (_elements.qaPreviewVideo && _elements.qaPreviewVideo.src) {
    URL.revokeObjectURL(_elements.qaPreviewVideo.src);
    _elements.qaPreviewVideo.src = '';
  }

  _elements.qaReportModal.classList.remove('visible');
}

// ===== QA Save / Export =====

async function saveQAReport() {
  const issue = collectQAFormData();
  if (!issue) return;

  try {
    const recordings = await getAllRecordings();
    if (recordings.length === 0) {
      showToast('\uc800\uc7a5\ub41c \ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    const latestRecording = recordings[0];
    await updateRecording(latestRecording.id, { issue });

    showToast('QA \uc815\ubcf4\uac00 \uc800\uc7a5\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    closeQAModal();
    await updateRecordingListCount();

  } catch (error) {
    console.error('[GA4 Capture] Failed to save QA report:', error);
    showToast('\uc800\uc7a5\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

async function exportQAReport() {
  const issue = collectQAFormData();
  if (!issue) return;

  try {
    const recordings = await getAllRecordings();
    if (recordings.length === 0) {
      showToast('\uc800\uc7a5\ub41c \ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    const latestRecording = recordings[0];
    await updateRecording(latestRecording.id, { issue, status: 'exported' });

    const updatedRecording = await getRecording(latestRecording.id);

    const report = {
      id: updatedRecording.id,
      createdAt: updatedRecording.createdAt,
      duration: updatedRecording.duration,
      videoBlob: updatedRecording.videoBlob,
      issue: updatedRecording.issue,
      capturedEvents: updatedRecording.capturedEvents || [],
      environment: updatedRecording.environment || {}
    };

    const result = await exportQAReportAsZip(report);

    showToast(`ZIP\uc774 \ub2e4\uc6b4\ub85c\ub4dc\ub418\uc5c8\uc2b5\ub2c8\ub2e4: ${result.filename}`);
    closeQAModal();
    await updateRecordingListCount();

  } catch (error) {
    console.error('[GA4 Capture] Failed to export QA report:', error);
    showToast('Export\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4: ' + error.message, 'error');
  }
}

function collectQAFormData() {
  const eventIndexStr = _elements.qaEventName?.value;
  const summary = _elements.qaSummary?.value?.trim();
  const currentBehavior = _elements.qaCurrentBehavior?.value?.trim();
  const expectedBehavior = _elements.qaExpectedBehavior?.value?.trim();
  const verificationSteps = _elements.qaVerificationSteps?.value?.trim();
  const severity = document.querySelector('input[name="qa-severity"]:checked')?.value || 'medium';

  if (eventIndexStr === '' || eventIndexStr === undefined) {
    showToast('\uc774\ubca4\ud2b8\ub97c \uc120\ud0dd\ud574\uc8fc\uc138\uc694.', 'warning');
    return null;
  }

  if (!summary) {
    showToast('\uc774\uc288 \uc694\uc57d\uc744 \uc785\ub825\ud574\uc8fc\uc138\uc694.', 'warning');
    return null;
  }

  const eventIndex = parseInt(eventIndexStr, 10);
  const selectedEvent = currentQAContext.capturedEvents[eventIndex];
  const eventName = selectedEvent?.eventName || 'Unknown';

  return {
    eventName,
    eventIndex,
    summary,
    severity,
    currentBehavior: currentBehavior || '',
    expectedBehavior: expectedBehavior || '',
    verificationSteps: verificationSteps ? verificationSteps.split('\n').filter(s => s.trim()) : []
  };
}

// ===== Recording List Modal =====

async function showRecordingListModal() {
  if (!_elements.recordingListModal) {
    console.error('[GA4 Capture] recordingListModal element not found!');
    return;
  }

  try {
    await renderRecordingList();
    _elements.recordingListModal.classList.add('visible');
  } catch (error) {
    console.error('[GA4 Capture] Error showing recording list modal:', error);
  }
}

function closeRecordingListModal() {
  if (!_elements.recordingListModal) return;
  _elements.recordingListModal.classList.remove('visible');
}

// ===== Selection =====

function updateSelectionUI() {
  const count = selectedRecordings.size;

  if (_elements.selectedCount) {
    _elements.selectedCount.textContent = count;
  }

  if (_elements.recordingListFooter) {
    _elements.recordingListFooter.style.display = count > 0 ? 'flex' : 'none';
  }

  if (_elements.btnExportSelected) {
    _elements.btnExportSelected.disabled = count === 0;
  }

  if (_elements.btnShareSelected) {
    _elements.btnShareSelected.disabled = count === 0;
  }

  if (_elements.recordingSelectAll) {
    const allCheckboxes = _elements.recordingListContent.querySelectorAll('.recording-checkbox input');
    const allChecked = allCheckboxes.length > 0 &&
                       Array.from(allCheckboxes).every(cb => cb.checked);
    const someChecked = Array.from(allCheckboxes).some(cb => cb.checked);

    _elements.recordingSelectAll.checked = allChecked;
    _elements.recordingSelectAll.indeterminate = someChecked && !allChecked;
  }

  _elements.recordingListContent.querySelectorAll('.recording-list-item').forEach(item => {
    const id = item.dataset.id;
    if (selectedRecordings.has(id)) {
      item.classList.add('selected');
    } else {
      item.classList.remove('selected');
    }
  });
}

function toggleRecordingSelection(id, checked) {
  if (checked) {
    selectedRecordings.add(id);
  } else {
    selectedRecordings.delete(id);
  }
  updateSelectionUI();
}

function toggleSelectAll(checked) {
  const checkboxes = _elements.recordingListContent.querySelectorAll('.recording-checkbox input');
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

async function exportSelectedRecordings() {
  if (selectedRecordings.size === 0) {
    showToast('\uc120\ud0dd\ub41c \ub179\ud654\uac00 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
    return;
  }

  try {
    showToast(`${selectedRecordings.size}\uac1c \ub179\ud654 \ub0b4\ubcf4\ub0b4\uae30 \uc900\ube44 \uc911...`, 'info');

    const recordings = [];
    for (const id of selectedRecordings) {
      const recording = await getRecording(id);
      if (recording) {
        recordings.push(recording);
      }
    }

    if (recordings.length === 0) {
      showToast('\ub179\ud654 \ub370\uc774\ud130\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    recordings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    await exportMultipleRecordingsAsZip(recordings);

    showToast(`${recordings.length}\uac1c \ub179\ud654\uac00 ZIP\uc73c\ub85c \ub0b4\ubcf4\ub0b4\uae30 \uc644\ub8cc!`, 'success');

    selectedRecordings.clear();
    updateSelectionUI();
    if (_elements.recordingSelectAll) {
      _elements.recordingSelectAll.checked = false;
    }
    document.querySelectorAll('.recording-checkbox input').forEach(cb => {
      cb.checked = false;
    });
    document.querySelectorAll('.recording-list-item').forEach(item => {
      item.classList.remove('selected');
    });

  } catch (error) {
    console.error('Export failed:', error);
    showToast(`\ub0b4\ubcf4\ub0b4\uae30 \uc2e4\ud328: ${error.message}`, 'error');
  }
}

// ===== Storage Info =====

async function updateStorageInfo() {
  try {
    const stats = await getStorageStats();

    if (_elements.storageCount) _elements.storageCount.textContent = stats.count;
    if (_elements.storageUsed) _elements.storageUsed.textContent = stats.totalSizeMB;
    if (_elements.storageMax) _elements.storageMax.textContent = stats.maxStorageMB;
    if (_elements.storageBarFill) {
      const percentage = Math.min((stats.totalSizeMB / stats.maxStorageMB) * 100, 100);
      _elements.storageBarFill.style.width = `${percentage}%`;

      _elements.storageBarFill.classList.remove('warning', 'danger');
      if (percentage >= 90) {
        _elements.storageBarFill.classList.add('danger');
      } else if (percentage >= 70) {
        _elements.storageBarFill.classList.add('warning');
      }
    }
  } catch (error) {
    console.error('[GA4 Capture] Failed to get storage stats:', error);
  }
}

// ===== Render Recording List =====

async function renderRecordingList() {
  if (!_elements.recordingListContent) return;

  selectedRecordings.clear();
  await updateStorageInfo();

  try {
    const recordings = await getAllRecordings();

    if (recordings.length === 0) {
      if (_elements.recordingListEmpty) _elements.recordingListEmpty.style.display = 'block';
      if (_elements.recordingListFooter) _elements.recordingListFooter.style.display = 'none';
      _elements.recordingListContent.style.display = 'none';
      _elements.recordingListContent.innerHTML = '';
      return;
    }

    if (_elements.recordingListEmpty) _elements.recordingListEmpty.style.display = 'none';
    _elements.recordingListContent.style.display = 'block';

    let html = '';
    for (const rec of recordings) {
      const statusClass = rec.status === 'exported' ? 'status-exported' :
                          rec.issue ? 'status-meta' : 'status-video';
      const statusText = rec.status === 'exported' ? 'ZIP \uc644\ub8cc' :
                         rec.issue ? '\uba54\ud0c0 \uc788\uc74c' : '\uc601\uc0c1\ub9cc';

      html += `
        <div class="recording-list-item" data-id="${rec.id}">
          <div class="recording-checkbox">
            <input type="checkbox" data-id="${rec.id}" title="\uc120\ud0dd">
          </div>
          <div class="recording-item-content">
            <div class="recording-item-header">
              <span class="recording-item-title">\ud83d\udcf9 ${new Date(rec.createdAt).toLocaleString('ko-KR')}</span>
              <span class="recording-item-status ${statusClass}">${statusText}</span>
            </div>
            <div class="recording-item-meta">
              ${rec.issue ? `<span class="recording-item-event">\ud83c\udff7\ufe0f ${escapeHtml(rec.issue.eventName)}</span>` : ''}
              ${rec.issue?.severity ? `<span class="severity-badge severity-${rec.issue.severity}">${rec.issue.severity}</span>` : ''}
              <span>${formatDuration(rec.duration || 0)}</span>
              <span>${(rec.capturedEvents?.length || 0)}\uac1c \uc774\ubca4\ud2b8</span>
            </div>
            ${rec.issue?.summary ? `<div class="recording-item-summary">${escapeHtml(rec.issue.summary)}</div>` : ''}
            <div class="recording-item-actions">
              <button class="btn btn-sm btn-play" data-id="${rec.id}" title="\uc7ac\uc0dd">\u25b6 \uc7ac\uc0dd</button>
              <button class="btn btn-sm btn-edit" data-id="${rec.id}" title="\ud3b8\uc9d1">\u270f\ufe0f \ud3b8\uc9d1</button>
              <button class="btn btn-sm btn-delete" data-id="${rec.id}" title="\uc0ad\uc81c">\ud83d\uddd1\ufe0f</button>
            </div>
          </div>
        </div>
      `;
    }

    _elements.recordingListContent.innerHTML = html;

    _elements.recordingListContent.querySelectorAll('.recording-checkbox input').forEach(cb => {
      cb.addEventListener('change', (e) => {
        e.stopPropagation();
        toggleRecordingSelection(cb.dataset.id, cb.checked);
      });
    });

    _elements.recordingListContent.querySelectorAll('.recording-list-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.closest('.recording-checkbox')) return;
        const cb = item.querySelector('.recording-checkbox input');
        if (cb) {
          cb.checked = !cb.checked;
          toggleRecordingSelection(item.dataset.id, cb.checked);
        }
      });
    });

    _elements.recordingListContent.querySelectorAll('.btn-play').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        playRecording(btn.dataset.id);
      });
    });

    _elements.recordingListContent.querySelectorAll('.btn-edit').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        editRecording(btn.dataset.id);
      });
    });

    _elements.recordingListContent.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmDeleteRecording(btn.dataset.id);
      });
    });

    if (_elements.recordingSelectAll) {
      _elements.recordingSelectAll.checked = false;
      _elements.recordingSelectAll.indeterminate = false;
    }

    updateSelectionUI();

  } catch (error) {
    console.error('[GA4 Capture] Failed to render recording list:', error);
    if (_elements.recordingListEmpty) _elements.recordingListEmpty.style.display = 'none';
    if (_elements.recordingListFooter) _elements.recordingListFooter.style.display = 'none';
    _elements.recordingListContent.style.display = 'block';
    _elements.recordingListContent.innerHTML = `
      <div class="recording-list-error">
        <p>\ub179\ud654 \ubaa9\ub85d\uc744 \ubd88\ub7ec\uc624\ub294\ub370 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.</p>
        <p style="font-size: 12px; color: #999;">${error.message}</p>
      </div>
    `;
  }
}

// ===== Video Player =====

async function playRecording(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording || !recording.videoBlob) {
      showToast('\ube44\ub514\uc624\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    _elements.videoPlayerModal.dataset.recordingId = recordingId;

    const blobUrl = URL.createObjectURL(recording.videoBlob);
    if (_elements.videoPlayerVideo) {
      _elements.videoPlayerVideo.src = blobUrl;
    }

    if (_elements.videoPlayerTitle) {
      _elements.videoPlayerTitle.textContent = new Date(recording.createdAt).toLocaleString('ko-KR');
    }

    if (_elements.videoPlayerMeta) {
      const issue = recording.issue;
      _elements.videoPlayerMeta.innerHTML = issue
        ? `\ud83c\udff7\ufe0f ${escapeHtml(issue.eventName)} | <span class="severity-badge severity-${issue.severity}">${issue.severity}</span> | ${escapeHtml(issue.summary || '')}`
        : `\ud83d\udcf9 ${formatDuration(recording.duration || 0)} | ${(recording.capturedEvents?.length || 0)}\uac1c \uc774\ubca4\ud2b8`;
    }

    _elements.videoPlayerModal.classList.add('visible');
    closeRecordingListModal();

  } catch (error) {
    console.error('[GA4 Capture] Failed to play recording:', error);
    showToast('\ube44\ub514\uc624 \uc7ac\uc0dd\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

function closeVideoPlayerModal() {
  if (!_elements.videoPlayerModal) return;

  if (_elements.videoPlayerVideo) {
    _elements.videoPlayerVideo.pause();
    if (_elements.videoPlayerVideo.src) {
      URL.revokeObjectURL(_elements.videoPlayerVideo.src);
    }
    _elements.videoPlayerVideo.src = '';
  }

  _elements.videoPlayerModal.classList.remove('visible');
}

async function editCurrentRecording() {
  const recordingId = _elements.videoPlayerModal?.dataset?.recordingId;
  if (!recordingId) return;
  closeVideoPlayerModal();
  await editRecording(recordingId);
}

async function exportCurrentRecording() {
  const recordingId = _elements.videoPlayerModal?.dataset?.recordingId;
  if (!recordingId) return;
  closeVideoPlayerModal();
  await exportRecordingZip(recordingId);
}

async function editRecording(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording) {
      showToast('\ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    _elements.qaReportModal.dataset.recordingId = recordingId;

    currentQAContext.capturedEvents = recording.capturedEvents || [];
    currentQAContext.recordingId = recordingId;

    if (_elements.qaPreviewVideo && recording.videoBlob) {
      const blobUrl = URL.createObjectURL(recording.videoBlob);
      _elements.qaPreviewVideo.src = blobUrl;
    }

    if (_elements.qaDuration) {
      _elements.qaDuration.textContent = formatDuration(recording.duration || 0);
    }

    populateEventSelect(recording.capturedEvents || []);
    populateEventsTable(recording.capturedEvents || []);

    const issue = recording.issue || {};
    if (_elements.qaEventName) {
      if (issue.eventIndex !== undefined && issue.eventIndex !== null) {
        _elements.qaEventName.value = issue.eventIndex;
      } else if (issue.eventName) {
        const capturedEvents = recording.capturedEvents || [];
        const foundIndex = capturedEvents.findIndex(e => e.eventName === issue.eventName);
        _elements.qaEventName.value = foundIndex >= 0 ? foundIndex : '';
      }
    }
    if (_elements.qaSummary) _elements.qaSummary.value = issue.summary || '';
    if (_elements.qaCurrentBehavior) _elements.qaCurrentBehavior.value = issue.currentBehavior || '';
    if (_elements.qaExpectedBehavior) _elements.qaExpectedBehavior.value = issue.expectedBehavior || '';
    if (_elements.qaVerificationSteps) {
      _elements.qaVerificationSteps.value = (issue.verificationSteps || []).join('\n');
    }

    const severityRadio = document.querySelector(`input[name="qa-severity"][value="${issue.severity || 'medium'}"]`);
    if (severityRadio) severityRadio.checked = true;

    closeRecordingListModal();
    _elements.qaReportModal.classList.add('visible');

  } catch (error) {
    console.error('[GA4 Capture] Failed to edit recording:', error);
    showToast('\ub179\ud654 \ud3b8\uc9d1\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

async function exportRecordingZip(recordingId) {
  try {
    const recording = await getRecording(recordingId);
    if (!recording) {
      showToast('\ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    if (!recording.issue) {
      showToast('\uba3c\uc800 QA \uc815\ubcf4\ub97c \uc785\ub825\ud574\uc8fc\uc138\uc694.', 'warning');
      await editRecording(recordingId);
      return;
    }

    await updateRecording(recordingId, { status: 'exported' });

    const report = {
      id: recording.id,
      createdAt: recording.createdAt,
      duration: recording.duration,
      videoBlob: recording.videoBlob,
      issue: recording.issue,
      capturedEvents: recording.capturedEvents || [],
      environment: recording.environment || {}
    };

    const result = await exportQAReportAsZip(report);

    showToast(`ZIP\uc774 \ub2e4\uc6b4\ub85c\ub4dc\ub418\uc5c8\uc2b5\ub2c8\ub2e4: ${result.filename}`);
    await renderRecordingList();

  } catch (error) {
    console.error('[GA4 Capture] Failed to export recording:', error);
    showToast('Export\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4: ' + error.message, 'error');
  }
}

async function confirmDeleteRecording(recordingId) {
  const confirmed = await showConfirmDialog('\ub179\ud654 \uc0ad\uc81c', '\uc774 \ub179\ud654\ub97c \uc0ad\uc81c\ud558\uc2dc\uaca0\uc2b5\ub2c8\uae4c?', '\uc0ad\uc81c', '\ucde8\uc18c');
  if (!confirmed) return;

  try {
    await deleteRecording(recordingId);
    showToast('\ub179\ud654\uac00 \uc0ad\uc81c\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    await renderRecordingList();
    await updateRecordingListCount();
  } catch (error) {
    console.error('[GA4 Capture] Failed to delete recording:', error);
    showToast('\uc0ad\uc81c\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

async function confirmClearAllRecordings() {
  const confirmed = await showConfirmDialog('\uc804\uccb4 \uc0ad\uc81c', '\ubaa8\ub4e0 \ub179\ud654\ub97c \uc0ad\uc81c\ud558\uc2dc\uaca0\uc2b5\ub2c8\uae4c?<br>\uc774 \uc791\uc5c5\uc740 \ub418\ub3cc\ub9b4 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', '\uc804\uccb4 \uc0ad\uc81c', '\ucde8\uc18c');
  if (!confirmed) return;

  try {
    await clearAllRecordings();
    showToast('\ubaa8\ub4e0 \ub179\ud654\uac00 \uc0ad\uc81c\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    await renderRecordingList();
    await updateRecordingListCount();
  } catch (error) {
    console.error('[GA4 Capture] Failed to clear recordings:', error);
    showToast('\uc0ad\uc81c\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

// ===== Share Functions =====

/**
 * Share QA report from QA modal (after filling in issue)
 */
async function shareQAReport() {
  const issue = collectQAFormData();
  if (!issue) return;

  try {
    const recordings = await getAllRecordings();
    if (recordings.length === 0) {
      showToast('저장된 녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    const latestRecording = recordings[0];
    await updateRecording(latestRecording.id, { issue });

    const updatedRecording = await getRecording(latestRecording.id);
    await performUpload(updatedRecording);
  } catch (error) {
    console.error('[GA4 Capture] Failed to share QA report:', error);
    showToast('공유 실패: ' + error.message, 'error');
  }
}

/**
 * Share selected recordings from recording list (single or multiple)
 */
async function shareSelectedRecording() {
  if (selectedRecordings.size === 0) {
    showToast('공유할 녹화를 선택해주세요.', 'warning');
    return;
  }

  try {
    const recordings = [];
    for (const id of selectedRecordings) {
      const rec = await getRecording(id);
      if (!rec) continue;
      if (!rec.issue) {
        showToast(`"${new Date(rec.createdAt).toLocaleString('ko-KR')}" 녹화에 QA 정보가 없습니다. 먼저 편집해주세요.`, 'warning');
        return;
      }
      recordings.push(rec);
    }

    if (recordings.length === 0) {
      showToast('녹화를 찾을 수 없습니다.', 'error');
      return;
    }

    // Sort by creation date
    recordings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    await performMultiUpload(recordings);
  } catch (error) {
    console.error('[GA4 Capture] Failed to share recordings:', error);
    showToast('공유 실패: ' + error.message, 'error');
  }
}

/**
 * Perform the actual upload with progress UI
 */
async function performUpload(recording) {
  const config = await loadShareConfig();

  if (!config.serverUrl) {
    // Show config modal
    _pendingShareRecordingId = recording.id;
    showShareConfigModal();
    return;
  }

  showUploadProgress();

  try {
    const result = await uploadQAReport(recording, (percent) => {
      updateUploadProgress(percent);
    });

    hideUploadProgress();
    closeQAModal();
    showShareUrlModal(result.url);

    await updateRecording(recording.id, { status: 'shared', shareUrl: result.url });
    await renderRecordingList();
    await updateRecordingListCount();
  } catch (error) {
    hideUploadProgress();
    showToast('업로드 실패: ' + error.message, 'error');
    // Show config modal so user can verify/change server URL
    _pendingShareRecordingId = recording.id;
    showShareConfigModal();
  }
}

/**
 * Upload multiple recordings with progress UI
 */
async function performMultiUpload(recordings) {
  const config = await loadShareConfig();

  if (!config.serverUrl) {
    // Store IDs for pending upload after config
    _pendingShareRecordingId = recordings.map(r => r.id);
    showShareConfigModal();
    return;
  }

  showUploadProgress();

  try {
    const result = await uploadMultipleRecordings(recordings, (percent) => {
      updateUploadProgress(percent);
    });

    hideUploadProgress();
    closeQAModal();
    closeRecordingListModal();
    showShareUrlModal(result.url);

    for (const rec of recordings) {
      await updateRecording(rec.id, { status: 'shared', shareUrl: result.url });
    }
    await updateRecordingListCount();
  } catch (error) {
    hideUploadProgress();
    showToast('업로드 실패: ' + error.message, 'error');
    // Show config modal so user can verify/change server URL
    _pendingShareRecordingId = recordings.map(r => r.id);
    showShareConfigModal();
  }
}

// ===== Upload Progress UI =====

function showUploadProgress() {
  if (_elements.uploadProgressModal) {
    _elements.uploadProgressModal.classList.add('visible');
  }
  updateUploadProgress(0);
}

function hideUploadProgress() {
  if (_elements.uploadProgressModal) {
    _elements.uploadProgressModal.classList.remove('visible');
  }
}

function updateUploadProgress(percent) {
  if (_elements.uploadProgressFill) {
    _elements.uploadProgressFill.style.width = `${percent}%`;
  }
  if (_elements.uploadProgressText) {
    _elements.uploadProgressText.textContent = `${percent}%`;
  }
}

// ===== Share URL Modal =====

function showShareUrlModal(url) {
  if (_elements.shareUrlModal) {
    _elements.shareUrlModal.classList.add('visible');
  }
  if (_elements.shareUrlInput) {
    _elements.shareUrlInput.value = url;
    _elements.shareUrlInput.select();
  }
}

function closeShareUrlModal() {
  if (_elements.shareUrlModal) {
    _elements.shareUrlModal.classList.remove('visible');
  }
}

function copyShareUrl() {
  if (_elements.shareUrlInput) {
    _elements.shareUrlInput.select();
    // In DevTools, clipboard API is blocked - use manual approach
    try {
      document.execCommand('copy');
      showToast('URL이 복사되었습니다.');
    } catch {
      showToast('Ctrl+C로 복사해주세요.', 'info');
    }
  }
}

function openShareUrl() {
  const url = _elements.shareUrlInput?.value;
  if (url) {
    chrome.tabs.create({ url });
    closeShareUrlModal();
  }
}

// ===== Share Config Modal =====

async function showShareConfigModal() {
  const config = await loadShareConfig();

  if (_elements.shareServerUrl) {
    _elements.shareServerUrl.value = config.serverUrl || '';
  }
  if (_elements.shareApiKey) {
    _elements.shareApiKey.value = config.apiKey || '';
  }
  if (_elements.shareConfigModal) {
    _elements.shareConfigModal.classList.add('visible');
  }
}

function closeShareConfigModal() {
  if (_elements.shareConfigModal) {
    _elements.shareConfigModal.classList.remove('visible');
  }
  _pendingShareRecordingId = null;
}

async function saveShareConfigAndUpload() {
  const serverUrl = _elements.shareServerUrl?.value?.trim();
  const apiKey = _elements.shareApiKey?.value?.trim() || '';

  if (!serverUrl) {
    showToast('서버 URL을 입력해주세요.', 'warning');
    return;
  }

  await saveShareConfig({ serverUrl, apiKey });
  closeShareConfigModal();
  showToast('서버 설정이 저장되었습니다.');

  // Resume pending upload
  if (_pendingShareRecordingId) {
    const ids = _pendingShareRecordingId;
    _pendingShareRecordingId = null;

    if (Array.isArray(ids)) {
      // Multi-recording
      const recordings = [];
      for (const id of ids) {
        const rec = await getRecording(id);
        if (rec) recordings.push(rec);
      }
      if (recordings.length > 0) {
        recordings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        await performMultiUpload(recordings);
      }
    } else {
      // Single recording
      const recording = await getRecording(ids);
      if (recording) {
        await performUpload(recording);
      }
    }
  }
}
