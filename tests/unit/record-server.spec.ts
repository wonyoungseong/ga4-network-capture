import { test, expect } from '@playwright/test';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const ORIGIN = 'chrome-extension://' + 'a'.repeat(32);
const event = (over = {}) => ({
  requestId: '1-42', eventIndex: 0, tabId: 7, scenario: 'S1', time: '2026-12-24T01:00:00.000Z',
  tid: 'G-TEST', en: 'page_view', path: '/', dt: '홈', params: { a: 1 }, items: [], ...over
});

let dir: string;
let server: http.Server;

async function start() {
  const { createRecordServer } = await import('../../record-server/server.mjs');
  server = createRecordServer(dir);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
}
const stop = () => new Promise((resolve) => server.close(resolve));

function call(method: string, url: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const { port } = server.address() as { port: number };
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers, agent: false }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk)).on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const post = (events: unknown, origin = ORIGIN) => call('POST', '/events', { origin }, { events });
const click = (over = {}) => ({
  clickId: 'c1', tabId: 7, scenario: 'S1', time: '2026-12-24T01:00:00.000Z', path: '/', tag: 'a', id: '', class: '',
  selector: 'a', text: '구매', attributes: { 'ap-click-area': 'gnb' }, x: 10, y: 20, href: '', ...over
});
const postClicks = (clicks: unknown, origin = ORIGIN) => call('POST', '/clicks', { origin }, { clicks });

test.beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ga4-record-'));
  await start();
});
test.afterEach(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true });
});

test('stores each event once, also after a restart', async () => {
  expect((await post([event(), event(), event({ eventIndex: 1 })])).json).toEqual({ stored: 2, duplicates: 1 });
  await stop();
  await start();
  expect((await post([event(), event({ requestId: '1-43' })])).json).toEqual({ stored: 1, duplicates: 1 });
  expect((await call('GET', '/events')).json.count).toBe(3);
});

test('writes one file per local day and recovers from a cut-off line', async () => {
  await post([event({ time: new Date(2026, 11, 24, 0, 5).toISOString() }), event({ requestId: '2-1', time: new Date(2026, 11, 25, 0, 5).toISOString() })]);
  expect(fs.readdirSync(dir).sort()).toEqual(['ga4-2026-12-24.jsonl', 'ga4-2026-12-25.jsonl']);
  await stop();
  fs.appendFileSync(path.join(dir, 'ga4-2026-12-25.jsonl'), '{"requestId":"3-');
  await start();
  await post([event({ requestId: '3-1', time: new Date(2026, 11, 25, 1, 0).toISOString() })]);
  expect((await call('GET', '/events?date=2026-12-25')).json.events.map((e: any) => e.requestId)).toEqual(['2-1', '3-1']);
});

test('filters by tab and scenario', async () => {
  await post([event(), event({ requestId: '2', tabId: 8 }), event({ requestId: '3', scenario: '장바구니 담기' })]);
  expect((await call('GET', '/events?tabId=8')).json.count).toBe(1);
  expect((await call('GET', '/events?tabId=7&scenario=' + encodeURIComponent('장바구니 담기'))).json.events[0].requestId).toBe('3');
});

test('rejects web pages, rebound hosts and malformed events, and drops unknown fields', async () => {
  expect((await post([event()], 'https://example.com')).status).toBe(403);
  expect((await call('POST', '/events', {}, { events: [event()] })).status).toBe(403);
  expect((await call('GET', '/events', { origin: 'https://example.com' })).status).toBe(403);
  expect((await call('GET', '/events', { host: 'evil.example:8790' })).status).toBe(403);
  expect((await post([event({ tabId: '7' })])).status).toBe(400);
  expect((await post('x')).status).toBe(400);
  await post([event({ cid: 'secret' })]);
  expect((await call('GET', '/events')).json.events).toEqual([event()]);
});

