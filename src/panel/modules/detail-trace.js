/**
 * Detail Trace Module
 * Handles variable dependency trace rendering for the detail panel
 */

import { escapeHtml } from './ui-utils.js';

// ===== Internal State =====
const traceNodeDataMap = new Map();
let traceNodeIdCounter = 0;

// ===== Initialization =====

/**
 * Initialize trace module (reset state if needed)
 */
export function initTrace() {
  traceNodeDataMap.clear();
  traceNodeIdCounter = 0;
}

/**
 * Get the trace node data map (for variable-popup module)
 */
export function getTraceNodeDataMap() {
  return traceNodeDataMap;
}

// ===== Public Functions =====

/**
 * Generate a unique trace ID for a parameter
 */
export function generateTraceId(eventName, scope, paramName) {
  return `trace-${eventName}-${scope}-${paramName}`.replace(/[^a-zA-Z0-9-]/g, '-');
}

/**
 * Render variable trace panel (collapsible)
 */
export function renderVariableTracePanel(trace, traceId) {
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
export function renderTraceNode(node, index, total) {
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
