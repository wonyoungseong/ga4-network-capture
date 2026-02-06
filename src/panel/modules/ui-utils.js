/**
 * UI Utilities Module
 * Pure utility functions: toast, confirm dialog, clipboard, escapeHtml, truncateUrl
 */

// DOM references injected via init
let _elements = {};

/**
 * Initialize UI utilities with required DOM elements
 * @param {Object} deps - { toastContainer, confirmDialogModal, confirmDialogTitle, confirmDialogMessage, confirmDialogOk, confirmDialogCancel }
 */
export function initUIUtils(deps) {
  _elements = deps;
}

/**
 * Show toast notification
 */
export function showToast(message, type = 'info') {
  if (!_elements.toastContainer) {
    console.log(`[Toast ${type}] ${message}`);
    return;
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;

  _elements.toastContainer.appendChild(toast);

  // Trigger animation
  setTimeout(() => toast.classList.add('show'), 10);

  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

/**
 * Show custom confirm dialog (replaces native confirm() which doesn't work in DevTools panels)
 * Returns a Promise that resolves to true (confirm) or false (cancel)
 */
export function showConfirmDialog(title, messageHTML, okText = '\ud655\uc778', cancelText = '\ucde8\uc18c') {
  return new Promise((resolve) => {
    if (!_elements.confirmDialogModal) {
      resolve(confirm(title));
      return;
    }

    _elements.confirmDialogTitle.textContent = title;
    _elements.confirmDialogMessage.innerHTML = messageHTML;
    _elements.confirmDialogOk.textContent = okText;
    _elements.confirmDialogCancel.textContent = cancelText;

    const cleanup = () => {
      _elements.confirmDialogModal.classList.remove('visible');
      _elements.confirmDialogOk.removeEventListener('click', onOk);
      _elements.confirmDialogCancel.removeEventListener('click', onCancel);
    };

    const onOk = () => { cleanup(); resolve(true); };
    const onCancel = () => { cleanup(); resolve(false); };

    _elements.confirmDialogOk.addEventListener('click', onOk);
    _elements.confirmDialogCancel.addEventListener('click', onCancel);

    _elements.confirmDialogModal.classList.add('visible');
  });
}

/**
 * Copy text to clipboard with fallback for DevTools panel
 * DevTools panels block all clipboard APIs due to permissions policy
 * Shows a modal with selectable text for manual Ctrl+C
 */
export async function copyToClipboard(text) {
  showCopyModal(text);
  return true;
}

/**
 * Show modal with selectable text for manual copying (Ctrl+C)
 */
export function showCopyModal(text) {
  const existing = document.getElementById('copy-helper-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'copy-helper-modal';
  modal.className = 'modal visible';
  modal.innerHTML = `
    <div class="modal-content" style="max-width: 600px;">
      <div class="modal-header">
        <span>\ud83d\udccb \ubcf5\uc0ac\ud558\uae30 (Ctrl+C)</span>
        <button class="btn-close" id="copy-modal-close">&times;</button>
      </div>
      <div class="modal-body">
        <p style="margin-bottom: 10px; color: #9cdcfe; font-size: 12px;">
          \uc544\ub798 \ud14d\uc2a4\ud2b8\uac00 \uc120\ud0dd\ub418\uc5b4 \uc788\uc2b5\ub2c8\ub2e4. <strong>Ctrl+C</strong> (Mac: Cmd+C)\ub97c \ub20c\ub7ec \ubcf5\uc0ac\ud558\uc138\uc694.
        </p>
        <textarea id="copy-modal-text" readonly style="
          width: 100%;
          height: 200px;
          padding: 10px;
          background: #1e1e1e;
          color: #d4d4d4;
          border: 1px solid #3c3c3c;
          border-radius: 4px;
          font-family: 'Consolas', 'Monaco', monospace;
          font-size: 11px;
          resize: vertical;
        ">${escapeHtml(text)}</textarea>
      </div>
      <div class="modal-footer">
        <button id="copy-modal-done" class="btn btn-primary">\uc644\ub8cc</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const textarea = document.getElementById('copy-modal-text');
  textarea.focus();
  textarea.select();

  const closeModal = () => modal.remove();
  document.getElementById('copy-modal-close').addEventListener('click', closeModal);
  document.getElementById('copy-modal-done').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
}

/**
 * Escape HTML special characters
 */
export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Truncate URL for display
 */
export function truncateUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const path = parsed.pathname + (parsed.search ? '...' : '');
    return path.length > 40 ? path.substring(0, 40) + '...' : path;
  } catch {
    return url.length > 40 ? url.substring(0, 40) + '...' : url;
  }
}
