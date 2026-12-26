import { test, expect } from '@playwright/test';
import { initServerRecord, recordRequest } from '../../src/panel/modules/server-record.js';

const TAB = 7;
let id = 0;
const request = (over = {}) => ({
  id: String(++id), tabId: TAB, timestamp: new Date(Date.now()).toISOString(), postData: '',
  url: 'https://www.google-analytics.com/g/collect?v=2&tid=G-T&en=e' + id, ...over
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

class FakeElement {
  textContent = ''; value = ''; disabled = false; click = () => {};
  classList = { toggle() {} };
  addEventListener(_: string, handler: () => void) { this.click = handler; }
  focus() {}
}

test('records only the switched-on tab and confirms every request with the server', async () => {
  const g = globalThis as any;
  const original = { setInterval: g.setInterval, fetch: g.fetch };
  let tick = () => {};
  let online = true;
  let reply: (events: any[]) => [number, unknown] | Promise<[number, unknown]>;
  const stored = (events: any[]): [number, unknown] => [200, { stored: events.length, duplicates: 0 }];
  reply = stored;
  const received: string[] = [];
  let report = (_message: unknown, _sender: unknown) => {};
  g.chrome = {
    devtools: { inspectedWindow: { tabId: TAB } },
    runtime: { onMessage: { addListener(handler: typeof report) { report = handler; } } }
  };
  g.setInterval = (handler: () => void) => { tick = handler; };
  g.fetch = async (url: string, init: any) => {
    if (!online) throw new Error('offline');
    if (url.endsWith('/health')) return Response.json({ service: 'ga4-record-server' });
    const kind = url.split('/').pop()!;
    const rows = JSON.parse(init.body)[kind];
    const [status, body] = await reply(rows);
    received.push(...rows.map((row: any) => row.scenario + ':' + (kind === 'clicks' ? row.path + ' ' + row.text : row.en)));
    return Response.json(body, { status });
  };

  try {
    const ui = { toggle: new FakeElement(), scenario: new FakeElement(), status: new FakeElement(), count: new FakeElement() };
    const start = (name: string) => { ui.scenario.value = name; ui.toggle.click(); };
    initServerRecord(ui);
    await settle();

    // Off, or no scenario name: nothing is sent
    recordRequest(request());
    ui.toggle.click();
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
  }
});
