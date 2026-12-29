/**
 * Server record: sends the inspected tab's GA4 events and clicks to the local record server.
 * All state lives in this panel, so closing the tab or DevTools ends the recording.
 */
import { clickIds, maskValue, requestIds, toClickRecord, toRecords } from '../../utils/record-mask.js';

const SERVER = 'http://127.0.0.1:8790';
const USED_NAMES_KEY = 'ga4_server_record_names';
const MAX_USED_NAMES = 50;

const seen = new Set();
const queue = [];  // one entry per request or click: { kind: 'events' | 'clicks', rows, recording }
const tabIds = new Set();  // ID values seen in this tab, which must not show in a scenario name
let elements;
let tabId;
// The latest recording: { from, to (Infinity while on), host, browser, memo, shownHost, scenario (null until it is named) }.
// Counts belong to it; rows queued for an older one are still sent.
let recording = null;
let page = { host: '', browser: '' };  // the inspected page, for the scenario name
let savedNames = [];  // hashes of the names given by the panels of every tab
let ownNames = [];  // hashes of the names given by this panel, which count even when they could not be saved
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
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[USED_NAMES_KEY]) return;
    savedNames = changes[USED_NAMES_KEY].newValue ?? [];
    render();
  });
  loadNames().then(render);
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

async function loadNames() {
  try {
    savedNames = (await chrome.storage.local.get(USED_NAMES_KEY))[USED_NAMES_KEY] ?? [];
  } catch (e) {
    console.warn('[GA4 Capture] Server record: used names not readable:', e.message);
  }
}

async function saveNames(names) {
  try {
    await chrome.storage.local.set({ [USED_NAMES_KEY]: names });
    savedNames = names;
  } catch (e) {
    console.warn('[GA4 Capture] Server record: scenario name not remembered:', e.message);
  }
}

/** FNV-1a. A name is remembered as this only, because its host can turn out to hold an ID; a collision just adds a number */
function hashName(name) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

const maskHost = (host) => maskValue(host, [...tabIds]);

/** Such as 20261228-1930_example.test_u1234_memo, with -2, -3 … before the memo when the name is taken */
function scenarioName({ from, host, browser, memo }) {
  const d = new Date(from);
  const [month, day, hour, minute] = [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0'));
  const base = [d.getFullYear() + month + day + '-' + hour + minute, maskHost(host), browser && 'u' + browser].filter(Boolean).join('_');
  for (let n = 1; ; n++) {
    const name = base + (n > 1 ? '-' + n : '') + (memo && '_' + memo);
    const hash = hashName(name);
    if (!savedNames.includes(hash) && !ownNames.includes(hash)) return name;
  }
}

/** Name a recording, or rename it; an earlier name stays taken, as rows may be stored under it. Its rows wait in the queue meanwhile; the lock keeps two panels from taking one name */
async function assignName(target) {
  target.scenario = null;
  const assign = async () => {
    await loadNames();
    target.shownHost = maskHost(target.host);
    const name = scenarioName(target);
    ownNames = [...ownNames, hashName(name)].slice(-MAX_USED_NAMES);
    await saveNames([...savedNames, hashName(name)].slice(-MAX_USED_NAMES));
    target.scenario = name;
  };
  try {
    await navigator.locks.request(USED_NAMES_KEY, assign);
  } catch (e) {
    console.warn('[GA4 Capture] Server record: named without a lock:', e.message);
    if (target.scenario === null) await assign();
  }
  if (maskHost(target.host) !== target.shownHost) return assignName(target);  // an ID was seen while saving
  render();
  flush();
}

/** Remember the ID values of a request or click; a recording whose name turns out to hold one is renamed */
function learnIds(readIds) {
  try {
    readIds().forEach((id) => tabIds.add(id));
  } catch {
    return;  // not readable: counted as failed when it is recorded
  }
  if (recording?.scenario && maskHost(recording.host) !== recording.shownHost) assignName(recording);
  render();
}

const isOn = () => recording?.to === Infinity;

/** Queue a captured request if this tab is being recorded */
export function recordRequest(request) {
  if (request.tabId !== tabId || seen.has(request.id)) return;
  learnIds(() => requestIds(request));
  if (!isOn() || Date.parse(request.timestamp) < recording.from) return;
  seen.add(request.id);
  try {
    const records = toRecords(request, recording.scenario);
    if (records.length > 0) queue.push({ kind: 'events', rows: records, recording });
  } catch (e) {
    console.error('[GA4 Capture] Server record: request not readable:', e.message);
    failed++;
  }
  render();
  flush();
}

/** Queue a click reported by content/click-capture.js if this tab is being recorded */
function recordClick(message, sender) {
  if (message?.type !== 'PAGE_CLICK' || sender.tab?.id !== tabId) return;
  const { click } = message;
  const pageUrl = sender.frameId === 0 ? click.url : sender.tab.url;
  learnIds(() => clickIds(click, pageUrl));
  // Judged by when it was made: a click can arrive just after the recording was switched off
  if (recording === null || click.time < recording.from || click.time > recording.to) return;
  try {
    queue.push({ kind: 'clicks', rows: [toClickRecord(click, { clickId: crypto.randomUUID(), tabId, scenario: recording.scenario, pageUrl })], recording });
  } catch (e) {
    console.error('[GA4 Capture] Server record: click not readable:', e.message);
    failed++;
  }
  render();
  flush();
}

function toggle() {
  if (isOn()) {
    recording.to = Date.now();
  } else {
    recording = { ...nextRecording(), to: Infinity, scenario: null };
    sentRequests = sentEvents = sentClicks = 0;
    assignName(recording);
  }
  render();
}

const nextRecording = () => ({ from: Date.now(), ...page, memo: elements.memo.value.trim() });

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
      const { kind, rows, recording: { scenario }, recording: sentFor } = queue[0];
      if (scenario === null) break;  // still being named
      if (maskHost(sentFor.host) !== sentFor.shownHost) {  // an earlier recording, whose host holds an ID seen since
        assignName(sentFor);
        break;
      }
      const response = await fetch(SERVER + '/' + kind, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [kind]: rows.map((row) => ({ ...row, scenario })) }),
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
      } else if (sentFor === recording) {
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
  const on = isOn();
  elements.toggle.textContent = on ? '서버 기록 끄기' : '서버 기록 켜기';
  elements.toggle.classList.toggle('btn-primary', !on);
  elements.toggle.classList.toggle('server-record-on', on);
  elements.memo.disabled = on;
  elements.name.textContent = on ? '기록 이름: ' + (recording.scenario ?? '정하는 중') : '추천 이름: ' + scenarioName(nextRecording());
  elements.status.textContent = connected ? '서버 연결됨' : '서버 연결 안 됨';
  elements.status.classList.toggle('server-record-error', !connected);
  elements.count.textContent = '탭 ' + tabId + ' · 보낸 요청 ' + sentRequests + '건 (이벤트 ' + sentEvents + '건) · 클릭 ' + sentClicks + '건' +
    (queue.length ? ' · 대기 ' + queue.length + '건' : '') + (failed ? ' · 실패 누적 ' + failed + '건' : '');
}
