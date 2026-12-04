# 개발 순서

v1.0.0은 M0부터 M5까지 인수했다. 아래 표는 같은 개발 순서를 재현하거나 변경의 영향 범위를 찾을 때 사용한다. 실제 입력·명령·결과는 [검증 기록](docs/validation.md)에 있다.

| 단계 | 선행 조건 | 작업과 종료 증거 |
| --- | --- | --- |
| M0 초기화 | 명세 5종 | 실제 소스·라이선스 감사, 도구 조사, 공통 계약 초안과 두 문서 fixture, 검증 목록을 준비한다. 현재 상태는 [PROGRESS.md](PROGRESS.md)에 있다. |
| M1 최소 경로 | M0 계약 | DOM과 inline에서 직접 확인한 근거를 snapshot JSON에 담고 로컬 뷰어의 간선 하나를 선택해 근거까지 연다. 소스·번들 간 차이를 줄이기 위해 첫 콘솔 번들과 단일 HTML을 이 단계에서 만든다. 실제 Chromium JSON과 화면으로 닫는다. |
| M2 수집 확대 | M1 scan | 외부 스크립트와 문서별 URL 해석, AST·낮은 신뢰도의 문자열 후보, 수명주기와 앱 관측을 추가한다. 동일 출처의 허용된 자료 읽기에 범위·시간·바이트 제한을 적용하고 부분 결과를 보존한다. 인수 1–15가 주 증거다. |
| M3 Python·뷰어 | M1 계약과 실제 scan | Python 검증·요약 → 병합 → 정규화 → 보고서 순서로 연결한다. UI는 같은 입력으로 그래프·표·Inspector, 필터·이웃·그룹·페이지맵을 완성한다. M2와 병행하고 각 경로에 M2의 실제 scan을 다시 넣는다. |
| M4 통합 검증 | M2·M3 배포물 | 최종 JS·HTML·Python 소스와 pyz로 35개 인수 조건을 확인한다. 실제 화면, 입력·출력 및 배포물 해시, 브라우저·Python 버전과 남은 실패를 기록한다. |
| M5 패키징 | M4 검증 | 검증한 파일을 휴대용 ZIP으로 포장한다. 실제 샘플과 소스·lockfile·한국어 안내·고지를 맞추고, 새 디렉터리에서 ZIP만 풀어 두 사용 경로를 다시 연다. |

## 첫 구현 단위

1. `contracts/fixtures/shared-script.scan.json`에서 두 페이지의 서로 다른 상대 URL과 근거를 확인한다. `python3 -B -m unittest discover -s tests/contracts -v`로 준비 상태를 재현한다.
2. `src/core/`에 문서 base 해석과 JS 추출을, `src/collector/model.js`에 실행별 ID·근거 기록을 둔다. 현재 문서의 링크·script·inline 정적 참조를 읽는 snapshot 진입점에서 `window.__WEM__.getResult()`와 JSON 내보내기를 연결한다.
3. `src/viewer/`에서 File API → 계약 확인 → raw 직접 관계 투영 → 간선 선택 → 원래 위치 표시를 연결한다. 입력 없음·빈 결과·오류를 실제 상태로 표시한다.
4. 개발용 번들러 버전과 lockfile을 고정한다. `tests/browser/fixtures/shared-script/`를 loopback에서 열고 **빌드된** 콘솔 JS를 실행한다. 생성한 scan을 `file://` 뷰어로 열어 원문과 위치를 대조한다. 수작업 기대 JSON과 실제 생성 파일은 따로 보관한다.

## 병렬 작업의 쓰기 범위

| 담당 | 단독 수정 범위 | 다른 담당에게 넘길 값 |
| --- | --- | --- |
| 아키텍처·계약 | `contracts/`, 이 계획, 빌드·패키징 설정 | 승인된 kind/version, ID·관계·근거 규약, 양쪽 입력 fixture |
| Collector·core | `src/collector/`, `src/core/`, `tests/unit/` | run 내부의 원문·문맥·근거, 제한 및 종료 사유 |
| Python | `python/wem/`, `tests/python/` | 같은 계약의 병합·analysis, 안정 ID 비교값, 템플릿 삽입 지점 |
| UI | `src/viewer/` | raw/analysis 입력 어댑터, 공통 선택 상태, 내장용 HTML 템플릿 |
| 검증 | `tests/contracts/`, `tests/browser/`, `docs/validation.md` | fixture별 기대값·실측 차이, 실제 배포 파일 해시 |

참고 조사는 프로젝트별로 나눠 파일·ref·라이선스를 확인한 뒤 한 명이 [감사 기록](docs/reference-audit.md)에 통합한다. 계약 변경은 담당자가 fixture와 함께 반영하고 소비자가 동일 버전을 검사한다. 공용 템플릿은 UI에서 한 번 빌드해 Python 패키지에 자원으로 넣는다.
