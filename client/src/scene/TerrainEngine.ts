import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { sampleGridValue } from '../lib/terrainMath';
import { FloodPathLine } from '../lib/floodPath';
import { HazardHotspot } from '../lib/hazards';
import {
  EvacuationRoute,
  HazardMaps,
  OverlayMode,
  ShelterPoint,
  TerrainGrid,
  WeatherConditionKind,
} from '../lib/types';
import { buildOriginMarker, buildPineTreeParts, buildShelterModel } from './models';
import {
  buildTerrainOverlayCanvas,
  createStrataCanvas,
  createTerrainMicroReliefCanvas,
} from './terrainTexture';

export type CameraPreset = 'overview' | 'route' | 'top';

export interface TerrainEngineCallbacks {
  onTerrainClick: (u: number, v: number) => void;
  onWebglError: (msg: string) => void;
}

export interface TerrainSceneState {
  terrain: TerrainGrid;
  hazards: HazardMaps;
  shelters: ShelterPoint[];
  selectedShelterId: string;
  route: EvacuationRoute | null;
  floodPaths: FloodPathLine[];
  hotspots: HazardHotspot[];
  showFloodPaths: boolean;
  overlay: OverlayMode;
  exaggeration: number;
  rainfallMmHr: number;
  stormDrillActive: boolean;
  conditionKind: WeatherConditionKind;
  routePickMode: boolean;
}

const WORLD_SIZE = 72;
const BASE_Y = -5.2;

// Pre-allocated scratch helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

