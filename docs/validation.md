# 검증 기록

## 초기 환경 점검

2026-12-02 KST에 Ubuntu 24.04.5 LTS, WSL2 x86_64의 프로젝트 작업 디렉터리에서 확인했다. 아래 검사는 준비 환경을 검증한다. 제품 인수 상태는 다음 표에 별도로 기록한다.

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

브라우저 점검 파일은 [file-api.html](../tests/browser/fixtures/file-api.html)이다. Windows 임시 디렉터리에 그 파일을 복사하고 Chrome을 `--headless --no-first-run --no-default-browser-check --disable-background-networking --disable-component-update --disable-sync --user-data-dir=<전용 프로필> --virtual-time-budget=3000 --dump-dom` 및 해당 `file:///` 주소로 실행했다. 페이지가 메모리에서 만든 `File`의 한글 데이터를 `File.text()`로 읽었다. 최종 파일 선택·네트워크 차단·WEM 렌더링은 M1/M4에서 실제 입력으로 검증한다.

## M0 공통 계약과 fixture

2026-12-02 KST, 프로젝트 루트에서 아래 명령을 실행했다.

| 명령 또는 입력 | 관측 결과 |
| --- | --- |
| `python3 -B -m unittest discover -s tests/contracts -v` | **6개 통과.** Draft 2020-12 스키마 2개와 양쪽 입력, 미지원 버전·잘못된 actor·기반 간선 누락을 검사했다. 원본 해시, 그래프 ID, 직접·파생 관계의 근거와 실제 JS 위치도 일치했다. Python 감사 훅으로 DNS·소켓 연결·송신을 차단하고 반복했을 때도 6개 통과, 네트워크 시도 0건이었다. |
| `python3 -I -S -B -m unittest discover -s tests/contracts -v` | 의미·출처 검사 **4개 통과**, 개발용 `jsonschema` 검사 2개는 의도대로 skip. |
| `tests/browser/fixtures/shared-script/` | A와 B의 문서·공유 JS 및 JSON 응답을 확인했다. 로컬 Node VM에서 공유 스크립트를 등록했을 때 요청 0회, 버튼 콜백 한 번 뒤 예상 상대 URL의 요청 1회를 확인했다. |
| `contracts/fixtures/shared-script.scan.json` | 수작업 기대 입력. SHA-256 `e055c2168f6fb9d656d4a1f4523333a258fcd923d283adae25dfd1f8c283c4bd`. A·B의 정적 참조와 A에서만 발생한 호출 시도를 모델링했다. |
| `contracts/fixtures/shared-script.analysis.json` | 수작업 기대 분석. SHA-256 `825497ad2e62c40ea53dda2f47e8298f464bcf82742e85da8df0ebc004e079de`. 노드 6개, 직접 간선 7개, 선택적 파생 후보 1개, 근거 7개, 표시 그룹 1개다. |

## 제품 인수 기준

