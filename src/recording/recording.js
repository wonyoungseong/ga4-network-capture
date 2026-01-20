/**
 * Recording Helper Page
 *
 * This page handles screen/tab capture using desktopCapture API.
 * It's opened as a separate tab to bypass DevTools context limitations.
 */

let mediaRecorder = null;
let recordedChunks = [];
let recordingStartTime = null;
let timerInterval = null;
let sourceTabId = null;

const statusEl = document.getElementById('status');
const recordingIndicatorEl = document.getElementById('recordingIndicator');
const timerEl = document.getElementById('timer');
const instructionsEl = document.getElementById('instructions');

/**
 * Format seconds as MM:SS
 */
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Update timer display
 */
function updateTimer() {
  if (recordingStartTime) {
    const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
    timerEl.textContent = formatTime(elapsed);
  }
}

/**
 * Close this tab and return to source tab
 */
async function closeAndReturn() {
  if (sourceTabId) {
    try {
      await chrome.tabs.update(sourceTabId, { active: true });
    } catch (e) {
      console.log('Could not focus source tab:', e);
    }
  }
  window.close();
}

/**
 * Send recording data back to the panel via storage
 */
async function sendRecordingData(blob, duration) {
  try {
    // Convert blob to base64 for storage
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64Data = reader.result;

      // Store recording data
      await chrome.storage.local.set({
        'ga4_recording_result': {
          success: true,
          data: base64Data,
          duration: duration,
          timestamp: Date.now()
        }
      });

      // Close this tab
      closeAndReturn();
    };
    reader.readAsDataURL(blob);
  } catch (error) {
    console.error('Failed to send recording data:', error);
    await chrome.storage.local.set({
      'ga4_recording_result': {
        success: false,
        error: error.message,
        timestamp: Date.now()
      }
    });
    closeAndReturn();
  }
}

/**
 * Stop recording
 */
function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
  }
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

/**
 * Start recording with the given stream
 */
function startRecordingWithStream(stream) {
  recordedChunks = [];
  recordingStartTime = Date.now();

  // Notify panel that recording has actually started (for accurate timing)
  chrome.storage.local.set({
    'ga4_recording_started': {
      startTime: recordingStartTime,
      timestamp: Date.now()
    }
  });

  // Update UI
  statusEl.textContent = '녹화 중...';
  recordingIndicatorEl.classList.add('active');
  instructionsEl.textContent = '녹화를 중지하려면 이 탭을 닫거나 원래 탭으로 돌아가세요.';

  // Start timer
  timerInterval = setInterval(updateTimer, 1000);
  updateTimer();

  // Get mime type
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';

  // Create MediaRecorder
  mediaRecorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 3000000
  });

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) {
      recordedChunks.push(e.data);
    }
  };

  mediaRecorder.onstop = async () => {
    // Stop all tracks
    stream.getTracks().forEach(track => track.stop());

    // Create blob
    const blob = new Blob(recordedChunks, { type: mimeType });
    const duration = Math.floor((Date.now() - recordingStartTime) / 1000);

    statusEl.textContent = '녹화 완료, 저장 중...';
    recordingIndicatorEl.classList.remove('active');

    // Send data back
    await sendRecordingData(blob, duration);
  };

  // Start recording with 1 second chunks
  mediaRecorder.start(1000);

  // Auto-stop after 5 minutes
  setTimeout(() => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopRecording();
    }
  }, 5 * 60 * 1000);
}

/**
 * Initialize recording using desktopCapture
 */
function initRecording(config) {
  sourceTabId = config.sourceTabId;

  // Request desktop capture
  chrome.desktopCapture.chooseDesktopMedia(
    ['tab', 'window', 'screen'],
    (streamId) => {
      if (!streamId) {
        // User cancelled
        statusEl.textContent = '녹화가 취소되었습니다.';
        instructionsEl.textContent = '탭이 곧 닫힙니다...';
        setTimeout(closeAndReturn, 1500);
        return;
      }

      // Get media stream with the streamId
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          mandatory: {
            chromeMediaSource: 'desktop',
            chromeMediaSourceId: streamId,
            maxWidth: 1920,
            maxHeight: 1080,
            maxFrameRate: 30
          }
        }
      })
      .then((stream) => {
        startRecordingWithStream(stream);

        // Focus back to source tab after setup
        if (sourceTabId) {
          chrome.tabs.update(sourceTabId, { active: true });
        }
      })
      .catch((error) => {
        console.error('Failed to get media stream:', error);
        statusEl.textContent = '스트림을 가져올 수 없습니다.';
        instructionsEl.textContent = error.message;
        setTimeout(closeAndReturn, 2000);
      });
    }
  );
}

// Listen for messages from the panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.name === 'startRecording') {
    initRecording(message.config);
    sendResponse({ success: true });
  } else if (message.name === 'stopRecording') {
    stopRecording();
    sendResponse({ success: true });
  }
  return true;
});

// Handle page unload - stop recording if active
window.addEventListener('beforeunload', () => {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    stopRecording();
  }
});
