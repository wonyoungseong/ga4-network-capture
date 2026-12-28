/**
 * Server record: sends the inspected tab's GA4 events and clicks to the local record server.
 * All state lives in this panel, so closing the tab or DevTools ends the recording.
 */
import { maskValue, toClickRecord, toRecords } from '../../utils/record-mask.js';

const SERVER = 'http://127.0.0.1:8790';
const USED_NAMES_KEY = 'ga4_server_record_names';
const MAX_USED_NAMES = 50;

const seen = new Set();
const queue = [];  // one entry per request or click: { kind: 'events' | 'clicks', rows, session }
let elements;
let tabId;
let startedAt = null;  // null while off
let scenario = '';
let page = { host: '', browser: '' };  // the inspected page, for the scenario name
let usedNames = [];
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
  elements.memo.addEventListener('input', render);
  chrome.devtools.network.onNavigated.addListener((url) => {
    page = { host: URL.canParse(url) ? new URL(url).hostname : '', browser: '' };
    render();
    readPage();
  });
  chrome.runtime.onMessage.addListener(recordClick);
  checkServer();
  readPage();
  setInterval(() => {
    checkServer();
    readPage();
  }, 3000);
  render();
}

/** Runs in the inspected page, so that only the last 4 digits of the _ga client ID ever leave it */
function pageInfo() {
  let browser = '';
  try {
    browser = /(?:^|;\s*)_ga=GA\d+\.[\d-]+\.\d+\.\d*(\d{4})(?:;|$)/.exec(document.cookie)?.[1] ?? '';
  } catch {
    // a sandboxed page has no cookies
  }
  return [location.hostname, browser];
}

/** Without an answer the last known page stays; onNavigated has already cleared what belonged to an earlier one */
function readPage() {
  chrome.devtools.inspectedWindow.eval('(' + pageInfo + ')()', (result) => {
    if (!Array.isArray(result)) return;
    const [host, browser] = result.map(String);
    // The page can tamper with the answer
    page = { host: /^[a-z0-9._:[\]-]{1,253}$/i.test(host) ? host : '', browser: /^\d{4}$/.test(browser) ? browser : '' };
    render();
  });
}

/** Names already given, shared by the panels of every tab */
function loadUsedNames() {
  try {
    const saved = JSON.parse(localStorage.getItem(USED_NAMES_KEY));
    if (Array.isArray(saved)) usedNames = saved;
  } catch {
    // no storage: this panel's own names still count
  }
  return usedNames;
}

function saveUsedName(name) {
  usedNames = [...loadUsedNames(), name].slice(-MAX_USED_NAMES);
  try {
    localStorage.setItem(USED_NAMES_KEY, JSON.stringify(usedNames));
  } catch (e) {
    console.warn('[GA4 Capture] Server record: scenario name not remembered:', e.message);
  }
}

/** Such as 20261228-1930_example.test_u1234_memo, with -2, -3 … before the memo when the name is taken */
function scenarioName(time) {
  const d = new Date(time);
  const [month, day, hour, minute] = [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0'));
  const base = [d.getFullYear() + month + day + '-' + hour + minute, maskValue(page.host), page.browser && 'u' + page.browser].filter(Boolean).join('_');
  const memo = elements.memo.value.trim();
  const used = loadUsedNames();
  for (let n = 1; ; n++) {
    const name = base + (n > 1 ? '-' + n : '') + (memo && '_' + memo);
    if (!used.includes(name)) return name;
  }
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
    startedAt = Date.now();
    scenario = scenarioName(startedAt);
    saveUsedName(scenario);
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
  elements.memo.disabled = on;
  elements.name.textContent = on ? '기록 이름: ' + scenario : '추천 이름: ' + scenarioName(Date.now());
  elements.status.textContent = connected ? '서버 연결됨' : '서버 연결 안 됨';
  elements.status.classList.toggle('server-record-error', !connected);
  elements.count.textContent = '탭 ' + tabId + ' · 보낸 요청 ' + sentRequests + '건 (이벤트 ' + sentEvents + '건) · 클릭 ' + sentClicks + '건' +
    (queue.length ? ' · 대기 ' + queue.length + '건' : '') + (failed ? ' · 실패 누적 ' + failed + '건' : '');
}
