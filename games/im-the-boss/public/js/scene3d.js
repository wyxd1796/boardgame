/**
 * I'm the Boss! 3D — Photorealistic Three.js WebGL Tabletop Engine
 * - RoomEnvironment PBR reflections + ACESFilmicToneMapping + 2048px soft shadows
 * - Real dark walnut wood 3D executive table + thick beveled cardboard board + emerald wool felt center
 * - 16 raised 3D board space tiles with real high-res corporate photography
 * - Sculpted 3D brass Dollar pawn with parabolic hopping along spaces
 * - 3D physics-tumbling ivory casino die landing accurately on faces 1..6
 * - Shrinking 3D Deal Tile stack + flying closed Deal Tiles
 * - Shrinking 3D Influence Card deck + flying slammed Action Cards (BOSS / STOP / TRAVEL / CLAN)
 * - 3–6 seated player stations with upright 3D Investor Standee Placards, growing 3D green banknote stacks,
 *   gliding 3D brass BOSS desk plaque, and fanned 3D opponent card backs
 * - Interactive 3D raycasting (click Die to roll, click Deck to draw, click active Space to start deal)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BOARD_SPACES } from './constants.js';
import {
  getActionCardTexture,
  getBanknoteTexture,
  getBoardSpaceTexture,
  getBossPlaqueTexture,
  getCardBackTexture,
  getDealTileTexture,
  getDieFaceTextures,
  getDollarCoinTexture,
  getPlacardTexture,
  loadPhotoTexture,
} from './textures3d.js';

const SPACE_W = 2.86;
const SPACE_D = 1.98;
const SPACE_GAP_X = 0.14;
const SPACE_GAP_Z = 0.14;
const STEP_X = SPACE_W + SPACE_GAP_X;
const STEP_Z = SPACE_D + SPACE_GAP_Z;
const BOARD_TOP_Y = 0.24;

const CAMERA_PRESETS = {
  tabletop: { pos: new THREE.Vector3(0, 12.6, 11.4), target: new THREE.Vector3(0, 0.1, 0.35) },
  topdown: { pos: new THREE.Vector3(0, 18.2, 2.2), target: new THREE.Vector3(0, 0.1, 0.1) },
  closeup: { pos: new THREE.Vector3(0, 7.6, 8.2), target: new THREE.Vector3(0, 0.25, 0.2) },
};

// Target Euler rotations for each die face (1..6) so that face points UP (+Y)
// Matches getDieFaceTextures order: [+X=3, -X=4, +Y=1, -Y=6, +Z=2, -Z=5]
const DIE_FACE_ROTATIONS = {
  1: new THREE.Euler(0, 0, 0),
  6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0),
  5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2),
  4: new THREE.Euler(0, 0, -Math.PI / 2),
};

function getSpaceWorldPos(spaceId) {
  const s = BOARD_SPACES[spaceId];
  const x = (s.col - 2) * STEP_X;
  const z = (s.row - 2) * STEP_Z;
  return new THREE.Vector3(x, BOARD_TOP_Y, z);
}

/**
 * Compute natural 3D seated positions around the wooden table for 3..6 players
 * (relIdx = 0 is always the viewer at the front/bottom edge).
 */
function getPlayerSeat3D(relIdx, totalPlayers) {
  if (relIdx === 0) {
    return { pos: new THREE.Vector3(0, 0.02, 7.35), rotY: 0 };
  }
  const layouts = {
    2: [{ pos: new THREE.Vector3(0, 0.02, -7.25), rotY: Math.PI }],
    3: [
      { pos: new THREE.Vector3(-9.6, 0.02, -0.4), rotY: Math.PI / 2 },
      { pos: new THREE.Vector3(9.6, 0.02, -0.4), rotY: -Math.PI / 2 },
    ],
    4: [
      { pos: new THREE.Vector3(-9.6, 0.02, 0.2), rotY: Math.PI / 2 },
      { pos: new THREE.Vector3(0, 0.02, -7.25), rotY: Math.PI },
      { pos: new THREE.Vector3(9.6, 0.02, 0.2), rotY: -Math.PI / 2 },
    ],
    5: [
      { pos: new THREE.Vector3(-9.6, 0.02, 1.4), rotY: Math.PI / 2 },
      { pos: new THREE.Vector3(-4.2, 0.02, -7.25), rotY: Math.PI },
      { pos: new THREE.Vector3(4.2, 0.02, -7.25), rotY: Math.PI },
      { pos: new THREE.Vector3(9.6, 0.02, 1.4), rotY: -Math.PI / 2 },
    ],
    6: [
      { pos: new THREE.Vector3(-9.6, 0.02, 2.2), rotY: Math.PI / 2 },
      { pos: new THREE.Vector3(-9.6, 0.02, -2.5), rotY: Math.PI / 2 },
      { pos: new THREE.Vector3(0, 0.02, -7.25), rotY: Math.PI },
      { pos: new THREE.Vector3(9.6, 0.02, -2.5), rotY: -Math.PI / 2 },
      { pos: new THREE.Vector3(9.6, 0.02, 2.2), rotY: -Math.PI / 2 },
    ],
  };
  const arr = layouts[totalPlayers] || layouts[4];
  return arr[(relIdx - 1) % arr.length];
}

