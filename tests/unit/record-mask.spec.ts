import { test, expect } from '@playwright/test';
import { MASKED, maskValue, toClickRecord, toRecords } from '../../src/utils/record-mask.js';

const enc = (text: string, times: number): string => (times ? enc(encodeURIComponent(text), times - 1) : text);
const hexEncode = (text: string) => [...text].map((c) => '%' + c.charCodeAt(0).toString(16)).join('');
const ZERO_WIDTH = String.fromCharCode(0x200b);

const CID = '1234567890.1700000001';
const query = (params: Record<string, string>) => new URLSearchParams(params).toString();

function request(params: Record<string, string>, postData = '') {
  const base = { v: '2', tid: 'G-TEST123', cid: CID, sid: '1700000099', uid: 'member-7788', dl: 'https://example.com/shop/item?coupon=abc#top', dt: '상품' };
  return {
    id: '42', tabId: 7, timestamp: '2026-12-24T01:00:00.000Z', postData,
    url: 'https://www.google-analytics.com/g/collect?' + query({ ...base, ...params })
  };
}

const SENSITIVE = {
  email: 'someone@example.com',
  mobile: '010-1234-5678',
  mobilePlain: '01012345678',
  mobileCountry: '+82 10 1234 5678',
  mobileCountryZero: '+82 (0)10-1234-5678',
  landline: '02-123-4567',
  landlinePlain: '0212345678',
  international: '+14155552671',
  internationalPrefix: '00 1 415 555 2671',
  us: '(415) 555-2671',
  md5: 'd41d8cd98f00b204e9800998ecf8427e',
  sha256: 'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855',
  uuid: '123e4567-e89b-12d3-a456-426614174000',
  clientId: CID
};

for (const [name, value] of Object.entries(SENSITIVE)) {
  test('masks ' + name + ' at any encoding depth', () => {
    for (const times of [0, 1, 2, 3, 5]) {
      expect(maskValue(enc('값 ' + value, times))).toBe(MASKED);
      expect(maskValue(enc(hexEncode(value), times))).toBe(MASKED);
    }
  });
}

test('masks values that use malformed or excessive encoding', () => {
  expect(maskValue('100%25 %zz someone%40example.com')).toBe(MASKED);
  expect(maskValue('%FF%40someone%2540example.com')).toBe(MASKED);
  expect(maskValue('%FFsomeone%40example.com')).toBe(MASKED);
  expect(maskValue(enc('%41', 20))).toBe(MASKED);
  expect(maskValue('someone＠example.com')).toBe(MASKED);
  expect(maskValue('010' + ZERO_WIDTH + '1234' + ZERO_WIDTH + '5678')).toBe(MASKED);
});

test('keeps ordinary QA values unchanged', () => {
  for (const value of ['page_view', '메인 배너 1', '50%', '100%25', '2026-12-24 10:00:00', '1700000000000', '39000', 'SKU-110023', '0.0123456789', 'Q&A', '정말 좋은가요?', '', 'KRW']) {
    expect(maskValue(value)).toBe(value);
  }
  expect(maskValue(39000)).toBe(39000);
  expect(maskValue(0.5)).toBe(0.5);
});

test('masks everything after the first ? or #, whatever the value looks like', () => {
  for (const before of ['https://example.com/a', '/search', 'example.com/a', 'checkout/return', 'return', '//example.com/a b', '']) {
    for (const mark of ['?', '#']) {
      for (const times of [0, 1, 2, 3]) {
        for (const rest of ['access_token=demo', 'demo', ' demo x', 'a=1#demo', 'a\ndemo']) {
          expect(maskValue(enc(before + mark + rest, times))).toBe(before + mark + MASKED);
        }
      }
    }
  }
});

test('masks numbers that are phone numbers or IDs', () => {
  expect(maskValue(1012345678)).toBe(MASKED);
  expect(maskValue(821012345678)).toBe(MASKED);
  expect(maskValue(1700000099, ['1700000099'])).toBe(MASKED);
  const [record] = toRecords(request({ en: 'x', 'epn.a': CID, 'epn.b': '0212345678', 'epn.c': '39000', 'epn.d': '+14155552671' }), 'S1');
  expect(record.params).toEqual({ a: MASKED, b: MASKED, c: 39000, d: MASKED });
  const [, second] = toRecords(request({}, 'en=x&epn.a=1\r\nen=y&epn.a=0212345678'), 'S1');
  expect(second.params).toEqual({ a: MASKED });
});

