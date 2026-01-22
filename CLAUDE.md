# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Chrome DevTools Extension (Manifest V3) that captures Google Analytics 4 (GA4) network requests in real-time. Features include GTM schema validation, variable dependency tracing, item funnel tracking, and screen recording.

**GitHub**: https://github.com/wonyoungseong/ga4-network-capture.git

## Commands

```bash
# Build for distribution
zip -r ga4-network-capture.zip src/

# Load Extension
# Chrome → chrome://extensions → Developer mode → Load unpacked → src/

# Reload after changes
# Click reload button on chrome://extensions
```

## Architecture

```
Service Worker (background/service-worker.js)
    ↓ webRequest API captures GA4 requests
    ↓ chrome.runtime.connect (port messaging)
DevTools Panel (panel/panel.js)
    ↓ imports
Utilities
├── ga4-parser.js         # GA4 parameter parser
├── gtm-parser.js         # GTM container parser & variable dependency tracing
├── csv-export.js         # CSV export utility
├── excel-export.js       # Excel export with formatting
├── qa-export.js          # QA comparison export
├── qa-storage.js         # QA data persistence
└── screenshot-storage.js # Recording storage

Recording Module (recording/)
├── recording.html        # Recording helper page
└── recording.js          # desktopCapture API handler
```

**Data Flow:**
1. `service-worker.js` intercepts requests to `*/g/collect*`, `*/j/collect*` using `webRequest.onBeforeRequest`
2. Requests stored in `capturedRequests` Map (keyed by tabId)
3. Panel connects via `chrome.runtime.connect` with name `ga4-capture-panel`
4. Service worker sends `NEW_REQUEST`, `REQUEST_COMPLETED`, `REQUEST_ERROR` messages
5. Panel parses GA4 parameters using `parseGA4Request()` and renders in table
6. If GTM schema loaded, compares against expected parameters

**Keep-Alive:** Panel sends `PING` every 30s, service worker forces reconnect after 250s

## Key Files

| File | Purpose |
|------|---------|
| `src/panel/panel.js` | Main UI logic (~5600 lines) - tabs, rendering, event handlers |
| `src/panel/panel.html` | UI layout with modals |
| `src/panel/panel.css` | Dark theme styles |
| `src/utils/gtm-parser.js` | GTM JSON parsing, variable dependency graph |
| `src/utils/ga4-parser.js` | GA4 request parameter parsing |
| `src/recording/recording.js` | Screen capture using desktopCapture API |

## Features Implemented

### 1. Core Capture (Tab: Requests)
- Real-time GA4 request capture
- Batched events parsing (Omnibug-style)
- Filtering by event name/text search
- CSV/Excel export

### 2. GTM Schema Integration (Tab: Schema)
- GTM JSON upload and parsing
- Expected vs Actual parameter comparison
- Status indicators: matched (green), missing (red), extra (yellow)
- Common parameters from GA4 Event Settings

### 3. Variable Dependency Tracing
- Click 🔗 icon next to parameters to see dependency chain
- Supported variable types:
  - `jsm` - JavaScript (shows full code)
  - `v` - DataLayer (shows path like `dataLayer.ap_data_env`)
  - `remm` - RegEx Table (shows pattern mappings)
  - `smm` - Lookup Table (shows key-value mappings)
  - `c` - Constant
  - `gtes` - Event Settings
  - `builtin` - GTM native variables

### 4. Variable Code Popup
- Click any variable node to open popup
- Shows full code, dataLayer paths, mappings
- Dev guide with console verification commands
- Copy buttons (manual Ctrl+C due to DevTools clipboard restrictions)

### 5. Item Funnel (Tab: Item Funnel)
- **이벤트 흐름**: Matrix view of items × events
- **아이템별 상세**: Per-item event history
- **일관성 체크**: Compare parameters across events for same item
- Funnel settings customization

### 6. Screen Recording
- Tab/screen recording via desktopCapture API
- Recording list with thumbnails
- Built-in video player
- Download as WebM
- Auto-stop after 5 minutes

### 7. Export Options
- CSV export
- Excel export with styling
- QA export (expected vs actual comparison)

## Technical Notes

### DevTools Clipboard Limitation
DevTools panels block all clipboard APIs (`navigator.clipboard` and `execCommand`).
Solution: `copyToClipboard()` in panel.js shows a modal with pre-selected text for manual Ctrl+C.

```javascript
// src/panel/panel.js:5201
async function copyToClipboard(text) {
  showCopyModal(text);  // Show modal for manual Ctrl+C
  return true;
}
```

### Variable Trace Data Storage
Large variable data can't be stored in HTML data attributes.
Solution: Use global `traceNodeDataMap` Map to store data, reference by ID.

```javascript
// src/panel/panel.js
const traceNodeDataMap = new Map();
let traceNodeIdCounter = 0;
```

### GTM Parser Key Functions
```javascript
// src/utils/gtm-parser.js
parseGTMContainer(jsonData)      // Main parser, returns schema with variableGraph
buildDependencyGraph(variables)  // Build variable dependency graph
getVariableTrace(paramValue, graph)  // Get full dependency chain for a parameter
```

## Current Status (2026-01-22)

