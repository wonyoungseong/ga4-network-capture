/**
 * DevTools entry point - creates the GA4 Capture panel
 */
chrome.devtools.panels.create(
  'GA4 Capture',
  null,
  '../panel/panel.html',
  (panel) => {
    console.log('[GA4 Capture] Panel created');
  }
);
