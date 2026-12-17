# 자정의 신호 (Arkham-LCG 모듈 분리형 웹 보드게임)

`Arkham_Horror_LCG_모듈분리형_개발명세서_v1.0`의 아키텍처와 규칙 계약을 기반으로 구현한 **Zero-dependency Node.js + WebSocket** 협력 카드 보드게임입니다.

## 실행 방법

```powershell
cd arkham-lcg
npm start
# 또는 start.bat 더블클릭
```

- 로컬 접속: `http://localhost:3003`
- 같은 Wi-Fi LAN 멀티플레이: 콘솔에 표시되는 `http://<내부IP>:3003`로 참가

## 테스트 실행

```powershell
cd arkham-lcg
npm test
```

## 모듈 구조

| 경로 | 역할 |
|---|---|
| `packages/contracts/` | ID·버전 검증, 오류 코드, 정규화 SHA-256 해시, 결정론적 PRNG(`mulberry32-v1`), 허용 DSL 연산자 레지스트리 |
| `packages/content-registry/` | 팩 로더, 스키마/참조/그래프/라이선스 검증기, `content_lock` 생성, 시나리오 준비 계획 컴파일러 |
| `packages/rules-engine/` | 규칙 프로필(`demo`, `legacy`, `chapter2`), 안전한 표현식 DSL, `DeckValidator`, 순수 규칙 엔진(라운드 4단계, ST1~ST8 능력 테스트, 틈새 공격, 반격/경계/초연/추적/쇄도, 피해/공포 분배, 비공개 정보 필터링 `project`, 서명된 `buildResult`) |
| `packages/campaign-service/` | 캠페인 상태 전이, `StartContext`, 멱등 `applyResult`, XP 원장 및 덱 업그레이드, 조사자 교체 |
| `packages/session-service/` | 서버 권위 명령 게이트웨이, `command_receipts` 중복 방지, 낙관적 잠금(`expected_version`), 디스크 영속 저장(`data/store.json`), 협력 AI 동료 |
| `content/` | 자체 창작 데모 팩(`original_demo`): 조사자 3인, 플레이어 카드 28종(Lv.0~2), 약점 3종, 적 4종, 음모 4종, 장소 4곳, 목적/사건, 시나리오(`demo:scenario:station`), 2부작 캠페인(`demo:campaign:midnight_signal`), 한국어 로케일 |
| `public/` | 실시간 웹 테이블탑 UI (로비/멀티플레이 방, 인터랙티브 노드 지도, 능력 테스트/피해 분배/멀리건 모달, 캠페인 허브 & XP 덱 업그레이드) |
| `tests/verification.test.js` | 명세서 검증 매트릭스(`A01~A08`, `C01~C04`, `E01~E09`, `S01~S06`, `P01~P08`, `M01~M08`, `T01~T25`) 자동화 테스트 |