**Completed:**
- [x] GA4 network request capture
- [x] Batched events parsing
- [x] Real-time UI updates
- [x] CSV/Excel export
- [x] Filtering (event type, text search)
- [x] GTM schema integration
- [x] Variable dependency tracing with full code popup
- [x] Item funnel (ecommerce tracking)
- [x] Screen recording
- [x] QA export

**TODO:**
- [ ] Settings persistence (filter preferences)
- [ ] Column customization
- [ ] Copy request as cURL/JSON
- [ ] Light theme option
- [ ] Performance optimization for high-volume sites

## Recent Changes

### 2026-01-22: Variable Dependency Tracing
- Added `buildDependencyGraph()` in gtm-parser.js
- Added variable code popup with full code view
- Fixed clipboard API restrictions with manual copy modal
- Fixed `meta` undefined error in popup handlers

**Commits:**
```
96f9506 docs: Add Item Funnel and Screen Recording to README
da1923c feat: Add GTM variable dependency tracing with full code popup
```

## GA4 Parameter Parsing (ga4-parser.js)

Omnibug-style batched events parsing:
```javascript
// POST body example:
// en=page_view&ep.page_type=home
// en=scroll&epn.percent_scrolled=90

// Parsed result:
// en[0] = page_view, ep[0].page_type = home
// en[1] = scroll, epn[1].percent_scrolled = 90
```

**Supported Parameter Patterns:**
| Pattern | Description |
|---------|-------------|
| `en[N]` | Event N Type |
| `ep[N].param` / `epn[N].param` | Event Parameter (string/number) |
| `up.prop` / `upn.prop` | User Property (string/number) |
| `pr1id`, `pr1nm`, `pr1br` | Product attributes |
| `promo1id`, `promo1nm` | Promotion attributes |
| `cg1`, `cg2` | Content Groups |

## GA4 Detection

```
URL Patterns: google-analytics.com/g/collect, /j/collect, analytics.google.com/g/collect
Validation: GA4_PATTERN regex excludes clarity.ms, transcend.io, doubleclick.net
Identifier: v=2 (GA4 protocol), tid=G-XXXXXX (Measurement ID)
```

## Testing

1. Load extension at `chrome://extensions`
2. Visit a website with GA4 installed
3. Open DevTools (F12) → "GA4 Capture" tab
4. Refresh page to capture requests
5. Upload GTM JSON to test schema comparison
6. Try ecommerce site for Item Funnel testing

**Test GTM Files:**
- `GTM-WG8GWZFF_workspace30 (2).json` - AIBC (GA4 tags)
- `아모레몰 GTM.json` - AMOREMALL KR (48 GA4 tags)

## Workflow Preferences

- **Permission Policy**: Full Autonomy - execute bash commands immediately
- **Workflow**: Plan Mode → confirm → Auto-accept
- **Mistake Management**: Record bugs and solutions in "Lesson Learned" section below

## Sub-Agents

- **Code Simplifier**: Code cleanup, remove duplication
- **Verify Agent**: Chrome Extension API compatibility verification

## Lesson Learned

### 2026-01-22: DevTools Clipboard API 차단

**증상**: 복사 버튼 클릭 시 `Permissions policy violation: The Clipboard API has been blocked` 에러

**원인**: DevTools 패널에서는 보안 정책으로 `navigator.clipboard`와 `execCommand('copy')` 모두 차단됨

**해결**:
```javascript
async function copyToClipboard(text) {
  showCopyModal(text);  // 수동 Ctrl+C를 위한 모달 표시
  return true;
}
```

### 2026-01-22: Variable Popup에서 fullCode가 undefined

**증상**: 변수 팝업에서 전체 코드가 표시되지 않고 복사 시 undefined

**원인**: `nodeData.meta`가 undefined일 수 있는데 직접 접근

**해결**:
```javascript
const meta = nodeData.meta || {};
const code = meta.fullCode || JSON.stringify(meta.rawVariable || {}, null, 2);
```

### 2026-01-19: webRequest 리스너가 GA4 요청을 캡처하지 못함

**증상**: DevTools 패널에 GA4 이벤트가 표시되지 않음

**원인**:
1. `host_permissions`가 특정 도메인만 지정됨 (`*://*.google-analytics.com/*`)
2. webRequest URL 필터가 특정 패턴만 허용
3. Manifest V3 Service Worker의 lazy loading으로 인한 타이밍 이슈

**해결**:
1. `manifest.json`의 `host_permissions`를 `<all_urls>`로 변경
2. `webRequest.onBeforeRequest` URL 필터를 `<all_urls>`로 변경하고 callback 내부에서 GA4 패턴 필터링
3. webRequest 리스너를 파일 최상단에서 직접 등록 (함수 안에 넣지 않음)
4. `handleCompleted/handleError`에서 `devToolsConnections` 체크 제거 (상태 업데이트 누락 방지)

**참고**: Omnibug도 동일한 방식으로 `<all_urls>` 사용 (ref/src/serviceWorker.js:138)

## References

- [Omnibug GA4 Provider](https://github.com/MisterPhilip/omnibug/blob/master/src/providers/GoogleAnalytics4.js)
- [GA4 Parameter Cheatsheet](https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/)
- [Simo Ahava GA4 Guide](https://www.simoahava.com/analytics/implementation-guide-events-google-analytics-4/)
