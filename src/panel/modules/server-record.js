/**
 * Server record: sends the inspected tab's GA4 events and clicks to the local record server.
 * All state lives in this panel, so closing the tab or DevTools ends the recording.
 */
import { toClickRecord, toRecords } from '../../utils/record-mask.js';

const SERVER = 'http://127.0.0.1:8790';

const seen = new Set();
const queue = [];  // one entry per request or click: { kind: 'events' | 'clicks', rows, session }
let elements;
let tabId;
let startedAt = null;  // null while off
let scenario = '';
let clickPeriod = null;  // the latest recording: { from, to, scenario, session }
let session = 0;  // counts belong to the latest recording; older queued requests are still sent
let connected = false;
let flushing = false;
let sentRequests = 0;
let sentEvents = 0;
let sentClicks = 0;
let failed = 0;  // for the life of the panel, so a rejected request never goes unseen

export function initServerRecord(deps) {
  elements = deps;
  tabId = chrome.devtools.inspectedWindow.tabId;
  elements.toggle.addEventListener('click', toggle);
  chrome.runtime.onMessage.addListener(recordClick);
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
    if (records.length > 0) queue.push({ kind: 'events', rows: records, session });
  } catch (e) {
    console.error('[GA4 Capture] Server record: request not readable:', e.message);
    failed++;
  }
  render();
  flush();
}

/** Queue a click reported by content/click-capture.js if this tab is being recorded */
function recordClick(message, sender) {
  if (message?.type !== 'PAGE_CLICK' || clickPeriod === null || sender.tab?.id !== tabId) return;
  const { click } = message;
  const { from, to, scenario, session } = clickPeriod;
  // Judged by when it was made: a click can arrive just after the recording was switched off
  if (click.time < from || click.time > to) return;
  try {
    const pageUrl = sender.frameId === 0 ? click.url : sender.tab.url;
    queue.push({ kind: 'clicks', rows: [toClickRecord(click, { clickId: crypto.randomUUID(), tabId, scenario, pageUrl })], session });
  } catch (e) {
    console.error('[GA4 Capture] Server record: click not readable:', e.message);
    failed++;
  }
  render();
  flush();
}

function toggle() {
  if (startedAt !== null) {
    startedAt = null;
    clickPeriod.to = Date.now();
  } else {
    scenario = elements.scenario.value.trim();
    if (!scenario) {
      elements.scenario.focus();
      return;
    }
    startedAt = Date.now();
    session++;
    clickPeriod = { from: startedAt, to: Infinity, scenario, session };
    sentRequests = sentEvents = sentClicks = 0;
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

/** Send queued requests and clicks in order; what the server did not confirm stays queued for the next check */
async function flush() {
  if (flushing || !connected) return;
  flushing = true;
  try {
    while (queue.length > 0) {
      const { kind, rows, session: sentSession } = queue[0];
      const response = await fetch(SERVER + '/' + kind, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [kind]: rows }),
        signal: AbortSignal.timeout(5000)
      });
      if (response.status >= 500) throw new Error('HTTP ' + response.status);
      if (response.ok) {
        const { stored, duplicates } = await response.json();
        if (stored + duplicates !== rows.length) throw new Error('not confirmed as stored');
      }
      queue.shift();
      if (!response.ok) {
        failed++;
      } else if (sentSession === session) {
        if (kind === 'clicks') {
          sentClicks++;
        } else {
          sentRequests++;
          sentEvents += rows.length;
        }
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
  elements.count.textContent = '탭 ' + tabId + ' · 보낸 요청 ' + sentRequests + '건 (이벤트 ' + sentEvents + '건) · 클릭 ' + sentClicks + '건' +
    (queue.length ? ' · 대기 ' + queue.length + '건' : '') + (failed ? ' · 실패 누적 ' + failed + '건' : '');
}
