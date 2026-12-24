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