번호는 [원래 명세 §12](../WEM_BUILD_BRIEF.txt#L545)의 항목과 같다. 구현 후 각 묶음에 입력, 검증 명령, 실제 출력, 미충족 번호를 추가한다. 현재 최종 배포물로 통과를 입증한 묶음은 0개다.

| 번호 | 로컬 fixture에서 확인할 결과 | 완료 증거 | 상태 |
| --- | --- | --- | --- |
| 1–7 | DOM·인라인·외부 JS에서 각 발견 위치를 보존한다. 공통 스크립트를 서로 다른 `base`의 두 문서에서 해석한다. fetch·import·Axios의 기준, 중복 query의 순서·인코딩·슬래시, fragment, 여러 위치의 근거를 확인한다. 미해결 식에서 발생한 수집 요청은 0건이어야 한다. | 기대 URL·위치 목록, 실제 scan, fixture 요청 기록 | 대기 |
| 8–9 | 실행되지 않은 참조, 앱 호출 시도·응답, 수집기 요청을 나눈다. 같은 URL에 앱과 수집기 기록을 만들어 actor 및 미확정값을 대조한다. | 실행별 이벤트·근거·관계 목록과 fixture 요청 기록 | 대기 |
| 10–15 | 순환·query 증가, 시간·바이트·개수 예산에서 종료한다. origin 경계·redirect를 지키고 snapshot·정적 파싱에서 부수 요청 또는 코드 실행이 0건인지 센다. 읽기 실패·중단의 부분 결과, 중복 설치·원복·앱 요청 및 본문 보존을 확인한다. | 제어된 두 로컬 origin의 요청 로그, 종료 이유·제한·앱 동작 비교 | 대기 |
| 16–20 | 실제 scan으로 스키마·버전·참조와 CLI 5개 명령을 검사한다. 병합 시 동일 실행의 중복 입력, 서로 다른 origin과 ID 충돌을 처리한다. 원본 바이트와 마스킹·정규화 출력의 분리를 확인하고 소스 실행·zipapp 내장 템플릿을 검사한다. | 입력 전후 SHA-256, CLI stdout·stderr·종료 코드, 독립 분석 JSON과 HTML | 대기 |
| 21–22 | 네트워크를 차단한 Chromium에서 `file://` 뷰어로 파일을 선택해 열고 별도 디렉터리에 보고서 한 파일만 복사해 연다. | 브라우저 버전, 선택 파일과 표시 결과, HTTP(S) 요청 시도 0건 | 대기 |
| 23–26 | 검색·필터·요약·내보내기와 노드·간선·이웃·표·Inspector의 선택을 대조한다. 대량 입력, 빈·잘못된 입력 및 미지원 버전, 긴 URL·한글을 확인한다. 비신뢰 텍스트 fixture에서 실행·외부 요청 횟수는 모두 0이어야 한다. | 선택 ID·근거와 표시 수, 파일 출력, 요청·실행 기록 및 화면 | 대기 |
| 27–30 | 입력 순서를 바꾼 분석 결과의 의미 그래프와 ID가 같아야 한다. URL 원문·문서 문맥·자료 위치·실행 출처 보존을 확인한다. 공통 JS를 공유하는 두 페이지에 관측되지 않은 호출이 생기는지 검사한다. | 입력·원문 비교, 정렬한 노드·간선 비교, 실행별 근거 집계 | 대기 |
| 31–34 | 그룹을 접고 펴도 모든 원래 근거를 조회할 수 있어야 한다. 독립 analysis와 report에서 간선별 근거를 연다. 네 관계 필터의 표시·숨김 합계, collector 기본 숨김을 대조한다. 빈 결과·실패의 상태와 명시적으로 선택한 예시의 표시를 확인한다. | 근거 참조 전수 검사, 필터별 ID와 수, 예시를 지원할 때 화면·export 표기 | 대기 |
| 35 | 실제 입력으로 중앙 그래프·레이어 패널·Inspector를 렌더링한다. 넓은 창과 좁은 창에서 한글·긴 URL·키보드 포커스·reduced-motion을 확인한다. | 최종 HTML로 캡처한 화면, 뷰포트·브라우저·키보드 동작 기록 | 대기 |

## 증거 남기는 방법

1. 제품 검증은 로컬 합성 fixture에서 실행한다. 기대값 파일과 브라우저에서 얻은 원본 JSON을 구별하고 앱이 일으킨 동작은 테스트 쪽에서 수행한다. 긴 URL·중복 query·공통 JS·두 문서 문맥을 여러 단계에 재사용한다.
2. 빌드 후 최종 콘솔 JS를 Chromium 페이지의 main world에서 실행한다. 종료 시각과 이유, 설정, 부분 결과, fixture 요청 로그를 남긴다. 오프라인 검증은 파일을 연 탭의 HTTP(S) 요청 **시도**를 기록해야 하며 단순히 응답에 실패한 요청도 집계한다.
3. 동일 scan으로 소스 실행과 `.pyz` 실행 결과를 비교한다. 원본 해시와 의미 그래프를 비교할 때 규약이 허용한 생성 시각 등 비의미 메타데이터만 제외한다. 잘못된 입력에서 stderr·종료 코드 및 기존 출력 파일 보존도 확인한다.
4. 각 기록에 날짜, 커밋 또는 빌드 식별자, 도구 버전, 입력 이름·SHA-256, 명령, 기대값과 관측값, 통과·부분·실패 상태를 적는다. 검증한 배포 파일의 SHA-256을 보관하고 포장한 파일과 대조한다. 재빌드하면 달라진 배포물을 다시 검증한다.
