import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AssetsManifestSchema,
  SocketNameSchema,
} from "../../src/contracts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const MODELS_DIR = path.join(REPO_ROOT, "public", "assets", "models");
const MANIFEST_PATH = path.join(MODELS_DIR, "assets.manifest.json");
const BLENDER_TOOLS_DIR = path.join(REPO_ROOT, "tools", "blender");

const POLY_BUDGETS: Record<string, number> = {
  bot_chassis: 1200,
  part_sensor_thermal: 600,
  part_sensor_material: 600,
  part_cpu_tactical: 600,
  part_module_shield: 600,
  part_module_heavy_arm: 600,
  boy_base: 1000,
  enemy_patrol: 1000,
  enemy_guardian: 1000,
  prop_ruin: 400,
  prop_tree: 400,
  prop_rock: 400,
  loot_core: 400,
  camp_fire: 400,
};

const REQUIRED_ASSET_IDS = Object.keys(POLY_BUDGETS);
const REQUIRED_SOCKETS = [
  "SOCKET_HEAD",
  "SOCKET_LEFT_ARM",
  "SOCKET_RIGHT_ARM",
  "SOCKET_BACK",
] as const;

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}

interface GltfMesh {
  name?: string;
  primitives: GltfPrimitive[];
}

interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  matrix?: number[];
}

interface GltfScene {
  name?: string;
  nodes?: number[];
}

interface GltfDocument {
  asset?: { version?: string };
  scene?: number;
  scenes?: GltfScene[];
  nodes?: GltfNode[];
  meshes?: GltfMesh[];
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
}

interface ParsedGlb {
  json: GltfDocument;
  bin: Buffer;
}

function parseGlb(filePath: string): ParsedGlb {
  const buf = fs.readFileSync(filePath);
  expect(buf.byteLength).toBeGreaterThanOrEqual(20);

  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const totalLength = buf.readUInt32LE(8);
  expect(magic).toBe(0x46546c67); // "glTF"
  expect(version).toBe(2);
  expect(totalLength).toBe(buf.byteLength);

  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  expect(jsonChunkType).toBe(0x4e4f534a); // "JSON"

  const jsonEnd = 20 + jsonChunkLen;
  expect(jsonEnd).toBeLessThanOrEqual(buf.byteLength);
  const jsonText = buf.subarray(20, jsonEnd).toString("utf8");
  const json = JSON.parse(jsonText) as GltfDocument;

  let bin = Buffer.alloc(0);
  if (jsonEnd + 8 <= buf.byteLength) {
    const binChunkLen = buf.readUInt32LE(jsonEnd);
    const binChunkType = buf.readUInt32LE(jsonEnd + 4);
    expect(binChunkType).toBe(0x004e4942); // "BIN\0"
    bin = buf.subarray(jsonEnd + 8, jsonEnd + 8 + binChunkLen);
  }

  return { json, bin };
}

type Mat4 = readonly number[]; // Column-major 4x4

function identityMat4(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mulMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += (a[k * 4 + row] ?? 0) * (b[col * 4 + k] ?? 0);
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function nodeLocalMat4(node: GltfNode): Mat4 {
  if (node.matrix && node.matrix.length === 16) {
    return node.matrix;
  }
  const t = node.translation ?? [0, 0, 0];
  const r = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];

  const [qx, qy, qz, qw] = r;
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  return [
    (1 - (yy + zz)) * s[0],
    (xy + wz) * s[0],
    (xz - wy) * s[0],
    0,
    (xy - wz) * s[1],
    (1 - (xx + zz)) * s[1],
    (yz + wx) * s[1],
    0,
    (xz + wy) * s[2],
    (yz - wx) * s[2],
    (1 - (xx + yy)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}

function transformPoint(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  const tx = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
  const ty = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
  const tz = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0);
  return [tx, ty, tz];
}

function readVec3Accessor(parsed: ParsedGlb, accessorIndex: number): Array<[number, number, number]> {
  const accessors = parsed.json.accessors ?? [];
  const views = parsed.json.bufferViews ?? [];
  const acc = accessors[accessorIndex];
  if (!acc || acc.bufferView === undefined) {
    throw new Error(`Missing accessor or bufferView at index ${accessorIndex}`);
  }
  const view = views[acc.bufferView];
  if (!view) {
    throw new Error(`Missing bufferView ${acc.bufferView}`);
  }
  expect(acc.componentType).toBe(5126); // FLOAT
  expect(acc.type).toBe("VEC3");

  const baseOffset = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = view.byteStride ?? 12;
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < acc.count; i++) {
    const off = baseOffset + i * stride;
    out.push([
      parsed.bin.readFloatLE(off),
      parsed.bin.readFloatLE(off + 4),
      parsed.bin.readFloatLE(off + 8),
    ]);
  }
  return out;
}

