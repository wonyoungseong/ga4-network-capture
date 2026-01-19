# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Chrome DevTools Extension (Manifest V3) that captures Google Analytics 4 (GA4) network requests in real-time and exports them to CSV. Based on Omnibug's GA4 parsing logic.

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
Utilities (utils/ga4-parser.js, utils/csv-export.js)
```

**Data Flow:**
1. `service-worker.js` intercepts requests to `*/g/collect*`, `*/j/collect*` using `webRequest.onBeforeRequest`
2. Requests stored in `capturedRequests` Map (keyed by tabId)
3. Panel connects via `chrome.runtime.connect` with name `ga4-capture-panel`
4. Service worker sends `NEW_REQUEST`, `REQUEST_COMPLETED`, `REQUEST_ERROR` messages
5. Panel parses GA4 parameters using `parseGA4Request()` and renders in table

**Keep-Alive:** Panel sends `PING` every 30s, service worker forces reconnect after 250s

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

## Current Status

**Completed:**
- GA4 network request capture
- Batched events parsing
- Real-time UI updates
- CSV export
- Filtering (event type, text search)
- Extension context invalidated error handling

**TODO:**
- Tab data isolation verification
- Performance optimization for high-volume requests
- Settings page (filter save, column customization)
- Copy request (cURL, JSON)
- Dark/Light theme toggle

## References

- [Omnibug GA4 Provider](https://github.com/MisterPhilip/omnibug/blob/master/src/providers/GoogleAnalytics4.js)
- [GA4 Parameter Cheatsheet](https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/)
- [Simo Ahava GA4 Guide](https://www.simoahava.com/analytics/implementation-guide-events-google-analytics-4/)

## Testing

1. Load extension at `chrome://extensions`
2. Visit a website with GA4 installed
3. Open DevTools (F12) → "GA4 Capture" tab
4. Refresh page to capture requests

## Workflow Preferences

- **Permission Policy**: Full Autonomy - execute bash commands immediately
- **Workflow**: Plan Mode → confirm → Auto-accept
- **Mistake Management**: Record bugs and solutions in "Lesson Learned" section below

## Sub-Agents

- **Code Simplifier**: Code cleanup, remove duplication
- **Verify Agent**: Chrome Extension API compatibility verification

## Lesson Learned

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
