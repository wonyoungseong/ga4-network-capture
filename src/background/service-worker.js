/**
 * GA4 Network Capture - Background Service Worker
 * Captures GA4 requests using webRequest API
 * Based on Omnibug's approach
 */

// GA4 URL patterns for webRequest filter - specific patterns wake up SW faster
const GA4_URL_PATTERNS = [
  '*://*.google-analytics.com/g/collect*',
  '*://*.google-analytics.com/j/collect*',
  '*://analytics.google.com/g/collect*',
  '*://analytics.google.com/j/collect*',
  '*://*.googletagmanager.com/g/collect*',
  '*://stats.g.doubleclick.net/g/collect*'
];

// More precise pattern for validation - matches both /g/collect and /j/collect
const GA4_PATTERN = /https?:\/\/(?!.*(?:clarity\.ms|transcend\.io))[^/]+\/(g|j)\/collect/;

// Storage for captured requests per tab
const capturedRequests = new Map();

// Connection to DevTools panels - using Object with tabId as key (Omnibug style)
// Port name = tabId, so tabs[port.name] = tabs[tabId]
const tabs = {};

// Active visits per tab - tracks current page visit with documentId
// Map<tabId, { documentId, url, visitId, screenshotId, timestamp }>
const activeVisits = new Map();

// Pending screenshot captures (waiting for delay)
const pendingCaptures = new Map();

// Screenshot rate limiter - Chrome limits captureVisibleTab to ~2 calls/second
const screenshotRateLimiter = {
  lastCaptureTime: 0,
  minInterval: 1000,  // Minimum 1 second between captures
  queue: [],          // Queue of pending captures
  isProcessing: false
};

console.log('[GA4 Capture] Service worker loading... timestamp:', Date.now());

// Register webRequest listeners IMMEDIATELY at top level (MV3 requirement)
// Using specific GA4 patterns helps Chrome wake up SW faster for these requests
chrome.webRequest.onBeforeRequest.addListener(
  handleBeforeRequest,
  { urls: GA4_URL_PATTERNS },
  ['requestBody']
);

chrome.webRequest.onCompleted.addListener(
  handleCompleted,
  { urls: GA4_URL_PATTERNS }
);

chrome.webRequest.onErrorOccurred.addListener(
  handleError,
  { urls: GA4_URL_PATTERNS }
);

console.log('[GA4 Capture] webRequest listeners registered, timestamp:', Date.now());

// Ensure service worker starts on Chrome startup
chrome.runtime.onStartup.addListener(() => {
  console.log('[GA4 Capture] Chrome started - service worker activated');
});

// Ensure service worker starts when extension is installed/updated
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[GA4 Capture] Extension installed/updated:', details.reason);
});

// Keep service worker alive by responding to alarms
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'keepAlive') {
    console.log('[GA4 Capture] Keep-alive ping');
  }
});

/**
 * Validate if URL matches GA4 pattern
 */
function isValidGA4Request(url) {
  return GA4_PATTERN.test(url);
}

/**
 * Handle incoming request (Omnibug style POST body handling)
 */
function handleBeforeRequest(details) {
  const { tabId, url, requestBody, timeStamp, requestId, method, initiator } = details;

  // Ignore non-tab requests and OPTIONS
  if (tabId < 0 || method === 'OPTIONS') return;

  // Validate URL pattern - filter GA4 requests
  if (!isValidGA4Request(url)) return;

  console.log('[GA4 Capture] Captured:', url.substring(0, 80));

  // Parse POST body (Omnibug style)
  let postData = '';
  let postError = false;
  
  if (method === 'POST' && requestBody) {
    if (requestBody.error) {
      postError = true;
    } else if (requestBody.raw && requestBody.raw[0]) {
      // Convert Uint8Array to string (Omnibug method)
      postData = new Uint8Array(requestBody.raw[0].bytes)
        .reduce((data, byte) => data + String.fromCharCode(byte), '');
    } else if (requestBody.formData && typeof requestBody.formData === 'object') {
      // Handle form data object
      postData = requestBody.formData;
    }
  }
  
  // Get visit info for this tab
  const visit = activeVisits.get(tabId);

  const request = {
    id: requestId,
    tabId,
    url,
    method,
    postData,
    postError,
    initiator: initiator || '',
    timestamp: new Date(timeStamp).toISOString(),
    status: 'pending',
    // Add visit tracking
    visitId: visit?.visitId || null,
    screenshotId: visit?.screenshotId || null,
    visitUrl: visit?.url || null
  };
  
  // Store request
  if (!capturedRequests.has(tabId)) {
    capturedRequests.set(tabId, []);
  }
  capturedRequests.get(tabId).push(request);
  
  // Notify DevTools panel
  notifyDevTools(tabId, {
    type: 'NEW_REQUEST',
    request
  });
}

