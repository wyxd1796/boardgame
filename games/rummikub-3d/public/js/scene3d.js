/**
 * Rummikub 3D Tabletop World & Interactive Animation Engine (Three.js)
 * - Mahogany & emerald-felt 3D tabletop with warm overhead spotlights & shadows
 * - Tactile beveled 3D ivory Bakelite tiles arranged cleanly into melds on the board
 * - Live meld validity glows (emerald/gold for valid, pulsing red for invalid, bright gold drop targets)
 * - Interactive 3D raycasting: click table tiles to lift/move/split, click melds to append, click felt to create new meld
 * - Physical shrinking 3D draw tile stack + opponent wooden 2-tier racks displaying real remaining tile counts
 * - Smooth parabolic 3D tile flight animations on placements and draws
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { validateMeld } from './engine.js';
import {
  getBadgeTexture,
  getTableFeltTexture,
  getTileBackTexture,
  getTileFaceTexture,
  getWoodTexture,
} from './textures.js';
import { sfx } from './audio.js';

const TILE_W = 0.78;
const TILE_H = 1.08;
const TILE_D = 0.16;

const BOARD_MIN_X = -6.3;
const BOARD_MAX_X = 6.3;
const BOARD_MIN_Z = -3.45;
const BOARD_MAX_Z = 3.25;

const POOL_POS = new THREE.Vector3(-4.65, 0.08, -5.65);

const CAMERA_PRESETS = {
  tabletop: { pos: new THREE.Vector3(0, 14.0, 12.0), target: new THREE.Vector3(0, 0, 0.35) },
  topdown: { pos: new THREE.Vector3(0, 19.2, 1.8), target: new THREE.Vector3(0, 0, -0.15) },
  closeup: { pos: new THREE.Vector3(0, 8.6, 8.8), target: new THREE.Vector3(0, 0, 0.45) },
};

function getSeatPose(relIdx, totalPlayers) {
  if (relIdx === 0) {
    return { pos: new THREE.Vector3(0, 0.15, 6.2), rotY: 0 };
  }
  if (totalPlayers === 2) {
    return { pos: new THREE.Vector3(0.9, 0.15, -5.75), rotY: Math.PI };
  }
  if (totalPlayers === 3) {
    return relIdx === 1
      ? { pos: new THREE.Vector3(-7.95, 0.15, 1.35), rotY: Math.PI / 2 }
      : { pos: new THREE.Vector3(7.95, 0.15, 1.35), rotY: -Math.PI / 2 };
  }
  // 4 players
  if (relIdx === 1) return { pos: new THREE.Vector3(-7.95, 0.15, 1.25), rotY: Math.PI / 2 };
  if (relIdx === 2) return { pos: new THREE.Vector3(1.1, 0.15, -5.75), rotY: Math.PI };
  return { pos: new THREE.Vector3(7.95, 0.15, 1.25), rotY: -Math.PI / 2 };
}

export class RummikubScene3D {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks || {};
    // Callbacks: { onBoardTileClick, onMeldSlotClick, onEmptyFeltClick, onDrawPoolClick, onHoverChange }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d11);
    this.scene.fog = new THREE.FogExp2(0x090d11, 0.018);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    const initPreset = this._getResponsivePreset('tabletop', w, h);
    this.camera.position.copy(initPreset.pos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.target.copy(initPreset.target);
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minPolarAngle = 0.08;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 42.0;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    this.currentPreset = 'tabletop';
    this.cameraTween = null;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.hoveredHit = null;

    this.interactables = [];
    this.flyingAnimations = [];
    this.tileMeshPositions = new Map(); // tileId -> Vector3 (for smooth animations)

    this.tileGeom = new THREE.BoxGeometry(TILE_W, TILE_D, TILE_H);
    this.sideMat = new THREE.MeshStandardMaterial({
      color: 0xe6dac0,
      roughness: 0.32,
      metalness: 0.04,
    });
    this.sideMatSelected = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x78350f,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.1,
    });

    this.boardGroup = new THREE.Group();
    this.poolGroup = new THREE.Group();
    this.racksGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.scene.add(this.boardGroup, this.poolGroup, this.racksGroup, this.fxGroup);

    this.invalidTrays = [];
    this.smartPulseTrays = [];
    this.trayByMeldIndex = new Map();
    this.dragHoverMeldIndex = null;
    this.selectedTileMeshes = [];

    this._setupLights();
    this._buildTable();
    this._bindEvents();

    this.clock = new THREE.Clock();
    this._disposed = false;
    this._animate();
  }

  _setupLights() {
    const ambient = new THREE.AmbientLight(0xfff4e0, 0.72);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfef9e7, 0x0b1c18, 0.45);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1d6, 1.55);
    key.position.set(5.5, 16, 7.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 36;
    key.shadow.camera.left = -13;
    key.shadow.camera.right = 13;
    key.shadow.camera.top = 10;
    key.shadow.camera.bottom = -10;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.35);
    rim.position.set(-9, 10, -8);
    this.scene.add(rim);

    const warmPool = new THREE.PointLight(0xfbbf24, 0.4, 24);
    warmPool.position.set(0, 7.5, 0.5);
    this.scene.add(warmPool);
  }

  _buildTable() {
    const feltTex = getTableFeltTexture();
    const woodTex = getWoodTexture();

    // Main emerald felt surface (clickable as empty felt drop zone)
    const feltGeo = new THREE.BoxGeometry(15.6, 0.24, 9.2);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.9,
      metalness: 0.02,
    });
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.position.set(0, -0.12, 0);
    feltMesh.receiveShadow = true;
    feltMesh.userData = { kind: 'emptyFelt' };
    this.feltMesh = feltMesh;
    this.scene.add(feltMesh);

    // Outer table deck under rails
    const deckGeo = new THREE.BoxGeometry(20.6, 0.55, 14.0);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.48,
      metalness: 0.08,
    });
    const deckMesh = new THREE.Mesh(deckGeo, woodMat);
    deckMesh.position.set(0, -0.42, 0);
    deckMesh.receiveShadow = true;
    this.scene.add(deckMesh);

    // Raised mahogany frame rails around felt
    const railMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x6b3a1e,
      roughness: 0.36,
      metalness: 0.1,
    });
    const railH = 0.36;
    const railT = 0.62;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(16.84, railH, railT), railMat);
    topRail.position.set(0, 0.06, -4.91);
    topRail.castShadow = true;
    topRail.receiveShadow = true;

    const botRail = new THREE.Mesh(new THREE.BoxGeometry(16.84, railH, railT), railMat);
    botRail.position.set(0, 0.06, 4.91);
    botRail.castShadow = true;
    botRail.receiveShadow = true;

    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(railT, railH, 9.2), railMat);
    leftRail.position.set(-8.11, 0.06, 0);
    leftRail.castShadow = true;
    leftRail.receiveShadow = true;

    const rightRail = new THREE.Mesh(new THREE.BoxGeometry(railT, railH, 9.2), railMat);
    rightRail.position.set(8.11, 0.06, 0);
    rightRail.castShadow = true;
    rightRail.receiveShadow = true;

    this.scene.add(topRail, botRail, leftRail, rightRail);

    // Brass corner inlays
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.25,
      metalness: 0.85,
    });
    const corners = [
      [-8.11, -4.91],
      [8.11, -4.91],
      [-8.11, 4.91],
      [8.11, 4.91],
    ];
    for (const [cx, cz] of corners) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.39, 0.68), brassMat);
      cap.position.set(cx, 0.065, cz);
      this.scene.add(cap);
    }
  }

  _bindEvents() {
    const el = this.renderer.domElement;

    this._onResize = () => {
      if (this._disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const prevAspect = this.camera.aspect;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      // Reframe smoothly if orientation or aspect changed significantly
      if (Math.abs(prevAspect - this.camera.aspect) > 0.12) {
        this.setCameraPreset(this.currentPreset);
      }
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this._onPointerMove = (e) => {
      const hit = this._raycast(e.clientX, e.clientY);
      const prev = this.hoveredHit;
      this.hoveredHit = hit;

      const same =
        prev?.object === hit?.object;
      if (!same) {
        if (hit && hit.object.userData.kind !== 'emptyFelt') {
          el.style.cursor = 'pointer';
        } else {
          el.style.cursor = 'default';
        }
        this.callbacks.onHoverChange?.(hit ? hit.object.userData : null, e.clientX, e.clientY);
      }
    };

    this._onPointerUp = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 8) return; // Was pan/orbit drag, not click

      const hit = this._raycast(e.clientX, e.clientY);
      if (!hit) return;
      const ud = hit.object.userData || {};

      if (ud.kind === 'boardTile') {
        this.callbacks.onBoardTileClick?.(ud.meldIndex, ud.tileIndex, ud.tileId);
      } else if (ud.kind === 'meldTray') {
        // Determine if user clicked closer to left or right half of the meld
        const localX = hit.point.x - ud.centerX;
        const side = localX < 0 ? 'start' : 'end';
        this.callbacks.onMeldSlotClick?.(ud.meldIndex, side);
      } else if (ud.kind === 'drawPool') {
        this.callbacks.onDrawPoolClick?.();
      } else if (ud.kind === 'emptyFelt') {
        this.callbacks.onEmptyFeltClick?.(hit.point);
      }
    };

    el.addEventListener('pointerdown', this._onPointerDown);
    el.addEventListener('pointermove', this._onPointerMove);
    el.addEventListener('pointerup', this._onPointerUp);
  }

  _raycast(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    // Check high-priority interactive meshes first (tiles, trays, pool)
    const hits = this.raycaster.intersectObjects(this.interactables, false);
    if (hits.length > 0) return hits[0];

    // Fall back to empty felt surface
    const feltHits = this.raycaster.intersectObject(this.feltMesh, false);
    if (feltHits.length > 0) return feltHits[0];

    return null;
  }

  /**
   * Public raycast helper used during Rack -> 3D Board drag-and-drop.
   * Returns { kind, meldIndex?, tileIndex?, side?, point? } or null.
   */
  pickAtScreenPoint(clientX, clientY) {
    const hit = this._raycast(clientX, clientY);
    if (!hit) return null;
    const ud = hit.object.userData || {};
    if (ud.kind === 'boardTile') {
      const tray = this.trayByMeldIndex.get(ud.meldIndex);
      const centerX = tray ? tray.userData.centerX : hit.point.x;
      return {
        kind: 'meld',
        meldIndex: ud.meldIndex,
        tileIndex: ud.tileIndex,
        side: hit.point.x < centerX ? 'start' : 'end',
      };
    }
    if (ud.kind === 'meldTray') {
      return {
        kind: 'meld',
        meldIndex: ud.meldIndex,
        side: hit.point.x < ud.centerX ? 'start' : 'end',
      };
    }
    if (ud.kind === 'drawPool') {
      return { kind: 'drawPool' };
    }
    if (ud.kind === 'emptyFelt') {
      return { kind: 'emptyFelt', point: hit.point };
    }
    return null;
  }

  setDragHoverMeld(meldIndex) {
    if (this.dragHoverMeldIndex === meldIndex) return;
    if (this.dragHoverMeldIndex !== null) {
      const prev = this.trayByMeldIndex.get(this.dragHoverMeldIndex);
      if (prev && prev.userData.baseScaleY) {
        prev.scale.set(1, 1, 1);
      }
    }
    this.dragHoverMeldIndex = meldIndex;
    if (meldIndex !== null) {
      const cur = this.trayByMeldIndex.get(meldIndex);
      if (cur) {
        cur.userData.baseScaleY = true;
        cur.scale.set(1.04, 1.8, 1.06);
      }
    }
  }

  /**
   * Adapt camera distance and target vertically so the full 3D table & melds fit cleanly
   * inside narrow portrait mobile viewports (aspect < 1.2) without cropping left/right or hiding behind the bottom dock.
   */
  _getResponsivePreset(name, wOverride, hOverride) {
    const base = CAMERA_PRESETS[name] || CAMERA_PRESETS.tabletop;
    const w = wOverride || this.container.clientWidth || window.innerWidth;
    const h = hOverride || this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);

    const pos = base.pos.clone();
    const target = base.target.clone();

    if (aspect < 1.35) {
      // Scale distance out proportionally as horizontal FOV narrows on portrait/tablet screens
      const zoomOut = Math.min(2.05, 1.35 / Math.max(0.46, aspect));
      const offset = pos.clone().sub(target).multiplyScalar(zoomOut);
      // On portrait phones, shift target slightly +Z so board appears higher above the bottom tile dock
      if (aspect < 0.85) {
        target.z += name === 'topdown' ? 1.45 : 1.15;
        // Tilt slightly more top-down on very narrow portrait screens for easier tapping on melds
        if (name === 'tabletop') {
          offset.y *= 1.12;
          offset.z *= 0.82;
        }
      }
      pos.copy(target).add(offset);
    }

    return { pos, target };
  }

  setCameraPreset(name) {
    const preset = this._getResponsivePreset(name);
    this.currentPreset = name;
    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos: preset.pos.clone(),
      startTarget: this.controls.target.clone(),
      endTarget: preset.target.clone(),
      t: 0,
      duration: 0.48,
    };
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry && child.geometry !== this.tileGeom) {
        child.geometry.dispose();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m !== this.sideMat && m !== this.sideMatSelected) {
            m.dispose();
          }
        }
      }
    }
  }

  _makeTileMaterials(tile, options = {}) {
    const faceTex = getTileFaceTexture(tile, options);
    const backTex = getTileBackTexture();
    const side = options.isSelected ? this.sideMatSelected : this.sideMat;
    const topMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.24,
      metalness: 0.04,
      emissive: options.isSelected ? new THREE.Color(0x92400e) : new THREE.Color(0x000000),
      emissiveIntensity: options.isSelected ? 0.22 : 0,
    });
    const botMat = new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: 0.42,
      metalness: 0.02,
    });
    // BoxGeometry faces: +X, -X, +Y (top face), -Y (bottom back), +Z, -Z
    return [side, side, topMat, botMat, side, side];
  }

  /**
   * Compute clean row-packed 3D coordinates for every meld on the board.
   */
  _computeMeldLayout(board) {
    const maxWidth = BOARD_MAX_X - BOARD_MIN_X;
    const gapBetweenTiles = 0.045;
    const meldPadX = 0.26;
    const gapBetweenMeldsX = 0.46;

    const meldDims = board.map((m) => {
      const count = Math.max(1, m.tiles.length);
      const w = count * TILE_W + Math.max(0, count - 1) * gapBetweenTiles + meldPadX * 2;
      return { width: w, count };
    });

    // Pack into rows
    const rows = [];
    let currentRow = [];
    let currentW = 0;

    for (let i = 0; i < board.length; i++) {
      const w = meldDims[i].width;
      const addW = currentRow.length === 0 ? w : gapBetweenMeldsX + w;
      if (currentRow.length > 0 && currentW + addW > maxWidth) {
        rows.push({ items: currentRow, totalW: currentW });
        currentRow = [i];
        currentW = w;
      } else {
        currentRow.push(i);
        currentW += addW;
      }
    }
    if (currentRow.length > 0) {
      rows.push({ items: currentRow, totalW: currentW });
    }

    const rowCount = rows.length;
    const availH = BOARD_MAX_Z - BOARD_MIN_Z;
    let scale = 1.0;
    const baseRowH = TILE_H + 0.56;
    if (rowCount * baseRowH > availH) {
      scale = Math.max(0.68, availH / (rowCount * baseRowH));
    }

    const rowH = baseRowH * scale;
    const totalH = rowCount * rowH;
    const startZ = (BOARD_MIN_Z + BOARD_MAX_Z) / 2 - totalH / 2 + rowH / 2;

    const placements = new Array(board.length);

    rows.forEach((row, rIdx) => {
      const z = startZ + rIdx * rowH;
      const scaledTotalW = row.totalW * scale;
      let cursorX = -scaledTotalW / 2;

      row.items.forEach((mIdx) => {
        const w = meldDims[mIdx].width * scale;
        const centerX = cursorX + w / 2;
        const count = board[mIdx].tiles.length;
        const stepX = (TILE_W + gapBetweenTiles) * scale;
        const firstTileX = centerX - ((count - 1) * stepX) / 2;

        const tilePositions = [];
        for (let ti = 0; ti < count; ti++) {
          tilePositions.push(new THREE.Vector3(firstTileX + ti * stepX, TILE_D / 2 + 0.03, z));
        }

        placements[mIdx] = {
          centerX,
          z,
          trayW: w,
          trayH: (TILE_H + 0.34) * scale,
          scale,
          tilePositions,
        };

        cursorX += w + gapBetweenMeldsX * scale;
      });
    });

    return placements;
  }

  /**
   * Synchronize the full 3D tabletop scene from current game/draft state.
   * params: {
   *   board: Array<{ id, tiles }>,
   *   poolCount: number,
   *   players: Array,
   *   viewerId: string,
   *   currentPlayerId: string,
   *   draftNewTileIds: Set<string>,
   *   selectedBoardTile: { meldIndex, tileIndex, tileId } | null,
   *   hasSelectionToDrop: boolean,
   *   canInteractBoard: boolean,
   * }
   */
  syncState(params) {
    const {
      board = [],
      poolCount = 0,
      players = [],
      viewerId,
      currentPlayerId,
      draftNewTileIds = new Set(),
      selectedBoardTile = null,
      hasSelectionToDrop = false,
      canInteractBoard = false,
      smartTargetMap = new Map(),
    } = params;

    this._clearGroup(this.boardGroup);
    this._clearGroup(this.poolGroup);
    this._clearGroup(this.racksGroup);
    this.interactables = [];
    this.invalidTrays = [];
    this.smartPulseTrays = [];
    this.trayByMeldIndex.clear();
    this.dragHoverMeldIndex = null;
    this.selectedTileMeshes = [];

    const prevTilePositions = new Map(this.tileMeshPositions);
    this.tileMeshPositions.clear();

    // 1. Render 3D Board Melds
    const layout = this._computeMeldLayout(board);

    board.forEach((meld, mIdx) => {
      const p = layout[mIdx];
      if (!p) return;

      const v = validateMeld(meld.tiles);
      const isValid = v.valid;

      // Glowing felt tray underneath each meld
      const trayGeo = new THREE.BoxGeometry(p.trayW, 0.03, p.trayH);
      const smartKind = canInteractBoard ? smartTargetMap.get(mIdx) : null;

      let trayColor = isValid ? 0x166534 : 0x991b1b;
      let trayEmissive = isValid ? 0x064e3b : 0x7f1d1d;
      let trayOpacity = isValid ? 0.42 : 0.72;
      let trayIntensity = isValid ? 0.25 : 0.55;

      if (smartKind === 'jokerSwap') {
        trayColor = 0xa855f7;
        trayEmissive = 0x7e22ce;
        trayOpacity = 0.78;
        trayIntensity = 0.75;
      } else if (smartKind === 'merge' || smartKind === 'split') {
        trayColor = 0x10b981;
        trayEmissive = 0x059669;
        trayOpacity = 0.76;
        trayIntensity = 0.72;
      } else if (hasSelectionToDrop && canInteractBoard) {
        trayColor = isValid ? 0xb45309 : 0xbe123c;
        trayEmissive = isValid ? 0x92400e : 0x881337;
        trayOpacity = 0.56;
      }

      const trayMat = new THREE.MeshStandardMaterial({
        color: trayColor,
        emissive: trayEmissive,
        emissiveIntensity: trayIntensity,
        transparent: true,
        opacity: trayOpacity,
        roughness: 0.65,
      });

      const tray = new THREE.Mesh(trayGeo, trayMat);
      tray.position.set(p.centerX, 0.016, p.z);
      tray.receiveShadow = true;
      tray.userData = {
        kind: 'meldTray',
        meldIndex: mIdx,
        centerX: p.centerX,
        valid: isValid,
        smartKind,
      };
      this.boardGroup.add(tray);
      this.interactables.push(tray);
      this.trayByMeldIndex.set(mIdx, tray);

      if (!isValid) {
        this.invalidTrays.push(tray);
      } else if (smartKind) {
        this.smartPulseTrays.push(tray);
      }

      // Render each 3D tile in the meld
      meld.tiles.forEach((tile, tIdx) => {
        const pos = p.tilePositions[tIdx];
        const isSel =
          selectedBoardTile &&
          selectedBoardTile.meldIndex === mIdx &&
          selectedBoardTile.tileIndex === tIdx;
        const isNew = draftNewTileIds.has(tile.id);

        const mats = this._makeTileMaterials(tile, { isNew, isSelected: isSel });
        const mesh = new THREE.Mesh(this.tileGeom, mats);
        mesh.scale.setScalar(p.scale);
        mesh.position.copy(pos);
        if (isSel) {
          mesh.position.y += 0.28;
          this.selectedTileMeshes.push({ mesh, baseY: pos.y + 0.28 });
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = {
          kind: 'boardTile',
          meldIndex: mIdx,
          tileIndex: tIdx,
          tileId: tile.id,
          tile,
          isNew,
        };
        this.boardGroup.add(mesh);
        this.interactables.push(mesh);
        this.tileMeshPositions.set(tile.id, pos.clone());

        // Subtle lift-in animation for brand-new tiles appearing on board
        if (!prevTilePositions.has(tile.id) && isNew) {
          this.spawnTileFlight(
            new THREE.Vector3(0, 0.6, 5.4),
            pos.clone(),
            tile,
            0.24,
            p.scale
          );
        }
      });
    });

    // 2. Render 3D Shrinking Draw Pile on the left wooden apron
    this._buildDrawPool(poolCount, canInteractBoard);

    // 3. Render Opponent & Player 3D Wooden Racks
    this._buildPlayerRacks(players, viewerId, currentPlayerId);
  }

  _buildDrawPool(poolCount, canClick) {
    const woodTex = getWoodTexture();
    // Small mahogany tile tray base
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.14, 2.5),
      new THREE.MeshStandardMaterial({ map: woodTex, color: 0x5c3018, roughness: 0.45 })
    );
    base.position.set(POOL_POS.x, 0.06, POOL_POS.z);
    base.receiveShadow = true;
    base.castShadow = true;
    base.userData = { kind: 'drawPool', poolCount };
    this.poolGroup.add(base);
    this.interactables.push(base);

    // Physical stacked face-down tiles (up to 4 neat mini stacks representing poolCount)
    const visualTiles = Math.min(poolCount, 28);
    const backMat = new THREE.MeshStandardMaterial({
      map: getTileBackTexture(),
      roughness: 0.35,
    });
    const poolMats = [this.sideMat, this.sideMat, backMat, this.sideMat, this.sideMat, this.sideMat];

    const stackOffsets = [
      [-0.46, -0.58],
      [0.46, -0.58],
      [-0.46, 0.58],
      [0.46, 0.58],
    ];

    for (let i = 0; i < visualTiles; i++) {
      const sIdx = i % 4;
      const layer = Math.floor(i / 4);
      const [ox, oz] = stackOffsets[sIdx];
      const m = new THREE.Mesh(this.tileGeom, poolMats);
      m.scale.setScalar(0.84);
      m.position.set(
        POOL_POS.x + ox + ((i * 17) % 5 - 2) * 0.012,
        0.19 + layer * (TILE_D * 0.85),
        POOL_POS.z + oz + ((i * 13) % 5 - 2) * 0.012
      );
      m.rotation.y = ((i % 7) - 3) * 0.025;
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { kind: 'drawPool', poolCount };
      this.poolGroup.add(m);
      this.interactables.push(m);
    }

    // Floating count badge sprite above draw pool
    const badgeTex = getBadgeTexture(
      `타일 더미`,
      poolCount > 0 ? `${poolCount}장 남음${canClick ? ' · 클릭 뽑기' : ''}` : '더미 소진 (패스)',
      canClick ? '#fde047' : '#d4af37',
      canClick
    );
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false })
    );
    sprite.position.set(POOL_POS.x, 1.85, POOL_POS.z);
    sprite.scale.set(2.55, 0.85, 1);
    sprite.userData = { kind: 'drawPool', poolCount };
    this.poolGroup.add(sprite);
    this.interactables.push(sprite);
  }

  _buildPlayerRacks(players, viewerId, currentPlayerId) {
    if (!players || players.length === 0) return;
    const viewerIdx = Math.max(
      0,
      players.findIndex((p) => p.id === viewerId)
    );
    const woodTex = getWoodTexture();
    const backMat = new THREE.MeshStandardMaterial({
      map: getTileBackTexture(),
      roughness: 0.35,
    });
    const backMats = [this.sideMat, this.sideMat, backMat, backMat, this.sideMat, this.sideMat];

    players.forEach((player, idx) => {
      const relIdx = (idx - viewerIdx + players.length) % players.length;
      if (relIdx === 0) return; // Viewer's own rack is tactilely displayed in the bottom HUD dock

      const pose = getSeatPose(relIdx, players.length);
      const isTurn = player.id === currentPlayerId;
      const group = new THREE.Group();
      group.position.copy(pose.pos);
      group.rotation.y = pose.rotY;

      // Mahogany 3D tile rack stand
      const rackMat = new THREE.MeshStandardMaterial({
        map: woodTex,
        color: isTurn ? 0x854d0e : 0x5c3018,
        emissive: isTurn ? 0x713f12 : 0x000000,
        emissiveIntensity: isTurn ? 0.38 : 0,
        roughness: 0.4,
      });

      const rackW = 6.2;
      const baseBar = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.16, 0.9), rackMat);
      baseBar.position.set(0, 0.08, 0);
      baseBar.castShadow = true;
      baseBar.receiveShadow = true;
      group.add(baseBar);

      const backRest = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.85, 0.12), rackMat);
      backRest.position.set(0, 0.45, 0.36);
      backRest.rotation.x = -0.22;
      backRest.castShadow = true;
      group.add(backRest);

      // Stand face-down 3D ivory tiles on opponent's rack matching their exact tileCount
      const shown = Math.min(player.tileCount || 0, 22);
      const perRow = Math.min(11, shown);
      for (let i = 0; i < shown; i++) {
        const row = Math.floor(i / 11);
        const col = i % 11;
        const rowLen = row === 0 ? perRow : shown - 11;
        const step = 0.5;
        const x = (col - (rowLen - 1) / 2) * step;
        const tMesh = new THREE.Mesh(this.tileGeom, backMats);
        tMesh.scale.set(0.58, 0.8, 0.65);
        tMesh.rotation.x = Math.PI / 2 - 0.22;
        tMesh.position.set(x, 0.42 + row * 0.32, 0.14 - row * 0.24);
        tMesh.castShadow = true;
        group.add(tMesh);
      }

      // Floating nameplate positioned slightly inward toward table so it never clips viewport edges
      const statusText = `${player.tileCount}장 · ${player.hasInitialMeld ? '등록완료' : '30점 대기'}`;
      const badgeTex = getBadgeTexture(player.name, statusText, '#d4af37', isTurn);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: badgeTex, transparent: true })
      );
      sprite.position.set(0, 1.45, -0.75);
      sprite.scale.set(2.6, 0.86, 1);
      group.add(sprite);

      this.racksGroup.add(group);
    });
  }

  /**
   * Spawn a parabolic 3D flying tile animation from start -> end.
   */
  spawnTileFlight(startPos, endPos, tile, duration = 0.34, scale = 1.0, playSound = false) {
    const mats = tile
      ? this._makeTileMaterials(tile)
      : [
          this.sideMat,
          this.sideMat,
          new THREE.MeshStandardMaterial({ map: getTileBackTexture(), roughness: 0.35 }),
          this.sideMat,
          this.sideMat,
          this.sideMat,
        ];
    const mesh = new THREE.Mesh(this.tileGeom, mats);
    mesh.scale.setScalar(scale);
    mesh.position.copy(startPos);
    mesh.castShadow = true;
    this.fxGroup.add(mesh);

    this.flyingAnimations.push({
      mesh,
      start: startPos.clone(),
      end: endPos.clone(),
      t: 0,
      duration,
      arcHeight: 1.85,
      playSound,
    });
  }

  /**
   * Animate events coming from server/engine (AI or opponent plays / draws).
   */
  animateEvents(events, players, viewerId) {
    if (!Array.isArray(events) || events.length === 0) return;
    const viewerIdx = Math.max(0, players.findIndex((p) => p.id === viewerId));

    for (const ev of events) {
      const pIdx = players.findIndex((p) => p.id === ev.playerId);
      if (pIdx < 0) continue;
      const relIdx = (pIdx - viewerIdx + players.length) % players.length;
      const seatPos = getSeatPose(relIdx, players.length).pos.clone().add(new THREE.Vector3(0, 0.7, 0));

      if (ev.type === 'TILE_DRAWN') {
        this.spawnTileFlight(
          POOL_POS.clone().add(new THREE.Vector3(0, 0.7, 0)),
          seatPos,
          null,
          0.38,
          0.85,
          true
        );
      } else if (ev.type === 'TILES_PLACED' && relIdx !== 0) {
        const ids = ev.placedTileIds || [];
        ids.slice(0, 6).forEach((tid, idx) => {
          const target = this.tileMeshPositions.get(tid) || new THREE.Vector3(0, 0.2, 0);
          setTimeout(() => {
            this.spawnTileFlight(seatPos, target, null, 0.34, 0.9, idx === 0);
          }, idx * 55);
        });
      }
    }
  }

  _animate() {
    if (this._disposed) return;
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // Smooth camera preset tween
    if (this.cameraTween) {
      const tw = this.cameraTween;
      tw.t = Math.min(1, tw.t + dt / tw.duration);
      const ease = 1 - Math.pow(1 - tw.t, 3);
      this.camera.position.lerpVectors(tw.startPos, tw.endPos, ease);
      this.controls.target.lerpVectors(tw.startTarget, tw.endTarget, ease);
      if (tw.t >= 1) this.cameraTween = null;
    }

    // Gentle pulse on invalid meld trays & smart valid-drop highlight trays
    if (this.invalidTrays.length > 0) {
      const pulse = 0.45 + Math.sin(elapsed * 6.5) * 0.28;
      for (const tray of this.invalidTrays) {
        tray.material.emissiveIntensity = pulse;
      }
    }
    if (this.smartPulseTrays.length > 0) {
      const pulse = 0.62 + Math.sin(elapsed * 5.2) * 0.32;
      for (const tray of this.smartPulseTrays) {
        tray.material.emissiveIntensity = pulse;
      }
    }

    // Gentle levitation bob on currently selected board tile
    if (this.selectedTileMeshes.length > 0) {
      const bob = Math.sin(elapsed * 4.5) * 0.055;
      for (const item of this.selectedTileMeshes) {
        item.mesh.position.y = item.baseY + bob;
      }
    }

    // Parabolic flying tiles
    for (let i = this.flyingAnimations.length - 1; i >= 0; i--) {
      const a = this.flyingAnimations[i];
      a.t += dt / a.duration;
      if (a.t >= 1) {
        if (a.playSound) sfx.tileClack();
        this.fxGroup.remove(a.mesh);
        const mats = Array.isArray(a.mesh.material) ? a.mesh.material : [a.mesh.material];
        mats.forEach((m) => {
          if (m !== this.sideMat && m !== this.sideMatSelected) m.dispose();
        });
        this.flyingAnimations.splice(i, 1);
      } else {
        const u = a.t;
        const pos = new THREE.Vector3().lerpVectors(a.start, a.end, u);
        pos.y += Math.sin(u * Math.PI) * a.arcHeight;
        a.mesh.position.copy(pos);
        a.mesh.rotation.x = Math.sin(u * Math.PI) * 0.45;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this._disposed = true;
    window.removeEventListener('resize', this._onResize);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this._onPointerDown);
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerup', this._onPointerUp);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
