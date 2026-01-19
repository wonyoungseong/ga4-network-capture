# GA4 Network Capture

Chrome DevTools Extension to capture and export Google Analytics 4 (GA4) network requests to CSV.

## Features

- **Real-time Capture**: Automatically captures all GA4 requests (`/g/collect`, `/j/collect`)
- **Event Parsing**: Decodes GA4 parameters into human-readable format
- **Filtering**: Filter by event name or search text
- **CSV Export**: Export all captured data to CSV for analysis
- **Batched Events**: Properly handles GA4's batched event payloads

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

## GA4 Request Structure

GA4 sends data to these endpoints:

| Endpoint | Description |
|----------|-------------|
| `/g/collect` | Single event or batched events |
| `/j/collect` | Alternative endpoint |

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

### Batched Events

GA4 batches multiple events in a single request. Events are separated in the payload, each with its own `en` parameter.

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
  "host_permissions": [
    "*://*.google-analytics.com/*",
    "*://*.analytics.google.com/*",
    "*://*.googletagmanager.com/*"
  ]
}
```

## Development

```bash
# Watch for changes (manual reload required)
# 1. Make changes to source files
# 2. Go to chrome://extensions
# 3. Click reload button on the extension
```

## License

MIT

## References

- [GA4 Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4)
- [GA4 Parameter Cheatsheet](https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/)
- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
