/**
 * Splendor 3D Tabletop World & Physics-Inspired Animation Engine (Three.js)
 * Renders the physical mahogany & emerald felt gaming table, stacked poker-chip tokens,
 * 3D shrinking card decks, 12 market cards, noble plaques, player playmats,
 * interactive raycasting, hover lifts, and parabolic Bezier flight animations.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CARDS_BY_ID, COLORS, GEM_META, TOKENS } from './data.js';
import { canAffordCard } from './engine.js';
import {
  getBankCountBadgeTexture,
  getCardBackTexture,
  getCardBorderGlowTexture,
  getCardFaceTexture,
  getNobleTexture,
  getTableFeltTexture,
  getTokenEdgeTexture,
  getTokenTopTexture,
  getWoodTexture,
} from './textures.js';
import { sfx } from './audio.js';

const CARD_W = 1.48;
const CARD_H = 2.08;
const CARD_D = 0.028;

const NOBLE_S = 1.46;
const NOBLE_D = 0.07;

const CHIP_R = 0.44;
const CHIP_H = 0.115;

// Exact board coordinates matching Section 3 layout:
// Nobles on top -> 3 rows (Tier 3 top, Tier 2 mid, Tier 1 bot) -> 6 Gem stacks below
export const BOARD_LAYOUT = {
  deckX: -4.45,
  marketXs: [-2.35, -0.55, 1.25, 3.05],
  tierZs: { 3: -2.05, 2: 0.25, 1: 2.55 },
  nobleZ: -4.25,
  bankZ: 4.55,
  bankXs: {
    white: -4.0,
    blue: -2.4,
    green: -0.8,
    red: 0.8,
    black: 2.4,
    gold: 4.0,
  },
};

// Physical seat anchors on the tabletop for flying chips/cards/nobles
function getSeatAnchor(relativeIdx, totalPlayers) {
  // relativeIdx 0 is always the viewer (bottom near edge)
  if (relativeIdx === 0) return new THREE.Vector3(0, 0.2, 6.45);
  if (totalPlayers === 2) {
    return new THREE.Vector3(0, 0.2, -6.45);
  }
  if (totalPlayers === 3) {
    return relativeIdx === 1
      ? new THREE.Vector3(-7.6, 0.2, -2.5)
      : new THREE.Vector3(7.6, 0.2, -2.5);
  }
  // 4 players
  if (relativeIdx === 1) return new THREE.Vector3(-8.0, 0.2, 0.2);
  if (relativeIdx === 2) return new THREE.Vector3(0, 0.2, -6.5);
  return new THREE.Vector3(8.0, 0.2, 0.2);
}

const CAMERA_PRESETS = {
  tabletop: { pos: new THREE.Vector3(0, 12.2, 9.6), target: new THREE.Vector3(0, 0, 0.65) },
  topdown: { pos: new THREE.Vector3(0, 16.5, 1.8), target: new THREE.Vector3(0, 0, 0.25) },
  closeup: { pos: new THREE.Vector3(0, 7.6, 8.8), target: new THREE.Vector3(0, 0, 2.2) },
};

export class SplendorScene3D {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks; // { onCardClick, onDeckClick, onSupplyClick, onNobleClick, onHoverChange }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0e13);
    this.scene.fog = new THREE.FogExp2(0x0b0e13, 0.022);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 80);
    this.camera.position.copy(CAMERA_PRESETS.tabletop.pos);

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
    this.controls.target.copy(CAMERA_PRESETS.tabletop.target);
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minPolarAngle = 0.08;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 21;
    // Left-click is reserved for picking cards & chips; right-drag orbits, middle-drag pans!
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    this.currentPresetName = 'tabletop';
    this.cameraLerp = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);
    this.pointerDownPos = { x: 0, y: 0 };
    this.activePointerCount = 0;

    this.interactiveObjects = [];
    this.hoveredObject = null;
    this.activeAnimations = [];
    this.dustParticles = null;

    // Board entity groups
    this.marketGroup = new THREE.Group();
    this.deckGroup = new THREE.Group();
    this.nobleGroup = new THREE.Group();
    this.bankGroup = new THREE.Group();
    this.playerMatGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();

    this.scene.add(
      this.marketGroup,
      this.deckGroup,
      this.nobleGroup,
      this.bankGroup,
      this.playerMatGroup,
      this.fxGroup
    );

    // Reusable geometries
    this.cardGeo = new THREE.BoxGeometry(CARD_W, CARD_D, CARD_H);
    this.cardGlowGeo = new THREE.PlaneGeometry(CARD_W + 0.28, CARD_H + 0.28);
    this.nobleGeo = new THREE.BoxGeometry(NOBLE_S, NOBLE_D, NOBLE_S);
    this.chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R * 1.02, CHIP_H, 36);
    this.glowRingGeo = new THREE.RingGeometry(CHIP_R * 1.06, CHIP_R * 1.24, 36);

    // Cached card edge & affordable border glow materials
    this.cardEdgeMat = new THREE.MeshStandardMaterial({ color: 0xebe0c6, roughness: 0.7 });
    this.affordableCardEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xf9e7a2,
      emissive: 0xf5c542,
      emissiveIntensity: 0.63,
      roughness: 0.3,
      metalness: 0.38,
    });
    this.cardGlowTex = getCardBorderGlowTexture();
    this.affordableGlows = [];
    this.nobleEdgeMat = new THREE.MeshStandardMaterial({ color: 0xc89b3c, roughness: 0.35, metalness: 0.65 });

    // State caches for visual updates
    this.lastView = null;
    this.selectedTokens = []; // array of color strings currently picked in hand
    this.marketCardMeshes = {}; // `${tier}-${slot}` -> mesh
    this.bankStacks = {}; // color -> { chips: Mesh[], baseRing: Mesh, badgePos }
    this.deckMeshes = {}; // tier -> group
    this.nobleMeshes = {}; // nobleId -> mesh
    this.clock = new THREE.Clock();

    this._buildEnvironment();
    this._buildTable();
    this._applyResponsiveCamera(true);
    this._bindEvents();
    this._animate();
  }

  /** Computes responsive camera position & FOV so full board fits cleanly on portrait phones & tablets */
  _getResponsivePreset(name) {
    const base = CAMERA_PRESETS[name] || CAMERA_PRESETS.tabletop;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);

    if (aspect >= 1.15) {
      return {
        pos: base.pos.clone(),
        target: base.target.clone(),
        fov: 42,
        maxDist: 21,
      };
    }

    // Portrait / narrow tablet: widen FOV slightly and pull back along view ray so 5 columns + 6 chips fit
    const scale = THREE.MathUtils.clamp(1.22 / Math.max(0.42, aspect), 1.05, 1.92);
    const target = base.target.clone();
    // Shift target slightly down on portrait so top score strip & bottom dock frame the board nicely
    target.z += name === 'topdown' ? 0.5 : 0.85;
    const offset = base.pos.clone().sub(base.target).multiplyScalar(scale);
    if (name === 'tabletop') {
      // Slightly steeper angle on portrait for superior card & cost legibility
      offset.y *= 1.08;
      offset.z *= 0.88;
    }
    return {
      pos: target.clone().add(offset),
      target,
      fov: aspect < 0.75 ? 47 : 44,
      maxDist: Math.max(24, offset.length() * 1.35),
    };
  }

  _applyResponsiveCamera(immediate = false) {
    const rp = this._getResponsivePreset(this.currentPresetName);
    this.camera.fov = rp.fov;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = rp.maxDist;

    if (immediate) {
      this.camera.position.copy(rp.pos);
      this.controls.target.copy(rp.target);
      this.controls.update();
    } else {
      this.cameraLerp = {
        startPos: this.camera.position.clone(),
        endPos: rp.pos,
        startTarget: this.controls.target.clone(),
        endTarget: rp.target,
        t: 0,
        duration: 0.55,
      };
    }
  }

  _buildEnvironment() {
    // Warm overhead Renaissance chandelier key light
    const ambient = new THREE.AmbientLight(0xffe9c7, 0.52);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xfff1d6, 0x0e211b, 0.45);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.55);
    keyLight.position.set(2.5, 14, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -11;
    keyLight.shadow.camera.right = 11;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // Warm tabletop focal spotlight
    const spot = new THREE.PointLight(0xffcf87, 18, 24, 1.5);
    spot.position.set(0, 7.2, 0.5);
    this.scene.add(spot);

    // Cool rim light for metallic highlights on gems & gold trims
    const rimLight = new THREE.DirectionalLight(0x7aa9ff, 0.45);
    rimLight.position.set(-8, 6, -9);
    this.scene.add(rimLight);

    // Floating warm dust motes in the chandelier beam
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 16;
      positions[i * 3 + 1] = 0.5 + Math.random() * 6.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 12;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xffe4a0,
      size: 0.055,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.dustParticles = new THREE.Points(pGeo, pMat);
    this.scene.add(this.dustParticles);
  }

  _buildTable() {
    // Velvet emerald felt tabletop
    const feltGeo = new THREE.BoxGeometry(15.2, 0.36, 12.6);
    const feltMat = new THREE.MeshStandardMaterial({
      map: getTableFeltTexture(),
      roughness: 0.92,
      metalness: 0.03,
    });
    const felt = new THREE.Mesh(feltGeo, feltMat);
    felt.position.set(0, -0.18, 0.3);
    felt.receiveShadow = true;
    this.scene.add(felt);

    // Mahogany wood rails framing the velvet surface
    const woodMat = new THREE.MeshStandardMaterial({
      map: getWoodTexture(),
      roughness: 0.38,
      metalness: 0.08,
    });
    const railH = 0.56;
    const railThick = 0.72;
    const rails = [
      { w: 16.64, d: railThick, x: 0, z: -6.35 },
      { w: 16.64, d: railThick, x: 0, z: 6.95 },
      { w: railThick, d: 12.6, x: -7.96, z: 0.3 },
      { w: railThick, d: 12.6, x: 7.96, z: 0.3 },
    ];
    for (const r of rails) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, railH, r.d), woodMat);
      mesh.position.set(r.x, -0.1, r.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // Brass corner inlays
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.28,
      metalness: 0.85,
    });
    const corners = [
      [-7.96, -6.35],
      [7.96, -6.35],
      [-7.96, 6.95],
      [7.96, 6.95],
    ];
    for (const [cx, cz] of corners) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.6, 0.84), brassMat);
      cap.position.set(cx, -0.09, cz);
      this.scene.add(cap);
    }

    // Subtle brass-inlaid slot outlines on felt for 12 market cards & 3 decks
    const slotMat = new THREE.MeshBasicMaterial({
      color: 0xd4af37,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
    });
    const makeSlotFrame = (x, z, w, h) => {
      const edges = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w + 0.08, h + 0.08));
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.25 })
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.006, z);
      this.scene.add(line);
    };

    for (const tier of [1, 2, 3]) {
      const z = BOARD_LAYOUT.tierZs[tier];
      makeSlotFrame(BOARD_LAYOUT.deckX, z, CARD_W, CARD_H);
      for (let s = 0; s < 4; s++) {
        makeSlotFrame(BOARD_LAYOUT.marketXs[s], z, CARD_W, CARD_H);
      }
    }

    // Brass bank chip cradles along the gem bank row
    for (const token of TOKENS) {
      const x = BOARD_LAYOUT.bankXs[token];
      const z = BOARD_LAYOUT.bankZ;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(CHIP_R * 1.02, CHIP_R * 1.18, 36),
        new THREE.MeshBasicMaterial({
          color: GEM_META[token].threeColor,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, 0.008, z);
      this.scene.add(ring);
    }
  }

  setCameraPreset(name) {
    if (!CAMERA_PRESETS[name]) return;
    this.currentPresetName = name;
    this._applyResponsiveCamera(false);
  }

  /** Creates a 3D development card mesh */
  _createCardMesh(cardId, faceUp = true, tierOverride = null, affordable = false) {
    const tier = tierOverride ?? CARDS_BY_ID[cardId].tier;
    const faceTex = cardId ? getCardFaceTexture(cardId) : getCardBackTexture(tier);
    const backTex = getCardBackTexture(tier);

    // BoxGeometry material order: +x, -x, +y (top), -y (bottom), +z, -z
    const topMat = new THREE.MeshStandardMaterial({
      map: faceUp ? faceTex : backTex,
      roughness: 0.32,
      metalness: 0.06,
    });
    const botMat = new THREE.MeshStandardMaterial({
      map: faceUp ? backTex : faceTex,
      roughness: 0.4,
      metalness: 0.05,
    });
    const edgeMat = affordable ? this.affordableCardEdgeMat : this.cardEdgeMat;
    const materials = [
      edgeMat,
      edgeMat,
      topMat,
      botMat,
      edgeMat,
      edgeMat,
    ];
    const mesh = new THREE.Mesh(this.cardGeo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Creates a single weighted 3D poker-chip token mesh */
  _createChipMesh(color) {
    const topTex = getTokenTopTexture(color);
    const edgeTex = getTokenEdgeTexture(color);
    const edgeMat = new THREE.MeshStandardMaterial({
      map: edgeTex,
      roughness: 0.34,
      metalness: color === 'gold' ? 0.55 : 0.14,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.28,
      metalness: color === 'gold' ? 0.62 : 0.18,
    });
    const mesh = new THREE.Mesh(this.chipGeo, [edgeMat, faceMat, faceMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Creates a thick beveled 3D Noble plaque mesh */
  _createNobleMesh(nobleId) {
    const topTex = getNobleTexture(nobleId);
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.34,
      metalness: 0.22,
    });
    const materials = [
      this.nobleEdgeMat,
      this.nobleEdgeMat,
      topMat,
      this.nobleEdgeMat,
      this.nobleEdgeMat,
      this.nobleEdgeMat,
    ];
    const mesh = new THREE.Mesh(this.nobleGeo, materials);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Spawns a parabolic flying 3D chip animation */
  animateChipFlight(color, fromPos, toPos, delay = 0) {
    const chip = this._createChipMesh(color);
    chip.position.copy(fromPos);
    chip.visible = false;
    this.fxGroup.add(chip);

    this.activeAnimations.push({
      mesh: chip,
      elapsed: -delay,
      duration: 0.52,
      from: fromPos.clone(),
      to: toPos.clone(),
      arcHeight: 2.2 + Math.random() * 0.7,
      spinX: (Math.random() > 0.5 ? 1 : -1) * Math.PI * 2,
      spinY: (Math.random() - 0.5) * 4,
      onStart: () => {
        chip.visible = true;
      },
      onDone: () => {
        this.fxGroup.remove(chip);
        sfx.chipClink();
      },
    });
  }

  /** Spawns a parabolic flying 3D card animation (flipping mid-air if dealing from deck) */
  animateCardFlight(cardId, tier, fromPos, toPos, flipFromBack = false, delay = 0, onLand = null) {
    const mesh = this._createCardMesh(cardId, !flipFromBack, tier);
    mesh.position.copy(fromPos);
    mesh.visible = false;
    this.fxGroup.add(mesh);

    this.activeAnimations.push({
      mesh,
      elapsed: -delay,
      duration: 0.58,
      from: fromPos.clone(),
      to: toPos.clone(),
      arcHeight: 1.9,
      flipFromBack,
      onStart: () => {
        mesh.visible = true;
        sfx.cardSlide();
      },
      onDone: () => {
        this.fxGroup.remove(mesh);
        if (onLand) onLand();
      },
    });
  }

  /** Spawns a regal flying Noble tile animation */
  animateNobleFlight(nobleId, fromPos, toPos, delay = 0) {
    const mesh = this._createNobleMesh(nobleId);
    mesh.position.copy(fromPos);
    mesh.visible = false;
    this.fxGroup.add(mesh);

    this.activeAnimations.push({
      mesh,
      elapsed: -delay,
      duration: 0.85,
      from: fromPos.clone(),
      to: toPos.clone(),
      arcHeight: 2.6,
      spinY: Math.PI * 2,
      onStart: () => {
        mesh.visible = true;
        sfx.nobleFanfare();
      },
      onDone: () => {
        this.fxGroup.remove(mesh);
      },
    });
  }

  /** Plays animations for events produced by the last turn */
  playEvents(events, view, viewerSeatIndex = 0) {
    if (!events || events.length === 0) return;
    const totalPlayers = view.players.length;
    const seatPosOf = (playerId) => {
      const pIdx = view.players.findIndex((p) => p.id === playerId);
      const rel = (pIdx - viewerSeatIndex + totalPlayers) % totalPlayers;
      return getSeatAnchor(rel, totalPlayers);
    };

    let chipDelay = 0;
    for (const ev of events) {
      if (ev.type === 'TOKENS_TAKEN') {
        const dest = seatPosOf(ev.playerId);
        for (const c of TOKENS) {
          const cnt = ev.tokens[c] || 0;
          for (let i = 0; i < cnt; i++) {
            const src = new THREE.Vector3(BOARD_LAYOUT.bankXs[c], 0.45, BOARD_LAYOUT.bankZ);
            this.animateChipFlight(c, src, dest, chipDelay);
            chipDelay += 0.09;
          }
        }
      } else if (ev.type === 'TOKENS_RETURNED') {
        const src = seatPosOf(ev.playerId);
        for (const c of TOKENS) {
          const cnt = ev.tokens[c] || 0;
          for (let i = 0; i < cnt; i++) {
            const dest = new THREE.Vector3(BOARD_LAYOUT.bankXs[c], 0.45, BOARD_LAYOUT.bankZ);
            this.animateChipFlight(c, src, dest, chipDelay);
            chipDelay += 0.08;
          }
        }
      } else if (ev.type === 'CARD_BOUGHT') {
        const seat = seatPosOf(ev.playerId);
        // Payment chips fly back to bank
        let pDelay = 0;
        for (const c of TOKENS) {
          const cnt = ev.payment?.[c] || 0;
          for (let i = 0; i < cnt; i++) {
            const dest = new THREE.Vector3(BOARD_LAYOUT.bankXs[c], 0.45, BOARD_LAYOUT.bankZ);
            this.animateChipFlight(c, seat, dest, pDelay);
            pDelay += 0.055;
          }
        }
        // Purchased card glides to buyer
        const fromPos =
          ev.source === 'market'
            ? new THREE.Vector3(BOARD_LAYOUT.marketXs[ev.slot], 0.15, BOARD_LAYOUT.tierZs[ev.tier])
            : seat.clone().add(new THREE.Vector3(1.5, 0.3, 0));
        this.animateCardFlight(ev.cardId, ev.tier, fromPos, seat, false, 0.12);
        sfx.cardBuy();
      } else if (ev.type === 'CARD_RESERVED') {
        const seat = seatPosOf(ev.playerId);
        const fromPos =
          ev.source === 'market'
            ? new THREE.Vector3(BOARD_LAYOUT.marketXs[ev.slot], 0.15, BOARD_LAYOUT.tierZs[ev.tier])
            : new THREE.Vector3(BOARD_LAYOUT.deckX, 0.45, BOARD_LAYOUT.tierZs[ev.tier]);
        this.animateCardFlight(ev.cardId, ev.tier, fromPos, seat, ev.isBlind, 0.05);
        if (ev.goldGained > 0) {
          const goldSrc = new THREE.Vector3(BOARD_LAYOUT.bankXs.gold, 0.45, BOARD_LAYOUT.bankZ);
          this.animateChipFlight('gold', goldSrc, seat, 0.16);
        }
      } else if (ev.type === 'CARD_DEALT') {
        const fromPos = new THREE.Vector3(BOARD_LAYOUT.deckX, 0.42, BOARD_LAYOUT.tierZs[ev.tier]);
        const toPos = new THREE.Vector3(BOARD_LAYOUT.marketXs[ev.slot], 0.06, BOARD_LAYOUT.tierZs[ev.tier]);
        this.animateCardFlight(ev.cardId, ev.tier, fromPos, toPos, true, 0.22);
      } else if (ev.type === 'NOBLE_ACQUIRED') {
        const dest = seatPosOf(ev.playerId);
        const fromPos = new THREE.Vector3(0, 0.18, BOARD_LAYOUT.nobleZ);
        this.animateNobleFlight(ev.nobleId, fromPos, dest, 0.25);
      }
    }
  }

  /** Synchronizes the 3D tabletop meshes to match the current game view */
  syncState(view, selectedTokens = [], viewerId = null) {
    this.lastView = view;
    this.selectedTokens = [...selectedTokens];
    this.interactiveObjects = [];

    const activePlayer = view.players[view.currentPlayerIndex];
    const isViewerTurn =
      (viewerId == null || activePlayer.id === viewerId) &&
      !activePlayer.isAI &&
      view.phase !== 'FINISHED';
    const viewerPlayer = view.players.find((p) => p.id === viewerId) || activePlayer;

    this._syncDecks(view, isViewerTurn && view.phase === 'ACTION' && activePlayer.reservedCount < 3);
    this._syncMarket(view, viewerPlayer, isViewerTurn && view.phase === 'ACTION');
    this._syncNobles(view, isViewerTurn && view.phase === 'NOBLE');
    this._syncBank(view, isViewerTurn && view.phase === 'ACTION');
    this._syncPlayerMat(viewerPlayer, view);
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
  }

  _syncDecks(view, canReserve) {
    this._clearGroup(this.deckGroup);
    this.deckMeshes = {};

    for (const tier of [1, 2, 3]) {
      const count = view.deckCounts[String(tier)] || 0;
      if (count <= 0) continue;

      const x = BOARD_LAYOUT.deckX;
      const z = BOARD_LAYOUT.tierZs[tier];
      const deckHeight = Math.max(0.08, Math.min(0.62, count * 0.017));

      const stackGeo = new THREE.BoxGeometry(CARD_W, deckHeight, CARD_H);
      const backMat = new THREE.MeshStandardMaterial({
        map: getCardBackTexture(tier),
        roughness: 0.4,
        metalness: 0.08,
      });
      const sideMat = new THREE.MeshStandardMaterial({ color: 0xddd0b4, roughness: 0.78 });
      const mesh = new THREE.Mesh(stackGeo, [sideMat, sideMat, backMat, sideMat, sideMat, sideMat]);
      mesh.position.set(x, deckHeight / 2 + 0.005, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = {
        kind: 'deck',
        tier,
        count,
        baseY: mesh.position.y,
        interactive: canReserve,
      };
      this.deckGroup.add(mesh);
      this.deckMeshes[tier] = mesh;
      this.interactiveObjects.push(mesh);
    }
  }

  _syncMarket(view, viewerPlayer, canAct) {
    for (const g of this.affordableGlows) {
      g.mat.dispose();
    }
    this.affordableGlows = [];
    this._clearGroup(this.marketGroup);
    this.marketCardMeshes = {};

    for (const tier of [1, 2, 3]) {
      const row = view.market[String(tier)] || [];
      const z = BOARD_LAYOUT.tierZs[tier];

      for (let slot = 0; slot < 4; slot++) {
        const cardId = row[slot];
        if (!cardId) continue;

        const x = BOARD_LAYOUT.marketXs[slot];
        const affordable = canAct && canAffordCard(viewerPlayer, cardId);
        const mesh = this._createCardMesh(cardId, true, tier, affordable);
        mesh.position.set(x, CARD_D / 2 + 0.006, z);

        mesh.userData = {
          kind: 'marketCard',
          cardId,
          tier,
          slot,
          affordable,
          baseY: mesh.position.y,
          interactive: true,
        };

        // Subtle gleaming golden border halo on affordable cards during viewer's turn
        if (affordable) {
          const glowMat = new THREE.MeshBasicMaterial({
            map: this.cardGlowTex,
            color: new THREE.Color(1.18, 1.14, 1.0),
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          const glowFrame = new THREE.Mesh(this.cardGlowGeo, glowMat);
          glowFrame.rotation.x = -Math.PI / 2;
          glowFrame.position.set(0, CARD_D / 2 + 0.004, 0);
          glowFrame.renderOrder = 2;
          glowFrame.raycast = () => {};
          mesh.add(glowFrame);

          this.affordableGlows.push({
            mat: glowMat,
            cardMesh: mesh,
            phase: slot * 0.65 + tier * 0.9,
          });
        }

        this.marketGroup.add(mesh);
        this.marketCardMeshes[`${tier}-${slot}`] = mesh;
        this.interactiveObjects.push(mesh);
      }
    }
  }

  _syncNobles(view, choosingNoble) {
    this._clearGroup(this.nobleGroup);
    this.nobleMeshes = {};

    const nobles = view.marketNobles || [];
    const spacing = 1.72;
    const totalW = (nobles.length - 1) * spacing;

    nobles.forEach((nobleId, idx) => {
      const x = -totalW / 2 + idx * spacing;
      const z = BOARD_LAYOUT.nobleZ;
      const mesh = this._createNobleMesh(nobleId);
      const isEligible = choosingNoble && view.eligibleNobles.includes(nobleId);

      mesh.position.set(x, NOBLE_D / 2 + (isEligible ? 0.24 : 0.008), z);
      if (isEligible) {
        mesh.rotation.x = 0.22;
      }
      mesh.userData = {
        kind: 'noble',
        nobleId,
        isEligible,
        baseY: mesh.position.y,
        interactive: true,
      };

      if (isEligible) {
        const aura = new THREE.Mesh(
          new THREE.PlaneGeometry(NOBLE_S + 0.26, NOBLE_S + 0.26),
          new THREE.MeshBasicMaterial({
            color: 0xfde047,
            transparent: true,
            opacity: 0.52,
            side: THREE.DoubleSide,
          })
        );
        aura.rotation.x = -Math.PI / 2;
        aura.position.set(x, 0.009, z);
        this.nobleGroup.add(aura);
      }

      this.nobleGroup.add(mesh);
      this.nobleMeshes[nobleId] = mesh;
      this.interactiveObjects.push(mesh);
    });
  }

  _syncBank(view, canTake) {
    this._clearGroup(this.bankGroup);
    this.bankStacks = {};

    const selectedCounts = {};
    for (const c of this.selectedTokens) {
      selectedCounts[c] = (selectedCounts[c] || 0) + 1;
    }

    for (const token of TOKENS) {
      const count = view.supply[token] || 0;
      const picked = selectedCounts[token] || 0;
      const x = BOARD_LAYOUT.bankXs[token];
      const z = BOARD_LAYOUT.bankZ;

      const stackChips = [];
      for (let i = 0; i < count; i++) {
        const chip = this._createChipMesh(token);
        // Realistic slight hand-stacked micro-jitter (deterministic per chip index)
        const jx = Math.sin(i * 4.7 + x) * 0.014;
        const jz = Math.cos(i * 3.1 + x) * 0.014;
        const isPickedChip = i >= count - picked;
        const liftY = isPickedChip ? 0.55 + (i - (count - picked)) * 0.16 : 0;

        chip.position.set(x + jx, CHIP_H / 2 + i * (CHIP_H + 0.004) + liftY + 0.005, z + jz);
        chip.rotation.y = (i * 0.47) % (Math.PI * 2);
        if (isPickedChip) {
          chip.rotation.x = 0.22;
        }
        chip.userData = {
          kind: 'supplyChip',
          color: token,
          count,
          isTop: i === count - 1,
          isPicked: isPickedChip,
          baseY: chip.position.y,
          interactive: canTake && token !== 'gold',
        };
        this.bankGroup.add(chip);
        stackChips.push(chip);
        this.interactiveObjects.push(chip);
      }

      // Highlight ring if this color is currently selected
      if (picked > 0) {
        const selRing = new THREE.Mesh(
          this.glowRingGeo,
          new THREE.MeshBasicMaterial({
            color: 0xfde047,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
          })
        );
        selRing.rotation.x = -Math.PI / 2;
        selRing.position.set(x, 0.012, z);
        this.bankGroup.add(selRing);
      }

      // Crisp tabletop count & selection plaque right in front of the 3D chip stack
      const badgeTex = getBankCountBadgeTexture(token, count, picked);
      const badgeMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.06, 0.4),
        new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, depthWrite: false })
      );
      badgeMesh.rotation.x = -Math.PI / 2;
      badgeMesh.position.set(x, 0.018, z + 0.68);
      badgeMesh.userData = {
        kind: 'supplyChip',
        color: token,
        count,
        isTop: false,
        isPicked: false,
        baseY: 0.018,
        interactive: canTake && token !== 'gold' && count > 0,
      };
      this.bankGroup.add(badgeMesh);
      this.interactiveObjects.push(badgeMesh);

      // Generous invisible hitbox cylinder so tapping/clicking even a 1-chip stack never misses
      if (count > 0) {
        const hitH = Math.max(0.45, count * (CHIP_H + 0.004) + (picked > 0 ? 0.7 : 0.12));
        const hitbox = new THREE.Mesh(
          new THREE.CylinderGeometry(CHIP_R * 1.18, CHIP_R * 1.18, hitH, 16),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitbox.position.set(x, hitH / 2, z);
        hitbox.userData = {
          kind: 'supplyChip',
          color: token,
          count,
          isTop: false,
          isPicked: false,
          baseY: hitH / 2,
          interactive: canTake && token !== 'gold',
        };
        this.bankGroup.add(hitbox);
        this.interactiveObjects.push(hitbox);
      }

      this.bankStacks[token] = { chips: stackChips };
    }
  }

  /** Renders physical 3D chips, splayed bonus card columns, earned nobles & First Player brass medallion */
  _syncPlayerMat(player, view) {
    this._clearGroup(this.playerMatGroup);
    if (!player) return;

    // 1. Physical chip stacks along the near center edge (z = 5.95)
    let idx = 0;
    for (const token of TOKENS) {
      const cnt = player.tokens[token] || 0;
      const x = -2.5 + idx * 1.0;
      const z = 5.95;
      for (let i = 0; i < cnt; i++) {
        const chip = this._createChipMesh(token);
        chip.scale.setScalar(0.74);
        chip.position.set(
          x + Math.sin(i * 2.3) * 0.01,
          CHIP_H * 0.37 + i * (CHIP_H * 0.76) + 0.005,
          z + Math.cos(i * 2.1) * 0.01
        );
        this.playerMatGroup.add(chip);
      }
      idx++;
    }

    // 2. Splayed 3D owned bonus card columns on near-right playmat
    const byColor = { white: [], blue: [], green: [], red: [], black: [] };
    for (const cid of player.ownedCards) {
      byColor[CARDS_BY_ID[cid].bonus].push(cid);
    }
    COLORS.forEach((c, cIdx) => {
      const list = byColor[c];
      list.slice(-5).forEach((cid, stackIdx) => {
        const mesh = this._createCardMesh(cid, true);
        mesh.scale.setScalar(0.46);
        mesh.position.set(
          3.95 + cIdx * 0.78,
          0.02 + stackIdx * 0.022,
          5.7 + stackIdx * 0.17
        );
        this.playerMatGroup.add(mesh);
      });
    });

    // 3. Earned 3D Noble plaques on near-left playmat
    (player.ownedNobles || []).forEach((nid, nIdx) => {
      const nMesh = this._createNobleMesh(nid);
      nMesh.scale.setScalar(0.58);
      nMesh.position.set(-4.15 - nIdx * 0.96, 0.04, 5.88);
      this.playerMatGroup.add(nMesh);
    });

    // 4. 2024 Revised Edition First Player Brass Medallion in front of the first player's seat
    if (view) {
      const viewerIdx = Math.max(0, view.players.findIndex((p) => p.id === player.id));
      const relFirst = (view.firstPlayerIndex - viewerIdx + view.players.length) % view.players.length;
      const anchor = getSeatAnchor(relFirst, view.players.length);
      const med = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.35, 0.08, 28),
        new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 })
      );
      med.position.set(
        THREE.MathUtils.clamp(anchor.x * 0.82 + 2.9, -6.6, 6.6),
        0.045,
        THREE.MathUtils.clamp(anchor.z * 0.82, -5.3, 5.5)
      );
      med.castShadow = true;
      this.playerMatGroup.add(med);
    }
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this._applyResponsiveCamera(false);
    };
    window.addEventListener('resize', this._onResize);

    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return; // Skip floating mouse hover on touchscreens
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._updateHover(e.clientX, e.clientY);
    });

    dom.addEventListener('pointerdown', (e) => {
      this.activePointerCount += 1;
      this.pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now(), multi: this.activePointerCount > 1 };
    });

    dom.addEventListener('pointercancel', () => {
      this.activePointerCount = Math.max(0, this.activePointerCount - 1);
    });

    dom.addEventListener('pointerup', (e) => {
      const wasMulti = this.pointerDownPos.multi || this.activePointerCount > 1;
      this.activePointerCount = Math.max(0, this.activePointerCount - 1);
      if (wasMulti) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const maxMove = e.pointerType === 'touch' ? 16 : 7;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > maxMove) return; // user was panning or pinching

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactiveObjects, false);
      if (hits.length === 0) return;

      const data = hits[0].object.userData;
      if (data.kind === 'marketCard') {
        this.callbacks.onCardClick?.(data, e.clientX, e.clientY);
      } else if (data.kind === 'deck') {
        this.callbacks.onDeckClick?.(data, e.clientX, e.clientY);
      } else if (data.kind === 'supplyChip') {
        this.callbacks.onSupplyClick?.(data);
      } else if (data.kind === 'noble') {
        this.callbacks.onNobleClick?.(data);
      }
    });
  }

  _updateHover(screenX, screenY) {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveObjects, false);
    const hitObj = hits.length > 0 ? hits[0].object : null;

    if (hitObj !== this.hoveredObject) {
      this.hoveredObject = hitObj;
      if (hitObj && hitObj.userData.interactive) {
        this.renderer.domElement.style.cursor = 'pointer';
        sfx.hoverTick();
      } else if (hitObj) {
        this.renderer.domElement.style.cursor = 'help';
      } else {
        this.renderer.domElement.style.cursor = 'grab';
      }
      this.callbacks.onHoverChange?.(hitObj ? hitObj.userData : null, screenX, screenY);
    } else if (hitObj) {
      this.callbacks.onHoverChange?.(hitObj.userData, screenX, screenY);
    }
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // Smooth camera preset transition
    if (this.cameraLerp) {
      this.cameraLerp.t += dt / this.cameraLerp.duration;
      const p = Math.min(1, this.cameraLerp.t);
      const ease = 1 - Math.pow(1 - p, 3);
      this.camera.position.lerpVectors(this.cameraLerp.startPos, this.cameraLerp.endPos, ease);
      this.controls.target.lerpVectors(this.cameraLerp.startTarget, this.cameraLerp.endTarget, ease);
      if (p >= 1) this.cameraLerp = null;
    }
    this.controls.update();

    // Gentle floating golden dust motes
    if (this.dustParticles) {
      this.dustParticles.rotation.y = t * 0.025;
      this.dustParticles.position.y = Math.sin(t * 0.5) * 0.12;
    }

    // Smooth physical hover elevation & tilt for cards, decks, nobles, chips
    for (const obj of this.interactiveObjects) {
      const ud = obj.userData;
      const isHovered = obj === this.hoveredObject;

      if (ud.kind === 'marketCard') {
        const targetY = ud.baseY + (isHovered ? 0.34 : 0);
        const targetRx = isHovered ? 0.24 : 0;
        obj.position.y += (targetY - obj.position.y) * Math.min(1, dt * 14);
        obj.rotation.x += (targetRx - obj.rotation.x) * Math.min(1, dt * 14);
      } else if (ud.kind === 'deck') {
        const targetY = ud.baseY + (isHovered && ud.interactive ? 0.12 : 0);
        obj.position.y += (targetY - obj.position.y) * Math.min(1, dt * 12);
      } else if (ud.kind === 'noble') {
        const bob = ud.isEligible ? Math.sin(t * 3.4) * 0.05 : 0;
        const targetY = ud.baseY + bob + (isHovered ? 0.2 : 0);
        obj.position.y += (targetY - obj.position.y) * Math.min(1, dt * 12);
      } else if (ud.kind === 'supplyChip' && ud.isTop && !ud.isPicked) {
        const stackHovered =
          this.hoveredObject?.userData?.kind === 'supplyChip' &&
          this.hoveredObject?.userData?.color === ud.color &&
          ud.interactive;
        const targetY = ud.baseY + (stackHovered ? 0.18 : 0);
        obj.position.y += (targetY - obj.position.y) * Math.min(1, dt * 15);
      }
    }

    // Gentle breathing shimmer on affordable card borders
    if (this.affordableGlows.length > 0) {
      const edgePulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      this.affordableCardEdgeMat.emissiveIntensity = 0.48 + edgePulse * 0.33;
      for (const g of this.affordableGlows) {
        const isHovered = g.cardMesh === this.hoveredObject;
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + g.phase);
        g.mat.opacity = isHovered ? 1.0 : 0.66 + pulse * 0.32;
      }
    }

    // Advance parabolic flight animations
    for (let i = this.activeAnimations.length - 1; i >= 0; i--) {
      const anim = this.activeAnimations[i];
      const prevElapsed = anim.elapsed;
      anim.elapsed += dt;
      if (anim.elapsed < 0) continue;
      if (prevElapsed < 0 && anim.onStart) anim.onStart();

      const p = Math.min(1, anim.elapsed / anim.duration);
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

      anim.mesh.position.lerpVectors(anim.from, anim.to, ease);
      anim.mesh.position.y += Math.sin(p * Math.PI) * anim.arcHeight;

      if (anim.flipFromBack) {
        anim.mesh.rotation.z = (1 - ease) * Math.PI;
      }
      if (anim.spinX) {
        anim.mesh.rotation.x = ease * anim.spinX;
      }
      if (anim.spinY) {
        anim.mesh.rotation.y = ease * anim.spinY;
      }

      if (p >= 1) {
        if (anim.onDone) anim.onDone();
        this.activeAnimations.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
