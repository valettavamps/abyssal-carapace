import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MOUSE, TOUCH } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import {
  DRONE_ROLES,
  MODEL_FILES,
  QUALITY_PRESETS,
  detectQuality,
  qualityPresetsFor,
  resolveDroneGlow,
  resolveQuality,
  type CosmeticLoadout,
  zoneById,
  clampToZone,
  clampCameraY,
  isCameraDrag,
  depthBand,
  type BaySlot,
  type DroneRole,
  type PlayerSnapshot,
  type QualityLevel,
  type QualityPreset,
} from "@abyssal/shared";
import { probeGraphics } from "./gl-probe.js";
import {
  applyShellCaustics,
  buildCausticSeabed,
  buildGodRay,
  createCausticUniforms,
  makeCausticTexture,
  makeSandTexture,
  makeSoftSprite,
  type CausticUniforms,
} from "./atmosphere.js";
import { REEF_MODEL_FILES, WATER_SURFACE_Y, WorldEnvironment, zoneFog } from "./world-env.js";
import { detectPhoneLike } from "./phone.js";
import type { TouchMove } from "./phone.js";

const MODEL_BY_ROLE: Record<DroneRole, string> = {
  miner: "drone_shell_miner.glb",
  missile: "drone_shell_missile.glb",
  ewar: "drone_shell_ewar.glb",
  scanner: "drone_shell_scanner.glb",
  guard: "drone_shell_guard.glb",
};

const MODEL_YAW: Record<string, number> = {
  sea_turtle_carrier: 0,
  drone_shell_miner: 0,
  drone_shell_missile: 0,
  drone_shell_ewar: Math.PI / 2,
  drone_shell_scanner: Math.PI / 2,
  drone_shell_guard: Math.PI / 2,
  module_cargo_pod: Math.PI / 2,
};

