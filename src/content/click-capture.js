/**
 * Reports each mouse, touch or pen click to the DevTools panels.
 * Runs in every tab, like the webRequest capture: the panel keeps only its own tab's clicks while it records,
 * and masks them before they leave the extension. What a user typed or chose in a field is never read.
 */
(() => {
  const AP_NAMES = ['ap-click-area', 'ap-click-name', 'ap-click-data'];
  const ACTION = 'a[href], area[href], button, [role="button" i], ' + AP_NAMES.map((name) => '[' + name + ']').join(', ');
  const PASSWORD = 'input[type="password" i], input[autocomplete*="password" i]';
  // Fields whose text or data- attributes can repeat what the user entered
  const FIELD = 'textarea, select, option, input:not([type="button" i], [type="submit" i], [type="reset" i], [type="image" i], [type="checkbox" i], [type="radio" i])';
  // The panel keeps the first half; the rest only lets it recognize a value that crosses that point
  const MAX_TEXT = 200;
  const MAX_VALUE = 2000;
  const MAX_STEPS = 5;

  const attr = (el, name) => el.getAttribute(name) ?? '';
  const isField = (el) => el.matches(FIELD) || el.isContentEditable === true;

  function blockOf(node) {
    let el = node.parentElement;
    while (el?.parentElement && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement;
    return el;
  }

  function visibleText(root) {
    if (isField(root)) return '';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE || node.localName === 'br') return NodeFilter.FILTER_ACCEPT;
      return isField(node) || !node.checkVisibility({ visibilityProperty: true }) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    });
    let text = '';
    let block = null;
    while (text.length < MAX_TEXT && walker.nextNode()) {
      const node = walker.currentNode;
      const nodeBlock = blockOf(node);
      // Only a new line separates words, so a value split by inline tags stays one value
      const gap = node.localName === 'br' || nodeBlock !== block ? ' ' : '';
      block = nodeBlock;
      text = (text + gap + (node.data ?? '')).replace(/\s+/g, ' ').trimStart();
    }
    return text.slice(0, MAX_TEXT).trimEnd();
  }

  /** From the nearest ancestor with an ID, or MAX_STEPS levels up, down to the element */
  function cssSteps(target) {
    const steps = [];
    for (let el = target; el && steps.length < MAX_STEPS; el = el.parentElement) {
      const same = [...(el.parentElement?.children ?? [])].filter((child) => child.localName === el.localName);
      const nth = same.length > 1 ? ':nth-of-type(' + (same.indexOf(el) + 1) + ')' : '';
      const id = attr(el, 'id');
      steps.unshift({ id, byId: '#' + CSS.escape(id), byTag: CSS.escape(el.localName) + nth });
      if (id) break;
    }
    return steps;
  }

  /** The ap-click attributes nearest to the target, and data- attributes from the target up to the link or button around it */
  function readAttributes(target, path, action) {
    const found = new Map();
    for (const name of AP_NAMES) {
      const owner = path.find((el) => el.hasAttribute(name));
      if (owner) found.set(name, attr(owner, name));
    }
    if (!isField(target)) {
      for (const el of path.slice(0, path.indexOf(action ?? target) + 1)) {
        for (const { name, value } of el.attributes) {
          if (name.startsWith('data-') && !found.has(name)) found.set(name, value);
        }
      }
    }
    return [...found].map(([name, value]) => [name, value.slice(0, MAX_VALUE)]);
  }

  function describe(event) {
    const path = event.composedPath().filter((node) => node.nodeType === Node.ELEMENT_NODE);
    const target = path[0];
    if (!target || path.some((el) => el.matches(PASSWORD))) return null;
    const action = path.find((el) => el.matches(ACTION));
    const link = path.find((el) => el.matches('a[href], area[href]'));
    return {
      // When the user clicked, not when this ran: a request the click causes must never look earlier than the click
      time: Math.floor(Date.now() - (performance.now() - event.timeStamp)),
      url: location.href,
      tag: target.localName,
      id: attr(target, 'id').slice(0, MAX_VALUE),
      classes: attr(target, 'class').slice(0, MAX_VALUE),
      steps: cssSteps(target),
      text: visibleText(target) || (action && !isField(target) ? visibleText(action) : ''),
      attributes: readAttributes(target, path, action),
      x: Math.round(event.clientX),
      y: Math.round(event.clientY),
      href: link ? String(link.href.baseVal ?? link.href).slice(0, MAX_VALUE) : ''
    };
  }

  // A click on a label is followed by a second one on its field, copied from the first
  let labelClick = null;
  function isLabelCopy(event) {
    const [target] = event.composedPath();
    const isCopy = labelClick !== null && target === labelClick.field && event.timeStamp === labelClick.timeStamp && event.detail === labelClick.detail;
    const field = event.composedPath().find((node) => node.localName === 'label')?.control;
    labelClick = field && field !== target ? { field, timeStamp: event.timeStamp, detail: event.detail } : null;
    return isCopy;
  }

  // Capture phase on window: runs before the page's own handlers, which may stop the event or leave the page
  window.addEventListener('click', (event) => {
    // Not trusted: made by a script. No pointerType: made with the keyboard.
    if (!event.isTrusted || !event.pointerType) return;
    try {
      if (isLabelCopy(event)) return;
      const click = describe(event);
      // Handed to the browser at once; the panel, which outlives the page, does the sending.
      // Rejects when no panel is open.
      if (click) chrome.runtime.sendMessage({ type: 'PAGE_CLICK', click }).catch(() => {});
    } catch (e) {
      console.warn('[GA4 Capture] Click not reported:', e.message);
    }
  }, true);
})();
