import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SAOPass } from "three/examples/jsm/postprocessing/SAOPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  DRONE_ROLES,
  MODEL_FILES,
  QUALITY_PRESETS,
  detectQuality,
  resolveDroneGlow,
  resolveQuality,
  type BaySlot,
  type DroneRole,
  type PlayerSnapshot,
  type QualityLevel,
  type QualityPreset,
} from "@abyssal/shared";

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
const DRONE_SCALE = 0.98;
const POD_SCALE = 2.05;
const QUALITY_KEY = "abyssal-carapace-quality";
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
      vec3 graded = mix(color.rgb, color.rgb * vec3(0.82, 0.95, 1.08), 0.35 * grade);
      float dist = distance(vUv, vec2(0.5));
      graded *= 1.0 - vignette * smoothstep(0.35, 0.85, dist);
      gl_FragColor = vec4(graded, color.a);
    }
  `,
};

interface DroneVisual {
  role: DroneRole;
  root: THREE.Group;
  phase: number;
  trail: THREE.Line;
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

  private maxAnisotropy = 1;
  private carrierVisual: THREE.Object3D | null = null;
  private hullHalfWidth = 3.9;
  private podHalfThickness = 0.22;
  private quality: QualityLevel = "medium";
  private detectedQuality: QualityLevel = "medium";
  private preset: QualityPreset = QUALITY_PRESETS.medium;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private saoPass: SAOPass | null = null;
  private gradePass: ShaderPass | null = null;

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly loader = new GLTFLoader();
  private readonly carrier = new THREE.Group();
  private readonly drones: DroneVisual[] = [];
  private readonly pods: THREE.Object3D[] = [];
  private readonly keys = new Set<string>();
  private readonly clock = new THREE.Clock();
  private snow: THREE.Points;
  private readonly rays: THREE.Mesh[] = [];
  private readonly current: THREE.Mesh;
  private readonly bubbles: THREE.Points;
  private bubbleLife: Float32Array;
  private causticTexture: THREE.CanvasTexture;
  private causticSeabed: THREE.Mesh;
  private keyLight: THREE.DirectionalLight;
  private carrierTemplate: THREE.Object3D | null = null;
  private podTemplate: THREE.Object3D | null = null;
  private droneTemplates = new Map<DroneRole, THREE.Object3D>();
  private destination: THREE.Vector3 | null = null;
  private frames = 0;
  private fpsAt = performance.now();
  private lastSnapshot: PlayerSnapshot | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2);
  private readonly carrierForward = new THREE.Vector3(0, 0, 1);

  constructor(private readonly canvas: HTMLCanvasElement) {
    const bootQuality = resolveQuality(localStorage.getItem(QUALITY_KEY), "low");
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: bootQuality !== "low",
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.debug.onShaderError = (_gl, _program, vs, fs) => {
      this.webglErrors.push(`shader ${vs} ${fs}`);
    };
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = this.quality === "low" ? 0 : 0.72;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 260);
    this.camera.position.set(-12.2, 7.4, 19.2);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 3.1, 8);
    this.controls.maxDistance = 48;
    this.controls.minDistance = 8;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.scene.background = new THREE.Color(0x062838);
    this.scene.fog = new THREE.FogExp2(0x073244, 0.018);

    this.keyLight = this.buildLights();
    this.causticTexture = this.makeCausticTexture();
    this.buildSeafloor();
    this.causticSeabed = this.buildCausticSeabed();
    this.snow = this.buildSnow(QUALITY_PRESETS.medium.marineSnow);
    this.current = this.buildCurrent();
    this.buildGodRays(QUALITY_PRESETS.medium.godRays);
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
    canvas.addEventListener("pointerdown", (e) => this.onPointer(e));
  }

  getQuality(): QualityLevel {
    return this.quality;
  }

  getDetectedQuality(): QualityLevel {
    return this.detectedQuality;
  }

  setQuality(level: QualityLevel, persist: boolean): void {
    this.quality = level;
    this.preset = QUALITY_PRESETS[level];
    if (persist) localStorage.setItem(QUALITY_KEY, level);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.preset.shadows;
    this.scene.environmentIntensity = level === "low" ? 0.15 : 0.72;
    this.keyLight.castShadow = this.preset.shadows;
    this.causticSeabed.visible = this.preset.caustics;
    this.rebuildSnow(this.preset.marineSnow);
    this.refreshMaterials();
    this.rays.forEach((ray, i) => {
      ray.visible = i < this.preset.godRays;
    });
    this.setupComposer();
  }

  async loadModels(): Promise<void> {
    const loads = MODEL_FILES.map(async (file) => {
      const gltf = await this.loader.loadAsync(`/models/${file}`);
      this.loadedModels.add(file);
      return [file, gltf.scene] as const;
    });
    const results = await Promise.all(loads);
    for (const [file, scene] of results) {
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

    for (const role of DRONE_ROLES) {
      const template = this.droneTemplates.get(role);
      if (!template) throw new Error(`${MODEL_BY_ROLE[role]} failed to load`);
      const root = this.wrapModel(template, MODEL_BY_ROLE[role].replace(".glb", ""), DRONE_SCALE);
      root.visible = false;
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
    this.carrier.position.set(snapshot.position.x, Math.max(snapshot.position.y, 3.05), snapshot.position.z);
    this.syncPods(snapshot.bays);
    for (const drone of this.drones) {
      const state = snapshot.drones[drone.role];
      drone.root.visible = state.status !== "docked";
      const glow = resolveDroneGlow(state.glow);
      drone.glowColor.set(glow.color);
      drone.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.userData.biolume && mesh.material instanceof THREE.MeshBasicMaterial) {
          mesh.material.color.copy(drone.glowColor);
        }
      });
      if (state.status === "docked") this.clearTrail(drone);
    }
  }

  getCarrierSpeed(): number {
    return this.lastSnapshot?.derived.speed ?? 14;
  }

  update(): void {
    const updateStart = performance.now();
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.steer(dt);
    this.animateWorld(t);
    this.animateDrones(t, dt);
    this.controls.target.lerp(this.carrier.position.clone().add(new THREE.Vector3(0, 0.35, 0)), 0.08);
    this.controls.update();
    const renderStart = performance.now();
    if (this.composer && (this.preset.bloom || this.preset.ambientOcclusion || this.preset.colorGrade)) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.lastRenderMs = performance.now() - renderStart;
    this.drawCalls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
    this.lastUpdateMs = performance.now() - updateStart;
    this.frames += 1;
    const now = performance.now();
    if (now - this.fpsAt >= 500) {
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
    });
  }

  private setupComposer(): void {
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.saoPass = null;
    this.gradePass = null;
    if (!this.preset.bloom && !this.preset.ambientOcclusion && !this.preset.colorGrade) return;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.preset.ambientOcclusion) {
      // SAOPass blacked out the SwiftShader frame, so High uses a soft contact
      // shadow under the carrier as the cheap ambient-occlusion stand-in.
      this.saoPass = null;
    }
    if (this.preset.bloom) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.bloomPass = new UnrealBloomPass(size, 0.28, 0.35, 0.82);
      composer.addPass(this.bloomPass);
    }
    if (this.preset.colorGrade || this.preset.vignette) {
      this.gradePass = new ShaderPass(GradeShader);
      this.gradePass.uniforms.vignette!.value = this.preset.vignette ? 0.26 : 0;
      this.gradePass.uniforms.grade!.value = this.preset.colorGrade ? 1 : 0;
      composer.addPass(this.gradePass);
    }
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private wrapModel(template: THREE.Object3D, key: string, scale: number): THREE.Group {
    const group = new THREE.Group();
    const clone = template.clone(true);
    clone.rotation.y = MODEL_YAW[key] ?? 0;
    group.add(clone);
    group.scale.setScalar(scale);
    return group;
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
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const source = mesh.material as THREE.MeshStandardMaterial;
      if (source.map) {
        source.map.colorSpace = THREE.SRGBColorSpace;
        source.map.anisotropy = this.maxAnisotropy;
      }
      for (const texture of [source.normalMap, source.roughnessMap, source.metalnessMap, source.aoMap, source.emissiveMap]) {
        if (!texture) continue;
        texture.anisotropy = this.maxAnisotropy;
        texture.needsUpdate = true;
      }
      if (source.normalMap) source.normalScale.set(1, 1);
      const params = {
        map: source.map,
        normalMap: source.normalMap,
        roughnessMap: source.roughnessMap,
        metalnessMap: source.metalnessMap,
        color: source.color,
        metalness: source.metalness ?? 0.35,
        roughness: Math.min(0.55, source.roughness ?? 0.42),
        envMapIntensity: drone ? 0.9 : 1.15,
      };
      if (this.quality === "low") {
        mesh.material = new THREE.MeshLambertMaterial({ map: source.map, color: source.color });
      } else if (this.preset.clearcoat) {
        mesh.material = new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 0.38, clearcoatRoughness: 0.26 });
      } else {
        mesh.material = new THREE.MeshStandardMaterial(params);
      }
    });
  }

  private addDroneGlow(root: THREE.Group, color: string): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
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
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat.clone());
      lamp.position.set(x ?? 0, y ?? 0, z ?? 0);
      lamp.userData.biolume = true;
      root.add(lamp);
    }
  }

  private makeTrail(segments: number): { mesh: THREE.Line; positions: Float32Array } {
    const positions = new Float32Array(segments * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mesh = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        color: 0x3ad4e6,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { mesh, positions };
  }

  private clearTrail(drone: DroneVisual): void {
    drone.trail.visible = false;
    (drone.trail.material as THREE.LineBasicMaterial).opacity = 0;
  }

  private syncPods(bays: BaySlot[]): void {
    while (this.pods.length < 4) {
      const pod = this.podTemplate ? this.wrapModel(this.podTemplate, "module_cargo_pod", POD_SCALE) : new THREE.Group();
      pod.visible = false;
      this.carrier.add(pod);
      this.pods.push(pod);
    }
    const flankX = this.hullHalfWidth + this.podHalfThickness - 0.42;
    const hardpoints = [
      new THREE.Vector3(-flankX, 0.02, 1.15),
      new THREE.Vector3(flankX, 0.02, 1.15),
      new THREE.Vector3(-flankX, 0.02, -1.25),
      new THREE.Vector3(flankX, 0.02, -1.25),
    ];
    bays.forEach((bay, i) => {
      const pod = this.pods[i]!;
      pod.visible = bay.fitting === "cargo_pod";
      pod.position.copy(hardpoints[i]!);
    });
  }

  private steer(dt: number): void {
    const speed = this.getCarrierSpeed();
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).negate();
    const move = new THREE.Vector3();
    if (this.keys.has("w") || this.keys.has("arrowup")) move.add(forward);
    if (this.keys.has("s") || this.keys.has("arrowdown")) move.sub(forward);
    if (this.keys.has("a") || this.keys.has("arrowleft")) move.sub(right);
    if (this.keys.has("d") || this.keys.has("arrowright")) move.add(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed * dt);
      this.carrier.position.add(move);
      this.destination = null;
    } else if (this.destination) {
      const delta = this.destination.clone().sub(this.carrier.position);
      delta.y = 0;
      const dist = delta.length();
      if (dist < 0.35) this.destination = null;
      else this.carrier.position.add(delta.normalize().multiplyScalar(Math.min(dist, speed * dt)));
    }
    this.carrier.position.x = THREE.MathUtils.clamp(this.carrier.position.x, -28, 28);
    this.carrier.position.z = THREE.MathUtils.clamp(this.carrier.position.z, -28, 28);
    this.carrier.position.y = 3.05 + Math.sin(this.clock.elapsedTime * 0.7) * 0.1;
    if (move.lengthSq() > 0) {
      this.carrier.rotation.y = Math.atan2(move.x, move.z);
      this.carrierForward.set(move.x, 0, move.z).normalize();
    }
  }

  private animateDrones(t: number, dt: number): void {
    const origin = this.carrier.position;
    let bubbleCursor = 0;
    const bubbleCap = Math.min(this.preset.bubbleParticles, MAX_TRAIL_DRONES * 8);
    const bubblePos = this.bubbles.geometry.getAttribute("position") as THREE.BufferAttribute;
    this.drones.forEach((drone, i) => {
      if (!drone.root.visible) {
        this.clearTrail(drone);
        return;
      }
      const status = this.lastSnapshot?.drones[drone.role].status ?? "orbit";
      const radius = status === "mining" ? 6.8 : 5.6 + i * 0.22;
      const speed = status === "mining" ? 0.55 : 0.72;
      const ang = t * speed + drone.phase;
      const target = new THREE.Vector3(
        origin.x + Math.cos(ang) * radius,
        origin.y + 0.55 + Math.sin(t * 1.3 + i) * 0.28,
        origin.z + Math.sin(ang) * radius,
      );
      if (status === "mining") target.set(7.2 + Math.cos(ang) * 1.8, 2.1, -3.2 + Math.sin(ang) * 1.8);
      const prev = drone.root.position.clone();
      drone.root.position.lerp(target, 0.08);
      const flight = drone.root.position.clone().sub(prev);
      if (flight.lengthSq() > 0.00001) drone.root.rotation.y = Math.atan2(flight.x, flight.z);
      this.updateTrail(drone);
      if (bubbleCursor < bubbleCap) {
        const rear = drone.root.position.clone().add(new THREE.Vector3(0, 0.02, -0.35).applyAxisAngle(new THREE.Vector3(0, 1, 0), drone.root.rotation.y));
        bubblePos.setXYZ(bubbleCursor, rear.x, rear.y + (t * 0.4 + i) % 0.4, rear.z);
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
    for (let i = segments - 1; i > 0; i--) {
      positions[i * 3] = positions[(i - 1) * 3]!;
      positions[i * 3 + 1] = positions[(i - 1) * 3 + 1]!;
      positions[i * 3 + 2] = positions[(i - 1) * 3 + 2]!;
    }
    const rear = new THREE.Vector3(0, 0, -0.42).applyAxisAngle(new THREE.Vector3(0, 1, 0), drone.root.rotation.y);
    positions[0] = drone.root.position.x + rear.x;
    positions[1] = drone.root.position.y + rear.y;
    positions[2] = drone.root.position.z + rear.z;
    const attr = drone.trail.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
    drone.trail.geometry.setDrawRange(0, segments);
    drone.trail.visible = true;
    const mat = drone.trail.material as THREE.LineBasicMaterial;
    mat.color.copy(drone.glowColor);
    mat.opacity = 0.9;
  }

  private animateWorld(t: number): void {
    this.snow.position.y = (t * 0.15) % 2;
    this.snow.rotation.y = t * 0.02;
    this.current.rotation.z = Math.sin(t * 0.2) * 0.05;
    (this.current.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.7 + Math.sin(t * 2) * 0.15;
    this.rays.forEach((ray, i) => {
      if (!ray.visible) return;
      (ray.material as THREE.MeshBasicMaterial).opacity = 0.07 + Math.sin(t * 0.6 + i) * 0.025;
    });
    if (this.preset.caustics) {
      this.causticTexture.offset.set((t * 0.03) % 1, (t * 0.02) % 1);
      if (this.carrierVisual) {
        this.carrierVisual.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          const mat = mesh.material as THREE.MeshPhysicalMaterial;
          if (mat?.isMeshPhysicalMaterial) {
            mat.emissiveIntensity = 0.04 + Math.sin(t * 1.6) * 0.02;
          }
        });
      }
    }
  }

  private buildLights(): THREE.DirectionalLight {
    this.scene.add(new THREE.HemisphereLight(0xb7f3ff, 0x0b3a42, 1.25));
    const key = new THREE.DirectionalLight(0xffe2b0, 2.05);
    key.position.set(-10, 16, 12);
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 50;
    key.shadow.camera.left = -18;
    key.shadow.camera.right = 18;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -18;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5fe7ff, 1.05);
    rim.position.set(12, 6, -10);
    this.scene.add(rim);
    return key;
  }

  private makeCausticTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#041820";
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = "rgba(140, 230, 255, 0.55)";
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      ctx.ellipse(20 + (i * 17) % 128, 16 + (i * 29) % 128, 18, 8, i, 0, Math.PI * 2);
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(8, 8);
    return texture;
  }

  private buildCausticSeabed(): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(40, 48),
      new THREE.MeshBasicMaterial({
        map: this.causticTexture,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.04;
    this.scene.add(mesh);
    return mesh;
  }

  private buildSeafloor(): void {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(56, 64), new THREE.MeshLambertMaterial({ color: 0x16383a }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 24),
      new THREE.MeshBasicMaterial({ color: 0x021018, transparent: true, opacity: 0.38, depthWrite: false }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.03;
    this.carrier.add(contact);

    const reef = new THREE.Group();
    const rock = new THREE.MeshLambertMaterial({ color: 0x3d4634 });
    const olive = new THREE.MeshLambertMaterial({ color: 0x4a4330 });
    const burnt = new THREE.MeshLambertMaterial({ color: 0x8a4328, emissive: 0x3a160c, emissiveIntensity: 0.08 });
    const plum = new THREE.MeshLambertMaterial({ color: 0x6a3048, emissive: 0x2a1020, emissiveIntensity: 0.1 });
    const crimson = new THREE.MeshLambertMaterial({ color: 0x7a2c38, emissive: 0x2c0c12, emissiveIntensity: 0.08 });
    const glow = new THREE.MeshLambertMaterial({ color: 0x2aa8b8, emissive: 0x147888, emissiveIntensity: 0.35 });

    for (let i = 0; i < 10; i++) {
      const mound = new THREE.Mesh(new THREE.SphereGeometry(1.3 + (i % 3) * 0.35, 10, 8), i % 2 === 0 ? rock : olive);
      mound.scale.set(1.4, 0.38 + (i % 3) * 0.08, 1.15);
      mound.receiveShadow = true;
      const ang = (i / 10) * Math.PI * 2;
      mound.position.set(Math.cos(ang) * (9 + (i % 3)) + 5.5, 0.15, Math.sin(ang) * (8 + (i % 4)) - 5.5);
      reef.add(mound);
    }
    const branchMats = [burnt, plum, crimson];
    for (let i = 0; i < 12; i++) {
      const cluster = new THREE.Mesh(new THREE.ConeGeometry(0.55 + (i % 3) * 0.12, 1.15 + (i % 4) * 0.18, 7), branchMats[i % branchMats.length]!);
      cluster.position.y = 0.6;
      const spark = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), glow);
      spark.position.set(0.18, 0.2, 0.1);
      cluster.add(spark);
      const ang = (i / 12) * Math.PI * 2 + 0.2;
      cluster.position.set(Math.cos(ang) * (8.2 + (i % 4)) + 5.8, 0.6, Math.sin(ang) * (7.4 + (i % 3)) - 5.2);
      reef.add(cluster);
    }
    this.scene.add(reef);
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
      new THREE.PointsMaterial({ color: 0xbfefff, size: 0.07, transparent: true, opacity: 0.55, depthWrite: false }),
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
        color: 0x9af6ff,
        size: 0.08,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scene.add(points);
    return points;
  }

  private buildCurrent(): THREE.Mesh {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-20, 1.3, 12),
      new THREE.Vector3(-8, 1.5, 3),
      new THREE.Vector3(1, 1.4, -2),
      new THREE.Vector3(12, 1.6, -9),
      new THREE.Vector3(20, 1.3, -16),
    ]);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 96, 0.16, 10, false),
      new THREE.MeshLambertMaterial({
        color: 0x5cefff,
        emissive: 0x1ec8e0,
        emissiveIntensity: 0.95,
        transparent: true,
        opacity: 0.82,
      }),
    );
    this.scene.add(mesh);
    return mesh;
  }

  private buildGodRays(count: number): void {
    for (let i = 0; i < count; i++) {
      const ray = new THREE.Mesh(
        new THREE.ConeGeometry(1.5 + i * 0.18, 20, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xb7f4ff,
          transparent: true,
          opacity: 0.07,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      ray.position.set(-12 + i * 4.6, 11, -2 + (i % 3) * 1.4);
      this.scene.add(ray);
      this.rays.push(ray);
    }
  }

  private onPointer(event: PointerEvent): void {
    if (event.button !== 0) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.waterPlane, hit)) this.destination = hit;
  }

  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatioCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  }
}
