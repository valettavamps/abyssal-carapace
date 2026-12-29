import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const CAUSTIC_GLSL = `
float abyssalCaustic(vec2 p, float t) {
  vec2 i = p;
  float c = 0.0;
  float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float t2 = t * (0.55 + float(n) * 0.12);
    i = p + vec2(cos(t2 - i.x) + sin(t2 + i.y), sin(t2 - i.y) + cos(t2 + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + t2) / inten), p.y / (cos(i.y + t2) / inten)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.35);
  return clamp(pow(abs(c), 7.0), 0.0, 1.0);
}
`;

export interface CausticUniforms {
  uTime: { value: number };
  uCausticStrength: { value: number };
}

export function createCausticUniforms(): CausticUniforms {
  return {
    uTime: { value: 0 },
    uCausticStrength: { value: 0.35 },
  };
}

export function makeSoftSprite(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(210,245,255,0.7)");
  gradient.addColorStop(1, "rgba(180,230,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function makeSandTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = hash(x, y);
      const n2 = hash(x * 3 + 11, y * 5 + 7);
      const i = (y * 256 + x) * 4;
      image.data[i] = 42 + n * 28 + n2 * 10;
      image.data[i + 1] = 58 + n * 22 + n2 * 8;
      image.data[i + 2] = 52 + n * 16;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(18, 18);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function applyShellCaustics(material: THREE.Material, uniforms: CausticUniforms): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCausticStrength = uniforms.uCausticStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         varying vec3 vCausticWorld;
         varying vec3 vCausticNormal;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vCausticWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vCausticNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime;
         uniform float uCausticStrength;
         varying vec3 vCausticWorld;
         varying vec3 vCausticNormal;
         ${CAUSTIC_GLSL}`,
      )
      .replace(
        "#include <dithering_fragment>",
        `float facing = clamp(vCausticNormal.y * 0.65 + 0.35, 0.0, 1.0);
         float caustic = abyssalCaustic(vCausticWorld.xz * 0.42, uTime);
         gl_FragColor.rgb += vec3(0.18, 0.5, 0.62) * smoothstep(0.55, 0.95, caustic) * uCausticStrength * facing * 0.18;
         #include <dithering_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "abyssal-shell-caustic";
  material.needsUpdate = true;
}

export function buildCausticSeabed(uniforms: CausticUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uOpacity: { value: 0.38 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorld;
      ${CAUSTIC_GLSL}
      void main() {
        float dist = length(vWorld.xz);
        float fade = smoothstep(46.0, 8.0, dist);
        float c = abyssalCaustic(vWorld.xz * 0.55, uTime);
        float c2 = abyssalCaustic(vWorld.xz * 0.82 + 8.0, uTime * 0.82);
        float light = smoothstep(0.35, 0.85, max(c, c2 * 0.8));
        gl_FragColor = vec4(vec3(0.55, 0.92, 1.0) * light, light * uOpacity * fade);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(48, 72), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.05;
  mesh.renderOrder = 1;
  return mesh;
}

export function buildGodRay(index: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.055 },
      uSeed: { value: index * 1.7 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
        float vertical = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
        float shimmer = 0.75 + 0.25 * sin(uTime * 0.7 + uSeed + vUv.y * 6.0);
        float alpha = edge * vertical * uOpacity * shimmer;
        gl_FragColor = vec4(0.55, 0.82, 0.98, alpha);
      }
    `,
  });
  const ray = new THREE.Mesh(new THREE.PlaneGeometry(2.4 + (index % 3) * 0.4, 22), material);
  ray.position.set(-12 + index * 4.4, 11.4, -4 + (index % 3) * 2.2);
  ray.rotation.z = -0.22 + index * 0.025;
  ray.rotation.y = 0.35;
  return ray;
}

export function buildReef(): THREE.Group {
  const reef = new THREE.Group();
  const buckets = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x5c5848 });
  const sandRock = new THREE.MeshLambertMaterial({ color: 0x6a624c });
  const coralMats = [
    new THREE.MeshLambertMaterial({ color: 0xb85a32, emissive: 0x3a1408, emissiveIntensity: 0.18 }),
    new THREE.MeshLambertMaterial({ color: 0x8a3d62, emissive: 0x2a1020, emissiveIntensity: 0.2 }),
    new THREE.MeshLambertMaterial({ color: 0xc46a48, emissive: 0x40180c, emissiveIntensity: 0.16 }),
    new THREE.MeshLambertMaterial({ color: 0x2f8f86, emissive: 0x0c3a38, emissiveIntensity: 0.22 }),
  ];
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x5cefff });

  const placements: Array<[number, number, number]> = [
    [7.2, -3.6, 2.3],
    [11.6, -1.4, 1.9],
    [5.4, -7.6, 2.5],
    [-8.4, -6.8, 1.8],
    [14.2, -6.6, 1.6],
    [-10.8, 3.8, 1.7],
    [2.8, 13.2, 1.5],
    [15.0, 2.8, 1.9],
    [-3.2, -11.2, 1.5],
    [8.8, 7.6, 1.45],
  ];

  const push = (key: string, material: THREE.Material, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) => {
    const geo = geometry.clone();
    geo.applyMatrix4(matrix);
    const bucket = buckets.get(key) ?? { material, geos: [] };
    bucket.geos.push(geo);
    buckets.set(key, bucket);
  };

  placements.forEach(([x, z, scale], i) => {
    const cluster = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      new THREE.Quaternion(),
      new THREE.Vector3(scale, scale, scale),
    );
    const rockGeo = new THREE.IcosahedronGeometry(1.15, 0);
    const rockMatrix = cluster.clone().multiply(
      new THREE.Matrix4().compose(new THREE.Vector3(0, 0.18, 0), new THREE.Quaternion(), new THREE.Vector3(1.5, 0.42, 1.25)),
    );
    push(i % 2 === 0 ? "rock" : "sand", i % 2 === 0 ? rockMat : sandRock, rockGeo, rockMatrix);
    const branches = 4 + (i % 3);
    for (let b = 0; b < branches; b++) {
      const matIndex = (i + b) % coralMats.length;
      addBranch(push, `coral-${matIndex}`, coralMats[matIndex]!, cluster, (b / branches) * Math.PI * 2, 1.05 + (b % 3) * 0.22, 0);
    }
    if (i % 2 === 0) {
      const fan = new THREE.CircleGeometry(0.7, 10);
      const fanMatrix = cluster.clone().multiply(
        new THREE.Matrix4().compose(
          new THREE.Vector3(0.4, 1.05, 0.12),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.6, 0)),
          new THREE.Vector3(1, 1, 1),
        ),
      );
      push(`coral-${(i + 1) % coralMats.length}`, coralMats[(i + 1) % coralMats.length]!, fan, fanMatrix);
    }
    const sparkMatrix = cluster.clone().multiply(new THREE.Matrix4().makeTranslation(0.12, 0.95, 0.08));
    push("glow", glowMat, new THREE.SphereGeometry(0.08, 8, 6), sparkMatrix);
  });

  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    reef.add(mesh);
    bucket.geos.forEach((geo) => geo.dispose());
  }
  return reef;
}

function addBranch(
  push: (key: string, material: THREE.Material, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) => void,
  key: string,
  material: THREE.Material,
  cluster: THREE.Matrix4,
  angle: number,
  height: number,
  depth: number,
): void {
  const radius = 0.09 - depth * 0.02;
  const geometry = new THREE.CylinderGeometry(radius * 0.7, radius * 1.2, height, 6);
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(Math.cos(angle) * (0.22 + depth * 0.1), 0.32 + height * 0.45, Math.sin(angle) * (0.22 + depth * 0.1)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(angle) * 0.28, 0, Math.cos(angle) * 0.35)),
    new THREE.Vector3(1, 1, 1),
  );
  push(key, material, geometry, cluster.clone().multiply(local));
  if (depth < 1) {
    addBranch(push, key, material, cluster, angle + 0.55, height * 0.62, depth + 1);
    addBranch(push, key, material, cluster, angle - 0.48, height * 0.55, depth + 1);
  }
}
