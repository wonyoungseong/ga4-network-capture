# GA4 Network Capture

Chrome DevTools Extension (Manifest V3) that captures Google Analytics 4 (GA4) network requests in real-time and exports them to CSV. Based on Omnibug's GA4 parsing logic.

## Features

- **Real-time Capture**: Automatically captures all GA4 requests (`/g/collect`, `/j/collect`)
- **Event Parsing**: Decodes GA4 parameters into human-readable format (Omnibug-style)
- **Batched Events Support**: Properly handles GA4's batched event payloads with indexed parameters
- **Filtering**: Filter by event name or search text
- **CSV Export**: Export all captured data to CSV for analysis

## Installation

### Load as Unpacked Extension

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked**
5. Select the `src/` directory

## Usage

1. Open DevTools (`F12` or `Cmd+Option+I`)
2. Navigate to the **GA4 Capture** panel
3. Browse pages with GA4 tracking
4. View captured requests in real-time
5. Click **Export CSV** to download data

## Architecture

```
Service Worker (background/service-worker.js)
    ↓ webRequest API captures GA4 requests
    ↓ chrome.runtime.connect (port messaging)
DevTools Panel (panel/panel.js)
    ↓ imports
Utilities (utils/ga4-parser.js, utils/csv-export.js)
```

### Data Flow

1. `service-worker.js` intercepts requests to `*/g/collect*`, `*/j/collect*` using `webRequest.onBeforeRequest`
2. Requests stored in `capturedRequests` Map (keyed by tabId)
3. Panel connects via `chrome.runtime.connect` with name `ga4-capture-panel`
4. Service worker sends `NEW_REQUEST`, `REQUEST_COMPLETED`, `REQUEST_ERROR` messages
5. Panel parses GA4 parameters using `parseGA4Request()` and renders in table

### Keep-Alive Mechanism

- Panel sends `PING` every 30s
- Service worker forces reconnect after 250s

## GA4 Request Detection

| Pattern | Description |
|---------|-------------|
| `google-analytics.com/g/collect` | Standard GA4 endpoint |
| `google-analytics.com/j/collect` | Alternative endpoint |
| `analytics.google.com/g/collect` | Analytics domain |

**Validation**: GA4_PATTERN regex excludes clarity.ms, transcend.io, doubleclick.net

**Identifier**: `v=2` (GA4 protocol), `tid=G-XXXXXX` (Measurement ID)

## GA4 Parameter Parsing

### Batched Events Example

```
// POST body:
en=page_view&ep.page_type=home
en=scroll&epn.percent_scrolled=90

// Parsed result:
en[0] = page_view, ep[0].page_type = home
en[1] = scroll, epn[1].percent_scrolled = 90
```

### Supported Parameter Patterns

| Pattern | Description |
|---------|-------------|
| `en[N]` | Event N Type |
| `ep[N].param` / `epn[N].param` | Event Parameter (string/number) |
| `up.prop` / `upn.prop` | User Property (string/number) |
| `pr1id`, `pr1nm`, `pr1br` | Product attributes |
| `promo1id`, `promo1nm` | Promotion attributes |
| `cg1`, `cg2` | Content Groups |

### Key Parameters

| Parameter | Name | Description |
|-----------|------|-------------|
| `v` | Protocol Version | Always `2` for GA4 |
| `tid` | Measurement ID | Format: `G-XXXXXXXX` |
| `cid` | Client ID | User identifier |
| `sid` | Session ID | Session identifier |
| `en` | Event Name | e.g., `page_view`, `scroll` |
| `ep.*` | Event Parameter (text) | Custom dimension |
| `epn.*` | Event Parameter (number) | Custom metric |
| `up.*` | User Property (text) | User-scoped dimension |
| `dl` | Document Location | Page URL |
| `dt` | Document Title | Page title |

## Project Structure

```
src/
├── manifest.json           # Extension manifest (V3)
├── background/
│   └── service-worker.js   # Network request listener
├── devtools/
│   ├── devtools.html       # DevTools entry point
│   └── devtools.js         # Panel registration
├── panel/
│   ├── panel.html          # UI layout
│   ├── panel.css           # Styles
│   └── panel.js            # Panel logic
├── utils/
│   ├── ga4-parser.js       # GA4 parameter parser
│   └── csv-export.js       # CSV export utility
└── icons/
    └── icon*.png           # Extension icons
```

## Technical Notes

### Manifest V3 Compatibility

This extension uses Manifest V3 with:
- Service Worker (not background page)
- `webRequest` API for non-blocking request capture
- Module-based JavaScript

### Permissions

```json
{
  "permissions": ["webRequest", "storage", "tabs"],
  "host_permissions": ["<all_urls>"]
}
```

> **Note**: `<all_urls>` is required because GA4 requests can originate from any website. Filtering is done in the callback using GA4-specific URL patterns.

## Current Status

### Completed
- GA4 network request capture
- Batched events parsing
- Real-time UI updates
- CSV export
- Filtering (event type, text search)
- Extension context invalidated error handling

### TODO
- Tab data isolation verification
- Performance optimization for high-volume requests
- Settings page (filter save, column customization)
- Copy request (cURL, JSON)
- Dark/Light theme toggle

## Development

```bash
# Build for distribution
zip -r ga4-network-capture.zip src/

# Load Extension
# Chrome → chrome://extensions → Developer mode → Load unpacked → src/

# Reload after changes
# Click reload button on chrome://extensions
```

## License

MIT

## References

- [Omnibug GA4 Provider](https://github.com/MisterPhilip/omnibug/blob/master/src/providers/GoogleAnalytics4.js)
- [GA4 Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4)
- [GA4 Parameter Cheatsheet](https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/)
- [Simo Ahava GA4 Guide](https://www.simoahava.com/analytics/implementation-guide-events-google-analytics-4/)
- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
