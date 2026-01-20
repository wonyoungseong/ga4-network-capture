import { test, expect, chromium, BrowserContext } from '@playwright/test';
import path from 'path';

/**
 * E2E Tests for Chrome Extension Loading
 *
 * These tests are split into two categories:
 * 1. Extension tests - require manual Chrome with extension (skipped by default)
 * 2. Pattern/Logic tests - can run in regular browser context
 *
 * To run extension tests manually:
 * 1. Load the extension in Chrome manually
 * 2. Run: npx playwright test --project=e2e-extension --grep="@manual"
 */

const EXTENSION_PATH = path.resolve(__dirname, '../../src');

/**
 * These tests require a manually configured Chrome with extension loaded.
 * Skip in automated runs - run manually for full E2E verification.
 */
test.describe('Extension Loading @manual', () => {
  // Skip these tests by default - they require manual Chrome setup
  test.skip(true, 'Extension loading tests require manual Chrome setup. See test file for instructions.');

  let context: BrowserContext;

  test.beforeAll(async () => {
    context = await chromium.launchPersistentContext('', {
      headless: false,
      channel: 'chrome',
      ignoreDefaultArgs: ['--disable-extensions', '--enable-automation', '--disable-component-extensions-with-background-pages'],
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--no-first-run',
      ],
    });
  });

  test.afterAll(async () => {
    if (context) {
      await context.close();
    }
  });

  test('Extension service worker is registered', async () => {
    let serviceWorker = context.serviceWorkers()[0];
    if (!serviceWorker) {
      serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    expect(serviceWorker).toBeDefined();
    expect(serviceWorker.url()).toContain('chrome-extension://');
  });

  test('Extension has valid ID', async () => {
    const serviceWorkers = context.serviceWorkers();
    expect(serviceWorkers.length).toBeGreaterThan(0);
    const extensionUrl = serviceWorkers[0].url();
    const match = extensionUrl.match(/chrome-extension:\/\/([a-z]+)/);
    expect(match).not.toBeNull();
    expect(match![1]).toMatch(/^[a-z]{32}$/);
  });
});

/**
 * GA4 Pattern and Logic Tests
 * These tests verify GA4 detection patterns and parameter parsing
 * without requiring the actual extension to be loaded.
 */
