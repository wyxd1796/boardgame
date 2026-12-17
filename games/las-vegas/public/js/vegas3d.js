// LAS VEGAS — Three.js WebGL 3D Casino Animation Stage
// Handles 3D physics-bounce dice rolling, casino dice tossing, banknote dealing, payout arcs, and victory gold showers.
import * as THREE from '../vendor/three.module.min.js';

// BoxGeometry material slot mapping (opposite faces sum to 7):
// 0:+X -> 3, 1:-X -> 4, 2:+Y -> 1, 3:-Y -> 6, 4:+Z -> 2, 5:-Z -> 5
const SLOT_FACES = [3, 4, 1, 6, 2, 5];

const FACE_TO_TOP_EULER = {
  1: new THREE.Euler(0, 0, 0),
  6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0),
  5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2),
  4: new THREE.Euler(0, 0, -Math.PI / 2),
};

const PIP_COORDS = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
  6: [[0.27, 0.24], [0.73, 0.24], [0.27, 0.5], [0.73, 0.5], [0.27, 0.76], [0.73, 0.76]],
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Create a genuinely rounded-corner 3D casino die geometry preserving all 6 UV material groups
function createRoundedDieGeometry(size = 1.0, radius = 0.16, segments = 6) {
  const geo = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const half = size / 2;
  const inner = half - radius;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const cx = clamp(x, -inner, inner);
    const cy = clamp(y, -inner, inner);
    const cz = clamp(z, -inner, inner);

    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    const len = Math.hypot(dx, dy, dz);

    if (len > 1e-6) {
      const nx = dx / len;
      const ny = dy / len;
      const nz = dz / len;
      pos.setXYZ(i, cx + nx * radius, cy + ny * radius, cz + nz * radius);
      norm.setXYZ(i, nx, ny, nz);
    }
  }

  pos.needsUpdate = true;
  norm.needsUpdate = true;
  return geo;
}

// Subdivided gently curved banknote geometry
function createCurvedBillGeometry(width = 2.05, height = 0.98) {
  const geo = new THREE.PlaneGeometry(width, height, 10, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const normX = x / (width / 2);
    // Subtle crisp paper curl
    const lift = Math.cos(normX * Math.PI * 0.5) * 0.09;
    pos.setZ(i, lift);
  }
  geo.computeVertexNormals();
  return geo;
}

