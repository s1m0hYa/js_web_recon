# 참고 프로젝트 감사

각 저장소의 Git 트리와 커밋에 고정한 원본 파일을 확인했다. 주 디자인 참고인 WebGraph를 먼저 싣는다. 검토 시각은 UTC이며 현지 날짜는 2026-12-02 KST다. 이번 조사에서 다섯 프로젝트의 코드를 WEM에 포함하거나 upstream 프로그램을 실행한 건수는 0건이다.

## WebGraph · 그래프 화면의 주 참고

`kitakitaaura/webgraph`의 `main`을 `29449ee37746bf8e68f03c08659a2f58709079e3`에 고정해 2026-12-01 23:16 UTC에 확인했다. README는 페이지 연결 시각화, 노드 검색과 여러 형식 내보내기를 소개한다. 이 조사는 저장소 트리와 소스를 읽은 결과다. 렌더링·스캔·성능은 미검증이다. [고정 트리](https://github.com/kitakitaaura/webgraph/tree/29449ee37746bf8e68f03c08659a2f58709079e3) · [README](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/README.md#L10-L28)

| 검토 항목 | 코드에서 확인한 동작과 WEM 결정 |
| --- | --- |
| 구성·스타일 | `index.html`은 전체 화면 Canvas, 상단 도구막대, 왼쪽 레이어·클러스터, 오른쪽 검색·Inspector를 둔다. CSS는 선 격자와 반투명 패널을 쓴다. WEM은 이 배치를 참고해 검색을 파일·실행 선택과 함께 상단에 둔다. 도트 격자와 청록·자홍 선택 표시는 WEM의 테마 토큰으로 구현한다. [화면](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/index.html#L10-L124) · [스타일](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/styles.css#L65-L111) |
| 탐색 | `fitGraph`, `selectNode`, `updateInspector`는 보이는 노드에 맞추기와 이웃 선택을 연결하고 `runSearch`는 첫 가시 일치 노드로 초점을 옮긴다. WEM의 viewer 상태에서 노드와 간선 ID를 모두 선택할 수 있게 하고 표와 Inspector가 같은 ID를 읽게 한다. 간선 선택 뒤 원문 근거 열기, 그룹 접기 뒤 같은 근거 다시 열기, 키보드로 같은 행 선택하기를 인수 검증한다. [선택과 Inspector](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/app.js#L1624-L1692) · [검색](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/app.js#L1759-L1770) · [레이어·그룹](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/app.js#L2021-L2059) |
| 입력·오류 | `startLiveScan`은 SSE에 연결하며 `file:`·초기 응답 지연·빈 스트림 오류에서는 `startDemoScan`이 합성 그래프를 만든다. `samplePayload`도 선택한 유형에 맞춰 내용을 생성한다. 둘 다 미채택한다. WEM의 파일 입력은 빈 데이터·부분 데이터·오류를 별도로 표시하고 Inspector는 입력의 evidence를 읽는다. [입력 분기](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/app.js#L564-L622) · [미리보기](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/app.js#L1694-L1736) |

라이선스는 README 끝의 MIT 표기를 확인했다. 조사 커밋의 전체 6개 파일에 독립된 라이선스 원문·NOTICE가 없고 `index.html`, `app.js`, `styles.css`에서도 파일별 고지를 찾지 못했다. 채택 범위는 화면 구성과 상호작용 설계다. 코드·스타일·로고 복사와 패키지 의존은 0건이다. [라이선스 표기](https://github.com/kitakitaaura/webgraph/blob/29449ee37746bf8e68f03c08659a2f58709079e3/README.md#L61-L63) · [파일 목록](https://github.com/kitakitaaura/webgraph/tree/29449ee37746bf8e68f03c08659a2f58709079e3)

## PathMiner · 표와 필터의 보조 참고

`m0hx65/PathMiner`의 `main`을 `61532cabd20a8c2dbd671b3cc693858372755880`에 고정해 2026-12-01 23:16 UTC에 확인했다. README는 로컬 Chrome MV3 확장의 요청 관측, URL 그룹, 필터와 내보내기를 소개한다. manifest의 버전은 2.2.0이다. 확장 설치·기능 실행은 미검증이다. [README](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/README.md) · [manifest](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/manifest.json#L2-L15) · [개인정보 처리 설명](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/PRIVACY.md#L5-L15)

| 검토 항목 | 코드에서 확인한 동작과 WEM 결정 |
| --- | --- |
| 표 | 팝업은 요약 버튼, 검색·메서드·상태 필터를 제공한다. `passesFilters`, `getVisibleEntries`, `renderEntries`는 필터링과 화면에 그릴 행 수를 구분하고 검색 결과가 없을 때 초기화 동작을 제공한다. WEM의 표·그래프에 같은 필터를 쓰고 원본·일치·표시 개수를 구분한다. 필터가 빈 결과를 만들었을 때와 입력 자체가 비었을 때를 따로 검증한다. [팝업](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/popup.html#L184-L249) · [필터](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/popup.js#L608-L655) · [행 제한·빈 결과](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/popup.js#L743-L782) |
| URL·실행 범위 | `normalizeUrl`은 query를 정렬·재조합하고 `crawlPage`는 문자열 접두어로 범위를 비교한다. `createEntryRow`는 미확인 메서드를 GET으로 표시한다. WEM은 URL 원문·query 순서와 미확인 상태를 보존하고 파싱한 origin으로 비교한다. 한정된 작업의 큐·처리 상태를 따로 기록하는 원칙만 참고한다. 확장 전용 권한, 추정 점수, 능동 검사 기능은 미채택한다. [URL](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/background.js#L74-L87) · [범위와 큐](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/background.js#L848-L874) · [행 표시](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/popup.js#L846-L875) |

라이선스는 루트 `LICENSE`의 MPL-2.0 전문을 확인했다. `background.js`, `popup.js`, `popup.html`, `manifest.json`에서 별도 파일별 고지는 발견하지 못했다. 향후 해당 코드를 배포할 경우 적용 소스 제공 방법과 기존 고지 보존 조건을 검토한다. 이번 채택은 설계와 WEM 자체 회귀 사례에 한정하며 소스·이미지·테스트를 복사한 내역은 없다. [라이선스 §§3.1–3.4](https://github.com/m0hx65/PathMiner/blob/61532cabd20a8c2dbd671b3cc693858372755880/LICENSE#L157-L204) · [고정 트리](https://github.com/m0hx65/PathMiner/tree/61532cabd20a8c2dbd671b3cc693858372755880)

## EASYapi

`gsubigya/EASYapi` · `main` · `ef5ff71a9916bfe1be4dae8faf870ed0aade001d` · 2026-12-01 22:52 UTC. GitHub의 해당 커밋 트리와 원본 파일을 열어 검토했다. 콘솔 및 확장의 실제 실행은 이번 조사 범위 밖이다. [고정 트리](https://github.com/gsubigya/EASYapi/tree/ef5ff71a9916bfe1be4dae8faf870ed0aade001d)

- **README의 설명**은 콘솔 설치 후 브라우저 트래픽을 관측하고 이미 로드한 스크립트를 선택적으로 다시 읽는다는 것이다. 설치 전 기록은 Resource Timing 버퍼에 남은 범위로 제한된다고 설명한다. [README](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/README.md#L7-L24)
- **소스의 `installFetch`**는 원래 Promise를 반환하고, `installXHR`는 자신이 설치한 함수가 여전히 걸려 있을 때 복구한다. `recordRefs`는 정적 문자열의 관측 여부를 false로 기록한다. `stop` 후에도 기존 수집 결과에 접근할 수 있고 `exportJSON`은 JSON 문자열을 반환한다. [fetch](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L866-L890) · [XHR](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L967-L1011) · [정적 근거](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L1172-L1177) · [종료](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L1279-L1309) · [export](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L820-L844)
- **WEM 적용**은 수명주기와 출처 표시의 설계 참고다. 수집기 회귀 검사에는 Promise 동일성, 다른 래퍼가 설치된 뒤 stop, 기존 결과 보존을 넣는다. 원본은 본문 일부를 clone하고 숫자 경로와 끝 슬래시를 접어 결과 키를 만든다. WEM의 기본 근거는 본문 대신 위치와 관측 메타데이터를 담고, 실제 URL을 보존하면서 그룹을 표시 계층에서만 만든다. [본문 미리보기](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L920-L933) · [경로 처리](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L238-L256) · [결과 키](https://github.com/gsubigya/EASYapi/blob/ef5ff71a9916bfe1be4dae8faf870ed0aade001d/console.js#L521-L548)
- **라이선스**는 확인 불가다. 커밋 전체 파일 목록에서 별도 라이선스·고지 파일을 찾지 못했고 루트와 확장 README, 콘솔 소스, 확장의 텍스트 파일에서 라이선스 표시를 찾지 못했다. 설계만 참고하며 코드·아이콘·문구는 배포물에 포함하지 않는다. [전체 파일 목록](https://api.github.com/repos/gsubigya/EASYapi/git/trees/ef5ff71a9916bfe1be4dae8faf870ed0aade001d?recursive=1)

## jsluice

`BishopFox/jsluice` · `main` · `0ddfab153e060a9eeaded4d8669233f7c071e7e4` · 2026-12-01 22:52 UTC. GitHub 원본 코드와 테스트를 읽었으며 Go 라이브러리·CLI·테스트 실행은 미실시다. [고정 트리](https://github.com/BishopFox/jsluice/tree/0ddfab153e060a9eeaded4d8669233f7c071e7e4)

- **README의 설명**은 Tree-sitter로 URL 사용 구문을 찾고 값을 알 수 없는 식에 `EXPR`을 넣는 방식이다. **소스에서 확인한 동작**은 `NewAnalyzer`의 소스 파싱, `GetURLs`의 노드 종류별 matcher 선택, fetch 구문과 단순 문자열의 서로 다른 결과 유형, `Source`에 구문 원문을 보관하는 처리다. [README](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/README.mkd#L27-L77) · [파서](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/analyzer.go#L21-L43) · [구문 분기](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/url-matchers.go#L28-L50) · [fetch·문자열 결과](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/url-matchers.go#L257-L319)
- **WEM 적용**은 추출 규칙과 기대값 fixture의 설계 참고다. jQuery의 여러 호출 형식, JS 리터럴 escape의 원문·값 쌍을 독자적인 입력으로 검증한다. `matchXHR`의 메서드 이름·첫 인자 휴리스틱과 `CollapsedString`의 자리표시자는 오인 가능성이 있다. WEM은 호출 대상이나 값이 불분명하면 근거·미해결 사유를 남기고 해당 문자열을 요청 주소로 사용하지 않는다. Go 파서와 CLI는 콘솔·Python 배포 의존성에서 제외한다. [jQuery](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/url-match-jquery.go#L9-L53) · [XHR](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/url-match-xhr.go#L34-L71) · [표현식](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/tree.go#L168-L194) · [DecodeString](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/strings.go#L182-L209) · [escape 기대값](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/strings_test.go#L7-L50) · [구문 fixture](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/analyzer_test.go#L5-L21)
- **루트 MIT 라이선스**에는 2023 Bishop Fox가 표시되어 있다. 코드나 상당 부분을 실제로 복사·배포할 때 저작권 및 허가 고지를 함께 전달하는 조건이다. 이번 채택은 설계·테스트 관점에 한하며 소스와 테스트 데이터의 복사는 없다. [LICENSE](https://github.com/BishopFox/jsluice/blob/0ddfab153e060a9eeaded4d8669233f7c071e7e4/LICENSE)

## Katana

`projectdiscovery/katana` · `dev` · `4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334` · 2026-12-01 22:52 UTC. GitHub의 Go 소스와 테스트 코드를 확인했다. 크롤러 및 upstream 통합 테스트 실행은 미실시다. [고정 트리](https://github.com/projectdiscovery/katana/tree/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334)

- **README의 설명**에는 깊이·지속 시간·응답 읽기 크기·지연 설정과 JSONL 출력이 있다. **소스에서 확인한 동작**은 `Shared.Enqueue`가 깊이를 넘은 발견을 기록한 뒤 큐에서 제외하고 범위 통과 여부를 별도로 검사한다는 것이다. `NewCrawlSessionWithURL`의 세션 시간 제한, `Shared.Do`의 취소 가능한 지연, 요청·응답·오류를 나누는 `output.Result`도 확인했다. [README](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/README.md#L129-L139) · [속도·출력 설명](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/README.md#L216-L241) · [큐 경계](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/engine/common/base.go#L135-L172) · [세션](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/engine/common/base.go#L406-L423) · [취소](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/engine/common/base.go#L574-L592) · [출력](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/output/result.go#L9-L19)
- **WEM 적용**은 수집 제한 및 테스트 설계 참고다. 발견 근거와 읽기 대상 여부를 따로 저장하고 중단 시 부분 결과와 이유를 남긴다. 유사 도메인 경계와 실제 읽은 바이트 상한은 로컬 fixture로 검증한다. WEM의 요청 허용 범위는 명시적인 origin이며 Go 네트워크 엔진·헤드리스 실행·도메인 단위 범위 정책은 가져오지 않는다. upstream 통합 셸은 바이너리를 빌드한 뒤 종료 코드를 검사한다. WEM도 실제 배포물로 확인한다. [범위 판정](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/utils/scope/scope.go#L70-L113) · [경계 사례](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/utils/scope/scope_test.go#L53-L79) · [스트리밍 바이트 제한 시험](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/pkg/engine/common/redirect_bodycap_test.go#L20-L50) · [통합 진입점](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/integration_tests/run.sh#L3-L23)
- **루트 MIT 라이선스**에는 2022 ProjectDiscovery가 표시되어 있다. 코드나 상당 부분을 실제 배포에 포함할 때 원문의 저작권·허가 고지를 동봉한다. 이번 조사로 WEM에 추가한 Go 코드나 종속 패키지는 없다. [LICENSE.md](https://github.com/projectdiscovery/katana/blob/4bd9e728c0cceff3a93d35f00c5a2bb11a5ac334/LICENSE.md)

## v1에 포함한 개발 패키지와 배포 코드

| 패키지 | 고정 버전 | 적용 범위와 고지 |
| --- | --- | --- |
| Acorn | 8.19.0 | 콘솔 번들에서 대상 JS를 실행하지 않고 AST·코드 위치를 얻는다. npm 배포본 MIT 원문 확인. |
| parse5 | 7.3.0 | 정적 HTML을 브라우저 문서와 분리된 트리로 파싱한다. npm 배포본 MIT 원문 확인. |
| entities | 6.0.1 | parse5의 문자 참조 처리 의존성. npm 배포본 BSD-2-Clause 원문 확인. |
| esbuild | 0.25.12 | 개발용 번들러. 생성 자산의 헬퍼를 고려해 MIT 원문을 함께 제공한다. |
| playwright-core | 1.56.1 | 개발용 Chromium 검증. npm 배포본의 Apache-2.0 표기를 확인했다. 휴대용 ZIP에는 자동화 패키지·브라우저가 들어가지 않는다. |

프로젝트의 개발 의존성은 정확한 버전과 무결성 값으로 고정했다. 빌드는 실제 배포 패키지의 라이선스 원문으로 콘솔 헤더와 고지 파일을 생성한다. [lockfile](../package-lock.json) · [동봉 고지](../THIRD_PARTY_NOTICES)
