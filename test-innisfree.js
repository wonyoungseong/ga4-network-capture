/**
 * Test GA4 Extension with innisfree.jp
 */

const { chromium } = require('playwright');
const path = require('path');

const EXTENSION_PATH = path.join(__dirname, 'src');

async function testInnisfree() {
  console.log('=== Testing GA4 Extension with innisfree.jp ===\n');

  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
    ],
  });

  try {
    // Wait for service worker
    console.log('[1] Waiting for service worker...');
    let serviceWorker = context.serviceWorkers()[0];
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    }
    console.log('Service worker ready');

    // Capture console
    serviceWorker.on('console', msg => {
      console.log(`[SW] ${msg.text()}`);
    });

    // Wake up service worker
    console.log('\n[2] Waking up service worker...');
    await serviceWorker.evaluate(() => console.log('Awakened'));
    await new Promise(r => setTimeout(r, 1000));

    // Open page
    const page = await context.newPage();

    // Monitor ALL network requests
    console.log('\n[3] Monitoring network requests...');
    const allRequests = [];
    page.on('request', request => {
      const url = request.url();
      // Log any analytics-related requests
      if (url.includes('analytics') ||
          url.includes('collect') ||
          url.includes('gtag') ||
          url.includes('gtm') ||
          url.includes('google')) {
        console.log(`[Network] ${request.method()} ${url.substring(0, 100)}`);
        allRequests.push({ method: request.method(), url });
      }
    });

    // Navigate to innisfree.jp
    console.log('\n[4] Navigating to https://www.innisfree.jp/ ...');
    await page.goto('https://www.innisfree.jp/', {
      waitUntil: 'networkidle',
      timeout: 60000
    });

    // Wait for more requests
    console.log('\n[5] Waiting for additional requests...');
    await new Promise(r => setTimeout(r, 5000));

    // Scroll to trigger more events
    console.log('\n[6] Scrolling page...');
    await page.evaluate(() => window.scrollBy(0, 500));
    await new Promise(r => setTimeout(r, 3000));

    // Summary
    console.log('\n=== Results ===');
    console.log('Total analytics-related requests:', allRequests.length);

    const ga4Requests = allRequests.filter(r =>
      r.url.includes('/g/collect') || r.url.includes('/j/collect')
    );
    console.log('GA4 collect requests:', ga4Requests.length);

    if (ga4Requests.length > 0) {
      console.log('\nGA4 Requests found:');
      ga4Requests.forEach((r, i) => {
        console.log(`  ${i + 1}. ${r.method} ${r.url.substring(0, 80)}...`);
      });
    } else {
      console.log('\n❌ No GA4 /g/collect or /j/collect requests found!');
      console.log('\nAll analytics requests:');
      allRequests.forEach((r, i) => {
        console.log(`  ${i + 1}. ${r.method} ${r.url.substring(0, 100)}`);
      });
    }

    console.log('\n[7] Keeping browser open for 20 seconds...');
    await new Promise(r => setTimeout(r, 20000));

  } catch (error) {
    console.error('Error:', error.message);
  } finally {
    await context.close();
  }
}

testInnisfree().catch(console.error);
