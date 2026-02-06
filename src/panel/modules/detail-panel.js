/**
 * Detail Panel Module
 * Handles request detail panel rendering, schema comparison, variable tracing
 */

import { escapeHtml, copyToClipboard } from './ui-utils.js';
import { PARAM_GROUPS } from '../../utils/ga4-parser.js';
import { getAggregatedEventSchema } from '../../utils/gtm-parser.js';
import { OptionalParamsStorage } from '../../utils/schema-storage.js';

// ===== Internal State =====
let selectedRequest = null;
const traceNodeDataMap = new Map();
let traceNodeIdCounter = 0;

// DI dependencies
let _elements = {};
let _getCurrentSchema = null;
let _getCurrentParamSettings = null;
let _updateParamSettings = null;

// ===== Constants =====

/**
 * Map between schema parameter names and GA4 common parameter keys
 */
const SCHEMA_TO_GA4_COMMON_MAP = {
  'currency': 'cu',
  'transaction_id': 'ti',
  'affiliation': 'ta',
  'value': 'tr',
  'shipping': 'ts',
  'tax': 'tt',
  'campaign_id': 'ci',
  'campaign_name': 'cn',
  'campaign_source': 'cs',
  'campaign_medium': 'cm',
  'campaign_keyword': 'ck',
  'campaign_content': 'cc',
  'campaign': 'cn',
  'source': 'cs',
  'medium': 'cm',
  'gclid': 'gclid',
  'dclid': 'dclid'
};

/**
 * Map between items schema property names and pr[n] field names
 */
const ITEMS_TO_PR_MAP = {
  'item_id': 'ID',
  'item_name': 'Name',
  'item_brand': 'Brand',
  'item_category': 'Category',
  'item_category2': 'Category2',
  'item_category3': 'Category3',
  'item_category4': 'Category4',
  'item_category5': 'Category5',
  'item_variant': 'Variant',
  'price': 'Price',
  'quantity': 'Quantity',
  'coupon': 'Coupon Code',
  'index': ['Position', 'List Position'],
  'discount': 'Discount',
  'affiliation': 'Affiliation',
  'item_list_name': 'List Name',
  'item_list_id': 'List ID',
  'promotion_id': 'promotion_id',
  'promotion_name': 'promotion_name',
  'creative_name': 'creative_name',
  'creative_slot': 'creative_slot'
};

// ===== Initialization =====

/**
 * Initialize detail panel module
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - { detailPanel, detailTitle, detailContent, panelResizer }
 * @param {Function} deps.getCurrentSchema - Returns current schema
 * @param {Function} deps.getCurrentParamSettings - Returns current param settings
 * @param {Function} deps.updateParamSettings - (storageKey, paramName, status) => void
 */
export function initDetailPanel(deps) {
  _elements = deps.elements;
  _getCurrentSchema = deps.getCurrentSchema;
  _getCurrentParamSettings = deps.getCurrentParamSettings;
  _updateParamSettings = deps.updateParamSettings;
}

/**
 * Get the trace node data map (for variable-popup module)
 */
export function getTraceNodeDataMap() {
  return traceNodeDataMap;
}

// ===== Public Functions =====

/**
 * Get schema match info for an event
 */
export function getSchemaMatchInfo(eventName) {
  const currentSchema = _getCurrentSchema();
  if (!currentSchema) {
    return { matched: false, status: 'none' };
  }

  const aggregatedSchema = getAggregatedEventSchema(eventName, currentSchema);
  if (!aggregatedSchema) {
    return { matched: false, status: 'none' };
  }

  return { matched: true, status: 'match', schema: aggregatedSchema };
}

/**
 * Compare event with schema for row display
 */
export function compareEventWithSchema(event, eventSchema) {
  if (!event || !eventSchema) {
    return { missingCount: 0, extraCount: 0 };
  }

  const actualParams = event.params || {};
  const expectedParams = eventSchema.parameters || [];

  let missingCount = 0;
  expectedParams.forEach(ep => {
    if (actualParams[ep.name] === undefined) {
      missingCount++;
    }
  });

  return { missingCount };
}

/**
 * Select request and show details
 */
export function selectRequest(request, row) {
  document.querySelectorAll('.request-table tbody tr').forEach(r => r.classList.remove('selected'));
  row.classList.add('selected');

  selectedRequest = request;
  showDetailPanel(request);
}

/**
 * Hide detail panel
 */
export function hideDetailPanel() {
  _elements.detailPanel.classList.remove('visible');
  _elements.panelResizer.classList.remove('visible');
  selectedRequest = null;
  document.querySelectorAll('.request-table tbody tr').forEach(r => r.classList.remove('selected'));
}

// ===== Detail Panel Rendering =====

/**
 * Show detail panel (Omnibug style grouping)
 */
