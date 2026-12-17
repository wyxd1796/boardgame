// Interactive Serpentine Neon Circuit Board Renderer
import { AVATARS, TILE_META } from '../../shared/gameEngine.js';

export class BoardRenderer {
  constructor({ viewportEl, canvasEl, svgEl, tilesEl, tokensEl, fxEl, tooltipEl, onTileClick }) {
    this.viewportEl = viewportEl;
    this.canvasEl = canvasEl;
    this.svgEl = svgEl;
    this.tilesEl = tilesEl;
    this.tokensEl = tokensEl;
    this.fxEl = fxEl;
    this.tooltipEl = tooltipEl;
    this.onTileClick = onTileClick;

    this.tileEls = new Map();
    this.tokenEls = new Map();
    this.currentBoardSignature = '';
    this.lastState = null;

    window.addEventListener('resize', () => {
      if (this.lastState) {
        this._drawTrackPaths(this.lastState);
        this._positionTokens(this.lastState);
      }
    });
  }

  // Convert tile index (0..N-1) to serpentine (row, col)
  getGridCoords(index, cols) {
    const row = Math.floor(index / cols);
    const colInRow = index % cols;
    const col = row % 2 === 0 ? colInRow : cols - 1 - colInRow;
    return { row, col };
  }

  render(state, { targetingMine = false, myPlayerId = null } = {}) {
    this.lastState = state;
    const sig = `${state.mode}_${state.board.length}_${state.cols}`;
    if (sig !== this.currentBoardSignature) {
      this.currentBoardSignature = sig;
      this._buildTiles(state);
    }

    this._updateTileStates(state, { targetingMine, myPlayerId });
    this._ensureTokens(state);

    requestAnimationFrame(() => {
      this._drawTrackPaths(state);
      this._positionTokens(state);
    });
  }

  _buildTiles(state) {
    this.tilesEl.innerHTML = '';
    this.tileEls.clear();
    this.tilesEl.style.gridTemplateColumns = `repeat(${state.cols}, minmax(0, 1fr))`;

    // Build grid cells sorted by visual grid order (row 0..R-1, col 0..C-1)
    const cells = new Array(state.board.length);
    for (const tile of state.board) {
      const { row, col } = this.getGridCoords(tile.index, state.cols);
      cells[row * state.cols + col] = tile;
    }

    for (const tile of cells) {
      const meta = TILE_META[tile.type] || TILE_META.normal;
      const el = document.createElement('div');
      el.className = `tile-cell tile-${tile.type}`;
      el.dataset.index = String(tile.index);

      const numSpan = document.createElement('span');
      numSpan.className = 'tile-num';
      numSpan.textContent = tile.index === 0 ? '0' : String(tile.index);
      el.appendChild(numSpan);

      if (meta.icon) {
        const iconSpan = document.createElement('span');
        iconSpan.className = 'tile-icon';
        iconSpan.textContent = meta.icon;
        el.appendChild(iconSpan);
      }

      if (meta.label) {
        const lbl = document.createElement('span');
        lbl.className = 'tile-label';
        lbl.textContent =
          tile.portalTarget != null ? `${meta.label}→${tile.portalTarget}` : meta.label;
        el.appendChild(lbl);
      }

      // Subtle directional arrow
      if (tile.index < state.finishIndex) {
        const cur = this.getGridCoords(tile.index, state.cols);
        const nxt = this.getGridCoords(tile.index + 1, state.cols);
        let arrow = '→';
        if (nxt.row > cur.row) arrow = '↓';
        else if (nxt.col < cur.col) arrow = '←';
        const dirEl = document.createElement('span');
        dirEl.className = 'tile-dir';
        dirEl.textContent = arrow;
        el.appendChild(dirEl);
      }

      // Hover tooltip
      el.addEventListener('mouseenter', (ev) => this._showTooltip(tile, ev));
      el.addEventListener('mousemove', (ev) => this._moveTooltip(ev));
      el.addEventListener('mouseleave', () => this._hideTooltip());
      el.addEventListener('click', () => {
        if (this.onTileClick) this.onTileClick(tile.index);
      });

      this.tilesEl.appendChild(el);
      this.tileEls.set(tile.index, el);
    }
  }

  _updateTileStates(state, { targetingMine, myPlayerId }) {
    const trapMap = new Map();
    for (const t of state.traps || []) {
      trapMap.set(t.tileIndex, t);
    }
    const occupiedSet = new Set(state.players.map((p) => p.pos));

    for (const [idx, el] of this.tileEls.entries()) {
      // Remove existing trap badge
      const oldBadge = el.querySelector('.tile-trap-badge');
      if (oldBadge) oldBadge.remove();

      const trap = trapMap.get(idx);
      if (trap) {
        const isOwn = trap.isMine !== undefined ? trap.isMine : trap.ownerId === myPlayerId;
        const badge = document.createElement('span');
        badge.className = `tile-trap-badge ${isOwn ? 'mine-own' : ''}`;
        badge.textContent = isOwn ? '💣내 지뢰' : '⚠️ ?';
        el.appendChild(badge);
      }

      // Highlight valid tiles when planting an EMP mine
      const canPlaceHere =
        targetingMine &&
        idx > 0 &&
        idx < state.finishIndex &&
        !trapMap.has(idx) &&
        !occupiedSet.has(idx);
      el.classList.toggle('targetable', canPlaceHere);
    }
  }

