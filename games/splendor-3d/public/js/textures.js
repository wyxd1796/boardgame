/**
 * Procedural High-Resolution Textures for Splendor 3D Tabletop
 * Generates felt baize, mahogany wood, 90 unique card faces, 3 tier backs,
 * 6 weighted poker-chip gemstone faces/edges, 10 Renaissance noble plaques, and first player marker.
 */

import * as THREE from 'three';
import { CARDS_BY_ID, COLORS, GEM_META, NOBLES_BY_ID, NOBLE_FLAVOR } from './data.js';

const textureCache = new Map();

function seededRandom(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvasTexture(canvas, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Draws a faceted gemstone icon at (cx, cy) with radius r */
export function drawGemIcon(ctx, color, cx, cy, r, outline = true) {
  const meta = GEM_META[color];
  ctx.save();
  ctx.translate(cx, cy);

  if (outline) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
    ctx.fillStyle = color === 'white' ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.22)';
    ctx.fill();
  }

  // Distinct gemstone cut silhouette per color
  ctx.beginPath();
  if (color === 'white') {
    // Classic diamond brilliant cut
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.82, -r * 0.25);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.82, -r * 0.25);
    ctx.closePath();
  } else if (color === 'blue') {
    // Octagonal sapphire
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = Math.cos(a) * r * 0.92;
      const py = Math.sin(a) * r * 0.98;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (color === 'green') {
    // Emerald step-cut rectangle
    const w = r * 0.72;
    const h = r * 0.94;
    const c = r * 0.28;
    ctx.moveTo(-w + c, -h);
    ctx.lineTo(w - c, -h);
    ctx.lineTo(w, -h + c);
    ctx.lineTo(w, h - c);
    ctx.lineTo(w - c, h);
    ctx.lineTo(-w + c, h);
    ctx.lineTo(-w, h - c);
    ctx.lineTo(-w, -h + c);
    ctx.closePath();
  } else if (color === 'red') {
    // Cushion ruby oval/teardrop
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.95, -r * 0.55, r * 0.95, r * 0.65, 0, r);
    ctx.bezierCurveTo(-r * 0.95, r * 0.65, -r * 0.95, -r * 0.55, 0, -r);
    ctx.closePath();
  } else if (color === 'black') {
    // Shield / marquise onyx
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.78, -r * 0.4);
    ctx.lineTo(r * 0.64, r * 0.68);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.64, r * 0.68);
    ctx.lineTo(-r * 0.78, -r * 0.4);
    ctx.closePath();
  } else {
    // Gold hexagonal coin-ingot
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(a) * r * 0.95;
      const py = Math.sin(a) * r * 0.95;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  const grad = ctx.createLinearGradient(-r, -r, r, r);
  grad.addColorStop(0, meta.accent);
  grad.addColorStop(0.5, meta.hex);
  grad.addColorStop(1, meta.deep);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.1);
  ctx.strokeStyle = color === 'black' ? '#a1a1aa' : 'rgba(255,255,255,0.85)';
  ctx.stroke();

  // Inner facet highlight
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.58);
  ctx.lineTo(r * 0.38, -r * 0.1);
  ctx.lineTo(0, r * 0.45);
  ctx.lineTo(-r * 0.38, -r * 0.1);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.fill();

  // Specular glint
  ctx.beginPath();
  ctx.arc(-r * 0.24, -r * 0.28, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fill();

  ctx.restore();
}

/** Emerald baize / Renaissance gaming table felt texture */
export function getTableFeltTexture() {
  if (textureCache.has('tableFelt')) return textureCache.get('tableFelt');
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Deep emerald baize radial gradient
  const grad = ctx.createRadialGradient(512, 480, 60, 512, 512, 700);
  grad.addColorStop(0, '#164538');
  grad.addColorStop(0.55, '#0e3128');
  grad.addColorStop(1, '#071b16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle woven baize fiber noise
  const rng = seededRandom('splendor-velvet-baize');
  for (let i = 0; i < 42000; i++) {
    const x = rng() * 1024;
    const y = rng() * 1024;
    const bright = rng() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, y, 2, 1);
  }

  // Ornate gilded Renaissance table inlay border
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 968, 968);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, 940, 940);

  // Faint compass rose watermark at table center
  ctx.save();
  ctx.translate(512, 490);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 260, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 240, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 190, Math.sin(a) * 190);
    ctx.lineTo(Math.cos(a) * 260, Math.sin(a) * 260);
    ctx.stroke();
  }
  ctx.restore();

  const tex = makeCanvasTexture(canvas);
  textureCache.set('tableFelt', tex);
  return tex;
}

