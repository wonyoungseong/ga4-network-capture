/**
 * GA4 record server: stores the masked GA4 events the extension sends as one JSONL file per day.
 * Listens on 127.0.0.1 only. No dependencies.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PORT = 8790;
const MAX_BODY = 5 * 1024 * 1024;
const FILE_NAME = /^ga4-(\d{4}-\d{2}-\d{2})\.jsonl$/;

const isText = (v) => typeof v === 'string';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const FIELDS = {
  requestId: (v) => isText(v) && v !== '',
  eventIndex: (v) => Number.isInteger(v) && v >= 0,
  tabId: Number.isInteger,
  scenario: isText,
  time: (v) => isText(v) && !Number.isNaN(Date.parse(v)),
  tid: isText,
  en: isText,
  path: isText,
  dt: isText,
  params: isObject,
  items: (v) => Array.isArray(v) && v.every(isObject)
};

/** Keep the known fields only; null when one is missing or malformed */
function toRow(event) {
  if (!isObject(event)) return null;
  const row = {};
  for (const [name, isValid] of Object.entries(FIELDS)) {
    if (!isValid(event[name])) return null;
    row[name] = event[name];
  }
  return row;
}

const keyOf = (row) => row.requestId + '#' + row.eventIndex;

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

export function createRecordServer(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const files = () => fs.readdirSync(dataDir).filter((name) => FILE_NAME.test(name)).sort();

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
      appendRows(path.join(dataDir, 'ga4-' + date + '.jsonl'), group);
      group.forEach((row) => stored.add(keyOf(row)));
    }
    return { stored: fresh.size, duplicates: rows.length - fresh.size };
  }

  function find(query) {
    const date = query.get('date');
    const tabId = query.get('tabId');
    const scenario = query.get('scenario');
    return files()
      .filter((name) => date === null || FILE_NAME.exec(name)[1] === date)
      .flatMap((name) => readRows(path.join(dataDir, name)))
      .filter((row) => (tabId === null || String(row.tabId) === tabId) && (scenario === null || row.scenario === scenario));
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
      const events = find(url.searchParams);
      return [200, { count: events.length, events }];
    }
    if (route === 'POST /events') {
      if (origin === undefined) return [403, { error: 'origin not allowed' }];
      const body = await readJson(req);
      const rows = Array.isArray(body?.events) ? body.events.map(toRow) : [null];
      if (rows.includes(null)) return [400, { error: 'invalid events' }];
      return [200, store(rows)];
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
