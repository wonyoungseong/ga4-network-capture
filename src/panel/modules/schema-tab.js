/**
 * Schema Tab Module
 * Handles GTM schema upload, rendering, and management
 */

import { parseGTMContainer, applyPromotionFallback } from '../../utils/gtm-parser.js';
import { SchemaStorage, readFileAsText, parseJSONSafely } from '../../utils/schema-storage.js';

// DI dependencies
let _elements = {};
let _setCurrentSchema = null;
let _getCurrentSchema = null;
let _onSchemaChange = null;

// ===== Initialization =====

/**
 * Initialize schema tab module
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - Schema tab DOM elements
 * @param {Function} deps.setCurrentSchema - (schema) => void
 * @param {Function} deps.getCurrentSchema - () => currentSchema
 * @param {Function} deps.onSchemaChange - () => void (re-render callback)
 */
export function initSchemaTab(deps) {
  _elements = deps.elements;
  _setCurrentSchema = deps.setCurrentSchema;
  _getCurrentSchema = deps.getCurrentSchema;
  _onSchemaChange = deps.onSchemaChange;

  setupSchemaListeners();
}

// ===== Schema Listeners =====

/**
 * Setup schema-related event listeners
 */
function setupSchemaListeners() {
  // Upload button
  _elements.btnUploadGtm.addEventListener('click', () => {
    _elements.gtmFileInput.click();
  });

  // File input change
  _elements.gtmFileInput.addEventListener('change', handleFileUpload);

  // Clear schema button
  _elements.btnClearSchema.addEventListener('click', clearSchema);

  // Section toggle
  document.querySelectorAll('.schema-section-header').forEach(header => {
    header.addEventListener('click', () => {
      const section = header.closest('.schema-section');
      section.classList.toggle('collapsed');
    });
  });
}

// ===== File Upload =====

/**
 * Handle GTM file upload
 */
async function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const content = await readFileAsText(file);
    const jsonData = parseJSONSafely(content);
    const schema = parseGTMContainer(jsonData);

    // Save to storage
    await SchemaStorage.save(schema);

    // Update UI
    _setCurrentSchema(schema);
    renderSchemaView(schema);
    updateSchemaIndicator(true);

    // Re-render requests to show schema matching
    _onSchemaChange();

    console.log('[GA4 Capture] Schema loaded:', schema.containerName);
  } catch (error) {
    console.error('[GA4 Capture] Error parsing GTM file:', error);
    alert(`Error parsing GTM file: ${error.message}`);
  }

  // Reset file input
  event.target.value = '';
}

// ===== Schema Management =====

/**
 * Load saved schema from storage
 */
export async function loadSavedSchema() {
  try {
    const schema = await SchemaStorage.load();
    if (schema) {
      // Migrate cached schemas: apply promotion fallback for events whose
      // itemsSchema is empty because of the pass-through jsm pattern.
      // Without this, users would have to re-upload the GTM JSON to pick up
      // parser improvements shipped after the original upload.
      const applied = applyPromotionFallback(schema.events);
      if (applied > 0) {
        await SchemaStorage.save(schema);
        console.log(`[GA4 Capture] Promotion fallback applied to ${applied} cached event(s)`);
      }

      _setCurrentSchema(schema);
      renderSchemaView(schema);
      updateSchemaIndicator(true);
      console.log('[GA4 Capture] Schema loaded from storage:', schema.containerName);
    }
  } catch (error) {
    console.error('[GA4 Capture] Error loading schema:', error);
  }
}

/**
 * Clear schema
 */
async function clearSchema() {
  try {
    await SchemaStorage.clear();
    _setCurrentSchema(null);
    renderSchemaEmptyState();
    updateSchemaIndicator(false);
    _onSchemaChange();
    console.log('[GA4 Capture] Schema cleared');
  } catch (error) {
    console.error('[GA4 Capture] Error clearing schema:', error);
  }
}

// ===== Rendering =====

/**
 * Update schema indicator dot
 */
function updateSchemaIndicator(hasSchema) {
  const currentSchema = _getCurrentSchema();
  _elements.schemaIndicator.style.display = hasSchema ? 'inline-block' : 'none';
  _elements.schemaInfo.textContent = hasSchema
    ? `${currentSchema.events.length} events`
    : 'No schema loaded';
}

/**
 * Render schema empty state
 */
function renderSchemaEmptyState() {
  _elements.schemaEmptyState.style.display = 'block';
  _elements.schemaView.style.display = 'none';
}

/**
 * Render schema view
 */
function renderSchemaView(schema) {
  _elements.schemaEmptyState.style.display = 'none';
  _elements.schemaView.style.display = 'block';

  // Header
  _elements.schemaContainerName.textContent = schema.containerName;
  _elements.schemaContainerId.textContent = schema.containerId;
  _elements.schemaEventCount.textContent = `${schema.events.length} events`;

  // Common parameters
  _elements.commonParamsCount.textContent = schema.commonParameters.length;
  renderCommonParameters(schema.commonParameters);

  // Events
  _elements.eventsCount.textContent = schema.events.length;
  renderSchemaEvents(schema.events);
}

/**
 * Render common parameters list
 */
function renderCommonParameters(params) {
  if (params.length === 0) {
    _elements.commonParamsList.innerHTML = '<div class="common-param-item"><span class="common-param-name">No common parameters</span></div>';
    return;
  }

  _elements.commonParamsList.innerHTML = params.map(param => `
    <div class="common-param-item">
      <span class="common-param-name">${param.name}</span>
      <span class="common-param-value ${param.type === 'variable' ? 'variable' : ''}">${param.value}</span>
    </div>
  `).join('');
}

/**
 * Render schema events list
 */
function renderSchemaEvents(events) {
  _elements.schemaEventsList.innerHTML = events.map((event, index) => {
    const paramCount = event.parameters.length;
    const hasItems = event.itemsSchema && event.itemsSchema.length > 0;
    const tagTypeLabel = event.tagType === 'googtag' ? 'Config' : 'Event';
    const tagTypeClass = event.tagType === 'googtag' ? 'tag-type-config' : 'tag-type-event';

    return `
      <div class="schema-event-item" data-event-index="${index}">
        <div class="schema-event-header">
          <span class="event-expand-icon">&#9654;</span>
          <span class="event-name-label">${event.eventName}</span>
          <span class="event-param-count">${paramCount} parameters</span>
          <span class="event-tag-type ${tagTypeClass}">${tagTypeLabel}</span>
          <span class="event-tag-name">${event.tagName}</span>
        </div>
        <div class="schema-event-content">
          <div class="event-params-list">
            ${event.parameters.map(p => `
              <div class="event-param-item">
                <span class="event-param-name">${p.name}</span>
                <span class="event-param-value ${p.type}">${p.value}</span>
              </div>
            `).join('')}
          </div>
          ${hasItems ? `
            <div class="items-schema">
              <div class="items-schema-header">
                <span class="items-schema-title">items[] properties</span>
                <span class="items-schema-count">(${event.itemsSchema.length})</span>
              </div>
              <div class="items-schema-props">
                ${event.itemsSchema.map(prop => `<span class="items-prop-tag">${prop}</span>`).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');

  // Add click handlers for event expansion
  _elements.schemaEventsList.querySelectorAll('.schema-event-header').forEach(header => {
    header.addEventListener('click', () => {
      const item = header.closest('.schema-event-item');
      item.classList.toggle('expanded');
    });
  });
}
