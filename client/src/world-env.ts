import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import {
  CURRENTS,
  QUALITY_PRESETS,
  ZONES,
  currentGate,
  landmarksForZone,
  zoneById,
  type OverviewEntry,
  type QualityLevel,
  type QualityPreset,
  type ZoneDef,
} from "@abyssal/shared";

export const REEF_MODEL_FILES = [
  "brain_coral.glb",
  "boulder_coral.glb",
  "table_coral.glb",
  "plate_coral.glb",
  "staghorn_coral.glb",
  "elkhorn_coral.glb",
  "pillar_coral.glb",
  "finger_coral.glb",
  "lettuce_coral.glb",
  "mushroom_coral.glb",
  "fire_coral.glb",
  "sea_fan.glb",
  "bushy_soft_coral.glb",
  "bubble_coral.glb",
  "tube_sponge.glb",
  "kelp_stalk.glb",
  "kelp_clump.glb",
  "kelp_holdfast.glb",
  "seagrass.glb",
  "bommie_small.glb",
  "bommie_large.glb",
  "reef_wall.glb",
  "reef_arch.glb",
  "rock_outcrop.glb",
  "boulder_cluster.glb",
  "sand_channel.glb",
  "bluehole_rim.glb",
  "wreck_site.glb",
  "anchor_chain.glb",
  "giant_clam.glb",
] as const;

const CORAL_KEYS = [
  "brain_coral",
  "boulder_coral",
  "table_coral",
  "staghorn_coral",
  "pillar_coral",
  "finger_coral",
  "lettuce_coral",
  "fire_coral",
  "sea_fan",
  "bushy_soft_coral",
  "tube_sponge",
  "bommie_small",
  "giant_clam",
] as const;

const LOW_CORAL_KEYS = ["table_coral", "staghorn_coral", "lettuce_coral", "boulder_coral", "pillar_coral"] as const;
const KELP_KEYS = ["kelp_clump", "kelp_stalk", "kelp_holdfast", "seagrass"] as const;
const LOW_KELP_KEYS = ["kelp_stalk", "seagrass", "kelp_holdfast"] as const;
const ROCK_KEYS = ["rock_outcrop", "boulder_cluster", "bommie_large"] as const;
export const WATER_SURFACE_Y = 7.05;

interface Proto {
  geometry: THREE.BufferGeometry;
  lowGeometry: THREE.BufferGeometry;
}

export class WorldEnvironment {
  readonly root = new THREE.Group();
  readonly loaded = new Set<string>();
  readonly pickables: THREE.Object3D[] = [];
  zoneId = "home-reef";

  private readonly loader = new GLTFLoader();
  private readonly protos = new Map<string, Proto>();
  private readonly scenes = new Map<string, THREE.Object3D>();
  private floor: THREE.Mesh | null = null;
  private causticFloor: THREE.Mesh | null = null;
  private water: THREE.Mesh | null = null;
  private waterTime: { value: number } | null = null;
  private sky: THREE.Mesh | null = null;
  private eggMap: THREE.CanvasTexture | null = null;
  private scatter = new THREE.Group();
  private landmarks = new THREE.Group();
  private markers = new THREE.Group();
  private anomalies = new THREE.Group();
  private runwayLamps: THREE.InstancedMesh | null = null;
  private runwayColor = new THREE.Color(0x3ad4e6);
  private currentMeshes: THREE.Mesh[] = [];
  private sandMaps: { map: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture } | null = null;
  private rockMaps: { map: THREE.Texture; nor: THREE.Texture; rough: THREE.Texture } | null = null;
  private quality: QualityLevel = "medium";
  private preset: QualityPreset = QUALITY_PRESETS.medium;
  private discovered: OverviewEntry[] = [];
  private markerKey = "";

  constructor(private readonly scene: THREE.Scene) {
    this.scene.add(this.root);
    this.root.add(this.scatter, this.landmarks, this.markers, this.anomalies);
  }

  async load(): Promise<void> {
    await MeshoptSimplifier.ready;
    const tex = new THREE.TextureLoader();
    const [sandMap, sandNor, sandRough, rockMap, rockNor, rockRough] = await Promise.all([
      tex.loadAsync("/textures/sand_diff_1k.jpg"),
      tex.loadAsync("/textures/sand_nor_1k.jpg"),
      tex.loadAsync("/textures/sand_rough_1k.jpg"),
      tex.loadAsync("/textures/rock_diff_1k.jpg"),
      tex.loadAsync("/textures/rock_nor_1k.jpg"),
      tex.loadAsync("/textures/rock_rough_1k.jpg"),
    ]);
    for (const texture of [sandMap, sandNor, sandRough, rockMap, rockNor, rockRough]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 1;
    }
    sandMap.colorSpace = THREE.SRGBColorSpace;
    rockMap.colorSpace = THREE.SRGBColorSpace;
    sandMap.repeat.set(16, 16);
    sandNor.repeat.set(16, 16);
    sandRough.repeat.set(16, 16);
    rockMap.repeat.set(14, 14);
    rockNor.repeat.set(14, 14);
    this.sandMaps = { map: sandMap, nor: sandNor, rough: sandRough };
    this.rockMaps = { map: rockMap, nor: rockNor, rough: rockRough };
    this.eggMap = makeEggTexture();

    await Promise.all(
      REEF_MODEL_FILES.map(async (file) => {
        const gltf = await this.loader.loadAsync(`/models/reef/${file}`);
        this.loaded.add(file);
        this.scenes.set(file.replace(".glb", ""), gltf.scene);
        const key = file.replace(".glb", "");
        const baked = bakeAsset(gltf.scene, key);
        if (baked) this.protos.set(key, baked);
      }),
    );
    this.rebuild();
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    this.preset = QUALITY_PRESETS[level];
    this.rebuild();
  }

  setZone(zoneId: string): void {
    if (this.zoneId === zoneId && this.floor) return;
    this.zoneId = zoneId;
    this.markerKey = "";
    this.rebuild();
  }