function showDetailPanel(request) {
  const currentSchema = _getCurrentSchema();
  const parsed = request.parsed;
  _elements.detailPanel.classList.add('visible');
  _elements.panelResizer.classList.add('visible');

  _elements.detailTitle.textContent = parsed.requestType || 'Request Details';

  let html = '';

  // Group parameters by group
  const groupedParams = {};
  PARAM_GROUPS.forEach(g => {
    groupedParams[g.key] = [];
  });
  groupedParams['other'] = [];

  parsed.params.forEach(param => {
    const group = param.group || 'other';
    if (groupedParams[group]) {
      groupedParams[group].push(param);
    } else {
      groupedParams['other'].push(param);
    }
  });

  // Events section - Tab UI for multiple events
  if (parsed.events.length > 0) {
    html += `<div class="event-tabs-container">
      <div class="detail-section-title">Events (${parsed.events.length})</div>`;

    // Tab header - only show if multiple events
    if (parsed.events.length > 1) {
      html += `<div class="event-tabs-header">`;
      parsed.events.forEach((event, idx) => {
        const eventName = event.name || `Event ${idx + 1}`;
        html += `<button class="event-tab-btn ${idx === 0 ? 'active' : ''}" data-event-tab="${idx}">${eventName}</button>`;
      });
      html += `</div>`;
    }

    // Tab panels for each event
    parsed.events.forEach((event, idx) => {
      const eventName = event.name || 'Unknown';
      html += `<div class="event-tab-panel ${idx === 0 ? 'active' : ''}" data-event-panel="${idx}">`;

      // Show event name as title only for single event
      if (parsed.events.length === 1) {
        html += `<div class="event-tab-title">${eventName}</div>`;
      }

      // Schema-based tabbed view (if schema exists)
      if (currentSchema) {
        const schemaMatch = getSchemaMatchInfo(eventName);
        if (schemaMatch.matched) {
          html += renderSchemaTabsHTML(event, schemaMatch.schema, event.products || {}, parsed.common);
        } else {
          html += renderRawParamsHTML(event);
        }
      } else {
        html += renderRawParamsHTML(event);
      }

      html += `</div>`;
    });

    html += `</div>`;
  }

  // Render each group
  PARAM_GROUPS.forEach(group => {
    const params = groupedParams[group.key];
    if (params && params.length > 0) {
      html += `
        <div class="detail-section">
          <div class="detail-section-title">${group.name}</div>
          ${params.map(p => `
            <div class="detail-row">
              <div class="detail-key" title="${p.key}">${p.field || p.key}</div>
              <div class="detail-value ${p.key === 'dl' ? 'url' : ''}">${p.value}</div>
            </div>
          `).join('')}
        </div>`;
    }
  });

  // User properties
  if (Object.keys(parsed.userProperties).length > 0) {
    html += `
      <div class="detail-section">
        <div class="detail-section-title">User Properties</div>
        ${Object.entries(parsed.userProperties).map(([key, data]) => `
          <div class="detail-row">
            <div class="detail-key">up.${key}</div>
            <div class="detail-value">${data.value} <span class="type-badge">${data.type}</span></div>
          </div>
        `).join('')}
      </div>`;
  }

  // Products
  if (Object.keys(parsed.products).length > 0) {
    html += `
      <div class="detail-section">
        <div class="detail-section-title">Products</div>
        ${Object.entries(parsed.products).map(([idx, product]) => `
          <div class="detail-row">
            <div class="detail-key">Product ${idx}</div>
            <div class="detail-value">${JSON.stringify(product)}</div>
          </div>
        `).join('')}
      </div>`;
  }

  // Raw request
  html += `
    <div class="detail-section">
      <div class="detail-section-title">Raw Request</div>
      <div class="detail-row">
        <div class="detail-key">URL</div>
        <div class="detail-value url">${request.url}</div>
      </div>
      ${request.postData ? `
        <div class="detail-row">
          <div class="detail-key">POST Body</div>
          <div class="detail-value url">${typeof request.postData === 'string' ? request.postData : JSON.stringify(request.postData)}</div>
        </div>
      ` : ''}
      ${request.error ? `
        <div class="detail-row">
          <div class="detail-key">Error</div>
          <div class="detail-value" style="color: #f48771;">${request.error}</div>
        </div>
      ` : ''}
    </div>`;

  _elements.detailContent.innerHTML = html;

  // Setup event tab click handlers
  setupEventTabHandlers();
}

// ===== Schema Comparison =====

/**
 * Find actual value for a schema parameter
 */
function findActualParamValue(schemaParamName, eventParams, commonParams) {
  // First check in event params
  if (eventParams[schemaParamName] !== undefined) {
    const val = eventParams[schemaParamName];
    return { value: val.value !== undefined ? val.value : val, source: 'event' };
  }

  // Check with GA4 common key mapping
  const ga4Key = SCHEMA_TO_GA4_COMMON_MAP[schemaParamName];
  if (ga4Key && commonParams[ga4Key] !== undefined) {
    return { value: commonParams[ga4Key], source: 'common' };
  }

  // Check if schema param name exists directly in common
  if (commonParams[schemaParamName] !== undefined) {
    return { value: commonParams[schemaParamName], source: 'common' };
  }

  return null;
}

/**
 * Render raw parameters when no schema is available
 */
function renderRawParamsHTML(event) {
  const params = Object.entries(event.params || {});
  let html = '';

  if (params.length > 0) {
    params.forEach(([key, data]) => {
      html += `
        <div class="detail-row">
          <div class="detail-key">${key}</div>
          <div class="detail-value">${data.value} <span class="type-badge">${data.type}</span></div>
        </div>`;
    });
  } else {
    html += `<div class="detail-row"><div class="detail-value" style="color: #6d6d6d;">No parameters</div></div>`;
  }

  return html;
}

/**
 * Render schema-based tabbed view for an event
 */