export class BossScene3D {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks; // { onSpaceClick, onDieClick, onDeckClick, onSpaceHover }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x140c07);
    this.scene.fog = new THREE.FogExp2(0x140c07, 0.015);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this.camera.position.copy(CAMERA_PRESETS.tabletop.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    // Photorealistic IBL reflections via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    // Smooth OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.copy(CAMERA_PRESETS.tabletop.target);
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minPolarAngle = 0.08;
    this.controls.minDistance = 6.0;
    this.controls.maxDistance = 24.0;

    this.lobbyOrbitMode = true;
    this.currentPresetName = 'tabletop';
    this.cameraTween = null;

    // Fit initial camera immediately for portrait mobile screens
    if (w / h < 0.95) {
      const initPose = this._getResponsivePreset('tabletop');
      this.camera.position.copy(initPose.pos);
      this.controls.target.copy(initPose.target);
      this.controls.maxDistance = 58.0;
    }

    // Interactive Raycasting
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.interactables = [];
    this.hoveredSpaceId = null;

    // Dynamic 3D objects & animation queues
    this.spaceMeshes = [];
    this.closedTileMeshes = new Map(); // spaceId -> Mesh
    this.seatGroup = new THREE.Group();
    this.scene.add(this.seatGroup);
    this.seatPosByPlayerId = new Map();
    this.discardGroup = new THREE.Group();
    this.scene.add(this.discardGroup);

    this.flyingAnims = [];
    this.pawnHopAnim = null;
    this.dieAnim = null;
    this.bossPlaqueAnim = null;
    this.currentSpaceId = 0;
    this.currentBossId = null;

    this.clock = new THREE.Clock();
    this._setupLights();
    this._buildTableAndBoard();
    this._buildCenterProps();
    this._buildDollarPawn();
    this._buildBossPlaque();
    this._bindEvents();

    this._raf = null;
    this._animate();
  }

  _setupLights() {
    // Warm overhead chandelier ambient fill
    const hemi = new THREE.HemisphereLight(0xfff1d6, 0x26160c, 0.72);
    this.scene.add(hemi);

    // Primary overhead boardroom pendant spotlight casting crisp soft shadows
    const spot = new THREE.SpotLight(0xffebd0, 95, 48, Math.PI * 0.34, 0.48, 1.3);
    spot.position.set(1.5, 18.5, 3.2);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.camera.near = 5;
    spot.shadow.camera.far = 34;
    spot.shadow.bias = -0.0004;
    this.scene.add(spot);

    // Subtle warm golden rim light from back-left
    const rim = new THREE.DirectionalLight(0xffd28e, 0.85);
    rim.position.set(-10, 9, -8);
    this.scene.add(rim);

    // Soft cool fill from front-right for realistic depth contrast
    const fill = new THREE.DirectionalLight(0xbcd8ff, 0.32);
    fill.position.set(10, 6, 10);
    this.scene.add(fill);
  }

