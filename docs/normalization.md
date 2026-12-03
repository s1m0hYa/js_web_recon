# Python 정규화와 출처

입력 하나에는 `normalize`를 바로 실행한다. 여러 입력은 `merge`로 실행별 이름공간을 유지한 뒤 정규화한다. 결과의 `source`에 원본 실행과 자료·위치·근거를 내장하므로 분석 JSON 하나로 Inspector를 열 수 있다.

```sh
python wem.pyz validate scan.json
python wem.pyz merge scan-a.json scan-b.json -o merged.json
python wem.pyz normalize merged.json -o analysis.json
python wem.pyz normalize merged.json --derive --route-groups -o grouped-analysis.json
python wem.pyz summary analysis.json
python wem.pyz report analysis.json -o report.html
```

소스 실행은 `python/`에서 `python -m wem` 뒤에 같은 인자를 준다. `summary`는 JSON을 stdout으로 출력한다. `validate`는 검사한 형식·버전을, 출력 파일을 쓰는 명령은 그 경로를 stdout에 출력한다. 입력·파일 오류는 stderr와 종료 코드 1, 명령 사용 오류는 2다. 

## 병합과 다시 실행

| 경우 | 보존하는 값과 결과 |
| --- | --- |
| 한 실행의 같은 입력을 반복 | run ID와 내용이 같으면 한 번 포함한다. 비교 전 엔터티·근거·관계·URL 목록과 페이지맵 참조를 순서에 독립적으로 정렬한다. 원문 문자열 및 순서에 의미가 있는 다른 배열은 그대로 비교한다. |
| 같은 run ID에 다른 내용 | 충돌한 run ID와 입력 경로를 표시하고 출력을 중단한다. 원래 실행을 구분할 수 있는 별도 수집 입력이 필요하다. |
| 다른 run에서 같은 로컬 ID 사용 | 원래 ID를 보존한다. `sourceRefs`, `sourceEdgeRefs`, `evidenceRefs`의 각 원소는 `{runId, id}`다. 같은 자료 주소의 여러 버전과 각각의 근거가 함께 남는다. |
| 이미 병합한 파일을 다시 병합 | `inputs[].sha256`와 `runIds`에 원래 파일 해시를 유지한다. 원본 입력의 추가 envelope 필드는 입력별 `metadata`에 보관한다. 정규화의 `inputSha256`은 이번에 읽은 단일 파일 바이트의 해시다. |

`merge`와 `normalize`는 scan 1.0 및 같은 형식의 병합 입력을 받는다. `summary`, `validate`, `report`는 analysis 1.0도 받는다. 기본 합산 입력 한도는 128 MiB이며 각 명령의 `--max-input-mib N`으로 바꿀 수 있다. HTML 템플릿 한도는 16 MiB다. 경로·심볼릭 링크·하드링크가 같은 입력을 가리키는 출력은 거부한다. 쓰기는 대상 디렉터리의 임시 파일에 마친 후 원자적으로 교체한다. [파일 입출력](../python/wem/io.py) · [병합](../python/wem/merge.py)

## ID 규칙 버전 1

제공된 URL 문자열을 그대로 키에 넣는다. `?k=b&k=a`와 `?k=a&k=b`, `%2F`와 `%2f`, 경로의 대소문자 및 끝 슬래시 차이는 유지한다. Python은 브라우저가 기록한 URL을 다시 해석하거나 서버를 조회하지 않는다.

| 항목 | 해시에 넣는 배열 |
| --- | --- |
| site·page·script·resource·해결된 endpoint | `[type, 기록된 주소]`. site는 origin, page는 fragment가 포함된 URL, 자료는 자료 URL, endpoint는 request URL을 쓴다. request URL이 없는 지원 종류는 기록된 resolved URL을 쓴다. |
| inline·주소 없는 자료·미해결 식 | `[type, null, runId, contextPageId, resourceId, 원래 항목 ID]`. 문서·자료·위치가 다른 발생 건을 서로 합치지 않는다. 원문·해결 규칙·미해결 사유는 내장된 원본 항목과 근거에서 읽는다. |
| 직접 관계 | `[type, sourceId, targetId, contextPageId, actor]`. 같은 키라면 원래 간선 및 근거 참조의 합집합을 유지한다. |
| 파생 관계 | 직접 관계 키 뒤에 `derivationRule`과 정렬된 개별 `basisEdgeIds`를 덧붙인다. |
| 표시 그룹 | `[rule, 그룹값]`. 멤버 노드는 원래 간선·근거를 그대로 가진다. |

