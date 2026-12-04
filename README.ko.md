# Web Endpoint Mapper

WEM은 브라우저에서 읽은 페이지·스크립트·주소를 관계 그래프로 보여준다. 간선을 선택하면 어떤 문서에서 어느 속성이나 구문을 읽었는지, 실제 앱 호출을 관측했는지 확인할 수 있다.

## 먼저 결과 열기

휴대용 ZIP을 풀고 **`examples/example-report.html`을 더블클릭**한다. 로컬 테스트 앱에서 수집한 페이지·스크립트와 근거 64개가 들어 있다. 상단에서 `items.json`을 검색해 **이웃 1단계**를 누르면 같은 스크립트의 정적 참조와 해당 문서에서 관측한 앱 호출을 함께 볼 수 있다. 간선을 선택하면 우측 Inspector가 원문과 위치를 연다. [예제 보고서](examples/example-report.html)

| 파일 | 용도 |
| --- | --- |
| `dist/endpoint-mapper.console.js` | 허가된 앱의 Chromium DevTools Console에 붙여넣는 수집기 |
| `dist/wem-viewer.html` | 로컬 JSON을 파일 선택·끌어놓기로 여는 단일 HTML |
| `dist/wem.pyz` | Python 3.9 이상에서 실행하는 표준 라이브러리 CLI |
| `examples/example-scan.json`, `example-analysis.json` | 같은 수집 결과의 원본 및 근거·그룹이 포함된 분석 파일 |

v1.0.0은 Chromium 141에서 수집과 화면 탐색을 검증했다. Python은 선택 사항이며, CLI는 Windows 3.9.13과 Linux 3.12.3에서 검증했다. [검증 환경과 결과](docs/validation.md)

### 브라우저에서 새로 수집하기

1. 분석 권한이 있는 웹 앱에서 개발자 도구의 Console을 연다. 현재 문서만 즉시 살피려면 먼저 아래 한 줄을 실행한다.

   ```js
   window.__WEM_OPTIONS__ = { mode: "snapshot" }
   ```

2. 텍스트 편집기로 `dist/endpoint-mapper.console.js`를 열어 **전체 내용**을 Console에 붙여넣고 실행한다. 설정을 생략하면 현재 origin의 허용된 페이지·스크립트 자료도 제한적으로 읽는 `crawl`이 시작된다.
3. 완료 로그를 확인하거나 `window.__WEM__.status()`로 상태를 본다. `window.__WEM__.download()`로 JSON을 저장한다. 다운로드가 제한된 환경에서는 `window.__WEM__.json()`의 텍스트를 복사할 수 있다.
4. `dist/wem-viewer.html`을 브라우저로 열고 **JSON 열기**를 선택하거나 저장한 파일을 놓는다. 왼쪽 레이어에서 앱 호출만 남기거나 페이지맵에서 문서 간 링크를 확인한다. 수집기 요청 레이어는 처음에 숨겨져 있으며 해당 건수를 표시한다.

`snapshot`은 새로운 자료 요청 없이 현재 DOM·inline JS 및 노출된 리소스 기록을 읽는다. `observe`는 지정 시간 동안 사용자가 직접 수행한 앱 동작과 DOM 변경을 관측한다. `crawl`은 이 관측과 한 번에 하나씩 수행하는 읽기 요청을 결합한다. 다음 예는 같은 페이지에서 새 실행을 시작한다.

```js
window.__WEM__.start({ mode: "observe", observeMs: 30000 })
window.__WEM__.status()
window.__WEM__.stop()
window.__WEM__.download({ mask: true })
```

`start`는 실행 완료 시 scan을 반환하는 Promise다. 진행 중 호출하면 같은 실행을 기다린다. `stop`은 수집기 작업을 중지하고 부분 결과를 남긴다. `getResult()`와 `json()`은 현재 기록의 복사본을 제공한다. 같은 문서에서 다시 붙여넣어도 hook은 한 번만 설치된다. 전체 페이지 이동·새로고침 전에는 저장하고 다음 문서에서 다시 실행한다. 여러 파일은 Python으로 병합할 수 있다.

### 읽기 범위와 근거

