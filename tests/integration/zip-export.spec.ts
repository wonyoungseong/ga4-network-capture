import { test, expect } from '@playwright/test';
import { createMockRecording } from '../helpers/indexeddb-utils';

/**
 * Integration Tests for ZIP Export
 *
 * These tests verify the complete ZIP export functionality including:
 * - JSZip integration
 * - ExcelJS integration
 * - File content validation
 */

test.describe('ZIP Export Integration', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('about:blank');

    // Load JSZip and ExcelJS from CDN
    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    });
    await page.addScriptTag({
      url: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    });

    // Wait for libraries to load
    await page.waitForFunction(() => {
      return (
        typeof (window as unknown as { JSZip: unknown }).JSZip !== 'undefined' &&
        typeof (window as unknown as { ExcelJS: unknown }).ExcelJS !== 'undefined'
      );
    });
  });

  /**
   * Test complete ZIP generation workflow
   */
  test('Generates complete ZIP package with all files', async ({ page }) => {
    const mockRecording = createMockRecording();

    const result = await page.evaluate(async (recording) => {
      // Helper functions
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      function formatTimestamp(ms: number): string {
        return formatDuration(ms / 1000);
      }

      // Create mock video blob
      const videoBlob = new Blob(['mock video content for testing'], { type: 'video/webm' });
      const report = { ...recording, videoBlob };

      // Generate HTML report
      function generateHTMLReport(rep: typeof report): string {
        const issue = rep.issue || {};
        const capturedEvents = rep.capturedEvents || [];
        const environment = rep.environment || {};

        return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>QA Report: ${escapeHtml(issue.eventName || 'Unknown')}</title>
</head>
<body>
  <h1>QA Report: ${escapeHtml(issue.summary || 'No summary')}</h1>
  <div class="severity severity-${issue.severity || 'medium'}">
    ${issue.severity || 'Medium'}
  </div>
  <video controls src="recording.webm"></video>
  <div class="duration">Duration: ${formatDuration(rep.duration || 0)}</div>
  <dl>
    <dt>Event</dt>
    <dd><code>${escapeHtml(issue.eventName || 'N/A')}</code></dd>
  </dl>
  <table>
    <thead>
      <tr><th>Time</th><th>Event</th><th>URL</th></tr>
    </thead>
    <tbody>
      ${capturedEvents
        .map(
          (e: { timestamp: number; eventName: string; url: string }) => `
        <tr>
          <td>${formatTimestamp(e.timestamp)}</td>
          <td>${escapeHtml(e.eventName)}</td>
          <td>${escapeHtml(e.url)}</td>
        </tr>
      `
        )
        .join('')}
    </tbody>
  </table>
  <div class="meta-footer">
    <p>Environment: ${escapeHtml(environment.userAgent || 'N/A')}</p>
    <p>Report ID: ${escapeHtml(rep.id || 'N/A')}</p>
  </div>
</body>
</html>`;
      }

      // Generate Excel
      async function generateMiniExcel(events: typeof recording.capturedEvents): Promise<ArrayBuffer> {
        const ExcelJSLib = (window as unknown as { ExcelJS: typeof import('exceljs') }).ExcelJS;
        const workbook = new ExcelJSLib.Workbook();
        const sheet = workbook.addWorksheet('Captured Events');

        sheet.columns = [
          { header: 'Issue', key: 'issue', width: 8 },
          { header: 'Time', key: 'timestamp', width: 10 },
          { header: 'Event', key: 'eventName', width: 20 },
          { header: 'URL', key: 'url', width: 50 },
        ];

        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true };

        events?.forEach((event) => {
          sheet.addRow({
            issue: event.eventName === 'page_view' ? '!!' : '',
            timestamp: formatTimestamp(event.timestamp),
            eventName: event.eventName || 'Unknown',
            url: event.url || '',
          });
        });

        return await workbook.xlsx.writeBuffer();
      }

      // Create ZIP
      const JSZipLib = (window as unknown as { JSZip: typeof import('jszip') }).JSZip;
      const zip = new JSZipLib();

      // 1. Add video
      zip.file('recording.webm', report.videoBlob);

      // 2. Add metadata
      const metadata = {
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
      zip.file('metadata.json', JSON.stringify(metadata, null, 2));

      // 3. Add HTML report
      const htmlReport = generateHTMLReport(report);
      zip.file('report.html', htmlReport);

      // 4. Add Excel
      const excelBuffer = await generateMiniExcel(report.capturedEvents);
      zip.file('captured_events.xlsx', excelBuffer);

      // Generate and analyze ZIP
      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      // Read ZIP to verify contents
      const zipReader = await JSZipLib.loadAsync(blob);
      const fileNames = Object.keys(zipReader.files);

      // Read individual files
      const videoFile = zipReader.file('recording.webm');
      const metadataFile = zipReader.file('metadata.json');
      const htmlFile = zipReader.file('report.html');
      const excelFile = zipReader.file('captured_events.xlsx');

      const videoContent = videoFile ? await videoFile.async('string') : null;
      const metadataContent = metadataFile ? await metadataFile.async('string') : null;
      const htmlContent = htmlFile ? await htmlFile.async('string') : null;
      const excelContent = excelFile ? await excelFile.async('arraybuffer') : null;

      // Parse metadata
      const parsedMetadata = metadataContent ? JSON.parse(metadataContent) : null;

      return {
        zipSize: blob.size,
        fileCount: fileNames.length,
        fileNames: fileNames.sort(),
        videoSize: videoContent?.length || 0,
        metadataValid: parsedMetadata !== null,
        metadataId: parsedMetadata?.id,
        htmlValid: htmlContent?.includes('<!DOCTYPE html>') && htmlContent?.includes('</html>'),
        htmlHasTitle: htmlContent?.includes('<title>QA Report:'),
        htmlHasVideo: htmlContent?.includes('src="recording.webm"'),
        excelSize: excelContent?.byteLength || 0,
        excelValid: excelContent && new Uint8Array(excelContent)[0] === 0x50, // PK header
      };
    }, mockRecording);

    expect(result.zipSize).toBeGreaterThan(0);
    expect(result.fileCount).toBe(4);
    expect(result.fileNames).toEqual(['captured_events.xlsx', 'metadata.json', 'recording.webm', 'report.html']);
    expect(result.videoSize).toBeGreaterThan(0);
    expect(result.metadataValid).toBe(true);
    expect(result.metadataId).toBe(mockRecording.id);
    expect(result.htmlValid).toBe(true);
    expect(result.htmlHasTitle).toBe(true);
    expect(result.htmlHasVideo).toBe(true);
    expect(result.excelSize).toBeGreaterThan(0);
    expect(result.excelValid).toBe(true);
  });

  /**
   * Test Excel file structure
   */
  test('Excel file has correct structure and data', async ({ page }) => {
    const mockEvents = [
      {
        timestamp: 1000,
        eventName: 'page_view',
        url: 'https://example.com/home',
        params: { page_title: 'Home Page' },
      },
      {
        timestamp: 5000,
        eventName: 'scroll',
        url: 'https://example.com/home',
        params: { percent_scrolled: 50 },
      },
      {
        timestamp: 10000,
        eventName: 'click',
        url: 'https://example.com/home',
        params: { element_id: 'cta-button' },
      },
    ];

    const result = await page.evaluate(async (events) => {
      const ExcelJSLib = (window as unknown as { ExcelJS: typeof import('exceljs') }).ExcelJS;

      function formatTimestamp(ms: number): string {
        const seconds = ms / 1000;
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      // Generate Excel
      const workbook = new ExcelJSLib.Workbook();
      const sheet = workbook.addWorksheet('Captured Events');

      // Collect all param keys
      const paramKeys = new Set<string>();
      events.forEach((event) => {
        if (event.params) {
          Object.keys(event.params).forEach((key) => paramKeys.add(key));
        }
      });

      // Define columns
      const columns: Array<{ header: string; key: string; width: number }> = [
        { header: 'Issue', key: 'issue', width: 8 },
        { header: 'Time', key: 'timestamp', width: 10 },
        { header: 'Event', key: 'eventName', width: 20 },
        { header: 'URL', key: 'url', width: 50 },
      ];

      paramKeys.forEach((key) => {
        columns.push({ header: key, key: `param_${key}`, width: 15 });
      });

      sheet.columns = columns;

      // Style header
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true };

      // Add data
      events.forEach((event) => {
        const rowData: Record<string, string | number> = {
          issue: event.eventName === 'page_view' ? '!!' : '',
          timestamp: formatTimestamp(event.timestamp),
          eventName: event.eventName,
          url: event.url,
        };

        paramKeys.forEach((key) => {
          const param = event.params?.[key as keyof typeof event.params];
          if (param !== undefined) {
            rowData[`param_${key}`] = typeof param === 'object' ? JSON.stringify(param) : String(param);
          }
        });

        sheet.addRow(rowData);
      });

      // Write to buffer
      const buffer = await workbook.xlsx.writeBuffer();

      // Read back to verify
      const readWorkbook = new ExcelJSLib.Workbook();
      await readWorkbook.xlsx.load(buffer);

      const readSheet = readWorkbook.getWorksheet('Captured Events');
      if (!readSheet) return { error: 'Sheet not found' };

      // Get column headers
      const headers: string[] = [];
      readSheet.getRow(1).eachCell((cell) => {
        headers.push(String(cell.value));
      });

      // Get data rows
      const dataRows: Array<Record<string, unknown>> = [];
      for (let i = 2; i <= readSheet.rowCount; i++) {
        const row = readSheet.getRow(i);
        const rowData: Record<string, unknown> = {};
        row.eachCell((cell, colNumber) => {
          rowData[headers[colNumber - 1]] = cell.value;
        });
        dataRows.push(rowData);
      }

      return {
        sheetName: readSheet.name,
        columnCount: headers.length,
        headers,
        rowCount: dataRows.length,
        firstRowIssue: dataRows[0]?.Issue,
        firstRowEvent: dataRows[0]?.Event,
        secondRowEvent: dataRows[1]?.Event,
        hasParamColumns: headers.includes('page_title') || headers.includes('percent_scrolled'),
      };
    }, mockEvents);

    expect(result.sheetName).toBe('Captured Events');
    expect(result.columnCount).toBeGreaterThanOrEqual(4); // Base columns + param columns
    expect(result.headers).toContain('Issue');
    expect(result.headers).toContain('Time');
    expect(result.headers).toContain('Event');
    expect(result.headers).toContain('URL');
    expect(result.rowCount).toBe(3);
    expect(result.firstRowIssue).toBe('!!'); // page_view is marked as issue
    expect(result.firstRowEvent).toBe('page_view');
    expect(result.secondRowEvent).toBe('scroll');
    expect(result.hasParamColumns).toBe(true);
  });

  /**
   * Test ZIP compression
   */
  test('ZIP compression reduces file size', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const JSZipLib = (window as unknown as { JSZip: typeof import('jszip') }).JSZip;

      // Create large content
      const largeContent = 'A'.repeat(100000); // 100KB of repeated content

      // Create uncompressed ZIP
      const zipNoCompression = new JSZipLib();
      zipNoCompression.file('large.txt', largeContent);
      const blobNoCompression = await zipNoCompression.generateAsync({
        type: 'blob',
        compression: 'STORE', // No compression
      });

      // Create compressed ZIP
      const zipWithCompression = new JSZipLib();
      zipWithCompression.file('large.txt', largeContent);
      const blobWithCompression = await zipWithCompression.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      return {
        originalSize: largeContent.length,
        uncompressedZipSize: blobNoCompression.size,
        compressedZipSize: blobWithCompression.size,
        compressionRatio: (blobWithCompression.size / blobNoCompression.size).toFixed(4),
      };
    });

    expect(result.compressedZipSize).toBeLessThan(result.uncompressedZipSize);
    expect(parseFloat(result.compressionRatio)).toBeLessThan(0.1); // Repeated content compresses well
  });

  /**
   * Test HTML report content accuracy
   */
  test('HTML report contains all required sections', async ({ page }) => {
    const mockRecording = createMockRecording({
      issue: {
        eventName: 'purchase',
        summary: 'Purchase event missing currency',
        severity: 'high',
        currentBehavior: 'Currency parameter is undefined',
        expectedBehavior: 'Currency should be USD',
        verificationSteps: ['Check purchase event', 'Verify currency param'],
      },
    });

    const result = await page.evaluate((recording) => {
      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function formatDuration(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
      }

      const issue = recording.issue || {};
      const environment = recording.environment || {};

      const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>QA Report: ${escapeHtml(issue.eventName)}</title>
</head>
<body>
  <h1>QA Report: ${escapeHtml(issue.summary)}</h1>
  <div class="severity severity-${issue.severity}">
    ${issue.severity === 'high' ? 'High' : issue.severity === 'low' ? 'Low' : 'Medium'}
  </div>
  <video controls src="recording.webm"></video>
  <div class="duration">Duration: ${formatDuration(recording.duration || 0)}</div>

  <h2>Issue Details</h2>
  <dl>
    <dt>Event</dt>
    <dd><code>${escapeHtml(issue.eventName)}</code></dd>
    <dt>Current Behavior</dt>
    <dd>${escapeHtml(issue.currentBehavior)}</dd>
    <dt>Expected Behavior</dt>
    <dd>${escapeHtml(issue.expectedBehavior)}</dd>
  </dl>

  ${
    issue.verificationSteps?.length > 0
      ? `
  <h2>Verification Steps</h2>
  <ol>
    ${issue.verificationSteps.map((step: string) => `<li>${escapeHtml(step)}</li>`).join('')}
  </ol>
  `
      : ''
  }

  <div class="meta-footer">
    <p>Environment: ${escapeHtml(environment.userAgent)}</p>
    <p>Measurement ID: ${escapeHtml(environment.measurementId)}</p>
    <p>Report ID: ${escapeHtml(recording.id)}</p>
  </div>
</body>
</html>`;

      return {
        html,
        hasDoctype: html.includes('<!DOCTYPE html>'),
        hasTitle: html.includes('<title>QA Report: purchase</title>'),
        hasSummary: html.includes('Purchase event missing currency'),
        hasSeverity: html.includes('severity-high'),
        hasVideo: html.includes('src="recording.webm"'),
        hasCurrentBehavior: html.includes('Currency parameter is undefined'),
        hasExpectedBehavior: html.includes('Currency should be USD'),
        hasVerificationSteps: html.includes('Check purchase event'),
        hasMetaFooter: html.includes('class="meta-footer"'),
        hasReportId: html.includes(recording.id),
      };
    }, mockRecording);

    expect(result.hasDoctype).toBe(true);
    expect(result.hasTitle).toBe(true);
    expect(result.hasSummary).toBe(true);
    expect(result.hasSeverity).toBe(true);
    expect(result.hasVideo).toBe(true);
    expect(result.hasCurrentBehavior).toBe(true);
    expect(result.hasExpectedBehavior).toBe(true);
    expect(result.hasVerificationSteps).toBe(true);
    expect(result.hasMetaFooter).toBe(true);
    expect(result.hasReportId).toBe(true);
  });

  /**
   * Test handling of special characters in content
   */
  test('Handles special characters in all file types', async ({ page }) => {
    const mockRecording = createMockRecording({
      issue: {
        eventName: 'test_event<script>',
        summary: 'Summary with "quotes" & <special> chars',
        severity: 'medium',
        currentBehavior: "It's broken with 'quotes'",
        expectedBehavior: 'Should work with <tags> & "quotes"',
        verificationSteps: ['Step with <html> tags', "Step with 'apostrophes'"],
      },
      capturedEvents: [
        {
          timestamp: 1000,
          eventName: 'event<with>brackets',
          url: 'https://example.com/page?q=test&foo=bar',
          params: { param: '<script>alert(1)</script>' },
        },
      ],
    });

    const result = await page.evaluate(async (recording) => {
      const JSZipLib = (window as unknown as { JSZip: typeof import('jszip') }).JSZip;

      function escapeHtml(str: string | null | undefined): string {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      const zip = new JSZipLib();

      // Create metadata with special chars
      const metadata = {
        id: recording.id,
        issue: recording.issue,
        capturedEvents: recording.capturedEvents,
      };
      zip.file('metadata.json', JSON.stringify(metadata, null, 2));

      // Create HTML with escaped content
      const html = `<!DOCTYPE html>
<html>
<head><title>${escapeHtml(recording.issue?.eventName)}</title></head>
<body>
  <h1>${escapeHtml(recording.issue?.summary)}</h1>
  <p>${escapeHtml(recording.issue?.currentBehavior)}</p>
  <p>${escapeHtml(recording.capturedEvents?.[0]?.params?.param as string)}</p>
</body>
</html>`;
      zip.file('report.html', html);

      // Generate and read back
      const blob = await zip.generateAsync({ type: 'blob' });
      const zipReader = await JSZipLib.loadAsync(blob);

      const metadataFile = zipReader.file('metadata.json');
      const htmlFile = zipReader.file('report.html');

      const metadataContent = metadataFile ? await metadataFile.async('string') : '';
      const htmlContent = htmlFile ? await htmlFile.async('string') : '';

      // Parse metadata to verify JSON validity
      let metadataValid = false;
      let parsedIssue = null;
      try {
        const parsed = JSON.parse(metadataContent);
        metadataValid = true;
        parsedIssue = parsed.issue;
      } catch {
        metadataValid = false;
      }

      return {
        metadataValid,
        // JSON should preserve original characters (but with JSON escaping for quotes)
        jsonHasOriginalChars:
          metadataContent.includes('<script>') && metadataContent.includes('quotes'),
        // HTML should have escaped characters
        htmlHasEscapedLt: htmlContent.includes('&lt;'),
        htmlHasEscapedGt: htmlContent.includes('&gt;'),
        htmlHasEscapedQuot: htmlContent.includes('&quot;'),
        htmlHasEscapedAmp: htmlContent.includes('&amp;'),
        // No raw script tags in HTML
        htmlNoRawScript: !htmlContent.includes('<script>alert'),
        // Original values preserved in parsed metadata
        parsedEventName: parsedIssue?.eventName,
      };
    }, mockRecording);

    expect(result.metadataValid).toBe(true);
    expect(result.jsonHasOriginalChars).toBe(true);
    expect(result.htmlHasEscapedLt).toBe(true);
    expect(result.htmlHasEscapedGt).toBe(true);
    expect(result.htmlHasEscapedQuot).toBe(true);
    expect(result.htmlHasEscapedAmp).toBe(true);
    expect(result.htmlNoRawScript).toBe(true);
    expect(result.parsedEventName).toBe('test_event<script>');
  });
});