function renderSchemaTabsHTML(event, eventSchema, products = {}, ga4Common = {}) {
  const currentSchema = _getCurrentSchema();
  const currentParamSettings = _getCurrentParamSettings();
  const eventName = event.name || eventSchema.eventName;
  const actualParams = event.params || {};
  const uniqueId = `schema-tabs-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Get param settings from different scopes
  const commonSettings = currentParamSettings['_common'] || {};
  const eventSettings = currentParamSettings[eventName] || {};
  const itemSettings = currentParamSettings['_items'] || {};

  // 1. Common Parameters
  const commonParams = (currentSchema.commonParameters || []).filter(p =>
    !p.isUserProperty && p.name !== 'items' && p.name !== 'ecommerce'
  );
  const commonParamNames = new Set(commonParams.map(p => p.name));
  const commonResults = analyzeParams(commonParams, actualParams, ga4Common, new Set(), commonSettings);

  // 2. Event Parameters
  const eventParams = (eventSchema.parameters || []).filter(p =>
    p.name !== 'items' && p.name !== 'ecommerce' && !p.isUserProperty
  );
  const eventResults = analyzeParams(eventParams, actualParams, ga4Common, commonParamNames, eventSettings);

  // 3. Items
  const itemsSchema = eventSchema.itemsSchema || [];
  const itemsResults = analyzeItems(itemsSchema, products, itemSettings);

  // Calculate adjusted counts
  const commonAdjusted = getAdjustedCounts(commonResults);
  const eventAdjusted = getAdjustedCounts(eventResults);
  const itemsAdjusted = getAdjustedItemsCounts(itemsResults);

  let html = `
    <div class="schema-tabs-container" data-tabs-id="${uniqueId}" data-event-name="${eventName}">
      <div class="schema-tabs-title">Schema: ${eventSchema.tagName}</div>
      <div class="schema-tabs-header">
        <button class="schema-tab-btn active" data-schema-tab="common" data-tabs-id="${uniqueId}">
          공통변수 <span class="tab-count ${commonAdjusted.hasErrors ? 'has-missing' : ''}">${commonAdjusted.collected}/${commonAdjusted.total}</span>
        </button>
        <button class="schema-tab-btn" data-schema-tab="event" data-tabs-id="${uniqueId}">
          이벤트변수 <span class="tab-count ${eventAdjusted.hasErrors ? 'has-missing' : ''}">${eventAdjusted.collected}/${eventAdjusted.total}</span>
        </button>
        <button class="schema-tab-btn" data-schema-tab="items" data-tabs-id="${uniqueId}">
          아이템변수 <span class="tab-count ${itemsAdjusted.hasErrors ? 'has-missing' : ''}">${itemsAdjusted.collected}/${itemsAdjusted.total}</span>
        </button>
      </div>

      <!-- Common Parameters Panel -->
      <div class="schema-tab-panel active" data-schema-panel="common" data-tabs-id="${uniqueId}">
        ${renderParamsList(commonResults.params, eventName, 'common')}
      </div>

      <!-- Event Parameters Panel -->
      <div class="schema-tab-panel" data-schema-panel="event" data-tabs-id="${uniqueId}">
        ${renderParamsList(eventResults.params, eventName, 'event')}
        ${eventResults.extra.length > 0 ? renderExtraParams(eventResults.extra) : ''}
      </div>

      <!-- Items Panel -->
      <div class="schema-tab-panel" data-schema-panel="items" data-tabs-id="${uniqueId}">
        ${renderItemsPanel(itemsSchema, products, itemsResults, eventName)}
      </div>
    </div>`;

  return html;
}

// ===== Analysis Functions =====

/**
 * Get adjusted counts for display
 */
function getAdjustedCounts(results) {
  let collected = 0;
  let total = 0;
  let errors = 0;

  results.params.forEach(p => {
    if (p.paramStatus === 'excluded') {
      return;
    }
    total++;
    if (p.status === 'present') {
      collected++;
    } else if (p.paramStatus !== 'optional') {
      errors++;
    }
  });

  return { collected, total, hasErrors: errors > 0 };
}

/**
 * Get adjusted counts for items
 */
function getAdjustedItemsCounts(itemsResults) {
  if (!itemsResults.products || itemsResults.products.length === 0) {
    return { collected: 0, total: itemsResults.schema?.length || 0, hasErrors: itemsResults.schema?.length > 0 };
  }

  let collected = 0;
  let total = 0;
  let errors = 0;

  itemsResults.products.forEach(product => {
    product.props.forEach(p => {
      if (p.paramStatus === 'excluded') {
        return;
      }
      total++;
      if (p.status === 'present') {
        collected++;
      } else if (p.paramStatus !== 'optional') {
        errors++;
      }
    });
  });

  return { collected, total, hasErrors: errors > 0 };
}

/**
 * Analyze parameters against schema
 */
function analyzeParams(schemaParams, actualParams, ga4Common, excludeFromExtra = new Set(), paramSettings = {}) {
  const params = [];
  let collected = 0;
  const extra = [];

  schemaParams.forEach(sp => {
    const found = findActualParamValue(sp.name, actualParams, ga4Common);
    const savedStatus = paramSettings[sp.name]?.status || null;

    if (found && found.value !== null && found.value !== undefined && found.value !== '') {
      params.push({
        name: sp.name,
        value: found.value,
        expected: sp.value,
        status: 'present',
        paramStatus: savedStatus,
        variableTrace: sp.variableTrace || null
      });
      collected++;
    } else {
      params.push({
        name: sp.name,
        value: '',
        expected: sp.value,
        status: 'missing',
        paramStatus: savedStatus,
        variableTrace: sp.variableTrace || null
      });
    }
  });

  // Find extra params not in schema
  const schemaNames = new Set(schemaParams.map(p => p.name));
  Object.keys(actualParams).forEach(key => {
    if (!schemaNames.has(key) && !excludeFromExtra.has(key)) {
      const val = actualParams[key];
      extra.push({ name: key, value: val.value !== undefined ? val.value : val });
    }
  });

  return { params, collected, total: schemaParams.length, extra };
}

/**
 * Analyze items against schema
 */
function analyzeItems(itemsSchema, products, paramSettings = {}) {
  const productEntries = Object.entries(products);
  let collected = 0;
  let total = 0;

  if (!itemsSchema || itemsSchema.length === 0) {
    return { collected: 0, total: 0, products: [], schema: [] };
  }

  // Normalize schema to always have objects with name property
  const normalizedSchema = itemsSchema.map(item => {
    if (typeof item === 'string') {
      return { name: item, source: null, sourceDescription: null, variableTrace: null };
    }
    return item;
  });

  const analyzedProducts = productEntries.map(([idx, product]) => {
    const props = [];
    let productCollected = 0;

    normalizedSchema.forEach(schemaProp => {
      const propName = schemaProp.name;
      const foundValue = getProductFieldValue(product, propName);
      const savedStatus = paramSettings[propName]?.status || null;

      if (foundValue !== undefined && foundValue !== null && foundValue !== '') {
        props.push({
          name: propName,
          value: foundValue,
          status: 'present',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
        productCollected++;
      } else {
        props.push({
          name: propName,
          value: '',
          status: 'missing',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
      }
    });

    collected += productCollected;
    total += normalizedSchema.length;

    return { idx, props, collected: productCollected, total: normalizedSchema.length };
  });

  // If no products captured but schema expects items
  if (productEntries.length === 0 && normalizedSchema.length > 0) {
    total = normalizedSchema.length;
  }

  return { collected, total, products: analyzedProducts, schema: normalizedSchema };
}

// ===== Rendering Functions =====

/**
 * Render parameters list
 */
function renderParamsList(params, eventName = '', paramType = 'event') {
  if (params.length === 0) {
    return '<div class="param-row"><span class="param-name" style="color: #6d6d6d;">No parameters defined in schema</span></div>';
  }

  return params.map(p => {
    // Determine row class based on status and paramStatus
    let rowClass = p.status;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        rowClass = 'missing optional';
      } else if (p.paramStatus === 'excluded') {
        rowClass = 'missing excluded';
      }
    }

    // Determine status icon
    let statusIcon = '&#10003;';
    let statusClass = p.status;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        statusIcon = '?';
        statusClass = 'optional';
      } else if (p.paramStatus === 'excluded') {
        statusIcon = '-';
        statusClass = 'excluded';
      } else {
        statusIcon = '&#10007;';
        statusClass = 'missing';
      }
    }

    // Variable trace info
    const hasTrace = p.variableTrace && p.variableTrace.length > 0;
    const traceId = hasTrace ? generateTraceId(eventName, paramType, p.name) : '';

    // Build source info for display
    let sourceInfo = '';
    let copyableSource = '';
    if (hasTrace) {
      const firstNode = p.variableTrace[0];
      if (firstNode.type === 'v' && firstNode.meta.dataLayerKey) {
        copyableSource = `dataLayer: ${firstNode.meta.dataLayerKey}`;
        sourceInfo = `<span class="param-source" data-copy="${firstNode.meta.dataLayerKey}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb ${firstNode.meta.dataLayerKey}</span>`;
      } else if (firstNode.type === 'jsm') {
        copyableSource = `\ubcc0\uc218: {{${firstNode.name}}}`;
        sourceInfo = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb {{${firstNode.name}}}</span>`;
      } else if (firstNode.type === 'builtin') {
        copyableSource = `GTM \ub0b4\uc7a5: ${firstNode.name}`;
        sourceInfo = `<span class="param-source" data-copy="${firstNode.name}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb ${firstNode.name}</span>`;
      } else {
        copyableSource = `{{${firstNode.name}}}`;
        sourceInfo = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb {{${firstNode.name}}}</span>`;
      }
    } else if (p.expected && p.expected.startsWith('{{')) {
      const varName = p.expected.replace(/^\{\{|\}\}$/g, '');
      copyableSource = p.expected;
      sourceInfo = `<span class="param-source" data-copy="${p.expected}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb {{${varName}}}</span>`;
    }

    // Expand button for full trace
    let traceExpandBtn = '';
    if (hasTrace && p.variableTrace.length > 1) {
      traceExpandBtn = `
        <button class="trace-toggle-btn" data-trace-id="${traceId}" title="\uc804\uccb4 \uc758\uc874\uc131 \uccb4\uc778 \ubcf4\uae30 (${p.variableTrace.length}\uac1c)">
          <span class="trace-expand-icon">\u25b6</span>
        </button>
      `;
    }

    // Toggle buttons (only show for missing params)
    let toggleButtons = '';
    if (p.status === 'missing' && eventName) {
      const optionalActive = p.paramStatus === 'optional' ? 'active' : '';
      const excludedActive = p.paramStatus === 'excluded' ? 'active' : '';
      const scopeHint = paramType === 'common' ? ' (\ubaa8\ub4e0 \uc774\ubca4\ud2b8\uc5d0 \uc801\uc6a9)' : '';
      toggleButtons = `
        <span class="param-toggle-btns">
          <button class="param-toggle-btn optional ${optionalActive}"
                  data-event="${eventName}"
                  data-param="${p.name}"
                  data-type="${paramType}"
                  data-action="optional"
                  title="\uc120\ud0dd \uc218\uc9d1${scopeHint}">\uc120\ud0dd</button>
          <button class="param-toggle-btn excluded ${excludedActive}"
                  data-event="${eventName}"
                  data-param="${p.name}"
                  data-type="${paramType}"
                  data-action="excluded"
                  title="\ubbf8\uc218\uc9d1${scopeHint}">\ubbf8\uc218\uc9d1</button>
        </span>
      `;
    }

    // Value display
    let valueDisplay = p.value;
    if (p.status === 'missing') {
      if (p.paramStatus === 'optional') {
        valueDisplay = '<span class="missing-value optional-value">(\uc120\ud0dd \uc218\uc9d1)</span>';
      } else if (p.paramStatus === 'excluded') {
        valueDisplay = '<span class="missing-value excluded-value">(\ubbf8\uc218\uc9d1)</span>';
      } else {
        valueDisplay = '<span class="missing-value">(\ubbf8\uc218\uc9d1)</span>';
      }
    }

    // Include trace panel if available
    const tracePanel = hasTrace ? renderVariableTracePanel(p.variableTrace, traceId) : '';

    return `
      <div class="param-row ${rowClass}">
        <span class="param-status ${statusClass}">${statusIcon}</span>
        <span class="param-name">${p.name}</span>
        <span class="param-value">${valueDisplay}</span>
        ${sourceInfo}
        ${traceExpandBtn}
        ${toggleButtons}
      </div>
      ${tracePanel}
    `;
  }).join('');
}

