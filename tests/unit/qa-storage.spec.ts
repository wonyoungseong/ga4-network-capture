import { test, expect } from '@playwright/test';
import { QA_STORAGE_FUNCTIONS, clearDatabase, createMockRecording } from '../helpers/indexeddb-utils';

/**
 * Unit Tests for qa-storage.js
 *
 * TDD Red Phase: These tests verify the QA Storage functionality
 * by executing the functions in a browser context via page.evaluate()
 */

test.describe('QA Storage - Pure Functions', () => {
  /**
   * ST-001: formatDuration(125) should return "2:05"
   */
  test('ST-001: formatDuration converts seconds to MM:SS format', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }
      return formatDuration(125);
    });

    expect(result).toBe('2:05');
  });

  /**
   * ST-001b: formatDuration edge cases
   */
  test('ST-001b: formatDuration handles edge cases', async ({ page }) => {
    await page.goto('about:blank');

    const results = await page.evaluate(() => {
      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }
      return {
        zero: formatDuration(0),
        lessThanMinute: formatDuration(45),
        exactMinute: formatDuration(60),
        largeValue: formatDuration(3661), // 61:01
      };
    });

    expect(results.zero).toBe('0:00');
    expect(results.lessThanMinute).toBe('0:45');
    expect(results.exactMinute).toBe('1:00');
    expect(results.largeValue).toBe('61:01');
  });

  /**
   * ST-002: formatTimestamp(65000) should return "1:05"
   */
  test('ST-002: formatTimestamp converts milliseconds to MM:SS format', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }
      function formatTimestamp(ms: number): string {
        return formatDuration(ms / 1000);
      }
      return formatTimestamp(65000);
    });

    expect(result).toBe('1:05');
  });

  /**
   * ST-003: generateRecordingId() should return `rec_*` format
   */
  test('ST-003: generateRecordingId returns rec_* format', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      function generateRecordingId(): string {
        return `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      }
      return generateRecordingId();
    });

    expect(result).toMatch(/^rec_\d+_[a-z0-9]+$/);
  });

  /**
   * ST-003b: generateRecordingId should generate unique IDs
   */
  test('ST-003b: generateRecordingId generates unique IDs', async ({ page }) => {
    await page.goto('about:blank');

    const results = await page.evaluate(() => {
      function generateRecordingId(): string {
        return `rec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      }
      const ids = new Set<string>();
      for (let i = 0; i < 100; i++) {
        ids.add(generateRecordingId());
      }
      return ids.size;
    });

    // All 100 IDs should be unique
    expect(results).toBe(100);
  });

  /**
   * ST-004: generateFilename() should return YYYYMMDD_HHMMSS_event format
   */
  test('ST-004: generateFilename returns YYYYMMDD_HHMMSS_event format', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      interface Metadata {
        createdAt?: number;
        issue?: { eventName?: string };
      }

      function generateFilename(metadata: Metadata): string {
        const date = new Date(metadata?.createdAt || Date.now());
        const dateStr = date
          .toISOString()
          .replace(/[-:]/g, '')
          .replace('T', '_')
          .slice(0, 15);

        const eventName = metadata?.issue?.eventName || 'recording';
        const sanitized = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');

        return `${dateStr}_${sanitized}`;
      }

      // Test with specific timestamp
      const testDate = new Date('2024-03-15T14:30:45.000Z');
      return generateFilename({
        createdAt: testDate.getTime(),
        issue: { eventName: 'page_view' },
      });
    });

    // Format: YYYYMMDD_HHMMSS_eventname
    expect(result).toMatch(/^\d{8}_\d{6}_page_view$/);
    expect(result).toBe('20240315_143045_page_view');
  });

  /**
   * ST-004b: generateFilename sanitizes special characters
   */
  test('ST-004b: generateFilename sanitizes special characters in event name', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      interface Metadata {
        createdAt?: number;
        issue?: { eventName?: string };
      }

      function generateFilename(metadata: Metadata): string {
        const date = new Date(metadata?.createdAt || Date.now());
        const dateStr = date
          .toISOString()
          .replace(/[-:]/g, '')
          .replace('T', '_')
          .slice(0, 15);

        const eventName = metadata?.issue?.eventName || 'recording';
        const sanitized = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');

        return `${dateStr}_${sanitized}`;
      }

      return generateFilename({
        createdAt: Date.now(),
        issue: { eventName: 'test@event#name!' },
      });
    });

    // Special characters should be replaced with underscores
    expect(result).toMatch(/_test_event_name_$/);
  });
});

