// Procedural High-DPI Card Artwork, 3D Tabletop Textures & Ornate Physical Card Face Renderer

const FACTION_PALETTE = {
  seeker: { main: '#c9882b', dark: '#4d300b', light: '#f4ce88', accent: '#e7a948' },
  guardian: { main: '#2e649e', dark: '#112945', light: '#99c4f2', accent: '#5394db' },
  mystic: { main: '#6d39a8', dark: '#291147', light: '#d0aff7', accent: '#9d62e3' },
  neutral: { main: '#5d6b75', dark: '#222a30', light: '#cdd8e0', accent: '#8b9ba8' },
  enemy: { main: '#8c2824', dark: '#2e0b0a', light: '#f2a49e', accent: '#c9453b' },
  treachery: { main: '#6e235c', dark: '#260a21', light: '#e8a2d8', accent: '#ad3e92' },
  location: { main: '#25695c', dark: '#0b2923', light: '#98ebd9', accent: '#36a892' },
  act: { main: '#2d7a64', dark: '#0d2e25', light: '#b5f5e2', accent: '#42b898' },
  agenda: { main: '#8a2328', dark: '#2e080a', light: '#f5b0b4', accent: '#c93840' },
};

// Crisp bespoke Lovecraftian SVG illustrations for HTML physical cards
export function getArtSvg(artKey = 'asset_lantern') {
  const scenes = {
    investigator_seeker: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="g1" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#f2c46d" stop-opacity=".45"/><stop offset="100%" stop-color="#140d05"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#g1)"/>
        <circle cx="110" cy="44" r="32" fill="#e6b050" opacity=".15"/>
        <path d="M84 120 C84 82, 136 82, 136 120 Z" fill="#1a120a" stroke="#d9a44a" stroke-width="1.5"/>
        <circle cx="110" cy="54" r="18" fill="#1f150c" stroke="#e5b864" stroke-width="1.5"/>
        <circle cx="103" cy="53" r="5" fill="none" stroke="#f6d88b" stroke-width="1.6"/>
        <circle cx="117" cy="53" r="5" fill="none" stroke="#f6d88b" stroke-width="1.6"/>
        <line x1="108" y1="53" x2="112" y2="53" stroke="#f6d88b" stroke-width="1.5"/>
        <rect x="144" y="64" width="38" height="46" rx="3" fill="#2c1d0e" stroke="#d9a44a" stroke-width="1.5" transform="rotate(8 163 87)"/>
        <path d="M35 30 L50 20 L65 30 M50 20 L50 48" stroke="#d9a44a" stroke-width="1.2" opacity=".45" fill="none"/>
      </svg>`,
    investigator_guardian: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="g2" cx="50%" cy="30%" r="70%"><stop offset="0%" stop-color="#5b9ee0" stop-opacity=".45"/><stop offset="100%" stop-color="#091321"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#g2)"/>
        <path d="M110 14 L152 32 L145 84 L110 108 L75 84 L68 32 Z" fill="#10253d" stroke="#7ab5f0" stroke-width="2" opacity=".85"/>
        <path d="M110 26 L138 38 L133 77 L110 95 L87 77 L82 38 Z" fill="none" stroke="#d9ae5f" stroke-width="1.2" opacity=".7"/>
        <polygon points="110,40 115,54 130,54 118,63 122,77 110,68 98,77 102,63 90,54 105,54" fill="#f0c869" opacity=".9"/>
      </svg>`,
    investigator_mystic: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="g3" cx="50%" cy="45%" r="65%"><stop offset="0%" stop-color="#b46ff5" stop-opacity=".5"/><stop offset="100%" stop-color="#12071f"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#g3)"/>
        <circle cx="110" cy="60" r="42" fill="none" stroke="#c894ff" stroke-width="1.4" stroke-dasharray="4 3"/>
        <polygon points="110,20 144,82 76,82" fill="none" stroke="#e4c2ff" stroke-width="1.5" opacity=".85"/>
        <polygon points="110,100 144,38 76,38" fill="none" stroke="#9e5de8" stroke-width="1.3" opacity=".75"/>
        <circle cx="110" cy="60" r="10" fill="#f0d5ff" opacity=".9"/>
        <circle cx="110" cy="60" r="4" fill="#2c0b4d"/>
      </svg>`,
    asset_lantern: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gl" cx="50%" cy="55%" r="55%"><stop offset="0%" stop-color="#ffe799" stop-opacity=".95"/><stop offset="40%" stop-color="#d98c2b" stop-opacity=".4"/><stop offset="100%" stop-color="#0b1016"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gl)"/>
        <path d="M96 30 Q110 14 124 30" fill="none" stroke="#d9ae5f" stroke-width="2.5"/>
        <rect x="92" y="30" width="36" height="8" rx="2" fill="#8f6b2c" stroke="#f2cf83"/>
        <polygon points="94,38 126,38 132,88 88,88" fill="rgba(255,224,130,0.22)" stroke="#d9ae5f" stroke-width="2"/>
        <ellipse cx="110" cy="64" rx="9" ry="15" fill="#fff3b8"/>
        <ellipse cx="110" cy="67" rx="5" ry="9" fill="#ffad33"/>
        <rect x="84" y="88" width="52" height="10" rx="3" fill="#755520" stroke="#f2cf83"/>
      </svg>`,
    asset_weapon: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gw" cx="55%" cy="45%" r="65%"><stop offset="0%" stop-color="#5d8fc4" stop-opacity=".4"/><stop offset="100%" stop-color="#0a121c"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gw)"/>
        <circle cx="110" cy="60" r="34" fill="#1b2a3b" stroke="#8cb6e0" stroke-width="2.5"/>
        <circle cx="110" cy="60" r="7" fill="#0d1620" stroke="#d9ae5f" stroke-width="1.5"/>
        <circle cx="110" cy="38" r="7" fill="#d9ae5f"/><circle cx="129" cy="49" r="7" fill="#d9ae5f"/>
        <circle cx="129" cy="71" r="7" fill="#d9ae5f"/><circle cx="110" cy="82" r="7" fill="#d9ae5f"/>
        <circle cx="91" cy="71" r="7" fill="#d9ae5f"/><circle cx="91" cy="49" r="7" fill="#0d1620" stroke="#8cb6e0"/>
      </svg>`,
    asset_melee: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#101821"/>
        <path d="M45 96 L154 26 L176 20 L166 40 L57 106 Z" fill="#8fa3b5" stroke="#e2ecf5" stroke-width="1.5"/>
        <path d="M42 92 L62 108" stroke="#d9ae5f" stroke-width="5" stroke-linecap="round"/>
        <path d="M120 18 L184 52" stroke="#f2cf83" stroke-width="1" opacity=".4"/>
      </svg>`,
    asset_spell: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gsp" cx="50%" cy="50%" r="60%"><stop offset="0%" stop-color="#b975ff" stop-opacity=".7"/><stop offset="100%" stop-color="#0f071c"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gsp)"/>
        <polyline points="122,12 96,54 118,58 88,108 134,54 110,48 122,12" fill="#f4e6ff" stroke="#b56ef5" stroke-width="2"/>
        <circle cx="110" cy="60" r="46" fill="none" stroke="#c894ff" stroke-width="1" stroke-dasharray="3 5"/>
      </svg>`,
    asset_lens: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#17120a"/>
        <circle cx="98" cy="52" r="30" fill="rgba(120,235,210,0.16)" stroke="#e0b25c" stroke-width="4"/>
        <path d="M84 42 Q96 30 110 38" stroke="#ffffff" stroke-width="2" fill="none" opacity=".55"/>
        <line x1="120" y1="74" x2="156" y2="108" stroke="#9e742b" stroke-width="9" stroke-linecap="round"/>
      </svg>`,
    asset_tome: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#17110a"/>
        <path d="M40 28 Q75 20 110 32 Q145 20 180 28 L180 96 Q145 88 110 100 Q75 88 40 96 Z" fill="#efe2c4" stroke="#b3873a" stroke-width="3"/>
        <line x1="110" y1="32" x2="110" y2="100" stroke="#7d5c22" stroke-width="2"/>
        <path d="M55 46 H95 M55 58 H95 M55 70 H90 M125 46 H165 M125 58 H165 M125 70 H155" stroke="#5e4620" stroke-width="2"/>
      </svg>`,
    asset_ally: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#121c24"/>
        <circle cx="110" cy="40" r="18" fill="#293d4f" stroke="#d9ae5f" stroke-width="2"/>
        <path d="M68 115 C70 72, 150 72, 152 115 Z" fill="#1e2f3d" stroke="#d9ae5f" stroke-width="2"/>
        <path d="M98 76 L110 92 L122 76" fill="none" stroke="#f2cf83" stroke-width="2"/>
      </svg>`,
    asset_armor: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#101a24"/>
        <path d="M74 22 L110 14 L146 22 L160 56 L142 64 L138 106 L82 106 L78 64 L60 56 Z" fill="#24384c" stroke="#7ab0e0" stroke-width="2"/>
        <line x1="110" y1="22" x2="110" y2="106" stroke="#d9ae5f" stroke-width="1.5" stroke-dasharray="4 4"/>
      </svg>`,
    asset_charm: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gch" cx="50%" cy="60%" r="55%"><stop offset="0%" stop-color="#6ff2d8" stop-opacity=".55"/><stop offset="100%" stop-color="#0e141c"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gch)"/>
        <path d="M84 10 Q110 46 136 10" fill="none" stroke="#d9ae5f" stroke-width="2"/>
        <polygon points="110,32 134,68 110,104 86,68" fill="#1f3a3e" stroke="#f2cf83" stroke-width="2.5"/>
        <circle cx="110" cy="68" r="10" fill="#82fae2"/>
      </svg>`,
    event_supply: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#14181c"/>
        <rect x="64" y="34" width="92" height="62" rx="6" fill="#3b2c1a" stroke="#d9ae5f" stroke-width="2.5"/>
        <path d="M92 34 V22 H128 V34" fill="none" stroke="#d9ae5f" stroke-width="3"/>
        <circle cx="110" cy="65" r="14" fill="#d9ae5f" opacity=".85"/>
        <text x="110" y="70" text-anchor="middle" fill="#1c1408" font-size="16" font-weight="bold">$</text>
      </svg>`,
    event_insight: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gei" cx="50%" cy="50%" r="60%"><stop offset="0%" stop-color="#5cf5d4" stop-opacity=".55"/><stop offset="100%" stop-color="#0b171b"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gei)"/>
        <path d="M40 60 Q110 12 180 60 Q110 108 40 60 Z" fill="#10292d" stroke="#75f5da" stroke-width="2"/>
        <circle cx="110" cy="60" r="18" fill="#2ea893" stroke="#e2fff9" stroke-width="2"/>
        <circle cx="110" cy="60" r="7" fill="#071316"/>
      </svg>`,
    event_tactic: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#141923"/>
        <path d="M35 88 L175 28" stroke="#f2cf83" stroke-width="3"/>
        <polygon points="182,25 162,24 170,40" fill="#f2cf83"/>
        <path d="M45 45 L155 92" stroke="#5394db" stroke-width="2.5" stroke-dasharray="6 4"/>
      </svg>`,
    enemy_guard: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="geg" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="#c9453b" stop-opacity=".55"/><stop offset="100%" stop-color="#140606"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#geg)"/>
        <path d="M72 120 C76 74, 144 74, 148 120 Z" fill="#140809" stroke="#c9453b" stroke-width="1.5"/>
        <circle cx="110" cy="52" r="20" fill="#120607" stroke="#c9453b" stroke-width="1.5"/>
        <rect x="86" y="30" width="48" height="9" rx="2" fill="#2b1214" stroke="#d9ae5f"/>
        <circle cx="102" cy="52" r="3.5" fill="#ff5a4f"/><circle cx="118" cy="52" r="3.5" fill="#ff5a4f"/>
      </svg>`,
    enemy_stalker: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <rect width="220" height="120" fill="#140709"/>
        <path d="M40 112 Q82 28 110 56 Q138 22 180 112" fill="#080304" stroke="#d44a40" stroke-width="2"/>
        <path d="M70 30 L92 78 M110 20 L110 82 M150 30 L128 78" stroke="#ff6f61" stroke-width="2.5" stroke-linecap="round"/>
      </svg>`,
    enemy_wraith: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="gew" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="#5cf5e0" stop-opacity=".45"/><stop offset="100%" stop-color="#091217"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#gew)"/>
        <path d="M75 108 Q80 42 110 24 Q140 42 145 108 Q128 92 110 106 Q92 92 75 108 Z" fill="rgba(130,245,230,0.22)" stroke="#82fae2" stroke-width="2"/>
        <circle cx="101" cy="56" r="4" fill="#e6fffb"/><circle cx="119" cy="56" r="4" fill="#e6fffb"/>
      </svg>`,
    enemy_boss: `
      <svg viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="geb" cx="50%" cy="50%" r="65%"><stop offset="0%" stop-color="#ff4b3e" stop-opacity=".65"/><stop offset="100%" stop-color="#140406"/></radialGradient></defs>
        <rect width="220" height="120" fill="url(#geb)"/>
        <path d="M20 100 Q70 50 110 68 Q150 50 200 100" fill="none" stroke="#ff7466" stroke-width="4"/>
        <circle cx="110" cy="58" r="28" fill="#1c0508" stroke="#ff6052" stroke-width="2.5"/>
        <circle cx="98" cy="52" r="4" fill="#ffe26a"/><circle cx="122" cy="52" r="4" fill="#ffe26a"/><circle cx="110" cy="40" r="3.5" fill="#ffe26a"/>
        <path d="M94 72 Q110 86 126 72" fill="none" stroke="#ff9d94" stroke-width="2.5"/>
      </svg>`,
  };

  if (scenes[artKey]) return scenes[artKey];
  if (artKey?.startsWith('skill_')) return scenes.event_insight;
  if (artKey?.startsWith('weakness_') || artKey?.startsWith('treachery_')) return scenes.enemy_stalker;
  if (artKey?.startsWith('event_')) return scenes.event_tactic;
  return scenes.asset_lantern;
}

