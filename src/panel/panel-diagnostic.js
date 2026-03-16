// Module error diagnostic: catches errors before panel.js loads
window.addEventListener('error', function(e) {
  console.error('[GA4 Debug] Script error:', e.message, e.filename, e.lineno, e.colno);
});
window.addEventListener('unhandledrejection', function(e) {
  console.error('[GA4 Debug] Unhandled rejection:', e.reason);
});

// Fallback: detect if module failed to load
setTimeout(function() {
  if (!window.GA4Capture) {
    console.error('[GA4 Debug] CRITICAL: panel.js module failed to load! window.GA4Capture is not set.');
    console.error('[GA4 Debug] Check DevTools-of-DevTools console (Ctrl+Shift+J) for module import errors.');
  } else {
    console.log('[GA4 Debug] panel.js module loaded successfully.');
  }
}, 2000);