/**
 * Render extra parameters (not in schema)
 */
function renderExtraParams(extra) {
  return `
    <div class="extra-params-section">
      <div class="param-section-label" style="color: #dcdcaa; margin-top: 12px;">\uc2a4\ud0a4\ub9c8 \uc678 \ucd94\uac00 \ud30c\ub77c\ubbf8\ud130 (${extra.length})</div>
      ${extra.map(p => `
        <div class="param-row extra">
          <span class="param-status extra">?</span>
          <span class="param-name">${p.name}</span>
          <span class="param-value">${p.value}</span>
        </div>
      `).join('')}
    </div>
  `;
}

// ===== Variable Trace UI =====

/**
 * Generate a unique trace ID for a parameter
 */
function generateTraceId(eventName, scope, paramName) {
  return `trace-${eventName}-${scope}-${paramName}`.replace(/[^a-zA-Z0-9-]/g, '-');
}

/**
 * Render variable trace panel (collapsible)
 */
function renderVariableTracePanel(trace, traceId) {
  if (!trace || trace.length === 0) return '';

  return `
    <div class="variable-trace-panel" id="${traceId}" style="display: none;">
      <div class="trace-header">
        <span class="trace-title">\ud83d\udccb \ubcc0\uc218 \uc758\uc874\uc131 \uccb4\uc778</span>
        <span class="trace-count">${trace.length}\uac1c \ubcc0\uc218</span>
      </div>
      <div class="trace-chain">
        ${trace.map((node, i) => renderTraceNode(node, i, trace.length)).join('')}
      </div>
    </div>
  `;
}

