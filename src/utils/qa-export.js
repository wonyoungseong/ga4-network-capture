/**
 * QA Report Export - ZIP package generation
 * Includes: video, HTML report, Excel, JSON metadata
 */

import { generateFilename, formatTimestamp, formatDuration } from './qa-storage.js';
import {
  buildEventColumnsForQA,
  buildEventRowDataForQA,
  generateQAExcelColumns,
  generateCombinedQAExcelColumns
} from './excel-export.js';

/**
 * Export QA report as ZIP package
 * @param {Object} report - QA report data
 * @param {Blob} report.videoBlob - Video recording blob
 * @param {Object} report.metadata - Report metadata
 * @param {Array} report.capturedEvents - Events captured during recording
 */
export async function exportQAReportAsZip(report) {
  // Use JSZip (loaded in panel.html)
  const zip = new JSZip();

  // 1. Add video recording
  if (report.videoBlob) {
    zip.file('recording.webm', report.videoBlob);
  }

  // 2. Add JSON metadata (without blob)
  const metadataForJson = {
    id: report.id,
    createdAt: new Date(report.createdAt).toISOString(),
    recording: {
      filename: 'recording.webm',
      duration: report.duration,
      format: 'video/webm'
    },
    issue: report.issue,
    capturedEvents: report.capturedEvents.map(e => ({
      timestamp: e.timestamp,
      eventName: e.eventName,
      params: e.params,
      url: e.url
    })),
    environment: report.environment
  };
  zip.file('metadata.json', JSON.stringify(metadataForJson, null, 2));

  // 3. Generate and add HTML report
  const htmlReport = generateHTMLReport(report);
  zip.file('report.html', htmlReport);

  // 4. Generate base filename (used for both ZIP and Excel)
  const baseFilename = `GA4_QA_${generateFilename(report)}`;

  // 5. Generate and add mini Excel (filename matches ZIP)
  try {
    const excelBuffer = await generateMiniExcel(report.capturedEvents, report.issue?.eventIndex);
    zip.file(`${baseFilename}.xlsx`, excelBuffer);
  } catch (error) {
    console.error('[QA Export] Failed to generate Excel:', error);
  }

  // 6. Generate ZIP blob
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  // 7. Download ZIP
  const filename = `${baseFilename}.zip`;
  downloadBlob(blob, filename);

  return { filename, size: blob.size };
}

/**
 * Generate HTML report
 */