  _buildTableAndBoard() {
    // 1. Massive Photorealistic Dark Walnut Executive Table
    const woodTex = loadPhotoTexture('./assets/table-wood.jpg', 1, 1);
    const tableMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.42,
      metalness: 0.06,
    });
    const tableEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x2c170b,
      roughness: 0.38,
      metalness: 0.08,
    });
    // Massive dark walnut table so even wide portrait mobile cameras never see void edges
    const tableMesh = new THREE.Mesh(
      new THREE.BoxGeometry(72, 0.9, 64),
      [tableEdgeMat, tableEdgeMat, tableMat, tableEdgeMat, tableEdgeMat, tableEdgeMat]
    );
    tableMesh.position.set(0, -0.45, 0);
    tableMesh.receiveShadow = true;
    this.scene.add(tableMesh);

    // 2. Thick Beveled Physical Board Frame (Mahogany & Gold Trim)
    const boardW = STEP_X * 5 + 0.65;
    const boardD = STEP_Z * 5 + 0.65;

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x3b2110,
      roughness: 0.35,
      metalness: 0.12,
    });
    const boardBase = new THREE.Mesh(
      new THREE.BoxGeometry(boardW, BOARD_TOP_Y, boardD),
      frameMat
    );
    boardBase.position.set(0, BOARD_TOP_Y / 2, 0);
    boardBase.castShadow = true;
    boardBase.receiveShadow = true;
    this.scene.add(boardBase);

    // Metallic brass trim rails around board perimeter
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xdca83e,
      roughness: 0.26,
      metalness: 0.85,
    });
    const railH = 0.06;
    const railT = 0.09;
    const northRail = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.06, railH, railT), brassMat);
    northRail.position.set(0, BOARD_TOP_Y + 0.01, -boardD / 2);
    const southRail = northRail.clone();
    southRail.position.z = boardD / 2;
    const westRail = new THREE.Mesh(new THREE.BoxGeometry(railT, railH, boardD + 0.06), brassMat);
    westRail.position.set(-boardW / 2, BOARD_TOP_Y + 0.01, 0);
    const eastRail = westRail.clone();
    eastRail.position.x = boardW / 2;
    this.scene.add(northRail, southRail, westRail, eastRail);

    // 3. Recessed Center 3x3 Photorealistic Emerald Casino Wool Felt Courtyard
    const feltW = STEP_X * 3 - 0.1;
    const feltD = STEP_Z * 3 - 0.1;
    const feltTex = loadPhotoTexture('./assets/felt-green.jpg', 1, 1);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    const feltMesh = new THREE.Mesh(new THREE.BoxGeometry(feltW, 0.04, feltD), feltMat);
    feltMesh.position.set(0, BOARD_TOP_Y + 0.01, 0);
    feltMesh.receiveShadow = true;
    this.scene.add(feltMesh);

    // Inner brass trim around center green felt
    const innerTrim = new THREE.Mesh(
      new THREE.BoxGeometry(feltW + 0.12, 0.045, feltD + 0.12),
      brassMat
    );
    innerTrim.position.set(0, BOARD_TOP_Y - 0.002, 0);
    this.scene.add(innerTrim);

    // 4. All 16 Raised 3D Board Space Tiles with Real Corporate Photography!
    const tileSideMat = new THREE.MeshStandardMaterial({
      color: 0xdccaa3,
      roughness: 0.55,
      metalness: 0.04,
    });
    const spaceGeo = new THREE.BoxGeometry(SPACE_W, 0.07, SPACE_D);

    for (const space of BOARD_SPACES) {
      const topTex = getBoardSpaceTexture(space.id);
      const topMat = new THREE.MeshStandardMaterial({
        map: topTex,
        roughness: 0.34,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(spaceGeo, [
        tileSideMat,
        tileSideMat,
        topMat,
        tileSideMat,
        tileSideMat,
        tileSideMat,
      ]);
      const pos = getSpaceWorldPos(space.id);
      mesh.position.set(pos.x, BOARD_TOP_Y + 0.035, pos.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { kind: 'SPACE', spaceId: space.id };
      this.scene.add(mesh);
      this.spaceMeshes.push(mesh);
      this.interactables.push(mesh);
    }

    // 5. Glowing Gold Active-Space Highlight Frame
    const hlGroup = new THREE.Group();
    const hlMat = new THREE.MeshStandardMaterial({
      color: 0xffda6b,
      emissive: 0xd99416,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.8,
    });
    const barT = 0.08;
    const barH = 0.05;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(SPACE_W + 0.14, barH, barT), hlMat);
    topBar.position.set(0, 0, -SPACE_D / 2 - 0.03);
    const botBar = topBar.clone();
    botBar.position.z = SPACE_D / 2 + 0.03;
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(barT, barH, SPACE_D + 0.14), hlMat);
    leftBar.position.set(-SPACE_W / 2 - 0.03, 0, 0);
    const rightBar = leftBar.clone();
    rightBar.position.x = SPACE_W / 2 + 0.03;
    hlGroup.add(topBar, botBar, leftBar, rightBar);
    hlGroup.position.set(0, BOARD_TOP_Y + 0.075, 0);
    this.activeHighlight = hlGroup;
    this.activeHighlightMat = hlMat;
    this.scene.add(hlGroup);
  }

  _buildCenterProps() {
    // 1. 3D Layered Deal Tile Stack (Left of Center Felt)
    this.dealStackGroup = new THREE.Group();
    this.dealStackGroup.position.set(-2.55, BOARD_TOP_Y + 0.03, -0.55);
    this.scene.add(this.dealStackGroup);

    const tileEdgeMat = new THREE.MeshStandardMaterial({ color: 0xcab68b, roughness: 0.6 });
    this.dealStackTopMat = new THREE.MeshStandardMaterial({
      map: getDealTileTexture({ dealNumber: 1, shareValue: 1, closed: false }),
      roughness: 0.36,
      metalness: 0.06,
    });
    this.dealStackMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.95, 0.65, 1.32),
      [tileEdgeMat, tileEdgeMat, this.dealStackTopMat, tileEdgeMat, tileEdgeMat, tileEdgeMat]
    );
    this.dealStackMesh.position.y = 0.325;
    this.dealStackMesh.castShadow = true;
    this.dealStackMesh.receiveShadow = true;
    this.dealStackGroup.add(this.dealStackMesh);

    // 2. 3D Glossy Ivory Casino Die (Center of Felt — Clickable to Roll!)
    const dieMats = getDieFaceTextures();
    this.dieMesh = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.84, 0.84), dieMats);
    this.dieBasePos = new THREE.Vector3(0, BOARD_TOP_Y + 0.45, 0.4);
    this.dieMesh.position.copy(this.dieBasePos);
    this.dieMesh.castShadow = true;
    this.dieMesh.receiveShadow = true;
    this.dieMesh.userData = { kind: 'DIE' };
    this.scene.add(this.dieMesh);
    this.interactables.push(this.dieMesh);

    // 3. 3D Influence Card Draw Deck (Right of Center Felt — Clickable to Draw!)
    this.deckGroup = new THREE.Group();
    this.deckGroup.position.set(2.55, BOARD_TOP_Y + 0.03, -0.55);
    this.scene.add(this.deckGroup);

    const deckSideMat = new THREE.MeshStandardMaterial({ color: 0xeee5d0, roughness: 0.55 });
    const cardBackMat = new THREE.MeshStandardMaterial({
      map: getCardBackTexture(),
      roughness: 0.32,
      metalness: 0.08,
    });
    this.deckMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 0.72, 1.72),
      [deckSideMat, deckSideMat, cardBackMat, deckSideMat, deckSideMat, deckSideMat]
    );
    this.deckMesh.position.y = 0.36;
    this.deckMesh.castShadow = true;
    this.deckMesh.receiveShadow = true;
    this.deckMesh.userData = { kind: 'DECK' };
    this.deckGroup.add(this.deckMesh);
    this.interactables.push(this.deckMesh);

    // 4. Center Pot Banknote Reserve (decorative executive bills on center felt)
    this.potCashGroup = new THREE.Group();
    this.potCashGroup.position.set(0, BOARD_TOP_Y + 0.03, -1.65);
    const billTop = new THREE.MeshStandardMaterial({
      map: getBanknoteTexture(),
      roughness: 0.52,
    });
    const billSide = new THREE.MeshStandardMaterial({ color: 0xc2d8be, roughness: 0.7 });
    for (let i = 0; i < 3; i++) {
      const bundle = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.14, 0.62),
        [billSide, billSide, billTop, billSide, billSide, billSide]
      );
      bundle.position.set((i - 1) * 0.92, 0.07 + i * 0.005, (i % 2) * 0.08);
      bundle.rotation.y = (i - 1) * 0.14;
      bundle.castShadow = true;
      bundle.receiveShadow = true;
      this.potCashGroup.add(bundle);
    }
    this.scene.add(this.potCashGroup);
  }

  _buildDollarPawn() {
    this.pawnGroup = new THREE.Group();

    // Turned metallic brass pedestal using LatheGeometry
    const profile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.38, 0.0),
      new THREE.Vector2(0.36, 0.08),
      new THREE.Vector2(0.22, 0.18),
      new THREE.Vector2(0.16, 0.42),
      new THREE.Vector2(0.24, 0.52),
      new THREE.Vector2(0.0, 0.52),
    ];
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe6b23c,
      roughness: 0.2,
      metalness: 0.9,
    });
    const baseMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), brassMat);
    baseMesh.castShadow = true;
    this.pawnGroup.add(baseMesh);

    // Upright gleaming brass "$" medallion coin on top
    const coinFaceMat = new THREE.MeshStandardMaterial({
      map: getDollarCoinTexture(),
      roughness: 0.22,
      metalness: 0.82,
    });
    const coinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.1, 32),
      [brassMat, coinFaceMat, coinFaceMat]
    );
    coinMesh.rotation.x = Math.PI / 2;
    coinMesh.position.y = 0.84;
    coinMesh.castShadow = true;
    this.pawnGroup.add(coinMesh);

    const startPos = getSpaceWorldPos(0);
    this.pawnGroup.position.set(startPos.x - 0.82, BOARD_TOP_Y + 0.07, startPos.z - 0.42);
    this.scene.add(this.pawnGroup);

    // Position active highlight on space 0 initially
    this.activeHighlight.position.set(startPos.x, BOARD_TOP_Y + 0.075, startPos.z);
  }

  _buildBossPlaque() {
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a12e,
      roughness: 0.22,
      metalness: 0.88,
    });
    const frontMat = new THREE.MeshStandardMaterial({
      map: getBossPlaqueTexture(),
      roughness: 0.26,
      metalness: 0.72,
    });
    this.bossPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.48, 0.32),
      [brassMat, brassMat, brassMat, brassMat, frontMat, frontMat]
    );
    this.bossPlaque.castShadow = true;
    this.bossPlaque.receiveShadow = true;
    this.bossPlaque.visible = false;
    this.scene.add(this.bossPlaque);
  }

  _getResponsivePreset(presetName) {
    const base = CAMERA_PRESETS[presetName] || CAMERA_PRESETS.tabletop;
    const aspect = this.camera ? this.camera.aspect : 1.5;
    const targetFov = aspect < 0.85 ? 50 : 42;
    if (this.camera && this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    if (aspect >= 0.95) {
      return { pos: base.pos.clone(), target: base.target.clone() };
    }
    // Exact trigonometric framing so all 5 columns (halfWidth ~8.5) fit inside portrait mobile viewport!
    const vFovRad = THREE.MathUtils.degToRad(targetFov);
    const halfBoardW = presetName === 'closeup' ? 6.6 : 8.55;
    const neededDist = halfBoardW / (Math.tan(vFovRad / 2) * Math.max(0.38, aspect));
    const baseOffset = base.pos.clone().sub(base.target);
    const baseDist = baseOffset.length();
    const scale = Math.max(1.05, neededDist / baseDist);
    const offset = baseOffset.multiplyScalar(scale);
    // Slight vertical shift so board sits cleanly in the open window between top strip and bottom dock
    const target = base.target.clone();
    target.z += presetName === 'topdown' ? 0.5 : 0.85;
    return { pos: target.clone().add(offset), target };
  }

  setCameraPreset(presetName) {
    this.currentPresetName = presetName || 'tabletop';
    const p = this._getResponsivePreset(this.currentPresetName);
    this.lobbyOrbitMode = false;
    this.controls.maxDistance = this.camera.aspect < 0.95 ? 58.0 : 26.0;
    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos: p.pos.clone(),
      startTarget: this.controls.target.clone(),
      endTarget: p.target.clone(),
      t: 0,
      dur: 0.65,
    };
  }

  setLobbyMode(isLobby) {
    this.lobbyOrbitMode = isLobby;
    if (!isLobby) {
      this.setCameraPreset(this.currentPresetName || 'tabletop');
    }
  }

  /**
   * Synchronize the entire 3D world with the latest authoritative PlayerView + Events.
   */
  syncState(view, events = []) {
    if (!view) return;
    this.lobbyOrbitMode = false;

    // 1. Update Deal Stack thickness & top tile
    const remainingDeals = Math.max(1, 15 - view.dealIndex);
    const stackH = 0.09 + remainingDeals * 0.042;
    this.dealStackMesh.scale.y = stackH / 0.65;
    this.dealStackMesh.position.y = stackH / 2;
    if (view.currentDealTile) {
      this.dealStackTopMat.map = getDealTileTexture({
        dealNumber: view.currentDealTile.number,
        shareValue: view.currentDealTile.shareValue,
        closed: false,
      });
      this.dealStackTopMat.needsUpdate = true;
    }

    // 2. Update Influence Card Draw Deck thickness
    const deckRatio = Math.max(0.06, view.deckCount / 98);
    const deckH = 0.08 + deckRatio * 0.68;
    this.deckMesh.scale.y = deckH / 0.72;
    this.deckMesh.position.y = deckH / 2;

    // 3. Move Dollar Pawn & Active Space Highlight
    const targetSpacePos = getSpaceWorldPos(view.dollarSpace);
    this.activeHighlight.position.set(targetSpacePos.x, BOARD_TOP_Y + 0.075, targetSpacePos.z);

    if (view.dollarSpace !== this.currentSpaceId) {
      this._startPawnHop(this.currentSpaceId, view.dollarSpace);
      this.currentSpaceId = view.dollarSpace;
    }

    // 4. Sync Closed Deal Tiles resting on completed board spaces
    for (const [sidStr, closedInfo] of Object.entries(view.closedSpaces || {})) {
      const sid = Number(sidStr);
      if (this.closedTileMeshes.has(sid)) continue;
      const tileEdgeMat = new THREE.MeshStandardMaterial({ color: 0x0e2d21, roughness: 0.55 });
      const tileTopMat = new THREE.MeshStandardMaterial({
        map: getDealTileTexture({
          dealNumber: closedInfo.dealNumber,
          shareValue: closedInfo.shareValue,
          totalPot: closedInfo.totalPot,
          bossName: closedInfo.bossName,
          closed: true,
        }),
        roughness: 0.34,
        metalness: 0.08,
      });
      const tileMesh = new THREE.Mesh(
        new THREE.BoxGeometry(SPACE_W * 0.92, 0.1, SPACE_D * 0.88),
        [tileEdgeMat, tileEdgeMat, tileTopMat, tileEdgeMat, tileEdgeMat, tileEdgeMat]
      );
      tileMesh.castShadow = true;
      tileMesh.receiveShadow = true;
      const endPos = getSpaceWorldPos(sid);
      endPos.y = BOARD_TOP_Y + 0.125;
      tileMesh.rotation.y = ((sid % 3) - 1) * 0.045;
      this.scene.add(tileMesh);
      this.closedTileMeshes.set(sid, tileMesh);

      // Fly it from the Deal Stack!
      const startPos = this.dealStackGroup.position.clone().add(new THREE.Vector3(0, 0.6, 0));
      this._spawnFlight(tileMesh, startPos, endPos, 0.75, 2.6, false);
    }

    // Clean up closed tiles if a new game started
    for (const [sid, mesh] of this.closedTileMeshes.entries()) {
      if (!view.closedSpaces || !view.closedSpaces[sid]) {
        this.scene.remove(mesh);
        this.closedTileMeshes.delete(sid);
      }
    }

    // 5. Rebuild Seated Player Stations (Placards, Cash Stacks, Fanned Card Backs)
    this._syncPlayerStations(view);

    // 6. Glide 3D Brass BOSS Desk Plaque to current Boss
    const bossId = view.activeDeal?.bossId || null;
    if (bossId && this.seatPosByPlayerId.has(bossId)) {
      const seatPose = this.seatPosByPlayerId.get(bossId);
      const offset = new THREE.Vector3(0, 0.25, -1.05).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        seatPose.rotY
      );
      const dest = seatPose.pos.clone().add(offset);
      if (!this.bossPlaque.visible) {
        this.bossPlaque.visible = true;
        this.bossPlaque.position.copy(dest);
        this.bossPlaque.rotation.y = seatPose.rotY;
      } else if (this.currentBossId !== bossId) {
        this.bossPlaqueAnim = {
          startPos: this.bossPlaque.position.clone(),
          endPos: dest,
          startRotY: this.bossPlaque.rotation.y,
          endRotY: seatPose.rotY,
          t: 0,
          dur: 0.6,
        };
      }
      this.currentBossId = bossId;
    } else {
      this.bossPlaque.visible = false;
      this.currentBossId = null;
    }

    // 7. Trigger Event-Driven 3D Physics Animations
    for (const ev of events) {
      if (ev.type === 'DIE_ROLLED' || ev.type === 'END_DIE_ROLLED') {
        this._triggerDieRoll(ev.roll);
      } else if (ev.type === 'REACTION_OPENED') {
        this._flyActionCard(ev.actorId, ev.cardType, '');
      } else if (ev.type === 'REACTION_STOPPED') {
        this._flyActionCard(ev.stopperId, 'STOP', '');
      } else if (ev.type === 'CLAN_CARD_PLAYED') {
        this._flyActionCard(ev.playerId, 'CLAN', ev.clanId);
      } else if (ev.type === 'DEAL_CLOSED' && ev.split) {
        this._flyPayoutBills(ev.split);
      }
    }
  }

  _syncPlayerStations(view) {
    // Clear previous station meshes cleanly
    while (this.seatGroup.children.length > 0) {
      this.seatGroup.remove(this.seatGroup.children[0]);
    }
    this.seatPosByPlayerId.clear();

    const players = view.players || [];
    const total = players.length;
    const myIdx = Math.max(0, players.findIndex((p) => p.id === view.viewerId));
    const vacSet = new Set(view.activeDeal?.vacationingClans || []);

    const woodHolderMat = new THREE.MeshStandardMaterial({ color: 0x2c170a, roughness: 0.42 });
    const billTopMat = new THREE.MeshStandardMaterial({
      map: getBanknoteTexture(),
      roughness: 0.52,
    });
    const billSideMat = new THREE.MeshStandardMaterial({ color: 0xc2d8be, roughness: 0.72 });
    const cardBackMat = new THREE.MeshStandardMaterial({
      map: getCardBackTexture(),
      roughness: 0.34,
    });
    const cardEdgeMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd8, roughness: 0.5 });

    for (let i = 0; i < total; i++) {
      const relIdx = (i - myIdx + total) % total;
      const p = players[i];
      const pose = getPlayerSeat3D(relIdx, total);
      this.seatPosByPlayerId.set(p.id, pose);

      const station = new THREE.Group();
      station.position.copy(pose.pos);
      station.rotation.y = pose.rotY;

      // A. Upright 3D Investor Standee Placards
      const pCount = p.placards.length;
      p.placards.forEach((clanId, idx) => {
        const xOff = (idx - (pCount - 1) / 2) * 1.48 - 1.1;
        const onVac = vacSet.has(`PLACARD:${clanId}`);

        // Wooden base stand
        const stand = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.14, 0.36), woodHolderMat);
        stand.position.set(xOff, 0.07, 0);
        stand.castShadow = true;
        stand.receiveShadow = true;
        station.add(stand);

        // Embossed placard board
        const placMat = new THREE.MeshStandardMaterial({
          map: getPlacardTexture(clanId, onVac),
          roughness: 0.38,
        });
        const cardBoard = new THREE.Mesh(
          new THREE.BoxGeometry(1.28, 0.8, 0.07),
          [woodHolderMat, woodHolderMat, woodHolderMat, woodHolderMat, placMat, placMat]
        );
        if (onVac) {
          // Laid flat on table when sent on vacation!
          cardBoard.rotation.x = -Math.PI / 2;
          cardBoard.position.set(xOff, 0.18, 0.25);
        } else {
          cardBoard.position.set(xOff, 0.5, 0);
        }
        cardBoard.castShadow = true;
        station.add(cardBoard);
      });

      // B. Growing 3D Stack of Green Paper Banknotes ($M)
      const billStacks = Math.min(14, Math.max(0, Math.ceil(p.money / 2)));
      for (let b = 0; b < billStacks; b++) {
        const bill = new THREE.Mesh(
          new THREE.BoxGeometry(1.08, 0.075, 0.56),
          [billSideMat, billSideMat, billTopMat, billSideMat, billSideMat, billSideMat]
        );
        const col = Math.floor(b / 7);
        const row = b % 7;
        bill.position.set(1.15 + col * 1.16, 0.04 + row * 0.078, 0.05);
        bill.rotation.y = ((row % 3) - 1) * 0.05;
        bill.castShadow = true;
        bill.receiveShadow = true;
        station.add(bill);
      }

      // C. Opponent Fanned 3D Card Backs (only for opponents, since viewer holds cards in bottom dock)
      if (relIdx !== 0 && p.handCount > 0) {
        const shown = Math.min(9, p.handCount);
        for (let c = 0; c < shown; c++) {
          const t = shown > 1 ? c / (shown - 1) - 0.5 : 0;
          const cardMesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.68, 0.98, 0.025),
            [cardEdgeMat, cardEdgeMat, cardEdgeMat, cardEdgeMat, cardBackMat, cardBackMat]
          );
          cardMesh.position.set(t * 1.45, 0.52, 0.92 + Math.abs(t) * 0.14);
          cardMesh.rotation.z = -t * 0.34;
          cardMesh.rotation.x = -0.18;
          cardMesh.castShadow = true;
          station.add(cardMesh);
        }
      }

      this.seatGroup.add(station);
    }
  }

  _startPawnHop(fromSpaceId, toSpaceId) {
    const start = this.pawnGroup.position.clone();
    const targetSpace = getSpaceWorldPos(toSpaceId);
    const end = new THREE.Vector3(targetSpace.x - 0.82, BOARD_TOP_Y + 0.07, targetSpace.z - 0.42);
    this.pawnHopAnim = { start, end, t: 0, dur: 0.62 };
  }

  _triggerDieRoll(faceValue) {
    const targetEuler = DIE_FACE_ROTATIONS[faceValue] || DIE_FACE_ROTATIONS[1];
    this.dieAnim = {
      t: 0,
      dur: 0.78,
      startRot: this.dieMesh.rotation.clone(),
      endRot: new THREE.Euler(
        targetEuler.x + Math.PI * 4,
        targetEuler.y + Math.PI * 2,
        targetEuler.z + Math.PI * 4
      ),
      finalEuler: targetEuler.clone(),
    };
  }

  _flyActionCard(actorId, cardType, clanId) {
    const pose = this.seatPosByPlayerId.get(actorId);
    const startPos = pose
      ? pose.pos.clone().add(new THREE.Vector3(0, 1.0, 0))
      : new THREE.Vector3(0, 1.5, 6);
    const endPos = new THREE.Vector3(
      (Math.random() - 0.5) * 1.1,
      BOARD_TOP_Y + 0.08 + this.discardGroup.children.length * 0.014,
      1.45 + (Math.random() - 0.5) * 0.45
    );

    const faceMat = new THREE.MeshStandardMaterial({
      map: getActionCardTexture(cardType, clanId),
      roughness: 0.32,
    });
    const backMat = new THREE.MeshStandardMaterial({
      map: getCardBackTexture(),
      roughness: 0.35,
    });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd8, roughness: 0.5 });
    const cardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.12, 0.024, 1.58),
      [edgeMat, edgeMat, faceMat, backMat, edgeMat, edgeMat]
    );
    cardMesh.rotation.y = (Math.random() - 0.5) * 0.45;
    cardMesh.castShadow = true;
    cardMesh.receiveShadow = true;

    // Keep discard pile tidy (cap 14 visible cards)
    if (this.discardGroup.children.length >= 14) {
      this.discardGroup.remove(this.discardGroup.children[0]);
    }
    this.discardGroup.add(cardMesh);
    this._spawnFlight(cardMesh, startPos, endPos, 0.55, 2.2, false);
  }

  _flyPayoutBills(split) {
    const billTopMat = new THREE.MeshStandardMaterial({ map: getBanknoteTexture(), roughness: 0.5 });
    const billSideMat = new THREE.MeshStandardMaterial({ color: 0xc2d8be, roughness: 0.7 });
    const origin = this.potCashGroup.position.clone().add(new THREE.Vector3(0, 0.3, 0));

    for (const [pid, amount] of Object.entries(split)) {
      if (!amount || amount <= 0) continue;
      const pose = this.seatPosByPlayerId.get(pid);
      if (!pose) continue;
      const bill = new THREE.Mesh(
        new THREE.BoxGeometry(1.08, 0.12, 0.56),
        [billSideMat, billSideMat, billTopMat, billSideMat, billSideMat, billSideMat]
      );
      bill.castShadow = true;
      this.scene.add(bill);
      const dest = pose.pos.clone().add(new THREE.Vector3(0, 0.4, 0));
      this._spawnFlight(bill, origin, dest, 0.72, 2.8, true);
    }
  }

  _spawnFlight(mesh, startPos, endPos, dur, arcHeight, removeOnEnd) {
    mesh.position.copy(startPos);
    this.flyingAnims.push({ mesh, startPos, endPos, t: 0, dur, arcHeight, removeOnEnd });
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.controls.maxDistance = this.camera.aspect < 0.95 ? 58.0 : 26.0;
      if (!this.lobbyOrbitMode) {
        const pose = this._getResponsivePreset(this.currentPresetName || 'tabletop');
        this.camera.position.copy(pose.pos);
        this.controls.target.copy(pose.target);
      }
    };
    window.addEventListener('resize', this._onResize);

    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.cameraTween = null;
    });

    dom.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactables, false);
      if (hits.length > 0) {
        const ud = hits[0].object.userData;
        dom.style.cursor = 'pointer';
        if (ud.kind === 'SPACE') {
          if (this.hoveredSpaceId !== ud.spaceId) {
            this.hoveredSpaceId = ud.spaceId;
            this.callbacks.onSpaceHover?.(ud.spaceId, e.clientX, e.clientY);
          } else {
            this.callbacks.onSpaceHover?.(ud.spaceId, e.clientX, e.clientY);
          }
          return;
        }
      } else {
        dom.style.cursor = 'grab';
      }
      if (this.hoveredSpaceId !== null) {
        this.hoveredSpaceId = null;
        this.callbacks.onSpaceHover?.(null, 0, 0);
      }
    });

    dom.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (dist > 7) return; // Dragged camera, not a click

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactables, false);
      if (hits.length === 0) return;

      const ud = hits[0].object.userData;
      if (ud.kind === 'DIE') {
        this.callbacks.onDieClick?.();
      } else if (ud.kind === 'DECK') {
        this.callbacks.onDeckClick?.();
      } else if (ud.kind === 'SPACE') {
        this.callbacks.onSpaceClick?.(ud.spaceId);
      }
    });
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    // Gentle executive showcase orbit behind Lobby overlay (wider radius on portrait mobile)
    if (this.lobbyOrbitMode) {
      const angle = elapsed * 0.14;
      const radius = this.camera.aspect < 0.95 ? 29.0 : 14.5;
      const height = this.camera.aspect < 0.95 ? 24.0 : 11.2;
      this.camera.position.set(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
      this.camera.lookAt(0, 0.2, 0);
    } else {
      if (this.cameraTween) {
        const tw = this.cameraTween;
        tw.t = Math.min(1, tw.t + dt / tw.dur);
        const ease = 1 - Math.pow(1 - tw.t, 3);
        this.camera.position.lerpVectors(tw.startPos, tw.endPos, ease);
        this.controls.target.lerpVectors(tw.startTarget, tw.endTarget, ease);
        if (tw.t >= 1) this.cameraTween = null;
      }
      this.controls.update();
    }

    // Pulse active space golden highlight & gently rotate brass Dollar Pawn medallion
    if (this.activeHighlightMat) {
      this.activeHighlightMat.emissiveIntensity = 0.55 + Math.sin(elapsed * 3.5) * 0.3;
    }
    if (this.pawnGroup && !this.pawnHopAnim) {
      this.pawnGroup.rotation.y = Math.sin(elapsed * 1.4) * 0.35;
    }

    // Parabolic 3D Dollar Pawn Hop
    if (this.pawnHopAnim) {
      const a = this.pawnHopAnim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const ease = a.t < 0.5 ? 2 * a.t * a.t : 1 - Math.pow(-2 * a.t + 2, 2) / 2;
      this.pawnGroup.position.lerpVectors(a.start, a.end, ease);
      this.pawnGroup.position.y += Math.sin(a.t * Math.PI) * 2.1;
      if (a.t >= 1) {
        this.pawnGroup.position.copy(a.end);
        this.pawnHopAnim = null;
      }
    }

    // Physics-Bouncing 3D Casino Die Roll
    if (this.dieAnim) {
      const d = this.dieAnim;
      d.t = Math.min(1, d.t + dt / d.dur);
      const ease = 1 - Math.pow(1 - d.t, 3);
      this.dieMesh.rotation.set(
        THREE.MathUtils.lerp(d.startRot.x, d.endRot.x, ease),
        THREE.MathUtils.lerp(d.startRot.y, d.endRot.y, ease),
        THREE.MathUtils.lerp(d.startRot.z, d.endRot.z, ease)
      );
      // Realistic two-bounce vertical parabola
      let bounceY = 0;
      if (d.t < 0.68) {
        bounceY = Math.sin((d.t / 0.68) * Math.PI) * 3.2;
      } else {
        bounceY = Math.sin(((d.t - 0.68) / 0.32) * Math.PI) * 0.7;
      }
      this.dieMesh.position.set(
        this.dieBasePos.x,
        this.dieBasePos.y + bounceY,
        this.dieBasePos.z
      );
      if (d.t >= 1) {
        this.dieMesh.position.copy(this.dieBasePos);
        this.dieMesh.rotation.copy(d.finalEuler);
        this.dieAnim = null;
      }
    }

    // Gliding 3D Brass BOSS Desk Plaque
    if (this.bossPlaqueAnim) {
      const b = this.bossPlaqueAnim;
      b.t = Math.min(1, b.t + dt / b.dur);
      const ease = 1 - Math.pow(1 - b.t, 3);
      this.bossPlaque.position.lerpVectors(b.startPos, b.endPos, ease);
      this.bossPlaque.position.y += Math.sin(b.t * Math.PI) * 1.4;
      this.bossPlaque.rotation.y = THREE.MathUtils.lerp(b.startRotY, b.endRotY, ease);
      if (b.t >= 1) this.bossPlaqueAnim = null;
    }

    // Flying 3D Cards, Closed Deal Tiles, and Payout Banknotes
    for (let i = this.flyingAnims.length - 1; i >= 0; i--) {
      const f = this.flyingAnims[i];
      f.t = Math.min(1, f.t + dt / f.dur);
      const ease = 1 - Math.pow(1 - f.t, 3);
      f.mesh.position.lerpVectors(f.startPos, f.endPos, ease);
      f.mesh.position.y += Math.sin(f.t * Math.PI) * f.arcHeight;
      if (f.t >= 1) {
        if (f.removeOnEnd) {
          this.scene.remove(f.mesh);
        } else {
          f.mesh.position.copy(f.endPos);
        }
        this.flyingAnims.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
