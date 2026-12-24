/**
 * 보드게임 목록
 * 새 게임을 추가할 때:
 * 1. games/<게임ID>/ 폴더를 만들고 게임 파일(index.html 등)을 넣습니다.
 *    (실시간 멀티플레이가 필요하면 ../../js/supabase-room.js 공용 모듈을 import)
 * 2. 아래 배열에 항목을 추가하고 ready를 true로 설정합니다.
 * 3. GitHub에 push하면 Vercel에 자동 배포됩니다.
 */
window.BOARDGAMES = [
  {
    id: 'splendor-3d',
    title: '스플렌더 3D',
    en: 'SPLENDOR 3D',
    description: '보석을 모아 개발 카드를 확보하고 귀족의 후원을 얻는 3D 테이블탑 전략 게임',
    players: '2~4인 · 솔로/온라인',
    icon: 'gem',
    entry: 'games/splendor-3d/public/index.html',
    ready: true,
  },
  {
    id: 'yutnori',
    title: '윷놀이 한마당',
    en: 'YUTNORI 3D',
    description: '3D 나무 윷을 던져 말을 업고 잡으며 지름길로 완주하는 전통 파티 게임',
    players: '2~4인 · 솔로/온라인',
    icon: 'dice',
    entry: 'games/yutnori/public/index.html',
    ready: true,
  },
  {
    id: 'las-vegas',
    title: '라스베가스',
    en: 'LAS VEGAS',
    description: '6개 카지노에 주사위를 전략적으로 베팅해 가장 큰 상금을 노리는 심리전',
    players: '2~5인 · 솔로/온라인',
    icon: 'crown',
    entry: 'games/las-vegas/public/index.html',
    ready: true,
  },
  {
    id: 'rummikub-3d',
    title: '루미큐브 3D',
    en: 'RUMMIKUB 3D',
    description: '숫자·색상 타일을 조합하고 테이블 위 세트를 재배치해 손패를 먼저 비우는 3D 두뇌 보드게임',
    players: '2~4인 · 솔로/로컬/온라인',
    icon: 'tiles',
    entry: 'games/rummikub-3d/public/index.html',
    ready: true,
  },
  {
    id: 'im-the-boss',
    title: '아임 더 보스 3D',
    en: "I'M THE BOSS! 3D",
    description: '실사 3D 원목 테이블과 16개 기업 보드 위에서 6대 투자자 일족과 협상하고 보스·여행·정지 카드로 판을 뒤집는 3D 협상 보드게임',
    players: '2~6인 · 솔로/온라인',
    icon: 'briefcase',
    entry: 'games/im-the-boss/public/index.html',
    ready: true,
  },
  {
    id: 'neon-rush',
    title: '네온 러시',
    en: 'NEON RUSH',
    description: '스킬 카드와 주사위로 트랙을 질주하며 상대를 견제하는 네온 아케이드 레이스',
    players: '2~4인 · 솔로/온라인',
    icon: 'discs',
    entry: 'games/neon-rush/public/index.html',
    ready: true,
    hidden: true,
  },
  {
    id: 'arkham-lcg',
    title: '아컴 LCG',
    en: 'ARKHAM LCG',
    description: '조사자가 되어 시나리오의 미스터리를 파헤치는 협력 카드 보드게임',
    players: '1~4인 · 준비 중',
    icon: 'key',
    entry: 'games/arkham-lcg/public/index.html',
    ready: false,
    hidden: true,
  },
];
