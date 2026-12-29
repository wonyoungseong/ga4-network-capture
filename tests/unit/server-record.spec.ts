import { test, expect } from '@playwright/test';
import { initServerRecord, recordRequest } from '../../src/panel/modules/server-record.js';

const TAB = 7;
let id = 0;
const request = (over = {}) => ({
  id: String(++id), tabId: TAB, timestamp: new Date(Date.now()).toISOString(), postData: '',
  url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-T&en=e' + id, ...over
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const tickOnce = () => new Promise((resolve) => setImmediate(resolve));
const NAMES = 'ga4_server_record_names';

class FakeElement {
  textContent = ''; value = ''; disabled = false; click = () => {};
  classList = { toggle() {} };
  addEventListener(_: string, handler: () => void) { this.click = handler; }
}

/** The panel's Chrome APIs, with a page whose address and cookies a test can change */
function fakeChrome(page: { host: string; cookie: string | null }) {
  const saved: Record<string, any> = {};
  const listeners = { message: (_message: unknown, _sender: unknown) => {}, navigated: (_url: string) => {} };
  const chrome = {
    devtools: {
      inspectedWindow: {
        tabId: TAB,
        eval(code: string, done: (result: unknown, error?: unknown) => void) {
          if (page.cookie === null) return done(undefined, { isError: true });
          done(new Function('location', 'document', 'return ' + code)({ hostname: page.host }, { cookie: page.cookie }));
        }
      },
      network: { onNavigated: { addListener(handler: typeof listeners.navigated) { listeners.navigated = handler; } } }
    },
    runtime: { onMessage: { addListener(handler: typeof listeners.message) { listeners.message = handler; } } },
    storage: {
      local: {
        async get(key: string) { await tickOnce(); return { [key]: saved[key] }; },
        async set(items: object) { await tickOnce(); Object.assign(saved, items); }
      },
      onChanged: { addListener(_handler: unknown) {} }
    }
  };
  return { chrome, listeners, saved };
}
/** Runs one request after another, as the Web Locks API does for one name */
function fakeLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return { locks: { request: (_name: string, task: () => unknown) => (last = last.then(task)) } };
}
const fakeUi = () => ({ toggle: new FakeElement(), memo: new FakeElement(), name: new FakeElement(), status: new FakeElement(), count: new FakeElement() });
const navigatorBefore = globalThis.navigator;
const define = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

test('records only the switched-on tab and confirms every request with the server', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch };
  let tick = () => {};
  let online = true;
  let reply: (events: any[]) => [number, unknown] | Promise<[number, unknown]>;
  const stored = (events: any[]): [number, unknown] => [200, { stored: events.length, duplicates: 0 }];
  reply = stored;
  const received: string[] = [];
  const { chrome, listeners } = fakeChrome({ host: 'example.test', cookie: '' });
  const report = (message: unknown, sender: unknown) => listeners.message(message, sender);
  g.chrome = chrome;
  define('navigator', fakeLocks());
  g.setInterval = (handler: () => void) => { tick = handler; };
  g.fetch = async (url: string, init: any) => {
    if (!online) throw new Error('offline');
    if (url.endsWith('/health')) return Response.json({ service: 'ga4-record-server' });
    const kind = url.split('/').pop()!;
    const rows = JSON.parse(init.body)[kind];
    const [status, body] = await reply(rows);
    received.push(...rows.map((row: any) => row.scenario.split('_').at(-1) + ':' + (kind === 'clicks' ? row.path + ' ' + row.text : row.en)));
    return Response.json(body, { status });
  };

  try {
    const ui = fakeUi();
    const start = (memo: string) => { ui.memo.value = memo; ui.toggle.click(); };
    initServerRecord(ui);
    await settle();

    // Off: nothing is sent
    recordRequest(request());
    await settle();
    expect(received).toEqual([]);

    // On: another tab, an earlier request and a repeated request are left out
    start('A');
    const first = request();
    recordRequest(first);
    recordRequest(first);
    recordRequest(request({ tabId: 8 }));
    recordRequest(request({ timestamp: new Date(Date.now() - 60000).toISOString() }));
    await settle();
    expect(received).toEqual(['A:e' + first.id]);
    expect(ui.count.textContent).toContain('보낸 요청 1건 (이벤트 1건)');

    // Requests queued under A are sent as A and not counted for B
    online = false;
    const queued = request();
    recordRequest(queued);
    await settle();
    expect(ui.status.textContent).toBe('서버 연결 안 됨');
    ui.toggle.click();
    start('B');
    online = true;
    tick();
    await settle();
    expect(received.at(-1)).toBe('A:e' + queued.id);
    expect(ui.count.textContent).toContain('보낸 요청 0건');

    // A send that finishes after the switch counts for neither
    let release = () => {};
    reply = (events) => new Promise((resolve) => { release = () => resolve(stored(events)); });
    recordRequest(request());
    await settle();
    ui.toggle.click();
    start('C');
    release();
    await settle();
    expect(ui.count.textContent).toContain('보낸 요청 0건');

    // A rejection that arrives after the switch is still shown
    reply = (events) => new Promise((resolve) => { release = () => resolve([400, {}]); });
    recordRequest(request());
    await settle();
    ui.toggle.click();
    start('D');
    release();
    await settle();
    expect(ui.count.textContent).toContain('보낸 요청 0건');
    expect(ui.count.textContent).toContain('실패 누적 1건');

    // Not confirmed (odd 200, 500): kept and sent again. Rejected (400): dropped and shown
    for (const bad of [[200, {}], [200, { stored: 0, duplicates: 0 }], [500, {}]] as [number, unknown][]) {
      reply = () => bad;
      recordRequest(request());
      await settle();
      expect(ui.count.textContent).toContain('대기 1건');
      reply = stored;
      tick();
      await settle();
      expect(ui.count.textContent).not.toContain('대기');
    }
    expect(ui.count.textContent).toContain('보낸 요청 3건');
    reply = () => [400, {}];
    recordRequest(request());
    await settle();
    expect(ui.count.textContent).toContain('실패 누적 2건');

    // Clicks: only this tab's, only while recording; a click in a frame gets the address of the tab's page
    reply = stored;
    received.length = 0;
    const click = (text: string, over = {}) => ({
      type: 'PAGE_CLICK',
      click: { time: Date.now(), url: 'https://example.com/own', tag: 'a', id: '', classes: '', steps: [], text, attributes: [], x: 1, y: 2, href: '', ...over }
    });
    const from = (tabId: number, frameId = 0) => ({ tab: { id: tabId, url: 'https://example.com/tab' }, frameId });
    report(click('top'), from(TAB));
    report(click('frame'), from(TAB, 3));
    report(click('other tab'), from(8));
    report(click('too early', { time: Date.now() - 60000 }), from(TAB));
    report({ type: 'something else' }, from(TAB));
    report(click('no tab'), {});
    await settle();
    expect(received).toEqual(['D:/own top', 'D:/tab frame']);
    expect(ui.count.textContent).toContain('클릭 2건');
    expect(ui.count.textContent).toContain('보낸 요청 3건');
    const made = click('made before the stop');
    await settle();
    ui.toggle.click();
    await settle();
    report(click('off'), from(TAB));
    report(made, from(TAB));
    await settle();
    expect(received.slice(2)).toEqual(['D:/own made before the stop']);
    start('E');
    expect(ui.count.textContent).toContain('클릭 0건');
  } finally {
    Object.assign(g, original);
    delete g.chrome;
    define('navigator', navigatorBefore);
  }
});

