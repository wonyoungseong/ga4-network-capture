/**
 * QA Recording Storage - IndexedDB for video recordings
 * Hybrid approach: IndexedDB for browser playback + Downloads for backup
 */

const DB_NAME = 'ga4-qa-recordings';
const DB_VERSION = 1;
const STORE_NAME = 'recordings';

// Storage configuration
const STORAGE_CONFIG = {
  maxRecordings: 20,        // Maximum recordings in IndexedDB
  maxStorageMB: 500,        // Maximum storage in MB
  autoCleanupDays: 7        // Auto-cleanup after N days
};

let db = null;

/**
 * Open IndexedDB database
 */
export async function openDB() {
  if (db) return db;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('[QA Storage] Failed to open database:', request.error);
      reject(request.error);
    };

    request.onsuccess = () => {
      db = request.result;
      console.log('[QA Storage] Database opened successfully');
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = event.target.result;

      // Create recordings store
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        console.log('[QA Storage] Object store created');
      }
    };
  });
}

/**
 * Save recording to IndexedDB
 * @param {Object} recording - Recording data
 * @param {string} recording.id - Unique ID
 * @param {Blob} recording.videoBlob - Video blob
 * @param {Object} recording.metadata - Metadata (issue, events, etc.)
 * @param {number} recording.createdAt - Timestamp
 * @param {string} recording.status - 'saved' | 'exported'
 */
export async function saveRecording(recording) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.put(recording);

    request.onsuccess = () => {
      console.log('[QA Storage] Recording saved:', recording.id);
      resolve(recording.id);
    };

    request.onerror = () => {
      console.error('[QA Storage] Failed to save recording:', request.error);
      reject(request.error);
    };
  });
}

/**
 * Get recording by ID
 * @param {string} id - Recording ID
 */
export async function getRecording(id) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.get(id);

    request.onsuccess = () => {
      resolve(request.result || null);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Get all recordings sorted by createdAt (descending)
 */
export async function getAllRecordings() {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.getAll();

    request.onsuccess = () => {
      const recordings = request.result || [];
      // Sort by createdAt descending (newest first)
      recordings.sort((a, b) => b.createdAt - a.createdAt);
      resolve(recordings);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Update recording metadata
 * @param {string} id - Recording ID
 * @param {Object} updates - Fields to update
 */
export async function updateRecording(id, updates) {
  const recording = await getRecording(id);
  if (!recording) {
    throw new Error('Recording not found: ' + id);
  }

  const updated = { ...recording, ...updates };
  await saveRecording(updated);
  return updated;
}

/**
 * Delete recording from IndexedDB
 * @param {string} id - Recording ID
 */
export async function deleteRecording(id) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.delete(id);

    request.onsuccess = () => {
      console.log('[QA Storage] Recording deleted:', id);
      resolve();
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Clear all recordings
 */
export async function clearAllRecordings() {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const request = store.clear();

    request.onsuccess = () => {
      console.log('[QA Storage] All recordings cleared');
      resolve();
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
}

/**
 * Check and cleanup storage (remove old recordings)
 */
export async function checkAndCleanupStorage() {
  const recordings = await getAllRecordings();

  // Remove recordings older than autoCleanupDays
  const cutoffTime = Date.now() - (STORAGE_CONFIG.autoCleanupDays * 24 * 60 * 60 * 1000);
  const oldRecordings = recordings.filter(r => r.createdAt < cutoffTime);

  for (const rec of oldRecordings) {
    await deleteRecording(rec.id);
    console.log('[QA Storage] Auto-deleted old recording:', rec.id);
  }

  // Check if exceeds maxRecordings
  const remainingRecordings = await getAllRecordings();
  if (remainingRecordings.length > STORAGE_CONFIG.maxRecordings) {
    // Delete oldest recordings
    const toDelete = remainingRecordings
      .slice(STORAGE_CONFIG.maxRecordings);

    for (const rec of toDelete) {
      await deleteRecording(rec.id);
      console.log('[QA Storage] Deleted excess recording:', rec.id);
    }
  }
}

/**
 * Get storage statistics
 */
export async function getStorageStats() {
  const recordings = await getAllRecordings();

  let totalSize = 0;
  for (const rec of recordings) {
    if (rec.videoBlob) {
      totalSize += rec.videoBlob.size;
    }
  }

  return {
    count: recordings.length,
    totalSizeBytes: totalSize,
    totalSizeMB: (totalSize / (1024 * 1024)).toFixed(2),
    maxRecordings: STORAGE_CONFIG.maxRecordings,
    maxStorageMB: STORAGE_CONFIG.maxStorageMB
  };
}

/**
 * Generate unique recording ID
 */
export function generateRecordingId() {
  return `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Generate filename from metadata
 * Format: YYYYMMDD_HHMMSS_eventname.webm
 */
export function generateFilename(metadata) {
  const date = new Date(metadata?.createdAt || Date.now());
  const dateStr = date.toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);

  const eventName = metadata?.issue?.eventName || 'recording';
  const sanitized = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');

  return `${dateStr}_${sanitized}`;
}

/**
 * Format duration in seconds to MM:SS
 */
export function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Format timestamp in milliseconds to MM:SS
 */
export function formatTimestamp(ms) {
  return formatDuration(ms / 1000);
}
