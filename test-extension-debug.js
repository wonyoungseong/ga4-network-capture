/**
 * Detailed debug test for GA4 Extension
 */

const { chromium } = require('playwright');
const path = require('path');

const EXTENSION_PATH = path.join(__dirname, 'src');

async function debugExtension() {
  console.log('=== GA4 Extension Debug Test ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
    slowMo: 300,
  });

  try {
    // Wait for service worker
    console.log('[1] Waiting for service worker...');
    let serviceWorker;
    const workers = context.serviceWorkers();

    if (workers.length === 0) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    } else {
      serviceWorker = workers[0];
    }

    console.log('Service worker URL:', serviceWorker.url());

    // Capture ALL console messages from service worker
    serviceWorker.on('console', msg => {
      console.log(`[SW] ${msg.type().toUpperCase()}: ${msg.text()}`);
    });

    // Open extension's service worker devtools to check for errors
    console.log('\n[2] Checking manifest and permissions...');

    // Create a test page
    const page = await context.newPage();

    // Check extension ID
    const extensionId = serviceWorker.url().split('/')[2];
    console.log('Extension ID:', extensionId);

    // Try to access chrome://extensions info (won't work in playwright but we can try)

    // Listen for ALL network requests
    console.log('\n[3] Monitoring all network requests...');
    page.on('request', request => {
      const url = request.url();
      if (url.includes('collect') || url.includes('analytics') || url.includes('gtm')) {
        console.log(`[Network] ${request.method()} ${url.substring(0, 100)}`);
      }
    });

    // Navigate to test page
    console.log('\n[4] Testing with Google...');
    await page.goto('https://www.google.com', { waitUntil: 'networkidle' });
    await page.waitForTimeout(2000);

    console.log('\n[5] Testing with a GA4-enabled site...');
    await page.goto('https://www.simoahava.com/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(5000);

    // Test: trigger a manual request to see if webRequest catches it
    console.log('\n[6] Sending test GA4 request manually...');
    await page.evaluate(() => {
      // Create a test GA4-like request
      const testUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST123&en=test_event';
      fetch(testUrl, { method: 'POST', mode: 'no-cors' }).catch(() => {});
    });
    await page.waitForTimeout(2000);

    // Check webRequest API status via service worker
    console.log('\n[7] Checking webRequest API availability...');
    try {
      const result = await serviceWorker.evaluate(() => {
        return {
          hasWebRequest: typeof chrome !== 'undefined' && typeof chrome.webRequest !== 'undefined',
          hasOnBeforeRequest: typeof chrome !== 'undefined' &&
                              typeof chrome.webRequest !== 'undefined' &&
                              typeof chrome.webRequest.onBeforeRequest !== 'undefined',
          runtimeId: chrome.runtime?.id || 'unknown'
        };
      });
      console.log('WebRequest API check:', result);
    } catch (e) {
      console.log('Could not evaluate service worker:', e.message);
    }

    console.log('\n[8] Keeping browser open for 20 seconds...');
    console.log('Check Service Worker console in chrome://extensions for errors');
    await page.waitForTimeout(20000);

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await context.close();
  }
}

debugExtension().catch(console.error);
