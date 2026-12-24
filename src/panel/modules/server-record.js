/**
 * Server record: sends the inspected tab's GA4 events to the local record server.
 * All state lives in this panel, so closing the tab or DevTools ends the recording.
 */
import { toRecords } from '../../utils/record-mask.js';

const SERVER = 'http://127.0.0.1:8790';

const tabId = chrome.devtools.inspectedWindow.tabId;
const seen = new Set();
const queue = [];  // one entry per request: its event records
let elements;
let startedAt = null;  // null while off
let scenario = '';
let connected = false;
let flushing = false;
let sentRequests = 0;
let sentEvents = 0;
let failed = 0;

export function initServerRecord(deps) {
  elements = deps;
  elements.toggle.addEventListener('click', toggle);
  checkServer();
  setInterval(checkServer, 3000);
  render();
}

/** Queue a captured request if this tab is being recorded */
export function recordRequest(request) {
  if (startedAt === null || request.tabId !== tabId) return;
  if (Date.parse(request.timestamp) < startedAt || seen.has(request.id)) return;
  seen.add(request.id);
  try {
    const records = toRecords(request, scenario);
    if (records.length > 0) queue.push(records);
  } catch (e) {
    console.error('[GA4 Capture] Server record: request not readable:', e.message);
    failed++;
  }
  render();
  flush();
}

function toggle() {
  if (startedAt !== null) {
    startedAt = null;
  } else {
    scenario = elements.scenario.value.trim();
    if (!scenario) {
      elements.scenario.focus();
      return;
    }
    startedAt = Date.now();
    sentRequests = sentEvents = failed = 0;
  }
  render();
}

async function checkServer() {
  try {
    const response = await fetch(SERVER + '/health', { signal: AbortSignal.timeout(2000) });
    connected = (await response.json()).service === 'ga4-record-server';
  } catch {
    connected = false;
  }
  render();
  flush();
}

/** Send queued requests in order; what the server did not confirm stays queued for the next check */
async function flush() {
  if (flushing || !connected) return;
  flushing = true;
  try {
    while (queue.length > 0) {
      const response = await fetch(SERVER + '/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: queue[0] }),
        signal: AbortSignal.timeout(5000)
      });
      if (response.status >= 500) throw new Error('HTTP ' + response.status);
      const events = queue.shift();
      if (response.ok) {
        sentRequests++;
        sentEvents += events.length;
      } else {
        failed++;
      }
      render();
    }
  } catch (e) {
    console.warn('[GA4 Capture] Server record: send failed, will retry:', e.message);
    connected = false;
  }
  flushing = false;
  render();
}

function render() {
  const on = startedAt !== null;
  elements.toggle.textContent = on ? '서버 기록 끄기' : '서버 기록 켜기';
  elements.toggle.classList.toggle('btn-primary', !on);
  elements.toggle.classList.toggle('server-record-on', on);
  elements.scenario.disabled = on;
  elements.status.textContent = connected ? '서버 연결됨' : '서버 연결 안 됨';
  elements.status.classList.toggle('server-record-error', !connected);
  elements.count.textContent = '탭 ' + tabId + ' · 보낸 요청 ' + sentRequests + '건 (이벤트 ' + sentEvents + '건)' +
    (queue.length ? ' · 대기 ' + queue.length + '건' : '') + (failed ? ' · 실패 ' + failed + '건' : '');
}
