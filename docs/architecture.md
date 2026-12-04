# 아키텍처와 데이터 흐름

브라우저가 본 사실을 한 번 기록한다. 뷰어는 그 기록만으로 그래프를 열 수 있다. 여러 실행을 합치거나 안정적인 ID와 표시 그룹이 필요할 때 Python 분석 경로를 사용한다.

```text
Chromium 콘솔 → collector → scan.json ────────────────────────────┐
                             │                                   │
                      [merge] → normalize → analysis.json ────────┤
                                                                 ↓
                                               로컬 HTML의 파일 입력 → 그래프·표·근거
scan.json 또는 analysis.json → Python report + 같은 뷰어 템플릿 → 데이터 내장 HTML
```

## 소스와 배포 경계

| 위치 | 책임과 경계 |
| --- | --- |
| `contracts/`, `contracts/fixtures/` | 두 JSON Schema와 합성 기대 입력. JS·Python·테스트의 공통 계약이다. |
| `src/core/{url,extraction}/` | 문서 문맥을 인자로 받는 URL·구문 처리와 근거 모델. DOM·네트워크·렌더러 의존성은 collector와 viewer가 소유한다. |
| `src/collector/` | `entry.js`가 공개 API를, `model.js`가 run별 엔터티와 근거·관계 원장을 제공한다. `config.js`, `dom/`, `resources/`, `runtime/`, `crawl/`, `export/`가 입력 획득·수명주기·출력을 맡는다. |
| `src/viewer/` | `io/`와 `model/`이 입력을 열고 참조 인덱스를 만든다. `graph/{projection,layouts,renderers,interactions}/`, `state/`, `components/`, `styles/theme.css`가 그래프·표·Inspector를 연결한다. |
| `python/wem/` | `cli.py`가 `io / validation / summary / merge / identity / normalize / graph / report`를 호출한다. `templates/`는 빌드된 뷰어 자원을 담는다. `__main__.py`는 소스 실행 진입점이다. |
| `scripts/`, `tests/`, `dist/` | 빌드·패키징, 계약·단위·Python·실제 브라우저 검증, 검증할 배포물 순이다. 브라우저 실행용 fixture는 `tests/browser/fixtures/`에 있다. |

배포 JS와 뷰어는 한 번의 빌드에서 생성한다. 뷰어를 Python 패키지에도 같은 바이트로 넣는다. [빌드 스크립트](../scripts/build.mjs)

JS 소스는 ESM이다. esbuild가 Console 진입점을 즉시 실행 함수 하나로 묶고, HTML에는 뷰어 JS와 CSS가 들어간다. Acorn이 JS 구문·위치를 읽고 parse5가 가져온 HTML을 메모리의 트리로 파싱한다. 개발 의존성과 전이 의존성 버전은 lockfile에 고정했다. [잠금 파일](../package-lock.json) · [제3자 고지](../THIRD_PARTY_NOTICES)