test('attaches to each click the events its tab sent within the window', async () => {
  const at = (seconds: number) => new Date(Date.parse('2026-12-24T01:00:00.000Z') + seconds * 1000).toISOString();
  await post([
    event({ requestId: 'before', time: at(-0.001) }), event({ requestId: 'same', time: at(0) }),
    event({ requestId: 'edge', time: at(3), scenario: 'S2' }), event({ requestId: 'late', time: at(3.001) }),
    event({ requestId: 'other-tab', tabId: 8, time: at(1) })
  ]);
  expect((await postClicks([click(), click(), click({ clickId: 'c2', time: at(60) })])).json).toEqual({ stored: 2, duplicates: 1 });
  const { json } = await call('GET', '/clicks');
  expect(json).toMatchObject({ count: 2, window: 3 });
  expect(json.clicks[0]).toEqual({ ...click(), noEvent: false, events: [event({ requestId: 'same', time: at(0) }), event({ requestId: 'edge', time: at(3), scenario: 'S2' })] });
  expect(json.clicks[1]).toMatchObject({ clickId: 'c2', noEvent: true, events: [] });
  const ids = async (window: string) => (await call('GET', '/clicks?window=' + window)).json.clicks[0].events.map((e: any) => e.requestId);
  expect(await ids('0.5')).toEqual(['same']);
  expect(await ids('4')).toEqual(['same', 'edge', 'late']);
  for (const bad of ['0', '-1', 'x', '', '3601']) expect((await call('GET', '/clicks?window=' + bad)).status).toBe(400);
});

test('filters clicks, keeps them out of /events, and follows a window past midnight', async () => {
  const late = new Date(2026, 11, 24, 23, 59, 59).toISOString();
  await postClicks([click({ time: late }), click({ clickId: 'c2', tabId: 8 }), click({ clickId: 'c3', scenario: '장바구니 담기', time: new Date(2026, 11, 25, 12).toISOString() })]);
  await post([event({ time: new Date(2026, 11, 25, 0, 0, 1).toISOString() })]);
  const ids = async (query: string) => (await call('GET', '/clicks?' + query)).json.clicks.map((c: any) => c.clickId);
  expect(await ids('tabId=8')).toEqual(['c2']);
  expect(await ids('tabId=7&scenario=' + encodeURIComponent('장바구니 담기'))).toEqual(['c3']);
  expect(await ids('date=2026-12-25')).toEqual(['c3']);
  expect((await call('GET', '/clicks?date=2026-12-24&tabId=7')).json.clicks[0]).toMatchObject({ clickId: 'c1', noEvent: false });
  expect((await call('GET', '/events')).json.count).toBe(1);
  await stop();
  await start();
  expect((await postClicks([click({ time: late })])).json).toEqual({ stored: 0, duplicates: 1 });
});

test('applies the same checks to clicks as to events', async () => {
  expect((await postClicks([click()], 'https://example.com')).status).toBe(403);
  expect((await call('POST', '/clicks', {}, { clicks: [click()] })).status).toBe(403);
  expect((await postClicks([click({ x: '1' })])).status).toBe(400);
  expect((await postClicks([event()])).status).toBe(400);
  await postClicks([click({ value: 'typed' })]);
  expect((await call('GET', '/clicks')).json.clicks[0]).toEqual({ ...click(), noEvent: true, events: [] });
});

