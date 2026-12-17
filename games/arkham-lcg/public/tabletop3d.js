// Real-Time 3D Physical Board Game Tabletop Engine (Three.js r170)
import * as THREE from '/vendor/three.module.min.js';
import {
  createLocationCardCanvas,
  createDeckCardCanvas,
  createEnemyCardCanvas,
  createChaosTokenCanvas,
  createFeltTableCanvas,
  createMahoganyWoodCanvas,
} from './cardArt.js';

const LOCATION_COORDS = {
  entrance: { x: -5.3, z: 1.0 },
  waiting_hall: { x: -1.2, z: 0.8 },
  substation: { x: 3.1, z: -1.65 },
  control_room: { x: 3.25, z: 2.35 },
};

const FACTION_HEX = {
  seeker: 0xe8a838,
  guardian: 0x4b8fe0,
  mystic: 0xa663eb,
  neutral: 0x9aaab8,
};

const CAMERA_PRESETS = {
  overview: { yaw: 0, pitch: 0.78, dist: 14.2, targetX: -0.2, targetZ: 0.55 },
  focus_map: { yaw: 0, pitch: 1.12, dist: 11.4, targetX: -0.6, targetZ: 0.7 },
  dramatic: { yaw: -0.28, pitch: 0.52, dist: 13.0, targetX: -0.2, targetZ: 0.4 },
};

const PORTRAIT_PRESETS = {
  overview: { yaw: 0, pitch: 1.05, dist: 20.6, targetX: -0.65, targetZ: 2.35 },
  focus_map: { yaw: 0, pitch: 1.2, dist: 16.8, targetX: -0.65, targetZ: 2.15 },
  dramatic: { yaw: -0.2, pitch: 0.72, dist: 18.8, targetX: -0.55, targetZ: 1.95 },
};

export class Tabletop3D {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.onSelect = callbacks.onSelect || (() => {});
    this.onHover = callbacks.onHover || (() => {});
    this.disposed = false;
    this.webglAvailable = true;

    this.interactables = []; // meshes with userData.interactive
    this.locationMeshes = new Map(); // nodeId -> { group, cardMesh, cluesGroup, revealed, lastKey }
    this.pawnMeshes = new Map(); // invId -> { group, targetPos, curPos }
    this.enemyMeshes = new Map(); // enemyInstanceId -> { group, mesh, lastKey }
    this.edgeObjects = [];
    this.doomTokenMeshes = [];
    this.activeAnimations = []; // { update(dt): boolean }
    this.chaosRevealObj = null;

    this.hoveredMesh = null;
    this.selectedNodeId = null;

    // Camera spherical orbit state (auto-detect portrait mobile framing)
    this.currentPresetName = 'overview';
    this.isPortrait = (this.container.clientWidth || window.innerWidth) < (this.container.clientHeight || window.innerHeight);
    const initialPreset = (this.isPortrait ? PORTRAIT_PRESETS : CAMERA_PRESETS).overview;
    this.camState = { ...initialPreset };
    this.camTarget = { ...initialPreset };