test('names each recording by its start time, host and browser, with an optional memo', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch, Date };
  let now = new Date(2026, 11, 28, 19, 30, 5).getTime();
  let tick = () => {};
  const page = { host: 'example.test', cookie: 'a=1; _ga=GA1.1.1234567890.1700001234; _ga_X=GS2.1.s1' as string | null };
  const { chrome, listeners, saved } = fakeChrome(page);
  g.chrome = chrome;
  define('navigator', fakeLocks());
  g.setInterval = (handler: () => void) => { tick = handler; };
  g.fetch = async () => { throw new Error('offline'); };
  g.Date = class extends original.Date {
    constructor(...args: any[]) { super(...(args.length ? args : [now]) as [number]); }
    static now() { return now; }
  };

  try {
    const ui = fakeUi();
    initServerRecord(ui);
    const shown = () => ui.name.textContent;
    const on = async () => { ui.toggle.click(); await settle(); return shown(); };
    const off = () => { ui.toggle.click(); return shown(); };

    // Shown before the start, and only the last 4 digits of the client ID
    expect(shown()).toBe('추천 이름: 20261228-1930_example.test_u1234');
    expect(await on()).toBe('기록 이름: 20261228-1930_example.test_u1234');
    expect(ui.memo.disabled).toBe(true);

    // The same minute gets another name, also with a memo and in a panel that knows only the storage
    expect(off()).toBe('추천 이름: 20261228-1930_example.test_u1234-2');
    await on();
    ui.memo.value = ' 장바구니 ';
    expect(off()).toBe('추천 이름: 20261228-1930_example.test_u1234_장바구니');
    await on();
    expect(off()).toBe('추천 이름: 20261228-1930_example.test_u1234-2_장바구니');
    expect(saved[NAMES]).toHaveLength(3);

    // A later start gets its own time, not the one last shown
    ui.memo.value = '';
    now += 60000;
    expect(await on()).toBe('기록 이름: 20261228-1931_example.test_u1234');
    now += 60000;
    expect(off()).toBe('추천 이름: 20261228-1932_example.test_u1234');

    // What cannot be read is left out, and the recording still starts
    for (const cookie of ['', '_ga=member-0099', '_ga=GA1.1.amp-AbC1234', 'x_ga=GA1.1.1.1700001234']) {
      page.cookie = cookie;
      tick();
      expect(shown()).toBe('추천 이름: 20261228-1932_example.test');
    }
    page.cookie = '_ga=GA1.2-2.1234567890.1700005678';
    tick();
    expect(shown()).toBe('추천 이름: 20261228-1932_example.test_u5678');
    page.cookie = null;
    listeners.navigated('https://other.test/path?user_id=1');
    expect(shown()).toBe('추천 이름: 20261228-1932_other.test');
    listeners.navigated('about:blank');
    expect(await on()).toBe('기록 이름: 20261228-1932');
    off();

    // The host goes through the mask; a page that answers with something else adds nothing
    listeners.navigated('https://' + 'a1'.repeat(16) + '.example.test/');
    expect(shown()).toBe('추천 이름: 20261228-1932_[masked]');
    chrome.devtools.inspectedWindow.eval = (_code, done) => done(['example.test', '1234567890.1700001234']);
    tick();
    expect(shown()).toBe('추천 이름: 20261228-1932_example.test');

    chrome.devtools.inspectedWindow.eval = (_code, done) => done(['any text a page likes', '1234']);
    tick();
    expect(shown()).toBe('추천 이름: 20261228-1932_u1234');
    chrome.devtools.inspectedWindow.eval = (_code, done) => done(['example.test', '']);
    tick();

    // When names can be read but not saved, or there is no lock, it still starts and avoids this panel's own names
    chrome.storage.local.set = async () => { throw new Error('quota'); };
    define('navigator', {});
    expect(await on()).toBe('기록 이름: 20261228-1932_example.test');
    expect(off()).toBe('추천 이름: 20261228-1932_example.test-2');
  } finally {
    Object.assign(g, original);
    delete g.chrome;
    define('navigator', navigatorBefore);
  }
});

