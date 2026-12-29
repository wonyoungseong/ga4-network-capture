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

### 서버 기록 (탭별 로컬 저장)

개발자도구 패널에서 켠 탭의 GA4 이벤트와 클릭만 이 PC의 로컬 서버에 쌓습니다.

1. 서버를 켭니다. Windows는 `record-server\Start-GA4-Record-Server.cmd`를 더블클릭하고, 그 밖에는 `node record-server/server.mjs`를 실행합니다. Node.js 21 이상이 필요하고 설치할 패키지는 없습니다.
2. 검수할 탭에서 개발자도구를 열고 **GA4 Capture** 패널로 갑니다.
3. 화면에 나온 추천 이름을 확인하고 **서버 기록 켜기**를 누릅니다. 메모를 넣으면 추천 이름 뒤에 붙습니다. 패널에 탭 번호, 서버 연결 상태, 보낸 요청 수와 클릭 수가 나옵니다.
4. 끝나면 **서버 기록 끄기**를 누릅니다. 탭이나 개발자도구를 닫아도 꺼집니다. 시나리오를 바꾸려면 껐다가 다시 켭니다. 켤 때마다 새 이름이 붙습니다.

시나리오 이름은 `20261228-1930_example.test_u1234_메모`처럼 켠 시각(이 PC의 현지 시간), 탭의 호스트, 브라우저 구분값, 메모 순서입니다. 브라우저 구분값은 `_ga` 쿠키 클라이언트 ID의 끝 4자리이고, 페이지 안에서 잘라 내므로 전체 ID는 확장으로 넘어오지 않습니다. 호스트나 쿠키를 읽지 못하면 그 부분만 빠집니다. 이미 쓴 이름이면 메모 앞에 `-2`, `-3`이 붙습니다. 쓴 이름은 최근 50개를 Chrome 프로필마다 따로 기억하므로, 다른 프로필에서 같은 분에 같은 호스트를 켜면 구분값이 같거나 없을 때 이름이 겹칠 수 있습니다.

켜기 전에 나간 요청은 보내지 않습니다. 페이지가 GA4 요청을 보내려고 한 시점에 기록하므로, 차단되거나 실패한 요청도 들어갑니다. 서버가 꺼져 있으면 요청이 패널에서 대기하다가 서버가 켜지면 전송됩니다. 대기 중에 개발자도구를 닫으면 그 요청은 사라집니다. 서버가 거부한 요청은 시나리오와 관계없이 **실패 누적** 건수로 보입니다.

**조회**

```bash
curl "http://127.0.0.1:8790/events?tabId=123"
curl -G "http://127.0.0.1:8790/events" --data-urlencode "scenario=20261224-1000_example.test_u1234_장바구니 담기" --data-urlencode "date=2026-12-24"
```

`tabId`, `scenario`, `date`, `from`, `to`는 모두 선택이고 함께 쓸 수 있습니다. `scenario`에는 메모만이 아니라 이름 전체를 넣습니다. 파일은 `record-server/data/ga4-YYYY-MM-DD.jsonl`에 한 줄에 이벤트 하나로 저장됩니다. 같은 요청 ID와 이벤트 순번은 한 번만 저장합니다. Chrome의 요청 번호는 브라우저를 다시 켜면 처음부터 시작하므로, 요청 ID에는 요청 시각을 함께 넣습니다.

**시간 구간과 시나리오 목록**

```bash
curl "http://127.0.0.1:8790/events?from=2026-12-28T19:30&to=2026-12-28T19:45"
curl "http://127.0.0.1:8790/scenarios"
```

