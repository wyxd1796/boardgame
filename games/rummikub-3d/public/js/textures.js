/**
 * High-DPI Procedural Canvas Texture Generator for Rummikub 3D
 * Generates authentic ivory melamine Rummikub tile faces (1-13 in 4 colors + Red/Black Jokers),
 * embossed tile backs, luxury emerald felt tabletop, mahogany wood grain, and floating badges.
 */

import * as THREE from 'three';

const faceCache = new Map();
const badgeCache = new Map();
let backTextureCache = null;
let feltTextureCache = null;
let woodTextureCache = null;

const INK_COLORS = {
  red: '#cf2020',
  blue: '#1658cc',
  orange: '#d97706',
  black: '#171c22',
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draw authentic ivory Rummikub tile top face
 * options: { isNew?: boolean, isSelected?: boolean }
 */
export function getTileFaceTexture(tile, options = {}) {
  const isNew = Boolean(options.isNew);
  const isSelected = Boolean(options.isSelected);
  const key = tile.isJoker
    ? `joker_${tile.jokerVariant || tile.color}_${isNew ? 1 : 0}_${isSelected ? 1 : 0}`
    : `${tile.color}_${tile.number}_${isNew ? 1 : 0}_${isSelected ? 1 : 0}`;

  if (faceCache.has(key)) return faceCache.get(key);

  const W = 256;
  const H = 356;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Base warm ivory Bakelite gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (isSelected) {
    bg.addColorStop(0, '#fffbe6');
    bg.addColorStop(0.5, '#fef3c7');
    bg.addColorStop(1, '#f3df9e');
  } else if (isNew) {
    bg.addColorStop(0, '#fffdf5');
    bg.addColorStop(0.55, '#f7f1de');
    bg.addColorStop(1, '#e8dcba');
  } else {
    bg.addColorStop(0, '#fdf9ef');
    bg.addColorStop(0.55, '#f2ead7');
    bg.addColorStop(1, '#e3d7bc');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle carved outer bevel rim
  roundRect(ctx, 10, 10, W - 20, H - 20, 22);
  ctx.strokeStyle = isSelected
    ? '#d97706'
    : isNew
      ? 'rgba(16, 185, 129, 0.78)'
      : 'rgba(165, 146, 112, 0.38)';
  ctx.lineWidth = isSelected ? 7 : isNew ? 6 : 3;
  ctx.stroke();

  // Inner specular top-left sheen
  roundRect(ctx, 14, 14, W - 28, H - 28, 19);
  const sheen = ctx.createLinearGradient(0, 0, W * 0.7, H * 0.7);
  sheen.addColorStop(0, 'rgba(255,255,255,0.65)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(1, 'rgba(130,110,80,0.06)');
  ctx.fillStyle = sheen;
  ctx.fill();

  // Classic recessed circular dimple on Rummikub tile face
  const cx = W / 2;
  const cy = H * 0.44;
  const rad = 92;
  const dish = ctx.createRadialGradient(cx - 18, cy - 18, 12, cx, cy, rad);
  dish.addColorStop(0, 'rgba(175, 158, 125, 0.14)');
  dish.addColorStop(0.7, 'rgba(255, 252, 244, 0.25)');
  dish.addColorStop(1, 'rgba(180, 162, 130, 0.22)');
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = dish;
  ctx.fill();
  ctx.strokeStyle = 'rgba(175, 155, 120, 0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (tile.isJoker) {
    const jColor = tile.jokerVariant === 'red' || tile.color === 'red' ? '#cf2020' : '#171c22';
    drawJokerIcon(ctx, cx, cy - 2, 56, jColor);

    // Bottom label
    ctx.fillStyle = jColor;
    ctx.font = '800 28px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('JOKER', cx, H * 0.82);

    // Corner star
    ctx.font = '700 26px "Segoe UI", sans-serif';
    ctx.fillText('★', 38, 42);
    ctx.fillText('★', W - 38, 42);
  } else {
    const ink = INK_COLORS[tile.color] || '#171c22';
    const numStr = String(tile.number);

    // Main bold carved number
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = tile.number >= 10 ? 114 : 132;
    ctx.font = `900 ${fontSize}px "Trebuchet MS", "Segoe UI", Arial, sans-serif`;

    // Subtle embossed drop highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText(numStr, cx + 2, cy + 4);

    ctx.fillStyle = ink;
    ctx.fillText(numStr, cx, cy + 1);

    // Underline 6 and 9 so orientation is unmistakable
    if (tile.number === 6 || tile.number === 9) {
      ctx.fillStyle = ink;
      roundRect(ctx, cx - 28, cy + 66, 56, 8, 4);
      ctx.fill();
    }

    // Color indicator pip & classic diamond mark at bottom
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(cx, H * 0.77);
    ctx.lineTo(cx + 15, H * 0.82);
    ctx.lineTo(cx, H * 0.87);
    ctx.lineTo(cx - 15, H * 0.82);
    ctx.closePath();
    ctx.fill();

    // Small corner mini-number for quick glance when angled
    ctx.font = '800 24px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(numStr, 26, 38);
    ctx.restore();
  }

  // Subtle green corner dot for newly placed rack tile this turn
  if (isNew) {
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(W - 32, 34, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  faceCache.set(key, tex);
  return tex;
}

function drawJokerIcon(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);

  // Jester 3-point hat
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-r * 0.88, -r * 0.12);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.95, -r * 0.35, -r * 0.72);
  ctx.quadraticCurveTo(0, -r * 1.15, r * 0.35, -r * 0.72);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.95, r * 0.88, -r * 0.12);
  ctx.closePath();
  ctx.fill();

  // Hat bells
  const bells = [
    [-r * 0.78, -r * 0.78],
    [0, -r * 1.0],
    [r * 0.78, -r * 0.78],
  ];
  for (const [bx, by] of bells) {
    ctx.beginPath();
    ctx.arc(bx, by, r * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = '#eab308';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Smiling face circle
  ctx.beginPath();
  ctx.arc(0, r * 0.2, r * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = '#fff9ec';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.stroke();

  // Happy eyes
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(-r * 0.22, r * 0.08, r * 0.09, 0, Math.PI * 2);
  ctx.arc(r * 0.22, r * 0.08, r * 0.09, 0, Math.PI * 2);
  ctx.fill();

  // Cheeky smile
  ctx.beginPath();
  ctx.arc(0, r * 0.18, r * 0.34, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.restore();
}

export function getTileBackTexture() {
  if (backTextureCache) return backTextureCache;
  const W = 256;
  const H = 356;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#f3ebd8');
  bg.addColorStop(1, '#dfd2b5');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  roundRect(ctx, 18, 18, W - 36, H - 36, 18);
  ctx.strokeStyle = 'rgba(155, 134, 98, 0.42)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Subtle embossed geometric diamond emblem
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.strokeStyle = 'rgba(160, 135, 92, 0.35)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, -54);
  ctx.lineTo(42, 0);
  ctx.lineTo(0, 54);
  ctx.lineTo(-42, 0);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = 'rgba(160, 135, 92, 0.25)';
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  backTextureCache = tex;
  return tex;
}

export function getTableFeltTexture() {
  if (feltTextureCache) return feltTextureCache;
  const W = 1024;
  const H = 640;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Rich emerald-teal luxury felt radial gradient
  const grad = ctx.createRadialGradient(W * 0.5, H * 0.48, 60, W * 0.5, H * 0.5, W * 0.65);
  grad.addColorStop(0, '#144d42');
  grad.addColorStop(0.55, '#0d3931');
  grad.addColorStop(1, '#07221e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Fine woven felt grain
  const imgData = ctx.getImageData(0, 0, W, H);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle gold inlaid tabletop border
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.26)';
  ctx.lineWidth = 3;
  roundRect(ctx, 26, 24, W - 52, H - 48, 28);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, 38, 36, W - 76, H - 72, 22);
  ctx.stroke();

  // Subtle watermark center emblem
  ctx.save();
  ctx.fillStyle = 'rgba(212, 175, 55, 0.055)';
  ctx.font = '700 46px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RUMMIKUB 3D', W / 2, H / 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  feltTextureCache = tex;
  return tex;
}

export function getWoodTexture() {
  if (woodTextureCache) return woodTextureCache;
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3d2214';
  ctx.fillRect(0, 0, W, H);

  for (let y = 0; y < H; y++) {
    const wave = Math.sin(y * 0.05) * 10 + Math.sin(y * 0.18) * 4;
    const tone = Math.floor(42 + Math.sin((y + wave) * 0.09) * 14);
    ctx.fillStyle = `rgb(${tone + 22}, ${Math.floor(tone * 0.62)}, ${Math.floor(tone * 0.34)})`;
    ctx.fillRect(0, y, W, 1);
  }

  // Fine horizontal grain streaks
  for (let i = 0; i < 160; i++) {
    const y = Math.random() * H;
    ctx.fillStyle = `rgba(18, 8, 3, ${0.06 + Math.random() * 0.14})`;
    ctx.fillRect(0, y, W, 1 + Math.random() * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  woodTextureCache = tex;
  return tex;
}

/**
 * Floating 3D pill badge texture (used for Draw Pool counter & Opponent nameplates)
 */
export function getBadgeTexture(line1, line2 = '', accent = '#d4af37', active = false) {
  const key = `${line1}|${line2}|${accent}|${active ? 1 : 0}`;
  if (badgeCache.has(key)) return badgeCache.get(key);
  if (badgeCache.size > 80) {
    const firstKey = badgeCache.keys().next().value;
    badgeCache.get(firstKey)?.dispose?.();
    badgeCache.delete(firstKey);
  }

  const W = 384;
  const H = line2 ? 128 : 96;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 8, 8, W - 16, H - 16, 26);
  ctx.fillStyle = active ? 'rgba(28, 22, 10, 0.92)' : 'rgba(9, 15, 17, 0.86)';
  ctx.fill();

  ctx.strokeStyle = active ? '#fde047' : accent;
  ctx.lineWidth = active ? 5 : 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = active ? '#fef08a' : '#f6efe0';
  ctx.font = '800 32px "Malgun Gothic", "Segoe UI", sans-serif';
  ctx.fillText(line1, W / 2, line2 ? H * 0.36 : H * 0.5);

  if (line2) {
    ctx.fillStyle = active ? '#fde68a' : '#a7beb8';
    ctx.font = '700 24px "Malgun Gothic", "Segoe UI", sans-serif';
    ctx.fillText(line2, W / 2, H * 0.72);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  badgeCache.set(key, tex);
  return tex;
}
