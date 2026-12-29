import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface LookMaps {
  sand: THREE.Texture;
  sandNor: THREE.Texture;
  rock: THREE.Texture;
  rockNor: THREE.Texture;
  coral: THREE.Texture;
  coralNor: THREE.Texture;
  shell: THREE.Texture;
  shellNor: THREE.Texture;
}

export function makeSeafloorMaterial(
  maps: LookMaps,
  quality: "low" | "medium" | "high",
  time: { value: number },
): THREE.Material {
  if (quality === "low") {
    return new THREE.MeshBasicMaterial({
      map: maps.sand,
      color: 0xc4b08a,
      vertexColors: true,
    });
  }
  const material = new THREE.MeshStandardMaterial({
    map: maps.sand,
    normalMap: maps.sandNor,
    roughness: 0.92,
    metalness: 0.02,
    vertexColors: true,
    color: 0xffffff,
    normalScale: new THREE.Vector2(0.85, 0.85),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRock = { value: maps.rock };
    shader.uniforms.uRockNor = { value: maps.rockNor };
    shader.uniforms.uTime = time;
    shader.uniforms.uCaustic = { value: quality === "high" ? 1.25 : 0.95 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLookWorld;\nvarying vec3 vLookNormal;")
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvLookWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLookNormal = normalize(mat3(modelMatrix) * objectNormal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         varying vec3 vLookWorld;
         varying vec3 vLookNormal;
         uniform sampler2D uRock;
         uniform sampler2D uRockNor;
         uniform float uTime;
         uniform float uCaustic;
         float lookCaustic(vec2 p, float t) {
           vec2 i = p;
           float c = 0.0;
           for (int n = 0; n < 3; n++) {
             float t2 = t * (0.6 + float(n) * 0.15);
             i = p + vec2(cos(t2 - i.x) + sin(t2 + i.y), sin(t2 - i.y) + cos(t2 + i.x));
             c += 1.0 / (length(vec2(sin(i.x + t2), cos(i.y + t2))) * 16.0 + 0.4);
           }
           return clamp(pow(max(c * 0.55 - 0.15, 0.0), 2.2), 0.0, 1.0);
         }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
         float steep = smoothstep(0.28, 0.62, 1.0 - normalize(vLookNormal).y);
         vec3 rockSample = texture2D(uRock, vLookWorld.xz * 0.11 + vLookWorld.y * 0.04).rgb;
         diffuseColor.rgb = mix(diffuseColor.rgb, rockSample * vec3(0.72, 0.64, 0.5), steep);
         diffuseColor.rgb *= vec3(0.9, 0.84, 0.72);`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         float steepN = smoothstep(0.28, 0.62, 1.0 - normalize(vLookNormal).y);
         vec3 rockN = texture2D(uRockNor, vLookWorld.xz * 0.11).xyz * 2.0 - 1.0;
         normal = normalize(mix(normal, normal + rockN * 0.35, steepN));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float caus = lookCaustic(vLookWorld.xz * 0.42, uTime);
         float facing = smoothstep(0.2, 0.8, normalize(vLookNormal).y);
         totalEmissiveRadiance += vec3(0.22, 0.48, 0.52) * caus * uCaustic * facing;`,
      );
  };
  material.customProgramCacheKey = () => `coratide-seafloor-${quality}`;
  return material;
}

export function makeSeaFanGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rings = 9;
  const spokes = 16;
  const radius = 1.22;

  const pushVert = (x: number, y: number, z: number, u: number, v: number, shade: number, tip: number) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    colors.push(0.62 * shade + tip * 0.1, 0.38 * shade + tip * 0.05, 0.42 * shade + tip * 0.04);
    return positions.length / 3 - 1;
  };

  const grid: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const row: number[] = [];
    const t = r / rings;
    for (let s = 0; s <= spokes; s++) {
      const a = THREE.MathUtils.lerp(-1.12, 1.12, s / spokes);
      const scallop = r === rings ? 0.07 * Math.sin(s * 1.9) : 0;
      const rad = t * radius + scallop;
      const x = Math.sin(a) * rad;
      const y = 0.08 + Math.cos(a) * rad * 0.9;
      const z = Math.sin(t * Math.PI) * 0.06 + Math.sin(a * 3.0) * 0.025;
      row.push(pushVert(x, y, z, s / spokes, t, 0.82 + t * 0.22, t > 0.82 ? 1 : 0));
    }
    grid.push(row);
  }
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < spokes; s++) {
      // Keep a solid membrane, with small lattice windows only in the outer band.
      const window = r >= rings - 3 && r < rings - 1 && (s + r) % 3 === 0;
      if (window) continue;
      const a = grid[r]![s]!;
      const b = grid[r]![s + 1]!;
      const c = grid[r + 1]![s]!;
      const d = grid[r + 1]![s + 1]!;
      indices.push(a, c, b, b, c, d);
    }
  }

  const addRib = (angle: number, length: number, thick: number) => {
    const dir = new THREE.Vector3(Math.sin(angle), Math.cos(angle) * 0.9, 0).normalize();
    const side = new THREE.Vector3(-dir.y, dir.x, 0).multiplyScalar(thick);
    const tip = dir.clone().multiplyScalar(length);
    const z0 = 0.035;
    const i0 = pushVert(side.x, 0.08 + side.y, z0, 0, 0, 1.12, 0);
    const i1 = pushVert(-side.x, 0.08 - side.y, z0, 1, 0, 1.12, 0);
    const i2 = pushVert(tip.x + side.x * 0.4, 0.08 + tip.y + side.y * 0.4, z0 + 0.02, 0, 1, 1.2, 1);
    const i3 = pushVert(tip.x - side.x * 0.4, 0.08 + tip.y - side.y * 0.4, z0 + 0.02, 1, 1, 1.2, 1);
    indices.push(i0, i2, i1, i1, i2, i3);
    const j0 = pushVert(side.x, 0.08 + side.y, -z0, 0, 0, 0.9, 0);
    const j1 = pushVert(-side.x, 0.08 - side.y, -z0, 1, 0, 0.9, 0);
    const j2 = pushVert(tip.x + side.x * 0.4, 0.08 + tip.y + side.y * 0.4, -z0, 0, 1, 0.95, 0);
    const j3 = pushVert(tip.x - side.x * 0.4, 0.08 + tip.y - side.y * 0.4, -z0, 1, 1, 0.95, 0);
    indices.push(j0, j1, j2, j1, j3, j2);
  };
  for (let s = 0; s <= spokes; s += 1) {
    const a = THREE.MathUtils.lerp(-1.08, 1.08, s / spokes);
    addRib(a, radius * (0.86 + 0.1 * Math.cos(a)), 0.028);
  }
  for (let r = 3; r <= rings - 1; r += 2) {
    const rad = (r / rings) * radius;
    for (let s = 0; s < spokes; s++) {
      const a0 = THREE.MathUtils.lerp(-1.08, 1.08, s / spokes);
      const a1 = THREE.MathUtils.lerp(-1.08, 1.08, (s + 1) / spokes);
      const p0 = new THREE.Vector3(Math.sin(a0) * rad, 0.08 + Math.cos(a0) * rad * 0.9, 0.03);
      const p1 = new THREE.Vector3(Math.sin(a1) * rad, 0.08 + Math.cos(a1) * rad * 0.9, 0.03);
      const i0 = pushVert(p0.x, p0.y, p0.z, 0, 0, 1.05, 0);
      const i1 = pushVert(p1.x, p1.y, p1.z, 1, 0, 1.05, 0);
      const i2 = pushVert(p0.x * 0.96, p0.y * 0.96, p0.z, 0, 1, 1.0, 0);
      const i3 = pushVert(p1.x * 0.96, p1.y * 0.96, p1.z, 1, 1, 1.0, 0);
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const stem = new THREE.CylinderGeometry(0.045, 0.07, 0.42, 6);
  stem.translate(0, -0.12, 0);
  const hold = new THREE.SphereGeometry(0.11, 7, 5);
  hold.scale(1.3, 0.55, 1.1);
  hold.translate(0, -0.32, 0);
  paintSolid(stem, 0.28, 0.16, 0.18);
  paintSolid(hold, 0.24, 0.14, 0.16);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const merged = mergeGeometries([geo, stem, hold], false);
  const out = merged ?? geo;
  if (!out.getAttribute("color")) {
    const count = out.getAttribute("position").count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = 0.42;
      cols[i * 3 + 1] = 0.28;
      cols[i * 3 + 2] = 0.3;
    }
    out.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  }
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

function paintSolid(geometry: THREE.BufferGeometry, r: number, g: number, b: number): void {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

export function makeBranchingCoral(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let state = seed >>> 0;
  const rnd = () => {
    state = Math.imul(state ^ (state >>> 15), 1 | state);
    state ^= state + Math.imul(state ^ (state >>> 7), 61 | state);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
  const addBranch = (x: number, y: number, z: number, len: number, rad: number, yaw: number, pitch: number, depth: number) => {
    const cyl = new THREE.CylinderGeometry(rad * 0.7, rad * 1.15, len, 7, 2);
    cyl.translate(0, len * 0.5, 0);
    cyl.rotateZ(pitch);
    cyl.rotateY(yaw);
    cyl.translate(x, y, z);
    const tip = depth === 0;
    paintSolid(cyl, tip ? 0.62 : 0.46, tip ? 0.32 : 0.24, tip ? 0.18 : 0.14);
    parts.push(cyl);
    if (depth <= 0) return;
    const tipX = x + Math.sin(yaw) * Math.sin(pitch) * len;
    const tipY = y + Math.cos(pitch) * len;
    const tipZ = z + Math.cos(yaw) * Math.sin(pitch) * len;
    const forks = depth > 1 ? 2 : 2;
    for (let i = 0; i < forks; i++) {
      addBranch(tipX, tipY, tipZ, len * (0.62 + rnd() * 0.12), rad * 0.68, yaw + (i === 0 ? -0.55 : 0.62) + rnd() * 0.2, pitch + 0.18 + rnd() * 0.25, depth - 1);
    }
  };
  addBranch(0, 0, 0, 0.62, 0.13, 0.2, 0.08, 3);
  addBranch(0.1, 0, 0.05, 0.5, 0.1, 2.2, 0.2, 2);
  addBranch(-0.08, 0, -0.06, 0.46, 0.095, -1.4, 0.16, 2);
  const merged = mergeGeometries(parts, false);
  parts.forEach((part) => part.dispose());
  const out = merged ?? parts[0]!;
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

export function makeLantern(low = false): { housing: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const cup = new THREE.CylinderGeometry(0.28, 0.38, 0.42, low ? 6 : 8, 1, true);
  cup.translate(0, 0.12, 0);
  const lip = new THREE.TorusGeometry(0.3, 0.05, low ? 4 : 5, low ? 6 : 10);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, 0.32, 0);
  const stem = new THREE.CylinderGeometry(0.06, 0.1, 0.85, low ? 5 : 6);
  stem.translate(0, -0.42, 0);
  const branchA = new THREE.CylinderGeometry(0.04, 0.06, 0.5, 5);
  branchA.rotateZ(0.7);
  branchA.translate(0.2, -0.16, 0.02);
  const branchB = new THREE.CylinderGeometry(0.035, 0.055, 0.44, 5);
  branchB.rotateZ(-0.85);
  branchB.translate(-0.18, -0.2, -0.04);
  const foot = new THREE.SphereGeometry(0.22, low ? 5 : 7, low ? 4 : 5);
  foot.scale(1.45, 0.42, 1.25);
  foot.translate(0, -0.84, 0);
  const housing = mergeGeometries(low ? [cup, lip, stem, foot] : [cup, lip, stem, branchA, branchB, foot], false)!;
  const glow = new THREE.SphereGeometry(low ? 0.16 : 0.18, low ? 5 : 7, low ? 4 : 5);
  glow.translate(0, 0.34, 0);
  return { housing, glow };
}

export function makeShellTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, "#f3e6cf");
  gradient.addColorStop(0.45, "#e4d0b0");
  gradient.addColorStop(1, "#d7c09a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 28; i++) {
    ctx.strokeStyle = i % 2 === 0 ? "rgba(168,132,92,0.28)" : "rgba(255,246,230,0.35)";
    ctx.lineWidth = 3 + (i % 3);
    ctx.beginPath();
    ctx.arc(256, 540, 40 + i * 16, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }
  for (let i = 0; i < 180; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 23421.631) % 1;
    ctx.fillStyle = "rgba(150,118,82,0.18)";
    ctx.fillRect(Math.abs(x) * 512, Math.abs(y) * 512, 2, 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}

export function buildShellArch(maps: LookMaps | null, light: THREE.Color, quality: "low" | "medium" | "high"): THREE.Group {
  const arch = new THREE.Group();
  if (quality === "low") {
    const shellMat = new THREE.MeshBasicMaterial({ map: maps?.shell ?? makeShellTexture(), color: 0xcbb892 });
    const shell = new THREE.Mesh(new THREE.TorusGeometry(4.15, 1.05, 5, 12, Math.PI), shellMat);
    shell.rotation.z = Math.PI;
    shell.position.y = 0.35;
    arch.add(shell);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.3, 4.2, 7), shellMat);
      pillar.position.set(side * 4.15, 1.8, 0);
      arch.add(pillar);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1.3, 6, 4), shellMat);
      foot.scale.set(1.25, 0.34, 1.05);
      foot.position.set(side * 4.15, 0.08, 0);
      arch.add(foot);
    }
    const keystone = new THREE.Mesh(new THREE.SphereGeometry(1.2, 7, 5), shellMat);
    keystone.scale.set(1.45, 0.52, 0.85);
    keystone.position.set(0, 4.45, 0.1);
    arch.add(keystone);
    return arch;
  }
  const shellMap = makeShellTexture();
  const shellMat = new THREE.MeshStandardMaterial({
    map: shellMap,
    normalMap: maps?.shellNor ?? null,
    color: 0xc4ae88,
    roughness: 0.52,
    metalness: 0.05,
    emissive: 0x3a2818,
    emissiveIntensity: 0.05,
  });
  const ribMat = new THREE.MeshStandardMaterial({ color: 0xa67c58, roughness: 0.58, metalness: 0.03 });
  const coralMat = new THREE.MeshLambertMaterial({ color: 0x8a4634, emissive: 0x2a120c, emissiveIntensity: 0.08 });
  const plumMat = new THREE.MeshLambertMaterial({ color: 0x6a3a48, emissive: 0x241018, emissiveIntensity: 0.06 });

  const shell = new THREE.Mesh(new THREE.TorusGeometry(4.15, 1.15, 14, 32, Math.PI), shellMat);
  shell.rotation.z = Math.PI;
  shell.position.y = 0.35;
  arch.add(shell);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.16, 6, 24, Math.PI), ribMat);
  lip.rotation.z = Math.PI;
  lip.position.y = 0.35;
  arch.add(lip);

  const inner = new THREE.Mesh(
    new THREE.TorusGeometry(3.05, 0.07, 6, 22, Math.PI),
    new THREE.MeshBasicMaterial({ color: light }),
  );
  inner.rotation.z = Math.PI;
  inner.position.set(0, 0.35, 0.55);
  arch.add(inner);

  const ridges = 9;
  for (let i = 0; i < ridges; i++) {
    const ang = Math.PI * (i / (ridges - 1));
    const rib = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.11, 5, 10, 0.42), ribMat);
    rib.rotation.y = Math.PI / 2;
    rib.rotation.z = Math.PI - ang;
    rib.position.set(Math.cos(ang) * 4.15, 0.35 + Math.sin(ang) * 4.15, 0);
    arch.add(rib);
  }

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.35, 4.3, 12), shellMat);
    pillar.position.set(side * 4.15, 1.85, 0);
    arch.add(pillar);
    const bands = 4;
    for (let ring = 0; ring < bands; ring++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.08 - ring * 0.04, 0.08, 5, 10), ribMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(side * 4.15, 0.6 + ring * 0.9, 0);
      arch.add(band);
    }
    const foot = new THREE.Mesh(new THREE.SphereGeometry(1.45, 8, 6), shellMat);
    foot.scale.set(1.3, 0.36, 1.1);
    foot.position.set(side * 4.15, 0.1, 0);
    arch.add(foot);
    const growth = new THREE.Mesh(new THREE.SphereGeometry(0.55, 7, 5), coralMat);
    growth.scale.set(1.2, 0.75, 0.9);
    growth.position.set(side * 3.35, 3.45, 0.55);
    arch.add(growth);
    const fan = new THREE.Mesh(new THREE.SphereGeometry(0.42, 7, 5), plumMat);
    fan.scale.set(0.35, 1.15, 0.9);
    fan.position.set(side * 4.55, 2.4, 0.35);
    arch.add(fan);
  }

  const keystone = new THREE.Mesh(new THREE.SphereGeometry(1.35, 10, 8), shellMat);
  keystone.scale.set(1.55, 0.58, 0.9);
  keystone.position.set(0, 4.55, 0.12);
  arch.add(keystone);
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.35, 7), shellMat);
  crest.position.set(0, 5.45, 0.05);
  arch.add(crest);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.48, 7, 5), coralMat);
  crown.scale.set(1.3, 0.7, 0.8);
  crown.position.set(0.15, 4.95, 0.45);
  arch.add(crown);
  return arch;
}