- `/events`와 `/clicks`에 `from`, `to`를 하나만 쓰거나 함께 씁니다. 두 시각을 모두 포함하고, `to=…T19:45`는 19시 45분 0초까지입니다.
- `2026-12-28T19:30`처럼 날짜와 시각을 씁니다. 초는 선택입니다. 시간대가 없으면 이 PC의 현지 시간이고, `Z`나 `+09:00`을 붙일 수 있습니다. 주소에서 `+`는 `%2B`로 씁니다.
- 날짜만 쓴 값, 없는 날짜, `to`보다 늦은 `from`에는 400으로 답합니다. 하루 전체는 `date`로 봅니다.
- `/clicks`에서는 구간으로 클릭을 고릅니다. 클릭에 붙는 이벤트는 구간이 아니라 `window`를 따릅니다.
- `/scenarios`는 시나리오마다 `scenario`, `firstTime`, `lastTime`, `events`(이벤트 수), `clicks`(클릭 수)를 먼저 시작한 순서로 돌려줍니다. 시각은 UTC입니다.

**클릭 기록**

기록 중에는 이 탭의 클릭도 함께 저장합니다. 시나리오 이름을 바꾸지 않아도 어디를 눌렀고 그 뒤 어떤 이벤트가 나갔는지 볼 수 있습니다. 확장을 설치하거나 새로고침하기 전에 열어 둔 페이지는 한 번 새로고침해야 클릭이 기록됩니다. 서버도 이 기능이 들어간 버전으로 다시 켜야 합니다.

```bash
curl "http://127.0.0.1:8790/clicks?tabId=123"
curl -G "http://127.0.0.1:8790/clicks" --data-urlencode "scenario=20261224-1000_example.test_u1234_장바구니 담기" --data-urlencode "date=2026-12-24" --data-urlencode "window=5"
```

`tabId`, `scenario`, `date`, `from`, `to`는 클릭을 거릅니다. `window`는 클릭 뒤 몇 초까지의 이벤트를 붙일지 정하고, 기본 3초, 최대 3600초입니다.

```json
{
  "count": 1,
  "window": 3,
  "clicks": [{
    "clickId": "…", "tabId": 123, "scenario": "장바구니 담기", "time": "2026-12-24T01:00:00.000Z", "path": "/shop/item",
    "tag": "span", "id": "", "class": "label", "selector": "#buy > button:nth-of-type(2) > span", "text": "담기",
    "attributes": { "ap-click-area": "PRD", "ap-click-name": "담기", "data-sku": "S1" }, "x": 320, "y": 540, "href": "",
    "noEvent": false,
    "events": [{ "requestId": "…", "en": "add_to_cart", "…": "/events와 같은 행" }]
  }]
}
```

- `events`에는 같은 탭에서 클릭 시각부터 `window`초 안에 나간 이벤트가 시나리오와 관계없이 모두 들어갑니다. 클릭이 원인인지는 판정하지 않습니다. 연달아 누르면 같은 이벤트가 여러 클릭에 붙고, 이동한 페이지의 `page_view`도 붙습니다.
- 붙은 이벤트가 없으면 `noEvent`가 `true`입니다. GA4가 이벤트를 모아 늦게 보내면 3초를 넘길 수 있으니 `window`를 늘려 다시 확인하세요. 클릭 직후에 조회해도 아직 `true`로 나올 수 있습니다.
- `tag`, `id`, `class`, `selector`, `text`는 실제로 눌린 요소의 값입니다. 문구가 없으면 그 요소를 감싼 링크나 버튼의 문구를 씁니다. `ap-click-*`는 가장 가까운 상위 요소의 값까지, `data-*`는 감싼 링크나 버튼의 값까지 찾습니다.
- `x`, `y`는 브라우저 화면 영역의 왼쪽 위를 기준으로 한 좌표입니다. iframe 안의 클릭은 그 iframe이 기준이고, `path`는 탭 페이지의 주소입니다.
- 마우스, 터치, 펜의 기본 클릭만 기록합니다. 키보드로 누른 것, 스크립트가 만든 클릭, 가운데·오른쪽 버튼은 빠집니다.
- 입력한 값, 선택한 값, 키 입력은 읽지 않습니다. 비밀번호 칸을 누른 클릭은 아예 기록하지 않습니다. 글자를 입력하거나 값을 고르는 칸은 `data-*`와 `ap-click-data`도 저장하지 않습니다. 값이 그대로 들어 있을 수 있기 때문입니다.
- 파일은 `record-server/data/clicks-YYYY-MM-DD.jsonl`에 따로 저장하고, `/events` 응답에는 들어가지 않습니다.

