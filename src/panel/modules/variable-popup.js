/**
 * Variable Code Popup Module
 * Shows detailed variable information popup when clicking trace nodes
 */

import { escapeHtml, copyToClipboard, showToast } from './ui-utils.js';

// Internal state
let currentVariableData = null;
let _traceNodeDataMap = null;

/**
 * Initialize variable code popup event listeners
 * @param {Map} traceNodeDataMap - Reference to the global trace node data map
 */
export function initVariableCodePopup(traceNodeDataMap) {
  _traceNodeDataMap = traceNodeDataMap;

  const modal = document.getElementById('variable-code-modal');
  const closeBtn = document.getElementById('variable-code-close');
  const copyCodeBtn = document.getElementById('btn-copy-variable-code');
  const copyGuideBtn = document.getElementById('btn-copy-dev-guide');

  // Close button
  closeBtn.addEventListener('click', () => {
    modal.classList.remove('visible');
    currentVariableData = null;
  });

  // Close on backdrop click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.remove('visible');
      currentVariableData = null;
    }
  });

  // Copy full code button
  copyCodeBtn.addEventListener('click', async () => {
    if (!currentVariableData) return;
    const meta = currentVariableData.meta || {};
    const code = meta.fullCode || JSON.stringify(meta.rawVariable || {}, null, 2);
    const success = await copyToClipboard(code);
    if (success) {
      showToast('\uc804\uccb4 \ucf54\ub4dc\uac00 \ubcf5\uc0ac\ub418\uc5c8\uc2b5\ub2c8\ub2e4', 'success');
    } else {
      showToast('\ubcf5\uc0ac \uc2e4\ud328', 'error');
    }
  });

  // Copy dev guide button
  copyGuideBtn.addEventListener('click', async () => {
    if (!currentVariableData) return;
    const guide = generateDevGuide(currentVariableData);
    const success = await copyToClipboard(guide);
    if (success) {
      showToast('\uac1c\ubc1c \uac00\uc774\ub4dc\uac00 \ubcf5\uc0ac\ub418\uc5c8\uc2b5\ub2c8\ub2e4', 'success');
    } else {
      showToast('\ubcf5\uc0ac \uc2e4\ud328', 'error');
    }
  });

  // Listen for clicks on trace nodes (delegated)
  document.addEventListener('click', (e) => {
    const traceNode = e.target.closest('.clickable-node');
    if (traceNode && !e.target.closest('.trace-copyable')) {
      const nodeId = traceNode.dataset.nodeId;
      if (nodeId && _traceNodeDataMap.has(nodeId)) {
        const nodeData = _traceNodeDataMap.get(nodeId);
        showVariableCodePopup(nodeData);
      }
    }
  });
}

/**
 * Show variable code popup modal
 */
