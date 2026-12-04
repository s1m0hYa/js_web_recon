# 수정 안내

## 지금 실행할 수 있는 검사

프로젝트 루트에서 다음 명령을 실행한다. 첫 명령은 설치된 개발용 `jsonschema`도 사용한다. 둘째 명령은 외부 Python 패키지를 제외하고 같은 fixture의 참조·원문·ID를 검사한다.

```sh
python3 -B -m unittest discover -s tests/contracts -v
python3 -I -S -B -m unittest discover -s tests/contracts -v
```

비교 입력은 [수집 fixture](../contracts/fixtures/shared-script.scan.json)와 [독립 분석 fixture](../contracts/fixtures/shared-script.analysis.json)다. 두 페이지가 같은 스크립트를 읽어도 상대 주소는 문서별로 다르다. A에서만 버튼을 눌렀을 때를 모델링했다. B의 파생 후보에서 원래 두 간선과 근거까지 따라갈 수 있다. 실제로 브라우저가 생성한 입력은 `examples/example-scan.json`에 있다.

fixture 앱을 직접 열 때는 아래 명령을 실행하고 같은 기기의 브라우저에서 `http://127.0.0.1:8765/a/`를 연다. 두 페이지의 ‘자료 읽기’는 자기 문서의 `items.json`을 읽는다. 종료는 터미널에서 `Ctrl+C`다. 이 서버는 개발 fixture 전용이다.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory tests/browser/fixtures/shared-script
```

## 기능별 수정 위치

개발 패키지는 프로젝트 루트에서 `npm ci`로 준비한다. 브라우저 검사는 `npm run build`로 만든 배포 파일을 읽는다.

| 바꾸려는 것 | 수정 방법 | 최소 검증 |
| --- | --- | --- |
| JS 추출 패턴·기술 단서 | `src/core/extraction/`에서 구문 종류·필요한 문맥·근거 규칙을 정한다. DOM 기술 단서는 `src/collector/dom/collect.js`에서 역할과 근거 ID를 남긴다. 일치 예시와 이름만 같은 함수·주석 등 반례를 함께 둔다. | `node --test tests/unit/extraction.test.mjs`. 기대한 원문 위치와 미확정 사례를 비교한다. |
| 읽기 범위·요청 간격 | `src/collector/config.js`의 기본값과 `crawl/`의 실행 제한을 고친다. 실제 적용 설정은 run에 기록한다. | `npm run test:browser`에서 snapshot 신규 요청 0건, 허용 origin·시작 간격·중지 후 부분 결과를 확인한다. |
| URL 처리 | `src/core/url/`에서 문서·module·명시적 base 규칙을 수정한다. 새 규칙의 이름, 원문, 선택한 base, 결과를 한 사례에 함께 남긴다. | `node --test tests/unit/url.test.mjs`와 위 계약 검사를 실행한다. 중복 query·인코딩·fragment·trailing slash 및 공통 JS의 두 문맥을 대조한다. |
| ID·정규화·그룹 | `python/wem/identity.py`에 키, `normalize.py`에 출처·병합된 참조, `graph.py`에 직접/파생 간선과 그룹을 둔다. 표시만 접고 펴는 동작은 `src/viewer/state/`와 `graph/projection/`에서 고친다. | `python3 -m unittest discover -s tests/python -v`와 계약 검사. 입력 순서 교환, 같은 실행 반복, 다른 run의 같은 ID, 모든 간선의 근거, 접기 전후 member ID를 비교한다. |
| 결과 필드·버전 | `contracts/report.schema.json` 또는 `analysis.schema.json`에 타입·필수 여부·미확정값 의미를 적는다. 기존 fixture도 계속 읽어야 한다. 의미가 달라지면 버전·지원 목록과 입력별 오류 표시를 함께 갱신한다. | 위 계약 검사, JS 읽기와 Python `validate` 양쪽에서 기존 입력·새 입력·미지원 버전을 연다. |
| 색·글꼴·도트·간선·배치 | `src/viewer/styles/theme.css`의 배경·강조·격자·간격·글꼴 토큰을 바꾼다. 노드 모양·선·화살표는 `graph/renderers/`와 범례, 좌표 계산은 `graph/layouts/`에서 바꾼다. | `npm run build` 후 `npm run test:browser`. 같은 입력을 넓고 좁은 창에서 열고 긴 URL, 키보드 포커스, reduced-motion, 간선·표 선택을 확인한다. |
| Python 명령 | `python/wem/cli.py`에 인수·종료 코드, 해당 모듈에 처리를 추가한다. 파일 읽기·버전 검사는 공통 IO를 사용한다. | `python3 -m unittest discover -s tests/python -v`. `python/`에서 `python3 -m wem --help`, 패키징 후 루트에서 `python3 dist/wem.pyz --help`로 양쪽 진입점을 확인한다. |

## fixture와 배포물 갱신

수집 fixture의 바이트가 달라지면 `sha256sum contracts/fixtures/shared-script.scan.json`으로 해시를 확인한다. 대응하는 분석 fixture의 `source`, `sourceRuns[].inputSha256s`와 바뀐 규칙의 기대값을 함께 갱신한다. 테스트 코드에 기대한 이유를 남겨 실제 구현의 출력을 그대로 정답으로 덮어쓰는 일을 방지한다.

소스를 수정한 뒤에는 재빌드한 콘솔 JS·HTML·pyz를 사용 경로별로 검증한다. Python 내장 보고서와 별도 뷰어는 같은 빌드 템플릿을 쓴다. 최종 파일의 해시와 실제 출력은 [검증 기록](validation.md)에 남긴다.