test('finds events and clicks between from and to, in local time unless a zone is given', async () => {
  const at = (minute: number, second = 0) => new Date(2026, 11, 28, 19, minute, second).toISOString();
  await post([event({ requestId: 'a', time: at(29, 59) }), event({ requestId: 'b', time: at(30) }), event({ requestId: 'c', scenario: 'S2', time: at(45) }), event({ requestId: 'd', time: at(45, 1) })]);
  await postClicks([click({ clickId: 'k1', time: at(29) }), click({ clickId: 'k2', time: at(44, 59) })]);
  const ids = async (query: Record<string, string>) => (await call('GET', '/events?' + new URLSearchParams(query))).json.events.map((e: any) => e.requestId);
  expect(await ids({ from: '2026-12-28T19:30', to: '2026-12-28T19:45' })).toEqual(['b', 'c']);
  expect(await ids({ from: '2026-12-28 19:30:01' })).toEqual(['c', 'd']);
  expect(await ids({ to: '2026-12-28T19:29:59.000' })).toEqual(['a']);
  expect(await ids({ from: at(30), to: at(30) })).toEqual(['b']);
  const shifted = new Date(Date.parse(at(45)) + 9 * 3600000).toISOString().slice(0, 19) + '+09:00';
  expect(await ids({ from: shifted })).toEqual(['c', 'd']);
  expect(await ids({ from: '2026-12-28T19:30', scenario: 'S1', date: '2026-12-28', tabId: '7' })).toEqual(['b', 'd']);
  expect(await ids({ from: '2026-12-28T19:30', date: '2026-12-27' })).toEqual([]);

  // The range picks the clicks; a click keeps the events of its window
  const { json } = await call('GET', '/clicks?from=2026-12-28T19:30&to=2026-12-28T19:44:59');
  expect(json.clicks.map((c: any) => [c.clickId, c.events.map((e: any) => e.requestId)])).toEqual([['k2', ['c', 'd']]]);

  for (const bad of ['', 'x', '2026-12-28', '19:30', '2026-02-30T10:00', '2026-13-01T10:00', '2026-12-28T25:00', '2026-12-28T19:60', '2026-12-28T19:30+09:00', '1798453800000']) {
    for (const route of ['/events', '/clicks']) {
      for (const name of ['from', 'to']) expect((await call('GET', route + '?' + name + '=' + bad.replace(' ', '%20'))).status, name + '=' + bad).toBe(400);
    }
  }
  expect((await call('GET', '/events?from=2026-12-28T20:00&to=2026-12-28T19:00')).status).toBe(400);
});

test('lists each scenario with its first and last time and its counts', async () => {
  expect((await call('GET', '/scenarios')).json).toEqual({ count: 0, scenarios: [] });
  await post([
    event({ scenario: 'later', time: '2026-12-26T01:00:00.000Z' }),
    event({ requestId: '2', time: '2026-12-25T01:00:00.000Z' }), event({ requestId: '3', time: '2026-12-24T01:00:00.000Z' })
  ]);
  await postClicks([click({ time: '2026-12-24T00:59:00.000Z' }), click({ clickId: 'c2', scenario: 'clicks only', time: '2026-12-27T01:00:00.000Z' })]);
  expect((await call('GET', '/scenarios')).json).toEqual({
    count: 3,
    scenarios: [
      { scenario: 'S1', firstTime: '2026-12-24T00:59:00.000Z', lastTime: '2026-12-25T01:00:00.000Z', events: 2, clicks: 1 },
      { scenario: 'later', firstTime: '2026-12-26T01:00:00.000Z', lastTime: '2026-12-26T01:00:00.000Z', events: 1, clicks: 0 },
      { scenario: 'clicks only', firstTime: '2026-12-27T01:00:00.000Z', lastTime: '2026-12-27T01:00:00.000Z', events: 0, clicks: 1 }
    ]
  });
  expect((await call('GET', '/scenarios', { origin: 'https://example.com' })).status).toBe(403);
});

test('keeps returning stored lines without a readable time, except from a range', async () => {
  await post([event()]);
  fs.appendFileSync(path.join(dir, 'ga4-2026-12-24.jsonl'), JSON.stringify(event({ requestId: 'odd', time: 'nope' })) + '\n{"requestId":"bare"}\n');
  expect((await call('GET', '/events')).json.events.map((e: any) => e.requestId)).toEqual(['1-42', 'odd', 'bare']);
  expect((await call('GET', '/events?from=2026-12-01T00:00')).json.count).toBe(1);
  expect((await call('GET', '/scenarios')).json).toMatchObject({ count: 1, scenarios: [{ scenario: 'S1', events: 1 }] });
});