// ---- Canvas 2D High-DPI Physical Card Face Generator for Three.js ----
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLocationArtOnCanvas(ctx, artKey, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const grad = ctx.createRadialGradient(x + w * 0.5, y + h * 0.35, 10, x + w * 0.5, y + h * 0.5, w * 0.75);
  if (artKey === 'loc_entrance') {
    grad.addColorStop(0, '#4a6b6e');
    grad.addColorStop(1, '#091216');
  } else if (artKey === 'loc_hall') {
    grad.addColorStop(0, '#5c4d2e');
    grad.addColorStop(1, '#100d09');
  } else if (artKey === 'loc_substation') {
    grad.addColorStop(0, '#1e6e78');
    grad.addColorStop(1, '#071217');
  } else {
    grad.addColorStop(0, '#782e30');
    grad.addColorStop(1, '#12080a');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Atmospheric Victorian silhouette architecture
  ctx.strokeStyle = 'rgba(235, 200, 125, 0.55)';
  ctx.lineWidth = 3;
  if (artKey === 'loc_entrance') {
    // Iron train-station arch + glowing streetlamp
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.85, w * 0.36, Math.PI, 0);
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const gx = x + w * 0.18 + i * (w * 0.105);
      ctx.beginPath();
      ctx.moveTo(gx, y + h * 0.45);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffe599';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.35, 14, 0, Math.PI * 2);
    ctx.fill();
  } else if (artKey === 'loc_hall') {
    // Giant midnight clock tower face
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.48, 52, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 224, 175, 0.14)';
    ctx.fill();
    ctx.stroke();
    // Hands pointing at 12:00
    ctx.strokeStyle = '#f5d482';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + h * 0.48);
    ctx.lineTo(x + w * 0.5, y + h * 0.18);
    ctx.stroke();
  } else if (artKey === 'loc_substation') {
    // Coils & cyan lightning
    ctx.strokeStyle = '#6cf5ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.25, y + h * 0.5);
    ctx.lineTo(x + w * 0.42, y + h * 0.28);
    ctx.lineTo(x + w * 0.54, y + h * 0.62);
    ctx.lineTo(x + w * 0.75, y + h * 0.38);
    ctx.stroke();
  } else {
    // Control console & glowing red lever
    ctx.fillStyle = '#24181a';
    ctx.fillRect(x + w * 0.14, y + h * 0.55, w * 0.72, h * 0.45);
    ctx.strokeRect(x + w * 0.14, y + h * 0.55, w * 0.72, h * 0.45);
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(x + w * 0.26 + i * w * 0.16, y + h * 0.74, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ff6b5e';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + h * 0.55);
    ctx.lineTo(x + w * 0.62, y + h * 0.22);
    ctx.stroke();
    ctx.fillStyle = '#ff4b3e';
    ctx.beginPath();
    ctx.arc(x + w * 0.62, y + h * 0.22, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle mist gradient at bottom
  const fog = ctx.createLinearGradient(x, y + h * 0.55, x, y + h);
  fog.addColorStop(0, 'rgba(12,18,24,0)');
  fog.addColorStop(1, 'rgba(12,18,24,0.88)');
  ctx.fillStyle = fog;
  ctx.fillRect(x, y + h * 0.55, w, h * 0.45);
  ctx.restore();
}

export function createLocationCardCanvas({ title, revealed, shroud, clues, vp, artKey, isCurrent, isConnected, subtitle = '' }) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 716;
  const ctx = canvas.getContext('2d');

  // Outer card obsidian body
  roundRect(ctx, 4, 4, 504, 708, 28);
  ctx.fillStyle = revealed ? '#121d24' : '#0f1318';
  ctx.fill();

  // Ornate double brass border
  ctx.lineWidth = isCurrent ? 10 : 6;
  ctx.strokeStyle = isCurrent ? '#ffd97d' : isConnected ? '#3bd6b8' : '#8a6d36';
  ctx.stroke();

  roundRect(ctx, 18, 18, 476, 680, 18);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(235, 198, 120, 0.45)';
  ctx.stroke();

  // Header ribbon
  roundRect(ctx, 28, 28, 456, 74, 12);
  ctx.fillStyle = revealed ? '#1b3536' : '#1b1d24';
  ctx.fill();
  ctx.strokeStyle = '#c9a050';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f5e9cf';
  ctx.font = 'bold 34px "Malgun Gothic", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 76);

  // Illustration frame
  drawLocationArtOnCanvas(ctx, artKey, 30, 114, 452, 310);
  ctx.strokeStyle = '#a8833e';
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 114, 452, 310);

  if (!revealed) {
    // Unrevealed lock/veil emblem
    ctx.fillStyle = 'rgba(8, 12, 16, 0.55)';
    ctx.fillRect(30, 114, 452, 310);
    ctx.fillStyle = '#e0c079';
    ctx.font = 'bold 40px "Malgun Gothic", serif';
    ctx.fillText('미공개 장소', 256, 260);
    ctx.font = '24px "Malgun Gothic", sans-serif';
    ctx.fillStyle = '#9bb2c2';
    ctx.fillText('진입 시 카드가 뒤집히며 단서가 배치됩니다', 256, 310);
  }

  // Shroud & Clues brass medallions
  // Left: Shroud
  ctx.beginPath();
  ctx.arc(110, 484, 50, 0, Math.PI * 2);
  ctx.fillStyle = '#1b1815';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#c9a050';
  ctx.stroke();
  ctx.fillStyle = '#a8b8c4';
  ctx.font = 'bold 18px "Malgun Gothic"';
  ctx.fillText('장막', 110, 464);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(String(shroud), 110, 512);

  // Right: Clues
  ctx.beginPath();
  ctx.arc(402, 484, 50, 0, Math.PI * 2);
  ctx.fillStyle = '#0d2b26';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#3bd6b8';
  ctx.stroke();
  ctx.fillStyle = '#8ef5df';
  ctx.font = 'bold 18px "Malgun Gothic"';
  ctx.fillText('단서', 402, 464);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(String(clues), 402, 512);

  // Victory Points banner if any
  if (revealed && vp > 0) {
    roundRect(ctx, 186, 458, 140, 48, 10);
    ctx.fillStyle = '#3a290f';
    ctx.fill();
    ctx.strokeStyle = '#f0c869';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffe194';
    ctx.font = 'bold 24px "Malgun Gothic"';
    ctx.fillText(`승점 ${vp}`, 256, 490);
  }

  // Parchment text plate at bottom
  roundRect(ctx, 32, 550, 448, 134, 12);
  ctx.fillStyle = '#e8dec5';
  ctx.fill();
  ctx.strokeStyle = '#7d6230';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#241b10';
  ctx.font = '21px "Malgun Gothic", sans-serif';
  ctx.textAlign = 'left';
  wrapCanvasText(ctx, subtitle || (revealed ? '클릭하여 조사 또는 이동' : '연결된 장소에서 이동하여 공개하세요.'), 48, 586, 416, 28);

  return canvas;
}