test('masks this request\'s user ID of any length inside other values', () => {
  const fields = (uid: string) => toRecords(request({ en: 'x', uid, dt: 'by ' + uid, 'ep.memo': 'member-' + uid, 'ep.n': '5', pr1: 'idSKU~nmfor ' + uid }), 'S1')[0];
  for (const uid of ['7', 'a-b', 'a_b', 'zq', '1234', '12345', 'Member99', 'undefined']) {
    expect(fields(uid)).toMatchObject({ dt: MASKED, params: { memo: MASKED, n: 5 + '' }, items: [{ ID: 'SKU', Name: MASKED }] });
  }
  // A short ID also hides values that merely contain it
  expect(fields('5').params.n).toBe(MASKED);
});

test('takes IDs from every kind of parameter, as they were written', () => {
  const memo = (params: Record<string, string>) => toRecords(request({ en: 'x', 'ep.memo': 'is a-9z', ...params }), 'S1')[0].params.memo;
  for (const key of ['uid', 'ep.user_id', 'epn.user_id', 'up.user_id', 'upn.userId']) expect(memo({ [key]: 'a-9z' })).toBe(MASKED);
  expect(memo({ pr1: 'idSKU~k0user_id~v0a-9z' })).toBe(MASKED);
  expect(memo({})).toBe('is a-9z');
});

test('masks an ID written inside a longer value', () => {
  for (const value of ['user_id=abc', '{"userId":"abc"}', 'a|cid:77', enc('sid=abc', 2)]) expect(maskValue(value)).toBe(MASKED);
});

test('sends only the allowed fields', () => {
  const [record] = toRecords(request({ en: 'page_view', 'ep.page_type': 'PRD', 'epn.value': '1200', 'up.grade': 'vip', gclid: 'abc', _p: '1' }), 'S1');
  expect(record).toEqual({
    requestId: Date.parse('2026-12-24T01:00:00.000Z') + '-42', eventIndex: 0, tabId: 7, scenario: 'S1', time: '2026-12-24T01:00:00.000Z',
    tid: 'G-TEST123', en: 'page_view', path: '/shop/item', dt: '상품', params: { page_type: 'PRD', value: 1200 }, items: []
  });
});

test('masks ID parameters by name and by this request\'s own ID values', () => {
  const [record] = toRecords(request({
    en: 'login', 'ep.user_id': 'id-001', 'ep.userId': 'id-002', 'ep.ap_client_id': 'id-003', 'ep.cid': 'id-004', 'epn.sid': '90005', 'ep.UID': 'id-006', 'ep.loginuserid': 'id-007',
    'ep.memo': 'by MEMBER-7788', 'ep.other': enc('member-7788', 2), 'ep.session': '1700000099', 'ep.video_id': 'v1',
    'ep.a@b.co': 'x'
  }), 'S1');
  expect(record.params).toEqual({
    user_id: MASKED, userId: MASKED, ap_client_id: MASKED, cid: MASKED, sid: MASKED, UID: MASKED, loginuserid: MASKED,
    memo: MASKED, other: MASKED, session: MASKED, video_id: 'v1', [MASKED]: 'x'
  });
});

test('masks path segments and keeps the rest of the path', () => {
  const path = (dl: string) => toRecords(request({ en: 'x', dl }), 'S1')[0].path;
  expect(path('https://example.com/user/someone%2540example.com/orders')).toBe('/user/' + MASKED + '/orders');
  expect(path('https://example.com/u/' + CID)).toBe('/u/' + MASKED);
  expect(path('https://example.com/a%3Ftoken=secret')).toBe('/a?' + MASKED);
  expect(path('checkout/return?x=1#access_token=demo')).toBe('/checkout/return');
  expect(path('//example.com/a#demo')).toBe('/a');
  expect(path('https://exa mple.com/a')).toBe('');
  expect(path('')).toBe('');
});

