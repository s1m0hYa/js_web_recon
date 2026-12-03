# 진행 상황

**2026-12-02 KST · M0 초기화 완료. 다음 작업은 M1 snapshot → JSON → 그래프 → 근거다.**

| 준비한 것 | 현재 근거 |
| --- | --- |
| 요구사항·분담 | 초기 작업 트리에는 명세 다섯 개와 첫 커밋 전 Git 저장소가 있었다. 원본을 보존했고 목표·인수 조건은 [GOAL.md](GOAL.md), 단계별 의존성과 쓰기 범위는 [PLAN.md](PLAN.md)에 정리했다. |
| 참고 조사 | WebGraph·PathMiner·EASYapi·jsluice·Katana의 README·소스·라이선스를 커밋 단위로 조사했다. 각각의 적용·제외 근거와 고정 링크가 [감사 기록](docs/reference-audit.md)에 있다. |
| 개발 입력 | `contracts/`에 scan·analysis 1.0 스키마와 공유 스크립트의 두 문서 문맥을 담은 fixture 쌍, `tests/`에 계약 테스트와 로컬 브라우저 입력을 준비했다. [아키텍처](docs/architecture.md) · [수정 안내](docs/modify-guide.md) |
| 실제 검증 | 계약 테스트 6/6 통과. 표준 라이브러리 격리 실행은 4개 통과·개발 도구 검사 2개 skip. Python zipapp 자원 읽기와 Windows Headless Chrome의 `file://` File API 사전 점검도 통과했다. [환경·명령·결과](docs/validation.md) |

**첫 구현**은 로컬 문서 A의 링크·스크립트·inline 위치를 추가 요청 없이 수집한 뒤, 실제 콘솔 번들이 만든 JSON을 단일 HTML에서 열어 간선의 DOM 근거를 확인하는 것이다. 이어 문서 A/B의 공유 JS 사례로 수집과 분석을 확장한다.

**남은 조건**은 M1–M5다. 제품 collector·CLI·viewer, lockfile·배포물·실제 생성 샘플 및 35개 제품 인수 결과는 후속 작업이다. 프로젝트 문서는 다음 Goal의 입력으로 준비했다.

**환경 제약**은 WSL 내부의 Chromium·Playwright·프로젝트 JS 의존성 부재다. 개발용 번들러와 자동화 러너는 M1에서 고정할 예정이다. 기존 호스트 Chrome의 전용 Windows 임시 프로필로 로컬 파일을 실행하는 경로를 확인했으므로 초기 구현을 막는 blocker는 없다.
