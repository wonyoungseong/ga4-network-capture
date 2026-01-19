/**
 * Final test for GA4 Extension - with service worker wake-up
 */

const { chromium } = require('playwright');
const path = require('path');

const EXTENSION_PATH = path.join(__dirname, 'src');

async function testExtension() {
  console.log('=== GA4 Extension Final Test ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  try {
    // Step 1: Wait for and wake up service worker
    console.log('[1] Waiting for service worker...');
    let serviceWorker = context.serviceWorkers()[0];

    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    }

    console.log('Service worker URL:', serviceWorker.url());

    // Capture ALL console messages
    const swLogs = [];
    serviceWorker.on('console', msg => {
      const text = `[SW ${msg.type()}] ${msg.text()}`;
      swLogs.push(text);
      console.log(text);
    });

    // Step 2: Force service worker to wake up by evaluating code
    console.log('\n[2] Waking up service worker...');
    try {
      await serviceWorker.evaluate(() => {
        console.log('[GA4 Capture] Service worker awakened by test');
        return true;
      });
    } catch (e) {
      console.log('Could not evaluate on service worker:', e.message);
    }

    // Wait a bit for initialization
    await new Promise(r => setTimeout(r, 1000));

    // Step 3: Open a new page
    console.log('\n[3] Opening new page...');
    const page = await context.newPage();

    // Track GA4 requests
    const ga4Requests = [];
    page.on('request', request => {
      const url = request.url();
      if (url.includes('/g/collect') || url.includes('/j/collect')) {
        console.log(`[Network] ${request.method()} ${url.substring(0, 80)}...`);
        ga4Requests.push(url);
      }
    });

    // Step 4: Navigate to a blank page first
    console.log('\n[4] Navigating to blank page...');
    await page.goto('about:blank');
    await new Promise(r => setTimeout(r, 500));

    // Step 5: Navigate to GA4 site
    console.log('\n[5] Navigating to GA4-enabled site...');
    await page.goto('https://www.simoahava.com/', { waitUntil: 'networkidle' });
    await new Promise(r => setTimeout(r, 3000));

    // Step 6: Send manual test request
    console.log('\n[6] Sending manual GA4 request...');
    await page.evaluate(() => {
      fetch('https://www.google-analytics.com/g/collect?v=2&tid=G-TEST123&en=test_event', {
        method: 'POST',
        mode: 'no-cors'
      }).catch(() => {});
    });
    await new Promise(r => setTimeout(r, 2000));

    // Step 7: Check results
    console.log('\n[7] Results:');
    console.log('GA4 requests seen by Playwright:', ga4Requests.length);

    console.log('\n[8] Service Worker Logs:');
    swLogs.forEach(log => console.log('  ', log));

    // Check if any "Captured" logs exist
    const capturedLogs = swLogs.filter(l => l.includes('Captured'));
    console.log('\n[9] Captured requests by extension:', capturedLogs.length);

    if (capturedLogs.length > 0) {
      console.log('\n✅ SUCCESS: Extension is capturing GA4 requests!');
      capturedLogs.forEach(log => console.log('  ', log));
    } else {
      console.log('\n❌ ISSUE: No GA4 requests captured by extension');
      console.log('\nPossible reasons:');
      console.log('1. Service Worker timing issue in Playwright');
      console.log('2. Please test manually in Chrome:');
      console.log('   a. Go to chrome://extensions');
      console.log('   b. Load the extension from src/ folder');
      console.log('   c. Open DevTools (F12) on a GA4 site');
      console.log('   d. Navigate to "GA4 Capture" panel');
    }

    // Keep browser open for inspection
    console.log('\n[10] Browser staying open for 15 seconds...');
    await new Promise(r => setTimeout(r, 15000));

  } catch (error) {
    console.error('Test error:', error);
  } finally {
    await context.close();
  }
}

testExtension().catch(console.error);