const CARRIER_SCALE = 9;
const DRONE_SCALE = 1.22;
const POD_SCALE = 2.05;
const QUALITY_KEY = "coratide-quality";
const MAX_TRAIL_DRONES = 20;

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vignette: { value: 0.28 },
    grade: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    uniform float grade;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec3 graded = mix(color.rgb, color.rgb * vec3(0.84, 0.95, 1.08), 0.28 * grade);
      graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.08 * grade);
      float dist = distance(vUv, vec2(0.5));
      graded *= 1.0 - vignette * smoothstep(0.38, 0.92, dist);
      gl_FragColor = vec4(graded, color.a);
    }
  `,
};

interface PbrSource {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
  emissiveMap: THREE.Texture | null;
  emissive: THREE.Color;
  color: THREE.Color;
  metalness: number;
  roughness: number;
}

interface DroneVisual {
  role: DroneRole;
  root: THREE.Group;
  phase: number;
  trail: THREE.Mesh;
  trailPositions: Float32Array;
  glowColor: THREE.Color;
}

export class UnderwaterScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly loadedModels = new Set<string>();
  fps = 0;
  webglErrors: string[] = [];
  lastRenderMs = 0;
  lastUpdateMs = 0;
  drawCalls = 0;
  triangles = 0;
  renderPasses = 0;
  pixelRatio = 1;
  readonly antialias: boolean;

  private maxAnisotropy = 1;
  private carrierVisual: THREE.Object3D | null = null;
  private compareVisual: THREE.Object3D | null = null;
  private compareLock = false;
  private appliedCarapaceSkin = "";
  private crackLines: THREE.LineSegments | null = null;
  private otherCarriers = new Map<string, THREE.Object3D>();
  private wreckMeshes = new Map<string, THREE.Object3D>();
  private hatchPulse: THREE.Mesh | null = null;
  private hullHalfWidth = 3.9;
  private podHalfThickness = 0.22;
  private quality: QualityLevel = "medium";
  private detectedQuality: QualityLevel = "medium";
  private preset: QualityPreset = QUALITY_PRESETS.medium;
  private readonly phoneLike: boolean;
  private touchMove: TouchMove = { x: 0, y: 0, climb: 0 };
  private hemiLight: THREE.HemisphereLight | null = null;
  private abyssFill: THREE.PointLight | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gtaoPass: GTAOPass | null = null;
  private gradePass: ShaderPass | null = null;
  private readonly causticUniforms: CausticUniforms = createCausticUniforms();

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly loader = new GLTFLoader();
  private readonly carrier = new THREE.Group();
  private readonly drones: DroneVisual[] = [];
  private readonly pods: THREE.Object3D[] = [];
  private readonly bayHatches: THREE.Mesh[] = [];
  private readonly keys = new Set<string>();
  private readonly clock = new THREE.Clock();
  private snow: THREE.Points;
  private readonly rays: THREE.Mesh[] = [];
  private readonly current: THREE.Mesh;
  private readonly bubbles: THREE.Points;
  private bubbleLife: Float32Array;
  private causticSeabed: THREE.Mesh;
  private shaderCaustics: THREE.Mesh;
  private worldEnv: WorldEnvironment;
  private zoneId = "home-reef";
  onContextLandmark: ((landmarkId: string, x: number, y: number) => void) | null = null;
  private cheapCausticTexture: THREE.CanvasTexture | null = null;
  private keyLight: THREE.DirectionalLight;
  private carrierTemplate: THREE.Object3D | null = null;
  private podTemplate: THREE.Object3D | null = null;
  private droneTemplates = new Map<DroneRole, THREE.Object3D>();
  private destination: THREE.Vector3 | null = null;
  private pointerDown: { x: number; y: number; button: number } | null = null;
  private pointerDragged = false;
  private captureLock = false;
  private hideCaptureActors = false;
  private frames = 0;
  private fpsAt = performance.now();
  private lastSnapshot: PlayerSnapshot | null = null;
  private spawned = false;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2);
  private readonly carrierForward = new THREE.Vector3(0, 0, 1);
  private readonly sprite = makeSoftSprite();
  private readonly followTarget = new THREE.Vector3();
  private readonly droneTarget = new THREE.Vector3();
  private readonly dronePrev = new THREE.Vector3();
  private readonly droneFlight = new THREE.Vector3();
  private readonly droneRear = new THREE.Vector3();
  private readonly trailSide = new THREE.Vector3();
  private readonly trailDir = new THREE.Vector3();
  private readonly trailView = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly steerForward = new THREE.Vector3();
  private readonly steerRight = new THREE.Vector3();
  private readonly steerMove = new THREE.Vector3();
  private readonly destDelta = new THREE.Vector3();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const graphics = probeGraphics();
    this.antialias = graphics.antialias;
    this.phoneLike = detectPhoneLike();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.antialias,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const detail = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)]
        .filter(Boolean)
        .join(" | ");
      this.webglErrors.push(detail || "shader compile failed");
    };
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.48;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 720);
    this.camera.position.set(-12.4, 5.1, 18.6);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.target.set(0.2, 3.0, 7.6);
    this.controls.maxDistance = 160;
    this.controls.minDistance = 6;
    this.controls.maxPolarAngle = Math.PI - 0.14;
    this.controls.minPolarAngle = 0.14;
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: undefined as unknown as THREE.MOUSE };
    this.controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
    canvas.style.touchAction = "none";

    this.scene.background = new THREE.Color(0x042433);
    this.scene.fog = new THREE.FogExp2(0x06344a, 0.02);

    this.keyLight = this.buildLights();
    this.worldEnv = new WorldEnvironment(this.scene);
    this.buildSeafloor();
    this.causticSeabed = this.buildCheapCaustics();
    this.scene.add(this.causticSeabed);
    this.shaderCaustics = buildCausticSeabed(this.causticUniforms);
    this.scene.add(this.shaderCaustics);
    this.snow = this.buildSnow(QUALITY_PRESETS.medium.marineSnow);
    this.current = this.buildCurrent();
    this.current.visible = false;
    this.buildGodRays(QUALITY_PRESETS.high.godRays);
    this.bubbles = this.buildBubbles(QUALITY_PRESETS.high.bubbleParticles);
    this.bubbleLife = new Float32Array(QUALITY_PRESETS.high.bubbleParticles);
    this.scene.add(this.carrier);
    this.carrier.rotation.y = -1.05;

    this.detectedQuality = this.detectDefaultQuality();
    const saved = localStorage.getItem(QUALITY_KEY);
    this.setQuality(resolveQuality(saved, this.detectedQuality), false);

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (e) => this.keys.add(e.key.toLowerCase()));
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    canvas.addEventListener("pointermove", (e) => this.onPointerMove(e));
    canvas.addEventListener("pointerup", (e) => this.onPointerUp(e));
    canvas.addEventListener("pointercancel", () => this.resetPointer());
    canvas.addEventListener("contextmenu", (e) => this.onContext(e));
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  getDetectedQuality(): QualityLevel {
    return this.detectedQuality;
  }

  setQuality(level: QualityLevel, persist: boolean): void {
    if (level === this.quality && this.carrierVisual) {
      if (persist) localStorage.setItem(QUALITY_KEY, level);
      return;
    }
    this.quality = level;
    this.preset = qualityPresetsFor(this.phoneLike)[level];
    if (persist) localStorage.setItem(QUALITY_KEY, level);
    this.applyPixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.preset.shadows && this.antialias;
    const shadowSize = Math.max(1, this.preset.shadowMapSize);
    if (this.keyLight.shadow.mapSize.x !== shadowSize) {
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
      this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    }
    const fog = zoneFog(this.zoneId);
    this.scene.fog = new THREE.FogExp2(fog.color, level === "low" ? fog.density * 0.7 : fog.density);
    this.scene.background = new THREE.Color(fog.background);
    this.worldEnv.setQuality(level, this.preset);
    this.renderer.toneMapping = level === "low" ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.scene.environmentIntensity = level === "low" ? 0.34 : 0.44;
    this.keyLight.castShadow = this.preset.shadows;
    this.shaderCaustics.visible = false;
    this.causticSeabed.visible = false;
    if (this.floorMesh) this.floorMesh.visible = false;
    this.snow.visible = this.preset.marineSnow > 0 && this.quality !== "low";
    this.bubbles.visible = this.preset.bubbleParticles > 0 && this.quality !== "low";
    this.current.visible = false;
    const currentMat = this.current.material as THREE.MeshLambertMaterial;
    currentMat.transparent = this.quality !== "low";
    currentMat.opacity = this.quality === "low" ? 1 : 0.86;
    currentMat.depthWrite = this.quality === "low";
    currentMat.needsUpdate = true;
    const contact = this.carrier.getObjectByName("contact-shadow");
    if (contact) contact.visible = true;
    (this.causticSeabed.material as THREE.MeshBasicMaterial).opacity = level === "low" ? 0.28 : 0.34;
    this.causticUniforms.uCausticStrength.value = this.preset.caustics ? (level === "low" ? 0.28 : 0.42) : 0;
    this.syncEnvironmentMaterials();
    this.rebuildSnow(this.preset.marineSnow);
    this.refreshMaterials();
    this.appliedCarapaceSkin = "";
    if (this.lastSnapshot) this.applyCosmetics(this.lastSnapshot.cosmetics);
    this.rays.forEach((ray, i) => {
      ray.visible = i < this.preset.godRays;
    });
    this.setupComposer();
    this.applyZoneMood();
  }

  async loadModels(): Promise<void> {
    await MeshoptSimplifier.ready;
    const loads = MODEL_FILES.map(async (file) => {
      const gltf = await this.loader.loadAsync(`/models/${file}`);
      this.loadedModels.add(file);
      return [file, gltf.scene] as const;
    });
    const results = await Promise.all(loads);
    await this.worldEnv.load();
    for (const file of REEF_MODEL_FILES) this.loadedModels.add(file);
    this.worldEnv.setQuality(this.quality, this.preset);
    for (const [file, scene] of results) {
      this.cacheMaterials(scene);
      this.prepareMaterials(scene, file.startsWith("drone_shell_"));
      scene.userData.drone = file.startsWith("drone_shell_");
      if (file === "sea_turtle_carrier.glb") this.carrierTemplate = scene;
      else if (file === "module_cargo_pod.glb") this.podTemplate = scene;
      else {
        const role = (Object.entries(MODEL_BY_ROLE).find(([, f]) => f === file)?.[0] ?? null) as DroneRole | null;
        if (role) this.droneTemplates.set(role, scene);
      }
    }
    if (!this.carrierTemplate) throw new Error("sea_turtle_carrier.glb failed to load");
    const carrierMesh = this.wrapModel(this.carrierTemplate, "sea_turtle_carrier", CARRIER_SCALE);
    this.carrierVisual = carrierMesh;
    this.carrier.add(carrierMesh);
    this.carrier.position.set(0, 0, 0);
    this.carrier.rotation.set(0, 0, 0);
    this.carrier.updateMatrixWorld(true);
    const hullBox = new THREE.Box3().setFromObject(carrierMesh);
    this.hullHalfWidth = Math.max(Math.abs(hullBox.min.x), Math.abs(hullBox.max.x));
    if (this.podTemplate) {
      const probe = this.wrapModel(this.podTemplate, "module_cargo_pod", POD_SCALE);
      probe.updateMatrixWorld(true);
      const podBox = new THREE.Box3().setFromObject(probe);
      this.podHalfThickness = Math.max(0.1, (podBox.max.x - podBox.min.x) / 2);
    }
    this.carrier.position.set(0, 3.05, 8);
    this.carrier.rotation.y = -1.05;
    this.prepareMaterials(carrierMesh, false);

    for (const role of DRONE_ROLES) {
      const template = this.droneTemplates.get(role);
      if (!template) throw new Error(`${MODEL_BY_ROLE[role]} failed to load`);
      const root = this.wrapModel(template, MODEL_BY_ROLE[role].replace(".glb", ""), DRONE_SCALE);
      root.visible = false;
      this.prepareMaterials(root, true);
      this.addDroneGlow(root, "#3ad4e6");
      this.scene.add(root);
      const trail = this.makeTrail(QUALITY_PRESETS.high.trailSegments);
      this.scene.add(trail.mesh);
      this.drones.push({
        role,
        root,
        phase: this.drones.length * 1.15,
        trail: trail.mesh,
        trailPositions: trail.positions,
        glowColor: new THREE.Color("#3ad4e6"),
      });
    }
  }

  applySnapshot(snapshot: PlayerSnapshot): void {
    this.lastSnapshot = snapshot;
    if (snapshot.zoneId && snapshot.zoneId !== this.zoneId) {
      this.zoneId = snapshot.zoneId;
      this.worldEnv.setZone(snapshot.zoneId);
      const fog = zoneFog(this.zoneId);
      this.scene.background = new THREE.Color(fog.background);
      this.scene.fog = new THREE.FogExp2(fog.color, this.quality === "low" ? fog.density * 0.7 : fog.density);
      this.applyZoneMood();
    }
    this.worldEnv.setOverviewMarkers(snapshot.overview ?? []);
    this.worldEnv.setStationSkin(snapshot.cosmetics?.station?.color ?? null);
    this.worldEnv.setOutposts(snapshot.outposts ?? []);
    const serverDriven = snapshot.nav?.mode && snapshot.nav.mode !== "idle";
    const localSteer =
      this.keys.size > 0 ||
      Math.abs(this.touchMove.x) > 0.08 ||
      Math.abs(this.touchMove.y) > 0.08 ||
      this.touchMove.climb !== 0;
    const drift = Math.hypot(
      this.carrier.position.x - snapshot.position.x,
      this.carrier.position.y - snapshot.position.y,
      this.carrier.position.z - snapshot.position.z,
    );
    if (serverDriven || !this.spawned) {
      this.carrier.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
      this.spawned = true;
    } else if (!this.destination && !localSteer && drift > 6) {
      this.carrier.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    } else if (!this.destination && !localSteer && drift > 0.85) {
      this.destDelta.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
      this.carrier.position.lerp(this.destDelta, 0.18);
    }
    this.syncPods(snapshot.bays);
    this.applyCosmetics(snapshot.cosmetics);
    this.syncCombatVisuals(snapshot);
    for (const drone of this.drones) {
      const state = snapshot.drones[drone.role];
      const visible = !this.hideCaptureActors && state.status !== "docked";
      if (drone.root.visible !== visible) drone.root.visible = visible;
      const glow = resolveDroneGlow(state.glow);
      const glowColor = snapshot.cosmetics?.drone?.color ?? glow.color;
      if (drone.glowColor.getHexString() !== new THREE.Color(glowColor).getHexString()) {
        drone.glowColor.set(glowColor);
        drone.root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.userData.biolume && mesh.material instanceof THREE.MeshBasicMaterial) {
            mesh.material.color.copy(drone.glowColor);
          }
        });
      }
      if (state.status === "docked") this.clearTrail(drone);
      const biolumeVisible = this.quality !== "low" || Boolean(snapshot.cosmetics?.drone);
      drone.root.traverse((obj) => {
        if (obj.userData.biolume && obj.visible !== biolumeVisible) obj.visible = biolumeVisible;
      });
    }
  }

  getCarrierSpeed(): number {
    return this.lastSnapshot?.derived.speed ?? 14;
  }

  private crackedApplied = false;

  private syncCombatVisuals(snapshot: PlayerSnapshot): void {
    const cracked = Boolean(snapshot.combat?.cracked);
    if (this.carrierVisual && cracked !== this.crackedApplied) {
      this.carrierVisual.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.biolume) return;
        const material = mesh.material as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
        if (material && "color" in material) {
          material.color.offsetHSL(0, 0, cracked ? -0.08 : 0.08);
        }
      });
      this.crackedApplied = cracked;
    }
    if (cracked && !this.crackLines) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([-1.4, 0.4, 0.2, 0.2, 1.1, 0.6, 0.2, 1.1, 0.6, 1.5, 0.2, -0.3, -0.6, 0.8, -1.1, 0.9, 0.1, -0.4], 3),
      );
      this.crackLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2a1810 }));
      this.carrier.add(this.crackLines);
    }
    if (this.crackLines) this.crackLines.visible = cracked && !this.hideCaptureActors;

    const seen = new Set<string>();
    const showOthers = snapshot.zone?.security !== "high";
    const others = (snapshot.nearby ?? [])
      .filter((other) => other.kind === "player")
      .sort((a, b) => {
        const da = Math.hypot(
          a.position.x - snapshot.position.x,
          a.position.y - snapshot.position.y,
          a.position.z - snapshot.position.z,
        );
        const db = Math.hypot(
          b.position.x - snapshot.position.x,
          b.position.y - snapshot.position.y,
          b.position.z - snapshot.position.z,
        );
        return da - db;
      })
      .slice(0, 1);
    for (const other of others) {
      if (!showOthers || !this.carrierTemplate) continue;
      seen.add(other.id);
      let mesh = this.otherCarriers.get(other.id);
      if (!mesh) {
        if (this.quality === "low" && this.carrierVisual) {
          mesh = this.carrierVisual.clone(true);
        } else {
          mesh = this.wrapModel(this.carrierTemplate.clone(true), "sea_turtle_carrier", 9);
          this.prepareMaterials(mesh, false);
        }
        this.scene.add(mesh);
        this.otherCarriers.set(other.id, mesh);
      }
      mesh.position.set(other.position.x, other.position.y, other.position.z);
      mesh.visible = !this.hideCaptureActors;
    }
    for (const [id, mesh] of this.otherCarriers) {
      if (!seen.has(id)) mesh.visible = false;
    }

    const wreckSeen = new Set<string>();
    for (const wreck of (snapshot.wrecks ?? []).slice(0, 2)) {
      wreckSeen.add(wreck.id);
      let mesh = this.wreckMeshes.get(wreck.id);
      if (!mesh && this.podTemplate) {
        mesh = this.wrapModel(this.podTemplate.clone(true), "module_cargo_pod", 2.4);
        this.prepareMaterials(mesh, false);
        this.scene.add(mesh);
        this.wreckMeshes.set(wreck.id, mesh);
      }
      if (mesh) {
        mesh.position.set(wreck.position.x, wreck.position.y, wreck.position.z);
        mesh.visible = snapshot.zoneId === wreck.zoneId && !this.hideCaptureActors;
      }
    }
    for (const [id, mesh] of this.wreckMeshes) {
      if (!wreckSeen.has(id)) mesh.visible = false;
    }

    const hatched = snapshot.eggSlots?.some((egg) => !egg.buried);
    if (hatched && snapshot.zoneId === "home-reef") {
      if (!this.hatchPulse) {
        this.hatchPulse = new THREE.Mesh(
          new THREE.SphereGeometry(1.2, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xf3e2bc, transparent: true, opacity: 0.45 }),
        );
        this.scene.add(this.hatchPulse);
      }
      this.hatchPulse.visible = this.quality !== "low";
      this.hatchPulse.position.set(snapshot.position.x, snapshot.position.y + 0.6, snapshot.position.z);
    } else if (this.hatchPulse) {
      this.hatchPulse.visible = false;
    }
  }

  update(): void {
    const updateStart = performance.now();
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.steer(dt);
    this.animateWorld(t);
    this.animateDrones(t, dt);
    if (this.hideCaptureActors) {
      this.carrier.visible = false;
      for (const drone of this.drones) {
        drone.root.visible = false;
        drone.trail.visible = false;
      }
      this.bubbles.visible = false;
      this.snow.visible = false;
    }
    if (!this.captureLock) {
      this.followTarget.copy(this.carrier.position);
      this.followTarget.y += 0.35;
      this.controls.target.lerp(this.followTarget, 0.08);
    }
    this.controls.update();
    if (!this.captureLock) {
      const zone = zoneById(this.zoneId);
      this.camera.position.y = clampCameraY(zone, this.camera.position.x, this.camera.position.z, this.camera.position.y);
      this.camera.lookAt(this.controls.target);
    }
    const renderStart = performance.now();
    this.renderer.info.reset();
    if (this.composer) {
      this.composer.render();
      this.renderPasses = this.composer.passes.length;
    } else {
      this.renderer.render(this.scene, this.camera);
      this.renderPasses = 1;
    }
    this.lastRenderMs = performance.now() - renderStart;
    this.drawCalls = this.renderer.info.render.calls;
    this.triangles = this.composer
      ? Math.round(this.renderer.info.render.triangles / Math.max(1, this.composer.passes.length))
      : this.renderer.info.render.triangles;
    this.pixelRatio = this.renderer.getPixelRatio();
    this.lastUpdateMs = performance.now() - updateStart;
    this.frames += 1;
    const now = performance.now();
    if (now - this.fpsAt >= 1000) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsAt));
      this.frames = 0;
      this.fpsAt = now;
    }
  }

  carrierPosition(): { x: number; y: number; z: number } {
    return { x: this.carrier.position.x, y: this.carrier.position.y, z: this.carrier.position.z };
  }

  private detectDefaultQuality(): QualityLevel {
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
    return detectQuality({
      renderer,
      hardwareConcurrency: navigator.hardwareConcurrency,
      phoneLike: this.phoneLike,
    });
  }

  setTouchMove(move: TouchMove): void {
    this.touchMove = move;
  }

  getTouchMove(): TouchMove {
    return { ...this.touchMove };
  }

  isPhoneLike(): boolean {
    return this.phoneLike;
  }

  private applyZoneMood(): void {
    const abyss = zoneById(this.zoneId).band === "abyssal_dark_water";
    document.body.classList.toggle("abyss-readable", abyss);
    if (this.hemiLight) this.hemiLight.intensity = abyss ? 1.42 : 0.88;
    this.scene.environmentIntensity = abyss ? (this.quality === "low" ? 0.52 : 0.66) : this.quality === "low" ? 0.34 : 0.44;
    this.renderer.toneMappingExposure = abyss ? 1.28 : 1.04;
    if (this.abyssFill) {
      this.abyssFill.intensity = abyss ? 4.2 : 0;
      this.abyssFill.distance = 78;
      this.abyssFill.position.set(this.carrier.position.x + 0.4, this.carrier.position.y + 3.2, this.carrier.position.z + 1.2);
    }
    const fog = zoneFog(this.zoneId);
    this.scene.background = new THREE.Color(fog.background);
    this.scene.fog = new THREE.FogExp2(fog.color, this.quality === "low" ? fog.density * 0.72 : fog.density);
  }

  private setupComposer(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.gtaoPass = null;
    this.gradePass = null;
    const software = !this.antialias;
    if (software) return;
    if (!this.preset.bloom && !this.preset.ambientOcclusion && !this.preset.colorGrade) return;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.preset.ambientOcclusion) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.gtaoPass = new GTAOPass(this.scene, this.camera, size.x, size.y);
      this.gtaoPass.output = GTAOPass.OUTPUT.Default;
      this.gtaoPass.blendIntensity = 0.55;
      this.gtaoPass.updateGtaoMaterial({
        radius: 0.35,
        distanceExponent: 1.4,
        thickness: 0.6,
        scale: 1,
        samples: 8,
      });
      composer.addPass(this.gtaoPass);
    }
    if (this.preset.bloom) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.bloomPass = new UnrealBloomPass(size, 0.18, 0.28, 0.86);
      composer.addPass(this.bloomPass);
    }
    if (this.preset.colorGrade || this.preset.vignette) {
      this.gradePass = new ShaderPass(GradeShader);
      this.gradePass.uniforms.vignette!.value = this.preset.vignette ? 0.24 : 0;
      this.gradePass.uniforms.grade!.value = this.preset.colorGrade ? 1 : 0;
      composer.addPass(this.gradePass);
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private wrapModel(template: THREE.Object3D, key: string, scale: number): THREE.Group {
    const group = new THREE.Group();
    const clone = template.clone(true);
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) delete mesh.userData.pbr;
    });
    this.cacheMaterials(clone);
    clone.rotation.y = MODEL_YAW[key] ?? 0;
    group.add(clone);
    group.scale.setScalar(scale);
    return group;
  }

  private cacheMaterials(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.biolume || mesh.userData.skinOverlay) return;
      const source = mesh.material as THREE.MeshStandardMaterial;
      const cached = mesh.userData.pbr as PbrSource | undefined;
      if (cached?.map || cached?.color) return;
      const pbr: PbrSource = {
        map: source.map ?? null,
        normalMap: source.normalMap ?? null,
        roughnessMap: source.roughnessMap ?? null,
        metalnessMap: source.metalnessMap ?? null,
        aoMap: source.aoMap ?? null,
        emissiveMap: source.emissiveMap ?? null,
        emissive: source.emissive?.clone() ?? new THREE.Color(0x000000),
        color: source.color?.clone() ?? new THREE.Color(0xffffff),
        metalness: source.metalness ?? 0.28,
        roughness: source.roughness ?? 0.48,
      };
      mesh.userData.pbr = pbr;
    });
  }

  private refreshMaterials(): void {
    const roots = [this.carrierTemplate, this.podTemplate, ...this.droneTemplates.values()].filter(Boolean) as THREE.Object3D[];
    for (const root of roots) this.prepareMaterials(root, Boolean(root.userData.drone));
    if (this.carrierVisual) this.prepareMaterials(this.carrierVisual, false);
    for (const drone of this.drones) this.prepareMaterials(drone.root, true);
    for (const pod of this.pods) this.prepareMaterials(pod, false);
  }

  private prepareMaterials(root: THREE.Object3D, drone: boolean): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.biolume || mesh.userData.skinOverlay) return;
      mesh.castShadow = this.preset.shadows;
      mesh.receiveShadow = true;
      if (drone) mesh.userData.drone = true;
      if (!mesh.userData.pbr) this.cacheMaterials(mesh);
      const source = mesh.userData.pbr as PbrSource | undefined;
      if (!source) return;
      for (const texture of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap, source.aoMap, source.emissiveMap]) {
        if (!texture) continue;
        if (texture === source.map || texture === source.emissiveMap) texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = this.quality === "low" ? 1 : this.maxAnisotropy;
        texture.needsUpdate = true;
      }
      const params: THREE.MeshStandardMaterialParameters = {
        emissive: source.emissive,
        color: source.color,
        metalness: THREE.MathUtils.clamp(source.metalness * 0.55, 0.06, 0.48),
        roughness: THREE.MathUtils.clamp(source.roughness, 0.34, 0.8),
        envMapIntensity: drone ? 0.48 : 0.58,
        normalScale: new THREE.Vector2(1, 1),
      };
      if (source.map) params.map = source.map;
      if (this.quality !== "low" && source.normalMap) params.normalMap = source.normalMap;
      if (source.roughnessMap) params.roughnessMap = source.roughnessMap;
      if (source.metalnessMap) params.metalnessMap = source.metalnessMap;
      if (source.aoMap) params.aoMap = source.aoMap;
      if (source.emissiveMap) params.emissiveMap = source.emissiveMap;
      const previous = mesh.material;
      const material = this.quality === "low"
        ? new THREE.MeshBasicMaterial(source.map ? { map: source.map, color: source.color } : { color: source.color })
        : this.preset.clearcoat
          ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 0.48, clearcoatRoughness: 0.18 })
          : new THREE.MeshStandardMaterial(params);
      if (this.quality !== "low" && this.preset.caustics) applyShellCaustics(material, this.causticUniforms);
      mesh.material = material;
      this.applyLowLod(mesh);
      if (previous && previous !== material) {
        const list = Array.isArray(previous) ? previous : [previous];
        for (const old of list) old.dispose();
      }
    });
  }

  private addDroneGlow(root: THREE.Group, color: string): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const spots = [
      [0, 0.02, -0.42],
      [0.12, 0.04, 0.08],
      [-0.12, 0.04, 0.08],
      [0, 0.08, 0.28],
    ];
    for (const [x, y, z] of spots) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat.clone());
      lamp.position.set(x ?? 0, y ?? 0, z ?? 0);
      lamp.userData.biolume = true;
      root.add(lamp);
    }
  }

  private makeTrail(segments: number): { mesh: THREE.Mesh; positions: Float32Array } {
    const positions = new Float32Array(segments * 3);
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array(segments * 2 * 3);
    const colors = new Float32Array(segments * 2 * 3);
    const uvs = new Float32Array(segments * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uOpacity: { value: 0.7 } },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            vUv = uv;
            vColor = color;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            float edge = smoothstep(0.0, 0.38, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
            float tail = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.35);
            float alpha = edge * tail * uOpacity;
            if (alpha < 0.02) discard;
            vec3 glow = mix(vColor, vec3(0.82, 0.97, 1.0), 0.35);
            gl_FragColor = vec4(glow, alpha);
          }
        `,
        vertexColors: true,
      }),
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.userData.segments = segments;
    return { mesh, positions };
  }

  private clearTrail(drone: DroneVisual): void {
    drone.trail.visible = false;
  }

  private bayHardpoints(): THREE.Vector3[] {
    const flankX = this.hullHalfWidth + this.podHalfThickness - 0.42;
    return [
      new THREE.Vector3(-flankX, 0.02, 1.15),
      new THREE.Vector3(flankX, 0.02, 1.15),
      new THREE.Vector3(-flankX, 0.02, -1.25),
      new THREE.Vector3(flankX, 0.02, -1.25),
    ];
  }

  private syncPods(bays: BaySlot[]): void {
    while (this.pods.length < 4) {
      const pod = this.podTemplate ? this.wrapModel(this.podTemplate, "module_cargo_pod", POD_SCALE) : new THREE.Group();
      pod.visible = false;
      this.carrier.add(pod);
      this.pods.push(pod);
    }
    while (this.bayHatches.length < 4) {
      const hatch = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.18, 1.05),
        new THREE.MeshLambertMaterial({ color: 0x3d6d78, emissive: 0x12343c, emissiveIntensity: 0.18 }),
      );
      hatch.userData.bayHatch = true;
      hatch.castShadow = this.preset.shadows;
      this.carrier.add(hatch);
      this.bayHatches.push(hatch);
    }
    const hardpoints = this.bayHardpoints();
    bays.forEach((bay, i) => {
      const pod = this.pods[i]!;
      const hatch = this.bayHatches[i]!;
      const cargo = bay.fitting === "cargo_pod";
      pod.visible = cargo;
      hatch.visible = !cargo;
      pod.position.copy(hardpoints[i]!);
      hatch.position.copy(hardpoints[i]!);
      hatch.position.y += 0.08;
      if (pod.visible) this.prepareMaterials(pod, false);
    });
  }

  private applyCosmetics(loadout: CosmeticLoadout | undefined): void {
    if (this.compareLock) return;
    const carapace = loadout?.carapace?.color ?? "";
    if (this.carrierVisual) {
      this.tintObject(this.carrierVisual, carapace || null, 0.58);
      this.appliedCarapaceSkin = carapace;
    }
    const bayColor = loadout?.droneBay?.color ?? null;
    for (const hatch of this.bayHatches) {
      const material = hatch.material as THREE.MeshLambertMaterial;
      if (!hatch.userData.baseColor) hatch.userData.baseColor = material.color.clone();
      if (bayColor) {
        material.color.set(bayColor);
        material.emissive.set(bayColor);
        material.emissiveIntensity = 0.85;
      } else {
        material.color.copy(hatch.userData.baseColor as THREE.Color);
        material.emissive.set(0x12343c);
        material.emissiveIntensity = 0.18;
      }
      this.syncSkinOverlay(hatch, "bay-skin-ring", bayColor, 0.48, 0.045);
    }
    const droneColor = loadout?.drone?.color ?? null;
    for (const drone of this.drones) {
      this.tintObject(drone.root, droneColor, 0.62);
      if (droneColor) {
        drone.glowColor.set(droneColor);
        drone.root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.userData.biolume && mesh.material instanceof THREE.MeshBasicMaterial) {
            mesh.material.color.copy(drone.glowColor);
            mesh.visible = true;
            mesh.scale.setScalar(3.6);
          }
        });
      }
      this.syncSkinOverlay(drone.root, "drone-skin-ring", droneColor, 0.52, 0.04);
    }
    const podColor = loadout?.cargoPod?.color ?? null;
    for (const pod of this.pods) {
      this.tintObject(pod, pod.visible ? podColor : null, 0.85);
      if (pod.visible && podColor) {
        pod.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || mesh.userData.skinOverlay || mesh.userData.biolume) return;
          const material = mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
          if (!material?.color) return;
          if (!mesh.userData.baseMap && "map" in material) mesh.userData.baseMap = material.map ?? null;
          material.color.set(podColor);
          if ("map" in material) {
            material.map = null;
            material.needsUpdate = true;
          }
        });
      } else if (!podColor) {
        pod.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || mesh.userData.skinOverlay) return;
          const material = mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
          if (material && "map" in material && mesh.userData.baseMap !== undefined) {
            material.map = (mesh.userData.baseMap as THREE.Texture | null) ?? null;
            material.needsUpdate = true;
          }
        });
      }
      this.syncSkinOverlay(pod, "cargo-skin-band", pod.visible ? podColor : null, 0.42, 0.05);
    }
    this.worldEnv.setStationSkin(loadout?.station?.color ?? null);
  }

  private tintObject(root: THREE.Object3D, color: string | null, emissiveIntensity = 0.55): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.biolume || mesh.userData.skinOverlay) return;
      const material = mesh.material as THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
      if (!material || !("color" in material)) return;
      if (!mesh.userData.baseColor) mesh.userData.baseColor = material.color.clone();
      if (!mesh.userData.baseMap && "map" in material) mesh.userData.baseMap = material.map ?? null;
      if (color) {
        material.color.copy(mesh.userData.baseColor as THREE.Color).lerp(new THREE.Color(color), 0.92);
        if ("emissive" in material && material.emissive) {
          if (!mesh.userData.baseEmissive) mesh.userData.baseEmissive = material.emissive.clone();
          if (mesh.userData.baseEmissiveIntensity == null) mesh.userData.baseEmissiveIntensity = material.emissiveIntensity ?? 0;
          material.emissive.set(color);
          material.emissiveIntensity = emissiveIntensity;
        }
      } else {
        material.color.copy(mesh.userData.baseColor as THREE.Color);
        if ("emissive" in material && material.emissive && mesh.userData.baseEmissive) {
          material.emissive.copy(mesh.userData.baseEmissive as THREE.Color);
          material.emissiveIntensity = Number(mesh.userData.baseEmissiveIntensity ?? 0);
        }
      }
    });
  }

  private syncSkinOverlay(
    root: THREE.Object3D,
    name: string,
    color: string | null,
    radius: number,
    tube: number,
  ): void {
    let overlay = root.getObjectByName(name) as THREE.Mesh | undefined;
    if (!color) {
      if (overlay) overlay.visible = false;
      return;
    }
    if (!overlay) {
      overlay = new THREE.Mesh(
        new THREE.TorusGeometry(radius, tube, 8, 20),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 }),
      );
      overlay.name = name;
      overlay.userData.skinOverlay = true;
      overlay.rotation.x = Math.PI / 2;
      overlay.position.y = 0.18;
      root.add(overlay);
    }
    const material = overlay.material as THREE.MeshBasicMaterial;
    material.color.set(color);
    overlay.visible = true;
  }

  showCompareCarriers(): void {
    if (!this.carrierVisual) return;
    this.compareLock = true;
    if (!this.compareVisual) {
      this.compareVisual = this.cloneWithMaterials(this.carrierVisual);
      this.scene.add(this.compareVisual);
    }
    this.compareVisual.visible = true;
    this.compareVisual.position.copy(this.carrier.position).add(new THREE.Vector3(11.5, 0, 0));
    this.compareVisual.rotation.copy(this.carrier.rotation);
    this.compareVisual.scale.copy(this.carrierVisual.scale);
    this.tintObject(this.carrierVisual, null);
    this.tintObject(this.compareVisual, "#ff6a3d");
  }

  hideCompareCarriers(): void {
    this.compareLock = false;
    if (this.compareVisual) this.compareVisual.visible = false;
    this.appliedCarapaceSkin = "";
  }

  private cloneWithMaterials(root: THREE.Object3D): THREE.Object3D {
    const cloned = root.clone(true);
    cloned.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((mat) => mat.clone()) : mesh.material.clone();
    });
    return cloned;
  }

  private steer(dt: number): void {
    if (this.lastSnapshot?.nav?.mode && this.lastSnapshot.nav.mode !== "idle") return;
    const speed = this.getCarrierSpeed();
    const forward = this.steerForward;
    this.camera.getWorldDirection(forward);
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, 1);
    forward.normalize();
    const right = this.steerRight.crossVectors(forward, this.upAxis);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const move = this.steerMove.set(0, 0, 0);
    if (this.keys.has("w") || this.keys.has("arrowup")) move.add(forward);
    if (this.keys.has("s") || this.keys.has("arrowdown")) move.sub(forward);
    if (this.keys.has("a") || this.keys.has("arrowleft")) move.sub(right);
    if (this.keys.has("d") || this.keys.has("arrowright")) move.add(right);
    if (this.keys.has(" ") || this.keys.has("r")) move.y += 1;
    if (this.keys.has("c") || this.keys.has("f")) move.y -= 1;
    if (Math.abs(this.touchMove.x) > 0.08 || Math.abs(this.touchMove.y) > 0.08) {
      move.addScaledVector(right, this.touchMove.x);
      move.addScaledVector(forward, this.touchMove.y);
    }
    if (this.touchMove.climb) move.y += this.touchMove.climb;
    const previous = {
      x: this.carrier.position.x,
      y: this.carrier.position.y,
      z: this.carrier.position.z,
    };
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed * dt);
      this.carrier.position.add(move);
      this.destination = null;
    } else if (this.destination) {
      const delta = this.destDelta.copy(this.destination).sub(this.carrier.position);
      const dist = delta.length();
      if (dist < 0.35) this.destination = null;
      else this.carrier.position.add(delta.normalize().multiplyScalar(Math.min(dist, speed * dt)));
    }
    const zone = zoneById(this.zoneId);
    const clamped = clampToZone(
      zone,
      { x: this.carrier.position.x, y: this.carrier.position.y, z: this.carrier.position.z },
      previous,
    );
    this.carrier.position.set(clamped.x, clamped.y, clamped.z);
    if (move.lengthSq() > 0) {
      this.carrier.rotation.y = Math.atan2(move.x, move.z);
      this.carrier.rotation.x = THREE.MathUtils.clamp(-Math.atan2(move.y, Math.hypot(move.x, move.z) || 1e-6), -0.7, 0.7);
      this.carrierForward.set(move.x, move.y, move.z).normalize();
    }
  }

  private animateDrones(t: number, dt: number): void {
    const origin = this.carrier.position;
    let bubbleCursor = 0;
    const bubbleCap = this.preset.bubbleParticles;
    const bubblePos = this.bubbles.geometry.getAttribute("position") as THREE.BufferAttribute;
    const bubblesPerDrone = this.quality === "low" ? 3 : this.quality === "medium" ? 5 : 6;
    this.drones.forEach((drone, i) => {
      if (!drone.root.visible) {
        this.clearTrail(drone);
        return;
      }
      const status = this.lastSnapshot?.drones[drone.role].status ?? "orbit";
      const radius = status === "mining" ? 6.8 : 5.6 + i * 0.22;
      const speed = status === "mining" ? 0.55 : 0.72;
      const ang = t * speed + drone.phase;
      this.droneTarget.set(
        origin.x + Math.cos(ang) * radius,
        origin.y + 0.55 + Math.sin(t * 1.3 + i) * 0.28,
        origin.z + Math.sin(ang) * radius,
      );
      const serverPos = this.lastSnapshot?.drones[drone.role]?.position;
      if (serverPos) {
        this.droneTarget.set(serverPos.x, serverPos.y, serverPos.z);
      } else if (status === "mining") {
        const node = this.lastSnapshot?.overview.find((entry) => entry.kind === "coral_reef")?.position;
        this.droneTarget.set((node?.x ?? 10) + Math.cos(ang) * 1.8, (node?.y ?? origin.y) + 0.4, (node?.z ?? -4) + Math.sin(ang) * 1.8);
      }
      this.dronePrev.copy(drone.root.position);
      drone.root.position.lerp(this.droneTarget, 0.08);
      this.droneFlight.copy(drone.root.position).sub(this.dronePrev);
      if (this.droneFlight.lengthSq() > 0.00001) drone.root.rotation.y = Math.atan2(this.droneFlight.x, this.droneFlight.z);
      this.updateTrail(drone);
      this.droneRear.set(0, 0.04, -0.46).applyAxisAngle(this.upAxis, drone.root.rotation.y).add(drone.root.position);
      for (let b = 0; b < bubblesPerDrone && bubbleCursor < bubbleCap; b++) {
        const life = (t * 0.42 + i * 0.17 + b * 0.31) % 1;
        const rise = 0.06 + life * 0.72;
        const drift = Math.sin(t * 1.4 + i + b) * 0.05;
        bubblePos.setXYZ(bubbleCursor, this.droneRear.x + drift, this.droneRear.y + rise, this.droneRear.z + drift * 0.4);
        bubbleCursor += 1;
      }
    });
    for (let i = bubbleCursor; i < bubblePos.count; i++) bubblePos.setXYZ(i, 0, -20, 0);
    bubblePos.needsUpdate = true;
    void dt;
  }

  private updateTrail(drone: DroneVisual): void {
    const segments = this.preset.trailSegments;
    const positions = drone.trailPositions;
    this.droneRear.set(0, 0.02, -0.5).applyAxisAngle(this.upAxis, drone.root.rotation.y);
    const hx = drone.root.position.x + this.droneRear.x;
    const hy = drone.root.position.y + this.droneRear.y;
    const hz = drone.root.position.z + this.droneRear.z;
    if (!drone.trail.visible) {
      for (let i = 0; i < segments; i++) {
        positions[i * 3] = hx;
        positions[i * 3 + 1] = hy;
        positions[i * 3 + 2] = hz;
      }
    } else {
      const dx = hx - positions[3]!;
      const dy = hy - positions[4]!;
      const dz = hz - positions[5]!;
      if (dx * dx + dy * dy + dz * dz > 0.032) {
        for (let i = segments - 1; i > 0; i--) {
          positions[i * 3] = positions[(i - 1) * 3]!;
          positions[i * 3 + 1] = positions[(i - 1) * 3 + 1]!;
          positions[i * 3 + 2] = positions[(i - 1) * 3 + 2]!;
        }
      }
    }
    positions[0] = hx;
    positions[1] = hy;
    positions[2] = hz;

    const geo = drone.trail.geometry;
    const verts = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = geo.getAttribute("color") as THREE.BufferAttribute;
    const uvs = geo.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < segments; i++) {
      const px = positions[i * 3]!;
      const py = positions[i * 3 + 1]!;
      const pz = positions[i * 3 + 2]!;
      const prev = Math.max(0, i - 1);
      const next = Math.min(segments - 1, i + 1);
      const dx = positions[prev * 3]! - positions[next * 3]!;
      const dz = positions[prev * 3 + 2]! - positions[next * 3 + 2]!;
      this.trailDir.set(dx, 0, dz);
      if (this.trailDir.lengthSq() < 1e-6) this.trailDir.set(0, 0, 1);
      this.trailDir.normalize();
      this.camera.getWorldDirection(this.trailView);
      this.trailSide.crossVectors(this.trailDir, this.trailView);
      if (this.trailSide.lengthSq() < 1e-6) this.trailSide.crossVectors(this.trailDir, this.upAxis);
      this.trailSide.normalize();
      const along = segments <= 1 ? 0 : i / (segments - 1);
      const width = 0.014 + (1 - along) * 0.09;
      verts.setXYZ(
        i * 2,
        px + this.trailSide.x * width,
        py + this.trailSide.y * width,
        pz + this.trailSide.z * width,
      );
      verts.setXYZ(
        i * 2 + 1,
        px - this.trailSide.x * width,
        py - this.trailSide.y * width,
        pz - this.trailSide.z * width,
      );
      uvs.setXY(i * 2, along, 0);
      uvs.setXY(i * 2 + 1, along, 1);
      const fade = 0.25 + (1 - along) * 0.75;
      colors.setXYZ(i * 2, drone.glowColor.r * fade, drone.glowColor.g * fade, drone.glowColor.b * fade);
      colors.setXYZ(i * 2 + 1, drone.glowColor.r * fade, drone.glowColor.g * fade, drone.glowColor.b * fade);
    }
    verts.needsUpdate = true;
    colors.needsUpdate = true;
    uvs.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, (segments - 1) * 6));
    drone.trail.visible = !this.hideCaptureActors;
  }

  private buildCheapCaustics(): THREE.Mesh {
    const texture = makeCausticTexture();
    this.cheapCausticTexture = texture;
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(46, 64),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.05;
    return mesh;
  }

  private animateWorld(t: number): void {
    this.causticUniforms.uTime.value = t;
    if (this.cheapCausticTexture) {
      this.cheapCausticTexture.offset.set((t * 0.018) % 1, (t * 0.012) % 1);
      this.cheapCausticTexture.rotation = Math.sin(t * 0.07) * 0.04;
    }
    this.snow.position.y = (t * 0.12) % 2.4;
    this.snow.rotation.y = t * 0.015;
    if (this.abyssFill && this.abyssFill.intensity > 0) {
      this.abyssFill.position.set(this.carrier.position.x + 0.4, this.carrier.position.y + 3.2, this.carrier.position.z + 1.2);
    }
    this.worldEnv.update(t, this.camera);
    this.current.rotation.z = Math.sin(t * 0.2) * 0.04;
    (this.current.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.85 + Math.sin(t * 1.8) * 0.18;
    this.rays.forEach((ray) => {
      if (!ray.visible) return;
      const mat = ray.material as THREE.ShaderMaterial;
      mat.uniforms.uTime!.value = t;
    });
  }

  private syncEnvironmentMaterials(): void {
    if (!this.floorMesh) return;
    const map = (this.floorMesh.material as THREE.MeshLambertMaterial).map;
    const previous = this.floorMesh.material as THREE.Material;
    this.floorMesh.material = this.quality === "low"
      ? new THREE.MeshBasicMaterial({ color: 0x6d8b78 })
      : new THREE.MeshStandardMaterial({
          map,
          color: 0x8aa090,
          roughness: 0.92,
          metalness: 0.02,
          envMapIntensity: 0.35,
        });
    this.floorMesh.receiveShadow = true;
    this.floorMesh.visible = false;
    previous.dispose();
  }

  private buildLights(): THREE.DirectionalLight {
    this.hemiLight = new THREE.HemisphereLight(0x7eb8c4, 0x3a3224, 0.88);
    this.scene.add(this.hemiLight);
    this.abyssFill = new THREE.PointLight(0x9ad8e4, 0, 78, 1.35);
    this.scene.add(this.abyssFill);
    const key = new THREE.DirectionalLight(0xe4f4f6, 1.12);
    key.position.set(-10, 26, 12);
    key.castShadow = false;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 2.5;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 56;
    key.shadow.camera.left = -22;
    key.shadow.camera.right = 22;
    key.shadow.camera.top = 22;
    key.shadow.camera.bottom = -22;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x3ec8d4, 0.48);
    rim.position.set(14, 8, -12);
    this.scene.add(rim);
    const amber = new THREE.PointLight(0xffb15a, 1.8, 18, 2);
    amber.position.set(0.4, 3.6, 8.2);
    this.carrier.add(amber);
    return key;
  }

  private floorMesh: THREE.Mesh | null = null;

  private buildSeafloor(): void {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(58, 72),
      new THREE.MeshLambertMaterial({
        map: makeSandTexture(),
        color: 0x8aa090,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.visible = false;
    this.floorMesh = floor;
    this.scene.add(floor);
    this.syncEnvironmentMaterials();
    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(3.6, 28),
      new THREE.MeshBasicMaterial({ color: 0x021018, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.03;
    contact.name = "contact-shadow";
    this.carrier.add(contact);
  }

  private buildSnow(count: number): THREE.Points {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 70;
      positions[i * 3 + 1] = Math.random() * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: this.sprite,
        color: 0xd7f6ff,
        size: 0.09,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.scene.add(points);
    return points;
  }

  private rebuildSnow(count: number): void {
    this.scene.remove(this.snow);
    this.snow.geometry.dispose();
    this.snow = this.buildSnow(count);
  }

  private buildBubbles(count: number): THREE.Points {
    const positions = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: this.sprite,
        color: 0x9af6ff,
        size: 0.42,
        transparent: true,
        opacity: 0.9,
        blending: THREE.NormalBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 2;
    this.scene.add(points);
    return points;
  }

  private buildCurrent(): THREE.Mesh {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-18, 1.35, 11),
      new THREE.Vector3(-7, 1.55, 4),
      new THREE.Vector3(2.2, 1.45, -1.4),
      new THREE.Vector3(11, 1.6, -8),
      new THREE.Vector3(19, 1.35, -15),
    ]);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 64, 0.045, 6, false),
      new THREE.MeshLambertMaterial({
        color: 0x7af6ff,
        emissive: 0x1aa8c4,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.55,
      }),
    );
    this.scene.add(mesh);
    return mesh;
  }

  private buildGodRays(count: number): void {
    for (let i = 0; i < count; i++) {
      const ray = buildGodRay(i);
      this.scene.add(ray);
      this.rays.push(ray);
    }
  }

  pickLandmark(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.worldEnv.pickables, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData.landmarkId) return String(obj.userData.landmarkId);
        obj = obj.parent;
      }
    }
    return null;
  }

  private onContext(event: MouseEvent): void {
    event.preventDefault();
    const id = this.pickLandmark(event.clientX, event.clientY);
    if (id && this.onContextLandmark) this.onContextLandmark(id, event.clientX, event.clientY);
  }

  private onPointerDown(event: PointerEvent): void {
    this.pointerDown = { x: event.clientX, y: event.clientY, button: event.button };
    this.pointerDragged = false;
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.pointerDown) return;
    if (isCameraDrag(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y)) {
      this.pointerDragged = true;
    }
  }

  private onPointerUp(event: PointerEvent): void {
    const down = this.pointerDown;
    const dragged = this.pointerDragged;
    this.resetPointer();
    if (!down || down.button !== 0 || dragged || event.button !== 0) return;
    if (isCameraDrag(event.clientX - down.x, event.clientY - down.y)) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    const zone = zoneById(this.zoneId);
    const planeY = this.carrier.position.y;
    this.waterPlane.constant = -planeY;
    if (this.raycaster.ray.intersectPlane(this.waterPlane, hit)) {
      const band = depthBand(zone, hit.x, hit.z);
      hit.y = THREE.MathUtils.clamp(hit.y, band.floor, band.ceiling);
      this.destination = hit;
    }
  }

  private resetPointer(): void {
    this.pointerDown = null;
    this.pointerDragged = false;
  }

  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.applyPixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  }

  frameForCapture(): void {
    this.frameShot("carrier");
  }

  frameShot(shot: string): void {
    if (shot !== "ac6-compare") this.hideCompareCarriers();
    const zone = zoneById(this.zoneId);
    this.captureLock = shot !== "carrier" && shot !== "ui";
    this.controls.maxPolarAngle = Math.PI - 0.14;
    this.worldEnv.setMarkersVisible(shot === "ui" || shot === "overview" || shot === "anomaly");
    const hideActors = shot === "seafloor" || shot === "buoy" || shot === "home-reef";
    this.hideCaptureActors = hideActors;
    this.carrier.visible = !hideActors;
    for (const drone of this.drones) {
      drone.root.visible = !hideActors;
      drone.trail.visible = !hideActors;
    }
    this.bubbles.visible = !hideActors && this.preset.bubbleParticles > 0 && this.quality !== "low";
    this.camera.fov = shot === "home-reef" ? 54 : 50;
    this.camera.updateProjectionMatrix();
    if (shot === "home-reef") {
      this.camera.position.set(1.4, 17.4, 49.5);
      this.controls.target.set(0, 5.2, -20.5);
    } else if (shot === "seafloor") {
      this.camera.position.set(6.6, 4.35, 1.8);
      this.controls.target.set(12.4, 1.15, -6.9);
    } else if (shot === "buoy") {
      const buoy = zone.buoyStation?.position ?? { x: 18, y: 4, z: 22 };
      this.camera.position.set(buoy.x + 12.4, 4.1, buoy.z + 17.2);
      this.controls.target.set(buoy.x, 4.4, buoy.z);
    } else if (shot === "outpost" || shot === "guild") {
      const anchor = zone.guildAnchor?.position ?? this.carrier.position;
      this.camera.position.set(anchor.x + 11.2, anchor.y + 4.6, anchor.z + 13.4);
      this.controls.target.set(anchor.x, anchor.y + 0.4, anchor.z);
    } else if (shot === "runway") {
      const beach = zone.beach;
      const start = beach?.runwayStart ?? { x: 0, y: 3.2, z: -8 };
      const dock = beach?.dock ?? { x: 0, y: 1.4, z: -24 };
      this.camera.position.set(start.x + 7.5, 5.2, start.z + 10);
      this.controls.target.set(dock.x, 3.2, (start.z + dock.z) / 2);
    } else if (shot === "overview" || shot === "anomaly") {
      this.camera.position.set(8.5, 5.4, 14);
      this.controls.target.set(0, 2.2, -6);
    } else if (shot === "map") {
      this.camera.position.set(0, 16, 28);
      this.controls.target.set(0, 2.2, -8);
    } else if (shot === "depth-surface" || shot === "depth-mid" || shot === "depth-seabed" || shot === "orbit-depth" || shot === "camera-up" || shot === "camera-down") {
      const band = depthBand(zone, this.carrier.position.x, this.carrier.position.z);
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(11.4, shot === "camera-down" ? 7.2 : shot === "camera-up" ? -4.6 : 4.8, 9.2));
      this.controls.target.copy(this.carrier.position);
      if (shot === "camera-up") this.controls.target.y = Math.min(band.ceiling, this.carrier.position.y + 6);
      if (shot === "camera-down") this.controls.target.y = Math.max(band.floor, this.carrier.position.y - 6);
    } else if (shot === "ac6-compare") {
      this.showCompareCarriers();
      this.camera.fov = 48;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(5.6, 6.4, 20.5));
      this.controls.target.copy(this.carrier.position).add(new THREE.Vector3(5.6, 0.6, 0));
    } else if (shot === "combat" || shot === "wreck" || shot === "guard") {
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(12.4, 6.2, 9.4));
      this.controls.target.copy(this.carrier.position);
    } else if (shot === "skin-carapace") {
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(10.6, 5.4, 7.2));
      this.controls.target.copy(this.carrier.position).add(new THREE.Vector3(0.2, 0.1, 0));
    } else if (shot === "skin-bay" || shot === "skin-cargo") {
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(8.4, 3.6, 1.2));
      this.controls.target.copy(this.carrier.position).add(new THREE.Vector3(2.4, 0.1, 0.2));
    } else if (shot === "skin-drone") {
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(0.2, 13.5, 0.4));
      this.controls.target.copy(this.carrier.position);
    } else if (shot === "skin-station") {
      const dock = zone.beach?.dock ?? { x: 0, y: 1.4, z: -24 };
      this.camera.position.set(dock.x + 6.8, 6.4, dock.z + 8.4);
      this.controls.target.set(dock.x, dock.y + 1.2, dock.z);
    } else if (shot === "nest") {
      this.camera.position.set(2.2, 8.4, -18);
      this.controls.target.set(0, 2.2, -32);
    } else {
      this.hideCompareCarriers();
      this.captureLock = false;
      this.controls.maxPolarAngle = Math.PI - 0.14;
      this.hideCaptureActors = false;
      this.worldEnv.setMarkersVisible(true);
      this.carrier.visible = true;
      for (const drone of this.drones) {
        drone.root.visible = true;
        drone.trail.visible = true;
      }
      this.bubbles.visible = this.preset.bubbleParticles > 0 && this.quality !== "low";
      this.snow.visible = this.preset.marineSnow > 0 && this.quality !== "low";
      this.rays.forEach((ray, i) => {
        ray.visible = i < this.preset.godRays;
      });
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.carrier.position).add(new THREE.Vector3(10.6, 5.4, 7.2));
      this.controls.target.copy(this.carrier.position).add(new THREE.Vector3(0.2, 0.1, 0));
    }
    this.controls.update();
  }

  loadedWorldModels(): string[] {
    return [...this.worldEnv.loaded];
  }

  private readonly fullIndices = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();
  private readonly lowIndices = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();

  private applyLowLod(mesh: THREE.Mesh): void {
    const geometry = mesh.geometry;
    if (!geometry?.index || mesh.userData.biolume || mesh.userData.skinOverlay) return;
    if (!this.fullIndices.has(geometry)) this.fullIndices.set(geometry, geometry.index);
    const fullIndex = this.fullIndices.get(geometry)!;
    if (this.quality !== "low") {
      geometry.setIndex(fullIndex);
      return;
    }
    if (!this.lowIndices.has(geometry)) {
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      const normal = geometry.getAttribute("normal");
      const indices = Uint32Array.from(fullIndex.array as ArrayLike<number>);
      const positions = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        positions[i * 3] = position.getX(i);
        positions[i * 3 + 1] = position.getY(i);
        positions[i * 3 + 2] = position.getZ(i);
      }
      const droneMesh = mesh.userData.drone === true;
      const ratio = droneMesh ? 0.12 : 0.2;
      const target = Math.max(droneMesh ? 600 : 1400, Math.floor(indices.length * ratio / 3) * 3);
      let simplified: Uint32Array;
      try {
        if (droneMesh) {
          simplified = MeshoptSimplifier.simplifySloppy(indices, positions, 3, null, target, 0.3)[0];
        } else if (uv && normal) {
          const attributes = new Float32Array(position.count * 5);
          for (let i = 0; i < position.count; i++) {
            attributes[i * 5] = normal.getX(i);
            attributes[i * 5 + 1] = normal.getY(i);
            attributes[i * 5 + 2] = normal.getZ(i);
            attributes[i * 5 + 3] = uv.getX(i);
            attributes[i * 5 + 4] = uv.getY(i);
          }
          simplified = MeshoptSimplifier.simplifyWithAttributes(
            indices,
            positions,
            3,
            attributes,
            5,
            [0.5, 0.5, 0.5, 0.15, 0.15],
            null,
            target,
            0.08,
          )[0];
        } else {
          simplified = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.08)[0];
        }
      } catch {
        this.lowIndices.set(geometry, fullIndex);
        geometry.setIndex(fullIndex);
        return;
      }
      this.lowIndices.set(geometry, new THREE.Uint32BufferAttribute(new Uint32Array(simplified), 1));
    }
    geometry.setIndex(this.lowIndices.get(geometry)!);
  }

  private applyPixelRatio(): void {
    const ratio = Math.max(1, Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap));
    this.renderer.setPixelRatio(ratio);
    this.pixelRatio = ratio;
  }
}
