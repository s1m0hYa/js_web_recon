Web Endpoint Mapper — 신규 에이전트 시작 패키지
작성일: 2026-12-01 (Asia/Seoul)
개정: WebGraph 중심 UI / Python 정규화 / 사이버펑크·도트 디자인.

이 패키지는 새 코딩 에이전트에 전달하는 프롬프트·명세다.
실제 Web Endpoint Mapper 구현 파일이 이미 들어 있는 패키지는 아니다.
이번 대화에서 다른 개발 세션을 시작하거나 플랫폼 Goal을 등록한 것은 아니다.

포함 파일
- WEM_BUILD_BRIEF.txt: 전체 개발 명세·아키텍처·검증·완료 조건.
- WEM_START_GOAL.txt: 새 Goal을 시작할 입력문.
- WEM_RESUME_GOAL.txt: 기존 프로젝트를 새 에이전트 세션으로 넘길 때의 입력문.
- WEM_GRAPH_UPDATE.txt: 이미 작업 중인 에이전트에 이번 그래프·디자인 변경을 전달할 추가 지시문.
- README_START_HERE.txt: 이 안내.

가장 간단한 사용법
1. 새 프로젝트 폴더를 만든다. 기존 작업을 유지하려면 별도 폴더 또는 별도 checkout을 사용한다.
2. 이 패키지를 그 폴더에 풀고, 특히 WEM_BUILD_BRIEF.txt를 프로젝트 루트에 둔다.
3. 그 폴더를 사용하는 새 Codex CLI·IDE 또는 Goal 지원 앱 세션을 연다.
4. WEM_START_GOAL.txt의 전체 내용을 에이전트 입력창에 붙여넣는다.
5. /goal은 OS 셸 명령이 아니다. Goal을 지원하는 에이전트의 입력창에서 사용한다.
6. 실제 Goal 상태가 활성화됐는지 해당 UI 또는 CLI 상태로 확인한다.

Codex CLI 예시
프로젝트 폴더에서 codex를 실행한 뒤 에이전트 입력창에 Goal 문안을 넣는다.
CLI에서 /goal은 현재 Goal 확인, /goal pause는 중단, /goal resume는 재개, /goal clear는 제거에 쓰인다.
앱에서는 Goal 진행 표시의 제어 버튼을 사용하도록 안내하는 문서도 있으므로 제품별 UI를 따른다.

ChatGPT 웹 Work에서 사용할 경우
공식 문서는 웹의 장기 작업에 목표·제약·검토 기준을 프롬프트로 주는 방식을 안내한다.
WEM_BUILD_BRIEF.txt를 첨부하고 WEM_START_GOAL.txt의 첫 /goal만 제외한 본문을 전달하면 된다.
현재 인터페이스에서 /goal이 실제 명령으로 지원되는지는 따로 확인한다.
텍스트로 Goal이라고 쓰거나 GOAL.md를 만들었다는 것만으로 플랫폼 Goal이 활성화되는 것은 아니다.

중단과 재개
Goal은 현재 대화·세션의 목표 상태다. 새 대화로 자동 이전된다고 가정하지 않는다.
기존 작업을 같은 세션에서 재개하거나, 새 세션에는 프로젝트 파일과 WEM_RESUME_GOAL.txt를 함께 전달한다.
Goal은 예산·권한·환경 조건에 따라 중단될 수 있으며 무조건적인 무기한 실행 보장이 아니다.

이번 v1의 범위
- JS 수집기: DOM·HTML·JS·runtime 관측·제한된 재귀 수집·JSON.
- HTML 뷰어: WebGraph를 참고한 그래프 중심 화면·오프라인 파일 열기·검색·필터·근거·표·페이지맵.
- Python: 표준 라이브러리만으로 요약·검사·병합·정규화·독립 HTML 생성.
- 정규화 결과: 원본 출처·근거를 보존하는 analysis.json과 노드·간선·표시 그룹.
- 디자인: 어두운 화면·청록/자홍 강조·절제된 도트 장식, 읽기 쉬운 URL·코드·한글.
- 수정 가능한 모듈형 소스와 간단한 배포물.
- 참고 프로젝트 조사·실제 검증·한국어 사용 및 수정 안내.

이미 이전 버전으로 작업 중이라면
기존 소스·사용자 수정을 유지하고 개정된 WEM_BUILD_BRIEF.txt를 전달한다.
WEM_GRAPH_UPDATE.txt의 내용을 현재 에이전트에게 추가 지시로 붙여넣는다.
새 프로젝트를 다시 만들거나 활성 Goal을 지우는 절차가 아니다. 현재 진행 상태에 변경 요구를 반영한다.

Python 목표 사용 흐름
python wem.pyz merge scan-a.json scan-b.json -o merged.json
python wem.pyz normalize merged.json -o analysis.json
python wem.pyz report analysis.json -o report.html
하나의 scan이면 merge를 생략한다. 이 명령은 구현을 위한 목표 인터페이스이며 이 프롬프트 패키지에 실행 프로그램이 포함되어 있지는 않다.

주요 디자인 참고
https://github.com/kitakitaaura/webgraph
참고 프로젝트의 UI 소스를 검토해 작성했다. 이 패키지는 그 프로젝트를 직접 실행하거나 성능·정확도를 보증한 결과가 아니다.

공식 참고
https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex
https://learn.chatgpt.com/docs/long-running-work