function readScalarIndices(parsed: ParsedGlb, accessorIndex: number): number[] {
  const accessors = parsed.json.accessors ?? [];
  const views = parsed.json.bufferViews ?? [];
  const acc = accessors[accessorIndex];
  if (!acc || acc.bufferView === undefined) {
    throw new Error(`Missing index accessor ${accessorIndex}`);
  }
  const view = views[acc.bufferView];
  if (!view) {
    throw new Error(`Missing index bufferView ${acc.bufferView}`);
  }
  const baseOffset = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out: number[] = [];
  for (let i = 0; i < acc.count; i++) {
    if (acc.componentType === 5123) {
      out.push(parsed.bin.readUInt16LE(baseOffset + i * 2));
    } else if (acc.componentType === 5125) {
      out.push(parsed.bin.readUInt32LE(baseOffset + i * 4));
    } else if (acc.componentType === 5121) {
      out.push(parsed.bin.readUInt8(baseOffset + i));
    } else {
      throw new Error(`Unsupported index componentType ${acc.componentType}`);
    }
  }
  return out;
}

function inspectGlbGeometry(filePath: string): {
  triangles: number;
  minY: number;
  maxY: number;
  isFlatShaded: boolean;
} {
  const parsed = parseGlb(filePath);
  const nodes = parsed.json.nodes ?? [];
  const meshes = parsed.json.meshes ?? [];
  const scenes = parsed.json.scenes ?? [];
  const sceneIdx = parsed.json.scene ?? 0;
  const rootNodes = scenes[sceneIdx]?.nodes ?? nodes.map((_, idx) => idx);

  let triangles = 0;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let isFlatShaded = true;

  const visitNode = (nodeIdx: number, parentMat: Mat4): void => {
    const node = nodes[nodeIdx];
    if (!node) return;
    const worldMat = mulMat4(parentMat, nodeLocalMat4(node));

    if (node.mesh !== undefined) {
      const mesh = meshes[node.mesh];
      if (mesh) {
        for (const prim of mesh.primitives) {
          const posIdx = prim.attributes.POSITION;
          const normIdx = prim.attributes.NORMAL;
          if (posIdx === undefined) continue;

          const positions = readVec3Accessor(parsed, posIdx);
          const normals = normIdx !== undefined ? readVec3Accessor(parsed, normIdx) : null;
          const indices =
            prim.indices !== undefined
              ? readScalarIndices(parsed, prim.indices)
              : positions.map((_, idx) => idx);

          triangles += Math.floor(indices.length / 3);

          for (const [vx, vy, vz] of positions) {
            const [, wy] = transformPoint(worldMat, vx, vy, vz);
            if (wy < minY) minY = wy;
            if (wy > maxY) maxY = wy;
          }

          if (normals) {
            for (let t = 0; t + 2 < indices.length; t += 3) {
              const i0 = indices[t];
              const i1 = indices[t + 1];
              const i2 = indices[t + 2];
              if (i0 === undefined || i1 === undefined || i2 === undefined) continue;
              const p0 = positions[i0];
              const p1 = positions[i1];
              const p2 = positions[i2];
              const n0 = normals[i0];
              const n1 = normals[i1];
              const n2 = normals[i2];
              if (!p0 || !p1 || !p2 || !n0 || !n1 || !n2) continue;

              const ux = p1[0] - p0[0];
              const uy = p1[1] - p0[1];
              const uz = p1[2] - p0[2];
              const vx = p2[0] - p0[0];
              const vy = p2[1] - p0[1];
              const vz = p2[2] - p0[2];
              const fx = uy * vz - uz * vy;
              const fy = uz * vx - ux * vz;
              const fz = ux * vy - uy * vx;
              const flen = Math.hypot(fx, fy, fz);
              if (flen < 1e-8) continue;
              const fnx = fx / flen;
              const fny = fy / flen;
              const fnz = fz / flen;

              for (const n of [n0, n1, n2]) {
                const dot = n[0] * fnx + n[1] * fny + n[2] * fnz;
                if (dot < 0.99) {
                  isFlatShaded = false;
                }
              }
            }
          }
        }
      }
    }

    for (const childIdx of node.children ?? []) {
      visitNode(childIdx, worldMat);
    }
  };

  for (const rootIdx of rootNodes) {
    visitNode(rootIdx, identityMat4());
  }

  return { triangles, minY, maxY, isFlatShaded };
}