export function buildBuoyStationMesh(
  quality: "low" | "medium" | "high",
  surfaceY: number,
  maps: LookMaps | null,
): THREE.Group {
  const group = new THREE.Group();
  const hullMat =
    quality === "low"
      ? new THREE.MeshLambertMaterial({ color: 0x4e534c })
      : new THREE.MeshStandardMaterial({
          color: 0x3e4540,
          roughness: 0.42,
          metalness: 0.55,
          normalMap: quality === "high" ? maps?.rockNor ?? null : null,
        });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x23292c });
  const trimMat = new THREE.MeshLambertMaterial({ color: 0x8d8474 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x6ee7f2 });
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  const bayMat = new THREE.MeshLambertMaterial({
    color: 0x0c1c22,
    emissive: 0x1a6a74,
    emissiveIntensity: 0.85,
    side: THREE.DoubleSide,
  });

  const buoy = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.38, 1.7, quality === "low" ? 10 : 14), new THREE.MeshLambertMaterial({ color: 0x8f3a2c }));
  buoy.position.y = surfaceY + 0.55;
  group.add(buoy);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 0.26, 14), new THREE.MeshLambertMaterial({ color: 0xd8d2c4 }));
  band.position.y = surfaceY + 0.55;
  group.add(band);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.62, 10), new THREE.MeshLambertMaterial({ color: 0x8f3a2c }));
  cap.position.y = surfaceY + 1.68;
  group.add(cap);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.045, 5, 14), trimMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = surfaceY + 1.28;
  group.add(rail);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.45, 6), darkMat);
  mast.position.y = surfaceY + 2.5;
  group.add(mast);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), warmMat);
  lamp.position.y = surfaceY + 3.28;
  group.add(lamp);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.08, 6, 14), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = surfaceY - 0.15;
  group.add(collar);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.4;
    const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 5), trimMat);
    stay.position.set(Math.cos(ang) * 0.85, surfaceY + 1.55, Math.sin(ang) * 0.85);
    stay.rotation.z = Math.cos(ang) * 0.45;
    stay.rotation.x = -Math.sin(ang) * 0.45;
    group.add(stay);
  }

  const hangY = surfaceY - 7.35;
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.45, 2.15, quality === "low" ? 10 : 12), hullMat);
  hull.position.y = hangY;
  group.add(hull);
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.85, 0.85, quality === "low" ? 10 : 12), hullMat);
  upper.position.y = hangY + 1.4;
  group.add(upper);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.85, 3.85, 0.18, quality === "low" ? 10 : 14), trimMat);
  deck.position.y = hangY + 1.9;
  group.add(deck);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(3.75, 0.06, 6, 22), glowMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = hangY + 2.02;
  group.add(rim);
  for (const y of [hangY - 0.62, hangY + 0.48]) {
    const panel = new THREE.Mesh(new THREE.TorusGeometry(3.28, 0.055, 5, 16), trimMat);
    panel.rotation.x = Math.PI / 2;
    panel.position.y = y;
    group.add(panel);
  }

  const keel = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 2.15, 1.05, 10), hullMat);
  keel.position.y = hangY - 1.5;
  group.add(keel);

  const well = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.5, 1.15, 12, 1, true), bayMat);
  well.position.y = hangY - 2.0;
  group.add(well);
  const bayRing = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.09, 6, 16), glowMat);
  bayRing.rotation.x = Math.PI / 2;
  bayRing.position.y = hangY - 2.55;
  group.add(bayRing);

  const mouth = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 1.7, 12, 1, true), bayMat);
  mouth.rotation.x = Math.PI / 2;
  mouth.position.set(0, hangY - 0.05, 2.85);
  group.add(mouth);
  const mouthRing = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.11, 6, 16), glowMat);
  mouthRing.position.set(0, hangY - 0.05, 3.65);
  group.add(mouthRing);
  const bayFloor = new THREE.Mesh(new THREE.CircleGeometry(1.15, 12), bayMat);
  bayFloor.position.set(0, hangY - 0.05, 2.05);
  group.add(bayFloor);
  if (quality !== "low") {
    const bayLight = new THREE.PointLight(0x7af6ff, 1.8, 16, 2);
    bayLight.position.set(0, hangY - 0.05, 3.1);
    group.add(bayLight);
  }

  const windowMat = new THREE.MeshBasicMaterial({ color: 0x8eefe8 });
  const windows = quality === "low" ? 5 : 8;
  for (let i = 0; i < windows; i++) {
    const ang = (i / windows) * Math.PI * 2 + 0.4;
    if (Math.sin(ang) > 0.72) continue;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.07), windowMat);
    win.position.set(Math.cos(ang) * 3.2, hangY + 0.28, Math.sin(ang) * 3.2);
    win.lookAt(0, win.position.y, 0);
    group.add(win);
  }

  const fins = quality === "low" ? 4 : 6;
  for (let i = 0; i < fins; i++) {
    const ang = (i / fins) * Math.PI * 2;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.35, 0.85), darkMat);
    fin.position.set(Math.cos(ang) * 3.35, hangY - 0.15, Math.sin(ang) * 3.35);
    fin.lookAt(0, fin.position.y, 0);
    group.add(fin);
  }

  if (quality !== "low") {
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.25;
      const greeble = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.55), darkMat);
      greeble.position.set(Math.cos(ang) * 2.55, hangY + 1.22, Math.sin(ang) * 2.55);
      greeble.lookAt(0, greeble.position.y, 0);
      group.add(greeble);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.05, 5), trimMat);
      pipe.position.set(Math.cos(ang + 0.3) * 1.95, hangY + 2.35, Math.sin(ang + 0.3) * 1.95);
      group.add(pipe);
    }
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 1.2, 8), hullMat);
      pod.rotation.z = Math.PI / 2;
      pod.position.set(side * 3.55, hangY - 0.75, -0.35);
      group.add(pod);
      const podRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 5, 10), glowMat);
      podRing.rotation.y = Math.PI / 2;
      podRing.position.set(side * 4.15, hangY - 0.75, -0.35);
      group.add(podRing);
    }
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.45, 5), darkMat);
    antenna.position.set(1.15, hangY + 2.75, -0.65);
    group.add(antenna);
  }

  const chainCount = quality === "low" ? 8 : 11;
  const chainGeo = new THREE.TorusGeometry(0.2, 0.07, 5, 8);
  const chainMat = new THREE.MeshLambertMaterial({ color: 0x8a8278 });
  const chains = new THREE.InstancedMesh(chainGeo, chainMat, chainCount * 4);
  const dummy = new THREE.Object3D();
  let idx = 0;
  const top = surfaceY - 0.25;
  const bottom = hangY + 2.0;
  for (let c = 0; c < 4; c++) {
    const ang = (c / 4) * Math.PI * 2 + 0.35;
    const radius = 1.25;
    for (let i = 0; i < chainCount; i++) {
      const t = i / Math.max(1, chainCount - 1);
      dummy.position.set(Math.cos(ang) * radius, THREE.MathUtils.lerp(top, bottom, t), Math.sin(ang) * radius);
      dummy.rotation.set(i % 2 === 0 ? Math.PI / 2 : 0.2, ang, i % 2 === 0 ? 0 : Math.PI / 2);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chains.setMatrixAt(idx++, dummy.matrix);
    }
  }
  group.add(chains);

  const cableMat = new THREE.MeshLambertMaterial({ color: 0x5c564e });
  for (let c = 0; c < 4; c++) {
    const ang = (c / 4) * Math.PI * 2 + 0.1;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, top - bottom, 5), cableMat);
    cable.position.set(Math.cos(ang) * 1.85, (top + bottom) / 2, Math.sin(ang) * 1.85);
    group.add(cable);
  }
  return group;
}

export function muteCoralColor(color: THREE.Color, key: string): THREE.Color {
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  if (key.includes("kelp") || key.includes("seagrass")) {
    color.setHSL(0.26, 0.38, 0.34);
    return color;
  }
  if (key.includes("fan")) {
    color.setHSL(0.96, 0.3, 0.36);
    return color;
  }
  if (key.includes("brain") || key.includes("boulder_coral")) {
    color.setHSL(0.045, 0.32, 0.4);
    return color;
  }
  if (key.includes("staghorn") || key.includes("elkhorn") || key.includes("finger") || key.includes("fire")) {
    color.setHSL(0.06, 0.44, 0.38);
    return color;
  }
  if (key.includes("tube") || key.includes("pillar")) {
    color.setHSL(0.05, 0.38, 0.3);
    return color;
  }
  if (hsl.h > 0.78 || hsl.h < 0.05) {
    color.setHSL(0.96, 0.28, 0.32);
  } else if (hsl.h < 0.12) {
    color.setHSL(0.055, 0.4, 0.34);
  } else if (hsl.s > 0.45) {
    color.setHSL(hsl.h, 0.28, 0.34);
  } else {
    color.offsetHSL(0.01, -0.12, -0.06);
  }
  return color;
}