| 설정 | 기본값 |
| --- | --- |
| `allowedOrigins / includePaths / excludePaths` | 현재 origin, 경로 필터 없음. 경로 필터는 `/`로 시작하는 경로 경계에 적용 |
| `minIntervalMs / jitterMs` | 요청 시작 간격 최소 750ms, 추가 지연 최대 250ms |
| `maxPageDepth / maxScriptDepth / maxQueryVariants` | 문서 3단계, 스크립트 5단계, 경로별 query 변형 5개 |
| `maxRequests / maxDurationMs / requestTimeoutMs` | 150건, 전체 5분, 한 요청 10초 |
| `maxResponseBytes / maxTotalBytes` | 자료당 5 MiB, 수집기 응답 전체 24 MiB |
| `maxCandidates / maxEvidence / observeMs` | 후보 12,000개, 근거 25,000개, 관측 창 3초 |
| `mask / autoDownload` | 모두 꺼짐 |

앱 호출·응답·실패는 별도 근거다. 근거 수는 요청 횟수와 다르다. 정적 참조에서는 원문·문서 기준 주소·근거 위치를 볼 수 있고, 호출 스크립트를 모르면 해당 문서까지만 연결한다. 수집기가 읽은 자료에는 별도 actor와 획득 방법을 기록한다. 재요청한 JS 바이트는 최초 실행된 자료와 다를 수 있다.

브라우저가 공개한 Resource Timing, 접근 가능한 프레임·open shadow root, 설치 뒤 해당 문맥을 통과한 호출만 관측할 수 있다. CORS/CSP 제한, Worker 내부, 이미 저장한 함수, 닫힌 shadow tree, 동적 설정은 누락될 수 있다. 읽기 실패·상한은 issues와 coverage에 남는다. 주소 발견만으로 API를 호출하거나 폼을 제출하지 않는다. 기본 수집은 쿠키·인증 헤더·요청 본문·폼 입력값을 저장하지 않는다. URL·코드 조각에 민감한 값이 있을 때는 마스킹한 별도 파일을 사용한다.

## Python으로 병합·정규화·보고서 만들기

프로젝트 루트 또는 휴대용 ZIP을 푼 디렉터리에서 실행한다. 시스템에서 Python 실행 명령으로 `python3` 또는 `py -3`를 사용하면 아래의 `python` 자리에 넣는다.

```sh
python dist/wem.pyz validate examples/example-scan.json
python dist/wem.pyz summary examples/example-scan.json
python dist/wem.pyz normalize examples/example-scan.json --derive --route-groups -o analysis.json
python dist/wem.pyz validate analysis.json
python dist/wem.pyz report analysis.json -o report.html
```

여러 scan은 먼저 `python dist/wem.pyz merge scan-a.json scan-b.json -o merged.json`으로 합친다. `normalize`는 직접 관계와 origin 그룹을 생성한다. `--derive`는 근거 경로가 있는 페이지→엔드포인트 후보를, `--route-groups`는 숫자·UUID 경로의 표시 그룹을 추가한다. `--mask`는 주소 및 ID를 가명 처리하고 snippet을 제외한 분석 파일을 만든다. 생성한 `analysis.json`은 원본 파일 없이 열 수 있다.

`summary / validate / report`는 scan과 analysis를 모두 받는다. `merge / normalize`의 입력은 scan 또는 병합된 scan이다. 입력 전체 크기 기본 한도는 128 MiB이며 `--max-input-mib`로 조정한다. 실패 이유는 stderr와 종료 코드로 확인한다. 소스 패키지에서는 `python/` 디렉터리로 이동해 `python -m wem --help`를 실행한다. pyz와 소스 실행 모두 설치된 Python만 사용한다.

## 수정·빌드

수정 안내와 검증 기록의 소스 경로는 전체 소스 ZIP 또는 Git 작업 트리를 기준으로 한다. 개발 빌드에는 Node 22, npm과 Python을 사용한다. 휴대용 ZIP에서는 HTML을 그대로 열 수 있다.

```sh
npm ci
npm test
npm run build
python3 -I -S -B -m unittest discover -s tests/python -v
python3 -B -m unittest discover -s tests/contracts -v
python3 -I -S -B scripts/verify_python.py
```

실제 브라우저 검사에는 Playwright가 실행할 수 있는 Chromium과 시스템 글꼴이 필요하다. 개발 환경에서 `npx playwright-core install chromium --only-shell`로 고정 브라우저를 준비하거나 `WEM_CHROMIUM`에 기존 실행 파일의 절대 경로를 지정한다. `npm run test:browser`는 loopback fixture를 실행하고 예제 파일과 측정 기록을 갱신한다. `npm run package`는 검증할 배포 파일과 소스를 별도 ZIP으로 묶는다.

화면 조작과 범례는 [디자인 안내](docs/design.md), 변경할 소스와 검증 명령은 [수정 안내](docs/modify-guide.md), 실제 실행 범위와 산출물 식별자는 [검증 기록](docs/validation.md)에 있다.
