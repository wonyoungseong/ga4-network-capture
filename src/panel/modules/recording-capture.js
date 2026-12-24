/**
 * Recording Capture Module
 * Handles screen recording start/stop, event capture during recording, and auto-save.
 */

import { showToast } from './ui-utils.js';
import {
  openDB as openRecordingDB,
  saveRecording,
  checkAndCleanupStorage,
  generateRecordingId,
  formatDuration
} from '../../utils/qa-storage.js';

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

const RECORDING_CONFIG = {
  maxDuration: 5 * 60 * 1000,
  chunkInterval: 1000,
  videoConstraints: {
    mandatory: { maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 }
  }
};

// ===== DI references =====
let _elements = {};
let _getRequests = () => [];
let _getCurrentSchema = () => null;

// Cross-module callbacks (set during init)
let _showQAReportModal = () => {};
let _updateRecordingListCount = async () => {};

/**
 * Initialize capture module
 * @param {Object} deps
 * @param {Object} deps.elements - DOM element references
 * @param {Function} deps.getRequests - Getter for requests array
 * @param {Function} deps.getCurrentSchema - Getter for current schema
 * @param {Function} deps.showQAReportModal - Callback to open QA report modal
 * @param {Function} deps.updateRecordingListCount - Callback to update recording count
 */
export async function initCapture(deps) {
  _elements = deps.elements || {};
  _getRequests = deps.getRequests || (() => []);
  _getCurrentSchema = deps.getCurrentSchema || (() => null);
  _showQAReportModal = deps.showQAReportModal || (() => {});
  _updateRecordingListCount = deps.updateRecordingListCount || (async () => {});

  setupCaptureListeners();

  try {
    await openRecordingDB();
    await checkAndCleanupStorage();
    console.log('[GA4 Capture] Recording database initialized');
  } catch (error) {
    console.error('[GA4 Capture] Failed to initialize recording database:', error);
  }
}

// ===== Event Listeners =====

function setupCaptureListeners() {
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
    _showQAReportModal(blob, recordingState.capturedEvents, duration);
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
    await _updateRecordingListCount();
    console.log('[GA4 Capture] Recording saved:', id);
  } catch (error) {
    console.error('[GA4 Capture] Failed to save recording:', error);
    showToast('\ub179\ud654 \uc800\uc7a5\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.', 'error');
  }
}

// ===== Public getters =====

/**
 * Get current recording state (read-only snapshot)
 */
export function getRecordingState() {
  return {
    isRecording: recordingState.isRecording,
    startTime: recordingState.startTime,
    capturedEvents: [...recordingState.capturedEvents],
    currentBlob: recordingState.currentBlob
  };
}
