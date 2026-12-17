# BOARDGAME

별도 게임 서버 없이 **Vercel (정적 호스팅) + Supabase Realtime (실시간 멀티플레이)**로 운영하는 보드게임 포털입니다.

## 폴더 구조
- `index.html` : 메인 보드게임 선택 페이지
- `css/style.css` : 메인 스타일
- `js/games-data.js` : 메인 페이지 보드게임 목록 설정
- `js/app.js` : 메인 목록 렌더링
- `js/supabase-config.js` : 공용 Supabase URL / Publishable Key 설정
- `js/supabase-room.js` : 공용 방 기반 Supabase Realtime 멀티플레이 모듈
- `assets/images/` : 대표 이미지
- `games/` : 개별 보드게임 폴더 (`splendor-3d`, `yutnori`, `las-vegas`, `neon-rush`, `arkham-lcg`, `_template`)

## 새 보드게임 추가 방법 (서버 설정 불필요)
1. `games/_template/`를 복사해 `games/<게임ID>/` 폴더를 만듭니다.
2. 모든 파일 경로(CSS/JS/이미지)는 상대경로(`./...`, `../...`)로 작성합니다.
3. 온라인 멀티플레이가 필요하면 공용 모듈(`../../js/supabase-room.js`)을 import해 방 생성·참가를 연결합니다.
4. `js/games-data.js`에 새 게임 항목을 추가하고 `ready: true`로 설정합니다.
5. GitHub `main` 브랜치에 커밋·푸시하면 Vercel에 자동 배포됩니다.