    try {
      this._initScene();
      this._buildTableEnvironment();
      this._buildStaticProps();
      this._bindEvents();
      this._animate();
    } catch (err) {
      console.warn('[Tabletop3D] WebGL initialization failed, falling back:', err);
      this.webglAvailable = false;
    }
  }

  _initScene() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060a0e);
    this.scene.fog = new THREE.FogExp2(0x070d12, 0.024);

    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 48 : 42, aspect, 0.2, 90);
    this._applyCamera();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);

    // Rich Lovecraftian Chiaroscuro Lighting
    const hemi = new THREE.HemisphereLight(0x88b4cc, 0x1a120a, 0.58);
    this.scene.add(hemi);

    // Overhead warm dining/parlor chandelier key light
    const keyLight = new THREE.DirectionalLight(0xffe1b0, 1.35);
    keyLight.position.set(-2.5, 13, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // Cool moonlight rim from the right/back
    const moonLight = new THREE.DirectionalLight(0x4cb8c4, 0.55);
    moonLight.position.set(11, 8, -7);
    this.scene.add(moonLight);

    // Flickering Brass Oil Lantern PointLight (left corner of the table)
    this.lanternLight = new THREE.PointLight(0xffaa44, 3.8, 17, 1.6);
    this.lanternLight.position.set(-7.6, 2.0, -3.5);
    this.lanternLight.castShadow = true;
    this.lanternLight.shadow.mapSize.width = 1024;
    this.lanternLight.shadow.mapSize.height = 1024;
    this.scene.add(this.lanternLight);

    // Subtle arcane glow above chaos bag
    this.bagLight = new THREE.PointLight(0x52e0c4, 1.2, 6, 1.8);
    this.bagLight.position.set(6.9, 1.5, -3.1);
    this.scene.add(this.bagLight);
  }

  _buildTableEnvironment() {
    // 1. Carved Mahogany Wooden Table Base
    const woodTex = new THREE.CanvasTexture(createMahoganyWoodCanvas());
    woodTex.wrapS = THREE.RepeatWrapping;
    woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(3, 2);

    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.42,
      metalness: 0.08,
    });
    const tableBase = new THREE.Mesh(new THREE.BoxGeometry(21.6, 0.7, 13.6), woodMat);
    tableBase.position.set(0, -0.38, 0.2);
    tableBase.receiveShadow = true;
    this.scene.add(tableBase);

    // Raised beveled mahogany rim rails
    const railMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.35, metalness: 0.12 });
    const rails = [
      [21.6, 0.28, 0.75, 0, 0.08, -6.25],
      [21.6, 0.28, 0.75, 0, 0.08, 6.65],
      [0.75, 0.28, 13.6, -10.45, 0.08, 0.2],
      [0.75, 0.28, 13.6, 10.45, 0.08, 0.2],
    ];
    for (const [w, h, d, x, y, z] of rails) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), railMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
    }

    // 2. Vintage Emerald-Teal Felt Gaming Mat
    const feltTex = new THREE.CanvasTexture(createFeltTableCanvas());
    feltTex.anisotropy = 8;
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(19.9, 12.1), feltMat);
    felt.rotation.x = -Math.PI / 2;
    felt.position.set(0, 0.0, 0.2);
    felt.receiveShadow = true;
    this.scene.add(felt);

    // 3. Drifting Golden Dust Motes in the Gas-Lamp Light
    const dustCount = 110;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 1] = 0.4 + Math.random() * 4.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 11;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xf7d794,
      size: 0.065,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dustPoints);
  }

  _buildStaticProps() {
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99c46, roughness: 0.28, metalness: 0.85 });

    // 1. Physical 3D Brass Oil Lantern (Upper-Left Corner)
    const lantern = new THREE.Group();
    lantern.position.set(-7.6, 0, -3.5);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.35, 24), brassMat);
    base.position.y = 0.18;
    base.castShadow = true;
    lantern.add(base);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffe4a0,
      emissive: 0xff9d2e,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.72,
      roughness: 0.12,
    });
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.95, 20), glassMat);
    chimney.position.y = 0.82;
    lantern.add(chimney);

    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff6c7 })
    );
    flame.scale.set(0.75, 1.45, 0.75);
    flame.position.y = 0.78;
    this.lanternFlame = flame;
    lantern.add(flame);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.32, 24), brassMat);
    cap.position.y = 1.42;
    cap.castShadow = true;
    lantern.add(cap);
    this.scene.add(lantern);

    // 2. Physical 3D Velvet Chaos Bag (Upper-Right Corner — Clickable!)
    const bagGroup = new THREE.Group();
    bagGroup.position.set(6.9, 0, -3.1);
    const velvetMat = new THREE.MeshStandardMaterial({
      color: 0x261138,
      roughness: 0.9,
      metalness: 0.08,
    });
    const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 18), velvetMat);
    pouch.scale.set(1.05, 0.78, 0.95);
    pouch.position.y = 0.62;
    pouch.castShadow = true;
    pouch.receiveShadow = true;
    pouch.userData.interactive = { type: 'chaos_bag', label: '혼돈 주머니 확인' };
    bagGroup.add(pouch);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.36, 0.42, 18), velvetMat);
    collar.position.y = 1.24;
    collar.castShadow = true;
    collar.userData.interactive = { type: 'chaos_bag', label: '혼돈 주머니 확인' };
    bagGroup.add(collar);

    const cord = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.045, 10, 24), brassMat);
    cord.rotation.x = Math.PI / 2;
    cord.position.y = 1.12;
    bagGroup.add(cord);

    this.chaosBagGroup = bagGroup;
    this.interactables.push(pouch, collar);
    this.scene.add(bagGroup);

    // 3. Top Row Physical Decks: Agenda, Act, Encounter Deck
    this.agendaMesh = this._createDeckBox(-4.2, -3.7, 2.75, 1.9, 0.12, 'agenda');
    this.actMesh = this._createDeckBox(-0.9, -3.7, 2.75, 1.9, 0.12, 'act');
    this.encounterMesh = this._createDeckBox(2.4, -3.7, 2.1, 1.5, 0.22, 'encounter');

    // Groups for dynamic tabletop entities
    this.locationsGroup = new THREE.Group();
    this.edgesGroup = new THREE.Group();
    this.pawnsGroup = new THREE.Group();
    this.enemiesGroup = new THREE.Group();
    this.tokensGroup = new THREE.Group();
    this.scene.add(this.edgesGroup, this.locationsGroup, this.enemiesGroup, this.pawnsGroup, this.tokensGroup);
  }

  _createDeckBox(x, z, w, d, h, kind) {
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x292118, roughness: 0.75 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.55 });
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
    );
    mesh.position.set(x, h / 2 + 0.01, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.interactive = { type: kind, label: kind === 'act' ? '주요목적 (Act)' : kind === 'agenda' ? '주요사건 (Agenda)' : '조우 덱' };
    this.interactables.push(mesh);
    this.scene.add(mesh);
    return mesh;
  }

  setCameraPreset(presetName) {
    this.currentPresetName = presetName;
    const table = this.isPortrait ? PORTRAIT_PRESETS : CAMERA_PRESETS;
    const preset = table[presetName];
    if (!preset) return;
    this.camTarget = { ...preset };
  }

  _applyCamera() {
    const { yaw, pitch, dist, targetX, targetZ } = this.camState;
    const x = targetX + Math.sin(yaw) * Math.cos(pitch) * dist;
    const y = Math.sin(pitch) * dist;
    const z = targetZ + Math.cos(yaw) * Math.cos(pitch) * dist;
    this.camera.position.set(x, Math.max(2.2, y), z);
    this.camera.lookAt(targetX, 0.1, targetZ);
  }

  // ---- Synchronize Entire Game View onto the 3D Table ----
  syncGameView(view, helpers) {
    if (!this.webglAvailable || !view) return;
    const { getCardDef, getLocale, getCardName, myInvId } = helpers;

    // 1. Update Agenda, Act, Encounter Deck textures & 3D Doom tokens
    this._syncProgressDecks(view, helpers);

    // 2. Determine connected locations from player's current location
    const myInv = view.investigators[myInvId];
    const myLocId = myInv?.location_node_id;
    const connectedSet = new Set();
    for (const edge of view.map_edges || []) {
      if (edge.from === myLocId) connectedSet.add(edge.to);
      else if (edge.direction === 'both' && edge.to === myLocId) connectedSet.add(edge.from);
    }

    // 3. Sync 3D Location Cards + Flip Animations + 3D Clue Crystals
    for (const loc of Object.values(view.locations || {})) {
      const def = getCardDef(loc.card_ref.id);
      const lText = getLocale(def?.text_key);
      const face = def?.faces.find((f) => f.face_id === (loc.revealed ? 'revealed' : 'unrevealed')) || def?.faces[0];
      const isCurrent = loc.node_id === myLocId;
      const isConnected = connectedSet.has(loc.node_id);
      const coords = LOCATION_COORDS[loc.node_id] || {
        x: ((loc.layout?.x ?? 50) - 50) * 0.14,
        z: ((loc.layout?.y ?? 50) - 50) * 0.08,
      };

      const renderKey = `${loc.revealed}|${loc.shroud}|${loc.clues}|${isCurrent}|${isConnected}`;
      let entry = this.locationMeshes.get(loc.node_id);

      if (!entry) {
        const group = new THREE.Group();
        group.position.set(coords.x, 0.04, coords.z);

        const canvas = createLocationCardCanvas({
          title: lText.name || loc.node_id,
          revealed: loc.revealed,
          shroud: loc.shroud,
          clues: loc.clues,
          vp: face?.victory_points || 0,
          artKey: def?.art_key,
          isCurrent,
          isConnected,
          subtitle: lText.text || '',
        });
        const topTex = new THREE.CanvasTexture(canvas);
        topTex.anisotropy = 8;
        const sideMat = new THREE.MeshStandardMaterial({ color: 0x3b2d1b, roughness: 0.6 });
        const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.42, metalness: 0.08 });
        const botMat = new THREE.MeshStandardMaterial({ color: 0x121820, roughness: 0.65 });

        const cardMesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.62, 0.055, 3.65),
          [sideMat, sideMat, topMat, botMat, sideMat, sideMat]
        );
        cardMesh.castShadow = true;
        cardMesh.receiveShadow = true;
        cardMesh.userData.interactive = { type: 'location', node_id: loc.node_id, label: lText.name || loc.node_id };
        cardMesh.userData.baseY = 0;

        const cluesGroup = new THREE.Group();
        group.add(cardMesh, cluesGroup);
        this.locationsGroup.add(group);
        this.interactables.push(cardMesh);

        entry = { group, cardMesh, cluesGroup, revealed: loc.revealed, lastKey: renderKey, coords };
        this.locationMeshes.set(loc.node_id, entry);
        this._rebuildClueTokens(entry.cluesGroup, loc.clues);
      } else if (entry.lastKey !== renderKey) {
        const justRevealed = !entry.revealed && loc.revealed;
        entry.revealed = loc.revealed;
        entry.lastKey = renderKey;

        const canvas = createLocationCardCanvas({
          title: lText.name || loc.node_id,
          revealed: loc.revealed,
          shroud: loc.shroud,
          clues: loc.clues,
          vp: face?.victory_points || 0,
          artKey: def?.art_key,
          isCurrent,
          isConnected,
          subtitle: lText.text || '',
        });
        const newTex = new THREE.CanvasTexture(canvas);
        newTex.anisotropy = 8;
        entry.cardMesh.material[2].map?.dispose();
        entry.cardMesh.material[2].map = newTex;
        entry.cardMesh.material[2].needsUpdate = true;

        this._rebuildClueTokens(entry.cluesGroup, loc.clues);

        if (justRevealed) {
          this._animateCardFlip(entry.cardMesh);
        }
      }
    }

    // 4. Rebuild glowing brass/arcane connection rails between locations
    this._syncEdges(view, myLocId, connectedSet);

    // 5. Sync 3D Brass Investigator Standee Pawns
    this._syncInvestigatorPawns(view, getCardDef, getCardName);

    // 6. Sync 3D Physical Enemy Cards
    this._syncEnemies(view, getCardDef, getCardName);
  }

  _syncProgressDecks(view, { getCardDef, getLocale }) {
    // Agenda
    const agId = view.zones.agenda_active?.[0];
    const agCi = agId ? view.card_instances[agId] : null;
    const agDef = agCi ? getCardDef(agCi.definition_ref.id) : null;
    const agFace = agDef?.faces.find((f) => f.face_id === agCi.face_id) || agDef?.faces[0];
    const agLoc = agDef ? getLocale(agDef.text_key) : { name: '사건 없음', text: '' };
    const doomThreshold = typeof agFace?.threshold === 'number' ? agFace.threshold : '?';

    const agKey = `${agDef?.id}|${view.total_doom_in_play}|${doomThreshold}`;
    if (this.agendaMesh.userData.lastKey !== agKey) {
      this.agendaMesh.userData.lastKey = agKey;
      const c = createDeckCardCanvas({
        kind: 'agenda',
        title: agLoc.name,
        counterText: `파멸 ${view.total_doom_in_play}/${doomThreshold}`,
        subtext: agLoc.text,
        accentColor: '#d94545',
      });
      const tex = new THREE.CanvasTexture(c);
      tex.anisotropy = 8;
      this.agendaMesh.material[2].map?.dispose();
      this.agendaMesh.material[2].map = tex;
      this.agendaMesh.material[2].color.setHex(0xffffff);
      this.agendaMesh.material[2].needsUpdate = true;
      this._rebuildDoomTokens(view.total_doom_in_play);
    }

    // Act
    const actId = view.zones.act_active?.[0];
    const actCi = actId ? view.card_instances[actId] : null;
    const actDef = actCi ? getCardDef(actCi.definition_ref.id) : null;
    const actFace = actDef?.faces.find((f) => f.face_id === actCi.face_id) || actDef?.faces[0];
    const actLoc = actDef ? getLocale(actDef.text_key) : { name: '목적 없음', text: '' };
    let actThreshold = 0;
    if (typeof actFace?.threshold === 'number') actThreshold = actFace.threshold;
    else if (actFace?.threshold?.op === 'mul') actThreshold = actFace.threshold.args[0] * view.starting_investigator_count;
    const partyClues = Object.values(view.investigators).filter((i) => i.status === 'active').reduce((s, i) => s + i.clues, 0);

    const actKey = `${actDef?.id}|${partyClues}|${actThreshold}`;
    if (this.actMesh.userData.lastKey !== actKey) {
      this.actMesh.userData.lastKey = actKey;
      const c = createDeckCardCanvas({
        kind: 'act',
        title: actLoc.name,
        counterText: `단서 ${partyClues}/${actThreshold}`,
        subtext: actLoc.text,
        accentColor: partyClues >= actThreshold && actThreshold > 0 ? '#6effdf' : '#36b599',
      });
      const tex = new THREE.CanvasTexture(c);
      tex.anisotropy = 8;
      this.actMesh.material[2].map?.dispose();
      this.actMesh.material[2].map = tex;
      this.actMesh.material[2].color.setHex(0xffffff);
      this.actMesh.material[2].needsUpdate = true;
    }

    // Encounter deck
    const encCount = view.zones.encounter_deck?.count ?? 0;
    const encKey = `enc|${encCount}`;
    if (this.encounterMesh.userData.lastKey !== encKey) {
      this.encounterMesh.userData.lastKey = encKey;
      const c = createDeckCardCanvas({
        kind: 'encounter',
        title: '폐쇄된 중앙역 조우',
        counterText: `${encCount}장`,
        subtext: '신화 단계마다 조사자 1인당 1장씩 공개됩니다.',
        accentColor: '#c9a050',
      });
      const tex = new THREE.CanvasTexture(c);
      tex.anisotropy = 8;
      this.encounterMesh.material[2].map?.dispose();
      this.encounterMesh.material[2].map = tex;
      this.encounterMesh.material[2].color.setHex(0xffffff);
      this.encounterMesh.material[2].needsUpdate = true;
      this.encounterMesh.scale.y = Math.max(0.25, Math.min(1.6, encCount / 10));
    }
  }

  _rebuildDoomTokens(count) {
    for (const m of this.doomTokenMeshes) this.tokensGroup.remove(m);
    this.doomTokenMeshes = [];
    const geo = new THREE.CylinderGeometry(0.18, 0.21, 0.08, 16);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd12828,
      emissive: 0x660909,
      emissiveIntensity: 0.7,
      roughness: 0.25,
      metalness: 0.35,
    });
    for (let i = 0; i < Math.min(count, 10); i++) {
      const m = new THREE.Mesh(geo, mat);
      const col = i % 5;
      const row = Math.floor(i / 5);
      m.position.set(-5.15 + col * 0.44, 0.18, -3.15 - row * 0.44);
      m.castShadow = true;
      this.tokensGroup.add(m);
      this.doomTokenMeshes.push(m);
    }
  }

  _rebuildClueTokens(group, count) {
    while (group.children.length > 0) group.remove(group.children[0]);
    const geo = new THREE.OctahedronGeometry(0.16, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x3ef0cc,
      emissive: 0x16806c,
      emissiveIntensity: 0.75,
      roughness: 0.15,
      metalness: 0.25,
    });
    for (let i = 0; i < Math.min(count, 8); i++) {
      const gem = new THREE.Mesh(geo, mat);
      const col = i % 3;
      const row = Math.floor(i / 3);
      gem.position.set(0.55 + col * 0.31, 0.16, 0.65 - row * 0.32);
      gem.castShadow = true;
      gem.userData.floatOffset = i * 0.8;
      group.add(gem);
    }
  }

  _syncEdges(view, myLocId, connectedSet) {
    const key = `${myLocId}|${[...connectedSet].join(',')}`;
    if (this.edgesGroup.userData.lastKey === key) return;
    this.edgesGroup.userData.lastKey = key;

    while (this.edgesGroup.children.length > 0) this.edgesGroup.remove(this.edgesGroup.children[0]);
    this.edgeObjects = [];

    for (const edge of view.map_edges || []) {
      const a = this.locationMeshes.get(edge.from)?.coords;
      const b = this.locationMeshes.get(edge.to)?.coords;
      if (!a || !b) continue;
      const isHighlight =
        (edge.from === myLocId && connectedSet.has(edge.to)) ||
        (edge.to === myLocId && connectedSet.has(edge.from));

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(a.x, 0.012, a.z),
        new THREE.Vector3((a.x + b.x) / 2, isHighlight ? 0.025 : 0.014, (a.z + b.z) / 2),
        new THREE.Vector3(b.x, 0.012, b.z),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 18, isHighlight ? 0.042 : 0.026, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: isHighlight ? 0x56f0cf : 0x8a6d36,
        emissive: isHighlight ? 0x1b7a66 : 0x241908,
        emissiveIntensity: isHighlight ? 0.8 : 0.25,
        roughness: 0.3,
        metalness: 0.75,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      this.edgesGroup.add(tube);

      if (isHighlight) {
        const orb = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xa6ffec })
        );
        this.edgesGroup.add(orb);
        this.edgeObjects.push({ curve, orb, phase: Math.random() });
      }
    }
  }

  _syncInvestigatorPawns(view, getCardDef, getCardName) {
    const activeInvs = Object.values(view.investigators).filter((i) => i.status === 'active');
    const locBuckets = new Map();
    for (const inv of activeInvs) {
      if (!locBuckets.has(inv.location_node_id)) locBuckets.set(inv.location_node_id, []);
      locBuckets.get(inv.location_node_id).push(inv);
    }

    const activeIds = new Set(activeInvs.map((i) => i.investigator_id));
    for (const [id, entry] of this.pawnMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.pawnsGroup.remove(entry.group);
        this.pawnMeshes.delete(id);
      }
    }

    for (const [nodeId, invList] of locBuckets.entries()) {
      const locCoords = this.locationMeshes.get(nodeId)?.coords;
      if (!locCoords) continue;
      invList.forEach((inv, idx) => {
        const offsetX = (idx - (invList.length - 1) / 2) * 0.75 - 0.55;
        const targetX = locCoords.x + offsetX;
        const targetZ = locCoords.z - 0.35;
        const isActiveTurn = view.active_investigator_id === inv.investigator_id;

        let entry = this.pawnMeshes.get(inv.investigator_id);
        if (!entry) {
          const def = getCardDef(inv.investigator_ref.id);
          const faction = def?.faces[0]?.faction || 'neutral';
          const colorHex = FACTION_HEX[faction] || 0xd9ae5f;

          const group = new THREE.Group();
          const brassMat = new THREE.MeshStandardMaterial({ color: 0xd6aa54, roughness: 0.25, metalness: 0.88 });
          const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.22, 20), brassMat);
          ped.position.y = 0.14;
          ped.castShadow = true;
          group.add(ped);

          const body = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.25, 0.62, 16),
            new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.4, emissive: colorHex, emissiveIntensity: 0.2 })
          );
          body.position.y = 0.54;
          body.castShadow = true;
          group.add(body);

          const head = new THREE.Mesh(
            new THREE.SphereGeometry(0.21, 18, 16),
            new THREE.MeshStandardMaterial({ color: 0xf5e5c4, roughness: 0.35, metalness: 0.15 })
          );
          head.position.y = 0.98;
          head.castShadow = true;
          group.add(head);

          // Glowing base halo ring when it's this investigator's turn
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.38, 0.48, 24),
            new THREE.MeshBasicMaterial({ color: 0xffe28a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.06;
          group.add(ring);

          group.position.set(targetX, 0.04, targetZ);
          this.pawnsGroup.add(group);
          entry = { group, ring, target: new THREE.Vector3(targetX, 0.04, targetZ) };
          this.pawnMeshes.set(inv.investigator_id, entry);
        } else {
          entry.target.set(targetX, 0.04, targetZ);
        }
        entry.ring.visible = isActiveTurn;
      });
    }
  }

  _syncEnemies(view, getCardDef, getCardName) {
    // Collect all visible enemies at locations or engaged with active investigators
    const enemies = [];
    for (const loc of Object.values(view.locations || {})) {
      for (const cid of view.zones[`location:${loc.node_id}`] || []) {
        const ci = view.card_instances[cid];
        if (ci && getCardDef(ci.definition_ref.id)?.card_type === 'enemy') {
          enemies.push({ ci, nodeId: loc.node_id });
        }
      }
    }
    for (const inv of Object.values(view.investigators || {})) {
      if (inv.status !== 'active') continue;
      for (const cid of view.zones[`threat:${inv.investigator_id}`] || []) {
        const ci = view.card_instances[cid];
        if (ci && getCardDef(ci.definition_ref.id)?.card_type === 'enemy') {
          enemies.push({ ci, nodeId: inv.location_node_id });
        }
      }
    }

    const aliveIds = new Set(enemies.map((e) => e.ci.instance_id));
    for (const [id, entry] of this.enemyMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.enemiesGroup.remove(entry.group);
        this.interactables = this.interactables.filter((m) => m !== entry.mesh);
        this.enemyMeshes.delete(id);
      }
    }

    const perLocCount = new Map();
    for (const { ci, nodeId } of enemies) {
      const idx = perLocCount.get(nodeId) || 0;
      perLocCount.set(nodeId, idx + 1);
      const locCoords = this.locationMeshes.get(nodeId)?.coords;
      if (!locCoords) continue;

      const def = getCardDef(ci.definition_ref.id);
      const face = def.faces[0];
      const maxHp = typeof face.health === 'number' ? face.health : 2 + 2 * view.starting_investigator_count;
      const renderKey = `${ci.damage}|${ci.exhausted}|${ci.engaged_with}|${nodeId}`;

      const posX = locCoords.x + 0.92 + idx * 0.45;
      const posZ = locCoords.z - 0.55 + idx * 0.35;

      let entry = this.enemyMeshes.get(ci.instance_id);
      if (!entry) {
        const group = new THREE.Group();
        const canvas = createEnemyCardCanvas({
          name: getCardName(def.id),
          fight: face.fight,
          evade: face.evade,
          hp: ci.damage,
          maxHp,
          damage: face.damage,
          horror: face.horror,
          keywords: face.keywords || [],
          exhausted: ci.exhausted,
        });
        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 8;
        const sideMat = new THREE.MeshStandardMaterial({ color: 0x3b1010, roughness: 0.6 });
        const topMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 0.06, 2.05),
          [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.interactive = { type: 'enemy', enemy_id: ci.instance_id, node_id: nodeId, label: getCardName(def.id) };
        mesh.userData.baseY = 0.08;
        mesh.position.y = 0.08;

        group.add(mesh);
        group.position.set(posX, 0.04, posZ);
        this.enemiesGroup.add(group);
        this.interactables.push(mesh);
        entry = { group, mesh, lastKey: renderKey };
        this.enemyMeshes.set(ci.instance_id, entry);
      } else if (entry.lastKey !== renderKey) {
        entry.lastKey = renderKey;
        const canvas = createEnemyCardCanvas({
          name: getCardName(def.id),
          fight: face.fight,
          evade: face.evade,
          hp: ci.damage,
          maxHp,
          damage: face.damage,
          horror: face.horror,
          keywords: face.keywords || [],
          exhausted: ci.exhausted,
        });
        const tex = new THREE.CanvasTexture(canvas);
        tex.anisotropy = 8;
        entry.mesh.material[2].map?.dispose();
        entry.mesh.material[2].map = tex;
        entry.mesh.material[2].needsUpdate = true;
        entry.mesh.userData.interactive.node_id = nodeId;
      }

      entry.group.position.set(posX, 0.04, posZ);
      // Physically rotate exhausted enemies 90 degrees like real tabletop tapping!
      entry.mesh.rotation.y = ci.exhausted ? Math.PI / 2 : -0.14;
    }
  }

  _animateCardFlip(mesh) {
    let t = 0;
    const duration = 0.62;
    this.activeAnimations.push({
      update: (dt) => {
        t += dt;
        const p = Math.min(1, t / duration);
        const arc = Math.sin(p * Math.PI);
        mesh.position.y = arc * 1.45;
        mesh.rotation.z = (1 - p) * Math.PI;
        if (p >= 1) {
          mesh.position.y = 0;
          mesh.rotation.z = 0;
          return true;
        }
        return false;
      },
    });
  }

  // ---- Dramatic 3D Chaos Token Launch from the Velvet Bag! ----
  triggerChaosTokenReveal(token, success) {
    if (!this.webglAvailable || !token) return;

    // Remove previous token reveal if still present
    if (this.chaosRevealObj) {
      this.scene.remove(this.chaosRevealObj.group);
      this.chaosRevealObj = null;
    }

    const group = new THREE.Group();
    const tex = new THREE.CanvasTexture(createChaosTokenCanvas(token));
    tex.anisotropy = 8;
    const rimMat = new THREE.MeshStandardMaterial({
      color: token.kind === 'auto_fail' ? 0xc43830 : token.kind === 'elder_sign' ? 0xf2cf72 : 0xc49a47,
      roughness: 0.25,
      metalness: 0.85,
    });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.2 });

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.16, 36),
      [rimMat, faceMat, faceMat]
    );
    disc.castShadow = true;
    disc.receiveShadow = true;
    group.add(disc);

    // Impact shockwave ring
    const ringColor = token.kind === 'auto_fail' ? 0xff453a : token.kind === 'elder_sign' ? 0xffe066 : success ? 0x45f2c8 : 0xff6b5c;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.08, 36),
      new THREE.MeshBasicMaterial({ color: ringColor, side: THREE.DoubleSide, transparent: true, opacity: 0 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    group.add(ring);

    const startPos = new THREE.Vector3(6.9, 1.2, -3.1);
    const landPos = new THREE.Vector3(-0.4, 0.14, 1.65);
    group.position.copy(startPos);
    this.scene.add(group);
    this.chaosRevealObj = { group, disc, ring };

    // Shake the velvet bag & launch token in a parabolic arc!
    let t = 0;
    const flightDur = 0.65;
    const holdDur = 2.8;
    this.activeAnimations.push({
      update: (dt) => {
        t += dt;
        if (t < flightDur) {
          const p = t / flightDur;
          const ease = 1 - Math.pow(1 - p, 2);
          group.position.lerpVectors(startPos, landPos, ease);
          group.position.y = 0.14 + Math.sin(p * Math.PI) * 3.8 + (1 - p) * 1.0;
          disc.rotation.x = (1 - p) * Math.PI * 4;
          disc.rotation.z = (1 - p) * Math.PI * 2;
          // Bag wobble
          if (this.chaosBagGroup) {
            this.chaosBagGroup.rotation.z = Math.sin(t * 36) * 0.14 * (1 - p);
          }
          return false;
        }
        if (this.chaosBagGroup) this.chaosBagGroup.rotation.z = 0;
        group.position.copy(landPos);
        disc.rotation.set(0, 0, 0);

        const after = t - flightDur;
        if (after < 0.7) {
          const rp = after / 0.7;
          ring.scale.setScalar(1 + rp * 2.1);
          ring.material.opacity = (1 - rp) * 0.9;
        } else {
          ring.material.opacity = 0;
        }

        if (after >= holdDur) {
          const fade = Math.min(1, (after - holdDur) / 0.45);
          group.position.y = 0.14 + fade * 1.2;
          group.scale.setScalar(Math.max(0.01, 1 - fade));
          if (fade >= 1) {
            this.scene.remove(group);
            if (this.chaosRevealObj?.group === group) this.chaosRevealObj = null;
            return true;
          }
        }
        return false;
      },
    });
  }

  _bindEvents() {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';

    const activePointers = new Map(); // pointerId -> { x, y }
    let moved = 0;
    let lastPinchDist = null;
    let tapPointerId = null;

    const getPinchDist = () => {
      const pts = [...activePointers.values()];
      if (pts.length < 2) return null;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    dom.addEventListener('pointerdown', (e) => {
      dom.setPointerCapture?.(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        moved = 0;
        tapPointerId = e.pointerId;
        lastPinchDist = null;
      } else {
        // Multi-touch pinch started -> cancel tap
        tapPointerId = null;
        lastPinchDist = getPinchDist();
      }
    });

    window.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (activePointers.has(e.pointerId)) {
        const prev = activePointers.get(e.pointerId);
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 1) {
          moved += Math.hypot(dx, dy);
          this.camTarget.yaw = Math.max(-0.85, Math.min(0.85, this.camTarget.yaw - dx * 0.0055));
          this.camTarget.pitch = Math.max(0.42, Math.min(1.32, this.camTarget.pitch + dy * 0.0045));
        } else if (activePointers.size === 2) {
          const curDist = getPinchDist();
          if (lastPinchDist !== null && curDist !== null) {
            const delta = lastPinchDist - curDist;
            this.camTarget.dist = Math.max(8.5, Math.min(23.5, this.camTarget.dist + delta * 0.04));
          }
          lastPinchDist = curDist;
        }
      } else if (e.pointerType !== 'touch') {
        this._checkHover(e);
      }
    });

    const endPointer = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      const wasTap = tapPointerId === e.pointerId && moved < 10 && activePointers.size === 1;
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = null;
      if (wasTap) {
        const rect = dom.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this._handleClick(e);
      }
      if (activePointers.size === 0) tapPointerId = null;
    };

    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camTarget.dist = Math.max(8.5, Math.min(23.5, this.camTarget.dist + e.deltaY * 0.007));
    }, { passive: false });

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);
  }

  _checkHover(e) {
    if (!this.webglAvailable) return;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    const hitMesh = hits[0]?.object || null;

    if (hitMesh !== this.hoveredMesh) {
      this.hoveredMesh = hitMesh;
      this.renderer.domElement.style.cursor = hitMesh ? 'pointer' : 'grab';
      this.onHover(hitMesh?.userData.interactive || null, { x: e.clientX, y: e.clientY });
    }
  }

  _handleClick(e) {
    if (!this.webglAvailable) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    if (hits.length > 0) {
      this.onSelect(hits[0].object.userData.interactive, { x: e.clientX, y: e.clientY });
    } else {
      this.onSelect(null, { x: e.clientX, y: e.clientY });
    }
  }

  resize() {
    if (!this.webglAvailable || !this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    const aspect = w / h;
    const nextPortrait = aspect < 1;
    this.camera.fov = nextPortrait ? 48 : 42;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);

    if (nextPortrait !== this.isPortrait) {
      this.isPortrait = nextPortrait;
      this.setCameraPreset(this.currentPresetName || 'overview');
    }
  }

  _animate() {
    if (this.disposed) return;
    requestAnimationFrame(() => this._animate());

    const now = performance.now() * 0.001;
    const dt = Math.min(0.05, now - (this._lastTime || now));
    this._lastTime = now;

    // 1. Flicker gas lantern light & flame organically
    if (this.lanternLight) {
      this.lanternLight.intensity = 3.6 + Math.sin(now * 7.3) * 0.35 + Math.sin(now * 13.7) * 0.18;
    }
    if (this.lanternFlame) {
      this.lanternFlame.scale.y = 1.4 + Math.sin(now * 11) * 0.14;
    }

    // 2. Smoothly interpolate camera toward target preset/orbit
    const lerp = Math.min(1, dt * 7);
    this.camState.yaw += (this.camTarget.yaw - this.camState.yaw) * lerp;
    this.camState.pitch += (this.camTarget.pitch - this.camState.pitch) * lerp;
    this.camState.dist += (this.camTarget.dist - this.camState.dist) * lerp;
    this.camState.targetX += (this.camTarget.targetX - this.camState.targetX) * lerp;
    this.camState.targetZ += (this.camTarget.targetZ - this.camState.targetZ) * lerp;
    this._applyCamera();

    // 3. Gently elevate hovered physical cards off the felt!
    for (const m of this.interactables) {
      if (m.userData.interactive?.type === 'location' || m.userData.interactive?.type === 'enemy') {
        const baseY = m.userData.baseY ?? 0;
        const targetY = m === this.hoveredMesh ? baseY + 0.16 : baseY;
        if (!this.activeAnimations.length) {
          m.position.y += (targetY - m.position.y) * Math.min(1, dt * 12);
        }
      }
    }

    // 4. Gently glide investigator pawns toward their target location
    for (const entry of this.pawnMeshes.values()) {
      const dist = entry.group.position.distanceTo(entry.target);
      if (dist > 0.01) {
        entry.group.position.lerp(entry.target, Math.min(1, dt * 6));
        entry.group.position.y = 0.04 + Math.min(0.55, dist * 0.25);
      } else {
        entry.group.position.y = 0.04;
      }
      if (entry.ring.visible) {
        entry.ring.scale.setScalar(1 + Math.sin(now * 4) * 0.08);
      }
    }

    // 5. Gently rotate clue crystals & animate connection energy orbs
    for (const entry of this.locationMeshes.values()) {
      for (const gem of entry.cluesGroup.children) {
        gem.rotation.y = now * 1.1 + (gem.userData.floatOffset || 0);
        gem.position.y = 0.16 + Math.sin(now * 2.5 + (gem.userData.floatOffset || 0)) * 0.03;
      }
    }
    for (const eo of this.edgeObjects) {
      const t = (now * 0.28 + eo.phase) % 1;
      eo.curve.getPointAt(t, eo.orb.position);
    }

    // 6. Drift golden dust motes slowly
    if (this.dustPoints) {
      this.dustPoints.rotation.y = now * 0.018;
    }

    // 7. Step active animations (card flips, chaos token flight!)
    this.activeAnimations = this.activeAnimations.filter((anim) => !anim.update(dt));

    this.renderer.render(this.scene, this.camera);
  }
}
