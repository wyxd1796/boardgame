// 윷놀이 한마당 — Three.js 3D Wooden Yut Sticks & Traditional Courtyard FX Engine
import * as THREE from '../vendor/three.module.min.js';

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Procedural pale carved birch wood texture for the FLAT side (배) of a Yut stick
function createFlatWoodTexture(isBackdo = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Warm pale pine/birch wood base
  const grad = ctx.createLinearGradient(0, 0, 160, 0);
  grad.addColorStop(0, '#dfc08d');
  grad.addColorStop(0.5, '#f4dfb6');
  grad.addColorStop(1, '#d7b47c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 160, 512);

  // Subtle vertical wood grain streaks
  ctx.strokeStyle = 'rgba(139, 90, 43, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    const x = 10 + (i * 140) / 18;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (i % 2 ? 6 : -6), 170, x - (i % 2 ? 5 : -5), 340, x, 512);
    ctx.stroke();
  }

  // Carved traditional markings
  if (isBackdo) {
    // Bold vermilion red 빽도 stamp!
    ctx.strokeStyle = '#c9382b';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (const cy of [110, 402]) {
      ctx.beginPath();
      ctx.moveTo(52, cy - 24);
      ctx.lineTo(108, cy + 24);
      ctx.moveTo(108, cy - 24);
      ctx.lineTo(52, cy + 24);
      ctx.stroke();
    }
    // Red circular seal with '빽'
    ctx.beginPath();
    ctx.arc(80, 256, 46, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(201, 56, 43, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#c9382b';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#b5281c';
    ctx.font = '900 54px "Noto Sans KR", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('빽', 80, 258);
  } else {
    // Classic burned-ink carved X X X markings
    ctx.strokeStyle = '#4a2e16';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (const cy of [120, 256, 392]) {
      ctx.beginPath();
      ctx.moveTo(54, cy - 22);
      ctx.lineTo(106, cy + 22);
      ctx.moveTo(106, cy - 22);
      ctx.lineTo(54, cy + 22);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Procedural roasted chestnut/oak bark texture for the ROUNDED back (등) of a Yut stick
function createBarkWoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#4a2b14');
  grad.addColorStop(0.35, '#6e4322');
  grad.addColorStop(0.65, '#7c4c27');
  grad.addColorStop(1, '#442611');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  // Dark organic wood bark grooves
  for (let i = 0; i < 30; i++) {
    const x = (i * 256) / 30;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(30, 14, 4, 0.34)' : 'rgba(180, 130, 75, 0.14)';
    ctx.lineWidth = 2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 8, 160, x - 8, 350, x + 2, 512);
    ctx.stroke();
  }

  // Subtle decorative traditional twine bands near ends
  ctx.fillStyle = 'rgba(220, 180, 110, 0.25)';
  ctx.fillRect(0, 56, 256, 8);
  ctx.fillRect(0, 448, 256, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Procedural Excel spreadsheet flat side (배) texture
function createExcelFlatTexture(isBackdo = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Crisp spreadsheet white cell background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 160, 512);

  // Subtle Excel cell gridlines
  ctx.strokeStyle = '#d4d4d4';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(160, y);
    ctx.stroke();
  }
  for (let x = 0; x <= 160; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }

  // Green Excel outer border
  ctx.strokeStyle = '#217346';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 152, 504);

  if (isBackdo) {
    ctx.strokeStyle = '#c00000';
    ctx.lineWidth = 9;
    ctx.lineCap = 'square';
    for (const cy of [110, 402]) {
      ctx.beginPath();
      ctx.moveTo(52, cy - 22);
      ctx.lineTo(108, cy + 22);
      ctx.moveTo(108, cy - 22);
      ctx.lineTo(52, cy + 22);
      ctx.stroke();
    }
    ctx.fillStyle = '#fce8e6';
    ctx.fillRect(28, 210, 104, 92);
    ctx.strokeStyle = '#c00000';
    ctx.lineWidth = 6;
    ctx.strokeRect(28, 210, 104, 92);
    ctx.fillStyle = '#c00000';
    ctx.font = '900 50px "Malgun Gothic", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('빽', 80, 258);
  } else {
    ctx.strokeStyle = '#217346';
    ctx.lineWidth = 8;
    ctx.lineCap = 'square';
    for (const cy of [120, 256, 392]) {
      ctx.beginPath();
      ctx.moveTo(54, cy - 20);
      ctx.lineTo(106, cy + 20);
      ctx.moveTo(106, cy - 20);
      ctx.lineTo(54, cy + 20);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Procedural Excel green rounded back (등) texture
function createExcelBarkTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#185c37');
  grad.addColorStop(0.5, '#217346');
  grad.addColorStop(1, '#144d2e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle white spreadsheet gridlines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y <= 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x <= 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }

  // Light green header bands near ends
  ctx.fillStyle = 'rgba(198, 239, 206, 0.35)';
  ctx.fillRect(0, 56, 256, 10);
  ctx.fillRect(0, 446, 256, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class Yut3DStage {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ready = false;
    this.theme = 'hanji';
    this.animations = [];
    this.rafId = null;
    this.lastTime = 0;
    this._lastW = 0;
    this._lastH = 0;

    this.raycaster = new THREE.Raycaster();
    this.matPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    try {
      this._initScene();
      this.ready = true;
    } catch (err) {
      console.warn('WebGL 3D stage unavailable:', err);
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
    this.renderer.setSize(600, 600, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 100);
    this.camera.position.set(0, 17.0, 4.8);
    this.camera.lookAt(0, 0, 0);

    // Warm sunlit Korean courtyard lighting
    this.hemiLight = new THREE.HemisphereLight(0xfff7e4, 0x8f6b3e, 1.5);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.position.set(6, 18, 7);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.left = -12;
    this.sunLight.shadow.camera.right = 12;
    this.sunLight.shadow.camera.top = 12;
    this.sunLight.shadow.camera.bottom = -12;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0xf6c97a, 0.9);
    this.fillLight.position.set(-8, 10, -4);
    this.scene.add(this.fillLight);

    // Shadow catcher plane on the straw mat (y = 0)
    this.shadowMat = new THREE.ShadowMaterial({ opacity: 0.28 });
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      this.shadowMat
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.receiveShadow = true;
    this.scene.add(shadowPlane);

    // Shared Yut stick textures & geometries
    this.flatNormalTex = createFlatWoodTexture(false);
    this.flatBackdoTex = createFlatWoodTexture(true);
    this.barkTex = createBarkWoodTexture();
    this.excelFlatNormalTex = createExcelFlatTexture(false);
    this.excelFlatBackdoTex = createExcelFlatTexture(true);
    this.excelBarkTex = createExcelBarkTexture();

    this.stickRadius = 0.32;
    this.stickLen = 2.85;

    // Single watertight half-cylindrical wooden stick body via ExtrudeGeometry
    // Flat top at y = 0, rounded bark underside curving down to y = -stickRadius
    const halfShape = new THREE.Shape();
    halfShape.moveTo(-this.stickRadius, 0);
    halfShape.absarc(0, 0, this.stickRadius, Math.PI, Math.PI * 2, false);
    halfShape.lineTo(-this.stickRadius, 0);

    this.bodyGeo = new THREE.ExtrudeGeometry(halfShape, {
      depth: this.stickLen,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 20,
    });
    this.bodyGeo.translate(0, 0, -this.stickLen / 2);

    // Flat carved birch face seated flush on the +Y flat cut
    this.flatGeo = new THREE.PlaneGeometry(this.stickRadius * 1.94, this.stickLen * 0.98);
    this.flatGeo.rotateX(-Math.PI / 2); // Faces +Y (straight UP when rz = 0!)
    this.flatGeo.translate(0, 0.036, 0);

    window.addEventListener('resize', () => this._onResize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas) {
      this._ro = new ResizeObserver(() => this._onResize());
      this._ro.observe(this.canvas);
    }
  }

  _syncSize() {
    if (!this.ready || !this.canvas) return false;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 10 || h < 10) return false;
    if (w !== this._lastW || h !== this._lastH) {
      this._lastW = w;
      this._lastH = h;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    }
    return true;
  }

  _onResize() {
    if (!this._syncSize()) return;
    this.renderer.render(this.scene, this.camera);
  }

  screenToMat(screenX, screenY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return new THREE.Vector3(0, 0, 0);
    const ndcX = ((screenX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((screenY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const out = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.matPlane, out);
    return out;
  }

  elementToMat(el) {
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return this.screenToMat(r.left + r.width / 2, r.top + r.height / 2);
      }
    }
    return new THREE.Vector3(0, 0, 0);
  }

  setTheme(theme) {
    this.theme = theme === 'dark' || theme === 'excel' ? theme : 'hanji';
    if (!this.ready) return;

    if (this.theme === 'dark') {
      this.hemiLight.color.setHex(0xe2ebff);
      this.hemiLight.groundColor.setHex(0x283247);
      this.hemiLight.intensity = 1.7;
      this.sunLight.color.setHex(0xfff4dd);
      this.sunLight.intensity = 2.4;
      this.fillLight.color.setHex(0xf5b041);
      this.fillLight.intensity = 1.15;
      this.shadowMat.opacity = 0.44;
    } else if (this.theme === 'excel') {
      this.hemiLight.color.setHex(0xffffff);
      this.hemiLight.groundColor.setHex(0xd0d7de);
      this.hemiLight.intensity = 1.65;
      this.sunLight.color.setHex(0xffffff);
      this.sunLight.intensity = 2.05;
      this.fillLight.color.setHex(0xe6f4ea);
      this.fillLight.intensity = 0.85;
      this.shadowMat.opacity = 0.2;
    } else {
      this.hemiLight.color.setHex(0xfff7e4);
      this.hemiLight.groundColor.setHex(0x8f6b3e);
      this.hemiLight.intensity = 1.5;
      this.sunLight.color.setHex(0xfff1d6);
      this.sunLight.intensity = 2.2;
      this.fillLight.color.setHex(0xf6c97a);
      this.fillLight.intensity = 0.9;
      this.shadowMat.opacity = 0.28;
    }
  }

  _createYutStickGroup(isBackdo = false) {
    const group = new THREE.Group();
    const isExcel = this.theme === 'excel';

    const flatMat = new THREE.MeshStandardMaterial({
      map: isExcel
        ? isBackdo
          ? this.excelFlatBackdoTex
          : this.excelFlatNormalTex
        : isBackdo
          ? this.flatBackdoTex
          : this.flatNormalTex,
      roughness: isExcel ? 0.32 : 0.42,
      metalness: isExcel ? 0.02 : 0.04,
      transparent: true,
      opacity: 1,
    });
    const barkMat = new THREE.MeshStandardMaterial({
      color: isExcel ? 0xffffff : 0x6b3f1e,
      map: isExcel ? this.excelBarkTex : this.barkTex,
      roughness: isExcel ? 0.45 : 0.72,
      metalness: 0.04,
      transparent: true,
      opacity: 1,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: isExcel ? 0xd3f0e0 : 0xd4ad72,
      roughness: isExcel ? 0.4 : 0.56,
      transparent: true,
      opacity: 1,
    });

    // ExtrudeGeometry uses material index 0 for front/back endcaps and index 1 for side/curved wall
    const bodyMesh = new THREE.Mesh(this.bodyGeo, [capMat, barkMat]);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;

    const flatMesh = new THREE.Mesh(this.flatGeo, flatMat);
    flatMesh.castShadow = true;
    flatMesh.receiveShadow = true;

    group.add(bodyMesh, flatMesh);
    group.userData.mats = [flatMat, barkMat, capMat];
    return group;
  }

  _clearTag(tag) {
    for (let i = this.animations.length - 1; i >= 0; i--) {
      if (this.animations[i].tag === tag) {
        if (this.animations[i].cleanup) this.animations[i].cleanup();
        this.animations.splice(i, 1);
      }
    }
  }

  _disposeStick(group) {
    this.scene.remove(group);
    (group.userData.mats || []).forEach((m) => m.dispose());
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

  _spawnRingBurst(worldPos, hexColor = 0xd99318, count = 16, big = false) {
    const ringGeo = new THREE.RingGeometry(0.22, big ? 0.6 : 0.38, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: hexColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(worldPos.x, 0.08, worldPos.z);
    this.scene.add(ring);

    this._addAnimation({
      elapsed: 0,
      update: (t) => {
        const dur = big ? 0.68 : 0.48;
        const p = Math.min(1, t / dur);
        const s = 1 + easeOutCubic(p) * (big ? 6.2 : 3.8);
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

    const sparkGeo = new THREE.OctahedronGeometry(0.12, 0);
    const sparks = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? hexColor : 0xfff5d6,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(sparkGeo, mat);
      m.position.set(worldPos.x, 0.35, worldPos.z);
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.35;
      const spd = 2.0 + Math.random() * 3.4;
      const vy = 2.8 + Math.random() * 3.2;
      this.scene.add(m);
      sparks.push({ m, mat, vx: Math.cos(ang) * spd, vy, vz: Math.sin(ang) * spd });
    }

    this._addAnimation({
      elapsed: 0,
      update: (t, dt) => {
        const dur = 0.6;
        const p = Math.min(1, t / dur);
        for (const s of sparks) {
          s.vy -= 12 * dt;
          s.m.position.x += s.vx * dt;
          s.m.position.y = Math.max(0.08, s.m.position.y + s.vy * dt);
          s.m.position.z += s.vz * dt;
          s.m.rotation.x += 8 * dt;
          s.m.rotation.y += 6 * dt;
          s.mat.opacity = 1 - p;
          s.m.scale.setScalar(1 - p * 0.6);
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

  // ==================== 1. 3D WOODEN YUT STICKS TOSS ====================
  // sticks: [bool, bool, bool, bool] where true = flat side (배) UP, index 3 = 빽도 stick!
  // onLand fires the exact moment all 4 sticks finish bouncing & settle on the mat.
  animateThrowYut(sticks, resultId, onClack = null, onLand = null) {
    if (!this.ready || !sticks || sticks.length !== 4) {
      if (onLand) onLand();
      return Promise.resolve();
    }
    this._syncSize();
    // Clear any lingering sticks from a previous rapid throw so throws stay crisp
    this._clearTag('yut_throw');

    // Canvas is anchored directly to #yut-board-wrap, so (0, 0, 0) is ALWAYS exact board center regardless of scroll!
    const center = new THREE.Vector3(0, 0, 0);
    const origin = new THREE.Vector3(0, 0, 3.4);

    const isNak = resultId === 'nak';
    const isBig = resultId === 'yut' || resultId === 'mo';
    let clackPlayed = false;
    let burstPlayed = false;
    let landedCount = 0;
    let landTriggered = false;

    return new Promise((resolve) => {
      let finishedCount = 0;

      for (let i = 0; i < 4; i++) {
        const isBackdoStick = i === 3;
        const flatUp = Boolean(sticks[i]);
        const stick = this._createYutStickGroup(isBackdoStick);

        // Spread landing spots neatly across center of board (or fling stick #3 past board rim for NAK!)
        const isRogueNak = isNak && i === 3;
        const landX = isRogueNak
          ? 3.85
          : (i - 1.5) * 1.08 + (Math.random() - 0.5) * 0.24;
        const landZ = isRogueNak
          ? -1.35
          : (Math.random() - 0.5) * 0.85;

        const startX = origin.x + (i - 1.5) * 0.32;
        const startZ = origin.z;
        const delay = i * 0.032;

        // Exact target orientation: flatUp -> rz = 0 (flat birch side facing +Y); roundUp -> rz = Math.PI (curved bark facing +Y)
        const restingY = flatUp ? this.stickRadius : 0.06;
        const yaw = (Math.random() - 0.5) * 0.55 + (isRogueNak ? 1.1 : 0);
        const rollZ = flatUp ? 0 : Math.PI;
        const targetQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, rollZ, 'YXZ'));

        const spinVel = new THREE.Vector3(
          (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * 5),
          (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 4),
          (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 6)
        );

        stick.position.set(startX, 1.2, startZ);
        stick.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        stick.visible = false;
        this.scene.add(stick);

        const flightDur = isRogueNak ? 0.92 : 0.78;
        const holdDur = 0.75;
        const fadeDur = 0.34;
        const totalDur = delay + flightDur + holdDur + fadeDur;
        let thisLanded = false;

        this._addAnimation({
          tag: 'yut_throw',
          elapsed: 0,
          update: (t, dt) => {
            if (t < delay) return false;
            stick.visible = true;
            const lt = t - delay;

            if (lt <= flightDur) {
              const p = lt / flightDur;
              const e = easeOutCubic(p);
              stick.position.x = THREE.MathUtils.lerp(startX, landX, e);
              stick.position.z = THREE.MathUtils.lerp(startZ, landZ, e);

              // High traditional toss arc + 2 wooden mat bounces!
              let yOff = 0;
              if (p < 0.52) {
                const bp = p / 0.52;
                yOff = Math.sin(bp * Math.PI) * (isRogueNak ? 4.8 : 4.2);
              } else if (p < 0.8) {
                if (!clackPlayed) {
                  clackPlayed = true;
                  if (onClack) onClack();
                }
                const bp = (p - 0.52) / 0.28;
                yOff = Math.sin(bp * Math.PI) * (isRogueNak ? 2.0 : 1.15);
              } else {
                const bp = (p - 0.8) / 0.2;
                yOff = Math.sin(bp * Math.PI) * 0.28;
              }
              stick.position.y = restingY + yOff;

              if (p < 0.62) {
                const damp = 1 - p * 0.45;
                const dQ = new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(spinVel.x * dt * damp, spinVel.y * dt * damp, spinVel.z * dt * damp)
                );
                stick.quaternion.premultiply(dQ);
              } else {
                const lockP = (p - 0.62) / 0.38;
                stick.quaternion.slerp(targetQ, Math.min(1, lockP * 0.45 + 0.16));
              }
            } else if (lt <= flightDur + holdDur) {
              stick.position.set(landX, restingY, landZ);
              stick.quaternion.copy(targetQ);
              if (!thisLanded) {
                thisLanded = true;
                landedCount++;
                if (landedCount >= 4 && !landTriggered) {
                  landTriggered = true;
                  if (onLand) onLand();
                }
              }
              if (!burstPlayed && i === 1) {
                burstPlayed = true;
                if (isBig) {
                  this._spawnRingBurst(center, resultId === 'mo' ? 0xc9382b : 0xd99318, 24, true);
                } else if (isNak) {
                  this._spawnRingBurst(new THREE.Vector3(3.6, 0, -1.2), 0x64748b, 14, false);
                }
              }
            } else {
              const fp = Math.min(1, (lt - flightDur - holdDur) / fadeDur);
              const e = easeInOutQuad(fp);
              stick.position.y = restingY + e * 0.5;
              stick.scale.setScalar(1 - e * 0.2);
              for (const m of stick.userData.mats) m.opacity = 1 - fp;
            }

            return t >= totalDur;
          },
          cleanup: () => {
            this._disposeStick(stick);
            finishedCount++;
            if (finishedCount >= 4) {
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

  // ==================== 2. CAPTURE / EVENT BURST ON BOARD NODE ====================
  animateNodeBurst(nodeEl, hexColor = 0xc9382b, big = true) {
    if (!this.ready || !nodeEl) return;
    this._syncSize();
    const pos = this.elementToMat(nodeEl);
    this._spawnRingBurst(pos, hexColor, big ? 22 : 14, big);
  }

  // ==================== 3. VICTORY BLOSSOM & GOLD HANJI CONFETTI ====================
  animateVictoryPetals() {
    if (!this.ready) return;
    this._syncSize();
    const palette =
      this.theme === 'excel'
        ? [0x217346, 0x107c41, 0x2b579a, 0xbf9000, 0xc6efce]
        : this.theme === 'dark'
          ? [0xef5350, 0xfbbf24, 0x60a5fa, 0x34d399, 0xfde68a]
          : [0xc9382b, 0xd99318, 0xf4a8b8, 0x1f5c99, 0xfff0c2];
    const petalGeo = new THREE.PlaneGeometry(0.45, 0.3);

    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(petalGeo, mat);
      const x = (Math.random() - 0.5) * 14;
      const z = (Math.random() - 0.5) * 8;
      let y = 10 + Math.random() * 5;
      const delay = Math.random() * 0.9;
      const fallSpd = 2.6 + Math.random() * 1.8;
      const sway = (Math.random() - 0.5) * 2.2;

      mesh.position.set(x, y, z);
      mesh.visible = false;
      this.scene.add(mesh);

      this._addAnimation({
        tag: 'yut_throw',
        elapsed: 0,
        update: (t, dt) => {
          if (t < delay) return false;
          mesh.visible = true;
          const lt = t - delay;
          y -= fallSpd * dt;
          mesh.position.y = Math.max(0.1, y);
          mesh.position.x += Math.sin(lt * 3.5 + i) * sway * dt;
          mesh.rotation.x += 4 * dt;
          mesh.rotation.y += 5 * dt;
          mesh.rotation.z += 3 * dt;
          if (lt > 2.3) mat.opacity = Math.max(0, 1 - (lt - 2.3) / 0.6);
          return lt >= 2.9;
        },
        cleanup: () => {
          this.scene.remove(mesh);
          mat.dispose();
        },
      });
    }
  }
}
