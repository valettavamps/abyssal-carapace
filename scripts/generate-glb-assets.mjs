#!/usr/bin/env node
/**
 * Reproducible Gate 1 .glb generator.
 * Builds binary glTF 2.0 meshes locally — no Replicate, no network, no secrets.
 * Swap in sculpted .glb files later by replacing files under client/public/models/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "client", "public", "models");

console.error(
  "Sculpted Gate 1 GLBs are committed under client/public/models/. Refusing to overwrite them with placeholder meshes.",
);
process.exit(1);

const JADE = [0.28, 0.55, 0.44, 1];
const JADE_DARK = [0.16, 0.34, 0.3, 1];
const SHELL = [0.28, 0.3, 0.32, 1];
const BRONZE = [0.72, 0.48, 0.22, 1];
const GUNMETAL = [0.32, 0.35, 0.38, 1];
const TITANIUM = [0.68, 0.72, 0.76, 1];
const AMBER = [1.0, 0.68, 0.22, 1];
const CYAN = [0.28, 0.92, 1.0, 1];
const CORAL = [0.92, 0.42, 0.24, 1];
const NACRE = [0.48, 0.7, 0.76, 1];

function ident() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

function translate(x, y, z) {
  const m = ident();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function scale(x, y, z) {
  const m = ident();
  m[0] = x;
  m[5] = y;
  m[10] = z;
  return m;
}

function rotX(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}
function rotY(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
function rotZ(a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function xform(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function xformDir(m, x, y, z) {
  const nx = m[0] * x + m[4] * y + m[8] * z;
  const ny = m[1] * x + m[5] * y + m[9] * z;
  const nz = m[2] * x + m[6] * y + m[10] * z;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

class Mesh {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.indices = [];
  }
  vertex(p, n) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    return this.positions.length / 3 - 1;
  }
  tri(a, b, c) {
    this.indices.push(a, b, c);
  }
  transform(m) {
    for (let i = 0; i < this.positions.length; i += 3) {
      const p = xform(m, this.positions[i], this.positions[i + 1], this.positions[i + 2]);
      this.positions[i] = p[0];
      this.positions[i + 1] = p[1];
      this.positions[i + 2] = p[2];
      const n = xformDir(m, this.normals[i], this.normals[i + 1], this.normals[i + 2]);
      this.normals[i] = n[0];
      this.normals[i + 1] = n[1];
      this.normals[i + 2] = n[2];
    }
    return this;
  }
}

function sphere(rx, ry, rz, w = 18, h = 12) {
  const mesh = new Mesh();
  for (let y = 0; y <= h; y++) {
    const v = y / h;
    const phi = v * Math.PI;
    for (let x = 0; x <= w; x++) {
      const u = x / w;
      const theta = u * Math.PI * 2;
      const px = Math.sin(phi) * Math.cos(theta);
      const py = Math.cos(phi);
      const pz = Math.sin(phi) * Math.sin(theta);
      mesh.vertex([px * rx, py * ry, pz * rz], [
        px / Math.max(rx, 0.001),
        py / Math.max(ry, 0.001),
        pz / Math.max(rz, 0.001),
      ].map((n, i, arr) => {
        const len = Math.hypot(arr[0], arr[1], arr[2]) || 1;
        return n / len;
      }));
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = y * (w + 1) + x;
      const b = a + w + 1;
      mesh.tri(a, b, a + 1);
      mesh.tri(a + 1, b, b + 1);
    }
  }
  return mesh;
}

function cylinder(rTop, rBot, height, seg = 16, caps = true) {
  const mesh = new Mesh();
  const half = height / 2;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    mesh.vertex([c * rBot, -half, s * rBot], [c, 0, s]);
    mesh.vertex([c * rTop, half, s * rTop], [c, 0, s]);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2;
    mesh.tri(a, a + 1, a + 2);
    mesh.tri(a + 1, a + 3, a + 2);
  }
  if (caps) {
    const topC = mesh.vertex([0, half, 0], [0, 1, 0]);
    const botC = mesh.vertex([0, -half, 0], [0, -1, 0]);
    const topStart = mesh.positions.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      mesh.vertex([Math.cos(t) * rTop, half, Math.sin(t) * rTop], [0, 1, 0]);
    }
    const botStart = mesh.positions.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      mesh.vertex([Math.cos(t) * rBot, -half, Math.sin(t) * rBot], [0, -1, 0]);
    }
    for (let i = 0; i < seg; i++) {
      mesh.tri(topC, topStart + i, topStart + i + 1);
      mesh.tri(botC, botStart + i + 1, botStart + i);
    }
  }
  return mesh;
}

function cone(radius, height, seg = 16) {
  return cylinder(0.001, radius, height, seg, true);
}

function box(sx, sy, sz) {
  const mesh = new Mesh();
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
  ];
  for (const f of faces) {
    const i = mesh.vertex(f.v[0], f.n);
    mesh.vertex(f.v[1], f.n);
    mesh.vertex(f.v[2], f.n);
    mesh.vertex(f.v[3], f.n);
    mesh.tri(i, i + 1, i + 2);
    mesh.tri(i, i + 2, i + 3);
  }
  return mesh;
}

function torus(radius, tube, radSeg = 18, tubSeg = 10) {
  const mesh = new Mesh();
  for (let i = 0; i <= radSeg; i++) {
    const u = (i / radSeg) * Math.PI * 2;
    for (let j = 0; j <= tubSeg; j++) {
      const v = (j / tubSeg) * Math.PI * 2;
      const cx = Math.cos(u) * radius;
      const cz = Math.sin(u) * radius;
      const px = (radius + tube * Math.cos(v)) * Math.cos(u);
      const py = tube * Math.sin(v);
      const pz = (radius + tube * Math.cos(v)) * Math.sin(u);
      const nx = px - cx;
      const ny = py;
      const nz = pz - cz;
      const len = Math.hypot(nx, ny, nz) || 1;
      mesh.vertex([px, py, pz], [nx / len, ny / len, nz / len]);
    }
  }
  for (let i = 0; i < radSeg; i++) {
    for (let j = 0; j < tubSeg; j++) {
      const a = i * (tubSeg + 1) + j;
      const b = a + tubSeg + 1;
      mesh.tri(a, b, a + 1);
      mesh.tri(a + 1, b, b + 1);
    }
  }
  return mesh;
}

function place(mesh, ...mats) {
  let m = ident();
  for (const part of mats) m = mul(m, part);
  return mesh.transform(m);
}

class Model {
  constructor(name) {
    this.name = name;
    this.parts = [];
    this.nodes = [];
  }
  add(mesh, material, nodeName = null) {
    this.parts.push({ mesh, material, nodeName });
    return this;
  }
  empty(name, translation) {
    this.nodes.push({ name, translation });
    return this;
  }
}

function mat(name, color, opts = {}) {
  return {
    name,
    color,
    metallic: opts.metallic ?? 0.35,
    roughness: opts.roughness ?? 0.48,
    emissive: opts.emissive ?? [0, 0, 0],
  };
}

function turtleCarrier() {
  const m = new Model("turtle_carrier");
  const jade = mat("jade", JADE, { metallic: 0.22, roughness: 0.46 });
  const dark = mat("jade_dark", JADE_DARK, { metallic: 0.18, roughness: 0.52 });
  const bronze = mat("bronze", BRONZE, { metallic: 0.72, roughness: 0.38 });
  const titanium = mat("titanium", TITANIUM, { metallic: 0.8, roughness: 0.32 });
  const amber = mat("amber_bay", AMBER, { metallic: 0.2, roughness: 0.35, emissive: [0.85, 0.4, 0.05] });
  const cyan = mat("cyan_trim", CYAN, { metallic: 0.15, roughness: 0.3, emissive: [0.05, 0.55, 0.7] });

  m.add(place(sphere(1.55, 0.62, 2.15, 22, 14), translate(0, 0.15, 0)), dark);
  m.add(place(sphere(1.95, 1.05, 2.45, 24, 16), translate(0, 0.78, -0.05)), jade);
  m.add(place(sphere(1.62, 0.18, 2.05, 20, 8), translate(0, 1.52, -0.05)), bronze);
  m.add(place(sphere(0.48, 0.34, 0.78, 14, 10), translate(0, 0.32, 2.35)), jade);
  m.add(place(sphere(0.12, 0.1, 0.12, 10, 8), translate(-0.18, 0.42, 2.92)), cyan);
  m.add(place(sphere(0.12, 0.1, 0.12, 10, 8), translate(0.18, 0.42, 2.92)), cyan);
  m.add(place(sphere(1.45, 0.14, 0.62, 14, 8), translate(-2.15, 0.08, 0.95), rotZ(0.45), rotY(0.45)), jade);
  m.add(place(sphere(1.45, 0.14, 0.62, 14, 8), translate(2.15, 0.08, 0.95), rotZ(-0.45), rotY(-0.45)), jade);
  m.add(place(sphere(1.15, 0.12, 0.52, 14, 8), translate(-1.95, 0.04, -1.25), rotZ(0.3), rotY(-0.4)), jade);
  m.add(place(sphere(1.15, 0.12, 0.52, 14, 8), translate(1.95, 0.04, -1.25), rotZ(-0.3), rotY(0.4)), jade);
  m.add(place(box(0.18, 0.08, 0.7), translate(-0.55, 0.55, -2.25), rotX(0.4)), titanium);
  m.add(place(box(0.18, 0.08, 0.7), translate(0.55, 0.55, -2.25), rotX(0.4)), titanium);

  const bays = [
    [-0.95, 1.18, 0.55],
    [0.95, 1.18, 0.55],
    [-0.95, 1.18, -0.7],
    [0.95, 1.18, -0.7],
  ];
  bays.forEach((p, i) => {
    m.add(place(box(0.82, 0.26, 0.7), translate(p[0], p[1] + 0.18, p[2])), bronze);
    m.add(place(box(0.58, 0.1, 0.46), translate(p[0], p[1] + 0.32, p[2])), amber);
    m.add(place(cylinder(0.08, 0.08, 0.18, 10), translate(p[0] - 0.28, p[1] + 0.16, p[2] - 0.22)), titanium);
    m.add(place(cylinder(0.08, 0.08, 0.18, 10), translate(p[0] + 0.28, p[1] + 0.16, p[2] - 0.22)), titanium);
    m.empty(`bay_hardpoint_${i}`, [p[0], p[1] + 0.55, p[2]]);
  });
  m.add(place(torus(1.62, 0.045, 28, 8), translate(0, 0.95, -0.05), rotX(Math.PI / 2)), cyan);
  return m;
}

function droneMiner() {
  const m = new Model("drone_miner");
  const shell = mat("snail_shell", [0.28, 0.22, 0.16, 1], { metallic: 0.3, roughness: 0.5 });
  const bronze = mat("bronze", BRONZE, { metallic: 0.7, roughness: 0.36 });
  const amber = mat("laser", AMBER, { metallic: 0.1, roughness: 0.25, emissive: [1, 0.45, 0.05] });
  const hopper = mat("hopper", CORAL, { metallic: 0.2, roughness: 0.55, emissive: [0.25, 0.06, 0.02] });
  const glass = mat("dome", [0.45, 0.7, 0.75, 1], { metallic: 0.05, roughness: 0.12, emissive: [0.05, 0.12, 0.14] });
  const gun = mat("gunmetal", GUNMETAL, { metallic: 0.75, roughness: 0.34 });

  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const r = 0.55 * (1 - t * 0.72);
    const ang = t * Math.PI * 2.4;
    m.add(
      place(sphere(r, r * 0.85, r, 14, 10), translate(Math.cos(ang) * 0.12, 0.15 + t * 0.08, Math.sin(ang) * 0.12 - t * 0.05)),
      shell,
    );
  }
  m.add(place(sphere(0.28, 0.22, 0.32, 12, 10), translate(0, 0.02, 0.55)), glass);
  m.add(place(cylinder(0.05, 0.07, 0.55, 10), translate(-0.16, -0.02, 0.85), rotX(Math.PI / 2)), gun);
  m.add(place(cylinder(0.05, 0.07, 0.55, 10), translate(0.16, -0.02, 0.85), rotX(Math.PI / 2)), gun);
  m.add(place(cone(0.06, 0.18, 10), translate(-0.16, -0.02, 1.18), rotX(-Math.PI / 2)), amber);
  m.add(place(cone(0.06, 0.18, 10), translate(0.16, -0.02, 1.18), rotX(-Math.PI / 2)), amber);
  m.add(place(box(0.22, 0.18, 0.28), translate(-0.48, 0.05, 0.05)), hopper);
  m.add(place(box(0.22, 0.18, 0.28), translate(0.48, 0.05, 0.05)), hopper);
  m.add(place(box(0.08, 0.06, 0.28), translate(-0.28, -0.18, 0.62), rotZ(0.4)), bronze);
  m.add(place(box(0.08, 0.06, 0.28), translate(0.28, -0.18, 0.62), rotZ(-0.4)), bronze);
  m.add(place(box(0.16, 0.05, 0.08), translate(-0.34, -0.22, 0.78)), bronze);
  m.add(place(box(0.16, 0.05, 0.08), translate(0.34, -0.22, 0.78)), bronze);
  return m;
}

function droneMissile() {
  const m = new Model("drone_missile");
  const shell = mat("auger", [0.2, 0.18, 0.16, 1], { metallic: 0.4, roughness: 0.42 });
  const bronze = mat("bronze", BRONZE, { metallic: 0.74, roughness: 0.34 });
  const cyan = mat("torpedo", CYAN, { metallic: 0.2, roughness: 0.28, emissive: [0.05, 0.55, 0.7] });
  const titanium = mat("titanium", TITANIUM, { metallic: 0.82, roughness: 0.3 });

  m.add(place(cone(0.38, 1.7, 18), translate(0, 0, 0.15), rotX(-Math.PI / 2)), shell);
  for (let i = 0; i < 5; i++) {
    m.add(place(torus(0.34 - i * 0.045, 0.035, 16, 8), translate(0, 0, 0.55 - i * 0.28), rotX(Math.PI / 2)), bronze);
  }
  m.add(place(cylinder(0.07, 0.09, 0.7, 12), translate(-0.16, -0.28, 0.05), rotX(Math.PI / 2)), titanium);
  m.add(place(cylinder(0.07, 0.09, 0.7, 12), translate(0.16, -0.28, 0.05), rotX(Math.PI / 2)), titanium);
  m.add(place(cone(0.08, 0.16, 10), translate(-0.16, -0.28, 0.46), rotX(-Math.PI / 2)), cyan);
  m.add(place(cone(0.08, 0.16, 10), translate(0.16, -0.28, 0.46), rotX(-Math.PI / 2)), cyan);
  m.add(place(cylinder(0.1, 0.14, 0.28, 12), translate(-0.18, 0.02, -0.85), rotX(Math.PI / 2)), bronze);
  m.add(place(cylinder(0.1, 0.14, 0.28, 12), translate(0.18, 0.02, -0.85), rotX(Math.PI / 2)), bronze);
  m.add(place(sphere(0.08, 0.08, 0.08, 10, 8), translate(-0.18, 0.02, -1.02)), cyan);
  m.add(place(sphere(0.08, 0.08, 0.08, 10, 8), translate(0.18, 0.02, -1.02)), cyan);
  m.add(place(box(0.04, 0.28, 0.32), translate(0, 0.28, -0.7)), titanium);
  return m;
}

function droneEwar() {
  const m = new Model("drone_ewar");
  const shell = mat("nautilus", [0.18, 0.32, 0.4, 1], { metallic: 0.35, roughness: 0.4 });
  const vein = mat("vein", CYAN, { metallic: 0.1, roughness: 0.3, emissive: [0.04, 0.45, 0.55] });
  const brass = mat("brass", BRONZE, { metallic: 0.7, roughness: 0.36 });
  const fin = mat("fin", GUNMETAL, { metallic: 0.55, roughness: 0.4 });

  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const r = 0.18 + t * 0.42;
    const ang = t * Math.PI * 1.7;
    m.add(
      place(
        sphere(r, r * 0.72, r * 0.55, 14, 10),
        translate(Math.cos(ang) * t * 0.35, Math.sin(ang) * t * 0.12, -t * 0.08),
      ),
      i % 2 === 0 ? shell : vein,
    );
  }
  m.add(place(torus(0.42, 0.03, 20, 8), translate(0.05, 0.02, 0), rotY(0.4)), brass);
  m.add(place(torus(0.28, 0.025, 18, 8), translate(0.02, 0.04, 0.02), rotY(0.4)), brass);
  m.add(place(cylinder(0.015, 0.015, 0.55, 8), translate(-0.12, 0.42, 0.18), rotZ(0.3)), vein);
  m.add(place(cylinder(0.015, 0.015, 0.5, 8), translate(0.16, 0.4, 0.12), rotZ(-0.25)), vein);
  m.add(place(sphere(0.04, 0.04, 0.04, 8, 6), translate(-0.18, 0.68, 0.22)), vein);
  m.add(place(sphere(0.04, 0.04, 0.04, 8, 6), translate(0.22, 0.64, 0.16)), vein);
  m.add(place(box(0.06, 0.42, 0.55), translate(-0.55, 0, 0), rotZ(0.2)), fin);
  m.add(place(box(0.06, 0.42, 0.55), translate(0.55, 0, 0), rotZ(-0.2)), fin);
  m.add(place(box(0.02, 0.08, 0.4), translate(-0.55, 0.08, 0)), vein);
  m.add(place(box(0.02, 0.08, 0.4), translate(0.55, 0.08, 0)), vein);
  return m;
}

function droneScanner() {
  const m = new Model("drone_scanner");
  const shell = mat("scallop", NACRE, { metallic: 0.45, roughness: 0.32 });
  const ridge = mat("ridge", [0.22, 0.4, 0.48, 1], { metallic: 0.4, roughness: 0.38 });
  const cyan = mat("sensor", CYAN, { metallic: 0.12, roughness: 0.25, emissive: [0.04, 0.5, 0.55] });
  const bronze = mat("bronze", BRONZE, { metallic: 0.7, roughness: 0.35 });

  m.add(place(sphere(0.28, 0.16, 0.32, 14, 10), translate(0, 0, 0.05)), ridge);
  for (let i = 0; i < 8; i++) {
    const a = -0.9 + (i / 7) * 1.8;
    m.add(place(sphere(0.55, 0.05, 0.22, 12, 8), translate(Math.sin(a) * 0.15, 0.04, -0.15), rotY(a), rotX(-0.2)), shell);
  }
  m.add(place(cylinder(0.2, 0.22, 0.08, 16), translate(0, 0, 0.38), rotX(Math.PI / 2)), bronze);
  m.add(place(sphere(0.16, 0.16, 0.06, 14, 8), translate(0, 0, 0.44)), cyan);
  m.add(place(cylinder(0.012, 0.012, 0.55, 8), translate(-0.12, 0.02, 0.55), rotX(Math.PI / 2), rotZ(0.25)), cyan);
  m.add(place(cylinder(0.012, 0.012, 0.55, 8), translate(0.12, 0.02, 0.55), rotX(Math.PI / 2), rotZ(-0.25)), cyan);
  m.add(place(sphere(0.03, 0.03, 0.03, 8, 6), translate(-0.22, 0.04, 0.82)), cyan);
  m.add(place(sphere(0.03, 0.03, 0.03, 8, 6), translate(0.22, 0.04, 0.82)), cyan);
  return m;
}

function droneGuard() {
  const m = new Model("drone_guard");
  const jade = mat("clam", JADE, { metallic: 0.32, roughness: 0.48 });
  const dark = mat("barnacle", JADE_DARK, { metallic: 0.25, roughness: 0.58 });
  const bronze = mat("rib", BRONZE, { metallic: 0.72, roughness: 0.36 });
  const cyan = mat("shield", CYAN, { metallic: 0.1, roughness: 0.28, emissive: [0.05, 0.55, 0.65] });
  const amber = mat("amber", AMBER, { metallic: 0.1, roughness: 0.3, emissive: [0.7, 0.32, 0.04] });

  m.add(place(sphere(0.7, 0.28, 0.55, 18, 12), translate(0, 0.16, 0), rotX(-0.35)), jade);
  m.add(place(sphere(0.7, 0.28, 0.55, 18, 12), translate(0, -0.16, 0), rotX(0.35)), jade);
  for (let i = 0; i < 5; i++) {
    const z = -0.32 + i * 0.16;
    m.add(place(torus(0.52, 0.03, 16, 8), translate(0, 0.02, z), rotX(Math.PI / 2)), bronze);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    m.add(place(sphere(0.08, 0.06, 0.08, 8, 6), translate(Math.cos(a) * 0.55, 0.22, Math.sin(a) * 0.4)), dark);
  }
  m.add(place(torus(0.62, 0.035, 22, 8), translate(0, 0, 0.02), rotX(Math.PI / 2)), cyan);
  m.add(place(sphere(0.07, 0.07, 0.07, 8, 6), translate(0, 0.02, 0.52)), amber);
  m.add(place(cylinder(0.07, 0.09, 0.22, 10), translate(-0.18, 0, -0.52), rotX(Math.PI / 2)), bronze);
  m.add(place(cylinder(0.07, 0.09, 0.22, 10), translate(0.18, 0, -0.52), rotX(Math.PI / 2)), bronze);
  return m;
}

function cargoPod() {
  const m = new Model("module_cargo_pod");
  const jade = mat("panel", JADE_DARK, { metallic: 0.3, roughness: 0.5 });
  const bronze = mat("clamp", BRONZE, { metallic: 0.74, roughness: 0.34 });
  const titanium = mat("bulkhead", TITANIUM, { metallic: 0.82, roughness: 0.3 });
  const amber = mat("status", AMBER, { metallic: 0.1, roughness: 0.28, emissive: [0.85, 0.4, 0.05] });
  const glass = mat("ore_window", CORAL, { metallic: 0.05, roughness: 0.18, emissive: [0.28, 0.08, 0.03] });

  m.add(place(cylinder(0.42, 0.42, 1.45, 18), rotZ(Math.PI / 2)), jade);
  m.add(place(cylinder(0.48, 0.48, 0.12, 18), translate(-0.74, 0, 0), rotZ(Math.PI / 2)), titanium);
  m.add(place(cylinder(0.48, 0.48, 0.12, 18), translate(0.74, 0, 0), rotZ(Math.PI / 2)), titanium);
  for (const x of [-0.4, 0, 0.4]) {
    m.add(place(torus(0.44, 0.045, 16, 8), translate(x, 0, 0), rotZ(Math.PI / 2)), bronze);
  }
  m.add(place(box(0.3, 0.2, 0.05), translate(0, 0.36, 0.28)), glass);
  m.add(place(box(0.3, 0.2, 0.05), translate(0, 0.36, -0.28)), glass);
  m.add(place(box(0.24, 0.1, 0.24), translate(0, -0.5, 0)), bronze);
  m.add(place(box(0.1, 0.16, 0.1), translate(-0.26, -0.54, 0)), titanium);
  m.add(place(box(0.1, 0.16, 0.1), translate(0.26, -0.54, 0)), titanium);
  m.add(place(sphere(0.07, 0.07, 0.07, 8, 6), translate(-0.62, 0.28, 0.28)), amber);
  m.add(place(sphere(0.07, 0.07, 0.07, 8, 6), translate(0.62, 0.28, 0.28)), amber);
  m.add(place(sphere(0.07, 0.07, 0.07, 8, 6), translate(-0.62, 0.28, -0.28)), amber);
  m.add(place(sphere(0.07, 0.07, 0.07, 8, 6), translate(0.62, 0.28, -0.28)), amber);
  return m;
}

function pad4(n) {
  return (n + 3) & ~3;
}

function encodeGlb(model) {
  const materials = [];
  const matIndex = new Map();
  const meshes = [];
  const nodes = [];
  const accessors = [];
  const bufferViews = [];
  const chunks = [];
  let binLength = 0;

  function addBuffer(typed, target) {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const padded = pad4(bytes.length);
    const view = Buffer.alloc(padded);
    bytes.copy(view);
    const viewIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: bytes.length, target });
    chunks.push(view);
    binLength += padded;
    return viewIndex;
  }

  function accessorFor(view, componentType, count, type, min, max) {
    const acc = { bufferView: view, componentType, count, type };
    if (min) acc.min = min;
    if (max) acc.max = max;
    accessors.push(acc);
    return accessors.length - 1;
  }

  const sceneNodes = [];
  const merged = new Map();
  for (const part of model.parts) {
    const key = JSON.stringify(part.material);
    if (!merged.has(key)) merged.set(key, { material: part.material, positions: [], normals: [], indices: [] });
    const bucket = merged.get(key);
    const base = bucket.positions.length / 3;
    bucket.positions.push(...part.mesh.positions);
    bucket.normals.push(...part.mesh.normals);
    for (const index of part.mesh.indices) bucket.indices.push(base + index);
  }

  for (const [key, bucket] of merged) {
    if (!matIndex.has(key)) {
      matIndex.set(key, materials.length);
      materials.push({
        name: bucket.material.name,
        pbrMetallicRoughness: {
          baseColorFactor: bucket.material.color,
          metallicFactor: bucket.material.metallic,
          roughnessFactor: bucket.material.roughness,
        },
        emissiveFactor: bucket.material.emissive,
      });
    }
    const pos = new Float32Array(bucket.positions);
    const nrm = new Float32Array(bucket.normals);
    const idx = bucket.indices.length > 65535 || pos.length / 3 > 65535 ? new Uint32Array(bucket.indices) : new Uint16Array(bucket.indices);
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
    }
    const posView = addBuffer(pos, 34962);
    const nrmView = addBuffer(nrm, 34962);
    const idxView = addBuffer(idx, 34963);
    const posAcc = accessorFor(posView, 5126, pos.length / 3, "VEC3", min, max);
    const nrmAcc = accessorFor(nrmView, 5126, nrm.length / 3, "VEC3");
    const idxAcc = accessorFor(idxView, idx instanceof Uint32Array ? 5125 : 5123, idx.length, "SCALAR");
    const meshIndex = meshes.length;
    meshes.push({
      name: `${model.name}_${bucket.material.name}`,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: nrmAcc },
          indices: idxAcc,
          material: matIndex.get(key),
        },
      ],
    });
    const nodeIndex = nodes.length;
    nodes.push({ name: `${model.name}_${bucket.material.name}`, mesh: meshIndex });
    sceneNodes.push(nodeIndex);
  }

  for (const empty of model.nodes) {
    const nodeIndex = nodes.length;
    nodes.push({ name: empty.name, translation: empty.translation });
    sceneNodes.push(nodeIndex);
  }

  const json = {
    asset: { version: "2.0", generator: "abyssal-carapace-gate1-local" },
    scene: 0,
    scenes: [{ name: model.name, nodes: sceneNodes }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binLength }],
  };

  let jsonText = JSON.stringify(json);
  const jsonPad = pad4(jsonText.length) - jsonText.length;
  jsonText += " ".repeat(jsonPad);
  const jsonBuf = Buffer.from(jsonText, "utf8");
  const binBuf = Buffer.concat(chunks);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  const binHeader = 20 + jsonBuf.length;
  out.writeUInt32LE(binBuf.length, binHeader);
  out.writeUInt32LE(0x004e4942, binHeader + 4);
  binBuf.copy(out, binHeader + 8);
  return out;
}

function validateGlb(buf, name) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${name}: bad magic`);
  if (buf.readUInt32LE(4) !== 2) throw new Error(`${name}: bad version`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
  if (!json.meshes?.length) throw new Error(`${name}: no meshes`);
  if (!json.buffers?.[0]?.byteLength) throw new Error(`${name}: empty buffer`);
  return { meshes: json.meshes.length, nodes: json.nodes.length };
}

const models = [
  ["turtle_carrier.glb", turtleCarrier()],
  ["drone_miner.glb", droneMiner()],
  ["drone_missile.glb", droneMissile()],
  ["drone_ewar.glb", droneEwar()],
  ["drone_scanner.glb", droneScanner()],
  ["drone_guard.glb", droneGuard()],
  ["module_cargo_pod.glb", cargoPod()],
];

mkdirSync(OUT_DIR, { recursive: true });
for (const [file, model] of models) {
  const glb = encodeGlb(model);
  const info = validateGlb(glb, file);
  writeFileSync(join(OUT_DIR, file), glb);
  console.log(`wrote ${file} (${glb.length} bytes, ${info.meshes} meshes, ${info.nodes} nodes)`);
}
console.log(`Gate 1 models written to ${OUT_DIR}`);
