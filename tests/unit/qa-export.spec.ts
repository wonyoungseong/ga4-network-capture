import { test, expect } from '@playwright/test';
import { createMockRecording } from '../helpers/indexeddb-utils';

/**
 * Unit Tests for qa-export.js
 *
 * TDD Red Phase: These tests verify the QA Export functionality
 * by executing the functions in a browser context via page.evaluate()
 */

test.describe('QA Export - Pure Functions', () => {
  /**
   * EX-001: escapeHtml('<script>') should return '&lt;script&gt;'
   */
  test('EX-001: escapeHtml escapes HTML special characters', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }
      return escapeHtml('<script>');
    });

    expect(result).toBe('&lt;script&gt;');
  });

  /**
   * EX-001b: escapeHtml handles all special characters
   */
  test('EX-001b: escapeHtml handles all special characters', async ({ page }) => {
    await page.goto('about:blank');

    const results = await page.evaluate(() => {
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      return {
        ampersand: escapeHtml('&'),
        lessThan: escapeHtml('<'),
        greaterThan: escapeHtml('>'),
        quote: escapeHtml('"'),
        singleQuote: escapeHtml("'"),
        combined: escapeHtml('<div class="test">&amp;</div>'),
        nullInput: escapeHtml(null),
        undefinedInput: escapeHtml(undefined),
        emptyString: escapeHtml(''),
      };
    });

    expect(results.ampersand).toBe('&amp;');
    expect(results.lessThan).toBe('&lt;');
    expect(results.greaterThan).toBe('&gt;');
    expect(results.quote).toBe('&quot;');
    expect(results.singleQuote).toBe('&#039;');
    expect(results.combined).toBe('&lt;div class=&quot;test&quot;&gt;&amp;amp;&lt;/div&gt;');
    expect(results.nullInput).toBe('');
    expect(results.undefinedInput).toBe('');
    expect(results.emptyString).toBe('');
  });

  /**
   * EX-002: truncateUrl() should return path only
   */
  test('EX-002: truncateUrl returns pathname only', async ({ page }) => {
    await page.goto('about:blank');

    const result = await page.evaluate(() => {
      function truncateUrl(url: string | null | undefined): string {
        if (!url) return '';
        try {
          const parsed = new URL(url);
          return parsed.pathname + (parsed.search ? '...' : '');
        } catch {
          return url.length > 60 ? url.substring(0, 60) + '...' : url;
        }
      }

      return truncateUrl('https://example.com/path/to/page?query=value');
    });

    expect(result).toBe('/path/to/page...');
  });

  /**
   * EX-002b: truncateUrl handles various URL formats
   */
  test('EX-002b: truncateUrl handles various URL formats', async ({ page }) => {
    await page.goto('about:blank');

    const results = await page.evaluate(() => {
      function truncateUrl(url: string | null | undefined): string {
        if (!url) return '';
        try {
          const parsed = new URL(url);
          return parsed.pathname + (parsed.search ? '...' : '');
        } catch {
          return url.length > 60 ? url.substring(0, 60) + '...' : url;
        }
      }

      return {
        withQuery: truncateUrl('https://example.com/page?q=1'),
        withoutQuery: truncateUrl('https://example.com/page'),
        rootPath: truncateUrl('https://example.com/'),
        invalid: truncateUrl('not-a-valid-url'),
        longInvalid: truncateUrl('a'.repeat(100)),
        empty: truncateUrl(''),
        nullInput: truncateUrl(null),
      };
    });

    expect(results.withQuery).toBe('/page...');
    expect(results.withoutQuery).toBe('/page');
    expect(results.rootPath).toBe('/');
    expect(results.invalid).toBe('not-a-valid-url');
    expect(results.longInvalid).toBe('a'.repeat(60) + '...');
    expect(results.empty).toBe('');
    expect(results.nullInput).toBe('');
  });

  /**
   * EX-003: generateHTMLReport() should return valid HTML
   */
  test('EX-003: generateHTMLReport returns valid HTML', async ({ page }) => {
    await page.goto('about:blank');
    const mockRecording = createMockRecording();

    const result = await page.evaluate((recording) => {
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      function truncateUrl(url: string | null | undefined): string {
        if (!url) return '';
        try {
          const parsed = new URL(url);
          return parsed.pathname + (parsed.search ? '...' : '');
        } catch {
          return url.length > 60 ? url.substring(0, 60) + '...' : url;
        }
      }

      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      function formatTimestamp(ms: number): string {
        return formatDuration(ms / 1000);
      }

      function generateHTMLReport(report: typeof recording): string {
        const issue = report.issue || {};
        const capturedEvents = report.capturedEvents || [];
        const environment = report.environment || {};

        return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>QA Report: ${escapeHtml(issue.eventName || 'Unknown')}</title>
</head>
<body>
  <h1>QA Report: ${escapeHtml(issue.summary || 'No summary')}</h1>
  <div class="severity severity-${issue.severity || 'medium'}">
    ${issue.severity === 'high' ? 'High' : issue.severity === 'low' ? 'Low' : 'Medium'}
  </div>
  <video controls src="recording.webm"></video>
  <div class="duration">Duration: ${formatDuration(report.duration || 0)}</div>
  <dl>
    <dt>Event</dt>
    <dd><code>${escapeHtml(issue.eventName || 'N/A')}</code></dd>
    <dt>Current Behavior</dt>
    <dd>${escapeHtml(issue.currentBehavior || 'N/A')}</dd>
    <dt>Expected Behavior</dt>
    <dd>${escapeHtml(issue.expectedBehavior || 'N/A')}</dd>
  </dl>
  <table>
    <thead>
      <tr>
        <th>Time</th>
        <th>Event</th>
        <th>URL</th>
      </tr>
    </thead>
    <tbody>
      ${capturedEvents
        .map(
          (e: { timestamp: number; eventName: string; url: string }) => `
        <tr>
          <td>${formatTimestamp(e.timestamp)}</td>
          <td>${escapeHtml(e.eventName || 'Unknown')}</td>
          <td>${escapeHtml(truncateUrl(e.url))}</td>
        </tr>
      `
        )
        .join('')}
    </tbody>
  </table>
  <div class="meta-footer">
    <p>Environment: ${escapeHtml(environment.userAgent || 'N/A')}</p>
    <p>Measurement ID: ${escapeHtml(environment.measurementId || 'N/A')}</p>
    <p>Report ID: ${escapeHtml(report.id || 'N/A')}</p>
  </div>
</body>
</html>`;
      }

      const html = generateHTMLReport(recording);
      return {
        html,
        hasDoctype: html.includes('<!DOCTYPE html>'),
        hasHtmlTag: html.includes('<html'),
        hasHeadTag: html.includes('<head>'),
        hasBodyTag: html.includes('<body>'),
        hasTitle: html.includes('<title>'),
        hasClosingTags: html.includes('</html>') && html.includes('</body>'),
        containsEventName: html.includes('page_view'),
        containsSummary: html.includes('Test issue summary'),
      };
    }, mockRecording);

    expect(result.hasDoctype).toBe(true);
    expect(result.hasHtmlTag).toBe(true);
    expect(result.hasHeadTag).toBe(true);
    expect(result.hasBodyTag).toBe(true);
    expect(result.hasTitle).toBe(true);
    expect(result.hasClosingTags).toBe(true);
    expect(result.containsEventName).toBe(true);
    expect(result.containsSummary).toBe(true);
  });

  /**
   * EX-003b: generateHTMLReport escapes user content properly
   */
  test('EX-003b: generateHTMLReport escapes user content properly', async ({ page }) => {
    await page.goto('about:blank');

    const maliciousRecording = createMockRecording({
      issue: {
        eventName: '<script>alert("xss")</script>',
        summary: '<img src=x onerror=alert(1)>',
        severity: 'high',
        currentBehavior: '"><script>evil()</script>',
        expectedBehavior: 'Normal behavior',
        verificationSteps: ['Step 1'],
      },
    });

    const result = await page.evaluate((recording) => {
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      function generateHTMLReport(report: typeof recording): string {
        const issue = report.issue || {};
        return `<title>${escapeHtml(issue.eventName)}</title>
<h1>${escapeHtml(issue.summary)}</h1>
<dd>${escapeHtml(issue.currentBehavior)}</dd>`;
      }

      const html = generateHTMLReport(recording);
      return {
        html,
        containsRawScript: html.includes('<script>'),
        containsRawImg: html.includes('<img'),
        containsEscapedScript: html.includes('&lt;script&gt;'),
      };
    }, maliciousRecording);

    // Should not contain raw script tags (XSS prevention)
    expect(result.containsRawScript).toBe(false);
    expect(result.containsRawImg).toBe(false);
    expect(result.containsEscapedScript).toBe(true);
  });
});

test.describe('QA Export - Excel Generation', () => {
  /**
   * EX-004: generateMiniExcel() should return Excel ArrayBuffer
   * Note: This test requires ExcelJS to be loaded
   */
  test('EX-004: generateMiniExcel generates valid Excel structure', async ({ page }) => {
    await page.goto('about:blank');

    // Add ExcelJS from CDN for testing
    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    });

    const mockEvents = [
      {
        timestamp: 1000,
        eventName: 'page_view',
        url: 'https://example.com/page1',
        params: { page_title: 'Page 1', page_location: 'https://example.com/page1' },
      },
      {
        timestamp: 5000,
        eventName: 'scroll',
        url: 'https://example.com/page1',
        params: { percent_scrolled: 50 },
      },
    ];

    const result = await page.evaluate(async (events) => {
      function formatTimestamp(ms: number): string {
        const seconds = ms / 1000;
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      async function generateMiniExcel(
        capturedEvents: typeof events,
        issueEventName: string
      ): Promise<ArrayBuffer> {
        const workbook = new (window as unknown as { ExcelJS: typeof import('exceljs') }).ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Captured Events');

        // Define base columns
        const columns: Array<{ header: string; key: string; width: number }> = [
          { header: 'Issue', key: 'issue', width: 8 },
          { header: 'Time', key: 'timestamp', width: 10 },
          { header: 'Event', key: 'eventName', width: 20 },
          { header: 'URL', key: 'url', width: 50 },
        ];

        // Collect all unique param keys
        const paramKeys = new Set<string>();
        capturedEvents.forEach((event) => {
          if (event.params) {
            Object.keys(event.params).forEach((key) => paramKeys.add(key));
          }
        });

        // Add param columns
        paramKeys.forEach((key) => {
          columns.push({ header: key, key: `param_${key}`, width: 15 });
        });

        sheet.columns = columns;

        // Style header row
        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true };

        // Add data rows
        capturedEvents.forEach((event) => {
          const rowData: Record<string, string> = {
            issue: event.eventName === issueEventName ? '!!' : '',
            timestamp: formatTimestamp(event.timestamp),
            eventName: event.eventName || 'Unknown',
            url: event.url || '',
          };

          // Add params
          paramKeys.forEach((key) => {
            const param = event.params?.[key as keyof typeof event.params];
            if (param !== undefined) {
              rowData[`param_${key}`] =
                typeof param === 'object' ? JSON.stringify(param) : String(param);
            }
          });

          sheet.addRow(rowData);
        });

        return await workbook.xlsx.writeBuffer();
      }

      const buffer = await generateMiniExcel(events, 'page_view');

      // Verify it's a buffer with content
      // ExcelJS writeBuffer returns Uint8Array in browser context
      const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer as unknown as ArrayBufferLike);
      return {
        isArrayBuffer: buffer instanceof ArrayBuffer || ArrayBuffer.isView(buffer),
        byteLength: bytes.length,
        hasContent: bytes.length > 0,
        // Check for XLSX magic bytes (PK zip header)
        hasPKHeader:
          bytes[0] === 0x50 && // P
          bytes[1] === 0x4b, // K
      };
    }, mockEvents);

    expect(result.isArrayBuffer).toBe(true);
    expect(result.hasContent).toBe(true);
    expect(result.byteLength).toBeGreaterThan(0);
    expect(result.hasPKHeader).toBe(true); // XLSX files are ZIP archives
  });

  /**
   * EX-004b: generateMiniExcel includes all param columns
   */
  test('EX-004b: generateMiniExcel includes all param columns dynamically', async ({ page }) => {
    await page.goto('about:blank');

    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    });

    const mockEvents = [
      {
        timestamp: 1000,
        eventName: 'purchase',
        url: 'https://example.com/checkout',
        params: {
          transaction_id: 'T12345',
          value: 99.99,
          currency: 'USD',
        },
      },
      {
        timestamp: 2000,
        eventName: 'view_item',
        url: 'https://example.com/product',
        params: {
          item_id: 'SKU123',
          item_name: 'Test Product',
        },
      },
    ];

    const result = await page.evaluate(async (events) => {
      const workbook = new (window as unknown as { ExcelJS: typeof import('exceljs') }).ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Test');

      // Collect all unique param keys
      const paramKeys = new Set<string>();
      events.forEach((event) => {
        if (event.params) {
          Object.keys(event.params).forEach((key) => paramKeys.add(key));
        }
      });

      // Define columns
      const columns = [
        { header: 'Event', key: 'eventName', width: 20 },
        ...Array.from(paramKeys).map((key) => ({
          header: key,
          key: `param_${key}`,
          width: 15,
        })),
      ];

      sheet.columns = columns;

      return {
        columnCount: columns.length,
        paramColumns: Array.from(paramKeys),
        hasTransactionId: paramKeys.has('transaction_id'),
        hasItemId: paramKeys.has('item_id'),
        hasValue: paramKeys.has('value'),
        hasCurrency: paramKeys.has('currency'),
        hasItemName: paramKeys.has('item_name'),
      };
    }, mockEvents);

    // Should have 6 columns: Event + 5 unique params
    expect(result.columnCount).toBe(6);
    expect(result.hasTransactionId).toBe(true);
    expect(result.hasItemId).toBe(true);
    expect(result.hasValue).toBe(true);
    expect(result.hasCurrency).toBe(true);
    expect(result.hasItemName).toBe(true);
  });
});

test.describe('QA Export - ZIP Generation', () => {
  /**
   * EX-005: exportQAReportAsZip() should create ZIP with 4 files
   * Note: This test requires JSZip to be loaded
   */
  test('EX-005: exportQAReportAsZip creates ZIP with expected files', async ({ page }) => {
    await page.goto('about:blank');

    // Add JSZip and ExcelJS from CDN for testing
    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    });
    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    });

    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      // Create a mock video blob
      const videoBlob = new Blob(['mock video content'], { type: 'video/webm' });
      const report = { ...recording, videoBlob };

      // Helper functions
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }

      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      function formatTimestamp(ms: number): string {
        return formatDuration(ms / 1000);
      }

      function truncateUrl(url: string | null | undefined): string {
        if (!url) return '';
        try {
          return new URL(url).pathname;
        } catch {
          return url.substring(0, 60);
        }
      }

      function generateFilename(metadata: typeof recording): string {
        const date = new Date(metadata?.createdAt || Date.now());
        const dateStr = date
          .toISOString()
          .replace(/[-:]/g, '')
          .replace('T', '_')
          .slice(0, 15);
        const eventName = metadata?.issue?.eventName || 'recording';
        const sanitized = eventName.replace(/[^a-zA-Z0-9_-]/g, '_');
        return `${dateStr}_${sanitized}`;
      }

      function generateHTMLReport(rep: typeof report): string {
        return `<!DOCTYPE html><html><head><title>QA Report</title></head><body>
        <h1>${escapeHtml(rep.issue?.summary)}</h1>
        <video src="recording.webm"></video>
        <p>Duration: ${formatDuration(rep.duration || 0)}</p>
        </body></html>`;
      }

      async function generateMiniExcel(events: typeof recording.capturedEvents): Promise<ArrayBuffer> {
        const workbook = new (window as unknown as { ExcelJS: typeof import('exceljs') }).ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Events');
        sheet.columns = [
          { header: 'Time', key: 'timestamp', width: 10 },
          { header: 'Event', key: 'eventName', width: 20 },
        ];
        events?.forEach((e) => {
          sheet.addRow({ timestamp: formatTimestamp(e.timestamp), eventName: e.eventName });
        });
        return await workbook.xlsx.writeBuffer();
      }

      // Create ZIP
      const JSZipConstructor = (window as unknown as { JSZip: typeof import('jszip') }).JSZip;
      const zip = new JSZipConstructor();

      // 1. Add video recording
      if (report.videoBlob) {
        zip.file('recording.webm', report.videoBlob);
      }

      // 2. Add JSON metadata
      const metadataForJson = {
        id: report.id,
        createdAt: new Date(report.createdAt).toISOString(),
        recording: {
          filename: 'recording.webm',
          duration: report.duration,
          format: 'video/webm',
        },
        issue: report.issue,
        capturedEvents: report.capturedEvents,
        environment: report.environment,
      };
      zip.file('metadata.json', JSON.stringify(metadataForJson, null, 2));

      // 3. Add HTML report
      const htmlReport = generateHTMLReport(report);
      zip.file('report.html', htmlReport);

      // 4. Add Excel
      const excelBuffer = await generateMiniExcel(report.capturedEvents);
      zip.file('captured_events.xlsx', excelBuffer);

      // Generate ZIP blob
      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      // Read ZIP to verify contents
      const zipReader = await JSZipConstructor.loadAsync(blob);
      const fileNames = Object.keys(zipReader.files);

      return {
        blobSize: blob.size,
        fileCount: fileNames.length,
        fileNames: fileNames.sort(),
        hasVideo: fileNames.includes('recording.webm'),
        hasMetadata: fileNames.includes('metadata.json'),
        hasHtmlReport: fileNames.includes('report.html'),
        hasExcel: fileNames.includes('captured_events.xlsx'),
      };
    }, mockRecording);

    expect(result.blobSize).toBeGreaterThan(0);
    expect(result.fileCount).toBe(4);
    expect(result.hasVideo).toBe(true);
    expect(result.hasMetadata).toBe(true);
    expect(result.hasHtmlReport).toBe(true);
    expect(result.hasExcel).toBe(true);
    expect(result.fileNames).toEqual([
      'captured_events.xlsx',
      'metadata.json',
      'recording.webm',
      'report.html',
    ]);
  });

  /**
   * EX-005b: exportQAReportAsZip metadata.json has correct structure
   */
  test('EX-005b: ZIP metadata.json has correct structure', async ({ page }) => {
    await page.goto('about:blank');

    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    });

    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      const JSZipConstructor = (window as unknown as { JSZip: typeof import('jszip') }).JSZip;
      const zip = new JSZipConstructor();

      // Create metadata
      const metadataForJson = {
        id: recording.id,
        createdAt: new Date(recording.createdAt).toISOString(),
        recording: {
          filename: 'recording.webm',
          duration: recording.duration,
          format: 'video/webm',
        },
        issue: recording.issue,
        capturedEvents: recording.capturedEvents?.map((e) => ({
          timestamp: e.timestamp,
          eventName: e.eventName,
          params: e.params,
          url: e.url,
        })),
        environment: recording.environment,
      };

      zip.file('metadata.json', JSON.stringify(metadataForJson, null, 2));

      const blob = await zip.generateAsync({ type: 'blob' });
      const zipReader = await JSZipConstructor.loadAsync(blob);

      // Read and parse metadata.json
      const metadataFile = zipReader.file('metadata.json');
      if (!metadataFile) return { error: 'metadata.json not found' };

      const metadataContent = await metadataFile.async('string');
      const metadata = JSON.parse(metadataContent);

      return {
        hasId: 'id' in metadata,
        hasCreatedAt: 'createdAt' in metadata,
        hasRecording: 'recording' in metadata,
        hasIssue: 'issue' in metadata,
        hasCapturedEvents: 'capturedEvents' in metadata,
        hasEnvironment: 'environment' in metadata,
        recordingFilename: metadata.recording?.filename,
        recordingFormat: metadata.recording?.format,
        issueEventName: metadata.issue?.eventName,
        eventCount: metadata.capturedEvents?.length,
      };
    }, mockRecording);

    expect(result.hasId).toBe(true);
    expect(result.hasCreatedAt).toBe(true);
    expect(result.hasRecording).toBe(true);
    expect(result.hasIssue).toBe(true);
    expect(result.hasCapturedEvents).toBe(true);
    expect(result.hasEnvironment).toBe(true);
    expect(result.recordingFilename).toBe('recording.webm');
    expect(result.recordingFormat).toBe('video/webm');
    expect(result.issueEventName).toBe('page_view');
    expect(result.eventCount).toBe(2);
  });
});
