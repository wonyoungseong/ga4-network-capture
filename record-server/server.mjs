/**
 * GA4 record server: stores the masked GA4 events and clicks the extension sends, each kind as one JSONL file per day.
 * Listens on 127.0.0.1 only. No dependencies.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PORT = 8790;
const MAX_BODY = 5 * 1024 * 1024;
const DEFAULT_WINDOW = 3;  // seconds after a click in which an event counts as its result
const MAX_WINDOW = 3600;

const isText = (v) => typeof v === 'string';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => isText(v) && v !== '';
const isTime = (v) => isText(v) && !Number.isNaN(Date.parse(v));
const EVENT_FIELDS = {
  requestId: isId,
  eventIndex: (v) => Number.isInteger(v) && v >= 0,
  tabId: Number.isInteger,
  scenario: isText,
  time: isTime,
  tid: isText,
  en: isText,
  path: isText,
  dt: isText,
  params: isObject,
  items: (v) => Array.isArray(v) && v.every(isObject)
};
const CLICK_FIELDS = {
  clickId: isId,
  tabId: Number.isInteger,
  scenario: isText,
  time: isTime,
  path: isText,
  tag: isText,
  id: isText,
  class: isText,
  selector: isText,
  text: isText,
  attributes: isObject,
  x: Number.isFinite,
  y: Number.isFinite,
  href: isText
};

/** Keep the known fields only; null when one is missing or malformed */
function toRow(source, fields) {
  if (!isObject(source)) return null;
  const row = {};
  for (const [name, isValid] of Object.entries(fields)) {
    if (!isValid(source[name])) return null;
    row[name] = source[name];
  }
  return row;
}

/** Date in this PC's time zone, so a file holds one local day */
function localDate(time) {
  const d = new Date(time);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function readRows(file) {
  return fs.readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return isObject(row) ? [row] : [];
    } catch {
      return [];  // empty, or cut off by a crash
    }
  });
}

function appendRows(file, rows) {
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  try {
    fs.appendFileSync(file, rows.map((row) => JSON.stringify(row) + '\n').join(''));
  } catch (e) {
    if (fs.existsSync(file)) fs.truncateSync(file, size);  // the extension sends the whole request again
    throw e;
  }
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

/** Rows of one kind in daily files named <prefix>-YYYY-MM-DD.jsonl */
function openStore(dataDir, prefix, keyOf) {
  const fileName = new RegExp('^' + prefix + '-(\\d{4}-\\d{2}-\\d{2})\\.jsonl$');
  const files = () => fs.readdirSync(dataDir).filter((name) => fileName.test(name)).sort();

  const stored = new Set();
  for (const name of files()) {
    const file = path.join(dataDir, name);
    readRows(file).forEach((row) => stored.add(keyOf(row)));
    const text = fs.readFileSync(file, 'utf8');
    if (text && !text.endsWith('\n')) fs.appendFileSync(file, '\n');
  }

  function store(rows) {
    const fresh = new Map(rows.filter((row) => !stored.has(keyOf(row))).map((row) => [keyOf(row), row]));
    for (const [date, group] of Map.groupBy(fresh.values(), (row) => localDate(row.time))) {
      appendRows(path.join(dataDir, prefix + '-' + date + '.jsonl'), group);
      group.forEach((row) => stored.add(keyOf(row)));
    }
    return { stored: fresh.size, duplicates: rows.length - fresh.size };
  }

  const read = (isWanted) => files()
    .filter((name) => isWanted(fileName.exec(name)[1]))
    .flatMap((name) => readRows(path.join(dataDir, name)));

  function find(query) {
    const date = query.get('date');
    const tabId = query.get('tabId');
    const scenario = query.get('scenario');
    return read((day) => date === null || day === date)
      .filter((row) => (tabId === null || String(row.tabId) === tabId) && (scenario === null || row.scenario === scenario));
  }

  return { store, read, find };
}

export function createRecordServer(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const eventStore = openStore(dataDir, 'ga4', (row) => row.requestId + '#' + row.eventIndex);
  const clickStore = openStore(dataDir, 'clicks', (row) => row.clickId);

  /** Each click with the events its tab sent within the window after it, whatever their scenario */
  function withEvents(clicks, seconds) {
    const spans = clicks.map((click) => {
      const start = Date.parse(click.time);
      return [start, start + seconds * 1000];
    });
    const days = new Set(spans.flat().map(localDate));  // a window can end on the next day
    const byTab = Map.groupBy(eventStore.read((day) => days.has(day)), (event) => event.tabId);
    return clicks.map((click, i) => {
      const events = (byTab.get(click.tabId) ?? []).filter((event) => {
        const time = Date.parse(event.time);
        return time >= spans[i][0] && time <= spans[i][1];
      });
      return { ...click, noEvent: events.length === 0, events };
    });
  }

  async function handle(req) {
    // A web page must not reach this server, by its own origin or through a rebound host name
    const origin = req.headers.origin;
    if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')) return [403, { error: 'host not allowed' }];
    if (origin !== undefined && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return [403, { error: 'origin not allowed' }];

    const url = new URL(req.url, 'http://127.0.0.1');
    const route = req.method + ' ' + url.pathname;
    if (route === 'GET /health') return [200, { service: 'ga4-record-server' }];
    if (route === 'GET /events') {
      const events = eventStore.find(url.searchParams);
      return [200, { count: events.length, events }];
    }
    if (route === 'GET /clicks') {
      const seconds = Number(url.searchParams.get('window') ?? DEFAULT_WINDOW);
      if (!(seconds > 0 && seconds <= MAX_WINDOW)) return [400, { error: 'window must be seconds, more than 0 and at most ' + MAX_WINDOW }];
      const clicks = withEvents(clickStore.find(url.searchParams), seconds);
      return [200, { count: clicks.length, window: seconds, clicks }];
    }
    if (route === 'POST /events' || route === 'POST /clicks') {
      if (origin === undefined) return [403, { error: 'origin not allowed' }];
      const [kind, store, fields] = route === 'POST /events' ? ['events', eventStore, EVENT_FIELDS] : ['clicks', clickStore, CLICK_FIELDS];
      const body = await readJson(req);
      const rows = Array.isArray(body?.[kind]) ? body[kind].map((row) => toRow(row, fields)) : [null];
      if (rows.includes(null)) return [400, { error: 'invalid ' + kind }];
      return [200, store.store(rows)];
    }
    return [404, { error: 'not found' }];
  }

  return http.createServer(async (req, res) => {
    let status, body;
    try {
      [status, body] = await handle(req);
    } catch (e) {
      console.error(e);
      [status, body] = [500, { error: 'server error' }];
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
  const server = createRecordServer(dataDir);
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is already in use. The server may already be running.' : e);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('GA4 record server: http://127.0.0.1:' + PORT + '/events');
    console.log('Data folder: ' + dataDir);
    console.log('Press Ctrl+C to stop.');
  });
}
