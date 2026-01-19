/**
 * Schema Storage Module
 * Manages GA4 schema storage using chrome.storage.local
 */

const STORAGE_KEY = 'gtm_schema';
const OPTIONAL_PARAMS_KEY = 'optional_params';

/**
 * Check if extension context is valid
 */
function isContextValid() {
  try {
    return chrome.runtime && chrome.runtime.id;
  } catch (e) {
    return false;
  }
}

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
    if (!isContextValid()) {
      console.warn('[SchemaStorage] Extension context invalidated, skipping save');
      return;
    }

    const data = {
      schema,
      savedAt: new Date().toISOString()
    };

    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEY]: data }, () => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      } catch (e) {
        console.warn('[SchemaStorage] Save error:', e.message);
        resolve(); // Don't fail, just skip
      }
    });
  },

  /**
   * Load schema from chrome.storage.local
   * @returns {Promise<Object|null>} Schema object or null if not found
   */
  async load() {
    if (!isContextValid()) {
      console.warn('[SchemaStorage] Extension context invalidated, returning null');
      return null;
    }

    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.get([STORAGE_KEY], (result) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            const data = result[STORAGE_KEY];
            resolve(data?.schema || null);
          }
        });
      } catch (e) {
        console.warn('[SchemaStorage] Load error:', e.message);
        resolve(null);
      }
    });
  },

  /**
   * Clear schema from storage
   * @returns {Promise<void>}
   */
  async clear() {
    if (!isContextValid()) {
      console.warn('[SchemaStorage] Extension context invalidated, skipping clear');
      return;
    }

    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.remove([STORAGE_KEY], () => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      } catch (e) {
        console.warn('[SchemaStorage] Clear error:', e.message);
        resolve(); // Don't fail, just skip
      }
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
    if (!isContextValid()) {
      return null;
    }

    return new Promise((resolve, reject) => {
      try {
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
      } catch (e) {
        console.warn('[SchemaStorage] getMetadata error:', e.message);
        resolve(null);
      }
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
 * Parameter Settings Storage API
 * Stores parameter collection settings with different scopes
 *
 * Status types:
 * - "optional": Parameter may or may not be collected (선택 수집)
 * - "excluded": Parameter should NOT be collected (미수집)
 *
 * Scopes:
 * - Common params: Stored under "_common" key (global for all events)
 * - Event params: Stored under event name (per-event)
 * - Item params: Stored under "_items" key (global for all events)
 *
 * Structure: {
 *   "_common": { "paramName": { status, setAt } },
 *   "_items": { "paramName": { status, setAt } },
 *   "eventName": { "paramName": { status, setAt } }
 * }
 */
const SCOPE_COMMON = '_common';
const SCOPE_ITEMS = '_items';

export const OptionalParamsStorage = {
  /**
   * Get storage key based on param type
   * @param {string} paramType - 'common', 'event', or 'item'
   * @param {string} eventName - Event name (used only for 'event' type)
   * @returns {string} Storage key
   */
  getStorageKey(paramType, eventName) {
    if (paramType === 'common') return SCOPE_COMMON;
    if (paramType === 'item') return SCOPE_ITEMS;
    return eventName; // 'event' type uses event name
  },

  /**
   * Load all param settings
   * @returns {Promise<Object>} Param settings map
   */
  async load() {
    if (!isContextValid()) {
      return {};
    }

    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([OPTIONAL_PARAMS_KEY], (result) => {
          if (chrome.runtime.lastError) {
            console.warn('[OptionalParamsStorage] Load error:', chrome.runtime.lastError.message);
            resolve({});
          } else {
            resolve(result[OPTIONAL_PARAMS_KEY] || {});
          }
        });
      } catch (e) {
        console.warn('[OptionalParamsStorage] Load error:', e.message);
        resolve({});
      }
    });
  },

  /**
   * Save all param settings
   * @param {Object} paramSettings - Param settings map
   * @returns {Promise<void>}
   */
  async save(paramSettings) {
    if (!isContextValid()) {
      return;
    }

    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [OPTIONAL_PARAMS_KEY]: paramSettings }, () => {
          if (chrome.runtime.lastError) {
            console.warn('[OptionalParamsStorage] Save error:', chrome.runtime.lastError.message);
          }
          resolve();
        });
      } catch (e) {
        console.warn('[OptionalParamsStorage] Save error:', e.message);
        resolve();
      }
    });
  },

  /**
   * Set a parameter status
   * @param {string} eventName - Event name (used for 'event' type scope)
   * @param {string} paramName - Parameter name
   * @param {string} paramType - Parameter type: "common", "event", or "item"
   * @param {string} status - Status: "optional" or "excluded"
   * @returns {Promise<void>}
   */
  async setParamStatus(eventName, paramName, paramType = 'event', status = 'optional') {
    const paramSettings = await this.load();
    const storageKey = this.getStorageKey(paramType, eventName);

    if (!paramSettings[storageKey]) {
      paramSettings[storageKey] = {};
    }
    paramSettings[storageKey][paramName] = {
      status: status,
      setAt: new Date().toISOString()
    };
    await this.save(paramSettings);
  },

  /**
   * Remove setting for a parameter (reset to required)
   * @param {string} eventName - Event name (used for 'event' type scope)
   * @param {string} paramName - Parameter name
   * @param {string} paramType - Parameter type: "common", "event", or "item"
   * @returns {Promise<void>}
   */
  async removeParamStatus(eventName, paramName, paramType = 'event') {
    const paramSettings = await this.load();
    const storageKey = this.getStorageKey(paramType, eventName);

    if (paramSettings[storageKey]) {
      delete paramSettings[storageKey][paramName];
      if (Object.keys(paramSettings[storageKey]).length === 0) {
        delete paramSettings[storageKey];
      }
      await this.save(paramSettings);
    }
  },

  /**
   * Get the status of a parameter
   * @param {string} eventName - Event name (used for 'event' type scope)
   * @param {string} paramName - Parameter name
   * @param {string} paramType - Parameter type: "common", "event", or "item"
   * @returns {Promise<string|null>} Status ("optional", "excluded") or null if required
   */
  async getParamStatus(eventName, paramName, paramType = 'event') {
    const paramSettings = await this.load();
    const storageKey = this.getStorageKey(paramType, eventName);
    return paramSettings[storageKey]?.[paramName]?.status || null;
  },

  /**
   * Check if a parameter is optional
   * @param {string} eventName - Event name
   * @param {string} paramName - Parameter name
   * @param {string} paramType - Parameter type
   * @returns {Promise<boolean>}
   */
  async isOptional(eventName, paramName, paramType = 'event') {
    const status = await this.getParamStatus(eventName, paramName, paramType);
    return status === 'optional';
  },

  /**
   * Check if a parameter is excluded
   * @param {string} eventName - Event name
   * @param {string} paramName - Parameter name
   * @param {string} paramType - Parameter type
   * @returns {Promise<boolean>}
   */
  async isExcluded(eventName, paramName, paramType = 'event') {
    const status = await this.getParamStatus(eventName, paramName, paramType);
    return status === 'excluded';
  },

  /**
   * Get all param settings for an event (merges common, event, and item settings)
   * @param {string} eventName - Event name
   * @returns {Promise<Object>} Merged map of param names to their settings
   */
  async getForEvent(eventName) {
    const paramSettings = await this.load();
    return {
      common: paramSettings[SCOPE_COMMON] || {},
      event: paramSettings[eventName] || {},
      items: paramSettings[SCOPE_ITEMS] || {}
    };
  },

  /**
   * Get common param settings (global)
   * @returns {Promise<Object>}
   */
  async getCommonSettings() {
    const paramSettings = await this.load();
    return paramSettings[SCOPE_COMMON] || {};
  },

  /**
   * Get item param settings (global)
   * @returns {Promise<Object>}
   */
  async getItemSettings() {
    const paramSettings = await this.load();
    return paramSettings[SCOPE_ITEMS] || {};
  },

  /**
   * Clear all param settings
   * @returns {Promise<void>}
   */
  async clear() {
    if (!isContextValid()) {
      return;
    }

    return new Promise((resolve) => {
      try {
        chrome.storage.local.remove([OPTIONAL_PARAMS_KEY], () => {
          resolve();
        });
      } catch (e) {
        resolve();
      }
    });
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
