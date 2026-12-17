# SPLENDOR 3D — Renaissance Tabletop Edition

스플렌더 기본판 통합 규칙 및 게임 데이터 명세서(v1.0)를 100% 반영한 3D 테이블탑 웹 보드게임입니다.

## 주요 특징
- **실물 보드게임 3D 테이블탑 (Three.js)**: 마호가니 원목 프레임, 에메랄드 벨벳 매트, 줄어드는 3D 카드 더미, 90장 고유 절차적 일러스트 개발 카드, 쌓여 있는 묵직한 포커칩 보석 토큰, 귀족 메달리온 타일, 포물선 비행 및 카드 뒤집기 물리 애니메이션.
- **절차적 보드게임 사운드 (Web Audio API)**: 세라믹 포커칩 부딪힘, 카드 슬라이드, 구매 화음, 귀족 영입 팡파레, 마지막 라운드 종소리.
- **솔로 / 로컬 멀티 / 온라인 멀티플레이어**:
  - **솔로**: 2~4인 구성, 3단계 난이도(입문 / 전략가 / 마스터) AI 대전
  - **로컬 멀티**: 한 화면에서 2~4인 Pass & Play (비공개 예약 보호 가림막 지원)
  - **온라인 멀티**: 외부 패키지 없이 작동하는 Python 비동기 WebSocket 방 코드 실시간 대전 (친구 + AI 혼합 가능)
- **규칙 100% 검증**: 명세서 14장 검증 벡터 **T01 ~ T30** 및 모든 상태 불변식 자동 테스트 통과.

## 실행 방법
1. `start_game.bat` 더블 클릭 (또는 터미널에서 실행):
   ```powershell
   & "C:\Users\이재홍\AppData\Local\Python\bin\python.exe" -m server.server --port 8765
   ```
2. 브라우저에서 `http://localhost:8765` 접속 (같은 Wi-Fi의 다른 기기에서는 콘솔에 표시된 LAN URL로 접속해 온라인 멀티 가능!).

## 자동 테스트 실행 (T01 ~ T30)
```powershell
& "C:\Users\이재홍\AppData\Local\Python\bin\python.exe" -m unittest discover -s tests -v
```
