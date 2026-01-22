# GA4 Network Capture

Chrome DevTools Extension (Manifest V3) that captures Google Analytics 4 (GA4) network requests in real-time. Includes GTM schema validation, variable dependency tracing, and QA export functionality.

## Features

### Core Capture
- **Real-time Capture**: Automatically captures all GA4 requests (`/g/collect`, `/j/collect`)
- **Event Parsing**: Decodes GA4 parameters into human-readable format (Omnibug-style)
- **Batched Events Support**: Properly handles GA4's batched event payloads with indexed parameters
- **Filtering**: Filter by event name or search text

### GTM Schema Integration
- **GTM JSON Upload**: Upload your GTM container JSON to define expected event schemas
- **Schema Comparison**: Compare expected parameters vs actually collected values
- **Status Indicators**: Visual indicators for matched, missing, and extra parameters
- **Common Parameters**: Automatically extracts shared parameters from GA4 Event Settings

### Variable Dependency Tracing
- **Dependency Chain**: Click the link icon (🔗) next to any parameter to see its variable dependencies
- **Variable Types Supported**:
  - JavaScript Variables (`jsm`) - shows full code
  - DataLayer Variables (`v`) - shows dataLayer path
  - RegEx Tables (`remm`) - shows pattern mappings
  - Lookup Tables (`smm`) - shows key-value mappings
  - Constants (`c`) - shows constant value
  - Built-in Variables - GTM native variables
- **Tag Usage**: See which GA4 tags use each variable

### Variable Code Popup
- **Full Code View**: Click any variable node to see complete code/configuration
- **Dev Guide**: Copy-ready verification commands for console testing
- **DataLayer Paths**: Easy-to-copy dataLayer push examples
- **Mapping Tables**: Full view of RegEx/Lookup table patterns

### Item Funnel (Ecommerce Tracking)
- **Event Flow Matrix**: Visual matrix showing item journey across ecommerce events
- **Item Details**: Per-item history showing all events and parameter values
- **Consistency Check**: Compare parameters between events for the same item
- **Funnel Settings**: Customize which events to track in the funnel
- **Item Search**: Search and filter items by ID or name

### Export Options
- **CSV Export**: Export all captured requests to CSV
- **Excel Export**: Export with formatted columns and styling
- **QA Export**: Export schema comparison results (Expected vs Actual)

### Screen Recording
- **Tab/Screen Recording**: Record your screen while capturing GA4 events
- **Recording List**: View all saved recordings with thumbnails and duration
- **Video Playback**: Built-in video player for reviewing recordings
- **Download**: Export recordings as WebM video files
- **Recording Events**: View GA4 events captured during each recording session
- **Auto-stop**: Recordings automatically stop after 5 minutes

## Screenshots

### Main Capture Panel
The main panel shows real-time GA4 requests with expandable event details.

### Schema Tab
Upload GTM JSON to see expected vs actual parameter comparison with status indicators.

### Variable Tracing
Click the 🔗 icon to expand the full variable dependency chain.

### Item Funnel
Track ecommerce items across events (view_item → add_to_cart → purchase) with consistency checking.

### Screen Recording
Record your testing session and review captured events alongside the video.

## Installation

### Load as Unpacked Extension

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked**
5. Select the `src/` directory

## Usage

### Basic Capture
1. Open DevTools (`F12` or `Cmd+Option+I`)
2. Navigate to the **GA4 Capture** panel
3. Browse pages with GA4 tracking
4. View captured requests in real-time
5. Click **Export CSV** to download data

### GTM Schema Validation
1. Export your GTM container as JSON from GTM web interface
2. Click **Upload GTM JSON** button in the panel
3. Select your GTM container JSON file
4. Switch to the **Schema** tab
5. Capture GA4 events - they will be compared against the schema
6. Green = matched, Red = missing, Yellow = extra parameters

### Variable Dependency Tracing
1. In Schema tab, find a parameter with a 🔗 icon
2. Click the 🔗 icon to expand the dependency chain
3. Click any variable node to see full details
4. Use the popup to:
   - View complete variable code
   - Copy dataLayer verification commands
   - See which tags use this variable

### Item Funnel (Ecommerce)
1. Switch to the **Item Funnel** tab
2. Browse a website with ecommerce tracking (view_item, add_to_cart, purchase, etc.)
3. Use the sub-tabs to analyze:
   - **이벤트 흐름**: See the matrix of items × events
   - **아이템별 상세**: Click an item to see its full event history
   - **일관성 체크**: Select an item to compare parameter values across events
4. Click the settings icon to customize funnel steps

### Screen Recording
1. Click the **🔴 녹화 시작** button in the toolbar
2. Select the tab, window, or screen you want to record
3. Perform your testing on the website
4. Click **⬛ Stop** to end recording
5. Access recordings via the **📹** button to:
   - View recording list with thumbnails
   - Play back recordings in the built-in player
   - Download as WebM video files
   - See GA4 events captured during each recording

