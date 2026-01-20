import { test, expect } from '@playwright/test';
import { clearDatabase, createMockRecording, DB_NAME, STORE_NAME } from '../helpers/indexeddb-utils';

/**
 * Integration Tests for IndexedDB Operations
 *
 * These tests verify the actual IndexedDB behavior in a browser context,
 * testing the full CRUD lifecycle and data persistence.
 */

test.describe('IndexedDB Integration - Full CRUD Lifecycle', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to a real page to enable IndexedDB access
    await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
    await clearDatabase(page);
  });

  test.afterEach(async ({ page }) => {
    await clearDatabase(page);
  });

  /**
   * Test complete CRUD workflow
   */
  test('Complete CRUD lifecycle for recordings', async ({ page }) => {
    const mockRecording = createMockRecording();

    const result = await page.evaluate(
      async ({ recording, dbName, storeName }) => {
        const results: Record<string, unknown> = {};

        // 1. CREATE - Open DB and create store
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(storeName)) {
              const store = database.createObjectStore(storeName, { keyPath: 'id' });
              store.createIndex('createdAt', 'createdAt', { unique: false });
              store.createIndex('status', 'status', { unique: false });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        results.dbCreated = db.name === dbName;
        results.storeCreated = db.objectStoreNames.contains(storeName);

        // 2. CREATE - Save recording
        const savedId = await new Promise<string>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          const request = store.put(recording);
          request.onsuccess = () => resolve(recording.id);
          request.onerror = () => reject(request.error);
        });

        results.saved = savedId === recording.id;

        // 3. READ - Get recording by ID
        const retrieved = await new Promise<typeof recording | null>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.get(recording.id);
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });

        results.retrieved = retrieved !== null;
        results.idMatches = retrieved?.id === recording.id;
        results.statusMatches = retrieved?.status === recording.status;

        // 4. UPDATE - Modify status
        const updated = { ...retrieved, status: 'exported' };
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          const request = store.put(updated);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        });

        const afterUpdate = await new Promise<{ status: string } | null>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.get(recording.id);
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });

        results.updated = afterUpdate?.status === 'exported';

        // 5. DELETE - Remove recording
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          const request = store.delete(recording.id);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        });

        const afterDelete = await new Promise<unknown>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.get(recording.id);
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });

        results.deleted = afterDelete === null;

        db.close();
        return results;
      },
      { recording: mockRecording, dbName: DB_NAME, storeName: STORE_NAME }
    );

    expect(result.dbCreated).toBe(true);
    expect(result.storeCreated).toBe(true);
    expect(result.saved).toBe(true);
    expect(result.retrieved).toBe(true);
    expect(result.idMatches).toBe(true);
    expect(result.statusMatches).toBe(true);
    expect(result.updated).toBe(true);
    expect(result.deleted).toBe(true);
  });

  /**
   * Test index functionality
   */
  test('IndexedDB indices work correctly', async ({ page }) => {
    const recordings = [
      createMockRecording({ id: 'rec_1', status: 'saved', createdAt: Date.now() - 3000 }),
      createMockRecording({ id: 'rec_2', status: 'exported', createdAt: Date.now() - 2000 }),
      createMockRecording({ id: 'rec_3', status: 'saved', createdAt: Date.now() - 1000 }),
    ];

    const result = await page.evaluate(
      async ({ recs, dbName, storeName }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(storeName)) {
              const store = database.createObjectStore(storeName, { keyPath: 'id' });
              store.createIndex('createdAt', 'createdAt', { unique: false });
              store.createIndex('status', 'status', { unique: false });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Save all recordings
        for (const rec of recs) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([storeName], 'readwrite');
            const store = tx.objectStore(storeName);
            const request = store.put(rec);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          });
        }

        // Query by status index
        const savedRecordings = await new Promise<Array<{ id: string }>>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const index = store.index('status');
          const request = index.getAll('saved');
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
        });

        // Query by createdAt index using cursor
        const sortedByDate = await new Promise<Array<{ id: string; createdAt: number }>>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const index = store.index('createdAt');
          const results: Array<{ id: string; createdAt: number }> = [];

          const request = index.openCursor(null, 'prev'); // Descending order
          request.onsuccess = () => {
            const cursor = request.result;
            if (cursor) {
              results.push(cursor.value);
              cursor.continue();
            } else {
              resolve(results);
            }
          };
          request.onerror = () => reject(request.error);
        });

        db.close();

        return {
          savedCount: savedRecordings.length,
          savedIds: savedRecordings.map((r) => r.id).sort(),
          sortedIds: sortedByDate.map((r) => r.id),
          isDescending:
            sortedByDate[0]?.createdAt > sortedByDate[1]?.createdAt &&
            sortedByDate[1]?.createdAt > sortedByDate[2]?.createdAt,
        };
      },
      { recs: recordings, dbName: DB_NAME, storeName: STORE_NAME }
    );

    expect(result.savedCount).toBe(2);
    expect(result.savedIds).toEqual(['rec_1', 'rec_3']);
    expect(result.sortedIds).toEqual(['rec_3', 'rec_2', 'rec_1']); // Descending by createdAt
    expect(result.isDescending).toBe(true);
  });

  /**
   * Test concurrent transactions
   */
  test('Concurrent transactions do not corrupt data', async ({ page }) => {
    const result = await page.evaluate(
      async ({ dbName, storeName }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(storeName)) {
              database.createObjectStore(storeName, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Create 10 recordings concurrently
        const promises = Array.from({ length: 10 }, (_, i) => {
          return new Promise<string>((resolve, reject) => {
            const tx = db.transaction([storeName], 'readwrite');
            const store = tx.objectStore(storeName);
            const recording = {
              id: `rec_concurrent_${i}`,
              createdAt: Date.now() + i,
              status: 'saved',
            };
            const request = store.put(recording);
            request.onsuccess = () => resolve(recording.id);
            request.onerror = () => reject(request.error);
          });
        });

        const savedIds = await Promise.all(promises);

        // Verify all were saved
        const allRecordings = await new Promise<Array<{ id: string }>>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.getAll();
          request.onsuccess = () => resolve(request.result || []);
          request.onerror = () => reject(request.error);
        });

        db.close();

        return {
          savedCount: savedIds.length,
          retrievedCount: allRecordings.length,
          allUnique: new Set(savedIds).size === 10,
        };
      },
      { dbName: DB_NAME, storeName: STORE_NAME }
    );

    expect(result.savedCount).toBe(10);
    expect(result.retrievedCount).toBe(10);
    expect(result.allUnique).toBe(true);
  });

  /**
   * Test large data handling
   */
  test('Handles large recording objects', async ({ page }) => {
    const result = await page.evaluate(
      async ({ dbName, storeName }) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(storeName)) {
              database.createObjectStore(storeName, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Create a recording with many events
        const largeRecording = {
          id: 'rec_large',
          createdAt: Date.now(),
          status: 'saved',
          duration: 300,
          capturedEvents: Array.from({ length: 1000 }, (_, i) => ({
            timestamp: i * 1000,
            eventName: `event_${i}`,
            url: `https://example.com/page${i}`,
            params: {
              param1: `value${i}`,
              param2: i,
              param3: { nested: `data${i}` },
            },
          })),
        };

        // Save large recording
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          const request = store.put(largeRecording);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        });

        // Retrieve and verify
        const retrieved = await new Promise<typeof largeRecording | null>((resolve, reject) => {
          const tx = db.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.get('rec_large');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });

        db.close();

        return {
          saved: true,
          retrieved: retrieved !== null,
          eventCount: retrieved?.capturedEvents?.length,
          firstEventName: retrieved?.capturedEvents?.[0]?.eventName,
          lastEventName: retrieved?.capturedEvents?.[999]?.eventName,
        };
      },
      { dbName: DB_NAME, storeName: STORE_NAME }
    );

    expect(result.saved).toBe(true);
    expect(result.retrieved).toBe(true);
    expect(result.eventCount).toBe(1000);
    expect(result.firstEventName).toBe('event_0');
    expect(result.lastEventName).toBe('event_999');
  });

  /**
   * Test database upgrade scenarios
   */
  test('Database version upgrade preserves data', async ({ page }) => {
    const result = await page.evaluate(
      async ({ dbName, storeName }) => {
        // First, create DB version 1 and add data
        const db1 = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 1);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            if (!database.objectStoreNames.contains(storeName)) {
              database.createObjectStore(storeName, { keyPath: 'id' });
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Add initial data
        await new Promise<void>((resolve, reject) => {
          const tx = db1.transaction([storeName], 'readwrite');
          const store = tx.objectStore(storeName);
          const request = store.put({ id: 'rec_upgrade_test', createdAt: Date.now(), status: 'saved' });
          request.onsuccess = () => resolve();
          request.onerror = () => reject(request.error);
        });

        db1.close();

        // Now "upgrade" to version 2 (simulating adding a new index)
        const db2 = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open(dbName, 2);
          request.onerror = () => reject(request.error);
          request.onupgradeneeded = (e) => {
            const database = (e.target as IDBOpenDBRequest).result;
            const tx = (e.target as IDBOpenDBRequest).transaction!;

            // Add new index if it doesn't exist
            if (database.objectStoreNames.contains(storeName)) {
              const store = tx.objectStore(storeName);
              if (!store.indexNames.contains('status')) {
                store.createIndex('status', 'status', { unique: false });
              }
            }
          };
          request.onsuccess = () => resolve(request.result);
        });

        // Verify data still exists
        const retrieved = await new Promise<{ id: string } | null>((resolve, reject) => {
          const tx = db2.transaction([storeName], 'readonly');
          const store = tx.objectStore(storeName);
          const request = store.get('rec_upgrade_test');
          request.onsuccess = () => resolve(request.result || null);
          request.onerror = () => reject(request.error);
        });

        // Check if new index exists
        const tx = db2.transaction([storeName], 'readonly');
        const store = tx.objectStore(storeName);
        const hasStatusIndex = store.indexNames.contains('status');

        db2.close();

        return {
          dataPreserved: retrieved !== null && retrieved.id === 'rec_upgrade_test',
          newIndexCreated: hasStatusIndex,
          dbVersion: db2.version,
        };
      },
      { dbName: DB_NAME, storeName: STORE_NAME }
    );

    expect(result.dataPreserved).toBe(true);
    expect(result.newIndexCreated).toBe(true);
    expect(result.dbVersion).toBe(2);
  });
});
