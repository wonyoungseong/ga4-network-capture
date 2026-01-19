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
  
  const request = {
    id: requestId,
    tabId,
    url,
    method,
    postData,
    postError,
    initiator: initiator || '',
    timestamp: new Date(timeStamp).toISOString(),
    status: 'pending'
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
      }

      if (msg.type === 'GET_REQUESTS') {
        const requests = capturedRequests.get(parseInt(tabId)) || [];
        port.postMessage({
          type: 'ALL_REQUESTS',
          requests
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
  delete tabs[tabId];
});

/**
 * Handle navigation (notify panel on new page load)
 */
chrome.webNavigation.onCommitted.addListener((details) => {
  const { tabId, frameId, url } = details;

  // Only top-level frame and only if panel is open
  if (frameId !== 0 || !tabHasDevToolsOpen(tabId)) return;

  notifyDevTools(tabId, {
    type: 'NAVIGATION',
    url
  });
});

console.log('[GA4 Capture] Service worker ready');