export function createDeckCardCanvas({ kind, title, counterText, subtext, accentColor = '#c9a050' }) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');

  roundRect(ctx, 6, 6, 500, 348, 22);
  ctx.fillStyle = kind === 'agenda' ? '#240b0e' : kind === 'act' ? '#0d2621' : '#161b24';
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = accentColor;
  ctx.stroke();

  roundRect(ctx, 20, 20, 472, 320, 14);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(240, 205, 130, 0.4)';
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.font = 'bold 22px "Malgun Gothic"';
  ctx.textAlign = 'left';
  ctx.fillText(kind === 'agenda' ? '주요사건 (AGENDA)' : kind === 'act' ? '주요목적 (ACT)' : '조우 덱 (ENCOUNTER)', 38, 60);

  // Counter badge top right
  roundRect(ctx, 320, 30, 160, 46, 23);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px "Malgun Gothic"';
  ctx.textAlign = 'center';
  ctx.fillText(counterText, 400, 61);

  ctx.fillStyle = '#f5ead2';
  ctx.font = 'bold 30px "Malgun Gothic", serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, 38, 122);

  roundRect(ctx, 36, 144, 440, 178, 10);
  ctx.fillStyle = 'rgba(238, 226, 198, 0.94)';
  ctx.fill();
  ctx.fillStyle = '#22190e';
  ctx.font = '22px "Malgun Gothic"';
  wrapCanvasText(ctx, subtext || '', 52, 182, 408, 30);

  return canvas;
}

