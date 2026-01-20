import { test, expect } from '@playwright/test';

/**
 * E2E Tests for GA4 Request Capture
 *
 * These tests verify GA4 capture logic including:
 * - Request pattern matching
 * - Parameter parsing
 * - Batched event handling
 *
 * Note: Tests that require actual Chrome extension loading are in
 * extension-load.spec.ts and marked as @manual
 */

test.describe('GA4 Request Capture Logic', () => {
  /**
   * Test that webRequest API URL patterns work correctly
   */
  test('WebRequest API URL pattern matching', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      // Test URLs that should be captured
      const shouldMatch = [
        'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST',
        'https://www.google-analytics.com/j/collect?v=2&tid=G-TEST',
        'https://analytics.google.com/g/collect?v=2&tid=G-TEST',
        'https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST',
        'https://region2.google-analytics.com/g/collect?v=2&tid=G-TEST',
      ];

      // Test URLs that should NOT be captured
      const shouldNotMatch = [
        'https://example.com/g/collect',
        'https://clarity.ms/collect',
        'https://transcend.io/g/collect',
        'https://doubleclick.net/g/collect',
        'https://www.google.com/analytics',
      ];

      const ga4Pattern = /google-analytics\.com\/(g|j)\/collect|analytics\.google\.com\/g\/collect/;
      const excludePattern = /clarity\.ms|transcend\.io|doubleclick\.net/;

      const matchResults = shouldMatch.map(url => ({
        url,
        matches: ga4Pattern.test(url) && !excludePattern.test(url),
      }));

      const nonMatchResults = shouldNotMatch.map(url => ({
        url,
        matches: ga4Pattern.test(url) && !excludePattern.test(url),
      }));

      return { matchResults, nonMatchResults };
    });

    // All URLs in shouldMatch should match
    result.matchResults.forEach(r => {
      expect(r.matches, `Expected ${r.url} to match GA4 pattern`).toBe(true);
    });

    // All URLs in shouldNotMatch should NOT match
    result.nonMatchResults.forEach(r => {
      expect(r.matches, `Expected ${r.url} to NOT match GA4 pattern`).toBe(false);
    });
  });

  /**
   * Test GA4 parameter extraction from URL
   */
  test('Extracts GA4 parameters correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-ABC123&gtm=45je&_p=12345&cid=1234.5678&ul=en-us&sr=1920x1080&uaa=x86&uab=64&_s=1&sid=1234567890&sct=1&seg=0&dl=https%3A%2F%2Fexample.com%2Fpage&dr=https%3A%2F%2Fgoogle.com&dt=Test%20Page&en=page_view&ep.page_type=home&epn.engagement_time=100';

      const url = new URL(mockUrl);
      const params = new URLSearchParams(url.search);

      // Standard parameters
      const standard = {
        version: params.get('v'),
        measurementId: params.get('tid'),
        clientId: params.get('cid'),
        language: params.get('ul'),
        screenResolution: params.get('sr'),
        sessionId: params.get('sid'),
        sessionCount: params.get('sct'),
        documentLocation: params.get('dl'),
        documentReferrer: params.get('dr'),
        documentTitle: params.get('dt'),
        eventName: params.get('en'),
      };

      // Event parameters (ep.X and epn.X)
      const eventParams: Record<string, { value: string; type: string }> = {};
      params.forEach((value, key) => {
        if (key.startsWith('ep.')) {
          eventParams[key.slice(3)] = { value, type: 'string' };
        } else if (key.startsWith('epn.')) {
          eventParams[key.slice(4)] = { value, type: 'number' };
        }
      });

      return { standard, eventParams };
    });

    expect(result.standard.version).toBe('2');
    expect(result.standard.measurementId).toBe('G-ABC123');
    expect(result.standard.clientId).toBe('1234.5678');
    expect(result.standard.eventName).toBe('page_view');
    expect(result.standard.documentTitle).toBe('Test Page');
    expect(result.eventParams.page_type).toEqual({ value: 'home', type: 'string' });
    expect(result.eventParams.engagement_time).toEqual({ value: '100', type: 'number' });
  });

  /**
   * Test batched event parsing (Omnibug-style)
   */
  test('Parses batched events correctly (Omnibug-style)', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      // Simulated batched POST body
      const postBody = `en=page_view&ep.page_type=home&epn.engagement_time=100
en=scroll&epn.percent_scrolled=25&ep.scroll_direction=down
en=scroll&epn.percent_scrolled=50&ep.scroll_direction=down
en=click&ep.element_class=btn-primary&ep.element_id=cta-1&epn.click_count=1`;

      interface ParsedEvent {
        index: number;
        eventName: string;
        stringParams: Record<string, string>;
        numberParams: Record<string, string>;
      }

      const events: ParsedEvent[] = [];
      const lines = postBody.split('\n').filter((line) => line.trim());

      lines.forEach((line, index) => {
        const params = new URLSearchParams(line);
        const event: ParsedEvent = {
          index,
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

      // Create Omnibug-style indexed output
      const omnibugStyle: Record<string, string> = {};
      events.forEach((event, i) => {
        omnibugStyle[`en[${i}]`] = event.eventName;

        Object.entries(event.stringParams).forEach(([key, value]) => {
          omnibugStyle[`ep[${i}].${key}`] = value;
        });

        Object.entries(event.numberParams).forEach(([key, value]) => {
          omnibugStyle[`epn[${i}].${key}`] = value;
        });
      });

      return {
        totalEvents: events.length,
        events,
        omnibugStyle,
        eventNames: events.map((e) => e.eventName),
      };
    });

    expect(result.totalEvents).toBe(4);
    expect(result.eventNames).toEqual(['page_view', 'scroll', 'scroll', 'click']);
    expect(result.omnibugStyle['en[0]']).toBe('page_view');
    expect(result.omnibugStyle['ep[0].page_type']).toBe('home');
    expect(result.omnibugStyle['en[3]']).toBe('click');
    expect(result.omnibugStyle['ep[3].element_id']).toBe('cta-1');
  });

  /**
   * Test user property parsing
   */
  test('Parses user properties correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=page_view&up.user_type=premium&up.subscription_plan=annual&upn.user_age=25&upn.account_value=1500';

      const params = new URLSearchParams(new URL(mockUrl).search);

      const userProperties: Record<string, { value: string; type: string }> = {};

      params.forEach((value, key) => {
        if (key.startsWith('up.')) {
          userProperties[key.slice(3)] = { value, type: 'string' };
        } else if (key.startsWith('upn.')) {
          userProperties[key.slice(4)] = { value, type: 'number' };
        }
      });

      return { userProperties, count: Object.keys(userProperties).length };
    });

    expect(result.count).toBe(4);
    expect(result.userProperties.user_type).toEqual({ value: 'premium', type: 'string' });
    expect(result.userProperties.subscription_plan).toEqual({ value: 'annual', type: 'string' });
    expect(result.userProperties.user_age).toEqual({ value: '25', type: 'number' });
    expect(result.userProperties.account_value).toEqual({ value: '1500', type: 'number' });
  });

  /**
   * Test e-commerce parameter parsing
   */
  test('Parses e-commerce parameters correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=purchase&pr1id=SKU123&pr1nm=Test%20Product&pr1br=TestBrand&pr1ca=Clothing&pr1va=Blue&pr1pr=29.99&pr1qt=2&pr2id=SKU456&pr2nm=Another%20Product&pr2pr=19.99&pr2qt=1';

      const params = new URLSearchParams(new URL(mockUrl).search);

      interface Product {
        id?: string;
        name?: string;
        brand?: string;
        category?: string;
        variant?: string;
        price?: string;
        quantity?: string;
      }

      const products: Product[] = [];
      const productPattern = /^pr(\d+)(id|nm|br|ca|va|pr|qt)$/;

      params.forEach((value, key) => {
        const match = key.match(productPattern);
        if (match) {
          const index = parseInt(match[1]) - 1;
          const field = match[2];

          if (!products[index]) {
            products[index] = {};
          }

          const fieldMap: Record<string, keyof Product> = {
            id: 'id',
            nm: 'name',
            br: 'brand',
            ca: 'category',
            va: 'variant',
            pr: 'price',
            qt: 'quantity',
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
    expect(result.products[0].id).toBe('SKU123');
    expect(result.products[0].name).toBe('Test Product');
    expect(result.products[0].brand).toBe('TestBrand');
    expect(result.products[0].category).toBe('Clothing');
    expect(result.products[0].variant).toBe('Blue');
    expect(result.products[0].price).toBe('29.99');
    expect(result.products[0].quantity).toBe('2');
    expect(result.products[1].id).toBe('SKU456');
  });

  /**
   * Test content group parsing
   */
  test('Parses content groups correctly', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      const mockUrl = 'https://www.google-analytics.com/g/collect?v=2&tid=G-TEST&en=page_view&cg1=Blog&cg2=Technology&cg3=AI%20Articles';

      const params = new URLSearchParams(new URL(mockUrl).search);

      const contentGroups: Record<string, string> = {};
      const cgPattern = /^cg(\d+)$/;

      params.forEach((value, key) => {
        const match = key.match(cgPattern);
        if (match) {
          contentGroups[`content_group_${match[1]}`] = value;
        }
      });

      return { contentGroups, count: Object.keys(contentGroups).length };
    });

    expect(result.count).toBe(3);
    expect(result.contentGroups.content_group_1).toBe('Blog');
    expect(result.contentGroups.content_group_2).toBe('Technology');
    expect(result.contentGroups.content_group_3).toBe('AI Articles');
  });

  /**
   * Test promotion parameter parsing
   */
  test('Parses promotion parameters correctly', async ({ page }) => {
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
            id: 'id',
            nm: 'name',
            cr: 'creative',
            sl: 'slot',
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
    expect(result.promotions[0].id).toBe('SUMMER2024');
    expect(result.promotions[0].name).toBe('Summer Sale');
    expect(result.promotions[0].creative).toBe('hero_banner');
    expect(result.promotions[0].slot).toBe('homepage');
  });
});