/**
 * Render a single trace node
 */
function renderTraceNode(node, index, total) {
  const isLast = index === total - 1;

  let detailsHtml = '';
  let copyableValue = '';

  // DataLayer variable
  if (node.type === 'v' && node.meta.dataLayerKey) {
    copyableValue = node.meta.dataLayerKey;
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.dataLayerKey}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac: ${node.meta.dataLayerKey}">
        \ud83d\udce6 dataLayer.${node.meta.dataLayerKey}
        <span class="copy-hint">\ud83d\udccb</span>
      </div>`;
  }
  // JavaScript with global variables
  else if (node.type === 'jsm' && node.meta.jsGlobals) {
    const globalsStr = node.meta.jsGlobals.join(', ');
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${globalsStr}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">
        \ud83d\udd27 JS \uc804\uc5ed\ubcc0\uc218: ${globalsStr}
        <span class="copy-hint">\ud83d\udccb</span>
      </div>`;
  }
  // RegEx or Lookup Table
  else if ((node.type === 'remm' || node.type === 'smm') && node.meta.mappings) {
    const preview = node.meta.mappings.slice(0, 3)
      .map(m => `${m.pattern} \u2192 ${m.output}`).join(', ');
    const moreCount = node.meta.mappings.length > 3 ? `... +${node.meta.mappings.length - 3}` : '';
    detailsHtml = `
      <div class="trace-detail">\ud83d\udd04 \ub9e4\ud551: ${preview}${moreCount}</div>
      ${node.meta.defaultValue ? `<div class="trace-detail">\ud83d\udccc \uae30\ubcf8\uac12: ${node.meta.defaultValue}</div>` : ''}
    `;
  }
  // Constant
  else if (node.type === 'c' && node.meta.constantValue) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.constantValue}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">
        \ud83d\udc8e \uc0c1\uc218\uac12: "${node.meta.constantValue}"
        <span class="copy-hint">\ud83d\udccb</span>
      </div>`;
  }
  // Global JavaScript variable
  else if (node.type === 'j' && node.meta.globalVarName) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="${node.meta.globalVarName}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">
        \ud83c\udf10 window.${node.meta.globalVarName}
        <span class="copy-hint">\ud83d\udccb</span>
      </div>`;
  }
  // Cookie
  else if (node.type === 'k' && node.meta.cookieName) {
    detailsHtml = `
      <div class="trace-detail trace-copyable" data-copy="document.cookie.match(/${node.meta.cookieName}=([^;]+)/)" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">
        \ud83c\udf6a \ucfe0\ud0a4: ${node.meta.cookieName}
        <span class="copy-hint">\ud83d\udccb</span>
      </div>`;
  }
  // Code snippet preview
  else if (node.type === 'jsm' && node.meta.codeSnippet) {
    const codePreview = node.meta.codeSnippet.length > 80
      ? node.meta.codeSnippet.substring(0, 80) + '...'
      : node.meta.codeSnippet;
    detailsHtml = `<div class="trace-detail trace-code-preview">\ud83d\udcdd ${escapeHtml(codePreview)}</div>`;
  }

  // Add copy hint for the variable name
  const varNameCopy = `{{${node.name}}}`;

  // Store node data in global Map and use ID for reference
  const nodeId = `trace-node-${traceNodeIdCounter++}`;
  traceNodeDataMap.set(nodeId, {
    name: node.name,
    type: node.type,
    typeLabel: node.typeLabel,
    description: node.description,
    meta: node.meta,
    usedInTags: node.usedInTags || []
  });

  return `
    <div class="trace-node trace-type-${node.type} clickable-node" data-node-id="${nodeId}" title="\ud074\ub9ad\ud558\uc5ec \uc0c1\uc138 \ubcf4\uae30">
      <div class="trace-node-header">
        <span class="trace-node-badge">${node.typeLabel}</span>
        <span class="trace-node-name trace-copyable" data-copy="${varNameCopy}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac: ${varNameCopy}">
          ${escapeHtml(node.name)}
          <span class="copy-hint">\ud83d\udccb</span>
        </span>
        <span class="trace-node-expand" title="\uc804\uccb4 \ucf54\ub4dc \ubcf4\uae30">\ud83d\udd0d</span>
      </div>
      <div class="trace-node-description">${escapeHtml(node.description)}</div>
      ${detailsHtml}
      ${node.usedInTags && node.usedInTags.length > 0 ? `
        <div class="trace-tags-info">
          \ud83c\udff7\ufe0f \uc0ac\uc6a9 \ud0dc\uadf8: ${node.usedInTags.slice(0, 3).map(t => t.tagName).join(', ')}${node.usedInTags.length > 3 ? ` \uc678 ${node.usedInTags.length - 3}\uac1c` : ''}
        </div>
      ` : ''}
      ${!isLast ? '<div class="trace-arrow">\u2193</div>' : ''}
    </div>
  `;
}

