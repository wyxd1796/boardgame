# 보드게임

보드게임을 선택하는 간단한 메인 페이지입니다.

## 구조
- `index.html` : 메인 선택 페이지
- `css/style.css` : 기본 스타일
- `js/games-data.js` : 보드게임 목록 설정
- `js/app.js` : 목록 렌더링
- `assets/images/` : 게임 대표 이미지
- `games/` : 개별 보드게임 파일 폴더

## 새 게임 추가 방법
1. `games/<게임ID>/index.html`에 게임 파일을 넣습니다.
2. `js/games-data.js`에서 해당 게임의 `ready`를 `true`로 바꾸거나 새 항목을 추가합니다.
