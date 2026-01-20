import { BrowserContext, Page, chromium } from '@playwright/test';
import path from 'path';

/**
 * Extension testing utilities
 */

const EXTENSION_PATH = path.resolve(__dirname, '../../src');

/**
 * Create a browser context with the extension loaded
 */
export async function createExtensionContext(): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
      '--disable-setuid-sandbox',
    ],
  });

  return context;
}

/**
 * Wait for the service worker to be active
 */
export async function waitForServiceWorker(context: BrowserContext): Promise<void> {
  // Wait for service worker to be registered
  const serviceWorker = context.serviceWorkers()[0];
  if (!serviceWorker) {
    await context.waitForEvent('serviceworker');
  }
}

/**
 * Get the extension ID from the loaded extension
 */
export async function getExtensionId(context: BrowserContext): Promise<string | null> {
  const serviceWorkers = context.serviceWorkers();
  for (const sw of serviceWorkers) {
    const url = sw.url();
    const match = url.match(/chrome-extension:\/\/([^/]+)/);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/**
 * Navigate to a test page with GA4 tracking
 * Uses Google Store as a known GA4 site
 */
export async function navigateToGA4Site(page: Page): Promise<void> {
  // Google Store has GA4 tracking
  await page.goto('https://store.google.com', { waitUntil: 'domcontentloaded' });
}

/**
 * Wait for GA4 network requests
 */
export async function waitForGA4Request(page: Page, timeout = 10000): Promise<string | null> {
  const ga4Pattern = /google-analytics\.com\/g\/collect|analytics\.google\.com\/g\/collect/;

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeout);

    page.on('request', (request) => {
      if (ga4Pattern.test(request.url())) {
        clearTimeout(timer);
        resolve(request.url());
      }
    });
  });
}

/**
 * Create a mock GA4 request URL for testing
 */
export function createMockGA4RequestUrl(params: Record<string, string> = {}): string {
  const baseUrl = 'https://www.google-analytics.com/g/collect';
  const defaultParams = {
    v: '2',
    tid: 'G-TESTID123',
    gtm: '45He',
    _p: '123456789',
    cid: '1234567890.1234567890',
    ul: 'en-us',
    sr: '1920x1080',
    _s: '1',
    sid: '1234567890',
    sct: '1',
    seg: '0',
    dl: 'https://example.com/page',
    dt: 'Test Page',
    en: 'page_view',
    ...params,
  };

  const queryString = Object.entries(defaultParams)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');

  return `${baseUrl}?${queryString}`;
}

/**
 * Create a mock GA4 request body (POST format)
 */
export function createMockGA4PostBody(events: Array<Record<string, string>>): string {
  return events
    .map((event) =>
      Object.entries(event)
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
        .join('&')
    )
    .join('\n');
}
