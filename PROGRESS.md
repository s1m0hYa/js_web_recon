# 진행 상황

**2026-12-04 KST · WEM v1.0.0 완료.** 휴대용 ZIP과 전체 소스 ZIP을 새 디렉터리에 풀어 각각 검사했다. 바로 시작하려면 휴대용 ZIP의 `examples/example-report.html`을 연다. [한국어 사용법](README.ko.md) · [검증 기록](docs/validation.md)

| 단계 | 확인한 결과 |
| --- | --- |
| M0 조사·계약 | 다섯 참고 저장소의 고정 커밋·소스·라이선스를 조사했다. scan·analysis 1.0 스키마, 기대 fixture, 단계별 계획을 마련했다. Git `b07de9a`. [참고 조사](docs/reference-audit.md) |
| M1–M2 수집 | 콘솔 번들의 실제 Chromium 인수 15/15. 두 문서의 공통 JS, 정적·관측·수집기 근거, 예산·중단·원복·응답 본문 보존을 검사했다. Git `76ef234`. [수집기 실측](docs/verification/collector.json) |
| M3 분석·화면 | CLI 다섯 명령과 Graph·Table·Page Map·Inspector를 연결했다. 원본 64근거, 분석 42노드·53간선. 독립 보고서와 분석 파일에서 모든 간선의 원래 근거를 열었다. Git `00fabfa`, `5a08074`. [Python](docs/verification/python.json) · [뷰어](docs/verification/viewer.json) |
| M4 통합 | 명세 인수 35/35, JS 단위 17개, Python 단위 14개, 공통 계약 7개 통과. Linux Python 3.12.3과 Windows Python 3.9.13에서 zipapp을 실행했다. [최소 버전 검사](docs/verification/windows-python39.json) |
| M5 포장 | 깨끗한 개발 빌드의 5개 파일이 바이트 단위로 일치했다. 두 ZIP의 배포물·예제 해시를 대조하고 추출한 JS로 새 snapshot을 만들어 뷰어와 보고서를 오프라인으로 열었다. [재현 빌드](docs/verification/build.json) |

두 ZIP, SHA-256 목록과 압축 해제 후의 실행 기록은 `release/`에 있다. 설치 전 호출, Worker 내부, 접근할 수 없는 frame·shadow root 및 CORS/CSP로 읽지 못한 자료는 수집 한계로 표시한다. [수정 안내](docs/modify-guide.md)