function generateHTMLReport(report) {
  const issue = report.issue || {};
  const capturedEvents = report.capturedEvents || [];
  const environment = report.environment || {};

  // Use eventIndex for exact identification (fallback to name-based search for backwards compatibility)
  const issueEventIndex = (issue.eventIndex !== undefined && issue.eventIndex !== null)
    ? issue.eventIndex
    : capturedEvents.findIndex(e => e.eventName === issue.eventName);
  const issueEvent = issueEventIndex >= 0 ? capturedEvents[issueEventIndex] : null;

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>QA Report: ${escapeHtml(issue.eventName || 'Unknown')} - ${escapeHtml(issue.summary || 'No summary')}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      padding: 20px;
      max-width: 1200px;
      margin: 0 auto;
      background: #f5f5f5;
      color: #333;
    }
    h1 { color: #d32f2f; margin-bottom: 20px; font-size: 24px; }
    h2 {
      margin: 24px 0 12px;
      color: #1976d2;
      font-size: 18px;
      border-bottom: 2px solid #e0e0e0;
      padding-bottom: 8px;
    }

    .header-meta {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
      flex-wrap: wrap;
    }

    .severity {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 16px;
      font-weight: 600;
      font-size: 12px;
    }
    .severity-high { background: #ffebee; color: #c62828; }
    .severity-medium { background: #fff3e0; color: #e65100; }
    .severity-low { background: #e8f5e9; color: #2e7d32; }

    .timestamp {
      color: #666;
      font-size: 14px;
    }

    .card {
      background: #fff;
      border-radius: 8px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.1);
      margin-bottom: 20px;
      overflow: hidden;
    }

    .card-header {
      background: #f8f8f8;
      padding: 12px 16px;
      font-weight: 600;
      border-bottom: 1px solid #e0e0e0;
    }

    .card-body { padding: 16px; }

    video {
      width: 100%;
      max-height: 500px;
      background: #000;
      border-radius: 4px;
    }

    .duration {
      text-align: center;
      padding: 8px;
      color: #666;
      font-size: 14px;
    }

    dl { margin: 0; }
    dt {
      font-weight: 600;
      color: #666;
      margin-top: 12px;
      font-size: 13px;
    }
    dt:first-child { margin-top: 0; }
    dd {
      margin-left: 0;
      padding: 8px 12px;
      background: #f8f8f8;
      border-radius: 4px;
      margin-top: 4px;
      line-height: 1.5;
    }

    code {
      background: #ffebee;
      padding: 2px 8px;
      border-radius: 4px;
      font-family: 'Consolas', 'Monaco', monospace;
      color: #c62828;
    }

    .verification-list {
      background: #e3f2fd;
      padding: 16px;
      border-radius: 8px;
    }
    .verification-list ol {
      margin-left: 20px;
      color: #1565c0;
    }
    .verification-list li {
      margin: 8px 0;
      line-height: 1.5;
    }

    .event-snapshot {
      background: #fff3e0;
      padding: 16px;
      border-radius: 8px;
    }
    .event-snapshot p { margin-bottom: 8px; }
    .event-snapshot strong { color: #e65100; }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      padding: 10px 12px;
      text-align: left;
      border: 1px solid #e0e0e0;
    }
    th {
      background: #f5f5f5;
      font-weight: 600;
      color: #333;
    }
    tr.issue-row {
      background: #ffebee;
    }
    tr.issue-row td { color: #c62828; }

    .params-table td:first-child { width: 200px; font-weight: 500; }

    .meta-footer {
      margin-top: 30px;
      padding-top: 20px;
      border-top: 1px solid #e0e0e0;
      color: #999;
      font-size: 12px;
    }
    .meta-footer p { margin: 4px 0; }

    @media (max-width: 768px) {
      body { padding: 12px; }
      h1 { font-size: 20px; }
      .header-meta { flex-direction: column; align-items: flex-start; }
    }
  </style>
</head>
<body>
  <h1>QA Report: ${escapeHtml(issue.summary || 'No summary')}</h1>

  <div class="header-meta">
    <span class="severity severity-${issue.severity || 'medium'}">
      ${issue.severity === 'high' ? '높음 (High)' : issue.severity === 'low' ? '낮음 (Low)' : '중간 (Medium)'}
    </span>
    <span class="timestamp">${new Date(report.createdAt).toLocaleString('ko-KR')}</span>
  </div>

  <h2>화면 녹화</h2>
  <div class="card">
    <div class="card-body">
      <video controls src="recording.webm"></video>
      <div class="duration">녹화 시간: ${formatDuration(report.duration || 0)}</div>
    </div>
  </div>

  <h2>이슈 상세</h2>
  <div class="card">
    <div class="card-body">
      <dl>
        <dt>문제 이벤트</dt>
        <dd><code>${escapeHtml(issue.eventName || 'N/A')}</code></dd>

        <dt>현재 동작 (문제점)</dt>
        <dd>${escapeHtml(issue.currentBehavior || 'N/A')}</dd>

        <dt>기대 동작 (정상)</dt>
        <dd>${escapeHtml(issue.expectedBehavior || 'N/A')}</dd>
      </dl>
    </div>
  </div>

  ${issueEvent ? `
  <h2>문제 이벤트 상세 ${issueEventIndex >= 0 ? `(Excel Row #${issueEventIndex + 2})` : ''}</h2>
  <div class="event-snapshot">
    <p><strong>이벤트:</strong> ${escapeHtml(issue.eventName)}</p>
    <p><strong>발생 시점:</strong> 녹화 시작 후 ${formatTimestamp(issueEvent.timestamp)}</p>
    <p><strong>페이지:</strong> ${escapeHtml(issueEvent.url || 'N/A')}</p>
    ${Object.keys(issueEvent.params || {}).length > 0 ? `
    <table class="params-table">
      <thead>
        <tr><th>파라미터</th><th>값</th></tr>
      </thead>
      <tbody>
        ${Object.entries(issueEvent.params || {}).map(([key, val]) => `
          <tr>
            <td>${escapeHtml(key)}</td>
            <td>${escapeHtml(typeof val === 'object' ? (val.value || JSON.stringify(val)) : String(val))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
    ` : '<p>파라미터 없음</p>'}
  </div>
  ` : ''}

  ${issue.verificationSteps?.length > 0 ? `
  <h2>수정 후 확인 방법</h2>
  <div class="verification-list">
    <ol>
      ${issue.verificationSteps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}
    </ol>
  </div>
  ` : ''}

  <h2>녹화 중 캡처된 전체 이벤트 (${capturedEvents.length}건)</h2>
  <div class="card">
    <div class="card-body">
      <p style="color: #666; margin-bottom: 12px; font-size: 13px;">
        상세 분석은 <code>GA4_QA_${generateFilename(report)}.xlsx</code> 파일을 참조하세요
      </p>
      <table>
        <thead>
          <tr>
            <th style="width: 40px;"></th>
            <th style="width: 80px;">시간</th>
            <th style="width: 150px;">이벤트</th>
            <th>URL</th>
          </tr>
        </thead>
        <tbody>
          ${capturedEvents.map((e, idx) => `
            <tr class="${idx === issueEventIndex ? 'issue-row' : ''}">
              <td style="text-align: center;">${idx === issueEventIndex ? '!!' : ''}</td>
              <td>${formatTimestamp(e.timestamp)}</td>
              <td>${escapeHtml(e.eventName || 'Unknown')}</td>
              <td style="max-width: 400px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                ${escapeHtml(truncateUrl(e.url))}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  </div>

  <div class="meta-footer">
    <p><strong>환경:</strong> ${escapeHtml(environment.userAgent || 'N/A')}</p>
    <p><strong>Measurement ID:</strong> ${escapeHtml(environment.measurementId || 'N/A')}</p>
    <p><strong>Report ID:</strong> ${escapeHtml(report.id || 'N/A')}</p>
  </div>
</body>
</html>`;
}

/**
 * Generate mini Excel with captured events
 * Uses ExcelJS (loaded in panel.html)
 * Uses excel-export.js utilities for consistent column structure
 * @param {Array} capturedEvents - Events captured during recording
 * @param {number} issueEventIndex - Index of the issue event (for exact identification)
 */
async function generateMiniExcel(capturedEvents, issueEventIndex) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Captured Events');

  // Build columns using excel-export utilities
  const { paramColumns, itemProperties, maxItemCount } = buildEventColumnsForQA(capturedEvents);
  const columns = generateQAExcelColumns(paramColumns, itemProperties, maxItemCount);

  sheet.columns = columns;

  // Style header row
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E0E0' }
  };

  // Add data rows
  capturedEvents.forEach((event, index) => {
    // Use index for exact event identification (not event name)
    const isIssueEvent = (issueEventIndex !== undefined && issueEventIndex !== null && index === issueEventIndex);

    // Build base row data
    const rowData = {
      index: index + 1,
      issue: isIssueEvent ? '!!' : '',
      timestamp: formatTimestamp(event.timestamp),  // MM:SS format for video sync
      eventName: event.eventName || 'Unknown'
    };

    // Add excel-export compatible columns (page_location, client_id, session_id, ep.*, items*_*)
    const eventRowData = buildEventRowDataForQA(event, paramColumns, itemProperties, maxItemCount);
    Object.assign(rowData, eventRowData);

    const row = sheet.addRow(rowData);

    // Highlight issue event row (by index, not by name)
    if (isIssueEvent) {
      row.eachCell(cell => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFC7CE' }  // Light red
        };
        cell.font = { color: { argb: 'FF9C0006' } };  // Dark red text
      });
    }
  });

  // Generate buffer
  return await workbook.xlsx.writeBuffer();
}

/**
 * Download blob as file
 */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Escape HTML special characters
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Truncate URL for display
 */
function truncateUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.pathname + (parsed.search ? '...' : '');
  } catch {
    return url.length > 60 ? url.substring(0, 60) + '...' : url;
  }
}

/**
 * Export multiple recordings as a single ZIP with combined HTML report
 * @param {Array} recordings - Array of recording objects
 */
export async function exportMultipleRecordingsAsZip(recordings) {
  if (!recordings || recordings.length === 0) {
    throw new Error('No recordings to export');
  }

  const zip = new JSZip();
  const videosFolder = zip.folder('videos');

  // Process each recording
  const recordingData = [];
  for (let i = 0; i < recordings.length; i++) {
    const rec = recordings[i];
    const videoFilename = `recording_${i + 1}.webm`;

    // Add video
    if (rec.videoBlob) {
      videosFolder.file(videoFilename, rec.videoBlob);
    }

    // Collect data for combined report
    recordingData.push({
      index: i + 1,
      id: rec.id,
      videoFilename: `videos/${videoFilename}`,
      createdAt: rec.createdAt,
      duration: rec.duration,
      issue: rec.issue,
      capturedEvents: rec.capturedEvents || [],
      environment: rec.environment
    });

    // Add individual metadata JSON
    const metadata = {
      id: rec.id,
      createdAt: new Date(rec.createdAt).toISOString(),
      duration: rec.duration,
      issue: rec.issue,
      capturedEvents: rec.capturedEvents,
      environment: rec.environment
    };
    zip.file(`metadata/recording_${i + 1}_metadata.json`, JSON.stringify(metadata, null, 2));
  }

  // Generate base filename (used for both ZIP and Excel)
  const dateStr = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const baseFilename = `GA4_QA_Report_${dateStr}_${recordings.length}issues`;

  // Generate combined HTML report with navigation (pass Excel filename for reference)
  const combinedHtml = generateCombinedHTMLReport(recordingData, `${baseFilename}.xlsx`);
  zip.file('index.html', combinedHtml);

  // Generate combined Excel with all events
  try {
    const allEvents = [];
    recordingData.forEach((rec, idx) => {
      (rec.capturedEvents || []).forEach((event, eventIdx) => {
        allEvents.push({
          recordingIndex: idx + 1,
          recordingTime: new Date(rec.createdAt).toLocaleString('ko-KR'),
          issueEvent: rec.issue?.eventName || '',
          issueEventIndex: rec.issue?.eventIndex,  // Store issue event index
          eventIdx,  // Store current event index within recording
          ...event
        });
      });
    });
    const excelBuffer = await generateCombinedExcel(allEvents, recordingData);
    zip.file(`${baseFilename}.xlsx`, excelBuffer);
  } catch (error) {
    console.error('[QA Export] Failed to generate combined Excel:', error);
  }

  // Generate ZIP blob
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  // Download
  const filename = `${baseFilename}.zip`;
  downloadBlob(blob, filename);

  return { filename, size: blob.size, count: recordings.length };
}

/**
 * Generate combined HTML report with navigation
 * @param {Array} recordings - Recording data array
 * @param {string} excelFilename - Excel filename to reference in HTML
 */
function generateCombinedHTMLReport(recordings, excelFilename = 'all_events.xlsx') {
  const issueList = recordings.map((rec, idx) => {
    const issue = rec.issue || {};
    return `
      <div class="issue-nav-item ${idx === 0 ? 'active' : ''}" data-index="${idx}">
        <div class="issue-nav-index">#${idx + 1}</div>
        <div class="issue-nav-content">
          <div class="issue-nav-title">${escapeHtml(issue.eventName || '이벤트 미지정')}</div>
          <div class="issue-nav-meta">
            <span class="severity-badge severity-${issue.severity || 'medium'}">${issue.severity || 'medium'}</span>
            <span>${formatDuration(rec.duration || 0)}</span>
          </div>
          ${issue.summary ? `<div class="issue-nav-summary">${escapeHtml(issue.summary)}</div>` : ''}
        </div>
      </div>
    `;
  }).join('');

  const issueDetails = recordings.map((rec, idx) => {
    const issue = rec.issue || {};
    const capturedEvents = rec.capturedEvents || [];
    // Use eventIndex for exact identification (fallback to name-based search)
    const issueEventIndex = (issue.eventIndex !== undefined && issue.eventIndex !== null)
      ? issue.eventIndex
      : capturedEvents.findIndex(e => e.eventName === issue.eventName);
    const issueEvent = issueEventIndex >= 0 ? capturedEvents[issueEventIndex] : null;

    return `
      <div class="issue-detail ${idx === 0 ? 'active' : ''}" data-index="${idx}">
        <div class="issue-header">
          <h2>#${idx + 1}. ${escapeHtml(issue.summary || '요약 없음')}</h2>
          <div class="issue-meta">
            <span class="severity-badge severity-${issue.severity || 'medium'}">
              ${issue.severity === 'high' ? '높음' : issue.severity === 'low' ? '낮음' : '중간'}
            </span>
            <span class="timestamp">${new Date(rec.createdAt).toLocaleString('ko-KR')}</span>
          </div>
        </div>

        <div class="video-section">
          <video controls src="${rec.videoFilename}"></video>
          <div class="video-meta">녹화 시간: ${formatDuration(rec.duration || 0)}</div>
        </div>

        <div class="issue-content">
          <div class="info-card">
            <div class="info-card-header">이슈 상세</div>
            <div class="info-card-body">
              <dl>
                <dt>문제 이벤트</dt>
                <dd><code>${escapeHtml(issue.eventName || 'N/A')}</code></dd>
                <dt>현재 동작 (문제점)</dt>
                <dd>${escapeHtml(issue.currentBehavior || 'N/A')}</dd>
                <dt>기대 동작 (정상)</dt>
                <dd>${escapeHtml(issue.expectedBehavior || 'N/A')}</dd>
              </dl>
            </div>
          </div>

          ${issueEvent ? `
          <div class="info-card highlight">
            <div class="info-card-header">문제 이벤트 상세</div>
            <div class="info-card-body">
              <p><strong>발생 시점:</strong> 녹화 시작 후 ${formatTimestamp(issueEvent.timestamp)}</p>
              <p><strong>페이지:</strong> ${escapeHtml(issueEvent.url || 'N/A')}</p>
              ${Object.keys(issueEvent.params || {}).length > 0 ? `
              <table class="params-table">
                <thead><tr><th>파라미터</th><th>값</th></tr></thead>
                <tbody>
                  ${Object.entries(issueEvent.params || {}).map(([key, val]) => `
                    <tr>
                      <td>${escapeHtml(key)}</td>
                      <td>${escapeHtml(typeof val === 'object' ? (val.value || JSON.stringify(val)) : String(val))}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
              ` : ''}
            </div>
          </div>
          ` : ''}

          ${issue.verificationSteps?.length > 0 ? `
          <div class="info-card verification">
            <div class="info-card-header">수정 후 확인 방법</div>
            <div class="info-card-body">
              <ol>
                ${issue.verificationSteps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}
              </ol>
            </div>
          </div>
          ` : ''}

          <div class="info-card">
            <div class="info-card-header">캡처된 이벤트 (${capturedEvents.length}건)</div>
            <div class="info-card-body">
              <table class="events-table">
                <thead>
                  <tr><th>시간</th><th>이벤트</th><th>URL</th></tr>
                </thead>
                <tbody>
                  ${capturedEvents.slice(0, 20).map((e, eventIdx) => `
                    <tr class="${eventIdx === issueEventIndex ? 'issue-row' : ''}">
                      <td>${formatTimestamp(e.timestamp)}</td>
                      <td>${escapeHtml(e.eventName || 'Unknown')}</td>
                      <td>${escapeHtml(truncateUrl(e.url))}</td>
                    </tr>
                  `).join('')}
                  ${capturedEvents.length > 20 ? `
                    <tr><td colspan="3" style="text-align:center;color:#666;">... 외 ${capturedEvents.length - 20}건 (Excel 참조)</td></tr>
                  ` : ''}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>GA4 QA Report - ${recordings.length}개 이슈</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      height: 100vh;
      background: #1e1e1e;
      color: #d4d4d4;
    }

    /* Sidebar Navigation */
    .sidebar {
      width: 300px;
      background: #252526;
      border-right: 1px solid #3c3c3c;
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }
    .sidebar-header {
      padding: 16px;
      background: #2d2d2d;
      border-bottom: 1px solid #3c3c3c;
    }
    .sidebar-header h1 {
      font-size: 16px;
      color: #fff;
      margin-bottom: 4px;
    }
    .sidebar-header .meta {
      font-size: 12px;
      color: #9d9d9d;
    }
    .sidebar-content {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
    }

    .issue-nav-item {
      display: flex;
      gap: 10px;
      padding: 12px;
      border-radius: 6px;
      cursor: pointer;
      margin-bottom: 4px;
      border: 1px solid transparent;
      transition: all 0.2s;
    }
    .issue-nav-item:hover {
      background: #2d2d2d;
    }
    .issue-nav-item.active {
      background: #0e639c;
      border-color: #1177bb;
    }
    .issue-nav-index {
      width: 28px;
      height: 28px;
      background: #3c3c3c;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .issue-nav-item.active .issue-nav-index {
      background: #fff;
      color: #0e639c;
    }
    .issue-nav-content { flex: 1; min-width: 0; }
    .issue-nav-title {
      font-weight: 500;
      font-size: 13px;
      margin-bottom: 4px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .issue-nav-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 11px;
      color: #9d9d9d;
    }
    .issue-nav-summary {
      font-size: 11px;
      color: #9d9d9d;
      margin-top: 4px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* Severity badges */
    .severity-badge {
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 10px;
      font-weight: 600;
    }
    .severity-high { background: #5a2d2d; color: #f48771; }
    .severity-medium { background: #5a4d2d; color: #dcdcaa; }
    .severity-low { background: #2d5a3d; color: #4ec9b0; }

    /* Main Content */
    .main-content {
      flex: 1;
      overflow-y: auto;
      padding: 24px;
    }

    .issue-detail {
      display: none;
    }
    .issue-detail.active {
      display: block;
    }

    .issue-header {
      margin-bottom: 20px;
    }
    .issue-header h2 {
      font-size: 20px;
      color: #fff;
      margin-bottom: 8px;
    }
    .issue-meta {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .timestamp {
      font-size: 12px;
      color: #9d9d9d;
    }

    .video-section {
      background: #000;
      border-radius: 8px;
      overflow: hidden;
      margin-bottom: 20px;
    }
    .video-section video {
      width: 100%;
      max-height: 450px;
    }
    .video-meta {
      padding: 8px 12px;
      background: #1e1e1e;
      font-size: 12px;
      color: #9d9d9d;
      text-align: center;
    }

    .info-card {
      background: #252526;
      border-radius: 8px;
      margin-bottom: 16px;
      overflow: hidden;
    }
    .info-card-header {
      padding: 12px 16px;
      background: #2d2d2d;
      font-weight: 600;
      font-size: 14px;
      border-bottom: 1px solid #3c3c3c;
    }
    .info-card-body {
      padding: 16px;
    }
    .info-card.highlight {
      border: 1px solid #e65100;
    }
    .info-card.highlight .info-card-header {
      background: #3d2d1d;
      color: #ffb74d;
    }
    .info-card.verification .info-card-header {
      background: #1d3d2d;
      color: #4ec9b0;
    }
    .info-card.verification ol {
      margin-left: 20px;
    }
    .info-card.verification li {
      margin: 8px 0;
      line-height: 1.5;
    }

    dl dt {
      font-size: 12px;
      color: #9d9d9d;
      margin-top: 12px;
    }
    dl dt:first-child { margin-top: 0; }
    dl dd {
      margin-top: 4px;
      padding: 8px 12px;
      background: #1e1e1e;
      border-radius: 4px;
      line-height: 1.5;
    }

    code {
      background: #3d2d2d;
      color: #f48771;
      padding: 2px 8px;
      border-radius: 4px;
      font-family: 'Consolas', monospace;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    th, td {
      padding: 8px 12px;
      text-align: left;
      border-bottom: 1px solid #3c3c3c;
    }
    th {
      background: #2d2d2d;
      font-weight: 600;
      color: #9cdcfe;
    }
    .params-table td:first-child {
      width: 180px;
      color: #9cdcfe;
    }
    .params-table td:last-child {
      color: #ce9178;
    }
    .events-table .issue-row {
      background: #3d2d2d;
    }
    .events-table .issue-row td {
      color: #f48771;
    }

    /* Footer */
    .footer {
      padding: 16px;
      border-top: 1px solid #3c3c3c;
      font-size: 11px;
      color: #6d6d6d;
      text-align: center;
    }

    @media (max-width: 900px) {
      body { flex-direction: column; }
      .sidebar { width: 100%; height: auto; max-height: 200px; }
      .main-content { height: calc(100vh - 200px); }
    }
  </style>
</head>
<body>
  <div class="sidebar">
    <div class="sidebar-header">
      <h1>GA4 QA Report</h1>
      <div class="meta">${recordings.length}개 이슈 | ${new Date().toLocaleDateString('ko-KR')}</div>
    </div>
    <div class="sidebar-content">
      ${issueList}
    </div>
    <div class="footer">
      상세 이벤트 분석: ${excelFilename}
    </div>
  </div>

  <div class="main-content">
    ${issueDetails}
  </div>

  <script>
    // Navigation handling
    document.querySelectorAll('.issue-nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const index = item.dataset.index;

        // Update nav active state
        document.querySelectorAll('.issue-nav-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');

        // Update content active state
        document.querySelectorAll('.issue-detail').forEach(d => d.classList.remove('active'));
        document.querySelector(\`.issue-detail[data-index="\${index}"]\`).classList.add('active');
      });
    });
  </script>
</body>
</html>`;
}

/**
 * Generate combined Excel for multiple recordings
 * Uses excel-export.js utilities for consistent column structure
 */
async function generateCombinedExcel(allEvents, recordings) {
  const workbook = new ExcelJS.Workbook();

  // Summary sheet
  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.columns = [
    { header: '#', key: 'index', width: 5 },
    { header: 'Date', key: 'date', width: 20 },
    { header: 'Event', key: 'event', width: 20 },
    { header: 'Severity', key: 'severity', width: 10 },
    { header: 'Summary', key: 'summary', width: 40 },
    { header: 'Duration', key: 'duration', width: 10 },
    { header: 'Events', key: 'eventCount', width: 10 }
  ];

  const summaryHeader = summarySheet.getRow(1);
  summaryHeader.font = { bold: true };
  summaryHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E639C' } };
  summaryHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };

  recordings.forEach((rec, idx) => {
    const row = summarySheet.addRow({
      index: idx + 1,
      date: new Date(rec.createdAt).toLocaleString('ko-KR'),
      event: rec.issue?.eventName || 'N/A',
      severity: rec.issue?.severity || 'medium',
      summary: rec.issue?.summary || 'N/A',
      duration: formatDuration(rec.duration || 0),
      eventCount: (rec.capturedEvents || []).length
    });

    // Color by severity
    const severityCell = row.getCell('severity');
    if (rec.issue?.severity === 'high') {
      severityCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
      severityCell.font = { color: { argb: 'FF9C0006' } };
    } else if (rec.issue?.severity === 'low') {
      severityCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
      severityCell.font = { color: { argb: 'FF006100' } };
    }
  });

  // All Events sheet - use excel-export utilities for consistent column structure
  const eventsSheet = workbook.addWorksheet('All Events');

  // Build columns using excel-export utilities
  const { paramColumns, itemProperties, maxItemCount } = buildEventColumnsForQA(allEvents);
  const eventColumns = generateCombinedQAExcelColumns(paramColumns, itemProperties, maxItemCount);

  eventsSheet.columns = eventColumns;

  const eventsHeader = eventsSheet.getRow(1);
  eventsHeader.font = { bold: true };
  eventsHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };

  allEvents.forEach(event => {
    // Build base row data
    const rowData = {
      recordingIndex: event.recordingIndex,
      issueMarker: '',  // Will be set below if issue event
      videoTime: formatTimestamp(event.timestamp),  // MM:SS format for video sync
      eventName: event.eventName || 'Unknown'
    };

    // Highlight if this is the issue event (by index, not by name)
    const isIssueEvent = (event.issueEventIndex !== undefined && event.issueEventIndex !== null)
      ? event.eventIdx === event.issueEventIndex
      : event.eventName === event.issueEvent;  // Fallback for backwards compatibility

    if (isIssueEvent) {
      rowData.issueMarker = '!!';
    }

    // Add excel-export compatible columns (page_location, client_id, session_id, ep.*, items*_*)
    const eventRowData = buildEventRowDataForQA(event, paramColumns, itemProperties, maxItemCount);
    Object.assign(rowData, eventRowData);

    const row = eventsSheet.addRow(rowData);

    // Apply red highlighting for issue event
    if (isIssueEvent) {
      row.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
        cell.font = { color: { argb: 'FF9C0006' } };
      });
    }
  });

  return await workbook.xlsx.writeBuffer();
}

/**
 * Export video only (without ZIP)
 */
export function exportVideoOnly(blob, filename) {
  downloadBlob(blob, `${filename}.webm`);
}

/**
 * Export metadata only as JSON
 */
export function exportMetadataOnly(report, filename) {
  const metadata = {
    id: report.id,
    createdAt: new Date(report.createdAt).toISOString(),
    duration: report.duration,
    issue: report.issue,
    capturedEvents: report.capturedEvents,
    environment: report.environment
  };

  const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `${filename}.json`);
}
