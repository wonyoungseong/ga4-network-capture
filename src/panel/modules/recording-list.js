/**
 * Recording List Module
 * Recording list modal rendering, video player, storage info, selection, delete/clear.
 */

import { escapeHtml, showToast, showConfirmDialog } from './ui-utils.js';
import {
  getAllRecordings,
  getRecording,
  updateRecording,
  deleteRecording,
  clearAllRecordings,
  getStorageStats,
  formatDuration
} from '../../utils/qa-storage.js';
import { exportMultipleRecordingsAsZip } from '../../utils/qa-export.js';

// ===== Internal State =====

let selectedRecordings = new Set();

// ===== DI references =====
let _elements = {};

// Cross-module callbacks (set during init)
let _editRecording = async () => {};
let _exportRecordingZip = async () => {};

/**
 * Initialize list module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.editRecording - Callback to open edit (QA) modal for a recording
 * @param {Function} deps.exportRecordingZip - Callback to export a single recording as ZIP
 */
export function initList(deps) {
  _elements = deps.elements || {};
  _editRecording = deps.editRecording || (async () => {});
  _exportRecordingZip = deps.exportRecordingZip || (async () => {});

  setupListListeners();
}

// ===== Event Listeners =====

function setupListListeners() {
  if (_elements.btnRecordingList) {
    _elements.btnRecordingList.addEventListener('click', showRecordingListModal);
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

  // Backdrop click to close modals
  [_elements.recordingListModal, _elements.videoPlayerModal].forEach(modal => {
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

export function closeRecordingListModal() {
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

export async function renderRecordingList() {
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
        _editRecording(btn.dataset.id);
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
  await _editRecording(recordingId);
}

async function exportCurrentRecording() {
  const recordingId = _elements.videoPlayerModal?.dataset?.recordingId;
  if (!recordingId) return;
  closeVideoPlayerModal();
  await _exportRecordingZip(recordingId);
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

// ===== Public getters =====

/**
 * Get the current set of selected recording IDs
 */
export function getSelectedRecordings() {
  return selectedRecordings;
}
