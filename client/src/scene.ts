import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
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
import {
  applyShellCaustics,
  buildCausticSeabed,
  buildGodRay,
  buildReef,
  createCausticUniforms,
  makeSandTexture,
  makeSoftSprite,
  type CausticUniforms,
} from "./atmosphere.js";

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

  private maxAnisotropy = 1;
  private carrierVisual: THREE.Object3D | null = null;
  private hullHalfWidth = 3.9;
  private podHalfThickness = 0.22;
  private quality: QualityLevel = "medium";
  private detectedQuality: QualityLevel = "medium";
  private preset: QualityPreset = QUALITY_PRESETS.medium;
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
  private readonly keys = new Set<string>();
  private readonly clock = new THREE.Clock();
  private snow: THREE.Points;
  private readonly rays: THREE.Mesh[] = [];
  private readonly current: THREE.Mesh;
  private readonly bubbles: THREE.Points;
  private bubbleLife: Float32Array;
  private causticSeabed: THREE.Mesh;
  private shaderCaustics: THREE.Mesh;
  private cheapCausticTexture: THREE.CanvasTexture | null = null;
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
  private readonly sprite = makeSoftSprite();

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
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.debug.onShaderError = (_gl, _program, vs, fs) => {
      this.webglErrors.push(`shader ${vs} ${fs}`);
    };
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.48;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 260);
    this.camera.position.set(-12.6, 7.1, 19.6);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0.2, 3.0, 7.6);
    this.controls.maxDistance = 48;
    this.controls.minDistance = 8;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.scene.background = new THREE.Color(0x031c2c);
    this.scene.fog = new THREE.FogExp2(0x04283c, 0.024);

    this.keyLight = this.buildLights();
    this.buildSeafloor();
    this.causticSeabed = this.buildCheapCaustics();
    this.scene.add(this.causticSeabed);
    this.shaderCaustics = buildCausticSeabed(this.causticUniforms);
    this.scene.add(this.shaderCaustics);
    this.scene.add(buildReef());
    this.snow = this.buildSnow(QUALITY_PRESETS.medium.marineSnow);
    this.current = this.buildCurrent();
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
    this.scene.environmentIntensity = level === "low" ? 0.38 : 0.52;
    this.keyLight.castShadow = this.preset.shadows;
    this.causticSeabed.visible = this.preset.caustics && this.quality === "low";
    this.shaderCaustics.visible = false;
    this.causticSeabed.visible = this.preset.caustics;
    this.causticUniforms.uCausticStrength.value = this.preset.caustics ? (level === "low" ? 0.22 : 0.38) : 0;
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
    this.gtaoPass = null;
    this.gradePass = null;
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
      if (!mesh.isMesh || mesh.userData.biolume) return;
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
      if (!mesh.isMesh || mesh.userData.biolume) return;
      mesh.castShadow = this.preset.shadows;
      mesh.receiveShadow = true;
      if (!mesh.userData.pbr) this.cacheMaterials(mesh);
      const source = mesh.userData.pbr as PbrSource | undefined;
      if (!source) return;
      for (const texture of [source.map, source.normalMap, source.roughnessMap, source.metalnessMap, source.aoMap, source.emissiveMap]) {
        if (!texture) continue;
        if (texture === source.map || texture === source.emissiveMap) texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = this.maxAnisotropy;
        texture.needsUpdate = true;
      }
      const params = {
        map: source.map,
        normalMap: this.quality === "low" ? null : source.normalMap,
        roughnessMap: source.roughnessMap,
        metalnessMap: source.metalnessMap,
        aoMap: source.aoMap,
        emissiveMap: source.emissiveMap,
        emissive: source.emissive,
        color: source.color,
        metalness: THREE.MathUtils.clamp(source.metalness * 0.55, 0.06, 0.48),
        roughness: THREE.MathUtils.clamp(source.roughness, 0.34, 0.8),
        envMapIntensity: drone ? 0.48 : 0.58,
        normalScale: new THREE.Vector2(1, 1),
      };
      const material = this.quality === "low"
        ? new THREE.MeshLambertMaterial({ map: source.map, color: source.color })
        : this.preset.clearcoat
          ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: 0.42, clearcoatRoughness: 0.22 })
          : new THREE.MeshStandardMaterial(params);
      if (this.quality !== "low" && this.preset.caustics) applyShellCaustics(material, this.causticUniforms);
      mesh.material = material;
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
    const indices: number[] = [];
    for (let i = 0; i < segments - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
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
      if (pod.visible) this.prepareMaterials(pod, false);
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
        const rise = (t * 0.55 + i * 0.2) % 0.7;
        bubblePos.setXYZ(bubbleCursor, rear.x, rear.y + rise, rear.z);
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

    const geo = drone.trail.geometry;
    const verts = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = geo.getAttribute("color") as THREE.BufferAttribute;
    const cam = this.camera.position;
    for (let i = 0; i < segments; i++) {
      const px = positions[i * 3]!;
      const py = positions[i * 3 + 1]!;
      const pz = positions[i * 3 + 2]!;
      const next = Math.min(segments - 1, i + 1);
      const dx = positions[next * 3]! - px;
      const dz = positions[next * 3 + 2]! - pz;
      const dir = new THREE.Vector3(dx, 0, dz);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const width = 0.28 * (1 - i / segments) + 0.06;
      verts.setXYZ(i * 2, px + side.x * width, py + 0.02, pz + side.z * width);
      verts.setXYZ(i * 2 + 1, px - side.x * width, py + 0.02, pz - side.z * width);
      const fade = 0.28 + (1 - i / segments) * 0.72;
      colors.setXYZ(i * 2, drone.glowColor.r * fade, drone.glowColor.g * fade, drone.glowColor.b * fade);
      colors.setXYZ(i * 2 + 1, drone.glowColor.r * fade, drone.glowColor.g * fade, drone.glowColor.b * fade);
    }
    verts.needsUpdate = true;
    colors.needsUpdate = true;
    geo.setDrawRange(0, Math.max(0, (segments - 1) * 6));
    drone.trail.visible = true;
    void cam;
  }

  private buildCheapCaustics(): THREE.Mesh {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(180, 240, 255, 0.55)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 28; i++) {
      ctx.beginPath();
      const y0 = (i * 19) % 256;
      ctx.moveTo(0, y0);
      for (let x = 0; x <= 256; x += 8) {
        const y = y0 + Math.sin(x * 0.08 + i) * 7 + Math.sin(x * 0.03 + i * 1.7) * 5;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(120, 220, 255, 0.28)";
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      const x0 = (i * 29) % 256;
      ctx.moveTo(x0, 0);
      for (let y = 0; y <= 256; y += 8) {
        const x = x0 + Math.sin(y * 0.07 + i) * 8;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(10, 10);
    this.cheapCausticTexture = texture;
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(46, 48),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.045;
    return mesh;
  }

  private animateWorld(t: number): void {
    this.causticUniforms.uTime.value = t;
    if (this.cheapCausticTexture) this.cheapCausticTexture.offset.set((t * 0.025) % 1, (t * 0.016) % 1);
    this.snow.position.y = (t * 0.12) % 2.4;
    this.snow.rotation.y = t * 0.015;
    this.current.rotation.z = Math.sin(t * 0.2) * 0.04;
    (this.current.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.85 + Math.sin(t * 1.8) * 0.18;
    this.rays.forEach((ray) => {
      if (!ray.visible) return;
      const mat = ray.material as THREE.ShaderMaterial;
      mat.uniforms.uTime!.value = t;
    });
  }

  private buildLights(): THREE.DirectionalLight {
    this.scene.add(new THREE.HemisphereLight(0x8fd4e4, 0x0a2428, 0.72));
    const key = new THREE.DirectionalLight(0xffe0b0, 1.55);
    key.position.set(-10, 18, 12);
    key.castShadow = false;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0008;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 56;
    key.shadow.camera.left = -20;
    key.shadow.camera.right = 20;
    key.shadow.camera.top = 20;
    key.shadow.camera.bottom = -20;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5fe7ff, 0.72);
    rim.position.set(12, 5, -10);
    this.scene.add(rim);
    const amber = new THREE.PointLight(0xffb15a, 1.4, 16, 2);
    amber.position.set(0.4, 3.6, 8.2);
    this.carrier.add(amber);
    return key;
  }

  private buildSeafloor(): void {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(58, 72),
      new THREE.MeshLambertMaterial({
        map: makeSandTexture(),
        color: 0x6d8478,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const contact = new THREE.Mesh(
      new THREE.CircleGeometry(3.6, 28),
      new THREE.MeshBasicMaterial({ color: 0x021018, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.03;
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
        size: 0.16,
        transparent: true,
        opacity: 0.62,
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
        size: 0.18,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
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
      new THREE.TubeGeometry(curve, 96, 0.18, 10, false),
      new THREE.MeshLambertMaterial({
        color: 0x5cefff,
        emissive: 0x1ec8e0,
        emissiveIntensity: 0.95,
        transparent: true,
        opacity: 0.78,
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