export function createEnemyCardCanvas({ name, fight, evade, hp, maxHp, damage, horror, keywords = [], exhausted = false }) {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 580;
  const ctx = canvas.getContext('2d');

  roundRect(ctx, 4, 4, 412, 572, 22);
  ctx.fillStyle = '#240b0e';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = exhausted ? '#78614a' : '#d6453b';
  ctx.stroke();

  // Header
  ctx.fillStyle = '#ffdedb';
  ctx.font = 'bold 32px "Malgun Gothic", serif';
  ctx.textAlign = 'center';
  ctx.fillText(name, 210, 58);

  // Dark menacing vignette
  const g = ctx.createRadialGradient(210, 200, 15, 210, 200, 150);
  g.addColorStop(0, '#9e261f');
  g.addColorStop(1, '#120405');
  ctx.fillStyle = g;
  ctx.fillRect(26, 80, 368, 230);
  ctx.strokeStyle = '#a3332c';
  ctx.lineWidth = 3;
  ctx.strokeRect(26, 80, 368, 230);

  // Glowing crimson eyes
  ctx.fillStyle = '#ff5c4d';
  ctx.beginPath();
  ctx.arc(178, 185, 11, 0, Math.PI * 2);
  ctx.arc(242, 185, 11, 0, Math.PI * 2);
  ctx.fill();

  // Stats row: Fight / HP / Evade
  const stats = [
    { label: '전투', val: fight, x: 86, col: '#f28b7d' },
    { label: '체력', val: `${Math.max(0, maxHp - hp)}/${maxHp}`, x: 210, col: '#ff5247' },
    { label: '회피', val: evade, x: 334, col: '#84d9c9' },
  ];
  for (const s of stats) {
    ctx.beginPath();
    ctx.arc(s.x, 368, 44, 0, Math.PI * 2);
    ctx.fillStyle = '#140809';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = s.col;
    ctx.stroke();
    ctx.fillStyle = '#d4b8b5';
    ctx.font = 'bold 17px "Malgun Gothic"';
    ctx.fillText(s.label, s.x, 352);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Georgia';
    ctx.fillText(String(s.val), s.x, 390);
  }

  // Attack + keywords
  roundRect(ctx, 26, 434, 368, 120, 12);
  ctx.fillStyle = '#e8d8cc';
  ctx.fill();
  ctx.fillStyle = '#291210';
  ctx.font = 'bold 24px "Malgun Gothic"';
  ctx.fillText(`공격: 피해 ${damage} · 공포 ${horror}`, 210, 476);
  ctx.font = '20px "Malgun Gothic"';
  ctx.fillStyle = '#6e221b';
  ctx.fillText(keywords.length ? keywords.join(' · ').toUpperCase() : '일반 적', 210, 518);

  if (exhausted) {
    ctx.fillStyle = 'rgba(10, 10, 14, 0.55)';
    ctx.fillRect(0, 0, 420, 580);
    ctx.fillStyle = '#ffe099';
    ctx.font = 'bold 46px "Malgun Gothic"';
    ctx.fillText('소진됨', 210, 290);
  }
  return canvas;
}