배열을 공백 없는 JSON으로 직렬화하고 비ASCII 문자를 유지한 UTF-8 바이트의 SHA-256 전체를 소문자 hex로 쓴다. 접두사는 각각 `n-`, `e-`, `g-`다. 키가 다른데 ID가 같으면 오류다. 노드·관계·그룹은 ID순, 원본 참조는 run ID와 원래 ID순이다. 같은 입력을 재정규화해도 의미 그래프와 ID가 같다. 실행 시각과 원본 배열 순서·파일 바이트 해시는 별도의 출처 정보다. [식별자](../python/wem/identity.py) · [그래프 생성](../python/wem/graph.py)

## 기본 그래프와 선택 옵션

- 기본 그래프는 직접 기록한 관계와 `origin` 표시 그룹을 담는다. 앱의 호출 시도·응답·실패, 정적 참조, 수집기 요청은 서로 다른 근거로 남는다. `summary`는 실제 배열 길이와 실패 **근거 수**를 센다. 한 요청이 만든 이벤트 여러 건을 요청 횟수로 환산하지 않는다.
- `--derive`는 같은 run의 같은 문서가 참조한 스크립트에 그 문서 문맥의 직접 endpoint 참조가 있을 때 `page_endpoint_candidate`를 추가한다. 이미 같은 문서·대상에 실제 앱 호출이 있으면 후보는 생략한다. 근거는 기반 직접 간선들의 합집합이고 actor는 `unknown`이다. 분석에서 다른 run의 기록만 이어 붙여 경로를 만들지 않는다.
- `--route-groups`는 같은 origin에서 숫자·UUID 경로 세그먼트를 `{id}`로 바꾼 경로에 concrete endpoint가 2개 이상일 때 후보 그룹을 만든다. 쿼리는 그룹 라벨에서 생략하고 원래 노드에 보존한다. 그룹에는 `candidate: true`가 붙는다.
- `--mask`는 출력의 내장 scan부터 별도 파생 사본을 만든다. URL 전체와 origin, 원문, selector, 로컬 ID는 필드별 결정적 SHA-256 별칭을 사용한다. snippet·자유 텍스트·확장 필드는 생략하거나 대체한다. 자료 해시·시각·수치 위치와 참조 관계는 남는다. 규칙명 `wem-pseudonyms/v1`을 분석 옵션과 각 실행의 provenance에 기록하고 마스킹된 ID 키에 정책을 포함한다. 콘솔의 실행별 별칭이나 다른 마스킹 정책은 해당 실행에 한정해 식별한다. 동일성 비교가 가능한 결정적 별칭이므로 후보값을 이미 아는 사람은 해시를 대조할 수 있다. [마스킹](../python/wem/masking.py)

`validate`는 패키지에 포함한 두 계약에서 실제 사용하는 구조 키워드, 시간·버전, 로컬 ID와 참조, 관계의 actor·근거·문맥을 확인한다. analysis에서는 내장 원본에서 직접 관계와 선택된 투영을 재구성해 ID·근거 집합·그룹·집계를 대조한다. 원본 입력을 받지 않은 상태에서 해시의 외부 진위나 관측의 사실성까지 증명할 수는 없다. 필드를 바꿀 때는 구조·의미 검사를 함께 수정한다. [구조 검사](../python/wem/schema.py) · [의미 검사](../python/wem/validation.py) · [수정 안내](modify-guide.md)

```sh
python3 -I -S -B -m unittest discover -s tests/python -v
python3 -B -m unittest discover -s tests/contracts -v
```