/**
 * Handle completed request
 */
function handleCompleted(details) {
  const { tabId, requestId, statusCode, url } = details;

  if (tabId < 0) return;
  if (!isValidGA4Request(url)) return;

  const requests = capturedRequests.get(tabId);
  if (!requests) return;

  const request = requests.find(r => r.id === requestId);
  if (request) {
    // GA4 returns 204 for success
    request.status = statusCode === 204 ? 'success' : `error:${statusCode}`;
    request.statusCode = statusCode;

    // Notify DevTools if connected
    notifyDevTools(tabId, {
      type: 'REQUEST_COMPLETED',
      requestId,
      status: request.status,
      statusCode
    });
  }
}

/**
 * Handle request error
 */
function handleError(details) {
  const { tabId, requestId, error, url } = details;

  if (tabId < 0) return;
  if (!isValidGA4Request(url)) return;

  const requests = capturedRequests.get(tabId);
  if (!requests) return;

  const request = requests.find(r => r.id === requestId);
  if (request) {
    request.status = 'error';
    request.error = error;

    // Notify DevTools if connected
    notifyDevTools(tabId, {
      type: 'REQUEST_ERROR',
      requestId,
      error
    });
  }
}

/**
 * Check if tab has DevTools panel open (Omnibug style)
 */
function tabHasDevToolsOpen(tabId) {
  return (tabId !== -1 && tabId in tabs);
}

/**
 * Send message to DevTools panel (with error handling)
 */
function notifyDevTools(tabId, message) {
  if (tabHasDevToolsOpen(tabId)) {
    try {
      tabs[tabId].postMessage(message);
    } catch (e) {
      console.error('[GA4 Capture] Failed to notify DevTools:', e.message);
      // Remove invalid connection
      delete tabs[tabId];
    }
  }
}

/**
 * Handle connections from DevTools panel (Omnibug style)
 * Port name = tabId (e.g., "123")
 */
chrome.runtime.onConnect.addListener((port) => {
  const tabId = port.name;

  // Only accept connections from devtools panels (numeric tab IDs)
  if (!/^\d+$/.test(tabId)) {
    console.log(`[GA4 Capture] Ignoring non-devtools port: ${port.name}`);
    return;
  }

  console.log(`[GA4 Capture] DevTools panel connected for tab ${tabId}`);

  // Store connection using tabId as key (Omnibug style)
  tabs[tabId] = port;

  // Keep-alive timer (Omnibug style - 250 seconds)
  const forceReconnect = () => {
    console.log(`[GA4 Capture] Forcing reconnect for tab ${tabId}`);
    deleteTimer(port);
    port.disconnect();
  };

  const deleteTimer = (p) => {
    if (p._timer) {
      clearTimeout(p._timer);
      delete p._timer;
    }
    delete tabs[tabId];
  };

  port._timer = setTimeout(forceReconnect, 250000);

  // Send existing requests for this tab immediately
  const existing = capturedRequests.get(parseInt(tabId)) || [];
  if (existing.length > 0) {
    port.postMessage({
      type: 'INIT_DATA',
      requests: existing
    });
  }

  port.onMessage.addListener((messages) => {
    // Reset keep-alive timer on any message
    if (port._timer) clearTimeout(port._timer);
    port._timer = setTimeout(forceReconnect, 250000);

    // Handle messages (can be array or single message)
    const msgArray = Array.isArray(messages) ? messages : [messages];
    msgArray.forEach((msg) => {
      if (msg.type === 'CLEAR') {
        capturedRequests.set(parseInt(tabId), []);
        activeVisits.delete(parseInt(tabId));
      }

      if (msg.type === 'GET_REQUESTS') {
        const requests = capturedRequests.get(parseInt(tabId)) || [];
        port.postMessage({
          type: 'ALL_REQUESTS',
          requests
        });
      }

      if (msg.type === 'GET_CURRENT_VISIT') {
        const visit = activeVisits.get(parseInt(tabId));
        port.postMessage({
          type: 'CURRENT_VISIT',
          visit: visit || null
        });
      }
    });
  });

  port.onDisconnect.addListener(() => {
    console.log(`[GA4 Capture] DevTools panel disconnected for tab ${tabId}`);
    deleteTimer(port);
  });
});

/**
 * Clean up when tab is closed
 */
chrome.tabs.onRemoved.addListener((tabId) => {
  capturedRequests.delete(tabId);
  activeVisits.delete(tabId);
  if (pendingCaptures.has(tabId)) {
    clearTimeout(pendingCaptures.get(tabId));
    pendingCaptures.delete(tabId);
  }
  delete tabs[tabId];
});

/**
 * Handle navigation commit (track new page visit)
 */