// ===== Items Panel =====

/**
 * Render items panel
 */
function renderItemsPanel(itemsSchema, products, itemsResults, eventName = '') {
  if (!itemsSchema || itemsSchema.length === 0) {
    return '<div class="param-row"><span class="param-name" style="color: #6d6d6d;">No items defined in schema</span></div>';
  }

  // Normalize schema for display
  const normalizedSchema = itemsSchema.map(item =>
    typeof item === 'string' ? { name: item } : item
  );

  const productEntries = Object.entries(products);

  if (productEntries.length === 0) {
    // Show schema info with trace for empty items
    return `
      <div class="items-empty-state">
        <div class="param-row missing">
          <span class="param-status missing">&#10007;</span>
          <span class="param-name">\uc544\uc774\ud15c \ubbf8\uc218\uc9d1</span>
        </div>
        <div class="expected-items-schema">
          <div class="param-section-label">\uc218\uc9d1 \uc608\uc815 \uc18d\uc131:</div>
          ${normalizedSchema.map(prop => {
            const hasTrace = prop.variableTrace && prop.variableTrace.length > 0;
            const traceId = hasTrace ? generateTraceId(eventName, 'item-empty', prop.name) : '';
            const sourceInfo = prop.sourceDescription ? ` (\u2190 ${prop.sourceDescription})` : '';
            return `
              <span class="items-prop-tag ${hasTrace ? 'has-trace' : ''}"
                    ${hasTrace ? `data-trace-id="${traceId}"` : ''}>
                ${prop.name}${sourceInfo}
              </span>
              ${hasTrace ? renderVariableTracePanel(prop.variableTrace, traceId) : ''}
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  return itemsResults.products.map(product => {
    // Calculate adjusted counts for this product
    let adjustedCollected = 0;
    let adjustedTotal = 0;
    let hasErrors = false;

    product.props.forEach(p => {
      if (p.paramStatus === 'excluded') return;
      adjustedTotal++;
      if (p.status === 'present') {
        adjustedCollected++;
      } else if (p.paramStatus !== 'optional') {
        hasErrors = true;
      }
    });

    return `
      <div class="item-entry">
        <div class="item-entry-header">
          Product ${product.idx}
          <span class="item-count ${hasErrors ? 'has-missing' : ''}">${adjustedCollected}/${adjustedTotal}</span>
        </div>
        ${product.props.map(p => {
          let rowClass = p.status;
          let statusIcon = '&#10003;';
          let statusClass = p.status;

          if (p.status === 'missing') {
            if (p.paramStatus === 'optional') {
              rowClass = 'missing optional';
              statusIcon = '?';
              statusClass = 'optional';
            } else if (p.paramStatus === 'excluded') {
              rowClass = 'missing excluded';
              statusIcon = '-';
              statusClass = 'excluded';
            } else {
              statusIcon = '&#10007;';
              statusClass = 'missing';
            }
          }

          // Variable trace button for items
          const hasTrace = p.variableTrace && p.variableTrace.length > 0;
          const traceId = hasTrace ? generateTraceId(eventName, `item-${product.idx}`, p.name) : '';
          let traceButton = '';
          if (hasTrace) {
            traceButton = `
              <button class="trace-toggle-btn" data-trace-id="${traceId}" title="\ubcc0\uc218 \uc758\uc874\uc131 \uccb4\uc778 \ubcf4\uae30 (${p.sourceDescription || p.source || ''})">
                <span class="trace-icon">\ud83d\udd17</span>
              </button>
            `;
          }

          // Source info tooltip
          const sourceTooltip = p.sourceDescription || p.source
            ? ` title="\uc18c\uc2a4: ${p.sourceDescription || p.source}"`
            : '';

          // Toggle buttons for missing items
          let toggleButtons = '';
          if (p.status === 'missing' && eventName) {
            const optionalActive = p.paramStatus === 'optional' ? 'active' : '';
            const excludedActive = p.paramStatus === 'excluded' ? 'active' : '';
            toggleButtons = `
              <span class="param-toggle-btns">
                <button class="param-toggle-btn optional ${optionalActive}"
                        data-event="${eventName}"
                        data-param="${p.name}"
                        data-type="item"
                        data-action="optional"
                        title="\uc120\ud0dd \uc218\uc9d1 (\ubaa8\ub4e0 \uc774\ubca4\ud2b8\uc5d0 \uc801\uc6a9)">\uc120\ud0dd</button>
                <button class="param-toggle-btn excluded ${excludedActive}"
                        data-event="${eventName}"
                        data-param="${p.name}"
                        data-type="item"
                        data-action="excluded"
                        title="\ubbf8\uc218\uc9d1 (\ubaa8\ub4e0 \uc774\ubca4\ud2b8\uc5d0 \uc801\uc6a9)">\ubbf8\uc218\uc9d1</button>
              </span>
            `;
          }

          // Value display
          let valueDisplay = p.value;
          if (p.status === 'missing') {
            if (p.paramStatus === 'optional') {
              valueDisplay = '<span class="missing-value optional-value">(\uc120\ud0dd \uc218\uc9d1)</span>';
            } else if (p.paramStatus === 'excluded') {
              valueDisplay = '<span class="missing-value excluded-value">(\ubbf8\uc218\uc9d1)</span>';
            } else {
              valueDisplay = '<span class="missing-value">(\ubbf8\uc218\uc9d1)</span>';
            }
          }

          // Include trace panel if available
          const tracePanel = hasTrace ? renderVariableTracePanel(p.variableTrace, traceId) : '';

          // Build source info for copy
          let sourceInfoHtml = '';
          if (hasTrace && p.variableTrace.length > 0) {
            const firstNode = p.variableTrace[0];
            if (firstNode.type === 'v' && firstNode.meta.dataLayerKey) {
              sourceInfoHtml = `<span class="param-source" data-copy="${firstNode.meta.dataLayerKey}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb ${firstNode.meta.dataLayerKey}</span>`;
            } else if (firstNode.type === 'jsm' || firstNode.type === 'builtin') {
              sourceInfoHtml = `<span class="param-source" data-copy="{{${firstNode.name}}}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb {{${firstNode.name}}}</span>`;
            }
          } else if (p.source && p.source !== 'direct') {
            sourceInfoHtml = `<span class="param-source" data-copy="${p.source}" title="\ud074\ub9ad\ud558\uc5ec \ubcf5\uc0ac">\ud83d\udccb ${p.source}</span>`;
          }

          return `
            <div class="param-row ${rowClass}"${sourceTooltip}>
              <span class="param-status ${statusClass}">${statusIcon}</span>
              <span class="param-name">${p.name}</span>
              ${sourceInfoHtml}
              ${traceButton}
              <span class="param-value">${valueDisplay}</span>
              ${toggleButtons}
            </div>
            ${tracePanel}
          `;
        }).join('')}
      </div>
    `;
  }).join('');
}

/**
 * Check if parameter name is a user scope parameter
 */
function isUserScopeParam(name) {
  const userScopePatterns = [
    'user_id', 'user_type', 'user_status', 'user_tier',
    'membership', 'login_status', 'customer_type'
  ];
  const lowerName = name.toLowerCase();
  return userScopePatterns.some(pattern => lowerName.includes(pattern));
}

/**
 * Get product field value using ITEMS_TO_PR_MAP
 */
function getProductFieldValue(product, schemaProp) {
  const mapping = ITEMS_TO_PR_MAP[schemaProp];

  if (Array.isArray(mapping)) {
    for (const fieldName of mapping) {
      if (product[fieldName] !== undefined) {
        return product[fieldName];
      }
    }
  } else if (mapping && product[mapping] !== undefined) {
    return product[mapping];
  }

  // Also check direct schema property name
  if (product[schemaProp] !== undefined) {
    return product[schemaProp];
  }

  return undefined;
}

/**
 * Render items comparison HTML
 */
function renderItemsComparisonHTML(itemsSchema, products) {
  const productEntries = Object.entries(products);

  let html = `<div class="items-comparison-section">
    <div class="param-section-label">Items (${productEntries.length} products)</div>`;

  if (productEntries.length === 0) {
    html += `<div class="param-row">
      <span class="param-status missing">&#10007;</span>
      <span class="param-name">No products captured</span>
    </div>`;
  } else {
    productEntries.forEach(([idx, product]) => {
      html += `<div class="item-entry">
        <div class="item-entry-header">Product ${idx}</div>`;

      const presentProps = [];
      const missingProps = [];

      itemsSchema.forEach(schemaProp => {
        const foundValue = getProductFieldValue(product, schemaProp);

        if (foundValue !== undefined && foundValue !== null && foundValue !== '') {
          presentProps.push({ name: schemaProp, value: foundValue });
        } else {
          missingProps.push({ name: schemaProp });
        }
      });

      presentProps.forEach(p => {
        html += `
          <div class="param-row">
            <span class="param-status present">&#10003;</span>
            <span class="param-name">${p.name}</span>
            <span class="param-value">${p.value}</span>
          </div>`;
      });

      missingProps.forEach(p => {
        html += `
          <div class="param-row">
            <span class="param-status missing">&#10007;</span>
            <span class="param-name">${p.name}</span>
            <span class="param-expected">(missing)</span>
          </div>`;
      });

      html += `</div>`;
    });
  }

  html += `</div>`;
  return html;
}

// ===== Event Tab Handlers =====

/**
 * Setup event tab click handlers
 */
function setupEventTabHandlers() {
  // Event tabs (for multiple events in one request)
  const tabButtons = _elements.detailContent.querySelectorAll('.event-tab-btn');
  tabButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tabIndex = e.target.dataset.eventTab;

      tabButtons.forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');

      const panels = _elements.detailContent.querySelectorAll('.event-tab-panel');
      panels.forEach(p => p.classList.remove('active'));
      const activePanel = _elements.detailContent.querySelector(`[data-event-panel="${tabIndex}"]`);
      if (activePanel) {
        activePanel.classList.add('active');
      }
    });
  });

  // Schema tabs (Common / Event / Items within each event)
  const schemaTabButtons = _elements.detailContent.querySelectorAll('.schema-tab-btn');
  schemaTabButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tabType = btn.dataset.schemaTab;
      const tabsId = btn.dataset.tabsId;

      const container = _elements.detailContent.querySelector(`[data-tabs-id="${tabsId}"].schema-tabs-container`);
      if (!container) return;

      const buttons = container.querySelectorAll('.schema-tab-btn');
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      const panels = container.querySelectorAll('.schema-tab-panel');
      panels.forEach(p => p.classList.remove('active'));
      const activePanel = container.querySelector(`[data-schema-panel="${tabType}"]`);
      if (activePanel) {
        activePanel.classList.add('active');
      }
    });
  });

  // All copyable elements (param-source and trace-copyable)
  const copyableElements = _elements.detailContent.querySelectorAll('.param-source, .trace-copyable');
  copyableElements.forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const copyText = el.dataset.copy;
      if (!copyText) return;

      const success = await copyToClipboard(copyText);
      if (success) {
        el.classList.add('copied');
        const copyHint = el.querySelector('.copy-hint');
        if (copyHint) {
          const originalHint = copyHint.textContent;
          copyHint.textContent = '\u2713';
          setTimeout(() => {
            copyHint.textContent = originalHint;
            el.classList.remove('copied');
          }, 1500);
        } else {
          const originalText = el.textContent;
          el.textContent = '\u2713 \ubcf5\uc0ac\ub428';
          setTimeout(() => {
            el.textContent = originalText;
            el.classList.remove('copied');
          }, 1500);
        }
      } else {
        console.error('Copy failed');
      }
    });
  });

  // Variable trace toggle buttons
  const traceToggleButtons = _elements.detailContent.querySelectorAll('.trace-toggle-btn');
  traceToggleButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const traceId = btn.dataset.traceId;
      if (!traceId) return;

      const tracePanel = document.getElementById(traceId);
      if (tracePanel) {
        const isVisible = tracePanel.style.display !== 'none';
        tracePanel.style.display = isVisible ? 'none' : 'block';
        btn.classList.toggle('active', !isVisible);
        const icon = btn.querySelector('.trace-expand-icon');
        if (icon) {
          icon.textContent = isVisible ? '\u25b6' : '\u25bc';
        }
      }
    });
  });

  // Param toggle buttons (Optional / Excluded)
  const toggleButtons = _elements.detailContent.querySelectorAll('.param-toggle-btn');
  toggleButtons.forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const eventName = btn.dataset.event;
      const paramName = btn.dataset.param;
      const paramType = btn.dataset.type;
      const action = btn.dataset.action;

      const storageKey = paramType === 'common' ? '_common' :
                         paramType === 'item' ? '_items' : eventName;

      const currentParamSettings = _getCurrentParamSettings();
      const currentStatus = currentParamSettings[storageKey]?.[paramName]?.status || null;

      if (currentStatus === action) {
        await OptionalParamsStorage.removeParamStatus(eventName, paramName, paramType);
        _updateParamSettings(storageKey, paramName, null);
      } else {
        await OptionalParamsStorage.setParamStatus(eventName, paramName, paramType, action);
        _updateParamSettings(storageKey, paramName, action);
      }

      // Update UI directly without re-rendering
      const paramRow = btn.closest('.param-row');
      if (paramRow) {
        const newStatus = currentStatus === action ? null : action;

        paramRow.classList.remove('optional', 'excluded');
        if (newStatus) {
          paramRow.classList.add(newStatus);
        }

        const statusIcon = paramRow.querySelector('.param-status');
        if (statusIcon) {
          statusIcon.classList.remove('optional', 'excluded', 'missing');
          if (newStatus === 'optional') {
            statusIcon.innerHTML = '?';
            statusIcon.classList.add('optional');
          } else if (newStatus === 'excluded') {
            statusIcon.innerHTML = '-';
            statusIcon.classList.add('excluded');
          } else {
            statusIcon.innerHTML = '&#10007;';
            statusIcon.classList.add('missing');
          }
        }

        const valueSpan = paramRow.querySelector('.param-value');
        if (valueSpan) {
          if (newStatus === 'optional') {
            valueSpan.innerHTML = '<span class="missing-value optional-value">(\uc120\ud0dd \uc218\uc9d1)</span>';
          } else if (newStatus === 'excluded') {
            valueSpan.innerHTML = '<span class="missing-value excluded-value">(\ubbf8\uc218\uc9d1)</span>';
          } else {
            valueSpan.innerHTML = '<span class="missing-value">(\ubbf8\uc218\uc9d1)</span>';
          }
        }

        const btnsContainer = paramRow.querySelector('.param-toggle-btns');
        if (btnsContainer) {
          btnsContainer.querySelectorAll('.param-toggle-btn').forEach(b => {
            b.classList.remove('active');
            if (b.dataset.action === newStatus) {
              b.classList.add('active');
            }
          });
        }

        updateTabCounts(btn.closest('.schema-tabs-container'));
      }
    });
  });
}

/**
 * Update tab counts after param status change
 */
function updateTabCounts(container) {
  if (!container) return;

  ['common', 'event', 'items'].forEach(tabType => {
    const panel = container.querySelector(`[data-schema-panel="${tabType}"]`);
    const tabBtn = container.querySelector(`[data-schema-tab="${tabType}"]`);
    if (!panel || !tabBtn) return;

    let collected = 0;
    let total = 0;
    let hasErrors = false;

    panel.querySelectorAll('.param-row').forEach(row => {
      if (row.closest('.extra-params-section')) return;

      const isPresent = row.classList.contains('present') ||
                       row.querySelector('.param-status.present');
      const isExcluded = row.classList.contains('excluded');
      const isOptional = row.classList.contains('optional');

      if (isExcluded) {
        return;
      }

      total++;
      if (isPresent) {
        collected++;
      } else if (!isOptional) {
        hasErrors = true;
      }
    });

    const countSpan = tabBtn.querySelector('.tab-count');
    if (countSpan) {
      countSpan.textContent = `${collected}/${total}`;
      countSpan.classList.toggle('has-missing', hasErrors);
    }
  });

  // Also update item entry counts if in items panel
  container.querySelectorAll('.item-entry').forEach(entry => {
    let collected = 0;
    let total = 0;
    let hasErrors = false;

    entry.querySelectorAll('.param-row').forEach(row => {
      const isPresent = row.classList.contains('present') ||
                       row.querySelector('.param-status.present');
      const isExcluded = row.classList.contains('excluded');
      const isOptional = row.classList.contains('optional');

      if (isExcluded) return;

      total++;
      if (isPresent) {
        collected++;
      } else if (!isOptional) {
        hasErrors = true;
      }
    });

    const countSpan = entry.querySelector('.item-count');
    if (countSpan) {
      countSpan.textContent = `${collected}/${total}`;
      countSpan.classList.toggle('has-missing', hasErrors);
    }
  });
}