test('splits a batch into events with their own items', () => {
  const body = [
    'en=scroll&epn.percent_scrolled=90',
    'en=view_item&pr1=' + encodeURIComponent('idSKU1~nmCream~pr12000~k0member~v0someone@example.com') + '&pr2=' + encodeURIComponent('idSKU2~nmToner')
  ].join('\r\n');
  const records = toRecords(request({}, body), 'S1');
  expect(records.map((r) => [r.eventIndex, r.en])).toEqual([[0, 'scroll'], [1, 'view_item']]);
  expect(records[0].items).toEqual([]);
  expect(records[1].items).toEqual([
    { ID: 'SKU1', Name: 'Cream', Price: '12000', member: MASKED },
    { ID: 'SKU2', Name: 'Toner' }
  ]);
});

const click = (over = {}) => ({
  time: Date.parse('2026-12-24T01:00:00.000Z'), url: '', tag: 'a', id: 'buy', classes: ' btn  big ', text: '구매하기',
  steps: [{ id: 'gnb', byId: '#gnb', byTag: 'div' }, { id: '', byId: '#', byTag: 'a:nth-of-type(2)' }],
  attributes: [['ap-click-area', 'GNB'], ['data-sku', 'S1']], x: 10, y: 20, href: 'https://example.com/p/1', ...over
});
const clickRecord = (over = {}, pageUrl = 'https://example.com/shop?coupon=abc#top') =>
  toClickRecord(click(over), { clickId: 'c1', tabId: 7, scenario: 'S1', pageUrl });

test('sends only the allowed click fields', () => {
  expect(clickRecord({ value: 'typed' })).toEqual({
    clickId: 'c1', tabId: 7, scenario: 'S1', time: '2026-12-24T01:00:00.000Z', path: '/shop', tag: 'a', id: 'buy', class: 'btn big',
    selector: '#gnb > a:nth-of-type(2)', text: '구매하기', attributes: { 'ap-click-area': 'GNB', 'data-sku': 'S1' }, x: 10, y: 20, href: 'https://example.com/p/1'
  });
});

test('masks clicks by the same rules as events', () => {
  expect(clickRecord({ href: 'https://example.com/p?user=1' }).href).toBe('https://example.com/p?' + MASKED);
  expect(clickRecord({ href: 'tel:010-1234-5678' }).href).toBe(MASKED);
  expect(clickRecord({}, 'https://example.com/u/' + CID).path).toBe('/u/' + MASKED);
  expect(clickRecord({ text: 'someone@example.com 님' }).text).toBe(MASKED);
  expect(clickRecord({ classes: 'btn u-' + CID }).class).toBe('btn ' + MASKED);
  expect(clickRecord({ classes: 'tel 010 1234 5678' }).class).toBe(MASKED);
  expect(clickRecord({ classes: 'bg-[#fff] big' }).class).toBe('bg-[#' + MASKED + ' big');
  expect(clickRecord({ href: 'https://example.com/p?x=' + 'a'.repeat(3000) + '&uid=zq9', text: 'zq9 님' })).toMatchObject({ href: 'https://example.com/p?' + MASKED, text: MASKED });
  const id = 'm-someone@example.com';
  expect(clickRecord({ id, steps: [{ id, byId: '#escaped', byTag: 'a' }] })).toMatchObject({ id: MASKED, selector: 'a' });
  expect(clickRecord({ attributes: [['data-user-id', 'zq9'], ['ap-click-data', '{"userId":"abc"}'], ['data-memo', 'by ZQ9']], text: 'zq9 님' }))
    .toMatchObject({ attributes: { 'data-user-id': MASKED, 'ap-click-data': MASKED, 'data-memo': MASKED }, text: MASKED });
  expect(clickRecord({ text: 'by zq9' }, 'https://example.com/?uid=zq9').text).toBe(MASKED);
});

test('cuts long click values only after judging them', () => {
  expect(clickRecord({ text: '가'.repeat(150) }).text).toBe('가'.repeat(100));
  expect(clickRecord({ text: '가'.repeat(90) + ' someone@example.com' }).text).toBe(MASKED);
  expect(clickRecord({ attributes: [['data-x', '가'.repeat(1500)]] }).attributes['data-x']).toHaveLength(1000);
});