export function showVariableCodePopup(nodeData) {
  currentVariableData = nodeData;
  const modal = document.getElementById('variable-code-modal');
  const title = document.getElementById('variable-code-title');
  const body = document.getElementById('variable-code-body');

  const meta = nodeData.meta || {};

  title.textContent = `{{${nodeData.name}}} - ${nodeData.typeLabel}`;

  let content = '';

  // 1. Basic Info
  content += `
    <div class="var-popup-section">
      <div class="var-popup-section-title">\ud83d\udccb \uae30\ubcf8 \uc815\ubcf4</div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">\ubcc0\uc218\uba85:</span>
        <span class="var-popup-value var-popup-copyable" data-copy="{{${nodeData.name}}}">{{${nodeData.name}}} \ud83d\udccb</span>
      </div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">\ud0c0\uc785:</span>
        <span class="var-popup-value">${nodeData.typeLabel} (${nodeData.type})</span>
      </div>
      <div class="var-popup-info-row">
        <span class="var-popup-label">\uc124\uba85:</span>
        <span class="var-popup-value">${escapeHtml(nodeData.description)}</span>
      </div>
    </div>
  `;

  // 2. Full Code (for JavaScript variables)
  if (meta.fullCode) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83d\udcbb \uc804\uccb4 \ucf54\ub4dc</div>
        <pre class="var-popup-code">${escapeHtml(meta.fullCode)}</pre>
      </div>
    `;
  }

  // 3. DataLayer info
  if (meta.dataLayerKey) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83d\udce6 DataLayer \uacbd\ub85c</div>
        <div class="var-popup-info-row">
          <span class="var-popup-label">\uacbd\ub85c:</span>
          <span class="var-popup-value var-popup-copyable" data-copy="dataLayer.push({${meta.dataLayerKey}: 'value'})">
            dataLayer.${meta.dataLayerKey} \ud83d\udccb
          </span>
        </div>
        <div class="var-popup-code-hint">
          \ucf58\uc194\uc5d0\uc11c \ud655\uc778: <code class="var-popup-copyable" data-copy="dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey}">dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey} \ud83d\udccb</code>
        </div>
      </div>
    `;
  }

  // 4. Mappings (for RegEx/Lookup tables)
  if (meta.mappings && meta.mappings.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83d\udd04 \ub9e4\ud551 \ud14c\uc774\ube14</div>
        <table class="var-popup-mapping-table">
          <thead>
            <tr><th>\ud328\ud134</th><th>\uacb0\uacfc\uac12</th></tr>
          </thead>
          <tbody>
            ${meta.mappings.map(m => `
              <tr>
                <td><code>${escapeHtml(m.pattern)}</code></td>
                <td><code>${escapeHtml(m.output)}</code></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        ${meta.defaultValue ? `<div class="var-popup-default">\uae30\ubcf8\uac12: <code>${escapeHtml(meta.defaultValue)}</code></div>` : ''}
      </div>
    `;
  }

  // 5. Global variables
  if (meta.jsGlobals && meta.jsGlobals.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83c\udf10 \ucc38\uc870\ud558\ub294 \uc804\uc5ed\ubcc0\uc218</div>
        <div class="var-popup-globals">
          ${meta.jsGlobals.map(g => `
            <span class="var-popup-global-tag var-popup-copyable" data-copy="console.log(window.${g})">
              ${g} \ud83d\udccb
            </span>
          `).join('')}
        </div>
        <div class="var-popup-code-hint">
          \ucf58\uc194\uc5d0\uc11c \ud655\uc778: <code class="var-popup-copyable" data-copy="${meta.jsGlobals.map(g => `console.log('${g}:', window.${g});`).join(' ')}">
            ${meta.jsGlobals.map(g => `window.${g}`).join(', ')} \ud83d\udccb
          </code>
        </div>
      </div>
    `;
  }

  // 6. Cookie info
  if (meta.cookieName) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83c\udf6a \ucfe0\ud0a4 \uc815\ubcf4</div>
        <div class="var-popup-info-row">
          <span class="var-popup-label">\ucfe0\ud0a4\uba85:</span>
          <span class="var-popup-value">${meta.cookieName}</span>
        </div>
        <div class="var-popup-code-hint">
          \ucf58\uc194\uc5d0\uc11c \ud655\uc778: <code class="var-popup-copyable" data-copy="document.cookie.match(/${meta.cookieName}=([^;]+)/)?.[1]">
            document.cookie.match(/${meta.cookieName}=([^;]+)/)?.[1] \ud83d\udccb
          </code>
        </div>
      </div>
    `;
  }

  // 7. Used in Tags
  if (nodeData.usedInTags && nodeData.usedInTags.length > 0) {
    content += `
      <div class="var-popup-section">
        <div class="var-popup-section-title">\ud83c\udff7\ufe0f \uc0ac\uc6a9\ub418\ub294 \ud0dc\uadf8 (${nodeData.usedInTags.length}\uac1c)</div>
        <div class="var-popup-tags-list">
          ${nodeData.usedInTags.map(tag => `
            <div class="var-popup-tag-item ${tag.indirect ? 'indirect' : ''}">
              <span class="var-popup-tag-name">${escapeHtml(tag.tagName)}</span>
              ${tag.eventName ? `<span class="var-popup-tag-event">${escapeHtml(tag.eventName)}</span>` : ''}
              ${tag.indirect ? '<span class="var-popup-tag-indirect">(\uac04\uc811 \ucc38\uc870)</span>' : ''}
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  body.innerHTML = content;

  // Add click listeners for copyable elements
  body.querySelectorAll('.var-popup-copyable').forEach(el => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const text = el.dataset.copy;
      const success = await copyToClipboard(text);
      if (success) {
        el.classList.add('copied');
        setTimeout(() => el.classList.remove('copied'), 1500);
        showToast('\ubcf5\uc0ac\ub418\uc5c8\uc2b5\ub2c8\ub2e4', 'success');
      } else {
        showToast('\ubcf5\uc0ac \uc2e4\ud328', 'error');
      }
    });
  });

  modal.classList.add('visible');
}

/**
 * Generate development guide text for copying
 */
export function generateDevGuide(nodeData) {
  const meta = nodeData.meta || {};
  let guide = `===== GTM \ubcc0\uc218 \ud655\uc778 \uac00\uc774\ub4dc =====\n\n`;
  guide += `\ubcc0\uc218\uba85: {{${nodeData.name}}}\n`;
  guide += `\ud0c0\uc785: ${nodeData.typeLabel}\n`;
  guide += `\uc124\uba85: ${nodeData.description}\n\n`;

  if (meta.dataLayerKey) {
    guide += `[DataLayer \ud655\uc778]\n`;
    guide += `1. \ucf58\uc194\uc5d0\uc11c \ub2e4\uc74c \uba85\ub839\uc5b4 \uc2e4\ud589:\n`;
    guide += `   dataLayer.find(d => d.${meta.dataLayerKey})?.${meta.dataLayerKey}\n\n`;
    guide += `2. dataLayer\uc5d0 \uc62c\ubc14\ub978 \uac12 \uc804\ub2ec \ud544\uc694:\n`;
    guide += `   dataLayer.push({${meta.dataLayerKey}: '\uc62c\ubc14\ub978\uac12'});\n\n`;
  }

  if (meta.jsGlobals && meta.jsGlobals.length > 0) {
    guide += `[\uc804\uc5ed\ubcc0\uc218 \ud655\uc778]\n`;
    meta.jsGlobals.forEach(g => {
      guide += `   console.log('${g}:', window.${g});\n`;
    });
    guide += `\n`;
  }

  if (meta.fullCode) {
    guide += `[\uc804\uccb4 \ucf54\ub4dc]\n`;
    guide += `${meta.fullCode}\n\n`;
  }

  if (meta.mappings && meta.mappings.length > 0) {
    guide += `[\ub9e4\ud551 \ud14c\uc774\ube14]\n`;
    meta.mappings.forEach(m => {
      guide += `   "${m.pattern}" \u2192 "${m.output}"\n`;
    });
    if (meta.defaultValue) {
      guide += `   \uae30\ubcf8\uac12: "${meta.defaultValue}"\n`;
    }
    guide += `\n`;
  }

  if (nodeData.usedInTags && nodeData.usedInTags.length > 0) {
    guide += `[\uc0ac\uc6a9\ub418\ub294 \ud0dc\uadf8]\n`;
    nodeData.usedInTags.forEach(tag => {
      guide += `   - ${tag.tagName}${tag.eventName ? ` (${tag.eventName})` : ''}\n`;
    });
  }

  return guide;
}