  _ensureTokens(state) {
    const validIds = new Set(state.players.map((p) => p.id));
    for (const [id, el] of this.tokenEls.entries()) {
      if (!validIds.has(id)) {
        el.remove();
        this.tokenEls.delete(id);
      }
    }

    const activeId = state.players[state.turnIndex]?.id;

    for (const p of state.players) {
      const av = AVATARS[p.avatarIndex % AVATARS.length];
      let el = this.tokenEls.get(p.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'player-token';
        el.innerHTML = `<span class="token-icon"></span><span class="token-name-tag"></span>`;
        this.tokensEl.appendChild(el);
        this.tokenEls.set(p.id, el);
      }

      el.style.setProperty('--token-color', av.color);
      el.style.setProperty('--token-glow', av.glow);
      el.querySelector('.token-icon').textContent = av.icon;
      el.querySelector('.token-name-tag').textContent = p.name;

      el.classList.toggle('active-turn', p.id === activeId && state.phase === 'action');
      el.classList.toggle('has-shield', Boolean(p.shield));
      el.classList.toggle('is-frozen', Boolean(p.frozen));
    }
  }

  _getTileCenter(tileIndex) {
    const tileEl = this.tileEls.get(tileIndex);
    if (!tileEl) return { x: 0, y: 0 };
    const canvasRect = this.canvasEl.getBoundingClientRect();
    const tileRect = tileEl.getBoundingClientRect();
    return {
      x: tileRect.left - canvasRect.left + tileRect.width / 2,
      y: tileRect.top - canvasRect.top + tileRect.height / 2,
    };
  }

  _drawTrackPaths(state) {
    const w = this.canvasEl.clientWidth;
    const h = this.canvasEl.clientHeight;
    if (!w || !h) return;

    this.svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const pts = [];
    for (let i = 0; i < state.board.length; i++) {
      const c = this._getTileCenter(i);
      pts.push(`${c.x.toFixed(1)},${c.y.toFixed(1)}`);
    }

    let portalSvg = '';
    for (const tile of state.board) {
      if (tile.portalTarget != null) {
        const a = this._getTileCenter(tile.index);
        const b = this._getTileCenter(tile.portalTarget);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 - 34;
        const cls = tile.type === 'portal_up' ? 'portal-arc-up' : 'portal-arc-down';
        portalSvg += `<path class="${cls}" d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}" />`;
      }
    }

    this.svgEl.innerHTML = `
      <polyline class="track-line-glow" points="${pts.join(' ')}" />
      <polyline class="track-line-core" points="${pts.join(' ')}" />
      ${portalSvg}
    `;
  }

  _positionTokens(state) {
    // Group players by tile so overlapping players fan out cleanly
    const byTile = new Map();
    for (const p of state.players) {
      if (!byTile.has(p.pos)) byTile.set(p.pos, []);
      byTile.get(p.pos).push(p);
    }

    const offsets = [
      [{ x: 0, y: 0 }],
      [{ x: -16, y: -4 }, { x: 16, y: 5 }],
      [{ x: -16, y: -11 }, { x: 16, y: -11 }, { x: 0, y: 12 }],
      [{ x: -17, y: -11 }, { x: 17, y: -11 }, { x: -17, y: 12 }, { x: 17, y: 12 }],
    ];

    for (const [tileIdx, group] of byTile.entries()) {
      const center = this._getTileCenter(tileIdx);
      const pattern = offsets[Math.min(group.length, 4) - 1];
      const isStacked = group.length > 1;
      group.forEach((p, idx) => {
        const el = this.tokenEls.get(p.id);
        if (!el) return;
        el.classList.toggle('stacked', isStacked);
        const off = pattern[idx] || { x: 0, y: 0 };
        el.style.left = `${center.x + off.x}px`;
        el.style.top = `${center.y + off.y}px`;
      });
    }
  }

  spawnCallout(tileIndex, text, variant = '') {
    const center = this._getTileCenter(tileIndex);
    const el = document.createElement('div');
    el.className = `fx-callout ${variant}`;
    el.textContent = text;
    el.style.left = `${Math.max(70, Math.min(this.canvasEl.clientWidth - 70, center.x))}px`;
    el.style.top = `${Math.max(30, center.y - 10)}px`;
    this.fxEl.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  shakeBoard() {
    this.viewportEl.classList.remove('shake');
    void this.viewportEl.offsetWidth;
    this.viewportEl.classList.add('shake');
  }

  _showTooltip(tile, ev) {
    const meta = TILE_META[tile.type] || TILE_META.normal;
    let extra = '';
    const trap = this.lastState?.traps?.find((t) => t.tileIndex === tile.index);
    if (trap) {
      extra = trap.isMine
        ? '<br><span style="color:#00f5ff">💣 내가 설치한 EMP 지뢰 (본인은 안전)</span>'
        : '<br><span style="color:#ff4d6d">⚠️ 누군가의 비밀 지뢰! 밟으면 -3칸 &amp; 감속</span>';
    }
    this.tooltipEl.innerHTML = `<strong>#${tile.index} ${meta.icon} ${meta.label || 'TRACK'}</strong>${meta.desc}${extra}`;
    this.tooltipEl.classList.remove('hidden');
    this._moveTooltip(ev);
  }

  _moveTooltip(ev) {
    const rect = this.viewportEl.getBoundingClientRect();
    let x = ev.clientX - rect.left + 14;
    let y = ev.clientY - rect.top + 14;
    if (x + 220 > rect.width) x = rect.width - 230;
    if (y + 80 > rect.height) y = Math.max(8, ev.clientY - rect.top - 78);
    this.tooltipEl.style.left = `${Math.max(8, x)}px`;
    this.tooltipEl.style.top = `${Math.max(8, y)}px`;
  }

  _hideTooltip() {
    this.tooltipEl.classList.add('hidden');
  }
}
