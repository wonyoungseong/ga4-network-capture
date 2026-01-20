import { Page } from '@playwright/test';

/**
 * IndexedDB testing utilities
 * These functions are meant to be executed via page.evaluate()
 */

export const DB_NAME = 'ga4-qa-recordings';
export const DB_VERSION = 1;
export const STORE_NAME = 'recordings';

/**
 * Clear IndexedDB database before tests
 */
export async function clearDatabase(page: Page): Promise<void> {
  await page.evaluate((dbName) => {
    return new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        console.warn('Database deletion blocked');
        resolve();
      };
    });
  }, DB_NAME);
}

/**
 * Get all database names (for debugging)
 */
export async function getDatabaseNames(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const databases = await indexedDB.databases();
    return databases.map((db) => db.name || '');
  });
}

/**
 * Check if database exists
 */
export async function databaseExists(page: Page): Promise<boolean> {
  return page.evaluate(async (dbName) => {
    const databases = await indexedDB.databases();
    return databases.some((db) => db.name === dbName);
  }, DB_NAME);
}

/**
 * Get record count in store
 */
export async function getRecordCount(page: Page): Promise<number> {
  return page.evaluate(
    async ({ dbName, storeName }) => {
      return new Promise<number>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve(0);
            return;
          }
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const countReq = store.count();
          countReq.onsuccess = () => {
            db.close();
            resolve(countReq.result);
          };
          countReq.onerror = () => {
            db.close();
            reject(countReq.error);
          };
        };
      });
    },
    { dbName: DB_NAME, storeName: STORE_NAME }
  );
}

/**
 * Create a mock recording object for testing
 */
export interface MockRecording {
  id: string;
  createdAt: number;
  status: 'saved' | 'exported';
  duration: number;
  videoBlob?: Blob;
  issue?: {
    eventName: string;
    summary: string;
    severity: 'low' | 'medium' | 'high';
    currentBehavior: string;
    expectedBehavior: string;
    verificationSteps: string[];
  };
  capturedEvents?: Array<{
    timestamp: number;
    eventName: string;
    url: string;
    params: Record<string, unknown>;
  }>;
  environment?: {
    userAgent: string;
    measurementId: string;
  };
}

export function createMockRecording(overrides: Partial<MockRecording> = {}): MockRecording {
  const id = `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const createdAt = Date.now();

  return {
    id,
    createdAt,
    status: 'saved',
    duration: 30,
    issue: {
      eventName: 'page_view',
      summary: 'Test issue summary',
      severity: 'medium',
      currentBehavior: 'Current behavior description',
      expectedBehavior: 'Expected behavior description',
      verificationSteps: ['Step 1', 'Step 2', 'Step 3'],
    },
    capturedEvents: [
      {
        timestamp: 1000,
        eventName: 'page_view',
        url: 'https://example.com/page1',
        params: { page_title: 'Page 1' },
      },
      {
        timestamp: 5000,
        eventName: 'scroll',
        url: 'https://example.com/page1',
        params: { percent_scrolled: 50 },
      },
    ],
    environment: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      measurementId: 'G-TESTID123',
    },
    ...overrides,
  };
}

/**
 * Inject qa-storage.js into page for testing
 */
export async function injectQAStorageScript(page: Page, scriptPath: string): Promise<void> {
  // Read the script file and inject it
  await page.addScriptTag({ path: scriptPath, type: 'module' });
}

/**
 * QA Storage function definitions for page.evaluate()
 * These match the functions in qa-storage.js
 */
export const QA_STORAGE_FUNCTIONS = `
const DB_NAME = 'ga4-qa-recordings';
const DB_VERSION = 1;
const STORE_NAME = 'recordings';

const STORAGE_CONFIG = {
  maxRecordings: 20,
  maxStorageMB: 500,
  autoCleanupDays: 7
};

let db = null;

async function openDB() {
  if (db) return db;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('status', 'status', { unique: false });
      }
    };
  });
}

async function saveRecording(recording) {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(recording);
    request.onsuccess = () => resolve(recording.id);
    request.onerror = () => reject(request.error);
  });
}

async function getRecording(id) {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function getAllRecordings() {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => {
      const recordings = request.result || [];
      recordings.sort((a, b) => b.createdAt - a.createdAt);
      resolve(recordings);
    };
    request.onerror = () => reject(request.error);
  });
}

async function updateRecording(id, updates) {
  const recording = await getRecording(id);
  if (!recording) throw new Error('Recording not found: ' + id);
  const updated = { ...recording, ...updates };
  await saveRecording(updated);
  return updated;
}

async function deleteRecording(id) {
  const database = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function checkAndCleanupStorage() {
  const recordings = await getAllRecordings();
  const cutoffTime = Date.now() - (STORAGE_CONFIG.autoCleanupDays * 24 * 60 * 60 * 1000);
  const oldRecordings = recordings.filter(r => r.createdAt < cutoffTime);

  for (const rec of oldRecordings) {
    await deleteRecording(rec.id);
  }

  const remainingRecordings = await getAllRecordings();
  if (remainingRecordings.length > STORAGE_CONFIG.maxRecordings) {
    const toDelete = remainingRecordings.slice(STORAGE_CONFIG.maxRecordings);
    for (const rec of toDelete) {
      await deleteRecording(rec.id);
    }
  }
}

function generateRecordingId() {
  return 'rec_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

function generateFilename(metadata) {
  const date = new Date(metadata?.createdAt || Date.now());
  const dateStr = date.toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
  const eventName = metadata?.issue?.eventName || 'recording';
  const sanitized = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return dateStr + '_' + sanitized;
}

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins + ':' + secs.toString().padStart(2, '0');
}

function formatTimestamp(ms) {
  return formatDuration(ms / 1000);
}
`;