export function createChaosTokenCanvas(token) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Heavy embossed metallic disc
  const isAutoFail = token.kind === 'auto_fail';
  const isElder = token.kind === 'elder_sign';
  const isSymbol = token.kind === 'symbol';

  const bg = ctx.createRadialGradient(104, 96, 18, 128, 128, 120);
  if (isAutoFail) {
    bg.addColorStop(0, '#a8221e');
    bg.addColorStop(1, '#360708');
  } else if (isElder) {
    bg.addColorStop(0, '#2e9ec4');
    bg.addColorStop(1, '#0b2d42');
  } else if (isSymbol) {
    bg.addColorStop(0, '#6a3c8f');
    bg.addColorStop(1, '#1d0e2b');
  } else {
    bg.addColorStop(0, '#3a464f');
    bg.addColorStop(1, '#11161c');
  }

  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = isAutoFail ? '#ff6454' : isElder ? '#ffe184' : '#c99f50';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(128, 128, 100, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 232, 175, 0.55)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8eed6';
  if (token.kind === 'numeric') {
    const txt = token.value > 0 ? `+${token.value}` : String(token.value);
    ctx.font = 'bold 104px Georgia, serif';
    ctx.fillText(txt, 128, 134);
  } else if (isAutoFail) {
    ctx.font = 'bold 94px "Segoe UI Emoji", serif';
    ctx.fillText('🦑', 128, 112);
    ctx.font = 'bold 28px "Malgun Gothic"';
    ctx.fillStyle = '#ffbdb6';
    ctx.fillText('자동 실패', 128, 184);
  } else if (isElder) {
    ctx.font = 'bold 94px "Segoe UI Emoji", serif';
    ctx.fillText('⭐', 128, 112);
    ctx.font = 'bold 26px "Malgun Gothic"';
    ctx.fillStyle = '#ffe599';
    ctx.fillText('고대 표식', 128, 184);
  } else {
    const map = { skull: ['💀', '해골'], cultist: ['🕯', '광신도'], tablet: ['🪨', '석판'], elder_thing: ['🐙', '고대 존재'] };
    const [em, lbl] = map[token.symbol] || ['✦', token.symbol];
    ctx.font = 'bold 88px "Segoe UI Emoji", serif';
    ctx.fillText(em, 128, 110);
    ctx.font = 'bold 26px "Malgun Gothic"';
    ctx.fillText(lbl, 128, 184);
  }
  return canvas;
}