function createDieFaceTexture(face, colorObj) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Acrylic casino die face gradient
  const grad = ctx.createRadialGradient(90, 80, 18, 128, 128, 185);
  grad.addColorStop(0, colorObj.hex);
  grad.addColorStop(1, colorObj.dark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle recessed glossy bevel frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 232, 232);

  // Draw dimpled pips
  const pips = PIP_COORDS[face] || PIP_COORDS[1];
  const r = face === 1 ? 30 : 21;
  for (const [px, py] of pips) {
    const cx = px * 256;
    const cy = py * 256;

    // Dimple rim shadow
    ctx.beginPath();
    ctx.arc(cx, cy + 3, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill();

    // Pip fill (gold/ivory feel on high contrast)
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = face === 1 && colorObj.pip === '#ffffff' ? '#fff4d6' : colorObj.pip;
    ctx.fill();

    // Inner specular highlight
    ctx.beginPath();
    ctx.arc(cx - r * 0.26, cy - r * 0.26, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBanknoteTexture(amount) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const isHigh = amount >= 70000;

  // Background metallic parchment / emerald cash
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  if (isHigh) {
    grad.addColorStop(0, '#855f13');
    grad.addColorStop(0.5, '#d4a132');
    grad.addColorStop(1, '#5d3e08');
  } else {
    grad.addColorStop(0, '#144d31');
    grad.addColorStop(0.5, '#1f7048');
    grad.addColorStop(1, '#0e3522');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Outer ornate border
  ctx.strokeStyle = isHigh ? '#fff3b8' : '#86efac';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);

  ctx.strokeStyle = isHigh ? 'rgba(255, 245, 200, 0.55)' : 'rgba(167, 243, 208, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 28, 456, 200);

  // Center medallion
  ctx.beginPath();
  ctx.ellipse(256, 128, 155, 68, 0, 0, Math.PI * 2);
  ctx.fillStyle = isHigh ? 'rgba(42, 26, 3, 0.42)' : 'rgba(5, 28, 17, 0.46)';
  ctx.fill();
  ctx.strokeStyle = isHigh ? '#ffe58f' : '#6ee7b7';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Eyebrow
  ctx.fillStyle = isHigh ? '#fff4c2' : '#bbf7d0';
  ctx.font = '700 20px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('★ LAS VEGAS CASINO ★', 256, 58);

  // Main denomination
  const label = `$${Number(amount).toLocaleString('en-US')}`;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px Georgia, serif';
  ctx.fillText(label, 256, 148);

  // Corner badges
  const shortVal = `$${Math.round(amount / 1000)}K`;
  ctx.font = '800 24px Georgia, serif';
  ctx.fillStyle = isHigh ? '#fff3b8' : '#a7f3d0';
  ctx.textAlign = 'left';
  ctx.fillText(shortVal, 40, 62);
  ctx.fillText(shortVal, 40, 212);
  ctx.textAlign = 'right';
  ctx.fillText(shortVal, 472, 62);
  ctx.fillText(shortVal, 472, 212);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCoinTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(48, 44, 10, 64, 64, 64);
  grad.addColorStop(0, '#fff7cc');
  grad.addColorStop(0.55, '#f4c453');
  grad.addColorStop(1, '#9c6a12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.strokeStyle = '#fff3b0';
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = '#5a3a05';
  ctx.font = '900 62px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('$', 64, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Vegas3DStage {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ready = false;
    this.animations = [];
    this.rafId = null;
    this.lastTime = 0;

    // Reusable geometries & cached material sets
    this.dieGeo = null;
    this.billGeo = null;
    this.coinGeo = null;
    this.dieMaterialCache = new Map();
    this.billMaterialCache = new Map();
    this.coinMaterials = null;

    this.raycaster = new THREE.Raycaster();
    this.tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    try {
      this._initScene();
      this.ready = true;
    } catch (err) {
      console.warn('WebGL 3D stage unavailable, falling back to 2D UI:', err);
      this.ready = false;
    }
  }

  _initScene() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();

    // Elevated overhead perspective camera for crisp 3D depth while keeping top die pips legible
    this.camera = new THREE.PerspectiveCamera(
      34,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.5,
      100
    );
    this.camera.position.set(0, 18.5, 4.8);
    this.camera.lookAt(0, 0, 0.25);

    // Casino Overhead Lighting
    const hemi = new THREE.HemisphereLight(0xfff0cc, 0x0b3a29, 1.35);
    this.scene.add(hemi);

    const spot = new THREE.SpotLight(0xfff1d4, 180, 45, Math.PI / 3.2, 0.45, 1.3);
    spot.position.set(2.5, 19, 4.5);
    spot.castShadow = true;
    spot.shadow.mapSize.width = 1024;
    spot.shadow.mapSize.height = 1024;
    spot.shadow.bias = -0.0005;
    this.scene.add(spot);

    const goldRim = new THREE.DirectionalLight(0xffd066, 1.25);
    goldRim.position.set(-8, 12, -5);
    this.scene.add(goldRim);

    const rubyAccent = new THREE.PointLight(0xff3b6b, 18, 30);
    rubyAccent.position.set(8, 7, 6);
    this.scene.add(rubyAccent);

    // Invisible shadow catcher plane matching the felt table at y = 0
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.ShadowMaterial({ opacity: 0.34 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    this.scene.add(shadowPlane);

    // Shared 3D geometries
    this.dieGeo = createRoundedDieGeometry(0.96, 0.16, 6);
    this.billGeo = createCurvedBillGeometry(2.05, 0.98);
    this.coinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.07, 20);

    const coinTex = createCoinTexture();
    const coinEdge = new THREE.MeshStandardMaterial({
      color: 0xf4c453,
      metalness: 0.88,
      roughness: 0.22,
    });
    const coinCap = new THREE.MeshStandardMaterial({
      map: coinTex,
      metalness: 0.72,
      roughness: 0.26,
    });
    this.coinMaterials = [coinEdge, coinCap, coinCap];

    window.addEventListener('resize', () => this._onResize());
  }

  _onResize() {
    if (!this.ready) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.render(this.scene, this.camera);
  }

  screenToTable(screenX, screenY) {
    const ndcX = (screenX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ndcY = -(screenY / Math.max(1, window.innerHeight)) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const out = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.tablePlane, out);
    return out;
  }

  elementToTable(el, fallbackX = 0.5, fallbackY = 0.5) {
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return this.screenToTable(r.left + r.width / 2, r.top + r.height / 2);
      }
    }
    return this.screenToTable(window.innerWidth * fallbackX, window.innerHeight * fallbackY);
  }

  _getDieMaterials(colorObj) {
    const key = colorObj.id || colorObj.hex;
    if (this.dieMaterialCache.has(key)) return this.dieMaterialCache.get(key);
    const mats = SLOT_FACES.map((face) => {
      const tex = createDieFaceTexture(face, colorObj);
      return new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.18,
        metalness: 0.08,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        transparent: true,
        opacity: 1,
      });
    });
    this.dieMaterialCache.set(key, mats);
    return mats;
  }

  _cloneDieMaterials(colorObj) {
    // Clone materials per animated mesh so independent fade-out works cleanly
    return this._getDieMaterials(colorObj).map((m) => m.clone());
  }

  _getBillMaterial(amount) {
    if (!this.billMaterialCache.has(amount)) {
      const tex = createBanknoteTexture(amount);
      this.billMaterialCache.set(
        amount,
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: amount >= 70000 ? 0.28 : 0.48,
          metalness: amount >= 70000 ? 0.52 : 0.12,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 1,
        })
      );
    }
    return this.billMaterialCache.get(amount).clone();
  }

  _getFaceQuaternion(face, yaw = 0) {
    const baseQ = new THREE.Quaternion().setFromEuler(FACE_TO_TOP_EULER[face] || FACE_TO_TOP_EULER[1]);
    const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    return yawQ.multiply(baseQ);
  }

  _addAnimation(anim) {
    this.animations.push(anim);
    if (!this.rafId) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame((now) => this._loop(now));
    }
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    for (let i = this.animations.length - 1; i >= 0; i--) {
      const a = this.animations[i];
      a.elapsed += dt;
      const done = a.update(a.elapsed, dt);
      if (done) {
        if (a.cleanup) a.cleanup();
        this.animations.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (this.animations.length > 0) {
      this.rafId = requestAnimationFrame((t) => this._loop(t));
    } else {
      this.rafId = null;
    }
  }

  _disposeMesh(mesh) {
    this.scene.remove(mesh);
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((m) => m.dispose());
    } else if (mesh.material && mesh.material !== this.coinMaterials) {
      mesh.material.dispose();
    }
  }

  // Spawn a glowing 3D shockwave ring + sparkle particles on the felt
  _spawnBurst(worldPos, hexColor = 0xf4c453, count = 16, bigRing = false) {
    const ringGeo = new THREE.RingGeometry(0.18, bigRing ? 0.52 : 0.36, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: hexColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(worldPos.x, 0.06, worldPos.z);
    this.scene.add(ring);

    this._addAnimation({
      elapsed: 0,
      update: (t) => {
        const dur = bigRing ? 0.65 : 0.45;
        const p = Math.min(1, t / dur);
        const s = 1 + easeOutCubic(p) * (bigRing ? 5.6 : 3.6);
        ring.scale.set(s, s, 1);
        ringMat.opacity = (1 - p) * 0.85;
        return p >= 1;
      },
      cleanup: () => {
        this.scene.remove(ring);
        ringGeo.dispose();
        ringMat.dispose();
      },
    });

    // Sparkle cubes
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    const sparks = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? hexColor : 0xffffff,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(sparkGeo, mat);
      m.position.set(worldPos.x, 0.3, worldPos.z);
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 3.4;
      const vy = 2.5 + Math.random() * 3.2;
      this.scene.add(m);
      sparks.push({ m, mat, vx: Math.cos(ang) * spd, vy, vz: Math.sin(ang) * spd });
    }

    this._addAnimation({
      elapsed: 0,
      update: (t, dt) => {
        const dur = 0.58;
        const p = Math.min(1, t / dur);
        for (const s of sparks) {
          s.vy -= 11.5 * dt;
          s.m.position.x += s.vx * dt;
          s.m.position.y = Math.max(0.08, s.m.position.y + s.vy * dt);
          s.m.position.z += s.vz * dt;
          s.m.rotation.x += 9 * dt;
          s.m.rotation.y += 7 * dt;
          s.mat.opacity = 1 - p;
          const sc = 1 - p * 0.65;
          s.m.scale.setScalar(sc);
        }
        return p >= 1;
      },
      cleanup: () => {
        for (const s of sparks) {
          this.scene.remove(s.m);
          s.mat.dispose();
        }
        sparkGeo.dispose();
      },
    });
  }

  // ==================== 1. 3D PHYSICS DICE ROLL ====================
  animateDiceRoll(rolledFaces, colorObj, onBounce = null, onLand = null) {
    if (!this.ready || !rolledFaces?.length) {
      if (onLand) onLand();
      return Promise.resolve();
    }

    const rollBtnEl = document.getElementById('btn-roll-dice');
    const trayEl = document.getElementById('rolled-dice-area');
    const origin = this.elementToTable(rollBtnEl, 0.72, 0.85);
    const trayTarget = this.elementToTable(trayEl, 0.42, 0.85);
    const center = this.elementToTable(document.getElementById('casinos-grid'), 0.4, 0.46);

    const n = rolledFaces.length;
    const cols = Math.min(n, 4);
    const rows = Math.ceil(n / cols);
    const spacingX = 1.48;
    const spacingZ = 1.42;

    let bouncedSoundPlayed = false;
    let landedCount = 0;
    let landTriggered = false;

    return new Promise((resolve) => {
      let finishedCount = 0;

      rolledFaces.forEach((face, idx) => {
        const mats = this._cloneDieMaterials(colorObj);
        const mesh = new THREE.Mesh(this.dieGeo, mats);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const rowCols = r === rows - 1 ? n - r * cols : cols;

        const landX = center.x + (c - (rowCols - 1) / 2) * spacingX + (Math.random() - 0.5) * 0.25;
        const landZ = center.z + (r - (rows - 1) / 2) * spacingZ + (Math.random() - 0.5) * 0.25;

        const startX = origin.x + (Math.random() - 0.5) * 1.1;
        const startZ = origin.z + (Math.random() - 0.5) * 0.7;
        const delay = idx * 0.042;

        const finalYaw = (Math.random() - 0.5) * 0.45;
        const targetQ = this._getFaceQuaternion(face, finalYaw);

        const spinEuler = new THREE.Euler(
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2
        );
        const spinVel = new THREE.Vector3(
          (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 6),
          (Math.random() > 0.5 ? 1 : -1) * (7 + Math.random() * 5),
          (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 6)
        );
        const curQ = new THREE.Quaternion().setFromEuler(spinEuler);

        mesh.position.set(startX, 3.8, startZ);
        mesh.quaternion.copy(curQ);
        mesh.visible = false;
        this.scene.add(mesh);

        const flightDur = 0.72;
        const holdDur = 0.48;
        const exitDur = 0.34;
        const totalDur = delay + flightDur + holdDur + exitDur;
        let thisLanded = false;

        this._addAnimation({
          elapsed: 0,
          update: (t, dt) => {
            if (t < delay) return false;
            mesh.visible = true;
            const localT = t - delay;

            if (localT <= flightDur) {
              const p = localT / flightDur;
              const easedXZ = easeOutCubic(p);
              mesh.position.x = THREE.MathUtils.lerp(startX, landX, easedXZ);
              mesh.position.z = THREE.MathUtils.lerp(startZ, landZ, easedXZ);

              let yOff = 0;
              if (p < 0.46) {
                const bp = p / 0.46;
                yOff = (1 - bp) * 3.4 + Math.sin(bp * Math.PI) * 1.9;
              } else if (p < 0.76) {
                if (!bouncedSoundPlayed) {
                  bouncedSoundPlayed = true;
                  if (onBounce) onBounce();
                }
                const bp = (p - 0.46) / 0.3;
                yOff = Math.sin(bp * Math.PI) * 1.15;
              } else {
                const bp = (p - 0.76) / 0.24;
                yOff = Math.sin(bp * Math.PI) * 0.32;
              }
              mesh.position.y = 0.48 + yOff;

              if (p < 0.62) {
                const damp = 1 - p * 0.55;
                const dQ = new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(spinVel.x * dt * damp, spinVel.y * dt * damp, spinVel.z * dt * damp)
                );
                mesh.quaternion.premultiply(dQ);
              } else {
                const lockP = (p - 0.62) / 0.38;
                mesh.quaternion.slerp(targetQ, Math.min(1, lockP * 0.42 + 0.14));
              }
            } else if (localT <= flightDur + holdDur) {
              mesh.position.set(landX, 0.48, landZ);
              mesh.quaternion.copy(targetQ);
              if (!thisLanded) {
                thisLanded = true;
                landedCount++;
                if (landedCount >= n && !landTriggered) {
                  landTriggered = true;
                  if (onLand) onLand();
                }
              }
            } else {
              const ep = Math.min(1, (localT - flightDur - holdDur) / exitDur);
              const e = easeInOutQuad(ep);
              mesh.position.x = THREE.MathUtils.lerp(landX, trayTarget.x, e);
              mesh.position.z = THREE.MathUtils.lerp(landZ, trayTarget.z, e);
              mesh.position.y = 0.48 + Math.sin(ep * Math.PI) * 0.8;
              mesh.scale.setScalar(1 - e * 0.42);
              for (const m of mats) m.opacity = 1 - ep;
            }

            return t >= totalDur;
          },
          cleanup: () => {
            this._disposeMesh(mesh);
            finishedCount++;
            if (finishedCount >= n) {
              if (!landTriggered) {
                landTriggered = true;
                if (onLand) onLand();
              }
              resolve();
            }
          },
        });
      });
    });
  }

  // ==================== 2. 3D DICE TOSS ONTO CASINO MAT ====================
  animatePlaceDice(casinoId, count, colorObj, createdTie = false, onLand = null) {
    if (!this.ready || count <= 0) {
      if (onLand) onLand();
      return Promise.resolve();
    }

    const fromEl = document.getElementById('rolled-dice-area') || document.getElementById('dice-tray');
    const toEl = document.querySelector(`.casino-mat[data-casino-id="${casinoId}"]`);
    const origin = this.elementToTable(fromEl, 0.4, 0.85);
    const dest = this.elementToTable(toEl, 0.4, 0.4);

    let burstSpawned = false;
    let landedCount = 0;
    let landTriggered = false;

    return new Promise((resolve) => {
      let finishedCount = 0;

      for (let i = 0; i < count; i++) {
        const mats = this._cloneDieMaterials(colorObj);
        const mesh = new THREE.Mesh(this.dieGeo, mats);
        mesh.castShadow = true;
        mesh.scale.setScalar(0.84);

        const delay = i * 0.065;
        const sx = origin.x + (i - (count - 1) / 2) * 0.85;
        const sz = origin.z;
        const dx = dest.x + (i - (count - 1) / 2) * 0.65;
        const dz = dest.z + 0.35 + (Math.random() - 0.5) * 0.3;

        const targetQ = this._getFaceQuaternion(casinoId, (Math.random() - 0.5) * 0.35);
        mesh.position.set(sx, 0.6, sz);
        mesh.visible = false;
        this.scene.add(mesh);

        const flyDur = 0.48;
        const fadeDur = 0.24;
        let thisLanded = false;

        this._addAnimation({
          elapsed: 0,
          update: (t, dt) => {
            if (t < delay) return false;
            mesh.visible = true;
            const lt = t - delay;

            if (lt <= flyDur) {
              const p = lt / flyDur;
              const e = easeInOutQuad(p);
              mesh.position.x = THREE.MathUtils.lerp(sx, dx, e);
              mesh.position.z = THREE.MathUtils.lerp(sz, dz, e);
              mesh.position.y = 0.45 + Math.sin(p * Math.PI) * 3.8;
              if (p < 0.72) {
                mesh.rotation.x += 13 * dt;
                mesh.rotation.y += 9 * dt;
              } else {
                mesh.quaternion.slerp(targetQ, 0.38);
              }
            } else {
              if (!burstSpawned) {
                burstSpawned = true;
                this._spawnBurst(
                  new THREE.Vector3(dest.x, 0, dest.z),
                  createdTie ? 0xff3b6b : 0xf4c453,
                  createdTie ? 24 : 14,
                  createdTie
                );
              }
              if (!thisLanded) {
                thisLanded = true;
                landedCount++;
                if (landedCount >= count && !landTriggered) {
                  landTriggered = true;
                  if (onLand) onLand();
                }
              }
              const fp = Math.min(1, (lt - flyDur) / fadeDur);
              mesh.position.set(dx, 0.42 + Math.sin(fp * Math.PI) * 0.2, dz);
              mesh.quaternion.copy(targetQ);
              mesh.scale.setScalar(0.84 * (1 - fp * 0.25));
              for (const m of mats) m.opacity = 1 - fp;
            }

            return lt >= flyDur + fadeDur;
          },
          cleanup: () => {
            this._disposeMesh(mesh);
            finishedCount++;
            if (finishedCount >= count) {
              if (!landTriggered) {
                landTriggered = true;
                if (onLand) onLand();
              }
              resolve();
            }
          },
        });
      }
    });
  }

  // ==================== 3. 3D BANKNOTE DEALING ONTO EACH CASINO BOARD ====================
  animateDealBanknotes(casinos, onCardFlick = null, onBillLand = null) {
    if (!this.ready || !casinos?.length) {
      if (onBillLand) {
        for (const c of casinos || []) {
          c.bills.forEach((_, idx) => onBillLand(c.id, idx));
        }
      }
      return Promise.resolve();
    }

    const deckEl = document.querySelector('.deck-stack-visual');
    const shoeOrigin = deckEl
      ? this.elementToTable(deckEl, 0.14, 0.14)
      : this.screenToTable(window.innerWidth * 0.4, 24);

    const dealQueue = [];
    for (const casino of casinos) {
      casino.bills.forEach((amount, billIdx) => {
        dealQueue.push({ casinoId: casino.id, billIdx, amount, billCount: casino.bills.length });
      });
    }
    if (dealQueue.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let finished = 0;

      dealQueue.forEach((item, dealIndex) => {
        const billSlotEl = document.querySelector(
          `.phys-banknote[data-casino="${item.casinoId}"][data-bill-idx="${item.billIdx}"]`
        );
        const matEl = document.querySelector(`.casino-mat[data-casino-id="${item.casinoId}"]`);
        const dest = billSlotEl
          ? this.elementToTable(billSlotEl, 0.4, 0.35)
          : this.elementToTable(matEl, 0.4, 0.4);

        const mat = this._getBillMaterial(item.amount);
        const mesh = new THREE.Mesh(this.billGeo, mat);
        mesh.castShadow = true;
        mesh.scale.setScalar(0.92);

        const delay = dealIndex * 0.11;
        const flyDur = 0.48;
        const settleDur = 0.16;
        let flickPlayed = false;
        let landedFired = false;

        mesh.position.set(shoeOrigin.x, 1.1, shoeOrigin.z);
        mesh.rotation.set(-Math.PI / 2, 0, 0);
        mesh.visible = false;
        this.scene.add(mesh);

        this._addAnimation({
          elapsed: 0,
          update: (t) => {
            if (t < delay) return false;
            mesh.visible = true;
            if (!flickPlayed) {
              flickPlayed = true;
              if (onCardFlick) onCardFlick();
            }
            const lt = t - delay;

            if (lt <= flyDur) {
              const p = lt / flyDur;
              const e = easeOutCubic(p);
              mesh.position.x = THREE.MathUtils.lerp(shoeOrigin.x, dest.x, e);
              mesh.position.z = THREE.MathUtils.lerp(shoeOrigin.z, dest.z, e);
              mesh.position.y = 0.18 + Math.sin(p * Math.PI) * 3.1 + (1 - p) * 0.85;
              // Crisp dealer card flip landing flat onto the casino board top bay
              mesh.rotation.x = -Math.PI / 2 + (1 - e) * Math.PI * 1.25;
              mesh.rotation.z = (1 - e) * 0.55;
            } else {
              if (!landedFired) {
                landedFired = true;
                if (onBillLand) onBillLand(item.casinoId, item.billIdx);
                this._spawnBurst(
                  new THREE.Vector3(dest.x, 0, dest.z),
                  item.amount >= 70000 ? 0xfde047 : 0x6ee7b7,
                  6,
                  false
                );
              }
              const sp = Math.min(1, (lt - flyDur) / settleDur);
              mesh.position.set(dest.x, 0.1, dest.z);
              mesh.rotation.set(-Math.PI / 2, 0, 0);
              mat.opacity = 1 - sp;
            }
            return lt >= flyDur + settleDur;
          },
          cleanup: () => {
            this._disposeMesh(mesh);
            if (!landedFired) {
              landedFired = true;
              if (onBillLand) onBillLand(item.casinoId, item.billIdx);
            }
            finished++;
            if (finished >= dealQueue.length) resolve();
          },
        });
      });
    });
  }

  // ==================== 4. 3D ROUND PAYOUT & COIN FOUNTAIN ====================
  animateRoundPayout(summary) {
    if (!this.ready || !summary?.results) return Promise.resolve();

    const scoreboardEl = document.getElementById('scoreboard-list');
    const fallbackVault = this.elementToTable(scoreboardEl, 0.86, 0.25);

    const wonBills = [];
    for (const res of summary.results) {
      const matEl = document.querySelector(`.casino-mat[data-casino-id="${res.casinoId}"]`);
      res.payouts.forEach((pay, bIdx) => {
        if (!pay.winnerId) return;
        const billEl = document.querySelector(
          `.phys-banknote[data-casino="${res.casinoId}"][data-bill-idx="${bIdx}"]`
        );
        const start = billEl
          ? this.elementToTable(billEl, 0.4, 0.35)
          : this.elementToTable(matEl, 0.4, 0.4);
        const winnerRowEl = document.querySelector(`.score-row[data-player-id="${pay.winnerId}"]`);
        const targetPos = winnerRowEl
          ? this.elementToTable(winnerRowEl, 0.86, 0.25)
          : fallbackVault;
        wonBills.push({ start, targetPos, bill: pay.bill });
      });
    }
    if (wonBills.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let finished = 0;
      wonBills.forEach(({ start, targetPos, bill }, idx) => {
        const mat = this._getBillMaterial(bill);
        const mesh = new THREE.Mesh(this.billGeo, mat);
        mesh.castShadow = true;

        const delay = idx * 0.095;
        const flyDur = 0.72;
        mesh.position.set(start.x, 0.35, start.z);
        mesh.rotation.set(-Math.PI / 2, 0, 0);
        mesh.visible = false;
        this.scene.add(mesh);

        this._addAnimation({
          elapsed: 0,
          update: (t) => {
            if (t < delay) return false;
            mesh.visible = true;
            const lt = t - delay;
            const p = Math.min(1, lt / flyDur);
            const e = easeInOutQuad(p);
            mesh.position.x = THREE.MathUtils.lerp(start.x, targetPos.x, e);
            mesh.position.z = THREE.MathUtils.lerp(start.z, targetPos.z, e);
            mesh.position.y = 0.35 + Math.sin(p * Math.PI) * 4.4;
            mesh.rotation.x = -Math.PI / 2 + Math.sin(p * Math.PI * 2) * 0.9;
            mesh.rotation.y = p * Math.PI * 2;
            mesh.scale.setScalar(1 - p * 0.35);
            if (p > 0.72) mat.opacity = 1 - (p - 0.72) / 0.28;
            return p >= 1;
          },
          cleanup: () => {
            this._disposeMesh(mesh);
            finished++;
            if (finished >= wonBills.length) resolve();
          },
        });

        this._spawnCoinBurst(start, 4, delay);
      });
    });
  }

  _spawnCoinBurst(origin, count = 6, baseDelay = 0) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.coinGeo, this.coinMaterials);
      mesh.castShadow = true;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.5;
      let vy = 5.2 + Math.random() * 3.0;
      const vx = Math.cos(ang) * spd;
      const vz = Math.sin(ang) * spd;
      const delay = baseDelay + i * 0.03;

      mesh.position.set(origin.x, 0.4, origin.z);
      mesh.visible = false;
      this.scene.add(mesh);

      this._addAnimation({
        elapsed: 0,
        update: (t, dt) => {
          if (t < delay) return false;
          mesh.visible = true;
          const lt = t - delay;
          vy -= 14 * dt;
          mesh.position.x += vx * dt;
          mesh.position.z += vz * dt;
          mesh.position.y += vy * dt;
          if (mesh.position.y < 0.08) {
            mesh.position.y = 0.08;
            vy = Math.abs(vy) * 0.42;
          }
          mesh.rotation.x += 10 * dt;
          mesh.rotation.z += 7 * dt;
          if (lt > 0.78) {
            mesh.scale.setScalar(Math.max(0.01, 1 - (lt - 0.78) / 0.25));
          }
          return lt >= 1.03;
        },
        cleanup: () => this.scene.remove(mesh),
      });
    }
  }

  // ==================== 5. 3D VICTORY JACKPOT SHOWER ====================
  animateVictoryShower() {
    if (!this.ready) return;
    const bills = [90000, 80000, 70000, 50000];

    for (let i = 0; i < 36; i++) {
      const isBill = i % 3 === 0;
      const mat = isBill ? this._getBillMaterial(bills[i % bills.length]) : null;
      const mesh = isBill
        ? new THREE.Mesh(this.billGeo, mat)
        : new THREE.Mesh(this.coinGeo, this.coinMaterials);
      if (isBill) mesh.scale.setScalar(0.68);
      mesh.castShadow = true;

      const x = (Math.random() - 0.5) * 14;
      const z = (Math.random() - 0.5) * 7;
      const delay = Math.random() * 0.9;
      let y = 10.5 + Math.random() * 4;
      const fallSpd = isBill ? 3.2 + Math.random() * 1.4 : 6.2 + Math.random() * 2.5;
      const driftX = (Math.random() - 0.5) * 1.6;
      const rotX = (Math.random() - 0.5) * 8;
      const rotY = (Math.random() - 0.5) * 8;

      mesh.position.set(x, y, z);
      mesh.visible = false;
      this.scene.add(mesh);

      this._addAnimation({
        elapsed: 0,
        update: (t, dt) => {
          if (t < delay) return false;
          mesh.visible = true;
          const lt = t - delay;
          y -= fallSpd * dt;
          mesh.position.y = Math.max(0.12, y);
          mesh.position.x += Math.sin(lt * 4 + i) * driftX * dt;
          mesh.rotation.x += rotX * dt;
          mesh.rotation.y += rotY * dt;

          if (lt > 2.2) {
            const fp = Math.min(1, (lt - 2.2) / 0.5);
            mesh.scale.setScalar((isBill ? 0.68 : 1) * (1 - fp));
          }
          return lt >= 2.7;
        },
        cleanup: () => {
          if (isBill) this._disposeMesh(mesh);
          else this.scene.remove(mesh);
        },
      });
    }
  }
}