/** Rich lacquered mahogany wood texture for table rim */
export function getWoodTexture() {
  if (textureCache.has('wood')) return textureCache.get('wood');
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3b1d12';
  ctx.fillRect(0, 0, 512, 512);

  const rng = seededRandom('mahogany-wood');
  for (let y = 0; y < 512; y += 2) {
    const shade = Math.sin(y * 0.06) * 12 + (rng() - 0.5) * 14;
    const r = Math.max(20, Math.min(95, 62 + shade));
    const g = Math.max(10, Math.min(50, 28 + shade * 0.5));
    const b = Math.max(6, Math.min(32, 16 + shade * 0.3));
    ctx.fillStyle = `rgb(${r|0},${g|0},${b|0})`;
    ctx.fillRect(0, y, 512, 2);
  }
  // Fine dark grain streaks
  for (let i = 0; i < 240; i++) {
    const y = rng() * 512;
    ctx.strokeStyle = `rgba(18, 7, 3, ${0.12 + rng() * 0.18})`;
    ctx.lineWidth = 1 + rng() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + (rng() - 0.5) * 12, 340, y + (rng() - 0.5) * 12, 512, y);
    ctx.stroke();
  }

  const tex = makeCanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  textureCache.set('wood', tex);
  return tex;
}

/** Poker-chip gemstone token top texture */
export function getTokenTopTexture(color) {
  const key = `tokenTop:${color}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const meta = GEM_META[color];

  // Outer clay poker chip base
  const bgGrad = ctx.createRadialGradient(115, 110, 10, 128, 128, 128);
  bgGrad.addColorStop(0, color === 'white' ? '#f8fafc' : meta.hex);
  bgGrad.addColorStop(0.75, color === 'white' ? '#cbd5e1' : meta.deep);
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 256, 256);

  // 8 alternating poker-chip edge stripes
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = color === 'gold' ? '#fef9c3' : color === 'white' ? '#475569' : '#f8fafc';
    ctx.fillRect(-13, -128, 26, 28);
  }
  ctx.restore();

  // Inner embossed gold ring
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.fillStyle = color === 'white' ? '#e2e8f0' : '#111827';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = color === 'gold' ? '#fef08a' : '#d4af37';
  ctx.stroke();

  // Subtle recessed inner medallion
  const medGrad = ctx.createRadialGradient(112, 108, 12, 128, 128, 86);
  medGrad.addColorStop(0, color === 'white' ? '#ffffff' : meta.hex);
  medGrad.addColorStop(1, color === 'white' ? '#cbd5e1' : '#090d16');
  ctx.beginPath();
  ctx.arc(128, 128, 84, 0, Math.PI * 2);
  ctx.fillStyle = medGrad;
  ctx.fill();

  // Faceted gemstone centerpiece
  drawGemIcon(ctx, color, 128, 128, 52, false);

  // Fine dotted ring
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(128, 128, 72, 0, Math.PI * 2);
  ctx.stroke();

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/** Poker-chip striped edge texture */
export function getTokenEdgeTexture(color) {
  const key = `tokenEdge:${color}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const meta = GEM_META[color];

  ctx.fillStyle = color === 'white' ? '#e2e8f0' : meta.deep;
  ctx.fillRect(0, 0, 512, 64);

  const stripeColor = color === 'gold' ? '#fef08a' : color === 'white' ? '#475569' : '#f1f5f9';
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = stripeColor;
    ctx.fillRect(i * 64 + 18, 0, 26, 64);
  }
  // Subtle metallic bevel line along center of chip edge
  ctx.fillStyle = 'rgba(212, 175, 55, 0.35)';
  ctx.fillRect(0, 28, 512, 8);

  const tex = makeCanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  textureCache.set(key, tex);
  return tex;
}