export function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class TerrainEngine {
  private container: HTMLElement;
  private callbacks: TerrainEngineCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  // Lights & environment
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;

  // Dynamic terrain & overlay objects
  private terrainGroup: THREE.Group;
  private terrainMesh: THREE.Mesh | null = null;
  private terrainMat: THREE.MeshStandardMaterial;
  private terrainCanvas: HTMLCanvasElement;
  private terrainTexture: THREE.CanvasTexture | null = null;
  private bumpTexture: THREE.CanvasTexture;
  private strataTexture: THREE.CanvasTexture;
  private skirtMesh: THREE.Mesh | null = null;
  private waterMesh: THREE.Mesh;
  private waterMat: THREE.MeshStandardMaterial;
  private treeGroup: THREE.Group;

  // Markers, route, predicted flood paths & danger ripples
  private sheltersGroup: THREE.Group;
  private originMarker: THREE.Group;
  private routeGroup: THREE.Group;
  private floodPathsGroup: THREE.Group;
  private rippleGroup: THREE.Group;
  private rippleRings: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    phase: number;
    maxScale: number;
  }[] = [];
  private rippleClock = 0;

  // Weather FX
  private cloudsGroup: THREE.Group;
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private rainCount = 900;

  // Cached scene state for grounding & clicking
  private currentState: TerrainSceneState | null = null;
  private lastTerrainRef: TerrainGrid | null = null;
  private lastOverlaySignature = '';
  private lastRouteSignature = '';
  private lastFloodPathSignature = '';
  private lastRippleSignature = '';
  private heightScale = 1;
  private worldW = WORLD_SIZE;
  private worldD = WORLD_SIZE;

  // Interaction & camera transition state
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private needsAnimation = false;

  // Frame loop control
  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;
  private lastTimeMs = 0;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: TerrainEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer setup (ACES Filmic, sRGB, software-WebGL guard)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    // WebGL context safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // Scene & fog matching atmospheric slate horizon
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0e1622);
    this.fog = new THREE.FogExp2(0x0e1622, 0.0046);
    this.scene.fog = this.fog;

    // Studio procedural environment map for realistic water/metal reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera framed crisply to display the full real-life terrain slab above the bottom control dock
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 450);
    this.camera.position.set(60, 46, 70);

    // OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minPolarAngle = 0.14;
    this.controls.minDistance = 22;
    this.controls.maxDistance = 155;
    this.controls.target.set(0, 2.5, 0);
    this.controls.addEventListener('change', this.onControlsChange);
    this.controls.addEventListener('start', this.cancelCameraTransition);

    // 3-point warm/cool lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xaad0f5, 0x2a333c, 0.95);
    this.hemiLight.position.set(0, 80, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    this.sunLight.position.set(52, 64, 38);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const sd = 48;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 190;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x7eb6f0, 0.65);
    this.rimLight.position.set(-48, 30, -45);
    this.scene.add(this.rimLight);

    // Subtle dark observatory table surface below the terrain slab for grounded depth
    const baseDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(58, 62, 1.0, 48),
      new THREE.MeshStandardMaterial({
        color: 0x101722,
        roughness: 0.78,
        metalness: 0.18,
      }),
    );
    baseDisc.position.y = BASE_Y - 0.52;
    baseDisc.receiveShadow = true;
    this.scene.add(baseDisc);

    // Subtle glowing radial compass ring etched on table deck
    const compassRing = new THREE.Mesh(
      new THREE.RingGeometry(52.2, 52.8, 72),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
      }),
    );
    compassRing.rotation.x = -Math.PI / 2;
    compassRing.position.y = BASE_Y - 0.01;
    this.scene.add(compassRing);

    // Procedural shared textures
    this.terrainCanvas = document.createElement('canvas');
    this.bumpTexture = new THREE.CanvasTexture(createTerrainMicroReliefCanvas(256));
    this.bumpTexture.wrapS = THREE.RepeatWrapping;
    this.bumpTexture.wrapT = THREE.RepeatWrapping;
    this.bumpTexture.repeat.set(8, 8);

    this.strataTexture = new THREE.CanvasTexture(createStrataCanvas(512, 128));
    this.strataTexture.colorSpace = THREE.SRGBColorSpace;
    this.strataTexture.wrapS = THREE.RepeatWrapping;
    this.strataTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.strataTexture.repeat.set(2, 1);

    this.terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.04,
      bumpMap: this.bumpTexture,
      bumpScale: 0.25,
    });

    // Groups
    this.terrainGroup = new THREE.Group();
    this.scene.add(this.terrainGroup);

    this.treeGroup = new THREE.Group();
    this.scene.add(this.treeGroup);

    this.sheltersGroup = new THREE.Group();
    this.scene.add(this.sheltersGroup);

    this.originMarker = buildOriginMarker();
    this.originMarker.visible = false;
    this.scene.add(this.originMarker);

    this.routeGroup = new THREE.Group();
    this.scene.add(this.routeGroup);

    this.floodPathsGroup = new THREE.Group();
    this.scene.add(this.floodPathsGroup);

    this.rippleGroup = new THREE.Group();
    this.scene.add(this.rippleGroup);

    // Dynamic Flood Water Plane
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x1673a8,
      emissive: 0x052842,
      emissiveIntensity: 0.35,
      roughness: 0.16,
      metalness: 0.35,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE - 0.15, WORLD_SIZE - 0.15, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.y = 0;
    this.waterMesh.renderOrder = 2;
    this.scene.add(this.waterMesh);

    // Procedural storm cloud canopy
    this.cloudsGroup = new THREE.Group();
    this.buildCloudLayer();
    this.scene.add(this.cloudsGroup);

    // Angled storm rain streaks (LineSegments)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    const rainGeo = new THREE.BufferGeometry();
    this.populateRainPositions();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xb6dcf8,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // Pointer click-to-place route origin
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    // ResizeObserver for crisp container tracking
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Pre-warm shaders on real GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.requestRender();
  }

  private buildCloudLayer(): void {
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = 128;
    cloudCanvas.height = 128;
    const ctx = cloudCanvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(215, 224, 236, 0.85)');
      grad.addColorStop(0.45, 'rgba(170, 184, 204, 0.42)');
      grad.addColorStop(1, 'rgba(120, 136, 158, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const cloudTex = new THREE.CanvasTexture(cloudCanvas);
    cloudTex.colorSpace = THREE.SRGBColorSpace;
    const cloudMat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const planeGeo = new THREE.PlaneGeometry(24, 18);
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const dist = 6 + ((i * 7) % 24);
      const puff = new THREE.Mesh(planeGeo, cloudMat);
      puff.rotation.x = -Math.PI / 2;
      puff.rotation.z = i * 0.7;
      puff.position.set(
        Math.cos(angle) * dist,
        25 + (i % 4) * 2.2,
        Math.sin(angle) * dist,
      );
      puff.scale.set(0.85 + (i % 3) * 0.35, 0.8 + ((i + 1) % 3) * 0.3, 1);
      this.cloudsGroup.add(puff);
    }
    this.cloudsGroup.visible = false;
  }

  private populateRainPositions(): void {
    for (let i = 0; i < this.rainCount; i++) {
      const x = (Math.random() - 0.5) * WORLD_SIZE * 1.15;
      const y = Math.random() * 34 + 1;
      const z = (Math.random() - 0.5) * WORLD_SIZE * 1.15;
      const base = i * 6;
      this.rainPositions[base] = x;
      this.rainPositions[base + 1] = y;
      this.rainPositions[base + 2] = z;
      this.rainPositions[base + 3] = x - 0.35;
      this.rainPositions[base + 4] = y - 1.9;
      this.rainPositions[base + 5] = z + 0.18;
    }
  }

  /**
   * Computes world Y height from an elevation in meters.
   */
  private elevToWorldY(elevM: number, terrain: TerrainGrid, exaggeration: number): number {
    const span = Math.max(10, terrain.maxElevM - terrain.minElevM);
    const norm = (elevM - terrain.minElevM) / span;
    // Proportional cartographic vertical relief tied directly to actual terrain world width
    const physicalRelief = Math.min(
      13.5,
      Math.max(5.5, (span / Math.max(1000, terrain.spanMeters)) * this.worldW * 2.25),
    );
    return norm * physicalRelief * exaggeration;
  }

  private worldYAtUv(u: number, v: number): number {
    if (!this.currentState) return 0;
    const { terrain, exaggeration } = this.currentState;
    const elev = sampleGridValue(terrain.elevations, terrain.size, u, v);
    return this.elevToWorldY(elev, terrain, exaggeration);
  }

  private uvToWorldXZ(u: number, v: number): { x: number; z: number } {
    return {
      x: (u - 0.5) * this.worldW,
      z: (v - 0.5) * this.worldD,
    };
  }

  /**
   * Synchronizes React state into the Three.js scene without ever recreating the WebGLRenderer.
   */
  public syncState(state: TerrainSceneState): void {
    this.currentState = state;
    const { terrain, hazards, shelters, selectedShelterId, route, overlay, exaggeration } = state;

    const terrainChanged = terrain !== this.lastTerrainRef;
    const scaleChanged = Math.abs(exaggeration - this.heightScale) > 0.001;
    this.heightScale = exaggeration;

    // Preserve authentic East-West country proportions (e.g. Nepal 4:3)
    const aspect = Math.max(0.75, Math.min(1.6, terrain.aspectRatio ?? 1));
    this.worldD = WORLD_SIZE * 0.86;
    this.worldW = this.worldD * aspect;

    if (terrainChanged || scaleChanged || !this.terrainMesh) {
      this.rebuildTerrainMesh(terrain, exaggeration);
      this.rebuildTrees(terrain, hazards, exaggeration);
      this.lastTerrainRef = terrain;
      this.lastRouteSignature = '';
      this.lastFloodPathSignature = '';
      this.lastRippleSignature = '';
    }

    // Update overlay canvas texture only when inputs actually shift
    const overlaySig = `${terrain.source}|${terrain.imagerySource}|${Boolean(terrain.labelsCanvas)}|${overlay}|${hazards.waterLevelM.toFixed(1)}|${hazards.soilSaturation.toFixed(2)}`;
    if (overlaySig !== this.lastOverlaySignature || terrainChanged) {
      buildTerrainOverlayCanvas(terrain, hazards, overlay, this.terrainCanvas);
      if (this.terrainTexture) {
        this.terrainTexture.needsUpdate = true;
      } else {
        this.terrainTexture = new THREE.CanvasTexture(this.terrainCanvas);
        this.terrainTexture.colorSpace = THREE.SRGBColorSpace;
        this.terrainTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.terrainMat.map = this.terrainTexture;
        this.terrainMat.needsUpdate = true;
      }
      this.lastOverlaySignature = overlaySig;
    }

    // Dynamic water plane stage sized accurately to current map aspect
    const waterY = this.elevToWorldY(hazards.waterLevelM, terrain, exaggeration);
    this.waterMesh.scale.set(this.worldW / (WORLD_SIZE - 0.15), 1, this.worldD / (WORLD_SIZE - 0.15));
    this.waterMesh.position.y = Math.max(0.05, waterY);
    this.waterMesh.visible = hazards.floodedPct > 0.1 || overlay === 'flood';
    this.waterMat.color.setHex(overlay === 'flood' ? 0x0ea5e9 : 0x1673a8);
    this.waterMat.opacity = overlay === 'flood' ? 0.78 : 0.66;

    // Atmosphere & weather FX (clear skies when rainfall is low, rain/clouds only on real rain or storm drill)
    const effectiveRain = state.stormDrillActive ? Math.max(state.rainfallMmHr, 92) : state.rainfallMmHr;
    const isStormy =
      state.stormDrillActive ||
      effectiveRain >= 18 ||
      state.conditionKind === 'thunderstorm' ||
      state.conditionKind === 'heavy-rain';
    const isRaining = isStormy || effectiveRain >= 6 || state.conditionKind === 'rain';
    const isOvercast =
      isRaining || state.conditionKind === 'cloudy' || state.conditionKind === 'fog';

    if (isStormy) {
      this.scene.background = new THREE.Color(0x0b111b);
      this.fog.color.setHex(0x0b111b);
      this.fog.density = 0.006;
      this.sunLight.intensity = 1.25;
      this.sunLight.color.setHex(0xc8daf0);
      this.hemiLight.intensity = 0.82;
      this.cloudsGroup.visible = true;
      this.rainLines.visible = true;
    } else if (isOvercast) {
      this.scene.background = new THREE.Color(0x111a28);
      this.fog.color.setHex(0x111a28);
      this.fog.density = 0.005;
      this.sunLight.intensity = 1.65;
      this.sunLight.color.setHex(0xeaf0f8);
      this.hemiLight.intensity = 0.92;
      this.cloudsGroup.visible = true;
      this.rainLines.visible = isRaining;
    } else {
      this.scene.background = new THREE.Color(0x101c2d);
      this.fog.color.setHex(0x101c2d);
      this.fog.density = 0.0038;
      this.sunLight.intensity = 2.35;
      this.sunLight.color.setHex(0xfff3d8);
      this.hemiLight.intensity = 1.05;
      this.cloudsGroup.visible = false;
      this.rainLines.visible = false;
    }

    // Rebuild shelters & route when they change
    const routeSig = route
      ? `${route.shelter.id}|${route.startGx},${route.startGz}|${route.points.length}|${exaggeration.toFixed(2)}|${selectedShelterId}|${shelters.map((s) => `${s.id}:${s.isSafe}`).join(',')}`
      : `none|${selectedShelterId}|${exaggeration.toFixed(2)}`;

    if (routeSig !== this.lastRouteSignature) {
      this.rebuildShelters(shelters, selectedShelterId);
      this.rebuildRoute(route);
      this.lastRouteSignature = routeSig;
    }

    // Rebuild predicted downhill flood runoff streamlines
    const floodSig = `${terrain.source}|${state.showFloodPaths}|${state.floodPaths.length}|${exaggeration.toFixed(2)}|${state.stormDrillActive}|${overlay}`;
    if (floodSig !== this.lastFloodPathSignature || terrainChanged) {
      this.rebuildFloodPaths(state.floodPaths, state.showFloodPaths, state.stormDrillActive || overlay === 'flood');
      this.lastFloodPathSignature = floodSig;
    }

    // Rebuild expanding 3D red warning ripple rings on heavily flooded / unsafe zones
    const rippleSig = `${terrain.source}|${exaggeration.toFixed(2)}|${hazards.waterLevelM.toFixed(1)}|${state.hotspots.map((h) => `${h.u.toFixed(2)},${h.v.toFixed(2)}:${h.kind}`).join('|')}`;
    if (rippleSig !== this.lastRippleSignature || terrainChanged) {
      this.rebuildHazardRipples(state.hotspots, Math.max(0.05, waterY));
      this.lastRippleSignature = rippleSig;
    }

    // Update cursor cue when route picking is active
    this.renderer.domElement.style.cursor = state.routePickMode ? 'crosshair' : 'grab';

    // Drive continuous animation when rain FX or red danger ripples are active on hardware GPU
    this.needsAnimation = (this.rainLines.visible || this.rippleRings.length > 0) && !this.isSoftwareGl;
    this.requestRender();
  }

  private rebuildTerrainMesh(terrain: TerrainGrid, exaggeration: number): void {
    // Clean old terrain geometries
    if (this.terrainMesh) {
      this.terrainGroup.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh = null;
    }
    if (this.skirtMesh) {
      this.terrainGroup.remove(this.skirtMesh);
      this.skirtMesh.geometry.dispose();
      this.skirtMesh = null;
    }

    const seg = terrain.size - 1;
    const geo = new THREE.PlaneGeometry(this.worldW, this.worldD, seg, seg);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.getAttribute('position');
    for (let gz = 0; gz < terrain.size; gz++) {
      for (let gx = 0; gx < terrain.size; gx++) {
        const idx = gz * terrain.size + gx;
        const y = this.elevToWorldY(terrain.elevations[idx], terrain, exaggeration);
        pos.setY(idx, y);
      }
    }
    geo.computeVertexNormals();

    this.terrainMesh = new THREE.Mesh(geo, this.terrainMat);
    this.terrainMesh.castShadow = true;
    this.terrainMesh.receiveShadow = true;
    this.terrainGroup.add(this.terrainMesh);

    // Geological strata slab skirt walls descending from all 4 terrain edges down to BASE_Y
    const verts: number[] = [];
    const uvs: number[] = [];
    const addEdgeStrip = (getIdx: (i: number) => number, flip: boolean) => {
      for (let i = 0; i < seg; i++) {
        const i0 = getIdx(i);
        const i1 = getIdx(i + 1);
        const x0 = pos.getX(i0);
        const z0 = pos.getZ(i0);
        const y0 = pos.getY(i0);
        const x1 = pos.getX(i1);
        const z1 = pos.getZ(i1);
        const y1 = pos.getY(i1);
        const u0 = i / seg;
        const u1 = (i + 1) / seg;

        if (!flip) {
          verts.push(x0, y0, z0, x0, BASE_Y, z0, x1, y1, z1);
          uvs.push(u0, 1, u0, 0, u1, 1);
          verts.push(x1, y1, z1, x0, BASE_Y, z0, x1, BASE_Y, z1);
          uvs.push(u1, 1, u0, 0, u1, 0);
        } else {
          verts.push(x0, y0, z0, x1, y1, z1, x0, BASE_Y, z0);
          uvs.push(u0, 1, u1, 1, u0, 0);
          verts.push(x1, y1, z1, x1, BASE_Y, z1, x0, BASE_Y, z0);
          uvs.push(u1, 1, u1, 0, u0, 0);
        }
      }
    };

    // North (gz = 0), South (gz = seg), West (gx = 0), East (gx = seg)
    addEdgeStrip((i) => i, true);
    addEdgeStrip((i) => seg * terrain.size + i, false);
    addEdgeStrip((i) => i * terrain.size, false);
    addEdgeStrip((i) => i * terrain.size + seg, true);

    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    skirtGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    skirtGeo.computeVertexNormals();

    const skirtMat = new THREE.MeshStandardMaterial({
      map: this.strataTexture,
      roughness: 0.9,
      metalness: 0.08,
    });
    this.skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    this.skirtMesh.receiveShadow = true;
    this.terrainGroup.add(this.skirtMesh);
  }

  private rebuildTrees(terrain: TerrainGrid, hazards: HazardMaps, exaggeration: number): void {
    while (this.treeGroup.children.length > 0) {
      const child = this.treeGroup.children.pop() as THREE.InstancedMesh;
      child.geometry.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }

    if (terrain.spanMeters > 35000) return;

    const { size, elevations, slopes, minElevM, maxElevM } = terrain;
    const span = Math.max(10, maxElevM - minElevM);
    const placements: { x: number; y: number; z: number; s: number; rot: number; tint: number }[] = [];

    // Deterministic scatter across fertile mid-elevation gentle slopes
    for (let i = 0; i < 650; i++) {
      const h1 = Math.sin(i * 127.1 + 31.7) * 43758.5453;
      const h2 = Math.sin(i * 269.5 + 17.3) * 43758.5453;
      const u = 0.04 + (h1 - Math.floor(h1)) * 0.92;
      const v = 0.04 + (h2 - Math.floor(h2)) * 0.92;

      const gx = Math.round(u * (size - 1));
      const gz = Math.round(v * (size - 1));
      const idx = gz * size + gx;
      const elev = elevations[idx];
      const eNorm = (elev - minElevM) / span;
      const slope = slopes[idx];
      const flood = hazards.floodDepthM[idx];

      if (eNorm > 0.12 && eNorm < 0.56 && slope < 24 && flood < 0.05) {
        const { x, z } = this.uvToWorldXZ(u, v);
        const y = this.elevToWorldY(elev, terrain, exaggeration);
        const s = 0.42 + ((i * 19) % 10) * 0.032;
        placements.push({ x, y, z, s, rot: (i * 2.3) % (Math.PI * 2), tint: ((i * 13) % 10) / 10 });
        if (placements.length >= 220) break;
      }
    }

    if (placements.length === 0) return;

    const { trunkGeo, foliageGeo } = buildPineTreeParts();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2d, roughness: 0.92, metalness: 0.02 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
    const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, placements.length);
    trunks.castShadow = false;
    foliage.castShadow = !this.isSoftwareGl;
    foliage.receiveShadow = true;

    const palette = [0x264830, 0x2d5336, 0x355c3a, 0x1f3d28, 0x3d633c];
    placements.forEach((p, idx) => {
      _quat.setFromAxisAngle(_vecA.set(0, 1, 0), p.rot);
      _scale.set(p.s, p.s * (0.9 + p.tint * 0.28), p.s);
      _mat4.compose(_vecB.set(p.x, p.y - 0.08, p.z), _quat, _scale);
      trunks.setMatrixAt(idx, _mat4);
      foliage.setMatrixAt(idx, _mat4);
      _color.setHex(palette[idx % palette.length]);
      foliage.setColorAt(idx, _color);
    });

    trunks.instanceMatrix.needsUpdate = true;
    foliage.instanceMatrix.needsUpdate = true;
    if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    foliage.computeBoundingSphere();

    this.treeGroup.add(trunks, foliage);
  }

  private rebuildShelters(shelters: ShelterPoint[], selectedShelterId: string): void {
    while (this.sheltersGroup.children.length > 0) {
      const obj = this.sheltersGroup.children.pop()!;
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
    }

    shelters.forEach((s) => {
      const model = buildShelterModel(s.id === selectedShelterId, s.isSafe);
      const { x, z } = this.uvToWorldXZ(s.u, s.v);
      const y = this.worldYAtUv(s.u, s.v);
      model.position.set(x, y, z);
      this.sheltersGroup.add(model);
    });
  }

  private rebuildRoute(route: EvacuationRoute | null): void {
    while (this.routeGroup.children.length > 0) {
      const child = this.routeGroup.children.pop() as THREE.Mesh;
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    if (!route || route.points.length < 2) {
      this.originMarker.visible = false;
      return;
    }

    // Place origin beacon flush on terrain
    const startXZ = this.uvToWorldXZ(route.startU, route.startV);
    const startY = this.worldYAtUv(route.startU, route.startV);
    this.originMarker.position.set(startXZ.x, startY, startXZ.z);
    this.originMarker.visible = true;

    // Sample smooth CatmullRomCurve3 hovering slightly above terrain so it never clips slopes
    const curvePts: THREE.Vector3[] = [];
    const stride = Math.max(1, Math.floor(route.points.length / 44));
    for (let i = 0; i < route.points.length; i += stride) {
      const p = route.points[i];
      const { x, z } = this.uvToWorldXZ(p.u, p.v);
      const y = this.worldYAtUv(p.u, p.v) + 0.52;
      curvePts.push(new THREE.Vector3(x, y, z));
    }
    const last = route.points[route.points.length - 1];
    const lastXZ = this.uvToWorldXZ(last.u, last.v);
    const lastY = this.worldYAtUv(last.u, last.v) + 0.52;
    if (curvePts[curvePts.length - 1].distanceTo(new THREE.Vector3(lastXZ.x, lastY, lastXZ.z)) > 0.2) {
      curvePts.push(new THREE.Vector3(lastXZ.x, lastY, lastXZ.z));
    }

    const curve = new THREE.CatmullRomCurve3(curvePts);
    const segs = Math.min(180, Math.max(48, curvePts.length * 4));

    const routeColor =
      route.riskSummary === 'Safe'
        ? 0x10b981
        : route.riskSummary === 'Caution'
          ? 0xf59e0b
          : 0xef4444;

    // Grounding dark base casing sitting strictly BELOW the luminous safe route corridor
    const casingGeo = new THREE.TubeGeometry(curve, segs, 0.42, 8, false);
    const casingMat = new THREE.MeshStandardMaterial({
      color: 0x0a0f16,
      roughness: 0.8,
      metalness: 0.15,
    });
    const casingMesh = new THREE.Mesh(casingGeo, casingMat);
    casingMesh.position.y = -0.34;
    this.routeGroup.add(casingMesh);

    // Primary high-visibility glowing evacuation corridor tube above casing
    const tubeGeo = new THREE.TubeGeometry(curve, segs, 0.36, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: routeColor,
      emissive: routeColor,
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.15,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    tubeMesh.position.y = 0.12;
    this.routeGroup.add(tubeMesh);

    // Subtle directional waypoint arrows riding cleanly along top of route corridor
    const beadGeo = new THREE.ConeGeometry(0.46, 1.05, 6);
    beadGeo.rotateX(Math.PI / 2);
    const beadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: routeColor,
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.2,
    });
    const beadCount = 6;
    for (let i = 1; i <= beadCount; i++) {
      const t = i / (beadCount + 1);
      const pos = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const arrow = new THREE.Mesh(beadGeo, beadMat);
      arrow.position.copy(pos).add(_vecA.set(0, 0.42, 0));
      arrow.lookAt(_vecB.copy(arrow.position).add(tan));
      this.routeGroup.add(arrow);
    }
  }

  private rebuildFloodPaths(
    floodPaths: FloodPathLine[],
    visible: boolean,
    emphasize: boolean,
  ): void {
    while (this.floodPathsGroup.children.length > 0) {
      const child = this.floodPathsGroup.children.pop() as THREE.Mesh;
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    if (!visible || floodPaths.length === 0) return;

    const lineMat = new THREE.MeshStandardMaterial({
      color: emphasize ? 0x38bdf8 : 0x0ea5e9,
      emissive: emphasize ? 0x0284c7 : 0x0369a1,
      emissiveIntensity: emphasize ? 1.15 : 0.72,
      roughness: 0.18,
      metalness: 0.3,
      transparent: true,
      opacity: emphasize ? 0.92 : 0.68,
    });
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: emphasize ? 0.95 : 0.75,
    });
    const arrowGeo = new THREE.ConeGeometry(0.32, 0.78, 5);
    arrowGeo.rotateX(Math.PI / 2);

    floodPaths.forEach((fp) => {
      if (fp.points.length < 4) return;
      const pts: THREE.Vector3[] = [];
      const stride = Math.max(1, Math.floor(fp.points.length / 26));
      for (let i = 0; i < fp.points.length; i += stride) {
        const p = fp.points[i];
        const { x, z } = this.uvToWorldXZ(p.u, p.v);
        const y = this.worldYAtUv(p.u, p.v) + 0.24;
        pts.push(new THREE.Vector3(x, y, z));
      }
      if (pts.length < 3) return;
      const curve = new THREE.CatmullRomCurve3(pts);
      const radius = emphasize ? 0.24 : 0.16;
      const geo = new THREE.TubeGeometry(curve, Math.min(64, pts.length * 3), radius, 6, false);
      const mesh = new THREE.Mesh(geo, lineMat);
      this.floodPathsGroup.add(mesh);

      // Directional downhill flow arrows showing predicted surge direction
      const markerTs = [0.35, 0.72];
      markerTs.forEach((t) => {
        const pos = curve.getPointAt(t);
        const tan = curve.getTangentAt(t);
        const arrow = new THREE.Mesh(arrowGeo, arrowMat);
        arrow.position.copy(pos).add(_vecA.set(0, 0.24, 0));
        arrow.lookAt(_vecB.copy(arrow.position).add(tan));
        this.floodPathsGroup.add(arrow);
      });
    });
  }

  private rebuildHazardRipples(hotspots: HazardHotspot[], waterY: number): void {
    while (this.rippleGroup.children.length > 0) {
      const child = this.rippleGroup.children.pop() as THREE.Mesh;
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
    this.rippleRings = [];

    if (!hotspots || hotspots.length === 0) return;

    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const dotGeo = new THREE.CircleGeometry(0.55, 16);
    dotGeo.rotateX(-Math.PI / 2);

    hotspots.forEach((h, hIdx) => {
      const { x, z } = this.uvToWorldXZ(h.u, h.v);
      const terrainY = this.worldYAtUv(h.u, h.v);
      // Float cleanly above either terrain slope or floodwater plane so ripples never clip
      const baseY = (h.kind === 'flood' ? Math.max(terrainY, waterY) : terrainY) + 0.42;
      const baseScale = 2.6 + h.intensity * 1.9;
      const colorHex = h.kind === 'flood' ? 0xff1f3a : 0xff3b1f;

      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xff3048,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.set(x, baseY + 0.04, z);
      dot.renderOrder = 7;
      this.rippleGroup.add(dot);

      // 3 staggered concentric expanding red ripple waves per hazard hotspot
      for (let r = 0; r < 3; r++) {
        const phase = (r / 3 + hIdx * 0.17) % 1;
        const mat = new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: (1 - phase) * 0.88,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(ringGeo, mat);
        const s = 0.45 + phase * baseScale;
        mesh.position.set(x, baseY + r * 0.02, z);
        mesh.scale.set(s, 1, s);
        mesh.renderOrder = 6;
        this.rippleGroup.add(mesh);
        this.rippleRings.push({ mesh, mat, phase, maxScale: baseScale });
      }
    });
  }

  public setCameraPreset(preset: CameraPreset): void {
    const goalPos = new THREE.Vector3();
    const goalTarget = new THREE.Vector3(0, 2.2, 0);

    if (preset === 'top') {
      goalPos.set(0, 96, 16);
      goalTarget.set(0, 0, 0);
    } else if (preset === 'route' && this.currentState?.route) {
      const r = this.currentState.route;
      const midU = (r.startU + r.shelter.u) * 0.5;
      const midV = (r.startV + r.shelter.v) * 0.5;
      const midXZ = this.uvToWorldXZ(midU, midV);
      const midY = this.worldYAtUv(midU, midV);
      const dist = Math.max(
        26,
        Math.hypot(r.startU - r.shelter.u, r.startV - r.shelter.v) * WORLD_SIZE * 1.15,
      );
      goalTarget.set(midXZ.x, midY + 1.2, midXZ.z);
      goalPos.set(midXZ.x + dist * 0.65, midY + dist * 0.62, midXZ.z + dist * 0.72);
    } else {
      goalPos.set(60, 46, 70);
      goalTarget.set(0, 2.5, 0);
    }

    if (this.isSoftwareGl) {
      this.camera.position.copy(goalPos);
      this.controls.target.copy(goalTarget);
      this.controls.update();
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.requestRender();
    } else {
      this.camGoalPos = goalPos;
      this.camGoalTarget = goalTarget;
      this.requestRender();
    }
  }

  private cancelCameraTransition = (): void => {
    this.camGoalPos = null;
    this.camGoalTarget = null;
  };

  private onControlsChange = (): void => {
    this.requestRender();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved > 6) return; // Ignore drags/orbits
    if (!this.currentState?.routePickMode || !this.terrainMesh) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh, false);
    if (hits.length > 0) {
      const p = hits[0].point;
      const u = Math.max(0.03, Math.min(0.97, p.x / this.worldW + 0.5));
      const v = Math.max(0.03, Math.min(0.97, p.z / this.worldD + 0.5));
      this.callbacks.onTerrainClick(u, v);
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onWebglError('WebGL rendering context was interrupted.');
  };

  private handleContextRestored = (): void => {
    this.requestRender();
  };

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.requestRender();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame((nowMs) => {
      if (this.disposed) return;
      this.renderDirty = false;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;

      // Smooth damped camera preset transitions
      let keepGoing = this.needsAnimation;
      if (this.camGoalPos && this.camGoalTarget) {
        const k = 1 - Math.exp(-5.5 * dt);
        this.camera.position.lerp(this.camGoalPos, k);
        this.controls.target.lerp(this.camGoalTarget, k);
        if (
          this.camera.position.distanceTo(this.camGoalPos) < 0.15 &&
          this.controls.target.distanceTo(this.camGoalTarget) < 0.15
        ) {
          this.camera.position.copy(this.camGoalPos);
          this.controls.target.copy(this.camGoalTarget);
          this.camGoalPos = null;
          this.camGoalTarget = null;
        } else {
          keepGoing = true;
        }
      }

      // Animate falling rain & gently drifting clouds on active storm
      if (this.rainLines.visible && !this.isSoftwareGl) {
        const arr = this.rainPositions;
        const fallSpeed = 34 * dt;
        const driftX = -6 * dt;
        for (let i = 0; i < this.rainCount; i++) {
          const base = i * 6;
          arr[base] += driftX;
          arr[base + 1] -= fallSpeed;
          arr[base + 3] += driftX;
          arr[base + 4] -= fallSpeed;
          if (arr[base + 1] < 0) {
            const nx = (Math.random() - 0.5) * WORLD_SIZE * 1.15;
            const ny = 31 + Math.random() * 6;
            const nz = (Math.random() - 0.5) * WORLD_SIZE * 1.15;
            arr[base] = nx;
            arr[base + 1] = ny;
            arr[base + 2] = nz;
            arr[base + 3] = nx - 0.35;
            arr[base + 4] = ny - 1.9;
            arr[base + 5] = nz + 0.18;
          }
        }
        (this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        this.cloudsGroup.rotation.y += dt * 0.035;
      }

      // Subtle diamond spin on origin beacon when animating
      if (this.originMarker.visible && this.originMarker.userData.crown && !this.isSoftwareGl) {
        this.originMarker.userData.crown.rotation.y += dt * 1.4;
      }

      // Expand & fade concentric red ripple waves over heavily flooded / unsafe hazard zones
      if (this.rippleRings.length > 0 && !this.isSoftwareGl) {
        this.rippleClock += dt;
        for (let i = 0; i < this.rippleRings.length; i++) {
          const item = this.rippleRings[i];
          const t = (item.phase + this.rippleClock * 0.52) % 1;
          const s = 0.45 + t * item.maxScale;
          item.mesh.scale.set(s, 1, s);
          item.mat.opacity = Math.max(0, (1 - t) * (1 - t * 0.25) * 0.92);
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (!this.disposed && (this.renderDirty || keepGoing)) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.bumpTexture.dispose();
    this.strataTexture.dispose();
    if (this.terrainTexture) this.terrainTexture.dispose();
    this.terrainMat.dispose();
    this.waterMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