  setOverviewMarkers(entries: OverviewEntry[]): void {
    const key = entries.map((entry) => `${entry.id}:${entry.source}`).join("|");
    if (key === this.markerKey && this.markers.children.length) return;
    this.markerKey = key;
    this.markers.clear();
    this.pickables.length = 0;
    this.discovered = entries.filter((entry) => entry.source === "anomaly");
    this.rebuildAnomalies();
    for (const entry of entries) {
      const color =
        entry.source === "anomaly" ? 0xffc46a : entry.kind === "current_jump" ? 0x7af6ff : entry.kind === "buoy_station" ? 0xffe08a : 0x9af0c8;
      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.94 }),
      );
      marker.position.set(entry.position.x, entry.position.y + 2.6, entry.position.z);
      marker.userData.landmarkId = entry.id;
      marker.userData.landmarkName = entry.name;
      marker.userData.baseY = marker.position.y;
      this.markers.add(marker);
      this.pickables.push(marker);
    }
    this.landmarks.traverse((obj) => {
      if (obj.userData.landmarkId) this.pickables.push(obj);
    });
  }

  setMarkersVisible(visible: boolean): void {
    this.markers.visible = visible;
  }

  update(t: number, camera?: THREE.Camera): void {
    if (this.runwayLamps) {
      const colors = this.runwayLamps.instanceColor;
      if (colors) {
        const count = this.runwayLamps.count;
        for (let i = 0; i < count; i++) {
          const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 3.4 - i * 0.48));
          colors.setXYZ(i, this.runwayColor.r * pulse, this.runwayColor.g * pulse, this.runwayColor.b * pulse);
        }
        colors.needsUpdate = true;
      }
    }
    this.currentMeshes.forEach((mesh, i) => {
      const mat = mesh.material as THREE.MeshLambertMaterial;
      mat.emissiveIntensity = 0.85 + Math.sin(t * 1.6 + i) * 0.25;
    });
    this.markers.children.forEach((marker, i) => {
      const base = (marker.userData.baseY as number | undefined) ?? marker.position.y;
      marker.position.y = base + Math.sin(t * 2 + i) * 0.14;
      marker.rotation.y = t * 0.6;
    });
    if (this.causticFloor) {
      const mat = this.causticFloor.material as THREE.MeshBasicMaterial;
      if (mat.map) {
        mat.map.offset.set((t * 0.02) % 1, (t * 0.013) % 1);
      }
    }
    if (this.waterTime) this.waterTime.value = t;
    if (this.sky && camera) this.sky.position.copy(camera.position);
  }

  floorHeight(x: number, z: number): number {
    return seafloorHeight(zoneById(this.zoneId), x, z);
  }

  private rebuild(): void {
    const zone = zoneById(this.zoneId);
    this.clearGroup(this.scatter);
    this.clearGroup(this.landmarks);
    this.runwayLamps = null;
    this.currentMeshes = [];
    if (this.floor) {
      this.root.remove(this.floor);
      this.floor.geometry.dispose();
    }
    if (this.causticFloor) {
      this.root.remove(this.causticFloor);
    }
    if (this.water) {
      this.root.remove(this.water);
      this.water.geometry.dispose();
      (this.water.material as THREE.Material).dispose();
      this.waterTime = null;
    }
    if (this.sky) {
      this.root.remove(this.sky);
      this.sky.geometry.dispose();
      (this.sky.material as THREE.Material).dispose();
      this.sky = null;
    }
    this.floor = this.buildSeafloor(zone);
    this.root.add(this.floor);
    this.causticFloor = this.buildCausticFloor(this.floor);
    if (this.causticFloor) this.root.add(this.causticFloor);
    this.water = this.buildWater(zone);
    this.root.add(this.water);
    this.sky = this.buildSky(zone);
    this.root.add(this.sky);
    this.scatterCoral(zone);
    this.buildLandmarks(zone);
    this.buildCurrents(zone);
    this.rebuildAnomalies();
  }

  private rebuildAnomalies(): void {
    this.clearGroup(this.anomalies);
    const zone = zoneById(this.zoneId);
    for (const entry of this.discovered) {
      const y = seafloorHeight(zone, entry.position.x, entry.position.z);
      if (entry.kind === "sunken_wreck") {
        this.placeNamed("wreck_site", entry.position.x, y + 0.1, entry.position.z, 3.6, 0.5, this.anomalies);
      } else if (entry.kind === "uncharted_reef") {
        this.placeNamed("brain_coral", entry.position.x, y, entry.position.z, 3.2, 0.2, this.anomalies);
        this.placeNamed("sea_fan", entry.position.x + 1.6, y, entry.position.z - 1.1, 2.4, 1.1, this.anomalies);
      } else {
        this.placeNamed("bommie_large", entry.position.x, y, entry.position.z, 2.8, 0.7, this.anomalies);
      }
    }
  }

  private buildSeafloor(zone: ZoneDef): THREE.Mesh {
    const segs = this.preset.seafloorSegments;
    const geo = new THREE.PlaneGeometry(210, 210, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = seafloorHeight(zone, x, z);
      pos.setY(i, y);
      const steep = Math.abs(slope(zone, x, z));
      const rock = y < -4.4 || steep > 0.38;
      const dry = y > WATER_SURFACE_Y - 0.15;
      const ripple = 0.84 + 0.16 * Math.sin(x * 0.72 + z * 0.21) + 0.07 * Math.sin(z * 1.25);
      if (rock) {
        colors[i * 3] = 0.34 * ripple;
        colors[i * 3 + 1] = 0.27 * ripple;
        colors[i * 3 + 2] = 0.2 * ripple;
      } else if (dry) {
        colors[i * 3] = 0.94 * ripple;
        colors[i * 3 + 1] = 0.84 * ripple;
        colors[i * 3 + 2] = 0.6 * ripple;
      } else {
        const depthTint = THREE.MathUtils.clamp((-y + 1.2) / 10, 0, 0.42);
        colors[i * 3] = (0.7 - depthTint * 0.28) * ripple;
        colors[i * 3 + 1] = (0.62 - depthTint * 0.16) * ripple;
        colors[i * 3 + 2] = (0.42 + depthTint * 0.04) * ripple;
      }
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const material =
      this.quality === "low"
        ? new THREE.MeshBasicMaterial({
            vertexColors: true,
            color: 0xe8d2a4,
          })
        : this.quality === "high"
          ? new THREE.MeshStandardMaterial({
              map: this.sandMaps?.map ?? null,
              normalMap: this.sandMaps?.nor ?? null,
              roughnessMap: this.sandMaps?.rough ?? null,
              vertexColors: true,
              color: 0xd8c49a,
              roughness: 0.9,
              metalness: 0.02,
              normalScale: new THREE.Vector2(0.55, 0.55),
            })
          : new THREE.MeshLambertMaterial({
              map: this.sandMaps?.map,
              normalMap: this.sandMaps?.nor,
              vertexColors: true,
              color: 0xd4c094,
            });
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = this.preset.shadows;
    mesh.name = "sculpted-seafloor";
    return mesh;
  }

  private buildCausticFloor(floor: THREE.Mesh): THREE.Mesh | null {
    if (!floor || this.quality !== "high" || !this.preset.caustics) return null;
    return null;
    const mesh = new THREE.Mesh(
      floor.geometry,
      new THREE.MeshBasicMaterial({
        color: 0x7af6ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.position.y = 0.03;
    mesh.name = "seafloor-caustics";
    return mesh;
  }

  private buildSky(zone: ZoneDef): THREE.Mesh {
    const deep = zone.band !== "sunlit_shallows";
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(deep ? 0x062030 : 0x1a6a7c) },
        uHorizon: { value: new THREE.Color(deep ? zone.fogColor : 0x1d6f82) },
        uFloor: { value: new THREE.Color(deep ? zone.waterColor : 0x0c4556) },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vDir = world.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uFloor;
        varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          vec3 color = mix(uFloor, uHorizon, smoothstep(-0.35, 0.02, h));
          color = mix(color, uTop, smoothstep(0.02, 0.55, h));
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(180, this.quality === "low" ? 10 : 18, this.quality === "low" ? 8 : 12), material);
    mesh.name = "abyss-sky";
    mesh.frustumCulled = false;
    mesh.visible = this.quality !== "low";
    mesh.renderOrder = -2;
    return mesh;
  }

  private buildWater(zone: ZoneDef): THREE.Mesh {
    const deep = zone.band !== "sunlit_shallows";
    if (this.quality === "low") {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(320, 320, 1, 1),
        new THREE.MeshBasicMaterial({
          color: deep ? 0x1a5a68 : 0x2a7a86,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = WATER_SURFACE_Y;
      mesh.visible = false;
      mesh.name = "lagoon-water";
      return mesh;
    }
    this.waterTime = { value: 0 };
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.waterTime,
        uColor: { value: new THREE.Color(deep ? 0x0d3a48 : 0x1a6a78) },
        uDeep: { value: new THREE.Color(deep ? 0x061820 : 0x0a3a46) },
      },
      vertexShader: `
        varying vec3 vWorld;
        varying vec3 vNormalW;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uDeep;
        varying vec3 vWorld;
        varying vec3 vNormalW;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float ndv = abs(dot(viewDir, normalize(vNormalW)));
          float fresnel = pow(1.0 - ndv, 1.35);
          float wave = sin(vWorld.x * 0.18 + uTime * 0.7) * sin(vWorld.z * 0.15 - uTime * 0.55);
          float caustic = 0.5 + 0.5 * sin(vWorld.x * 0.55 + vWorld.z * 0.4 + uTime * 1.3);
          vec3 color = mix(uDeep, uColor, 0.45 + fresnel * 0.4 + wave * 0.08);
          color += vec3(0.18, 0.32, 0.34) * caustic * 0.12;
          float dist = length(vWorld.xz - cameraPosition.xz);
          float fade = 1.0 - smoothstep(36.0, 110.0, dist);
          float graze = smoothstep(0.08, 0.42, ndv);
          float alpha = (0.22 + fresnel * 0.38) * fade * max(graze, 0.35);
          gl_FragColor = vec4(color, alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(320, 320, 1, 1), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = WATER_SURFACE_Y;
    mesh.visible = true;
    mesh.name = "lagoon-water";
    return mesh;
  }

  private scatterCoral(zone: ZoneDef): void {
    const rng = mulberry(hashZone(zone.id));
    const coralCount = this.preset.coralInstances;
    const kelpCount = zone.band === "sunlit_shallows" ? this.preset.kelpInstances : Math.floor(this.preset.kelpInstances * 0.2);
    const coralKeys = this.quality === "low" ? LOW_CORAL_KEYS : CORAL_KEYS;
    const kelpKeys = this.quality === "low" ? LOW_KELP_KEYS : KELP_KEYS;
    this.instanceKeys(coralKeys, coralCount, rng, zone, 1.35, 2.3, true);
    this.instanceKeys(ROCK_KEYS, this.quality === "low" ? 2 : Math.max(4, Math.floor(coralCount * 0.22)), rng, zone, 1.6, 2.8, false);
    this.instanceKeys(kelpKeys, kelpCount, rng, zone, 1.8, 3.2, false);
    this.placeNamed("brain_coral", 6.8, seafloorHeight(zone, 6.8, 2.4), 2.4, 1.55, 0.35);
    this.placeNamed("staghorn_coral", -5.8, seafloorHeight(zone, -5.8, 3.6), 3.6, 1.45, 1.05);
    this.placeNamed("kelp_stalk", -7.4, seafloorHeight(zone, -7.4, 8.2), 8.2, 1.35, 0.4);
    this.placeNamed("rock_outcrop", 8.6, seafloorHeight(zone, 8.6, 9.4) + 0.02, 9.4, 1.25, -0.3);
    if (this.quality !== "low") {
    this.placeNamed("rock_outcrop", 20.5, seafloorHeight(zone, 20.5, -12.4) + 0.02, -12.4, 1.55, 0.4);
    this.placeNamed("boulder_cluster", -12.5, seafloorHeight(zone, -12.5, 7.2) + 0.02, 7.2, 1.8, 1.2);
    this.placeNamed("brain_coral", 12.4, seafloorHeight(zone, 12.4, -6.8), -6.8, 2.15, 0.3);
    this.placeNamed("sea_fan", 15.8, seafloorHeight(zone, 15.8, -4.2), -4.2, 1.7, -0.4);
    this.placeNamed("staghorn_coral", 9.2, seafloorHeight(zone, 9.2, -5.2), -5.2, 1.55, 1.1);
    this.placeNamed("kelp_stalk", 7.4, seafloorHeight(zone, 7.4, -3.6), -3.6, 1.7, 0.8);
      this.placeNamed("tube_sponge", 10.2, seafloorHeight(zone, 10.2, -7.6), -7.6, 2.1, 0.8);
      this.placeNamed("kelp_clump", 14.6, seafloorHeight(zone, 14.6, -8.2), -8.2, 1.35, 0.7);
      this.placeNamed("kelp_stalk", 15.6, seafloorHeight(zone, 15.6, -5.4), -5.4, 1.45, 1.2);
      this.placeNamed("kelp_stalk", 6.8, seafloorHeight(zone, 6.8, -8.8), -8.8, 1.35, -0.6);
      this.placeNamed("lettuce_coral", 11.1, seafloorHeight(zone, 11.1, -8.4), -8.4, 1.85, 0.5);
      this.placeNamed("fire_coral", 8.4, seafloorHeight(zone, 8.4, -7.8), -7.8, 1.7, -0.6);
    }
    if (zone.band !== "sunlit_shallows") {
      this.placeNamed("bluehole_rim", -18, this.floorHeight(-18, 16) + 0.05, 16, 4.4, 0.2);
    }
  }

  private instanceKeys(
    keys: readonly string[],
    total: number,
    rng: () => number,
    zone: ZoneDef,
    minScale: number,
    maxScale: number,
    clusterReef: boolean,
  ): void {
    if (!keys.length || total <= 0) return;
    let remaining = total;
    keys.forEach((key, index) => {
      const proto = this.protos.get(key);
      if (!proto) return;
      const slots = keys.length - index;
      const count = Math.max(1, Math.ceil(remaining / slots));
      remaining -= count;
      const mesh = new THREE.InstancedMesh(this.geometryFor(proto), this.materialFor(key), count);
      mesh.castShadow = this.preset.shadows;
      mesh.receiveShadow = this.preset.shadows;
      const dummy = new THREE.Object3D();
      let placed = 0;
      let guard = 0;
      while (placed < count && guard < count * 12) {
        guard += 1;
        let x = (rng() - 0.5) * 92;
        let z = (rng() - 0.5) * 92;
        if (clusterReef && rng() < 0.55) {
          x = 11 + (rng() - 0.5) * 16;
          z = -6.5 + (rng() - 0.5) * 14;
        }
        if (zone.lagoon && Math.hypot(x - zone.lagoon.center.x, z - zone.lagoon.center.z) < 6.5) continue;
        if (zone.beach && z < zone.beach.runwayStart.z + 4 && Math.abs(x - zone.beach.runwayStart.x) < 6) continue;
        if (zone.lagoon && z > zone.lagoon.center.z + zone.lagoon.radius - 2 && Math.abs(x) < 14) continue;
        const y = seafloorHeight(zone, x, z);
        if (y > 0.45) continue;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
          const s = (minScale + rng() * (maxScale - minScale)) * (this.quality === "low" ? 1.15 : 1);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(placed, dummy.matrix);
        placed += 1;
      }
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      this.scatter.add(mesh);
    });
  }

  private buildLandmarks(zone: ZoneDef): void {
    if (zone.lagoon) this.buildBarrierReef(zone);
    if (zone.beach) this.buildBeach(zone);
    if (zone.buoyStation) this.buildBuoyStation(zone);
    if (zone.guildAnchor) this.buildGuildAnchor(zone);
    for (const landmark of landmarksForZone(zone.id)) {
      const anchor = new THREE.Object3D();
      anchor.position.set(landmark.position.x, landmark.position.y, landmark.position.z);
      anchor.userData.landmarkId = landmark.id;
      anchor.userData.landmarkName = landmark.name;
      this.landmarks.add(anchor);
    }
  }

  private buildBarrierReef(zone: ZoneDef): void {
    const lagoon = zone.lagoon!;
    const wallCount = this.quality === "low" ? 8 : this.quality === "medium" ? 26 : 34;
    const wallKeys = this.quality === "low" ? (["rock_outcrop"] as const) : (["rock_outcrop", "boulder_cluster", "bommie_large"] as const);
    wallKeys.forEach((key, keyIndex) => {
      const wall = this.protos.get(key);
      if (!wall) return;
      const mesh = new THREE.InstancedMesh(this.geometryFor(wall), this.materialFor(key), wallCount);
      const dummy = new THREE.Object3D();
      let placed = 0;
      for (let i = 0; i < wallCount; i++) {
        if (i % wallKeys.length !== keyIndex) continue;
        const angle = (i / wallCount) * Math.PI * 2;
        let delta = angle - lagoon.gapAngle;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        if (Math.abs(delta) < lagoon.gapHalfWidth + 0.1) continue;
        const wobble = ((i % 3) - 1) * 0.55;
        const x = lagoon.center.x + Math.sin(angle) * (lagoon.radius + wobble);
        const z = lagoon.center.z + Math.cos(angle) * (lagoon.radius + wobble);
        dummy.position.set(x, seafloorHeight(zone, x, z) - 0.35, z);
        dummy.rotation.set(0, angle + (i % 2) * 0.18, 0);
        dummy.scale.setScalar(key === "rock_outcrop" ? 1.72 : 1.58);
        dummy.updateMatrix();
        mesh.setMatrixAt(placed++, dummy.matrix);
      }
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      this.landmarks.add(mesh);
    });
    const coralCount = this.quality === "low" ? 0 : 52;
    const coralKeys = this.quality === "low" ? ["brain_coral", "staghorn_coral"] : ["brain_coral", "staghorn_coral", "elkhorn_coral", "sea_fan"];
    coralKeys.forEach((key, keyIndex) => {
      const proto = this.protos.get(key);
      if (!proto || coralCount <= 0) return;
      const mesh = new THREE.InstancedMesh(this.geometryFor(proto), this.materialFor(key), coralCount);
      const dummy = new THREE.Object3D();
      let placed = 0;
      for (let i = 0; i < coralCount; i++) {
        if (i % coralKeys.length !== keyIndex) continue;
        const angle = ((i + 0.35) / coralCount) * Math.PI * 2;
        let delta = angle - lagoon.gapAngle;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        if (Math.abs(delta) < lagoon.gapHalfWidth + 0.04) continue;
        const x = lagoon.center.x + Math.sin(angle) * (lagoon.radius + 0.8);
        const z = lagoon.center.z + Math.cos(angle) * (lagoon.radius + 0.8);
        dummy.position.set(x, seafloorHeight(zone, x, z) + 0.4, z);
        dummy.rotation.set(0, angle, 0);
        dummy.scale.setScalar(1.7 + (i % 3) * 0.18);
        dummy.updateMatrix();
        mesh.setMatrixAt(placed++, dummy.matrix);
      }
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      this.landmarks.add(mesh);
    });
    const gapZ = lagoon.center.z + lagoon.radius;
    this.placeNamed("rock_outcrop", -7.6, seafloorHeight(zone, -7.6, gapZ) - 0.2, gapZ, 1.45, 0.35);
    this.placeNamed("rock_outcrop", 7.6, seafloorHeight(zone, 7.6, gapZ) - 0.2, gapZ, 1.45, -0.28);
    this.placeNamed("boulder_cluster", -10.4, seafloorHeight(zone, -10.4, gapZ - 0.6) - 0.05, gapZ - 0.6, 1.7, 0.55);
    this.placeNamed("boulder_cluster", 10.4, seafloorHeight(zone, 10.4, gapZ - 0.6) - 0.05, gapZ - 0.6, 1.7, -0.5);
    if (this.quality !== "low") {
    this.placeNamed("brain_coral", -7.6, seafloorHeight(zone, -7.6, gapZ - 1.4) + 0.2, gapZ - 1.4, 2.0, 0.7);
    this.placeNamed("brain_coral", 7.6, seafloorHeight(zone, 7.6, gapZ - 1.4) + 0.2, gapZ - 1.4, 2.0, -0.5);
      this.placeNamed("boulder_cluster", -9.2, seafloorHeight(zone, -9.2, gapZ - 0.4) + 0.02, gapZ - 0.4, 2.4, 0.8);
      this.placeNamed("boulder_cluster", 9.2, seafloorHeight(zone, 9.2, gapZ - 0.4) + 0.02, gapZ - 0.4, 2.4, -0.7);
      this.placeNamed("staghorn_coral", -8.4, seafloorHeight(zone, -8.4, gapZ + 0.6), gapZ + 0.6, 1.7, 0.2);
      this.placeNamed("staghorn_coral", 8.4, seafloorHeight(zone, 8.4, gapZ + 0.6), gapZ + 0.6, 1.7, -0.5);
    }
  }

  private buildBeach(zone: ZoneDef): void {
    const beach = zone.beach!;
    const beachY = seafloorHeight(zone, beach.beach.x, beach.beach.z);
    const sand = new THREE.Mesh(
      new THREE.CircleGeometry(16, 36),
      this.quality === "low"
        ? new THREE.MeshLambertMaterial({ color: 0xf0ddb0 })
        : new THREE.MeshStandardMaterial({
            map: this.sandMaps?.map ?? null,
            normalMap: this.sandMaps?.nor ?? null,
            color: 0xf3e0b4,
            roughness: 0.94,
            metalness: 0.01,
          }),
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(beach.beach.x, beachY + 0.06, beach.beach.z);
    sand.scale.set(1.45, 1.2, 1);
    this.landmarks.add(sand);

    const laneLength = Math.abs(beach.dock.z - beach.runwayStart.z) + 10;
    const lane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, laneLength, 1, 16),
      new THREE.MeshLambertMaterial({
        map: this.quality === "low" ? undefined : this.sandMaps?.map,
        color: 0xf3dfae,
      }),
    );
    const lanePos = lane.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < lanePos.count; i++) {
      const lx = lanePos.getX(i) + beach.runwayStart.x;
      const lz = -lanePos.getY(i) + (beach.runwayStart.z + beach.dock.z) / 2;
      lanePos.setZ(i, seafloorHeight(zone, lx, lz) + 0.08);
    }
    lane.geometry.computeVertexNormals();
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(beach.runwayStart.x, 0, (beach.runwayStart.z + beach.dock.z) / 2);
    this.landmarks.add(lane);

    this.runwayColor = new THREE.Color(beach.lightColor);
    const steps = this.quality === "low" ? 8 : 12;
    const lampMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.46, 10, 8),
      new THREE.MeshBasicMaterial({ color: this.runwayColor }),
      steps * 2,
    );
    lampMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(steps * 2 * 3), 3);
    const coneMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.11, 1.15, 6),
      new THREE.MeshLambertMaterial({ color: 0x2a3338, emissive: this.runwayColor, emissiveIntensity: 0.35 }),
      steps * 2,
    );
    const dummy = new THREE.Object3D();
    let lightIndex = 0;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const z = THREE.MathUtils.lerp(beach.runwayStart.z, beach.dock.z, t);
      const lampY = Math.max(seafloorHeight(zone, beach.runwayStart.x, z) + 1.55, 1.7);
      for (const side of [-1.9, 1.9]) {
        dummy.position.set(beach.runwayStart.x + side, lampY, z);
        dummy.scale.setScalar(1.85);
        dummy.updateMatrix();
        lampMesh.setMatrixAt(lightIndex, dummy.matrix);
        dummy.position.y = lampY - 0.72;
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        coneMesh.setMatrixAt(lightIndex, dummy.matrix);
        lightIndex += 1;
      }
    }
    lampMesh.instanceMatrix.needsUpdate = true;
    coneMesh.instanceMatrix.needsUpdate = true;
    this.landmarks.add(lampMesh, coneMesh);
    this.runwayLamps = lampMesh;

    const arch = new THREE.Group();
    const shellMat = new THREE.MeshLambertMaterial({ color: 0xf6e6c4, emissive: 0x6a5430, emissiveIntensity: 0.22 });
    const shell = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.46, 10, 28, Math.PI), shellMat);
    shell.rotation.z = Math.PI;
    shell.position.y = 0.2;
    arch.add(shell);
    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(2.72, 0.12, 8, 24, Math.PI),
      new THREE.MeshBasicMaterial({ color: this.runwayColor }),
    );
    inner.rotation.z = Math.PI;
    inner.position.y = 0.2;
    arch.add(inner);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.78, 3.4, 8), shellMat);
      pillar.position.set(side * 3.35, 1.55, 0);
      arch.add(pillar);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.72, 10, 8), shellMat);
      cap.scale.set(1.15, 0.55, 0.9);
      cap.position.set(side * 3.35, 3.25, 0);
      arch.add(cap);
    }
    if (this.quality !== "low") {
      this.placeNamed("brain_coral", -2.7, 0.08, 0.2, 1.25, 0.4, arch);
      this.placeNamed("sea_fan", 2.6, 0.1, 0.22, 1.35, -0.3, arch);
      this.placeNamed("staghorn_coral", 0, 3.15, 0, 0.95, 0, arch);
      this.placeNamed("lettuce_coral", -1.7, 1.7, 0.25, 1.05, 0.6, arch);
      this.placeNamed("fire_coral", 1.8, 1.55, 0.2, 1.0, -0.4, arch);
    }
    const archY = Math.max(1.1, seafloorHeight(zone, beach.arch.x, beach.arch.z) + 0.12);
    arch.position.set(beach.arch.x, archY, beach.arch.z);
    arch.rotation.y = Math.PI;
    arch.scale.setScalar(1.62);
    this.landmarks.add(arch);

    const dock = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.5, 3.6),
      new THREE.MeshLambertMaterial({ color: 0x6a5340 }),
    );
    dock.position.set(beach.dock.x, Math.max(0.7, seafloorHeight(zone, beach.dock.x, beach.dock.z) + 0.35), beach.dock.z);
    dock.userData.landmarkId = `${beach.id}-dock`;
    this.landmarks.add(dock);
    if (this.quality !== "low") {
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 1.6, 6), new THREE.MeshLambertMaterial({ color: 0x4a3828 }));
      const postR = postL.clone();
      postL.position.set(beach.dock.x - 3.1, dock.position.y + 0.8, beach.dock.z);
      postR.position.set(beach.dock.x + 3.1, dock.position.y + 0.8, beach.dock.z);
      this.landmarks.add(postL, postR);
    }

    if (beach.nesting) {
      for (let i = 0; i < 3; i++) {
        const x = beach.beach.x - 3.6 + i * 3.6;
        const z = beach.beach.z + 2.3;
        const ground = seafloorHeight(zone, x, z);
        const nest = new THREE.Mesh(
          new THREE.SphereGeometry(0.95, 14, 10),
          new THREE.MeshLambertMaterial({ color: 0xb89568 }),
        );
        nest.scale.set(1.35, 0.28, 1.2);
        nest.position.set(x, ground + 0.04, z);
        this.landmarks.add(nest);
        const eggMat: THREE.Material = new THREE.MeshBasicMaterial({
          color: 0xfff6e0,
          map: this.eggMap ?? undefined,
        });
        const egg = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 12), eggMat);
        egg.scale.set(1.85, 2.35, 1.62);
        egg.position.set(x, ground + 1.55, z);
        egg.userData.eggSlot = i;
        this.landmarks.add(egg);
      }
    }
  }

  private buildBuoyStation(zone: ZoneDef): void {
    const station = zone.buoyStation!;
    const group = new THREE.Group();
    group.position.set(station.position.x, 0, station.position.z);
    group.userData.landmarkId = station.id;
    const buoy = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 16, 12),
      new THREE.MeshLambertMaterial({ color: 0xd94b3a, emissive: 0x66180f, emissiveIntensity: 0.4 }),
    );
    buoy.position.y = WATER_SURFACE_Y + 0.35;
    group.add(buoy);
    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(1.47, 1.47, 0.24, 16),
      new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }),
    );
    stripe.position.y = WATER_SURFACE_Y + 0.35;
    group.add(stripe);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe08a }),
    );
    lamp.position.y = WATER_SURFACE_Y + 2.15;
    group.add(lamp);
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 1.6, 6),
      new THREE.MeshLambertMaterial({ color: 0x2a3338 }),
    );
    mast.position.y = WATER_SURFACE_Y + 1.55;
    group.add(mast);
    const hangY = WATER_SURFACE_Y - 6.15;
    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(3.15, 3.65, 2.35, 12),
      new THREE.MeshLambertMaterial({ color: 0x2c3c44, emissive: 0x0e2830, emissiveIntensity: 0.28 }),
    );
    hull.position.y = hangY;
    group.add(hull);
    const keel = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 2.4, 1.15, 8),
      new THREE.MeshLambertMaterial({ color: 0x243238, emissive: 0x0a2028, emissiveIntensity: 0.22 }),
    );
    keel.position.y = hangY - 1.55;
    group.add(keel);
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(4.15, 4.15, 0.28, 12),
      new THREE.MeshLambertMaterial({ color: 0x24343c, emissive: 0x143844, emissiveIntensity: 0.28 }),
    );
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(3.28, 0.11, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x7af6ff }),
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = hangY + 1.12;
    group.add(collar);
    deck.position.y = hangY + 1.42;
    group.add(deck);
    const bay = new THREE.Mesh(
      new THREE.TorusGeometry(1.55, 0.16, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0x7af6ff }),
    );
    bay.rotation.x = Math.PI / 2;
    bay.position.y = hangY - 2.15;
    group.add(bay);
    const bayWell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.45, 0.7, 12),
      new THREE.MeshLambertMaterial({ color: 0x102028, emissive: 0x1a6a78, emissiveIntensity: 0.45 }),
    );
    bayWell.position.y = hangY - 1.85;
    group.add(bayWell);
    const windowMat = new THREE.MeshBasicMaterial({ color: 0x9af6ff });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.2;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.1), windowMat);
      win.position.set(Math.cos(ang) * 2.95, hangY + 0.15, Math.sin(ang) * 2.95);
      win.lookAt(0, win.position.y, 0);
      group.add(win);
    }
    const strutMat = new THREE.MeshLambertMaterial({ color: 0x8a9094 });
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 2.4), strutMat);
      strut.position.set(Math.cos(ang) * 2.6, hangY + 1.55, Math.sin(ang) * 2.6);
      strut.lookAt(0, hangY + 1.55, 0);
      group.add(strut);
    }
    const chainCount = this.quality === "low" ? 10 : 18;
    const chainGeo = new THREE.TorusGeometry(0.28, 0.08, 6, 10);
    const chainMat = new THREE.MeshLambertMaterial({ color: 0x8a9094 });
    const chains = new THREE.InstancedMesh(chainGeo, chainMat, chainCount * 4);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let c = 0; c < 4; c++) {
      const ang = (c / 4) * Math.PI * 2;
      for (let i = 0; i < chainCount; i++) {
        dummy.position.set(
          Math.cos(ang) * 1.25,
          WATER_SURFACE_Y - 0.2 - i * ((WATER_SURFACE_Y - (hangY + 1.6)) / Math.max(1, chainCount - 1)),
          Math.sin(ang) * 1.25,
        );
        dummy.rotation.set(i % 2 === 0 ? 0 : Math.PI / 2, ang, 0);
        dummy.updateMatrix();
        chains.setMatrixAt(idx++, dummy.matrix);
      }
    }
    group.add(chains);
    const cableMat = new THREE.MeshLambertMaterial({ color: 0x9aa3a8 });
    for (let c = 0; c < 4; c++) {
      const ang = (c / 4) * Math.PI * 2 + 0.2;
      const top = WATER_SURFACE_Y - 0.15;
      const bottom = hangY + 1.55;
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, top - bottom, 5), cableMat);
      cable.position.set(Math.cos(ang) * 1.35, (top + bottom) / 2, Math.sin(ang) * 1.35);
      group.add(cable);
    }
    const glow = new THREE.PointLight(0x7af6ff, this.quality === "low" ? 0.7 : 1.6, 22, 2);
    glow.position.y = hangY;
    group.add(glow);
    this.landmarks.add(group);
  }

  private buildGuildAnchor(zone: ZoneDef): void {
    const anchor = zone.guildAnchor!;
    const pylon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.8, 5.6, 8),
      new THREE.MeshLambertMaterial({ color: 0x2a3340, emissive: 0x3ad4e6, emissiveIntensity: 0.5 }),
    );
    pylon.position.set(anchor.position.x, anchor.position.y, anchor.position.z);
    pylon.userData.landmarkId = anchor.id;
    this.landmarks.add(pylon);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.14, 8, 22),
      new THREE.MeshBasicMaterial({ color: 0x7af6ff }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(pylon.position);
    this.landmarks.add(ring);
  }

  private buildCurrents(zone: ZoneDef): void {
    for (const currentDef of CURRENTS) {
      if (currentDef.fromZoneId !== zone.id && currentDef.toZoneId !== zone.id) continue;
      const gate = currentGate(currentDef, zone.id);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gate.x * 0.35, gate.y, gate.z * 0.35),
        new THREE.Vector3(gate.x, gate.y + 0.25, gate.z),
        new THREE.Vector3(gate.x * 1.1, gate.y, gate.z * 1.1),
      ]);
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, this.quality === "low" ? 16 : 36, 0.16, this.quality === "low" ? 5 : 7, false),
        new THREE.MeshLambertMaterial({
          color: 0x7af6ff,
          emissive: 0x1aa8c4,
          emissiveIntensity: 0.95,
          transparent: true,
          opacity: 0.86,
        }),
      );
      mesh.userData.landmarkId = `${currentDef.id}-${zone.id}`;
      this.landmarks.add(mesh);
      this.currentMeshes.push(mesh);
    }
  }

  private placeNamed(
    key: string,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw: number,
    parent: THREE.Object3D = this.landmarks,
  ): void {
    const proto = this.protos.get(key);
    if (proto) this.placeProto(proto, key, x, y, z, scale, yaw, parent);
  }

  private placeGltf(
    key: string,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw: number,
    parent: THREE.Object3D = this.landmarks,
  ): void {
    const source = this.scenes.get(key);
    if (!source) {
      this.placeNamed(key, x, y, z, scale, yaw, parent);
      return;
    }
    const root = source.clone(true);
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    root.scale.setScalar(scale);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      mesh.material = new THREE.MeshLambertMaterial({
        color: material.color?.clone() ?? new THREE.Color(0xcbb892),
        emissive: new THREE.Color(0x3a2a18),
        emissiveIntensity: 0.08,
      });
      mesh.castShadow = this.preset.shadows;
    });
    parent.add(root);
  }

  private placeProto(
    proto: Proto,
    key: string,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw: number,
    parent: THREE.Object3D = this.landmarks,
  ): void {
    const mesh = new THREE.Mesh(this.geometryFor(proto), this.materialFor(key));
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.scale.setScalar(scale);
    mesh.castShadow = this.preset.shadows;
    parent.add(mesh);
  }

  private geometryFor(proto: Proto): THREE.BufferGeometry {
    return this.quality === "low" ? proto.lowGeometry : proto.geometry;
  }

  private qualityMaterial(): THREE.Material {
    return this.materialFor("");
  }

  private materialFor(key: string): THREE.Material {
    const rock = key.includes("rock") || key.includes("boulder") || key.includes("reef_wall") || key.includes("bluehole") || key.includes("bommie");
    if (rock) {
      if (this.quality === "low") return new THREE.MeshBasicMaterial({ color: 0x6a5340 });
      if (this.quality === "high") {
        return new THREE.MeshStandardMaterial({
          color: 0xc4a888,
          map: this.rockMaps?.map ?? null,
          normalMap: this.rockMaps?.nor ?? null,
          roughnessMap: this.rockMaps?.rough ?? null,
          roughness: 0.86,
          metalness: 0.04,
        });
      }
      return new THREE.MeshLambertMaterial({
        color: 0xc4a888,
        map: this.rockMaps?.map,
        normalMap: this.rockMaps?.nor,
      });
    }
    if (key === "reef_arch") {
      if (this.quality === "low") return new THREE.MeshBasicMaterial({ color: 0xe8d4ae });
      return new THREE.MeshLambertMaterial({
        color: 0xead6b0,
        emissive: 0x3ad4e6,
        emissiveIntensity: 0.18,
      });
    }
    if (this.quality === "low") {
      return new THREE.MeshBasicMaterial({ vertexColors: true });
    }
    return new THREE.MeshLambertMaterial({
      vertexColors: true,
      color: 0xffffff,
      emissive: 0x3a281c,
      emissiveIntensity: 0.28,
    });
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length) {
      const child = group.children[0]!;
      group.remove(child);
    }
  }
}

export function seafloorHeight(zone: ZoneDef, x: number, z: number): number {
  const n = fbm(x * 0.038, z * 0.038);
  const ripple = Math.sin(x * 0.42 + z * 0.16) * 0.16 + Math.sin(z * 0.55 + x * 0.08) * 0.09;
  const shelf = Math.max(0, Math.sin(x * 0.07 + 1.2) * Math.cos(z * 0.06)) * 1.85;
  let y = -1.85 - zone.depth * 0.012 + n * 1.45 + ripple * 1.45 + shelf * 0.95;
  if (zone.beach) {
    const span = Math.max(1, zone.beach.runwayStart.z - zone.beach.beach.z);
    const along = THREE.MathUtils.clamp((zone.beach.runwayStart.z - z) / span, 0, 1);
    y += along * along * 7.4;
    const dx = x - zone.beach.beach.x;
    const dz = z - zone.beach.beach.z;
    const beach = Math.exp(-(dx * dx + dz * dz) / 78);
    y += beach * 2.6;
  }
  if (zone.lagoon) {
    const dx = x - zone.lagoon.center.x;
    const dz = z - zone.lagoon.center.z;
    const r = Math.hypot(dx, dz);
    const bowl = Math.exp(-(r * r) / 420);
    y -= bowl * 0.85;
    const ridge = Math.exp(-((r - zone.lagoon.radius) ** 2) / 18);
    const angle = Math.atan2(dx, dz);
    let delta = angle - zone.lagoon.gapAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const gap = Math.abs(delta) < zone.lagoon.gapHalfWidth ? 0.08 : 1;
    y += ridge * 6.2 * gap;
  }
  if (zone.buoyStation) {
    const dx = x - zone.buoyStation.position.x;
    const dz = z - zone.buoyStation.position.z;
    y -= Math.exp(-(dx * dx + dz * dz) / 48) * 2.4;
  }
  if (zone.band !== "sunlit_shallows") {
    const drop = THREE.MathUtils.smoothstep(z, -8, 24);
    y -= drop * (zone.band === "abyssal_dark_water" ? 11 : 6.5);
    y -= Math.max(0, Math.hypot(x + 10, z - 8) < 11 ? 3.8 : 0);
  } else if (zone.id === "sunlit-channel") {
    const edge = THREE.MathUtils.smoothstep(z, 8, 28);
    y -= edge * 3.4;
  }
  return y;
}

function slope(zone: ZoneDef, x: number, z: number): number {
  return seafloorHeight(zone, x + 0.6, z) - seafloorHeight(zone, x - 0.6, z);
}

function bakeAsset(root: THREE.Object3D, key = ""): Proto | null {
  root.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    let geometry = toFloatGeometry(mesh.geometry.clone());
    geometry.applyMatrix4(mesh.matrixWorld);
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    geometry.deleteAttribute("uv");
    geometry.deleteAttribute("uv1");
    geometry.deleteAttribute("tangent");
    geometry = mergeVertices(geometry, 1e-4);
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const color = material.color?.clone() ?? new THREE.Color(0xffffff);
    const bluishRock = color.b > color.r + 0.04 && color.g > color.r && color.r < 0.62;
    if (bluishRock || key === "rock_outcrop" || key === "boulder_cluster" || key === "reef_wall" || key === "bluehole_rim") {
      color.setRGB(0.55, 0.43, 0.32);
    } else if (key.includes("kelp") || key.includes("seagrass")) {
      color.offsetHSL(0.03, 0.16, 0.02);
    } else {
      color.offsetHSL(0.0, 0.14, 0.04);
    }
    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geos.push(geometry);
  });
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  geos.forEach((geo) => geo.dispose());
  if (!merged) return null;
  let geometry = toFloatGeometry(merged);
  if (!geometry.getAttribute("color") && merged.getAttribute("color")) {
    geometry.setAttribute("color", merged.getAttribute("color"));
  }
  geometry = mergeVertices(geometry, 1e-4);
  geometry.computeVertexNormals();
  const pos = geometry.getAttribute("position");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) * 0.32;
    uv[i * 2 + 1] = pos.getY(i) * 0.28 + pos.getZ(i) * 0.14;
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return {
    geometry,
    lowGeometry: simplifyGeometry(geometry, 0.42),
  };
}

function toFloatGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.clone();
  for (const name of ["position", "normal", "color"] as const) {
    const attr = geometry.getAttribute(name);
    if (!attr) continue;
    const array = new Float32Array(attr.count * 3);
    for (let i = 0; i < attr.count; i++) {
      array[i * 3] = attr.getX(i);
      array[i * 3 + 1] = attr.getY(i);
      array[i * 3 + 2] = attr.getZ(i);
    }
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(array, 3));
  }
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  return geometry;
}

function simplifyGeometry(source: THREE.BufferGeometry, ratio: number): THREE.BufferGeometry {
  const geometry = source.clone();
  const position = geometry.getAttribute("position");
  if (!position) return geometry;
  const indices = geometry.index
    ? Uint32Array.from(geometry.index.array as ArrayLike<number>)
    : Uint32Array.from({ length: position.count }, (_, i) => i);
  const positions = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    positions[i * 3] = position.getX(i);
    positions[i * 3 + 1] = position.getY(i);
    positions[i * 3 + 2] = position.getZ(i);
  }
  const target = Math.max(240, Math.floor((indices.length * ratio) / 3) * 3);
  try {
    const simplified = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.02)[0];
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(simplified), 1));
  } catch {
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function fbm(x: number, z: number): number {
  return hash(x, z) * 0.55 + hash(x * 2.1, z * 2.1) * 0.3 + hash(x * 4.3, z * 4.3) * 0.15;
}

function hash(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

function hashZone(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEggTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4e6c8";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 90; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 23421.631) % 1;
    ctx.fillStyle = i % 3 === 0 ? "rgba(168,132,86,0.55)" : "rgba(196,164,112,0.4)";
    ctx.beginPath();
    ctx.arc(Math.abs(x) * 128, Math.abs(y) * 128, 1.2 + (i % 4) * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function zoneFog(zoneId: string): { color: number; density: number; background: number } {
  const zone = zoneById(zoneId);
  return { color: zone.fogColor, density: zone.fogDensity, background: zone.waterColor };
}

export { ZONES };
