/**
 * Recording QA Module
 * QA report modal, form handling, share functionality (upload, share URL, share config).
 */

import { escapeHtml, showToast, truncateUrl } from './ui-utils.js';
import {
  getAllRecordings,
  getRecording,
  updateRecording,
  formatDuration,
  formatTimestamp
} from '../../utils/qa-storage.js';
import { exportQAReportAsZip } from '../../utils/qa-export.js';
import { uploadQAReport, uploadMultipleRecordings, loadShareConfig, saveShareConfig } from '../../utils/report-share.js';

// ===== Internal State =====

const currentQAContext = {
  capturedEvents: [],
  recordingId: null
};

let _pendingShareRecordingId = null;

// ===== DI references =====
let _elements = {};

// Cross-module callbacks (set during init)
let _renderRecordingList = async () => {};
let _updateRecordingListCount = async () => {};
let _closeRecordingListModal = () => {};
let _getSelectedRecordings = () => new Set();

/**
 * Initialize QA module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.renderRecordingList - Callback to re-render recording list
 * @param {Function} deps.updateRecordingListCount - Callback to update recording count badge
 * @param {Function} deps.closeRecordingListModal - Callback to close recording list modal
 * @param {Function} deps.getSelectedRecordings - Getter for selected recordings Set
 */
export function initQA(deps) {
  _elements = deps.elements || {};
  _renderRecordingList = deps.renderRecordingList || (async () => {});
  _updateRecordingListCount = deps.updateRecordingListCount || (async () => {});
  _closeRecordingListModal = deps.closeRecordingListModal || (() => {});
  _getSelectedRecordings = deps.getSelectedRecordings || (() => new Set());

  setupQAListeners();
}

// ===== Event Listeners =====

function setupQAListeners() {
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

  // Backdrop click to close QA modal
  if (_elements.qaReportModal) {
    _elements.qaReportModal.addEventListener('click', (e) => {
      if (e.target === _elements.qaReportModal) {
        _elements.qaReportModal.classList.remove('visible');
        if (_elements.qaPreviewVideo && _elements.qaPreviewVideo.src) {
          // Note: not revoking here intentionally - matches original behavior
        }
      }
    });
  }
}

// ===== QA Report Modal =====

export function openQAReport(blob, capturedEvents, duration) {
  showQAReportModal(blob, capturedEvents, duration);
}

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
    await _updateRecordingListCount();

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
    await _updateRecordingListCount();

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

// ===== Edit Recording (opens QA modal with existing data) =====

export async function editRecording(recordingId) {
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

    _closeRecordingListModal();
    _elements.qaReportModal.classList.add('visible');

  } catch (error) {
    console.error('[GA4 Capture] Failed to edit recording:', error);
    showToast('\ub179\ud654 \ud3b8\uc9d1\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

export async function exportRecordingZip(recordingId) {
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
    await _renderRecordingList();

  } catch (error) {
    console.error('[GA4 Capture] Failed to export recording:', error);
    showToast('Export\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4: ' + error.message, 'error');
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
      showToast('\uc800\uc7a5\ub41c \ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    const latestRecording = recordings[0];
    await updateRecording(latestRecording.id, { issue });

    const updatedRecording = await getRecording(latestRecording.id);
    await performUpload(updatedRecording);
  } catch (error) {
    console.error('[GA4 Capture] Failed to share QA report:', error);
    showToast('\uacf5\uc720 \uc2e4\ud328: ' + error.message, 'error');
  }
}

/**
 * Share selected recordings from recording list (single or multiple)
 */
async function shareSelectedRecording() {
  const selectedRecordings = _getSelectedRecordings();
  if (selectedRecordings.size === 0) {
    showToast('\uacf5\uc720\ud560 \ub179\ud654\ub97c \uc120\ud0dd\ud574\uc8fc\uc138\uc694.', 'warning');
    return;
  }

  try {
    const recordings = [];
    for (const id of selectedRecordings) {
      const rec = await getRecording(id);
      if (!rec) continue;
      if (!rec.issue) {
        showToast(`"${new Date(rec.createdAt).toLocaleString('ko-KR')}" \ub179\ud654\uc5d0 QA \uc815\ubcf4\uac00 \uc5c6\uc2b5\ub2c8\ub2e4. \uba3c\uc800 \ud3b8\uc9d1\ud574\uc8fc\uc138\uc694.`, 'warning');
        return;
      }
      recordings.push(rec);
    }

    if (recordings.length === 0) {
      showToast('\ub179\ud654\ub97c \ucc3e\uc744 \uc218 \uc5c6\uc2b5\ub2c8\ub2e4.', 'error');
      return;
    }

    // Sort by creation date
    recordings.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    await performMultiUpload(recordings);
  } catch (error) {
    console.error('[GA4 Capture] Failed to share recordings:', error);
    showToast('\uacf5\uc720 \uc2e4\ud328: ' + error.message, 'error');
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
    await _renderRecordingList();
    await _updateRecordingListCount();
  } catch (error) {
    hideUploadProgress();
    showToast('\uc5c5\ub85c\ub4dc \uc2e4\ud328: ' + error.message, 'error');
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
    _closeRecordingListModal();
    showShareUrlModal(result.url);

    for (const rec of recordings) {
      await updateRecording(rec.id, { status: 'shared', shareUrl: result.url });
    }
    await _updateRecordingListCount();
  } catch (error) {
    hideUploadProgress();
    showToast('\uc5c5\ub85c\ub4dc \uc2e4\ud328: ' + error.message, 'error');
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
      showToast('URL\uc774 \ubcf5\uc0ac\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');
    } catch {
      showToast('Ctrl+C\ub85c \ubcf5\uc0ac\ud574\uc8fc\uc138\uc694.', 'info');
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
    showToast('\uc11c\ubc84 URL\uc744 \uc785\ub825\ud574\uc8fc\uc138\uc694.', 'warning');
    return;
  }

  await saveShareConfig({ serverUrl, apiKey });
  closeShareConfigModal();
  showToast('\uc11c\ubc84 \uc124\uc815\uc774 \uc800\uc7a5\ub418\uc5c8\uc2b5\ub2c8\ub2e4.');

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