/** Draws bespoke Renaissance atmospheric scene artwork for each of the 90 cards */
function paintCardArtwork(ctx, card, w, h) {
  const rng = seededRandom(card.id);
  const meta = GEM_META[card.bonus];

  // Atmospheric backdrop gradient keyed to tier & bonus
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (card.tier === 1) {
    skyGrad.addColorStop(0, '#182538');
    skyGrad.addColorStop(0.5, '#1e353d');
    skyGrad.addColorStop(1, '#0e171f');
  } else if (card.tier === 2) {
    skyGrad.addColorStop(0, '#3a221c');
    skyGrad.addColorStop(0.45, '#5b3424');
    skyGrad.addColorStop(1, '#1b1113');
  } else {
    skyGrad.addColorStop(0, '#1f163b');
    skyGrad.addColorStop(0.5, '#3b1d47');
    skyGrad.addColorStop(1, '#140c1f');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Tinted glow matching the card's gem bonus
  const glowX = w * (0.35 + rng() * 0.45);
  const glowY = h * (0.32 + rng() * 0.25);
  const glow = ctx.createRadialGradient(glowX, glowY, 15, glowX, glowY, w * 0.85);
  glow.addColorStop(0, meta.accent + '66');
  glow.addColorStop(0.45, meta.hex + '33');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Sun / moon / lantern orb
  ctx.save();
  ctx.beginPath();
  ctx.arc(glowX, glowY, 34 + rng() * 38, 0, Math.PI * 2);
  ctx.fillStyle = card.tier === 3 ? 'rgba(254, 240, 138, 0.35)' : 'rgba(255, 247, 214, 0.28)';
  ctx.fill();
  ctx.restore();

  // Architectural / landscape silhouettes by Tier
  ctx.save();
  if (card.tier === 1) {
    // Tier 1: Gem mines, crystalline caves, rocky arches
    ctx.fillStyle = 'rgba(10, 16, 22, 0.72)';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.56);
    for (let x = 0; x <= w; x += 64) {
      ctx.lineTo(x, h * (0.48 + rng() * 0.18));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Glowing crystal spires emerging from rock
    for (let i = 0; i < 6; i++) {
      const cx = w * (0.32 + rng() * 0.55);
      const cy = h * (0.58 + rng() * 0.26);
      const ch = 45 + rng() * 85;
      const cw = 12 + rng() * 18;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((rng() - 0.5) * 0.7);
      ctx.beginPath();
      ctx.moveTo(0, -ch);
      ctx.lineTo(cw, 0);
      ctx.lineTo(-cw, 0);
      ctx.closePath();
      ctx.fillStyle = meta.hex + 'aa';
      ctx.fill();
      ctx.strokeStyle = meta.accent + 'cc';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  } else if (card.tier === 2) {
    // Tier 2: Renaissance trading vessels, arched guild bridges, artisan halls
    ctx.fillStyle = 'rgba(24, 14, 16, 0.75)';
    ctx.fillRect(0, h * 0.68, w, h * 0.32);

    // Arched bridge / guild colonnade
    const archCount = 3 + Math.floor(rng() * 2);
    const archW = w / archCount;
    ctx.fillStyle = 'rgba(32, 18, 22, 0.85)';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.lineTo(w, h * 0.72);
    for (let i = archCount - 1; i >= 0; i--) {
      const ax = i * archW + archW * 0.5;
      ctx.arc(ax, h * 0.72, archW * 0.36, 0, Math.PI, true);
    }
    ctx.lineTo(0, h * 0.72);
    ctx.closePath();
    ctx.fill();

    // Tall Venetian sails or workshop towers
    for (let i = 0; i < 3; i++) {
      const sx = w * (0.35 + i * 0.22 + (rng() - 0.5) * 0.08);
      const sy = h * 0.62;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 135 - rng() * 50);
      ctx.quadraticCurveTo(sx + 52, sy - 70, sx + 12, sy);
      ctx.lineTo(sx - 18, sy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(248, 232, 200, 0.25)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else {
    // Tier 3: Royal Palaces, Cathedral Domes & Golden Vaults
    const domeX = w * (0.52 + (rng() - 0.5) * 0.16);
    const domeY = h * 0.54;
    ctx.fillStyle = 'rgba(18, 10, 30, 0.82)';
    // Main dome
    ctx.beginPath();
    ctx.arc(domeX, domeY, 105, Math.PI, 0);
    ctx.lineTo(domeX + 125, h);
    ctx.lineTo(domeX - 125, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Spire & Twin Bell Towers
    ctx.beginPath();
    ctx.moveTo(domeX, domeY - 165);
    ctx.lineTo(domeX + 12, domeY - 105);
    ctx.lineTo(domeX - 12, domeY - 105);
    ctx.closePath();
    ctx.fillStyle = '#d4af37';
    ctx.fill();

    // Lit cathedral windows
    for (let i = -2; i <= 2; i++) {
      const wx = domeX + i * 38;
      ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
      ctx.beginPath();
      ctx.roundRect(wx - 8, domeY + 24, 16, 46, [8, 8, 2, 2]);
      ctx.fill();
    }
  }
  ctx.restore();

  // Golden sparkles & bokeh dust
  for (let i = 0; i < 24; i++) {
    const px = rng() * w;
    const py = h * 0.18 + rng() * h * 0.72;
    const pr = 1.5 + rng() * 3.5;
    ctx.fillStyle = `rgba(255, 245, 200, ${0.15 + rng() * 0.45})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** High-resolution 512x720 Development Card Face Texture */
export function getCardFaceTexture(cardId) {
  const key = `cardFace:${cardId}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const card = CARDS_BY_ID[cardId];
  const w = 512;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Paint unique card artwork
  paintCardArtwork(ctx, card, w, h);

  // Subtle parchment vignette at bottom for cost readability
  const botVig = ctx.createLinearGradient(0, h * 0.45, 0, h);
  botVig.addColorStop(0, 'rgba(0,0,0,0)');
  botVig.addColorStop(1, 'rgba(6,10,16,0.75)');
  ctx.fillStyle = botVig;
  ctx.fillRect(0, h * 0.45, w, h * 0.55);

  // Top translucent Renaissance header band
  const headerH = 136;
  const headGrad = ctx.createLinearGradient(0, 0, w, headerH);
  headGrad.addColorStop(0, 'rgba(248, 244, 232, 0.86)');
  headGrad.addColorStop(1, 'rgba(225, 214, 190, 0.76)');
  ctx.fillStyle = headGrad;
  ctx.fillRect(14, 14, w - 28, headerH);

  // Thin gold separator below header
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(14, 14 + headerH, w - 28, 5);

  // Prestige Points (top-left, crisp embossed serif)
  if (card.points > 0) {
    ctx.save();
    ctx.font = '900 104px "Georgia", "Times New Roman", serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillText(String(card.points), 44, 88);
    ctx.fillStyle = '#1e1b18';
    ctx.fillText(String(card.points), 40, 84);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fef9c3';
    ctx.strokeText(String(card.points), 40, 84);
    ctx.restore();
  }

  // Bonus Gem Emblem (top-right)
  drawGemIcon(ctx, card.bonus, w - 78, 82, 46, true);

  // Cost Pips (bottom-left vertical stack, matching physical Splendor layout)
  const activeCosts = COLORS.filter((c) => card.cost[c] > 0);
  const pipRadius = 36;
  const spacing = 82;
  const startY = h - 62;
  activeCosts.forEach((c, idx) => {
    const cy = startY - idx * spacing;
    const cx = 68;
    const meta = GEM_META[c];

    // Drop shadow
    ctx.beginPath();
    ctx.arc(cx + 2, cy + 4, pipRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fill();

    // Colored circle pip
    const pipGrad = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, pipRadius);
    pipGrad.addColorStop(0, meta.accent);
    pipGrad.addColorStop(0.7, meta.hex);
    pipGrad.addColorStop(1, meta.deep);
    ctx.beginPath();
    ctx.arc(cx, cy, pipRadius, 0, Math.PI * 2);
    ctx.fillStyle = pipGrad;
    ctx.fill();

    ctx.lineWidth = 4;
    ctx.strokeStyle = c === 'white' ? '#475569' : '#f8fafc';
    ctx.stroke();

    // Cost number
    ctx.font = '900 44px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = meta.textDark ? '#0f172a' : '#ffffff';
    ctx.fillText(String(card.cost[c]), cx, cy + 2);
  });

  // Tier indicator dots (bottom-right subtle gold)
  const dotY = h - 38;
  for (let d = 0; d < card.tier; d++) {
    ctx.beginPath();
    ctx.arc(w - 42 - d * 24, dotY, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#e5c158';
    ctx.fill();
    ctx.strokeStyle = '#3b2406';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Outer ivory cardstock frame + gold inner hairline
  ctx.strokeStyle = '#f3ebd8';
  ctx.lineWidth = 20;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.strokeStyle = '#c89b3c';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/** Soft warm-gold luminous border halo texture for affordable cards */
export function getCardBorderGlowTexture() {
  const key = 'cardBorderGlow';
  if (textureCache.has(key)) return textureCache.get(key);

  // Exact 200 px/unit mapping for PlaneGeometry(CARD_W + 0.28, CARD_H + 0.28) = (1.76, 2.36)
  const w = 352;
  const h = 472;
  const pad = 28; // 0.14 world units on each side
  const cardW = w - pad * 2; // 296 (1.48 * 200)
  const cardH = h - pad * 2; // 416 (2.08 * 200)

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // 1. Soft feathered outer golden aura along the card perimeter
  ctx.save();
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.74)';
  ctx.lineWidth = 10.5;
  ctx.shadowColor = 'rgba(250, 204, 21, 1)';
  ctx.shadowBlur = 22;
  ctx.beginPath();
  ctx.roundRect(pad, pad, cardW, cardH, 6);
  ctx.stroke();
  ctx.stroke();
  ctx.restore();

  // 2. Keep interior of the card face completely clear so artwork & cost pips stay crisp
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  ctx.shadowColor = '#000000';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.roundRect(pad + 8, pad + 8, cardW - 16, cardH - 16, 4);
  ctx.fill();
  ctx.restore();

  // 3. Crisp luminous rim tracing the card's border
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 252, 230, 1)';
  ctx.lineWidth = 4.6;
  ctx.shadowColor = 'rgba(253, 224, 71, 1)';
  ctx.shadowBlur = 11;
  ctx.beginPath();
  ctx.roundRect(pad, pad, cardW, cardH, 5);
  ctx.stroke();
  ctx.stroke();
  ctx.restore();

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/** Card Back Texture per Tier (1, 2, 3) */
export function getCardBackTexture(tier) {
  const key = `cardBack:${tier}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const w = 512;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const palettes = {
    1: { bg1: '#1c5d48', bg2: '#0b2b20', accent: '#6ee7b7', label: 'I' },
    2: { bg1: '#9a5b13', bg2: '#3f1e08', accent: '#fde047', label: 'II' },
    3: { bg1: '#1d3c78', bg2: '#0d1936', accent: '#93c5fd', label: 'III' },
  };
  const pal = palettes[tier];

  const grad = ctx.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, h * 0.65);
  grad.addColorStop(0, pal.bg1);
  grad.addColorStop(1, pal.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Ornate diamond lattice pattern
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
  ctx.lineWidth = 2;
  for (let i = -h; i < w + h; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, h);
    ctx.lineTo(i + h, 0);
    ctx.stroke();
  }

  // Central ornate crest
  ctx.save();
  ctx.translate(w / 2, h / 2 - 20);
  ctx.beginPath();
  ctx.arc(0, 0, 125, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 14, 20, 0.68)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#d4af37';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 102, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = pal.accent;
  ctx.stroke();

  ctx.font = 'bold 104px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8e7b0';
  ctx.fillText(pal.label, 0, 4);
  ctx.restore();

  // Tier dots at bottom
  const totalW = (tier - 1) * 44;
  for (let i = 0; i < tier; i++) {
    const dx = w / 2 - totalW / 2 + i * 44;
    ctx.beginPath();
    ctx.arc(dx, h - 108, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#422006';
    ctx.stroke();
  }

  // Outer frame
  ctx.strokeStyle = '#ece0c4';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, w - 22, h - 22);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 5;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/** Ornate Square Noble Tile Texture (512x512) */
export function getNobleTexture(nobleId) {
  const key = `noble:${nobleId}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const noble = NOBLES_BY_ID[nobleId];
  const flavor = NOBLE_FLAVOR[nobleId] || { title: nobleId, palette: ['#94a3b8', '#d4af37'] };
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');

  // Rich aristocratic velvet & gold backdrop
  const bg = ctx.createLinearGradient(0, 0, s, s);
  bg.addColorStop(0, '#2c1828');
  bg.addColorStop(0.5, '#1d182b');
  bg.addColorStop(1, '#100c18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Heraldic sunburst behind portrait crest
  ctx.save();
  ctx.translate(s * 0.63, s * 0.52);
  const rad = ctx.createRadialGradient(0, 0, 20, 0, 0, 210);
  rad.addColorStop(0, 'rgba(212, 175, 55, 0.42)');
  rad.addColorStop(1, 'rgba(212, 175, 55, 0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(0, 0, 210, 0, Math.PI * 2);
  ctx.fill();

  // Noble crown silhouette & gilded medallion
  ctx.beginPath();
  ctx.arc(0, 0, 128, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 14, 26, 0.85)';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#d4af37';
  ctx.stroke();

  // Stylized Renaissance Crown
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.moveTo(-64, 32);
  ctx.lineTo(-76, -34);
  ctx.lineTo(-32, 0);
  ctx.lineTo(0, -56);
  ctx.lineTo(32, 0);
  ctx.lineTo(76, -34);
  ctx.lineTo(64, 32);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Crown base band
  ctx.fillStyle = flavor.palette[0];
  ctx.fillRect(-64, 32, 128, 20);
  ctx.strokeRect(-64, 32, 128, 20);
  ctx.restore();

  // Left translucent parchment column for prestige & bonus requirements
  ctx.fillStyle = 'rgba(245, 238, 222, 0.88)';
  ctx.fillRect(20, 20, 148, s - 40);
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(168, 20, 5, s - 40);

  // "3" Prestige number at top-left
  ctx.font = '900 108px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1f1612';
  ctx.fillText('3', 94, 92);

  // Bonus requirements (SQUARE card icons so player distinguishes from circular token costs!)
  const reqColors = COLORS.filter((c) => noble.requirement[c] > 0);
  const boxW = 68;
  const boxH = 82;
  const gap = 16;
  const startY = s - 42 - boxH;
  reqColors.forEach((c, idx) => {
    const by = startY - idx * (boxH + gap);
    const bx = 94 - boxW / 2;
    const meta = GEM_META[c];

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.roundRect(bx + 3, by + 4, boxW, boxH, 10);
    ctx.fill();

    const g = ctx.createLinearGradient(bx, by, bx + boxW, by + boxH);
    g.addColorStop(0, meta.accent);
    g.addColorStop(0.55, meta.hex);
    g.addColorStop(1, meta.deep);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 10);
    ctx.fill();

    ctx.lineWidth = 4;
    ctx.strokeStyle = c === 'white' ? '#475569' : '#f8fafc';
    ctx.stroke();

    ctx.font = '900 46px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = meta.textDark ? '#0f172a' : '#ffffff';
    ctx.fillText(String(noble.requirement[c]), bx + boxW / 2, by + boxH / 2 + 2);
  });

  // Noble title ribbon along bottom-right
  ctx.fillStyle = 'rgba(10, 8, 16, 0.72)';
  ctx.fillRect(178, s - 92, s - 198, 68);
  ctx.font = 'bold 28px "Malgun Gothic", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(flavor.title, 178 + (s - 198) / 2, s - 56);

  // Outer ornate gold frame
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, s - 18, s - 18);
  ctx.strokeStyle = '#fef3c7';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, s - 40, s - 40);

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

/** Also exports a dataURL helper for 2D inspection modals & HUD thumbnails */
export function getCardDataUrl(cardId) {
  const tex = getCardFaceTexture(cardId);
  return tex.image.toDataURL('image/png');
}

export function getCardBackDataUrl(tier) {
  const tex = getCardBackTexture(tier);
  return tex.image.toDataURL('image/png');
}

export function getNobleDataUrl(nobleId) {
  const tex = getNobleTexture(nobleId);
  return tex.image.toDataURL('image/png');
}

/** Crisp tabletop count plaque placed in front of each 3D bank chip stack */
export function getBankCountBadgeTexture(color, count, picked = 0) {
  const key = `bankBadge:${color}:${count}:${picked}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const w = 256;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const meta = GEM_META[color];

  ctx.clearRect(0, 0, w, h);

  // Pill background
  ctx.beginPath();
  ctx.roundRect(8, 10, w - 16, h - 20, 38);
  ctx.fillStyle = picked > 0 ? 'rgba(42, 34, 8, 0.94)' : 'rgba(8, 16, 15, 0.86)';
  ctx.fill();
  ctx.lineWidth = picked > 0 ? 6 : 4;
  ctx.strokeStyle =
    picked > 0 ? '#fde047' : count === 0 ? 'rgba(148, 163, 184, 0.3)' : 'rgba(212, 175, 55, 0.65)';
  ctx.stroke();

  // Gem color dot on left
  ctx.beginPath();
  ctx.arc(54, h / 2, 20, 0, Math.PI * 2);
  ctx.fillStyle = meta.hex;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color === 'white' ? '#475569' : '#f8fafc';
  ctx.stroke();

  // Remaining count number
  ctx.font = '900 46px "Segoe UI", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = count === 0 ? '#64748b' : '#f8fafc';
  const numX = picked > 0 ? 116 : 146;
  ctx.fillText(String(count), numX, h / 2 + 2);

  // Picked badge (+1 / +2) when selected
  if (picked > 0) {
    ctx.beginPath();
    ctx.roundRect(154, 22, 76, 52, 24);
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.font = '900 34px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#1a1103';
    ctx.fillText(`+${picked}`, 192, h / 2 + 2);
  }

  const tex = makeCanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}