export function createFeltTableCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Deep vintage emerald-teal gaming baize felt
  const g = ctx.createRadialGradient(512, 512, 60, 512, 512, 620);
  g.addColorStop(0, '#173832');
  g.addColorStop(0.6, '#0e2422');
  g.addColorStop(1, '#071314');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);

  // Fine woven felt grain
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Embossed brass double perimeter inlay
  ctx.strokeStyle = 'rgba(217, 174, 95, 0.34)';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, 952, 952);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, 928, 928);

  // Subtle Arkham compass rose & occult geometry at center
  ctx.save();
  ctx.translate(512, 530);
  ctx.strokeStyle = 'rgba(217, 174, 95, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 260, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 220, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 220, Math.sin(a) * 220);
    ctx.lineTo(Math.cos(a) * 260, Math.sin(a) * 260);
    ctx.stroke();
  }
  ctx.restore();

  return canvas;
}

export function createMahoganyWoodCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2d180e';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const shade = Math.sin(y * 0.05) * 12 + Math.sin(y * 0.19) * 6;
    ctx.fillStyle = `rgb(${48 + shade}, ${24 + shade * 0.5}, ${14 + shade * 0.3})`;
    ctx.fillRect(0, y, 512, 2);
  }
  return canvas;
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
  const chars = [...String(text)];
  let line = '';
  let curY = y;
  for (const ch of chars) {
    if (ch === '\n') {
      ctx.fillText(line, x, curY);
      line = '';
      curY += lineHeight;
      continue;
    }
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, curY);
      line = ch;
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, curY);
}

export { FACTION_PALETTE };