function createHighPolyObj(filePath: string, rings = 16, segments = 24): void {
  const lines: string[] = ["# Procedural high-poly sphere for normalize_external test"];
  const radius = 2.5;
  const cx = 2.0;
  const cy = -3.0;
  const cz = -1.5;

  for (let r = 0; r <= rings; r++) {
    const phi = (Math.PI * r) / rings;
    for (let s = 0; s <= segments; s++) {
      const theta = (2 * Math.PI * s) / segments;
      const x = cx + radius * Math.sin(phi) * Math.cos(theta);
      const y = cy + radius * Math.sin(phi) * Math.sin(theta);
      const z = cz + radius * Math.cos(phi);
      lines.push(`v ${x.toFixed(5)} ${y.toFixed(5)} ${z.toFixed(5)}`);
    }
  }

  const stride = segments + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * stride + s + 1;
      const b = a + 1;
      const c = (r + 1) * stride + s + 1;
      const d = c + 1;
      lines.push(`f ${a} ${c} ${b}`);
      lines.push(`f ${b} ${c} ${d}`);
    }
  }

  fs.writeFileSync(filePath, `${lines.join("\n")}\n`, "utf8");
}

function findBlenderExecutable(): string | null {
  const candidates = [
    process.env.BLENDER_BIN,
    "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe",
  ].filter((val): val is string => Boolean(val));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

describe("M5 3D Asset Pipeline & Binary GLB Contract", () => {
  it("contains all required Blender Python pipeline scripts", () => {
    const requiredScripts = [
      "common_style.py",
      "gen_bot_parts.py",
      "gen_characters.py",
      "gen_world_props.py",
      "build_all.py",
      "normalize_external.py",
    ];
    for (const script of requiredScripts) {
      expect(fs.existsSync(path.join(BLENDER_TOOLS_DIR, script))).toBe(true);
    }
  });

  it("validates public/assets/models/assets.manifest.json against AssetsManifestSchema", () => {
    expect(fs.existsSync(MANIFEST_PATH)).toBe(true);
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as unknown;
    const parsed = AssetsManifestSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const ids = parsed.data.assets.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(REQUIRED_ASSET_IDS.length);
    for (const requiredId of REQUIRED_ASSET_IDS) {
      expect(ids).toContain(requiredId);
    }

    const botEntry = parsed.data.assets.find((entry) => entry.id === "bot_chassis");
    expect(botEntry).toBeDefined();
    expect(botEntry?.sockets).toEqual([...REQUIRED_SOCKETS]);
    for (const socketName of botEntry?.sockets ?? []) {
      expect(SocketNameSchema.safeParse(socketName).success).toBe(true);
    }
  });

  it("verifies binary .glb headers, real triangle budgets, floor pivots (minY >= 0), and flat shading", () => {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as unknown;
    const manifest = AssetsManifestSchema.parse(raw);

    for (const entry of manifest.assets) {
      expect(entry.path).toBe(`/assets/models/${entry.id}.glb`);
      const glbPath = path.join(MODELS_DIR, `${entry.id}.glb`);
      expect(fs.existsSync(glbPath)).toBe(true);

      const geom = inspectGlbGeometry(glbPath);
      const budget = POLY_BUDGETS[entry.id];
      expect(budget).toBeDefined();

      expect(geom.triangles).toBeGreaterThan(0);
      expect(geom.triangles).toBe(entry.triangles);
      expect(geom.triangles).toBeLessThanOrEqual(budget ?? 0);
      expect(geom.minY).toBeGreaterThanOrEqual(-0.001);
      expect(geom.minY).toBeLessThanOrEqual(0.01);
      expect(geom.maxY).toBeGreaterThan(0.1);
      expect(geom.isFlatShaded).toBe(true);
    }
  });

  it("verifies bot_chassis.glb contains exact Empty SOCKET_* nodes as direct children of root", () => {
    const botGlbPath = path.join(MODELS_DIR, "bot_chassis.glb");
    const { json } = parseGlb(botGlbPath);
    const nodes = json.nodes ?? [];
    const scenes = json.scenes ?? [];
    const sceneIdx = json.scene ?? 0;
    const rootIndices = scenes[sceneIdx]?.nodes ?? [];

    expect(rootIndices.length).toBe(1);
    const rootIdx = rootIndices[0];
    expect(rootIdx).toBeDefined();
    const rootNode = rootIdx !== undefined ? nodes[rootIdx] : undefined;
    expect(rootNode?.name).toBe("bot_chassis");

    const childNames = (rootNode?.children ?? []).map((idx) => {
      const child = nodes[idx];
      expect(child).toBeDefined();
      expect(child?.mesh).toBeUndefined(); // Must be Empty nodes, not meshes
      return child?.name ?? "";
    });

    for (const socketName of REQUIRED_SOCKETS) {
      expect(childNames).toContain(socketName);
    }
  });

  it(
    "normalizes an external high-poly mesh via normalize_external.py when Blender is installed",
    { timeout: 30000 },
    () => {
      const blenderBin = findBlenderExecutable();
      if (!blenderBin) {
        return;
      }

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "boy-bot-norm-"));
      try {
        const inputObjPath = path.join(tmpDir, "source_sphere.obj");
        const outputGlbPath = path.join(tmpDir, "normalized_prop.glb");
        createHighPolyObj(inputObjPath);

        execFileSync(
          blenderBin,
          [
            "--background",
            "--python",
            path.join(BLENDER_TOOLS_DIR, "normalize_external.py"),
            "--",
            "--input",
            inputObjPath,
            "--output",
            outputGlbPath,
            "--target-tris",
            "250",
            "--target-height",
            "1.0",
            "--rotate-z-deg",
            "90",
          ],
          { stdio: "pipe" }
        );

        expect(fs.existsSync(outputGlbPath)).toBe(true);
        const geom = inspectGlbGeometry(outputGlbPath);
        expect(geom.triangles).toBeGreaterThan(0);
        expect(geom.triangles).toBeLessThanOrEqual(250);
        expect(geom.minY).toBeGreaterThanOrEqual(-0.001);
        expect(geom.minY).toBeLessThanOrEqual(0.01);
        expect(geom.maxY).toBeCloseTo(1.0, 2);
        expect(geom.isFlatShaded).toBe(true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );
});
