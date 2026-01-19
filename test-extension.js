/**
 * Playwright test script for GA4 Network Capture Extension
 */

const { chromium } = require('playwright');
const path = require('path');

const EXTENSION_PATH = path.join(__dirname, 'src');

async function testExtension() {
  console.log('=== GA4 Extension Test ===\n');
  console.log('Extension path:', EXTENSION_PATH);

  // Launch browser with extension
  const context = await chromium.launchPersistentContext('', {
    headless: false, // Extensions require headed mode
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--auto-open-devtools-for-tabs', // Auto-open DevTools
    ],
    // Slow down for visibility
    slowMo: 500,
  });

  try {
    // Get the extension's service worker
    let serviceWorker;
    const workers = context.serviceWorkers();
    console.log('\n[1] Checking service workers...');
    console.log('Initial workers:', workers.length);

    // Wait for service worker to be registered
    if (workers.length === 0) {
      console.log('Waiting for service worker...');
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    } else {
      serviceWorker = workers[0];
    }

    console.log('Service worker URL:', serviceWorker.url());

    // Listen for console messages from service worker
    serviceWorker.on('console', msg => {
      console.log(`[SW Console] ${msg.type()}: ${msg.text()}`);
    });

    // Check for errors in service worker
    const swErrors = [];
    context.on('weberror', error => {
      swErrors.push(error);
      console.error('[Web Error]', error.error().message);
    });

    // Open a page with GA4
    console.log('\n[2] Opening test page with GA4...');
    const page = await context.newPage();

    // Listen for network requests to GA4 endpoints
    const ga4Requests = [];
    page.on('request', request => {
      const url = request.url();
      if (url.includes('google-analytics.com') || url.includes('/g/collect') || url.includes('/j/collect')) {
        console.log('[GA4 Request Detected]', url.substring(0, 100) + '...');
        ga4Requests.push(url);
      }
    });

    // Listen for page console
    page.on('console', msg => {
      if (msg.text().includes('GA4') || msg.text().includes('analytics')) {
        console.log(`[Page Console] ${msg.text()}`);
      }
    });

    // Navigate to a site known to use GA4 (example: google store)
    // Using a well-known site with GA4
    await page.goto('https://www.google.com', { waitUntil: 'networkidle' });
    console.log('Page loaded:', page.url());

    // Wait a bit for GA4 requests to fire
    await page.waitForTimeout(3000);

    // Try another site with GA4
    console.log('\n[3] Trying analytics demo site...');
    await page.goto('https://www.simoahava.com/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(3000);

    // Check captured GA4 requests
    console.log('\n[4] Results:');
    console.log('GA4 requests captured by Playwright:', ga4Requests.length);
    ga4Requests.forEach((url, i) => {
      console.log(`  ${i + 1}. ${url.substring(0, 80)}...`);
    });

    // Try to evaluate service worker state
    console.log('\n[5] Service Worker State Check...');
    try {
      // Get all service workers again
      const allWorkers = context.serviceWorkers();
      console.log('Active service workers:', allWorkers.length);
      allWorkers.forEach((sw, i) => {
        console.log(`  ${i + 1}. ${sw.url()}`);
      });
    } catch (e) {
      console.log('Could not check service workers:', e.message);
    }

    // Report errors
    if (swErrors.length > 0) {
      console.log('\n[6] Errors found:');
      swErrors.forEach((err, i) => {
        console.log(`  ${i + 1}. ${err.error().message}`);
      });
    } else {
      console.log('\n[6] No errors detected');
    }

    // Keep browser open for manual inspection
    console.log('\n=== Test Complete ===');
    console.log('Browser will stay open for 30 seconds for manual inspection...');
    console.log('Check the DevTools -> GA4 Capture panel manually.');
    await page.waitForTimeout(30000);

  } catch (error) {
    console.error('Test error:', error);
  } finally {
    await context.close();
  }
}

testExtension().catch(console.error);
