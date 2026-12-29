import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DRONE_ROLES, MODEL_FILES, type BaySlot, type DroneRole, type PlayerSnapshot } from "@abyssal/shared";

const MODEL_BY_ROLE: Record<DroneRole, string> = {
  miner: "drone_miner.glb",
  missile: "drone_missile.glb",
  ewar: "drone_ewar.glb",
  scanner: "drone_scanner.glb",
  guard: "drone_guard.glb",
};

interface DroneVisual {
  role: DroneRole;
  root: THREE.Object3D;
  phase: number;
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
  private renderScale = 1;

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly loader = new GLTFLoader();
  private readonly carrier = new THREE.Group();
  private readonly drones: DroneVisual[] = [];
  private readonly pods: THREE.Object3D[] = [];
  private readonly keys = new Set<string>();
  private readonly clock = new THREE.Clock();
  private readonly snow: THREE.Points;
  private readonly rays: THREE.Mesh[] = [];
  private readonly current: THREE.Mesh;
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

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.renderScale = 0.72;
    this.applyRenderScale();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.debug.onShaderError = (_gl, _program, vs, fs) => {
      this.webglErrors.push(`shader ${vs} ${fs}`);
    };

    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(10, 7.5, 16);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 2.2, 6);
    this.controls.maxDistance = 42;
    this.controls.minDistance = 5;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.scene.background = new THREE.Color(0x0a4d63);
    this.scene.fog = new THREE.FogExp2(0x0d5a6e, 0.018);

    this.buildLights();
    this.buildSeafloor();
    this.snow = this.buildSnow();
    this.current = this.buildCurrent();
    this.buildGodRays();
    this.scene.add(this.carrier);

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (e) => this.keys.add(e.key.toLowerCase()));
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    canvas.addEventListener("pointerdown", (e) => this.onPointer(e));
  }

  async loadModels(): Promise<void> {
    const loads = MODEL_FILES.map(async (file) => {
      const gltf = await this.loader.loadAsync(`/models/${file}`);
      this.loadedModels.add(file);
      return [file, gltf.scene] as const;
    });
    const results = await Promise.all(loads);
    for (const [file, scene] of results) {
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          const src = mesh.material as THREE.MeshStandardMaterial;
          if (src && "color" in src) {
            mesh.material = new THREE.MeshLambertMaterial({
              color: src.color,
              emissive: src.emissive ?? new THREE.Color(0x000000),
              emissiveIntensity: src.emissiveIntensity ?? 1,
            });
          }
        }
      });
      if (file === "turtle_carrier.glb") this.carrierTemplate = scene;
      else if (file === "module_cargo_pod.glb") this.podTemplate = scene;
      else {
        const role = (Object.entries(MODEL_BY_ROLE).find(([, f]) => f === file)?.[0] ?? null) as DroneRole | null;
        if (role) this.droneTemplates.set(role, scene);
      }
    }
    if (!this.carrierTemplate) throw new Error("turtle_carrier.glb failed to load");
    this.carrier.add(this.carrierTemplate.clone(true));
    this.carrier.position.set(0, 2.4, 8);

    for (const role of DRONE_ROLES) {
      const template = this.droneTemplates.get(role);
      if (!template) throw new Error(`${MODEL_BY_ROLE[role]} failed to load`);
      const root = template.clone(true);
      root.scale.setScalar(1.85);
      root.visible = false;
      this.scene.add(root);
      this.drones.push({ role, root, phase: this.drones.length * 1.1 });
    }
  }

  applySnapshot(snapshot: PlayerSnapshot): void {
    this.lastSnapshot = snapshot;
    this.carrier.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    this.syncPods(snapshot.bays);
    for (const drone of this.drones) {
      const status = snapshot.drones[drone.role].status;
      drone.root.visible = status !== "docked";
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
    this.animateDrones(t);
    this.controls.target.lerp(this.carrier.position.clone().add(new THREE.Vector3(0, 0.4, 0)), 0.08);
    this.controls.update();
    const renderStart = performance.now();
    this.renderer.render(this.scene, this.camera);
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
      void this.fps;
    }
  }

  carrierPosition(): { x: number; y: number; z: number } {
    return { x: this.carrier.position.x, y: this.carrier.position.y, z: this.carrier.position.z };
  }

  private syncPods(bays: BaySlot[]): void {
    while (this.pods.length < 4) {
      const pod = this.podTemplate ? this.podTemplate.clone(true) : new THREE.Group();
      pod.visible = false;
      this.carrier.add(pod);
      this.pods.push(pod);
    }
    const hardpoints = [
      new THREE.Vector3(-1.05, 2.15, 0.65),
      new THREE.Vector3(1.05, 2.15, 0.65),
      new THREE.Vector3(-1.05, 2.15, -0.75),
      new THREE.Vector3(1.05, 2.15, -0.75),
    ];
    bays.forEach((bay, i) => {
      const pod = this.pods[i]!;
      pod.visible = bay.fitting === "cargo_pod";
      pod.position.copy(hardpoints[i]!);
      pod.scale.setScalar(1.7);
      pod.rotation.set(0, i % 2 === 0 ? 0.15 : -0.15, 0);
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
      if (dist < 0.25) this.destination = null;
      else this.carrier.position.add(delta.normalize().multiplyScalar(Math.min(dist, speed * dt)));
    }
    this.carrier.position.x = THREE.MathUtils.clamp(this.carrier.position.x, -28, 28);
    this.carrier.position.z = THREE.MathUtils.clamp(this.carrier.position.z, -28, 28);
    this.carrier.position.y = 2.4 + Math.sin(this.clock.elapsedTime * 0.7) * 0.12;
    if (move.lengthSq() > 0) this.carrier.rotation.y = Math.atan2(move.x, move.z);
  }

  private animateDrones(t: number): void {
    const origin = this.carrier.position;
    this.drones.forEach((drone, i) => {
      if (!drone.root.visible) return;
      const status = this.lastSnapshot?.drones[drone.role].status ?? "orbit";
      const radius = status === "mining" ? 5.2 : 3.4 + i * 0.35;
      const speed = status === "mining" ? 0.55 : 0.8;
      const ang = t * speed + drone.phase;
      const target = new THREE.Vector3(
        origin.x + Math.cos(ang) * radius,
        origin.y + 0.4 + Math.sin(t * 1.4 + i) * 0.25,
        origin.z + Math.sin(ang) * radius,
      );
      if (status === "mining") {
        target.set(6 + Math.cos(ang) * 1.6, 1.6, -4 + Math.sin(ang) * 1.6);
      }
      drone.root.position.lerp(target, 0.08);
      drone.root.lookAt(origin);
    });
  }

  private animateWorld(t: number): void {
    this.snow.position.y = (t * 0.15) % 2;
    this.snow.rotation.y = t * 0.02;
    this.current.rotation.z = Math.sin(t * 0.2) * 0.05;
    const mat = this.current.material as THREE.MeshLambertMaterial;
    mat.emissiveIntensity = 0.7 + Math.sin(t * 2) * 0.15;
    this.rays.forEach((ray, i) => {
      ray.material = ray.material as THREE.MeshBasicMaterial;
      (ray.material as THREE.MeshBasicMaterial).opacity = 0.07 + Math.sin(t * 0.6 + i) * 0.03;
    });
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xb8f0ff, 0x0a3040, 1.15));
    const sun = new THREE.DirectionalLight(0xe8fbff, 1.8);
    sun.position.set(-6, 18, 4);
    this.scene.add(sun);
    const fill = new THREE.PointLight(0x3ad4e6, 14, 50);
    fill.position.set(4, 3, -2);
    this.scene.add(fill);
    const key = new THREE.DirectionalLight(0xffd9a0, 0.55);
    key.position.set(8, 6, 10);
    this.scene.add(key);
  }

  private buildSeafloor(): void {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(48, 48),
      new THREE.MeshLambertMaterial({ color: 0x1a4a4e }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const reef = new THREE.Group();
    const colors = [0xc45a32, 0xd4783a, 0x8a3d6b, 0xc9a227, 0x3f8f78];
    for (let i = 0; i < 28; i++) {
      const coral = new THREE.Mesh(
        new THREE.ConeGeometry(0.25 + (i % 5) * 0.08, 0.8 + (i % 4) * 0.35, 6),
        new THREE.MeshLambertMaterial({
          color: colors[i % colors.length],
          emissive: colors[i % colors.length],
          emissiveIntensity: 0.12,
        }),
      );
      const ang = (i / 28) * Math.PI * 2;
      const rad = 5 + (i % 6);
      coral.position.set(Math.cos(ang) * rad + 4, 0.5, Math.sin(ang) * rad - 5);
      reef.add(coral);
    }
    const node = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.1, 0),
      new THREE.MeshLambertMaterial({ color: 0xe07040, emissive: 0x662210 }),
    );
    node.position.set(6, 1.1, -4);
    reef.add(node);
    this.scene.add(reef);
  }

  private buildSnow(): THREE.Points {
    const count = 700;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 60;
      positions[i * 3 + 1] = Math.random() * 16;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xbfefff, size: 0.06, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.scene.add(points);
    return points;
  }

  private buildCurrent(): THREE.Mesh {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-18, 1.2, 10),
      new THREE.Vector3(-8, 1.4, 2),
      new THREE.Vector3(0, 1.3, -2),
      new THREE.Vector3(10, 1.5, -8),
      new THREE.Vector3(18, 1.2, -14),
    ]);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 80, 0.28, 8, false),
      new THREE.MeshLambertMaterial({
        color: 0x3ad4e6,
        emissive: 0x1aa8c0,
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0.75,
      }),
    );
    this.scene.add(mesh);
    return mesh;
  }

  private buildGodRays(): void {
    for (let i = 0; i < 4; i++) {
      const ray = new THREE.Mesh(
        new THREE.ConeGeometry(1.6 + i * 0.2, 16, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x9fe8ff,
          transparent: true,
          opacity: 0.08,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      ray.position.set(-8 + i * 3.2, 9, -2 + (i % 3));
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
    if (this.raycaster.ray.intersectPlane(this.waterPlane, hit)) {
      this.destination = hit;
    }
  }

  private applyRenderScale(): void {
    const w = Math.max(640, Math.floor(window.innerWidth * this.renderScale));
    const h = Math.max(360, Math.floor(window.innerHeight * this.renderScale));
    this.renderer.setSize(w, h, false);
  }

  private resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.applyRenderScale();
  }
}
