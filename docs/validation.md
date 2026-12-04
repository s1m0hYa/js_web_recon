# Web Endpoint Mapper v1.0.0 검증 기록

**명세 §12의 인수 항목 35개가 통과했다.** 2026-12-03~04 KST에 두 loopback origin의 합성 앱에서 최종 콘솔 번들을 Chromium 141.0.7390.37의 페이지 문맥에 붙여넣었다. 저장한 JSON을 Python 소스·zipapp·오프라인 HTML에 그대로 전달했다. 제품 소스와 배포 파일은 Git 커밋 `5a08074`에 있다. [원래 인수 기준](../WEM_BUILD_BRIEF.txt#L545)

## 검증한 입력과 배포 파일

`example-scan.json`은 브라우저 다운로드와 `window.__WEM__.json()`의 UTF-8 바이트가 일치한다. 페이지 항목 7개, 자료 18개, 엔드포인트 항목 17개, 근거 64개, 직접 관계 40개가 있다. 문서 후보와 fragment도 페이지 수에 포함된다. 수집 범위 밖 링크와 읽기 실패가 기록된 **부분 결과**다. 같은 scan을 `--derive --route-groups`로 정규화해 노드 42개, 직접 관계 40개, 파생 후보 13개, 표시 그룹 2개를 얻었다. [원본 JSON](../examples/example-scan.json) · [분석 JSON](../examples/example-analysis.json) · [독립 보고서](../examples/example-report.html)

| 파일 | 바이트 | SHA-256 |
| --- | ---: | --- |
| `dist/endpoint-mapper.console.js` | 331,222 | `c945dc63359b3c07c2cdf2ee7fd4676fb6dae28780c2ff146efe89c6f6f7104d` |
| `dist/wem-viewer.html` | 81,218 | `d538a0e6668e3171856184fabd342238d3aff9857cd8aaf7802efaa548d28cc8` |
| `dist/wem.pyz` | 45,794 | `b8a96c89767926528f9d91188a69dfa68ee6c101e02c7c7970e7e872b1e4fb6c` |
| `examples/example-scan.json` | 64,692 | `a01f9a0c005c03ba94c0b42c45f57bbd57a14f73f653b56a66304c999d946a30` |
| `examples/example-analysis.json` | 136,989 | `ea0b000d89f71284a08cc4118f41db28b6dcd01462627fcbcacb2875b351b0d8` |
| `examples/example-report.html` | 168,145 | `fbe61a17fb5225c6c79aaf0f956169757c33cc2b0c3d376df9776cc17e1c60fc` |

## 수집과 요청 경계

`node tests/browser/collector.mjs`가 배포 JS로 15개 항목을 검사했다. fixture 서버는 실제 요청 대상과 중단을 별도로 기록했다. 외부 네트워크 요청 시도와 테스트 설정 오류는 각각 0건이었다. [실행별 요청과 관측값](verification/collector.json) · [수집기 검사](../tests/browser/collector.mjs)

| 번호 | 실제 관측 |
| ---: | --- |
| 1 | 링크 위치 `a#to-b`, form의 `POST`와 필드 이름 `topic`, inline offset 42와 외부 JS offset 193을 확인했다. |
| 2 | 같은 `shared.js`의 상대 참조가 각각 `/a/items.json`과 `/b/items.json`이 됐다. 별도의 HTML에서 첫 유효 base `/changed/base/`를 사용했다. |
| 3 | module 기준으로 `/modules/leaf.js`를 찾았다. 같은 fixture에서 Window fetch의 문서 기준과 Axios baseURL 합성 결과도 대조했다. |
| 4 | 중복 query 순서, `%2F`·`%2f`, 마지막 슬래시 유무가 다른 다섯 주소에 별개 ID가 남았다. |
| 5 | `/a/#overview`가 fragment와 페이지맵 간선으로 남았다. 시작 문서 재요청은 0건이었다. |
| 6 | `"pending/" + sku`가 원문과 `dynamic-expression` 사유를 유지했다. 이 식으로 보낸 요청은 0건이었다. |
| 7 | 같은 주소에 서로 다른 근거 `v60`, `v62`가 남았다. 원래 JS의 offset은 각각 41, 64였다. |
| 8 | A에서 앱 호출 시도와 응답 200을 구분했다. B의 실제 호출은 0건이었고 호출한 JS 파일은 미확정으로 남았다. |
| 9 | 같은 URL의 앱 요청·수집기 요청 두 건이 서버에서 시간상 겹쳤다. 각 actor와 중립적인 Resource Timing 기록 3건을 구별했다. |
| 10 | 순환 query는 2종에서 끝났다. 요청·깊이 제한은 각각 서버 요청 1건이었다. 150바이트 자료 제한은 초과 판정용 1바이트까지 읽고 0바이트를 보관했다. 총 예산 128바이트와 시간·요청 타임아웃에 따른 실제 연결 중단을 확인했다. |
| 11 | 범위 밖 링크를 기록했다. 허용 origin의 redirect를 요청한 뒤 외부 origin의 서버에 들어온 요청은 0건이었다. |
| 12 | snapshot에서 근거 15건을 기록했다. 수집기 요청과 서버에 새로 들어온 요청은 각각 0건이었다. |
| 13 | 원격 HTML·JS 파싱 중 코드 표식 실행, img·iframe 표식 요청, source map 본문 읽기는 모두 0건이었다. source map 참조는 남았다. |
| 14 | CSP·CORS fixture 각각에서 근거 3개와 `read-failed`가 남았다. 두 서버 기록은 각각 0건과 1건이었다. 수집기는 브라우저가 밝히지 않은 원인을 미확정으로 보존했다. |
| 15 | 두 번 붙여넣어도 같은 controller와 hook 한 세트였다. stop 후 앱의 this·인수·원래 Promise·본문과 새 wrapper를 보존했다. 수집기 요청은 취소됐고 앱은 응답을 읽을 수 있었다. |

## 공통 계약과 Python

`python3 -B -m unittest discover -s tests/contracts -v`에서 7개가 통과했다. 개발용 Draft 2020-12 검증기에 실제 scan·analysis와 수작업 fixture를 모두 넣었다. `python3 -I -S -B -m unittest discover -s tests/python -v`는 14개 통과였다. 여기에는 미해결 script·page·route의 유형과 마스킹, 끊어진 근거·source map 참조와 출력 파일 보호가 포함된다. Node 단위 검사는 `node --test --experimental-test-isolation=none --test-reporter=spec tests/unit/*.test.mjs`로 17개가 통과했다. [공통 계약](../contracts/report.schema.json) · [분석 계약](../contracts/analysis.schema.json)

`python3 -I -S -B scripts/verify_python.py`는 Python 3.12.3에서 소스와 별도 디렉터리에 복사한 zipapp에 각각 23번의 CLI 호출을 수행했다. 오류 입력에는 종료 코드와 stderr도 확인했다. Windows에서는 공식 CPython 3.9.13 임베디드 배포판으로 동일 zipapp의 다섯 명령을 실행했다. 중복 병합 후 실행 1개, 예제와 같은 의미 그래프, 출력 HTML에 동일한 분석 JSON이 들어 있음을 확인했다. [Python 인수 기록](verification/python.json) · [Windows 3.9 실행 기록](verification/windows-python39.json)

| 번호 | 실제 관측 |
| ---: | --- |
| 16 | 버전·객체 구조·실행별 엔터티·근거·관계 참조를 검사했다. 미지원 버전, 없는 근거 ID, 잘못된 배열 타입, 깨진 JSON을 거부했다. |
| 17 | 실제 scan에 summary·validate·normalize·report를 적용했다. 독립 분석의 원본과 근거 64개가 유지됐고 같은 분석으로 다시 만든 보고서가 배포 예제와 바이트까지 같았다. |
| 18 | 같은 실행을 반복 병합하면 실행 1개였다. 다른 origin을 포함하도록 만든 합성 실행과는 같은 로컬 근거 ID 64개가 공존했다. 동일 run ID의 내용 충돌은 오류로 종료했고 기존 출력은 보존했다. |
| 19 | 입력 파일의 전후 SHA-256이 같았다. 별도 마스킹 분석에서 구체 주소 16개는 16개 별칭으로 남았고 원본 주소와의 겹침은 0개였다. |
| 20 | 외부 site-packages를 제외한 소스 실행과 zipapp에서 다섯 명령이 동작했다. zipapp이 읽은 내장 HTML의 바이트가 `dist/wem-viewer.html`과 같았다. |
| 27 | 원본 배열 순서를 바꾼 파일로 노드 42개·관계 53개·그룹의 전체 구조와 ID가 일치했다. 의미 그래프 SHA-256은 `8ffb15b334e06c15974b6ce74fe51a3fe413afb30e9b4b3995c85b0b87afaac7`이었다. |
| 28 | query 순서·이중 키·인코딩·슬래시가 다른 원본 주소 5개를 정규화한 뒤에도 구체 노드 5개였다. |
| 29 | 공통 JS의 A·B 상대 주소와 정적 근거 `v53`, `v147`을 보존했다. 해당 주소의 앱 호출 간선은 A 1개, B 0개였다. |
| 30 | 한 주소의 offset 41·64와 실행별 근거를 각각 조회했다. 두 실행을 합치면 근거 128개, 같은 실행을 반복 입력하면 64개였다. 원본 실행의 앱 시도 2건과 수집기 자료 요청 7건은 별도로 집계했다. |

## 오프라인 화면

`node tests/browser/viewer.mjs`가 네트워크를 차단한 Chromium에서 최종 HTML을 `file://`로 열었다. 브라우저 파일 선택, drag-and-drop, 키보드, 다운로드를 사용했다. 개발 전용 대량·오류·비신뢰 문자 fixture는 실제 브라우저가 생성한 배포 예제와 구분했다. [UI 인수 기록](verification/viewer.json) · [데스크톱 화면](screenshots/graph.png) · [좁은 화면](screenshots/narrow.png)

| 번호 | 실제 관측 |
| ---: | --- |
| 21 | 파일 선택으로 실제 scan을 열고 직접 간선 `e12`의 근거를 읽었다. 원본 저장 결과는 입력과 동일한 SHA-256이었다. |
| 22 | 독립 보고서 한 파일만 새 디렉터리에 복사해 열었다. 연결된 근거를 탐색하는 동안 HTTP(S) 요청 시도 0건이었다. |
| 23 | `items.json` 검색으로 선택한 ID가 표와 Inspector에서 일치했다. 필터 초기화·요약 링크가 작동했고 기본 필터로 저장한 관계 목록의 전체 ID가 입력에서 계산한 목록과 같았다. |
| 24 | 간선과 표 행의 선택이 양방향으로 일치했다. 이웃 1단계 23노드에서 2단계 31노드로 늘었고 페이지맵은 7간선이었다. 1,003노드·1,001간선 fixture에서 18노드·17간선을 그렸다. 표의 25행 페이지 이동과 전체 데이터 검색으로 마지막 항목에 도달하는 동작을 확인했다. |
| 25 | 종료 script 문자열·태그·이벤트 속성·javascript URL을 담은 원본과 생성 보고서에서 표식 연결·실제 삽입 요소·이벤트 속성·해당 링크가 모두 0개였다. 원문과 snippet은 텍스트로 읽혔다. |
| 26 | 빈 수집, 잘못된 JSON, 끊어진 참조, 미지원 scan 9.0·analysis 9.1이 각 상태로 표시됐다. 한글과 691자 URL은 390px 화면의 Inspector 안에서 줄바꿈됐다. |
| 31 | 접힌 origin 그룹의 원래 멤버 35개·내부 간선 45개를 조회했다. 내부 간선을 고르면 그룹이 열리고 원래 근거가 나왔다. 별도 숫자 경로 fixture의 후보 그룹은 멤버 2개, 파생 간선 2개, 실제 앱 호출 필터 결과 0개였다. |
| 32 | 분석 JSON만 연 뷰어와 보고서 각각에서 간선 **53개 전부**를 선택했다. 실행 ID·원래 근거 ID의 조합 77개, 원문, 파생 규칙과 기반 간선이 입력과 일치했다. |
| 33 | 전체 53간선에서 관계 레이어 하나씩 켰을 때 정적 31/숨김 22, 앱 2/숨김 51, 수집기 7/숨김 46, 파생 13/숨김 40이었다. 첫 화면에서 수집기 레이어는 꺼져 있었다. |
| 34 | 입력 전·빈 수집·실패한 빈 수집 모두 표시 노드 0개였다. 출처가 fixture인 입력은 화면과 내보내기에 표시됐다. |
| 35 | 1500×900에서 좌측 패널 231px, 중앙 그래프 939px, Inspector 330px를 측정하고 확대·이동·맞춤을 확인했다. 390×844에서 패널 전환, 키보드 초점, reduced-motion과 한글 렌더링을 확인했다. 전체 실행에서 페이지 오류와 HTTP(S) 요청 시도는 모두 0건이었다. |

## 재현 빌드와 ZIP 인수

`python3 scripts/verify_build.py --offline`은 별도 디렉터리에서 소스와 lockfile로 시작해 로컬 npm 캐시로 빌드했다. 콘솔 JS·뷰어 HTML·pyz·Python 템플릿·제3자 고지 5개가 배포 파일과 바이트 단위로 같았다. 실제 수집을 새로 실행하면 실행 ID·시각·loopback 포트가 달라진다. 위 해시는 배포된 실행과 파일을 식별한다. [재현 빌드 기록](verification/build.json)

`python3 scripts/package_release.py`로 휴대용 ZIP과 전체 소스 ZIP을 만든 뒤, `node tests/browser/portable.mjs`가 둘을 새 디렉터리에 풀어 검사한다. 두 ZIP의 제품 파일과 예제 6개의 해시, 추출한 콘솔 JS에서 새로 얻은 scan, 추출한 소스·pyz의 CLI, 오프라인 뷰어·보고서를 확인한다. 최종 ZIP 두 개의 SHA-256과 이 실행의 결과는 ZIP 옆 `SHA256SUMS`와 `verification.json`에 있다.

## 초기 환경 점검

2026-12-02 KST에 Ubuntu 24.04.5 LTS, WSL2 x86_64의 프로젝트 작업 디렉터리에서 확인했다. 아래 검사는 준비 환경을 검증한다. 제품 인수 결과는 위 표에 있다.

| 확인 대상 | 실제 결과 |
| --- | --- |
| 개발 명령 | `python3 --version` 3.12.3, `node --version` v22.23.3, `npm --version` 10.9.9. 이 셸에서는 Python 명령으로 `python3`를 사용한다. |
| 파일·소스 도구 | Git 2.43.0, ripgrep 15.2.0, curl 8.5.0. 초기 Git 상태는 첫 커밋 전이었고 명세 파일 다섯 개가 있었다. |
| JS 기본 테스트 | Node ESM에서 내장 `node:test`, `node:assert/strict`, `URL`로 한글 상대 경로와 `?key=b&key=%2F` 샘플을 검사했다. 결과는 1건 통과, 0건 실패였다. |
| Python 표준 라이브러리 | 임시 패키지에 UTF-8 템플릿을 넣고 `zipapp.create_archive`로 묶었다. ZIP 엔트리와 무결성을 검사하고 `python3 -I -S -B probe.pyz`로 새 프로세스에서 `importlib.resources.files`를 통해 읽었다. 종료 코드 0, 출력은 `<p>한글 자료</p>`(UTF-8 20바이트)였다. |
| 스키마 개발 검증기 | 시스템의 Python `jsonschema` 4.10.3에서 `Draft202012Validator.check_schema`와 간단한 객체 검증을 실행했다. 배포 CLI는 표준 라이브러리로 자체 계약을 검사한다. |
| JS 패키지 | 초기 프로젝트 작업 디렉터리에서 `require.resolve`로 조회한 `playwright`, `playwright-core`, `puppeteer`, `puppeteer-core`, `esbuild`, `rollup`, `acorn`, `@babel/parser`, `ajv`, `parse5`는 모두 `MODULE_NOT_FOUND`였다. Go 실행 파일도 PATH에서 찾지 못했다. |
| Linux 브라우저 | Linux PATH·일반 설치 위치·Playwright/Puppeteer 캐시에서 실행 가능한 Chromium을 찾지 못했다. 기본 셸의 Windows 호출에서는 `UtilBindVsockAnyPort:317: socket failed 1`이 나왔다. |
| 호스트 브라우저 | 승인된 WSL 호스트 호출로 Windows 버전 10.0.26300.9974와 **Chrome 158.0.8127.89**를 확인했다. Headless Chrome이 로컬 HTML에서 UTF-8 JSON을 읽어 `data-result="pass"`를 출력했다. 첫 UNC 임시 프로필에서는 캐시 잠금 경고가 있었고, Windows 임시 디렉터리의 전용 프로필로 반복하니 종료 코드 0, 오류 로그 0줄이었다. |

브라우저 점검 파일은 [file-api.html](../tests/browser/fixtures/file-api.html)이다. Windows 임시 디렉터리에 그 파일을 복사하고 Chrome을 `--headless --no-first-run --no-default-browser-check --disable-background-networking --disable-component-update --disable-sync --user-data-dir=<전용 프로필> --virtual-time-budget=3000 --dump-dom` 및 해당 `file:///` 주소로 실행했다. 페이지가 메모리에서 만든 `File`의 한글 데이터를 `File.text()`로 읽었다. 최종 파일 선택과 렌더링 결과는 위의 제품 인수 표에 기록했다.

## M0 공통 계약과 fixture

2026-12-02 KST, 프로젝트 루트에서 아래 명령을 실행했다.

| 명령 또는 입력 | 관측 결과 |
| --- | --- |
| `python3 -B -m unittest discover -s tests/contracts -v` | **6개 통과.** Draft 2020-12 스키마 2개와 양쪽 입력, 미지원 버전·잘못된 actor·기반 간선 누락을 검사했다. 원본 해시, 그래프 ID, 직접·파생 관계의 근거와 실제 JS 위치도 일치했다. Python 감사 훅으로 DNS·소켓 연결·송신을 차단하고 반복했을 때도 6개 통과, 네트워크 시도 0건이었다. |
| `python3 -I -S -B -m unittest discover -s tests/contracts -v` | 의미·출처 검사 **4개 통과**, 개발용 `jsonschema` 검사 2개는 의도대로 skip. |
| `tests/browser/fixtures/shared-script/` | A와 B의 문서·공유 JS 및 JSON 응답을 확인했다. 로컬 Node VM에서 공유 스크립트를 등록했을 때 요청 0회, 버튼 콜백 한 번 뒤 예상 상대 URL의 요청 1회를 확인했다. |
| `contracts/fixtures/shared-script.scan.json` | 수작업 기대 입력. SHA-256 `e055c2168f6fb9d656d4a1f4523333a258fcd923d283adae25dfd1f8c283c4bd`. A·B의 정적 참조와 A에서만 발생한 호출 시도를 모델링했다. |
| `contracts/fixtures/shared-script.analysis.json` | 수작업 기대 분석. SHA-256 `825497ad2e62c40ea53dda2f47e8298f464bcf82742e85da8df0ebc004e079de`. 노드 6개, 직접 간선 7개, 선택적 파생 후보 1개, 근거 7개, 표시 그룹 1개다. |
