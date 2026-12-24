(function () {
  'use strict';

  const ICONS = {
    gem: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 3 18 3 22 9 12 21 2 9 6 3"></polygon><line x1="2" y1="9" x2="22" y2="9"></line><polyline points="12 21 8.5 9 12 3 15.5 9 12 21"></polyline></svg>',
    stones: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="9" cy="9" r="4.2" fill="currentColor" fill-opacity="0.25"></circle><circle cx="15.5" cy="15.5" r="4.2"></circle></svg>',
    crown: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18"></path><path d="M4 15l2-9 6 4 6-4 2 9H4z"></path></svg>',
    discs: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="3.5" width="17" height="17" rx="3"></rect><line x1="12" y1="3.5" x2="12" y2="20.5"></line><line x1="3.5" y1="12" x2="20.5" y2="12"></line><circle cx="7.8" cy="7.8" r="1.6" fill="currentColor" stroke="none"></circle><circle cx="16.2" cy="16.2" r="1.6" fill="currentColor" stroke="none"></circle></svg>',
    dice: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"></rect><circle cx="9" cy="9" r="1.1" fill="currentColor" stroke="none"></circle><circle cx="15" cy="9" r="1.1" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"></circle><circle cx="9" cy="15" r="1.1" fill="currentColor" stroke="none"></circle><circle cx="15" cy="15" r="1.1" fill="currentColor" stroke="none"></circle></svg>',
    tiles: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7.5" height="11.5" rx="1.8"></rect><rect x="13.5" y="4" width="7.5" height="11.5" rx="1.8"></rect><rect x="8.25" y="8.5" width="7.5" height="11.5" rx="1.8" fill="rgba(16,22,30,0.92)"></rect><circle cx="12" cy="13.5" r="1.5" fill="currentColor" stroke="none"></circle></svg>',
    briefcase: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.5"></rect><path d="M8.5 7V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2"></path><path d="M3 12.5h18"></path><circle cx="12" cy="12.5" r="1.2" fill="currentColor" stroke="none"></circle></svg>',
    key: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"></circle><path d="M10.85 12.15L19 4"></path><path d="M18 5l2 2"></path><path d="M15 8l2 2"></path></svg>',
  };

  const games = window.BOARDGAMES || [];
  const headerEl = document.querySelector('.site-header');
  const gridEl = document.getElementById('game-grid');
  const toastEl = document.getElementById('toast');
  let toastTimer = null;

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function render() {
    gridEl.innerHTML = '';

    games
      .filter((game) => !game.hidden)
      .forEach((game) => {
      const li = document.createElement('li');
      const link = document.createElement('a');

      link.id = `game-${game.id}`;
      link.className = `game-card${game.ready ? ' is-ready' : ''}`;
      link.href = game.ready ? game.entry : `#game-${game.id}`;

      if (!game.ready) {
        link.addEventListener('click', (e) => {
          e.preventDefault();
          showToast(`${game.title}은(는) 파일 연결 준비 중입니다.`);
        });
      }

      const top = document.createElement('div');
      top.className = 'card-top';

      const icon = document.createElement('span');
      icon.className = 'card-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = ICONS[game.icon] || ICONS.gem;

      const status = document.createElement('span');
      status.className = 'card-status';
      status.textContent = game.ready ? '플레이 가능' : '준비 중';

      top.append(icon, status);

      const heading = document.createElement('div');
      heading.className = 'card-heading';

      const title = document.createElement('h3');
      title.className = 'card-title';
      title.textContent = game.title;

      const en = document.createElement('span');
      en.className = 'card-en';
      en.textContent = game.en;

      heading.append(title, en);

      const desc = document.createElement('p');
      desc.className = 'card-desc';
      desc.textContent = game.description;

      const footer = document.createElement('div');
      footer.className = 'card-footer';

      const players = document.createElement('span');
      players.className = 'card-players';
      players.textContent = game.players;

      const action = document.createElement('span');
      action.className = 'card-action';
      action.textContent = game.ready ? '입장하기 →' : '오픈 예정 →';

      footer.append(players, action);

      link.append(top, heading, desc, footer);
      li.appendChild(link);
      gridEl.appendChild(li);
    });
  }

  function onScroll() {
    if (headerEl) {
      headerEl.classList.toggle('is-scrolled', window.scrollY > 24);
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('DOMContentLoaded', () => {
    render();
    onScroll();
  });
})();