test('keeps an ID value that is part of the host out of the name', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch };
  const page = { host: 'member123.example.test', cookie: '' };
  const { chrome, listeners, saved } = fakeChrome(page);
  g.chrome = chrome;
  define('navigator', fakeLocks());
  let tick = () => {};
  g.setInterval = (handler: () => void) => { tick = handler; };
  let online = true;
  const sent: any[] = [];
  g.fetch = async (url: string, init: any) => {
    if (!online) throw new Error('offline');
    if (url.endsWith('/health')) return Response.json({ service: 'ga4-record-server' });
    const rows = Object.values(JSON.parse(init.body)).flat();
    sent.push(...rows);
    return Response.json({ stored: rows.length, duplicates: 0 });
  };
  const withUid = (uid: string) => request({ url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-T&en=e&uid=' + uid });

  try {
    // Seen while recording: the row that carries the ID already goes out under the new name
    const ui = fakeUi();
    initServerRecord(ui);
    await settle();
    ui.toggle.click();
    recordRequest(withUid('member123'));
    await settle();
    expect(ui.name.textContent).toMatch(/^기록 이름: \d{8}-\d{4}_\[masked\]$/);
    recordRequest(request());
    await settle();
    expect(sent).toHaveLength(2);
    expect(new Set(sent.map((row) => row.scenario)).size).toBe(1);
    expect(JSON.stringify([sent, saved])).not.toContain('member123');

    // Seen after the name was settled: renamed
    page.host = 'member456.example.test';
    listeners.navigated('https://member456.example.test/');
    ui.toggle.click();
    ui.toggle.click();
    await settle();
    expect(ui.name.textContent).toContain('member456');
    listeners.message({ type: 'PAGE_CLICK', click: { time: Date.now(), url: 'https://member456.example.test/?user_id=member456', tag: 'a', id: '', classes: '', steps: [], text: '', attributes: [], x: 1, y: 2, href: '' } }, { tab: { id: TAB }, frameId: 0 });
    await settle();
    expect(sent).toHaveLength(3);
    expect(JSON.stringify([sent, saved, ui.name.textContent])).not.toContain('member456');

    // Seen before the start: never named after it
    ui.toggle.click();
    page.host = 'member789.example.test';
    listeners.navigated('https://member789.example.test/');
    recordRequest(withUid('member789'));
    expect(ui.name.textContent).toContain('[masked]');

    // Seen in a later recording, while rows of an earlier one still wait for the server
    page.host = 'member321.example.test';
    listeners.navigated('https://member321.example.test/');
    online = false;
    tick();
    await settle();
    sent.length = 0;
    ui.toggle.click();
    recordRequest(request());
    await settle();
    expect(ui.name.textContent).toContain('member321');
    ui.toggle.click();
    ui.toggle.click();
    recordRequest(withUid('member321'));
    await settle();
    expect(sent).toHaveLength(0);
    online = true;
    tick();
    await settle();
    expect(sent).toHaveLength(2);
    expect(new Set(sent.map((row) => row.scenario)).size).toBe(2);
    expect(JSON.stringify([sent, saved])).not.toContain('member321');
  } finally {
    Object.assign(g, original);
    delete g.chrome;
    define('navigator', navigatorBefore);
  }
});

