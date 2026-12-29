/**
 * Turns a captured GA4 request or click into the records sent to the local record server.
 * Allow list: only the fields built in toRecords() and toClickRecord() leave the extension, and every value is masked first.
 */
import { parseGA4Request, parsePostData } from './ga4-parser.js';

export const MASKED = '[masked]';

const MAX_DECODE = 10;
const SEP = '[\\s.()+_/\\p{Pd}]';
const START = '(?<!\\d|\\d\\.)';
const SENSITIVE = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/u,                                                     // email
  /[0-9a-f]{32,}/i,                                                                // hash, token
  /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i,                                  // UUID (32 hex digits)
  /(?<!\d)\d{6,}\.\d{9,}(?!\d)/,                                                   // GA client ID
  new RegExp(START + '(?:(?:00|\\+)?82' + SEP + '*0?|0)' + SEP + '*1[016789]' + SEP + '*\\d{3,4}' + SEP + '*\\d{4}(?!\\d)', 'u'), // Korean mobile
  new RegExp(START + '0\\d{1,2}' + SEP + '+\\d{3,4}' + SEP + '+\\d{4}(?!\\d)', 'u'), // Korean landline
  new RegExp(START + '0\\d{8,10}(?!\\d)'),                                         // the same without separators
  /^\s*10\d{8}\s*$/,                                                               // Korean mobile that lost its leading 0
  new RegExp('(?:\\+|(?<!\\d)00)' + SEP + '*\\d(?:' + SEP + '*\\d){7,14}(?!\\d)', 'u'),           // international
  /(?<!\d)\(?\d{3}\)?[\s.-]+\d{3}[\s.-]+\d{4}(?!\d)/                               // 3-3-4
];

const ID_NAME = /(?:(?:^|[^a-z])(?:cid|uid|sid)|(?:user|client|session)[^a-z0-9]?id)(?:[^a-z]|$)/;
// An ID written inside a longer value, such as user_id=abc or {"userId":"abc"}
const ID_PAIR = /(?:(?:^|[^a-z])(?:cid|uid|sid)|(?:user|client|session)[^a-z0-9]?id)["']?\s*[:=]/i;

/** One percent-decoding pass that still decodes the valid parts of a malformed value */
function decodeOnce(text) {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    }
  });
}

/** The value and each decoded form of it, or null when it is still encoded after MAX_DECODE passes */
function decodeLayers(text) {
  const layers = [text];
  for (let i = 0; i < MAX_DECODE; i++) {
    const next = decodeOnce(layers.at(-1));
    if (next === layers.at(-1)) return layers;
    layers.push(next);
  }
  return null;
}