Python은 `argparse / json / hashlib / zipfile / importlib.resources`를 사용한다. 소스와 pyz가 같은 명령과 패키지 자원을 읽는다. pyz의 루트 진입점은 CLI 종료 코드를 전달한다. ZIP 항목 정렬·시각을 고정해 같은 소스에서 같은 배포물을 만든다. [pyz 빌드](../scripts/build_zipapp.py) · [Python 패키지 자원](https://docs.python.org/3.12/library/importlib.resources.html#importlib.resources.files)

## JSON 계약 1.0

| 형식 | 필드와 읽는 법 |
| --- | --- |
| `wem.scan` / `schemaVersion: "1.0"` | `runs[]`의 각 실행이 `sites / pages / resources / endpoints / evidence / edges`를 소유한다. 실행 설정, 시작·종료·사유·출처, `issues / coverage`도 같은 실행에 둔다. `urls`는 주소 목록이고 `pageMap`은 페이지·링크/route 관계의 참조 목록이다. 병합 결과도 같은 형식이며 `inputs[]`가 입력 파일 SHA-256과 run ID를 보존한다. [원본 스키마](../contracts/report.schema.json) |
| `wem.analysis` / `analysisVersion: "1.0"` | `normalization`에 규칙 버전·옵션·생성 시각, `sourceRuns`에 run과 입력 파일 해시, `source`에 위 scan의 메타데이터와 근거를 내장한다. `graph.nodes / edges / groups`는 원본 항목을 참조한다. `issues / stats`에 제한과 실제 집계를 남긴다. 파일 하나에서 간선 → 근거 → 자료·문서·위치를 연다. [분석 스키마](../contracts/analysis.schema.json) |

스키마는 JSON Schema Draft 2020-12다. `$id`의 `wem.invalid` 주소에는 로컬 파일 두 개를 등록한다. 분석 스키마는 같은 디렉터리의 `report.schema.json`을 상대 참조한다. 개발 검증기는 이 등록 목록으로 참조를 해결하고, 제품 검사기는 구조·참조·의미를 표준 라이브러리로 검사한다. 입력은 `kind`와 해당 버전 필드의 조합으로 판별한다. 현재의 지원 목록은 위 두 조합이다. 알려진 버전의 추가 선택 필드는 보존하며, 지원 목록 밖의 버전은 `unsupported-version`과 발견한 버전을 표시한다. [스키마 사양](https://json-schema.org/draft/2020-12)

### 원본과 식별

- 실행 안에서 모든 로컬 ID는 고유하다. scan 내부 관계는 같은 run의 ID를, analysis의 `sourceRefs / sourceEdgeRefs / evidenceRefs`는 `{runId, id}` 쌍을 가리킨다. `contextPageId`는 scan에서 로컬 page ID, 분석 간선에서 그래프 page 노드 ID다. 관련 자료나 호출자를 확인할 수 없으면 `null`을 허용한다.
- 사이트의 hostname·port·scheme·title과 리소스별 연결 프로토콜은 각각의 출처를 남긴다. IP와 서버 측 필수 파라미터 여부는 확인할 수 없으면 `null`이다. 프레임워크·언어·서버 기술은 역할과 단서별로 기록한다. method·query 이름·form 필드 이름은 근거 단위로 보존한다. `coverage`에는 읽은 수·생략 사유를 담는다.
- `raw` 원문과 `baseUrl / resolvedUrl / requestUrl / rule`을 별도로 유지한다. Window의 상대 요청은 실행 문서, 모듈 import는 모듈 주소, 명시적 `new URL`은 알려진 기준을 쓴다. 첫 유효 HTML base와 Axios 설정은 각각의 규칙으로 처리한다. query 순서·중복·인코딩·대소문자·trailing slash는 식별에 영향을 준다. HTTP 요청 키는 fragment를 제외하고 페이지·route 키는 해당 fragment를 보존한다.
- 규칙 버전 `1`의 ID 입력은 문자열과 `null`로 구성한 순서 있는 JSON 배열이다. 정상 유니코드를 UTF-8, 공백 없는 JSON, 비ASCII 문자 그대로 직렬화한 뒤 SHA-256 전체 소문자 hex에 `n- / e- / g-`를 붙인다. Python 표기는 `json.dumps(key, ensure_ascii=False, separators=(",", ":"))`이다. 같은 digest에 다른 키가 대응하면 충돌 오류로 반환한다. 로컬 경로·배열 순번·생성 시각은 키에서 제외한다.
- 노드 키의 기본형은 `[type, 주소]`다. site는 origin, page는 fragment를 포함한 URL, script는 기록된 자료 URL, 구체 endpoint는 request URL을 쓴다. HTTP 요청 주소가 없는 지원 종류는 보존된 resolved URL을 쓴다. 같은 주소의 자료가 여러 번 수집되면 시각·hash·출처를 가리키는 참조를 모두 남긴다. 주소 없는 inline·미해결 식은 run·문서·자료/위치를 보존하는 별도 키를 쓴다. 미해결 스크립트·페이지·route는 원본 endpoint 레코드의 `referenceKind`에 발견 구문을 남겨 그래프에서 미해결 유형으로 탐색한다. 문맥과 위치까지 불명확하면 그 실행의 원래 항목 ID를 포함한다.
- 직접 간선 키는 `[type, sourceId, targetId, contextPageId, actor]`다. 중복된 관계는 근거·원래 간선 참조를 합집합으로 보존한다. 파생 키는 뒤에 `derivationRule`과 정렬된 개별 `basisEdgeIds`를 덧붙인다. 그룹 키는 `[규칙, 그룹값]`이다. 같은 입력·규칙에서 노드·간선·그룹을 ID로, 참조를 run/ID로 정렬한다. 입력 파일 해시·처리 시각은 출처 메타데이터다.
- 병합은 실행별로 처리한다. 같은 run ID와 같은 내용은 한 번 포함한다. 순서가 의미 없는 엔터티·근거·관계 목록의 입력 순서는 동일성에 영향을 주지 않는다. 동일 ID인데 실행 내용이 충돌하면 충돌 run과 입력을 알려 출력 생성을 중단한다. 서로 다른 run의 같은 로컬 ID는 공존한다. 원본 및 마스킹된 버전의 항목은 마스킹 정책과 출처로 구분한다.

### 관계와 근거

| 관계 | Inspector가 보여줄 근거 |
| --- | --- |
| `links_to / references_script / imports / references_endpoint / has_route` | DOM selector 또는 자료의 원문·구문·문서별 해석 규칙. 줄은 1부터, 열·offset은 0부터 세고 JS 소스 위치는 UTF-16 코드 단위를 쓴다. |
| `invokes_request` | 해당 문맥에서 관측한 application 시도·응답·실패의 근거. 호출 JS가 불명확하면 페이지에서 연결한다. HTTP status는 노출된 응답에만 기록한다. |
| `collector_fetches` | 수집기 자체의 자료 요청과 출처. 앱의 method 또는 호출 횟수로 집계되지 않는다. actor가 불명확한 Resource Timing은 별도 timing 근거로 보관한다. |
| `page_endpoint_candidate` | 선택적 파생 보기. `derived=true`, 같은 문서 문맥의 직접 `basisEdgeIds`, `derivationRule`과 근거 합집합을 저장한다. 그룹은 `memberIds`로만 구성한다. 실제 호출 필터에는 `invokes_request`만 들어간다. |

### 입출력과 사용자 인터페이스

- `summary / validate / report`는 scan·merge·analysis를, `merge / normalize`는 scan·merge를 받는다. 입력 경로와 같은 출력 경로를 거부한다. 성공 결과는 stdout, 경로·형식·참조 오류는 stderr와 0이 아닌 종료 코드로 전달한다. `report`는 동일 템플릿에 안전하게 인코딩한 JSON을 넣는다. 브라우저는 File API 또는 내장 데이터만 읽고 Python과 뷰어에서 대상에 요청하는 경로는 두지 않는다. [File API](https://developer.mozilla.org/en-US/docs/Web/API/File_API/Using_files_from_web_applications)
- 상단에 파일·검색·세션 및 Graph/Table/Page Map, 좌측에 origin·actor·관계·method 등 레이어, 중앙에 관계 그래프, 우측에 원문과 근거 Inspector, 보조 패널에 오류·누락을 둔다. 원본 입력에서는 기록된 간선을 직접 투영한다. analysis 입력에서는 제공된 그래프·그룹을 사용한다.
- 기본 배치는 page → script → endpoint의 2D 계층형, 렌더러는 SVG로 시작한다. 표시 수를 제한하면 방향·간선 선택과 키보드 포커스를 요소에 직접 연결할 수 있다. 표·검색은 전체 모델을 읽고, `maxVisibleNodes / maxVisibleEdges`와 숨긴 수를 표시한다. 한 선택 상태에서 검색 초점, 1-hop 이웃, 확대·이동·fit, 접기와 표·Inspector를 동기화한다.
- 어두운 남색 패널과 작은 도트 격자, 청록 선택·자홍 보조 강조를 `theme.css` 토큰에 둔다. 페이지·스크립트·엔드포인트는 모양과 문자로, 정적·관측·collector·파생 간선은 화살표·선·범례로 읽힌다. collector는 기본 숨김이지만 존재와 수를 표시한다. 한글 시스템 글꼴, URL·코드 고정폭, 좁은 창·긴 문자열·키보드·reduced-motion을 검증한다. [주요 디자인 참고](https://github.com/kitakitaaura/webgraph)
- 빈 입력·로딩·부분 결과·오류·미지원 버전·검색 결과 없음은 실제 상태다. 명시적 예제를 열면 화면과 export에 fixture임을 표시한다. snippet·오류·URL은 텍스트로 넣고, 외부로 여는 링크는 사용자가 선택한 허용 프로토콜만 연다.

## 브라우저 문맥의 한계

주소를 해석할 수 없는 script·page·route는 원문의 의도에 맞는 `referenceKind`와 미해결 사유를 보존한다. 이런 간선은 자료 위치와 함께 탐색할 수 있다. 페이지맵은 양 끝의 페이지가 식별된 탐색 관계만 표시한다. 이전 v1 자료에서 종류가 생략된 endpoint는 그대로 열 수 있다.

Console 설치 뒤 `window.__WEM__`이 `start / stop / status / getResult / json / download`를 제공한다. M1의 snapshot은 신규 자료 요청 0건이다. observe는 시간 제한 내 후속 관측, 최종 기본 모드인 crawl은 허용된 읽기 자료까지 다룬다. 유한 시간 후 종료하며 복붙 재실행·중단 시 기존 결과를 보존한다. 다운로드나 클립보드 사용이 제한되면 선택·복사 가능한 JSON 텍스트를 제공한다. 전체 화면 이동 뒤에는 다시 설치하고 실행을 병합한다.

수집기의 기본 범위·동시성·간격·깊이·시간·크기 예산은 브리프 §7.4의 값을 시작점으로 사용한다. 검사한 origin과 redirect 정책을 지키고 실제 읽은 바이트를 제한한다. 제외·예산 소진·읽기 실패는 부분 결과에 남긴다. 발견한 API 후보나 사용자 폼은 데이터로만 취급한다. refetch한 자료는 획득 시각·방법과 가능한 hash를 붙인다. [수집 모드·기본 예산](../WEM_BUILD_BRIEF.txt#L292)

Resource Timing은 버퍼에 공개된 개별 자료 기록이다. initiatorType이나 같은 URL만으로 호출 파일·actor를 확정할 수 없다. 동일 출처 frame과 open shadow root는 접근 가능 범위에서 조사하며, cross-origin frame·닫힌 shadow tree·Worker 내부·설치 전 호출은 누락될 수 있다. CORS/CSP 등으로 읽지 못하면 관측한 오류만 남긴다. JS 파싱 오류나 동기 파서의 한 파일 처리 비용은 자료별 한계로 다룬다. [Resource Timing](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming)
