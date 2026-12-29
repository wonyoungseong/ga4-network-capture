import { test, expect, Page } from '@playwright/test';
import path from 'path';

const SCRIPT = path.resolve(__dirname, '../../src/content/click-capture.js');

/** The page with the content script in it; returns the clicks it reports */
async function open(page: Page, body: string) {
  const clicks: any[] = [];
  await page.exposeFunction('report', (message: any) => { clicks.push(message.click); });
  await page.addInitScript(() => {
    const roots = new WeakMap<Element, ShadowRoot>();
    const { attachShadow } = Element.prototype;
    Element.prototype.attachShadow = function (init) {
      const root = attachShadow.call(this, init);
      roots.set(this, root);
      return root;
    };
    (window as any).chrome = { dom: { openOrClosedShadowRoot: (el: Element) => roots.get(el) ?? null }, runtime: { sendMessage: async (message: unknown) => (window as any).report(message) } };
  });
  await page.addInitScript({ path: SCRIPT });
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' + body }));
  await page.goto('https://shop.example/list?x=1');
  return clicks;
}

test('describes the pressed element and the link around it', async ({ page }) => {
  const clicks = await open(page, `
    <section id="gnb" ap-click-area="GNB" data-section="top"><ul><li><a href="/a">A</a></li>
      <li><a href="/b?q=1" class="link  big" ap-click-name="배너" ap-click-data='{"n":1}' data-sku="S1" onclick="return false"><b data-in="x">구<i>매</i></b><div class="t  big">하기</div><span hidden>숨김</span></a></li>
    </ul></section>`);
  await page.click('b');
  await expect.poll(() => clicks.length).toBe(1);
  expect(clicks[0]).toMatchObject({
    url: 'https://shop.example/list?x=1', tag: 'b', id: '', classes: '', text: '구매', href: 'https://shop.example/b?q=1',
    attributes: [['ap-click-area', 'GNB'], ['ap-click-name', '배너'], ['ap-click-data', '{"n":1}'], ['data-in', 'x'], ['data-sku', 'S1']]
  });
  expect(clicks[0].steps.map((s: any) => s.id ? s.byId : s.byTag)).toEqual(['#gnb', 'ul', 'li:nth-of-type(2)', 'a', 'b']);
  await page.evaluate(() => document.querySelector('b')!.remove());
  await page.click('a.link');
  await expect.poll(() => clicks.length).toBe(2);
  expect(clicks[1]).toMatchObject({ tag: 'div', classes: 't  big', text: '하기', href: 'https://shop.example/b?q=1' });
});

test('reports a click that leaves the page or that the page stops', async ({ page }) => {
  const clicks = await open(page, `<a href="/next">다음</a><button onclick="location.href='/js'">이동</button><i>x</i>
    <script>window.addEventListener('click', (e) => { if (e.target.localName === 'i') e.stopImmediatePropagation(); }, true);</script>`);
  await page.click('i');
  await page.click('a');
  await page.waitForURL('**/next');
  await page.click('button');
  await page.waitForURL('**/js');
  await expect.poll(() => clicks.length).toBe(3);
  expect(clicks.map((c) => [new URL(c.url).pathname, c.text])).toEqual([['/list', 'x'], ['/list', '다음'], ['/next', '이동']]);
});

test('never reads what a field holds, and nothing about a password field', async ({ page }) => {
  const clicks = await open(page, `<div id="form" style="padding:20px">주문
      <input id="name" value="typed-1" data-value="typed-1" ap-click-name="이름칸" ap-click-data="typed-1"><textarea>typed-2</textarea>
      <select><option selected>typed-3</option></select><p contenteditable>typed-4 <b>typed-5</b></p>
      <input type="password" id="pw" value="typed-6"><input type="text" id="pw2" autocomplete="current-password" value="typed-7">
      <label for="name">이름</label></div>`);
  await page.click('#form', { position: { x: 3, y: 3 } });
  for (const field of ['#name', 'textarea', 'p', 'p b', '#pw', '#pw2']) await page.click(field);
  await page.keyboard.type('typed-8');
  await page.click('label');
  await expect.poll(() => clicks.length).toBe(6);
  expect(clicks.map((c) => c.tag)).toEqual(['div', 'input', 'textarea', 'p', 'b', 'label']);
  expect(clicks[0].text).toBe('주문 이름');
  expect(clicks[1].attributes).toEqual([['ap-click-name', '이름칸']]);
  expect(JSON.stringify(clicks)).not.toMatch(/typed|pw/);
});

test('looks inside closed shadow roots', async ({ page }) => {
  const clicks = await open(page, `<x-box id="box" data-value="typed"></x-box><script>
    document.getElementById('box').attachShadow({ mode: 'closed' }).innerHTML = '<button data-sku="S1">담기</button><input type="password">';</script>`);
  const at = (selector: string) => page.evaluate((s) => {
    const { x, y } = (window as any).chrome.dom.openOrClosedShadowRoot(document.getElementById('box')).querySelector(s).getBoundingClientRect();
    return [x + 5, y + 5] as const;
  }, selector);
  await page.mouse.click(...await at('input'));  // not reported, so the button is the only one
  await page.mouse.click(...await at('button'));
  await expect.poll(() => clicks.length).toBe(1);
  expect(clicks).toMatchObject([{ tag: 'button', text: '담기', attributes: [['data-sku', 'S1']] }]);
});

test('reads the visible text and the attributes of the link around a tracked element', async ({ page }) => {
  const clicks = await open(page, `<a href="#x" data-sku="S1"><span ap-click-name="구매"><em style="display:contents">구매</em><u style="opacity:0">숨김</u></span></a>
    <svg width="60" height="20"><a href="/svg?uid=1"><rect width="60" height="20"/></a></svg>`);
  await page.click('span');
  await page.click('rect');
  await expect.poll(() => clicks.length).toBe(2);
  expect(clicks[0]).toMatchObject({ text: '구매', attributes: [['ap-click-name', '구매'], ['data-sku', 'S1']] });
  expect(clicks[1].href).toBe('https://shop.example/svg?uid=1');
});

test('reports a click on a label once', async ({ page }) => {
  const clicks = await open(page, '<label><span>동의</span> <input type="checkbox" data-sku="S1"></label>');
  await page.dblclick('span');
  await page.click('input');
  await expect.poll(() => clicks.length).toBe(3);
  expect(clicks.map((c) => c.tag)).toEqual(['span', 'span', 'input']);
  expect(clicks[2].attributes).toEqual([['data-sku', 'S1']]);
});

test('leaves out clicks nobody made with a pointer', async ({ page }) => {
  const clicks = await open(page, '<button>확인</button><i>x</i>');
  await page.evaluate(() => document.querySelector('button')!.click());
  await page.focus('button');
  await page.keyboard.press('Enter');
  await page.click('i');  // reported last, so the others had their chance
  await expect.poll(() => clicks.length).toBe(1);
  expect(clicks[0].tag).toBe('i');
});