## Architecture

```
Service Worker (background/service-worker.js)
    ↓ webRequest API captures GA4 requests
    ↓ chrome.runtime.connect (port messaging)
DevTools Panel (panel/panel.js)
    ↓ imports
Utilities
├── ga4-parser.js      # GA4 parameter parser
├── gtm-parser.js      # GTM container parser & variable tracing
├── csv-export.js      # CSV export utility
├── excel-export.js    # Excel export with formatting
└── qa-export.js       # QA comparison export

Recording Module (recording/)
├── recording.html     # Recording helper page
└── recording.js       # desktopCapture API handler
```

### Data Flow

1. `service-worker.js` intercepts requests to `*/g/collect*`, `*/j/collect*`
2. Requests stored in `capturedRequests` Map (keyed by tabId)
3. Panel connects via `chrome.runtime.connect` with name `ga4-capture-panel`
4. Service worker sends `NEW_REQUEST`, `REQUEST_COMPLETED`, `REQUEST_ERROR` messages
5. Panel parses GA4 parameters using `parseGA4Request()` and renders in table
6. If GTM schema loaded, compares against expected parameters

## GTM Container Parsing

### Supported Tag Types
- `gaawe` - GA4 Event tags
- `googtag` - Google Tag (gtag.js)

### Variable Types Parsed
| Type | Label | Description |
|------|-------|-------------|
| `jsm` | JavaScript | Custom JavaScript variable |
| `v` | DataLayer | DataLayer variable reader |
| `remm` | RegEx Table | Regular expression lookup |
| `smm` | Lookup Table | Simple key-value lookup |
| `c` | Constant | Static constant value |
| `gtes` | Event Settings | GA4 Event Settings variable |
| `builtin` | Built-in | GTM native variables |

### Dependency Graph
The extension builds a complete dependency graph from the GTM container:
- Tracks which variables reference other variables
- Detects JavaScript global variable references (e.g., `AP_DATA_ENV`)
- Maps dataLayer key paths
- Extracts RegEx/Lookup table mappings

## GA4 Parameter Reference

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

### Ecommerce Parameters
| Pattern | Description |
|---------|-------------|
| `pr1id`, `pr1nm`, `pr1br` | Product attributes |
| `promo1id`, `promo1nm` | Promotion attributes |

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
│   ├── panel.css           # Styles (dark theme)
│   └── panel.js            # Panel logic & UI components
├── recording/
│   ├── recording.html      # Recording helper page
│   └── recording.js        # Screen capture handler
├── utils/
│   ├── ga4-parser.js       # GA4 parameter parser
│   ├── gtm-parser.js       # GTM container parser
│   ├── csv-export.js       # CSV export utility
│   ├── excel-export.js     # Excel export with styling
│   ├── qa-export.js        # QA comparison export
│   ├── qa-storage.js       # QA data persistence
│   └── screenshot-storage.js # Recording storage
├── libs/
│   ├── exceljs.min.js      # Excel generation library
│   └── jszip.min.js        # ZIP compression library
└── icons/
    └── icon*.png           # Extension icons
```

## Technical Notes

### Manifest V3 Compatibility
- Service Worker (not background page)
- `webRequest` API for non-blocking request capture
- Module-based JavaScript with ES6 imports

### Permissions
```json
{
  "permissions": ["webRequest", "storage", "tabs"],
  "host_permissions": ["<all_urls>"]
}
```

> **Note**: `<all_urls>` is required because GA4 requests can originate from any website.

### DevTools Limitations
- Clipboard API is blocked in DevTools panels
- Copy function shows a modal with pre-selected text for manual Ctrl+C

## Development

```bash
# Build for distribution
zip -r ga4-network-capture.zip src/

# Load Extension
# Chrome → chrome://extensions → Developer mode → Load unpacked → src/

# Reload after changes
# Click reload button on chrome://extensions
```

## Roadmap

- [ ] Settings persistence (filter preferences)
- [ ] Column customization
- [ ] Copy request as cURL/JSON
- [ ] Light theme option
- [ ] Performance optimization for high-volume sites

## License

MIT

## References

- [Omnibug GA4 Provider](https://github.com/MisterPhilip/omnibug/blob/master/src/providers/GoogleAnalytics4.js)
- [GA4 Measurement Protocol](https://developers.google.com/analytics/devguides/collection/protocol/ga4)
- [GA4 Parameter Cheatsheet](https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/)
- [Simo Ahava GA4 Guide](https://www.simoahava.com/analytics/implementation-guide-events-google-analytics-4/)
- [Chrome Extensions Manifest V3](https://developer.chrome.com/docs/extensions/mv3/)
