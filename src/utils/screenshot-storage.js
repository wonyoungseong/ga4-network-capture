/**
 * Screenshot Storage using IndexedDB
 * Stores screenshots as Blobs with visitId mapping
 */

const DB_NAME = 'ga4-capture-screenshots';
const DB_VERSION = 1;
const STORE_NAME = 'screenshots';

let db = null;

/**
 * Open IndexedDB connection
 */
export async function openDB() {
  if (db) return db;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to open database:', request.error);
      reject(request.error);
    };

    request.onsuccess = () => {
      db = request.result;
      console.log('[Screenshot Storage] Database opened successfully');
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = event.target.result;

      // Create screenshots object store
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'screenshotId' });
        store.createIndex('visitId', 'visitId', { unique: false });
        store.createIndex('tabId', 'tabId', { unique: false });
        store.createIndex('timestamp', 'timestamp', { unique: false });
        console.log('[Screenshot Storage] Object store created');
      }
    };
  });
}

/**
 * Save screenshot to IndexedDB
 * @param {Object} data - Screenshot data
 * @param {string} data.screenshotId - Unique ID (tabId-documentId-timestamp)
 * @param {string} data.visitId - Visit ID (tabId:documentId)
 * @param {number} data.tabId - Tab ID
 * @param {string} data.documentId - Document ID from Chrome
 * @param {string} data.url - Page URL
 * @param {Blob} data.blob - Screenshot image blob
 * @param {number} data.timestamp - Capture timestamp
 * @param {string} data.transitionType - Navigation transition type
 */
export async function saveScreenshot(data) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.put(data);

    request.onsuccess = () => {
      console.log('[Screenshot Storage] Screenshot saved:', data.screenshotId);
      resolve(data.screenshotId);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to save screenshot:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Get screenshot by screenshotId
 * @param {string} screenshotId - Screenshot ID
 * @returns {Promise<Object|null>} Screenshot data or null
 */
export async function getScreenshot(screenshotId) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.get(screenshotId);

    request.onsuccess = () => {
      resolve(request.result || null);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to get screenshot:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Get screenshot by visitId
 * @param {string} visitId - Visit ID
 * @returns {Promise<Object|null>} Screenshot data or null
 */
export async function getScreenshotByVisitId(visitId) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('visitId');

    const request = index.get(visitId);

    request.onsuccess = () => {
      resolve(request.result || null);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to get screenshot by visitId:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Get all screenshots for a tab
 * @param {number} tabId - Tab ID
 * @returns {Promise<Array>} Array of screenshot data
 */
export async function getScreenshotsByTab(tabId) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('tabId');

    const request = index.getAll(tabId);

    request.onsuccess = () => {
      resolve(request.result || []);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to get screenshots by tab:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Get all screenshots
 * @returns {Promise<Array>} Array of all screenshot data
 */
export async function getAllScreenshots() {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.getAll();

    request.onsuccess = () => {
      resolve(request.result || []);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to get all screenshots:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Delete screenshots for a tab
 * @param {number} tabId - Tab ID
 */
export async function deleteScreenshotsByTab(tabId) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('tabId');

    const request = index.getAllKeys(tabId);

    request.onsuccess = () => {
      const keys = request.result;
      keys.forEach(key => {
        store.delete(key);
      });
      console.log(`[Screenshot Storage] Deleted ${keys.length} screenshots for tab ${tabId}`);
      resolve(keys.length);
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to delete screenshots:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Clear all screenshots
 */
export async function clearAll() {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.clear();

    request.onsuccess = () => {
      console.log('[Screenshot Storage] All screenshots cleared');
      resolve();
    };

    request.onerror = () => {
      console.error('[Screenshot Storage] Failed to clear screenshots:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Convert data URL to Blob
 * @param {string} dataUrl - Data URL string
 * @returns {Blob} Image blob
 */
export function dataUrlToBlob(dataUrl) {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Create object URL from blob for display
 * @param {Blob} blob - Image blob
 * @returns {string} Object URL
 */
export function createBlobUrl(blob) {
  return URL.createObjectURL(blob);
}

/**
 * Revoke object URL to free memory
 * @param {string} url - Object URL
 */
export function revokeBlobUrl(url) {
  URL.revokeObjectURL(url);
}
