/**
 * Schema Storage Module
 * Manages GA4 schema storage using chrome.storage.local
 */

const STORAGE_KEY = 'gtm_schema';

/**
 * Schema Storage API
 */
export const SchemaStorage = {
  /**
   * Save schema to chrome.storage.local
   * @param {Object} schema - Parsed GTM schema
   * @returns {Promise<void>}
   */
  async save(schema) {
    const data = {
      schema,
      savedAt: new Date().toISOString()
    };

    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [STORAGE_KEY]: data }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });
  },

  /**
   * Load schema from chrome.storage.local
   * @returns {Promise<Object|null>} Schema object or null if not found
   */
  async load() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          const data = result[STORAGE_KEY];
          resolve(data?.schema || null);
        }
      });
    });
  },

  /**
   * Clear schema from storage
   * @returns {Promise<void>}
   */
  async clear() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.remove([STORAGE_KEY], () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });
  },

  /**
   * Check if schema exists
   * @returns {Promise<boolean>}
   */
  async exists() {
    const schema = await this.load();
    return schema !== null;
  },

  /**
   * Get schema metadata
   * @returns {Promise<Object|null>} Metadata or null
   */
  async getMetadata() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get([STORAGE_KEY], (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          const data = result[STORAGE_KEY];
          if (!data) {
            resolve(null);
          } else {
            resolve({
              containerName: data.schema?.containerName,
              containerId: data.schema?.containerId,
              eventCount: data.schema?.events?.length || 0,
              commonParameterCount: data.schema?.commonParameters?.length || 0,
              savedAt: data.savedAt
            });
          }
        }
      });
    });
  },

  /**
   * Get event schema by event name
   * @param {string} eventName - Event name to find
   * @returns {Promise<Object|null>} Event schema or null
   */
  async getEventSchema(eventName) {
    const schema = await this.load();
    if (!schema || !schema.events) {
      return null;
    }

    return schema.events.find(e => e.eventName === eventName) || null;
  },

  /**
   * Get all event names from schema
   * @returns {Promise<Array<string>>} Array of event names
   */
  async getEventNames() {
    const schema = await this.load();
    if (!schema || !schema.events) {
      return [];
    }

    return schema.events.map(e => e.eventName).filter(Boolean);
  }
};

/**
 * Read file as text
 * @param {File} file - File object
 * @returns {Promise<string>} File contents
 */
export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = (e) => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

/**
 * Parse JSON file safely
 * @param {string} content - JSON string
 * @returns {Object} Parsed JSON
 * @throws {Error} If JSON is invalid
 */
export function parseJSONSafely(content) {
  try {
    return JSON.parse(content);
  } catch (e) {
    throw new Error(`Invalid JSON: ${e.message}`);
  }
}