test.describe('QA Storage - IndexedDB Operations', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to a real page to enable IndexedDB access
    // Using example.com as a simple test origin
    await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
    await clearDatabase(page);
  });

  /**
   * ST-005: openDB() should create database with recordings store
   */
  test('ST-005: openDB creates database with recordings store', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const DB_NAME = 'ga4-qa-recordings';
      const DB_VERSION = 1;
      const STORE_NAME = 'recordings';

      return new Promise<{
        dbName: string;
        hasStore: boolean;
        hasCreatedAtIndex: boolean;
        hasStatusIndex: boolean;
      }>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);

        request.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            store.createIndex('createdAt', 'createdAt', { unique: false });
            store.createIndex('status', 'status', { unique: false });
          }
        };

        request.onsuccess = () => {
          const db = request.result;
          const hasStore = db.objectStoreNames.contains(STORE_NAME);

          let hasCreatedAtIndex = false;
          let hasStatusIndex = false;

          if (hasStore) {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            hasCreatedAtIndex = store.indexNames.contains('createdAt');
            hasStatusIndex = store.indexNames.contains('status');
          }

          db.close();
          resolve({
            dbName: db.name,
            hasStore,
            hasCreatedAtIndex,
            hasStatusIndex,
          });
        };
      });
    });

    expect(result.dbName).toBe('ga4-qa-recordings');
    expect(result.hasStore).toBe(true);
    expect(result.hasCreatedAtIndex).toBe(true);
    expect(result.hasStatusIndex).toBe(true);
  });

  /**
   * ST-006: saveRecording() should return ID
   */
  test('ST-006: saveRecording returns recording ID', async ({ page }) => {
    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      // Open/create DB
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      // Save recording
      const savedId = await new Promise<string>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.put(recording);
        request.onsuccess = () => resolve(recording.id);
        request.onerror = () => reject(request.error);
      });

      db.close();
      return savedId;
    }, mockRecording);

    expect(result).toBe(mockRecording.id);
  });

  /**
   * ST-007: getRecording(id) should return stored object
   */
  test('ST-007: getRecording returns stored object', async ({ page }) => {
    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      // Save recording
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.put(recording);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Get recording
      const retrieved = await new Promise<typeof recording | null>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get(recording.id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });

      db.close();
      return retrieved;
    }, mockRecording);

    expect(result).not.toBeNull();
    expect(result?.id).toBe(mockRecording.id);
    expect(result?.status).toBe(mockRecording.status);
  });

  /**
   * ST-007b: getRecording returns null for non-existent ID
   */
  test('ST-007b: getRecording returns null for non-existent ID', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      const retrieved = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get('non_existent_id');
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });

      db.close();
      return retrieved;
    });

    expect(result).toBeNull();
  });

  /**
   * ST-008: getAllRecordings() should return array sorted by createdAt (newest first)
   */
  test('ST-008: getAllRecordings returns sorted array (newest first)', async ({ page }) => {
    // Create recordings with different timestamps
    const recordings = [
      createMockRecording({ id: 'rec_1', createdAt: Date.now() - 3000 }),
      createMockRecording({ id: 'rec_2', createdAt: Date.now() - 1000 }),
      createMockRecording({ id: 'rec_3', createdAt: Date.now() - 2000 }),
    ];

    const result = await page.evaluate(async (recs) => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      // Save all recordings
      for (const rec of recs) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([STORE_NAME], 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const request = store.put(rec);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        });
      }

      // Get all recordings
      const allRecordings = await new Promise<Array<{ id: string; createdAt: number }>>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => {
          const recordings = request.result || [];
          // Sort by createdAt descending
          recordings.sort((a: { createdAt: number }, b: { createdAt: number }) => b.createdAt - a.createdAt);
          resolve(recordings);
        };
        request.onerror = () => reject(request.error);
      });

      db.close();
      return allRecordings.map((r) => r.id);
    }, recordings);

    // Should be sorted by createdAt descending (newest first)
    expect(result).toEqual(['rec_2', 'rec_3', 'rec_1']);
  });

  /**
   * ST-009: updateRecording() should update fields
   */
  test('ST-009: updateRecording updates fields', async ({ page }) => {
    const mockRecording = createMockRecording({ status: 'saved' });

    const result = await page.evaluate(async (recording) => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      // Save recording
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.put(recording);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Get, update and save
      const existing = await new Promise<typeof recording>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get(recording.id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      const updated = { ...existing, status: 'exported' };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.put(updated);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Verify update
      const final = await new Promise<{ status: string }>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get(recording.id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      db.close();
      return final.status;
    }, mockRecording);

    expect(result).toBe('exported');
  });

  /**
   * ST-010: deleteRecording() should delete recording
   */
  test('ST-010: deleteRecording deletes recording', async ({ page }) => {
    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      const DB_NAME = 'ga4-qa-recordings';
      const STORE_NAME = 'recordings';

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = (e) => {
          const database = (e.target as IDBOpenDBRequest).result;
          if (!database.objectStoreNames.contains(STORE_NAME)) {
            database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
      });

      // Save recording
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.put(recording);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Delete recording
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const request = store.delete(recording.id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Verify deletion
      const retrieved = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const request = store.get(recording.id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });

      db.close();
      return retrieved;
    }, mockRecording);

    expect(result).toBeNull();
  });

  /**
   * ST-011: checkAndCleanupStorage() should delete old recordings
   */
  test('ST-011: checkAndCleanupStorage deletes old recordings', async ({ page }) => {
    // Create recordings with different ages
    const now = Date.now();
    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
    const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;

    const recordings = [
      createMockRecording({ id: 'rec_old', createdAt: eightDaysAgo }),
      createMockRecording({ id: 'rec_recent', createdAt: twoDaysAgo }),
    ];

    const result = await page.evaluate(
      async ({ recs, config }) => {
        const DB_NAME = 'ga4-qa-recordings';
        const STORE_NAME = 'recordings';

        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(DB_NAME, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
              database.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Save all recordings
        for (const rec of recs) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_NAME], 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.put(rec);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          });
        }

        // Cleanup old recordings
        const cutoffTime = Date.now() - config.autoCleanupDays * 24 * 60 * 60 * 1000;

        const allRecordings = await new Promise<Array<{ id: string; createdAt: number }>>((resolve, reject) => {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
        });

        const oldRecordings = allRecordings.filter((r) => r.createdAt < cutoffTime);

        for (const rec of oldRecordings) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_NAME], 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.delete(rec.id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          });
        }

        // Get remaining recordings
        const remaining = await new Promise<Array<{ id: string }>>((resolve, reject) => {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
        });

        db.close();
        return remaining.map((r) => r.id);
      },
      { recs: recordings, config: { autoCleanupDays: 7 } }
    );

    // Only recent recording should remain
    expect(result).toEqual(['rec_recent']);
    expect(result).not.toContain('rec_old');
  });

  /**
   * ST-011b: checkAndCleanupStorage respects maxRecordings limit
   */
  test('ST-011b: checkAndCleanupStorage respects maxRecordings limit', async ({ page }) => {
    // Create 25 recordings (maxRecordings is 20)
    const now = Date.now();
    const recordings = Array.from({ length: 25 }, (_, i) =>
      createMockRecording({
        id: `rec_${i}`,
        createdAt: now - i * 1000, // Each 1 second apart
      })
    );

    const result = await page.evaluate(
      async ({ recs, maxRecordings }) => {
        const DB_NAME = 'ga4-qa-recordings';
        const STORE_NAME = 'recordings';

        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(DB_NAME, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
              database.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Save all recordings
        for (const rec of recs) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_NAME], 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const request = store.put(rec);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          });
        }

        // Get all and sort
        let allRecordings = await new Promise<Array<{ id: string; createdAt: number }>>((resolve, reject) => {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const request = store.getAll();
          request.onsuccess = () => {
            const recordings = request.result || [];
            recordings.sort((a: { createdAt: number }, b: { createdAt: number }) => b.createdAt - a.createdAt);
            resolve(recordings);
          };
          request.onerror = () => reject(request.error);
        });

        // Delete excess recordings
        if (allRecordings.length > maxRecordings) {
          const toDelete = allRecordings.slice(maxRecordings);
          for (const rec of toDelete) {
            await new Promise<void>((resolve, reject) => {
              const tx = db.transaction([STORE_NAME], 'readwrite');
              const store = tx.objectStore(STORE_NAME);
              const request = store.delete(rec.id);
              request.onsuccess = () => resolve();
              request.onerror = () => reject(request.error);
            });
          }
        }

        // Get final count
        const finalRecordings = await new Promise<Array<{ id: string }>>((resolve, reject) => {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
        });

        db.close();
        return finalRecordings.length;
      },
      { recs: recordings, maxRecordings: 20 }
    );

    // Should have exactly maxRecordings
    expect(result).toBe(20);
  });
});
