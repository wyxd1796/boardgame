/**
 * I'm the Boss! 3D — High-DPI Photo-Composited & Procedural PBR Canvas Textures
 * Combines real bundled corporate photographs (space-00.jpg .. space-15.jpg) with
 * crisp printed boardgame typography, Clan medallions, ivory casino die faces,
 * vintage green banknotes, embossed standee placards, and brass desk plaques.
 */

import * as THREE from 'three';
import { BOARD_SPACES, CLANS } from './constants.js';
import { getSpaceImageUrl } from './spaceArt.js';

const _textureCache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function configureTexture(tex, isColor = true) {
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Load a bundled photographic asset as a Three.js Texture.
 */
export function loadPhotoTexture(url, repeatX = 1, repeatY = 1) {
  const key = `photo:${url}:${repeatX}:${repeatY}`;
  if (_textureCache.has(key)) return _textureCache.get(key);
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Draw a crisp printed board space texture (512x340) combining the real photo +
 * gold foil header pills + Korean title + color-coded Clan slot circles.
 * Automatically repaints once the photo finishes loading.
 */
export function getBoardSpaceTexture(spaceId) {
  const key = `spaceTile:${spaceId}`;
  if (_textureCache.has(key)) return _textureCache.get(key);

  const space = BOARD_SPACES[spaceId];
  const W = 512;
  const H = 340;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const tex = configureTexture(new THREE.CanvasTexture(canvas), true);
  _textureCache.set(key, tex);

  const paint = (img) => {
    // Base warm vintage cream cardstock
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#fcf6e8');
    bgGrad.addColorStop(1, '#e7d6b2');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Upper photographic window (top 61%)
    const photoH = Math.round(H * 0.61);
    ctx.save();
    ctx.beginPath();
    ctx.rect(8, 8, W - 16, photoH - 8);
    ctx.clip();

    if (img) {
      // Cover fit
      const scale = Math.max((W - 16) / img.width, (photoH - 8) / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, 8 + ((W - 16) - dw) / 2, 8 + ((photoH - 8) - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#241b14';
      ctx.fillRect(8, 8, W - 16, photoH - 8);
    }

    // Subtle photographic glossy sheen & bottom shadow
    const sheen = ctx.createLinearGradient(0, 8, W, photoH);
    sheen.addColorStop(0, 'rgba(255, 248, 226, 0.16)');
    sheen.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(8, 8, W - 16, photoH - 8);
    ctx.restore();

    // Inner gold hairline border around photo
    ctx.strokeStyle = '#9a773c';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, W - 16, photoH - 8);

    // Outer double board-tile print frame
    ctx.strokeStyle = '#8b6a32';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    // Top-left Space Index Pill (#1..#16)
    ctx.fillStyle = 'rgba(251, 245, 230, 0.94)';
    roundRect(ctx, 18, 18, 66, 36, 18);
    ctx.fill();
    ctx.strokeStyle = '#8b6a32';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#22170e';
    ctx.font = '800 22px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${space.id + 1}`, 51, 36);

    // Top-right Shares Pill (e.g. 5지분)
    const shareGrad = ctx.createLinearGradient(0, 18, 0, 54);
    shareGrad.addColorStop(0, '#fce9ad');
    shareGrad.addColorStop(1, '#d8a33a');
    ctx.fillStyle = shareGrad;
    roundRect(ctx, W - 118, 18, 100, 36, 18);
    ctx.fill();
    ctx.strokeStyle = '#7d5612';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#3b2404';
    ctx.font = '900 21px "Noto Sans KR", sans-serif';
    ctx.fillText(`${space.shares}지분`, W - 68, 37);

    // Deal Title on lower cream strip
    ctx.fillStyle = '#22150b';
    ctx.font = '900 29px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(space.name, 20, photoH + 14);

    // Clan Slot Chips along bottom row
    let cx = 20;
    const cy = H - 46;
    for (const group of space.slots) {
      const chipW = group.length === 1 ? 74 : 126;
      ctx.fillStyle = '#fffdf7';
      roundRect(ctx, cx, cy, chipW, 34, 17);
      ctx.fill();
      ctx.strokeStyle = '#b49868';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (group.length === 1) {
        const c = CLANS[group[0]];
        drawClanDot(ctx, cx + 22, cy + 17, 10, c.color);
        ctx.fillStyle = '#22170e';
        ctx.font = '900 18px Cinzel, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.code, cx + 38, cy + 18);
      } else {
        const c1 = CLANS[group[0]];
        const c2 = CLANS[group[1]];
        drawClanDot(ctx, cx + 20, cy + 17, 9, c1.color);
        ctx.fillStyle = '#22170e';
        ctx.font = '900 16px Cinzel, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(c1.code, cx + 34, cy + 18);
        ctx.fillStyle = '#8b7355';
        ctx.fillText('/', cx + 54, cy + 18);
        drawClanDot(ctx, cx + 76, cy + 17, 9, c2.color);
        ctx.fillStyle = '#22170e';
        ctx.fillText(c2.code, cx + 90, cy + 18);
      }
      cx += chipW + 10;
    }

    tex.needsUpdate = true;
  };

  paint(null);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => paint(img);
  img.src = getSpaceImageUrl(spaceId);

  return tex;
}

function drawClanDot(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * 6 Glossy Ivory Casino Die Face Textures (1..6) with recessed-shaded pips.
 */
export function getDieFaceTextures() {
  const key = 'dieFaces';
  if (_textureCache.has(key)) return _textureCache.get(key);

  const pipLayouts = {
    1: [[0.5, 0.5]],
    2: [[0.27, 0.27], [0.73, 0.73]],
    3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
    4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
    5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
    6: [
      [0.28, 0.24], [0.72, 0.24],
      [0.28, 0.5], [0.72, 0.5],
      [0.28, 0.76], [0.72, 0.76],
    ],
  };

  // Three.js BoxGeometry material order: [+X, -X, +Y, -Y, +Z, -Z]
  // Standard opposite faces sum to 7: +Y=1, -Y=6, +X=3, -X=4, +Z=2, -Z=5
  const faceNums = [3, 4, 1, 6, 2, 5];
  const mats = faceNums.map((num) => {
    const c = makeCanvas(256, 256);
    const ctx = c.getContext('2d');

    const grad = ctx.createRadialGradient(90, 80, 15, 128, 128, 180);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.65, '#f5edda');
    grad.addColorStop(1, '#dfd1b0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(166, 145, 108, 0.45)';
    ctx.lineWidth = 8;
    roundRect(ctx, 10, 10, 236, 236, 28);
    ctx.stroke();

    const pips = pipLayouts[num];
    for (const [px, py] of pips) {
      const cx = px * 256;
      const cy = py * 256;
      const r = num === 1 ? 30 : 22;
      // Soft rim highlight below pip
      ctx.beginPath();
      ctx.arc(cx, cy + 3, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.fill();
      // Recessed pip body
      const pGrad = ctx.createRadialGradient(cx + 5, cy + 6, 3, cx, cy, r);
      if (num === 1) {
        pGrad.addColorStop(0, '#dc2626');
        pGrad.addColorStop(1, '#7f1d1d');
      } else {
        pGrad.addColorStop(0, '#3a2b1d');
        pGrad.addColorStop(1, '#120c07');
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = pGrad;
      ctx.fill();
    }

    const tex = configureTexture(new THREE.CanvasTexture(c), true);
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.22,
      metalness: 0.04,
    });
  });

  _textureCache.set(key, mats);
  return mats;
}

/**
 * Vintage Embossed Cardboard Deal Tile Texture (both active stack top & closed stamped tile).
 */
export function getDealTileTexture({ dealNumber, shareValue, totalPot, bossName, closed = false }) {
  const key = `dealTile:${dealNumber}:${shareValue}:${totalPot || ''}:${bossName || ''}:${closed}`;
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(360, 240);
  const ctx = c.getContext('2d');

  if (closed) {
    const grad = ctx.createLinearGradient(0, 0, 360, 240);
    grad.addColorStop(0, '#1f5440');
    grad.addColorStop(1, '#0e2d21');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 360, 240);

    ctx.strokeStyle = '#e4b853';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 340, 220);
    ctx.strokeStyle = 'rgba(250, 224, 152, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 22, 316, 196);

    ctx.fillStyle = '#fae29f';
    ctx.font = '900 44px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`DEAL #${dealNumber}`, 180, 82);

    ctx.fillStyle = '#bbf7d0';
    ctx.font = '900 38px Cinzel, serif';
    ctx.fillText(`$${totalPot}M`, 180, 138);

    ctx.fillStyle = '#e6f4ec';
    ctx.font = '700 24px "Noto Sans KR", sans-serif';
    ctx.fillText(`BOSS · ${bossName || ''}`, 180, 186);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 360, 240);
    grad.addColorStop(0, '#fdf6e4');
    grad.addColorStop(1, '#e4cf9f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 360, 240);

    ctx.strokeStyle = '#9a7126';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 340, 220);

    ctx.fillStyle = '#7a5514';
    ctx.font = '800 22px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NEXT CORPORATE DEAL', 180, 48);

    ctx.fillStyle = '#241405';
    ctx.font = '900 62px "Playfair Display", serif';
    ctx.fillText(`#${dealNumber}`, 180, 118);

    ctx.fillStyle = '#14532d';
    ctx.font = '900 32px "Noto Sans KR", sans-serif';
    ctx.fillText(`1지분 = $${shareValue}M`, 180, 182);
  }

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Art Deco Navy & Gold Influence Card Back Texture.
 */
export function getCardBackTexture() {
  const key = 'cardBack';
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(256, 360);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#faf5e8';
  ctx.fillRect(0, 0, 256, 360);

  const grad = ctx.createLinearGradient(14, 14, 242, 346);
  grad.addColorStop(0, '#1f3b69');
  grad.addColorStop(0.5, '#122443');
  grad.addColorStop(1, '#0c182e');
  ctx.fillStyle = grad;
  roundRect(ctx, 14, 14, 228, 332, 14);
  ctx.fill();

  // Subtle gold lattice lines
  ctx.strokeStyle = 'rgba(232, 196, 106, 0.22)';
  ctx.lineWidth = 2;
  for (let i = -240; i < 420; i += 22) {
    ctx.beginPath();
    ctx.moveTo(i, 16);
    ctx.lineTo(i + 240, 344);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 240, 16);
    ctx.lineTo(i, 344);
    ctx.stroke();
  }

  ctx.strokeStyle = '#e8c46a';
  ctx.lineWidth = 4;
  roundRect(ctx, 22, 22, 212, 316, 10);
  ctx.stroke();

  // Center gold medallion
  ctx.beginPath();
  ctx.arc(128, 180, 52, 0, Math.PI * 2);
  ctx.fillStyle = '#152a4c';
  ctx.fill();
  ctx.strokeStyle = '#fae098';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#fae098';
  ctx.font = '900 54px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 128, 183);

  ctx.font = '800 16px Cinzel, serif';
  ctx.fillText("I'M THE BOSS", 128, 72);
  ctx.fillText('INFLUENCE', 128, 290);

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Printed 3D Action Card Face Texture (for flying 3D cards slammed onto the green felt).
 */
export function getActionCardTexture(type, subtitle = '') {
  const key = `actionCard:${type}:${subtitle}`;
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(256, 360);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fdf8ec';
  ctx.fillRect(0, 0, 256, 360);

  if (type === 'BOSS') {
    const g = ctx.createLinearGradient(0, 0, 256, 360);
    g.addColorStop(0, '#7c1c29');
    g.addColorStop(1, '#400a12');
    ctx.fillStyle = g;
    ctx.fillRect(14, 14, 228, 332);
    ctx.strokeStyle = '#f3cc6c';
    ctx.lineWidth = 5;
    ctx.strokeRect(20, 20, 216, 320);
    ctx.fillStyle = '#fae29f';
    ctx.font = '900 56px serif';
    ctx.textAlign = 'center';
    ctx.fillText('👑', 128, 145);
    ctx.font = '900 28px Cinzel, serif';
    ctx.fillText("I'M THE", 128, 215);
    ctx.font = '900 38px Cinzel, serif';
    ctx.fillText('BOSS!', 128, 258);
  } else if (type === 'STOP') {
    ctx.strokeStyle = '#c82323';
    ctx.lineWidth = 8;
    ctx.strokeRect(16, 16, 224, 328);
    ctx.fillStyle = '#c82323';
    ctx.beginPath();
    ctx.arc(128, 168, 76, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Cinzel, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP!', 128, 170);
  } else if (type === 'TRAVEL') {
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 8;
    ctx.strokeRect(16, 16, 224, 328);
    ctx.fillStyle = '#0369a1';
    ctx.font = '900 66px serif';
    ctx.textAlign = 'center';
    ctx.fillText('✈', 128, 160);
    ctx.font = '900 32px "Noto Sans KR", sans-serif';
    ctx.fillText('휴가 여행', 128, 238);
  } else {
    const clan = CLANS[subtitle];
    const col = clan ? clan.color : '#15803d';
    ctx.strokeStyle = col;
    ctx.lineWidth = 10;
    ctx.strokeRect(16, 16, 224, 328);
    ctx.beginPath();
    ctx.arc(128, 155, 58, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '900 54px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clan ? clan.code : '★', 128, 158);
    ctx.fillStyle = '#22170e';
    ctx.font = '900 28px "Noto Sans KR", sans-serif';
    ctx.fillText(clan ? clan.name : '투자자 고용', 128, 260);
  }

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Embossed Cardboard Investor Standee Placard Texture.
 */
export function getPlacardTexture(clanId, onVacation = false) {
  const key = `placard:${clanId}:${onVacation}`;
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(280, 170);
  const ctx = c.getContext('2d');
  const clan = CLANS[clanId];

  ctx.fillStyle = onVacation ? '#cbd5e1' : '#fcf6e8';
  ctx.fillRect(0, 0, 280, 170);

  // Colored top banner
  ctx.fillStyle = onVacation ? '#64748b' : clan.color;
  ctx.fillRect(0, 0, 280, 52);

  ctx.strokeStyle = '#7c5d26';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 274, 164);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 26px Cinzel, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clan.code + ' · ' + clan.short, 140, 27);

  ctx.fillStyle = '#22170e';
  ctx.font = '900 26px "Noto Sans KR", sans-serif';
  ctx.fillText(clan.company, 140, 102);

  if (onVacation) {
    ctx.save();
    ctx.translate(140, 110);
    ctx.rotate(-0.18);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.9)';
    roundRect(ctx, -95, -24, 190, 48, 8);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '900 24px "Noto Sans KR", sans-serif';
    ctx.fillText('✈ 휴가 중', 0, 2);
    ctx.restore();
  }

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Vintage Green $1M Paper Banknote Texture for 3D Cash Stacks.
 */
export function getBanknoteTexture() {
  const key = 'banknote';
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(320, 160);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#dcecd9';
  ctx.fillRect(0, 0, 320, 160);

  ctx.strokeStyle = '#1f633e';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 300, 140);

  ctx.strokeStyle = '#2d8254';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, 280, 120);

  ctx.beginPath();
  ctx.ellipse(160, 80, 58, 42, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#c5e2c2';
  ctx.fill();
  ctx.strokeStyle = '#1f633e';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#13472b';
  ctx.font = '900 44px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$1M', 160, 82);

  ctx.font = '900 20px Cinzel, serif';
  ctx.fillText('1M', 44, 42);
  ctx.fillText('1M', 276, 120);

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Brass Desk Plaque Texture for the 3D BOSS Prism.
 */
export function getBossPlaqueTexture() {
  const key = 'bossPlaque';
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(320, 100);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 320, 100);
  g.addColorStop(0, '#fae59e');
  g.addColorStop(0.5, '#d59d2e');
  g.addColorStop(1, '#9d6b13');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 320, 100);

  ctx.strokeStyle = '#472c04';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 308, 88);

  ctx.fillStyle = '#261403';
  ctx.font = '900 38px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('👑 BOSS', 160, 53);

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}

/**
 * Engraved Brass Dollar Coin Face Texture for the 3D Dollar Pawn.
 */
export function getDollarCoinTexture() {
  const key = 'dollarCoin';
  if (_textureCache.has(key)) return _textureCache.get(key);

  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(90, 80, 10, 128, 128, 128);
  g.addColorStop(0, '#fff7cc');
  g.addColorStop(0.55, '#e8b53e');
  g.addColorStop(1, '#8c5c0c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.strokeStyle = '#fff3b8';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.fillStyle = '#382103';
  ctx.font = '900 132px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 128, 134);

  const tex = configureTexture(new THREE.CanvasTexture(c), true);
  _textureCache.set(key, tex);
  return tex;
}