/** Mask what follows the first ? or #, without guessing whether the text is an address */
const maskQuery = (text) => text.replace(/([?#])\s*\S[^]*$/, (_, mark) => mark + MASKED);

/** Full-width and invisible characters must not hide a match */
const toPlain = (text) => text.normalize('NFKC').replace(/\p{Cf}/gu, '');

function isSensitive(text, ids) {
  const plain = toPlain(text);
  if (ID_PAIR.test(plain) || SENSITIVE.some((pattern) => pattern.test(plain))) return true;
  const lower = plain.toLowerCase();
  return ids.some((id) => lower.includes(id));
}

export function maskValue(value, ids = []) {
  if (typeof value === 'number') return isSensitive(String(value), ids) ? MASKED : value;
  const text = String(value ?? '');
  const layers = decodeLayers(text);
  if (!layers) return MASKED;
  const cut = maskQuery(layers.at(-1));
  if (cut !== layers.at(-1)) return isSensitive(cut, ids) ? MASKED : cut;
  return layers.some((layer) => isSensitive(layer, ids)) ? MASKED : text;
}

function isIdName(name) {
  const plain = (decodeLayers(name) ?? ['uid']).at(-1);
  return ID_NAME.test(plain.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());
}

function maskFields(entries, ids) {
  return Object.fromEntries(entries.map(([name, value]) =>
    [maskValue(name, ids), isIdName(name) ? MASKED : maskValue(value, ids)]));
}

/** Path of the page address, or '' without a readable one; each segment is masked on its own so the rest stays readable */
function pagePath(location, ids) {
  if (!location || !URL.canParse(location, 'https://base.invalid')) return '';
  const path = new URL(location, 'https://base.invalid').pathname;
  const masked = path.split('/').map((segment) => maskValue(segment, ids)).join('/');
  return maskValue(masked, ids);
}

/** This request's own ID values, to be masked wherever else they appear */
function collectIds(entries) {
  return entries
    .filter(([name]) => isIdName(name))
    .map(([, value]) => toPlain((decodeLayers(value) ?? ['']).at(-1)).trim().toLowerCase())
    .filter((id) => id !== '');
}

const parsedOf = (request) => request.parsed || parseGA4Request(request.url, request.postData);
const rawEntriesOf = (request) => [...new URL(request.url).searchParams, ...parsePostData(request.postData)];

/** The ID values a request carries */
export function requestIds(request) {
  return collectIds([...rawEntriesOf(request), ...parsedOf(request).params.flatMap((p) => Object.entries(p.compressedProduct ?? {}))]);
}

/**
 * One record per event in the request.
 * Chrome restarts request IDs with the browser, so the request time is part of requestId.
 */
export function toRecords(request, scenario) {
  const parsed = parsedOf(request);
  const ids = requestIds(request);
  const raw = new Map(rawEntriesOf(request));
  // The parser turns epn text into numbers, which can hide what the text was: judge the text as well
  const paramValue = (name, param, index) => {
    const text = raw.get('epn[' + index + '].' + name) ?? raw.get('epn.' + name);
    return param.type === 'number' && maskValue(text, ids) === MASKED ? MASKED : param.value;
  };
  const shared = (key, index) =>
    (parsed.params.find((p) => p.key === key + '[' + index + ']') || parsed.params.find((p) => p.key === key))?.value ?? '';

  return parsed.events.map((event, eventIndex) => {
    // The parser points an event without products at the whole request's products
    const products = parsed.events.length > 1 && event.products === parsed.products ? {} : event.products;
    return {
      requestId: Date.parse(request.timestamp) + '-' + request.id,
      eventIndex,
      tabId: request.tabId,
      scenario,
      time: request.timestamp,
      tid: maskValue(parsed.measurementId, ids),
      en: maskValue(event.name, ids),
      path: pagePath(shared('dl', eventIndex), ids),
      dt: maskValue(shared('dt', eventIndex), ids),
      params: maskFields(Object.entries(event.params).map(([name, p]) => [name, paramValue(name, p, eventIndex)]), ids),
      items: Object.values(products).map((item) => maskFields(Object.entries(item), ids))
    };
  });
}

const MAX_CLICK_TEXT = 100;
const MAX_CLICK_VALUE = 1000;

/** Each class on its own, because a # in one is not the start of a page fragment; then together, for a value split by spaces */
function maskClasses(classes, ids) {
  const masked = classes.split(/\s+/).map((name) => maskValue(name, ids)).join(' ').trim();
  return maskValue(masked.replace(/[?#]/g, ' '), ids) === MASKED ? MASKED : masked;
}

const queryEntries = (address) => URL.canParse(address) ? [...new URL(address).searchParams] : [];

/** The ID values a click carries, in its attributes and the addresses of the page and the link */
export const clickIds = (click, pageUrl) => collectIds([...click.attributes, ...queryEntries(pageUrl), ...queryEntries(click.href)]);

/** One record for a click reported by content/click-capture.js; pageUrl is the address of the tab's page */
export function toClickRecord(click, { clickId, tabId, scenario, pageUrl }) {
  const ids = clickIds(click, pageUrl);
  // Mask before cutting, so that a cut cannot hide what the value was
  const mask = (value, max = MAX_CLICK_VALUE) => maskValue(value, ids).slice(0, max);
  return {
    clickId,
    tabId,
    scenario,
    time: new Date(click.time).toISOString(),
    path: pagePath(pageUrl, ids),
    tag: mask(click.tag),
    id: mask(click.id),
    class: maskClasses(click.classes, ids).slice(0, MAX_CLICK_VALUE),
    selector: click.steps.map((step) => step.id && mask(step.id) === step.id ? step.byId : step.byTag).join(' > '),
    text: mask(click.text, MAX_CLICK_TEXT),
    attributes: Object.fromEntries(Object.entries(maskFields(click.attributes, ids))
      .map(([name, value]) => [name, value.slice(0, MAX_CLICK_VALUE)])),
    x: click.x,
    y: click.y,
    href: mask(click.href.slice(0, 2 * MAX_CLICK_VALUE))  // its IDs were taken from the whole address
  };
}
