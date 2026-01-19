# GA4 Network Capture - Chrome Extension 프로젝트

## 프로젝트 개요

GA4(Google Analytics 4) 네트워크 요청을 캡처하여 실시간으로 보여주고 CSV로 내보내는 Chrome DevTools Extension입니다. Omnibug 확장프로그램의 GA4 파싱 로직을 참고하여 개발했습니다.

## 기술 스택

- **Chrome Extension Manifest V3**
- **JavaScript (ES6+ Modules)**
- **DevTools Panel API**
- **webRequest API** (네트워크 캡처)

## 프로젝트 구조

```
src/
├── manifest.json              # Manifest V3 설정
├── background/
│   └── service-worker.js      # webRequest로 GA4 요청 캡처
├── devtools/
│   ├── devtools.html          # DevTools 진입점
│   └── devtools.js            # 패널 등록
├── panel/
│   ├── panel.html             # DevTools 패널 UI
│   ├── panel.css              # 다크 테마 스타일
│   └── panel.js               # 패널 로직 (파싱, 필터링, 내보내기)
├── utils/
│   ├── ga4-parser.js          # GA4 파라미터 파싱 (Omnibug 방식)
│   └── csv-export.js          # CSV 변환 및 다운로드
└── icons/
    └── icon*.png              # 확장프로그램 아이콘
```

## 핵심 기능

### 1. GA4 네트워크 캡처 (service-worker.js)
- URL 패턴: `*://*.google-analytics.com/g/collect*`, `/j/collect*`
- `chrome.webRequest.onBeforeRequest`로 요청 캡처
- POST body 파싱 (batched events 지원)
- DevTools 패널과 `chrome.runtime.connect()` 포트 통신

### 2. GA4 파라미터 파싱 (ga4-parser.js)
Omnibug 방식의 batched events 파싱:
```javascript
// POST body 예시:
// en=page_view&ep.page_type=home
// en=scroll&epn.percent_scrolled=90

// 파싱 결과:
// en[0] = page_view, ep[0].page_type = home
// en[1] = scroll, epn[1].percent_scrolled = 90
```

지원 파라미터 패턴:
- `en[N]` → Event N Type
- `ep[N].param` / `epn[N].param` → Event Parameter (string/number)
- `up.prop` / `upn.prop` → User Property
- `pr1id`, `pr1nm` → Product 속성
- `promo1id` → Promotion 속성
- `cg1` → Content Group

### 3. DevTools 패널 (panel.js)
- 실시간 요청 목록 표시
- 이벤트 타입별 필터링
- 텍스트 검색
- 요청 상세 보기 (그룹별 파라미터 표시)
- CSV 내보내기

## 현재 상태 및 알려진 이슈

### 완료된 기능
- [x] GA4 네트워크 요청 캡처
- [x] Batched events 파싱
- [x] 실시간 UI 업데이트
- [x] CSV 내보내기
- [x] 필터링 (이벤트 타입, 텍스트)
- [x] Extension context invalidated 오류 처리

### 개선 필요 사항
- [ ] 탭 간 데이터 격리 검증
- [ ] 대량 요청 시 성능 최적화
- [ ] 설정 페이지 (필터 저장, 컬럼 커스터마이징)
- [ ] 요청 복사 기능 (cURL, JSON)
- [ ] 다크/라이트 테마 전환

## 참고 자료

### Omnibug 소스 코드
- GA4 Provider: https://github.com/MisterPhilip/omnibug/blob/master/src/providers/GoogleAnalytics4.js
- Service Worker: https://github.com/MisterPhilip/omnibug/blob/master/src/background.js

### GA4 파라미터 레퍼런스
- https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/
- https://www.simoahava.com/analytics/implementation-guide-events-google-analytics-4/

## 개발 명령어

```bash
# 확장프로그램 로드
# Chrome → chrome://extensions → Developer mode → Load unpacked → src/

# 파일 변경 후 리로드
# chrome://extensions에서 리로드 버튼 클릭

# ZIP 패키징
cd /path/to/ga4-network-capture
zip -r ga4-network-capture.zip src/
```

## 테스트 방법

1. `chrome://extensions`에서 확장프로그램 로드
2. GA4가 설치된 웹사이트 방문
3. DevTools 열기 (F12)
4. "GA4 Capture" 탭 선택
5. 페이지 새로고침하여 요청 캡처 확인

---

## 요청 사항 예시

### 기능 추가
```
GA4 Capture 확장프로그램에 다음 기능을 추가해줘:
- 요청을 cURL 명령어로 복사하는 기능
```

### 버그 수정
```
panel.js에서 URL 파싱 시 발생하는 오류를 수정해줘.
에러 메시지: [에러 내용]
```

### 코드 리뷰
```
ga4-parser.js의 parsePostData 함수를 검토하고 개선점을 제안해줘.
```