클릭도 아래 가림 규칙을 따릅니다. ID는 `data-user-id`처럼 이름이 ID인 속성과 페이지·링크 주소의 쿼리에서 찾습니다. `href`는 도메인과 경로를 남기고 `?`나 `#` 뒤를 가립니다. 문구는 100자, 나머지 값은 1000자까지 저장합니다.

**저장하는 값과 가림**

| 저장 | `requestId`, `eventIndex`, `tabId`, `scenario`, `time`, `tid`, `en`, `path`(페이지 주소의 경로), `dt`, `params`(ep, epn), `items` |
|---|---|
| `[masked]`로 바꿈 | 이름이 cid, uid, sid, user_id, client_id, session_id인 파라미터, 그 요청의 위 ID 값과 같거나 그 값을 포함하는 모든 값(길이와 관계없음), 값 안에 `user_id=`처럼 적힌 ID, 이메일·전화번호 모양, 32자 이상 16진 값과 UUID, 모든 값에서 `?`나 `#` 뒤에 오는 부분 |
| 보내지 않음 | 위에 없는 모든 값(사용자 속성, 광고 ID 등), 페이지 주소의 도메인(시나리오 이름의 호스트 제외)·쿼리 문자열·`#` 뒤 |

- 퍼센트 인코딩은 더 풀리지 않을 때까지 풀어 본 뒤 판정합니다. 10번을 넘기면 가립니다. base64 같은 다른 인코딩은 풀지 않습니다.
- 값의 일부만 걸려도 값 전체를 가립니다(`?`나 `#` 뒤는 그 뒤만). 놓치는 것보다 더 가리는 쪽을 택했습니다. 전화번호와 모양이 같은 상품 번호, 짧은 사용자 ID가 우연히 든 값, 문장 중간의 물음표 뒤도 가려집니다. `[masked]`가 든 값은 기대값과 비교하지 마세요.
- `?` 없이 쿼리만 담은 파라미터(예: `a=1&b=2`)는 위 규칙에 걸리는 부분이 없으면 그대로 저장됩니다.
- 전화번호는 한국 번호, `+`나 `00`으로 시작하는 국제 번호, 3-3-4자리 번호를 봅니다. 국가번호 없이 숫자만 이어 쓴 해외 번호는 걸러지지 않을 수 있습니다.
- 시나리오 이름의 호스트에는 모양으로 판정하는 규칙(이메일, 전화번호, 긴 16진 값 등)만 적용합니다. 테스트하는 사람이 직접 만든 기록이라는 전제이고, 주소에 사용자 이름이 든 사이트라면 그대로 남습니다. 메모는 입력한 그대로 저장되므로 개인정보를 넣지 마세요.
- 상품 키는 이 확장의 파서가 붙인 이름입니다(`ID`, `Name`, `Price` 등). 파서의 표에 없는 약어는 `c2`, `cp`처럼 그대로 남습니다.

**보안 범위**

서버는 `127.0.0.1`에서만 듣고, 웹 페이지에서 온 요청은 거부합니다. 확장은 8790 포트에 있는 프로그램이 정말 이 서버인지 증명받지 않습니다. 같은 PC의 다른 프로그램이나 다른 확장이 이 포트를 먼저 차지하거나 조회 API를 부를 수 있습니다. 가림은 확장 안에서 끝나므로 이때 노출되는 것은 가린 값과 시나리오 이름(호스트, 클라이언트 ID 끝 4자리, 메모)입니다.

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