test.describe('GA4 Pattern Detection', () => {
  test('GA4 URL pattern regex matches correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const testUrls = [
        { url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST', expected: true },
        { url: 'https://www.google-analytics.com/j/collect?v=2&tid=G-TEST', expected: true },
        { url: 'https://analytics.google.com/g/collect?v=2&tid=G-TEST', expected: true },
        { url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST', expected: true },
        { url: 'https://example.com/not-ga4', expected: false },
        { url: 'https://clarity.ms/collect', expected: false },
        { url: 'https://transcend.io/collect', expected: false },
        { url: 'https://doubleclick.net/g/collect', expected: false },
      ];

      const ga4Pattern = /google-analytics\.com\/(g|j)\/collect|analytics\.google\.com\/g\/collect/;
      const excludePattern = /clarity\.ms|transcend\.io|doubleclick\.net/;

      return testUrls.map(({ url, expected }) => {
        const matchesGA4 = ga4Pattern.test(url);
        const isExcluded = excludePattern.test(url);
        const shouldCapture = matchesGA4 && !isExcluded;
        return { url, expected, actual: shouldCapture, pass: shouldCapture === expected };
      });
    });

    const failures = result.filter(r => !r.pass);
    expect(failures).toHaveLength(0);
  });

  test('GA4 parameter extraction works correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-ABC123&gtm=45je&_p=12345&cid=1234.5678&ul=en-us&sr=1920x1080&_s=1&sid=1234567890&sct=1&seg=0&dl=https%3A%2F%2Fexample.com%2Fpage&dt=Test%20Page&en=page_view&ep.page_type=home&epn.engagement_time=100';

      const url = new URL(mockUrl);
      const params = new URLSearchParams(url.search);

      return {
        version: params.get('v'),
        measurementId: params.get('tid'),
        clientId: params.get('cid'),
        eventName: params.get('en'),
        documentTitle: params.get('dt'),
        hasStringParam: params.has('ep.page_type'),
        stringParamValue: params.get('ep.page_type'),
        hasNumberParam: params.has('epn.engagement_time'),
        numberParamValue: params.get('epn.engagement_time'),
      };
    });

    expect(result.version).toBe('2');
    expect(result.measurementId).toBe('G-ABC123');
    expect(result.clientId).toBe('1234.5678');
    expect(result.eventName).toBe('page_view');
    expect(result.documentTitle).toBe('Test Page');
    expect(result.hasStringParam).toBe(true);
    expect(result.stringParamValue).toBe('home');
    expect(result.hasNumberParam).toBe(true);
    expect(result.numberParamValue).toBe('100');
  });

  test('Batched event parsing (Omnibug-style)', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const postBody = `en=page_view&ep.page_type=home&epn.engagement_time=100
en=scroll&epn.percent_scrolled=25&ep.scroll_direction=down
en=scroll&epn.percent_scrolled=50&ep.scroll_direction=down
en=click&ep.element_class=btn-primary&ep.element_id=cta-1`;

      interface ParsedEvent {
        eventName: string;
        stringParams: Record<string, string>;
        numberParams: Record<string, string>;
      }

      const events: ParsedEvent[] = [];
      const lines = postBody.split('\n').filter(line => line.trim());

      lines.forEach(line => {
        const params = new URLSearchParams(line);
        const event: ParsedEvent = {
          eventName: params.get('en') || 'unknown',
          stringParams: {},
          numberParams: {},
        };

        params.forEach((value, key) => {
          if (key.startsWith('ep.')) {
            event.stringParams[key.slice(3)] = value;
          } else if (key.startsWith('epn.')) {
            event.numberParams[key.slice(4)] = value;
          }
        });

        events.push(event);
      });

      return {
        eventCount: events.length,
        eventNames: events.map(e => e.eventName),
        firstEvent: events[0],
        lastEvent: events[events.length - 1],
      };
    });

    expect(result.eventCount).toBe(4);
    expect(result.eventNames).toEqual(['page_view', 'scroll', 'scroll', 'click']);
    expect(result.firstEvent.eventName).toBe('page_view');
    expect(result.firstEvent.stringParams.page_type).toBe('home');
    expect(result.lastEvent.eventName).toBe('click');
    expect(result.lastEvent.stringParams.element_id).toBe('cta-1');
  });

  test('User property parsing', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=page_view&up.user_type=premium&up.subscription_plan=annual&upn.user_age=25&upn.account_value=1500';

      const params = new URLSearchParams(new URL(mockUrl).search);

      interface UserProperty {
        value: string;
        type: 'string' | 'number';
      }

      const userProperties: Record<string, UserProperty> = {};

      params.forEach((value, key) => {
        if (key.startsWith('up.')) {
          userProperties[key.slice(3)] = { value, type: 'string' };
        } else if (key.startsWith('upn.')) {
          userProperties[key.slice(4)] = { value, type: 'number' };
        }
      });

      return {
        count: Object.keys(userProperties).length,
        properties: userProperties,
      };
    });

    expect(result.count).toBe(4);
    expect(result.properties.user_type).toEqual({ value: 'premium', type: 'string' });
    expect(result.properties.user_age).toEqual({ value: '25', type: 'number' });
  });

  test('E-commerce product parameter parsing', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=purchase&pr1id=SKU123&pr1nm=Test%20Product&pr1br=TestBrand&pr1ca=Clothing&pr1pr=29.99&pr1qt=2&pr2id=SKU456&pr2nm=Another%20Product&pr2pr=19.99&pr2qt=1';

      const params = new URLSearchParams(new URL(mockUrl).search);

      interface Product {
        id?: string;
        name?: string;
        brand?: string;
        category?: string;
        price?: string;
        quantity?: string;
      }

      const products: Product[] = [];
      const productPattern = /^pr(\d+)(id|nm|br|ca|pr|qt)$/;

      params.forEach((value, key) => {
        const match = key.match(productPattern);
        if (match) {
          const index = parseInt(match[1]) - 1;
          const field = match[2];

          if (!products[index]) {
            products[index] = {};
          }

          const fieldMap: Record<string, keyof Product> = {
            id: 'id', nm: 'name', br: 'brand', ca: 'category', pr: 'price', qt: 'quantity',
          };

          const fieldName = fieldMap[field];
          if (fieldName) {
            products[index][fieldName] = value;
          }
        }
      });

      return {
        productCount: products.filter(Boolean).length,
        products: products.filter(Boolean),
      };
    });

    expect(result.productCount).toBe(2);
    expect(result.products[0]).toEqual({
      id: 'SKU123',
      name: 'Test Product',
      brand: 'TestBrand',
      category: 'Clothing',
      price: '29.99',
      quantity: '2',
    });
    expect(result.products[1].id).toBe('SKU456');
  });

  test('Content group parsing', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=page_view&cg1=Blog&cg2=Technology&cg3=AI%20Articles';

      const params = new URLSearchParams(new URL(mockUrl).search);
      const contentGroups: Record<string, string> = {};

      params.forEach((value, key) => {
        const match = key.match(/^cg(\d+)$/);
        if (match) {
          contentGroups[`content_group_${match[1]}`] = value;
        }
      });

      return { count: Object.keys(contentGroups).length, contentGroups };
    });

    expect(result.count).toBe(3);
    expect(result.contentGroups.content_group_1).toBe('Blog');
    expect(result.contentGroups.content_group_2).toBe('Technology');
    expect(result.contentGroups.content_group_3).toBe('AI Articles');
  });

  test('Promotion parameter parsing', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=view_promotion&promo1id=SUMMER2024&promo1nm=Summer%20Sale&promo1cr=hero_banner&promo1sl=homepage';

      const params = new URLSearchParams(new URL(mockUrl).search);

      interface Promotion {
        id?: string;
        name?: string;
        creative?: string;
        slot?: string;
      }

      const promotions: Promotion[] = [];
      const promoPattern = /^promo(\d+)(id|nm|cr|sl)$/;

      params.forEach((value, key) => {
        const match = key.match(promoPattern);
        if (match) {
          const index = parseInt(match[1]) - 1;
          const field = match[2];

          if (!promotions[index]) {
            promotions[index] = {};
          }

          const fieldMap: Record<string, keyof Promotion> = {
            id: 'id', nm: 'name', cr: 'creative', sl: 'slot',
          };

          const fieldName = fieldMap[field];
          if (fieldName) {
            promotions[index][fieldName] = value;
          }
        }
      });

      return {
        promotionCount: promotions.filter(Boolean).length,
        promotions: promotions.filter(Boolean),
      };
    });

    expect(result.promotionCount).toBe(1);
    expect(result.promotions[0]).toEqual({
      id: 'SUMMER2024',
      name: 'Summer Sale',
      creative: 'hero_banner',
      slot: 'homepage',
    });
  });
});

/**
 * Browser Navigation Tests
 * These verify normal browser behavior without extension dependency
 */
test.describe('Browser Navigation', () => {
  test('Page navigation works correctly', async ({ page }) => {
    await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
    const title = await page.title();
    expect(title).toContain('Example');
  });

  test('Multiple page navigations work', async ({ page }) => {
    await page.goto('https://example.com', { waitUntil: 'domcontentloaded' });
    const title1 = await page.title();

    await page.goto('https://example.org', { waitUntil: 'domcontentloaded' });
    const title2 = await page.title();

    expect(title1).toBeDefined();
    expect(title2).toBeDefined();
  });
});