chrome.webNavigation.onCommitted.addListener((details) => {
  const { tabId, frameId, url, documentId, transitionType } = details;

  // Only top-level frame
  if (frameId !== 0) return;

  // Skip chrome:// and extension:// URLs
  if (url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

  // Create visit ID: tabId:documentId
  const visitId = `${tabId}:${documentId}`;
  const screenshotId = `${tabId}-${documentId}-${Date.now()}`;

  // Store visit info
  activeVisits.set(tabId, {
    documentId,
    url,
    visitId,
    screenshotId,
    timestamp: Date.now(),
    transitionType,
    hasScreenshot: false
  });

  console.log('[GA4 Capture] New visit:', visitId, url);

  // Notify DevTools if connected
  if (tabHasDevToolsOpen(tabId)) {
    notifyDevTools(tabId, {
      type: 'NAVIGATION',
      url,
      visitId,
      screenshotId,
      documentId,
      transitionType
    });
  }
});

/**
 * Handle page load completion - capture screenshot
 */
chrome.webNavigation.onCompleted.addListener((details) => {
  const { tabId, frameId, url, documentId } = details;

  // Only top-level frame
  if (frameId !== 0) return;

  // Skip chrome:// and extension:// URLs
  if (url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

  // Cancel any pending capture for this tab
  if (pendingCaptures.has(tabId)) {
    clearTimeout(pendingCaptures.get(tabId));
  }

  // Delay capture to allow page rendering to complete
  const timeoutId = setTimeout(() => {
    captureScreenshot(tabId, documentId);
    pendingCaptures.delete(tabId);
  }, 500);

  pendingCaptures.set(tabId, timeoutId);
});

/**
 * Queue screenshot capture with rate limiting
 */
function captureScreenshot(tabId, documentId) {
  // Add to queue
  screenshotRateLimiter.queue.push({ tabId, documentId });

  // Process queue if not already processing
  if (!screenshotRateLimiter.isProcessing) {
    processScreenshotQueue();
  }
}

/**
 * Process screenshot queue with rate limiting
 */
async function processScreenshotQueue() {
  if (screenshotRateLimiter.queue.length === 0) {
    screenshotRateLimiter.isProcessing = false;
    return;
  }

  screenshotRateLimiter.isProcessing = true;

  // Calculate wait time
  const now = Date.now();
  const timeSinceLastCapture = now - screenshotRateLimiter.lastCaptureTime;
  const waitTime = Math.max(0, screenshotRateLimiter.minInterval - timeSinceLastCapture);

  if (waitTime > 0) {
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  // Get next item from queue
  const { tabId, documentId } = screenshotRateLimiter.queue.shift();

  // Execute capture
  await executeScreenshotCapture(tabId, documentId);

  // Update last capture time
  screenshotRateLimiter.lastCaptureTime = Date.now();

  // Process next item in queue
  processScreenshotQueue();
}

/**
 * Execute actual screenshot capture
 */
async function executeScreenshotCapture(tabId, documentId) {
  const visit = activeVisits.get(tabId);

  // Verify we're still on the same document
  if (!visit || visit.documentId !== documentId) {
    console.log('[GA4 Capture] Document changed, skipping screenshot');
    return;
  }

  try {
    // Get the tab's windowId - service workers have no "current window",
    // so passing null to captureVisibleTab fails with activeTab error
    const tab = await chrome.tabs.get(tabId);
    const windowId = tab.windowId;

    // Capture visible tab with explicit windowId
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: 'png',
      quality: 80
    });

    // Update visit with screenshot status
    visit.hasScreenshot = true;

    // Notify DevTools panel with screenshot
    if (tabHasDevToolsOpen(tabId)) {
      notifyDevTools(tabId, {
        type: 'SCREENSHOT_CAPTURED',
        visitId: visit.visitId,
        screenshotId: visit.screenshotId,
        url: visit.url,
        dataUrl,
        timestamp: Date.now(),
        documentId,
        transitionType: visit.transitionType
      });
    }

    console.log('[GA4 Capture] Screenshot captured for visit:', visit.visitId);
  } catch (error) {
    // Silently ignore tab-related errors - not a real failure
    if (error.message?.includes('Tabs cannot be edited right now') ||
        error.message?.includes('No tab with id') ||
        error.message?.includes('activeTab')) {
      return;
    }

    // Silently ignore rate limit errors - will be retried
    if (error.message?.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND')) {
      console.log('[GA4 Capture] Screenshot rate limited, will retry');
      // Re-queue with same documentId
      screenshotRateLimiter.queue.unshift({ tabId, documentId });
      return;
    }

    console.error('[GA4 Capture] Screenshot capture failed:', error.message);

    // Notify panel about failure
    if (tabHasDevToolsOpen(tabId)) {
      notifyDevTools(tabId, {
        type: 'SCREENSHOT_ERROR',
        visitId: visit.visitId,
        error: error.message
      });
    }
  }
}

console.log('[GA4 Capture] Service worker ready');