/** Two panels of one browser: each page loads its own copy of the module */
function loadPanels() {
  const file = require.resolve('../../src/panel/modules/server-record.js');
  return [1, 2].map(() => {
    delete require.cache[file];
    const ui = fakeUi();
    const panel = require(file);
    panel.initServerRecord(ui);
    return { ui, record: panel.recordRequest };
  });
}

test('gives two panels that start together different names', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch };
  const { chrome, saved } = fakeChrome({ host: 'example.test', cookie: '' });
  g.chrome = chrome;
  define('navigator', fakeLocks());
  g.setInterval = () => {};
  g.fetch = async () => { throw new Error('offline'); };
  try {
    const panels = loadPanels();
    await settle();
    panels.forEach(({ ui }) => ui.toggle.click());
    await settle();
    const [one, two] = panels.map(({ ui }) => ui.name.textContent);
    expect(one).toMatch(/^기록 이름: \d{8}-\d{4}_example\.test$/);
    expect(two).toBe(one + '-2');
    expect(saved[NAMES]).toHaveLength(2);
  } finally {
    Object.assign(g, original);
    delete g.chrome;
    define('navigator', navigatorBefore);
  }
});

test('keeps a name taken after its recording was renamed', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch };
  const { now } = Date;
  const time = now();
  g.chrome = fakeChrome({ host: 'member123.example.test', cookie: '' }).chrome;
  define('navigator', fakeLocks());
  g.setInterval = () => {};
  const sent: string[] = [];
  g.fetch = async (url: string, init: any) => {
    if (url.endsWith('/health')) return Response.json({ service: 'ga4-record-server' });
    const rows = JSON.parse(init.body).events;
    sent.push(...rows.map((row: any) => row.scenario));
    return Response.json({ stored: rows.length, duplicates: 0 });
  };
  try {
    Date.now = () => time;  // both start in the same minute
    const [one, two] = loadPanels();
    await settle();
    one.ui.toggle.click();
    one.record(request());
    await settle();
    one.record(request({ url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-T&en=e&uid=member123' }));
    await settle();
    expect(sent[0]).toMatch(/_member123\.example\.test$/);
    expect(sent[1]).toMatch(/_\[masked\]$/);
    two.ui.toggle.click();
    await settle();
    expect(two.ui.name.textContent).toBe('기록 이름: ' + sent[0] + '-2');
  } finally {
    Date.now = now;
    Object.assign(g, original);
    delete g.chrome;
    define('navigator', navigatorBefore);
  }
});
