import * as THREE from "three";
import {
  Beacon,
  Enemy,
  HardwarePickup,
  HazardZone,
  LootNode,
  Obstacle,
  ReplayEnemy,
  ReplayEvent,
  WORLD_SIZE,
  WorldState,
} from "../contracts";
import { hasExternalAssetManifest, loadGltfAsset } from "./asset-loader";
import { PALETTE } from "./palette";

function makeFlatMat(
  color: number,
  options?: {
    emissive?: number;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    depthWrite?: boolean;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: options?.roughness ?? 0.78,
    metalness: options?.metalness ?? 0.14,
    emissive: options?.emissive ?? 0x000000,
    emissiveIntensity: options?.emissiveIntensity ?? 0,
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
    side: options?.side ?? THREE.FrontSide,
    depthWrite: options?.depthWrite ?? true,
  });
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number],
  shadows = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) {
    mesh.rotation.set(rot[0], rot[1], rot[2]);
  }
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  parent.add(mesh);
  return mesh;
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        m.dispose();
      }
    }
  });
}

function createTerrainMesh(campSafeRadius: number): THREE.Group {
  const terrain = new THREE.Group();
  terrain.name = "terrain_diorama";

  // Diorama plinth underneath [-32, +32]
  const plinth = addMesh(
    terrain,
    new THREE.BoxGeometry(WORLD_SIZE + 2, 1.4, WORLD_SIZE + 2),
    makeFlatMat(PALETTE.terrainDeep, { roughness: 0.92, metalness: 0.08 }),
    [0, -0.72, 0]
  );
  plinth.castShadow = false;

  // Zone 3 Base (24 < d <= 32)
  const z3Plane = addMesh(
    terrain,
    new THREE.BoxGeometry(WORLD_SIZE, 0.04, WORLD_SIZE),
    makeFlatMat(PALETTE.terrainDeep, { roughness: 0.9, metalness: 0.05 }),
    [0, -0.02, 0]
  );
  z3Plane.castShadow = false;

  // Zone 2 Disc (14 < d <= 24)
  const z2Disc = addMesh(
    terrain,
    new THREE.CylinderGeometry(24, 24, 0.04, 32),
    makeFlatMat(PALETTE.terrainMoss, { roughness: 0.88, metalness: 0.06 }),
    [0, -0.005, 0]
  );
  z2Disc.castShadow = false;

  // Zone 1 Disc (5 < d <= 14)
  const z1Disc = addMesh(
    terrain,
    new THREE.CylinderGeometry(14, 14, 0.05, 32),
    makeFlatMat(PALETTE.terrainRuin, { roughness: 0.85, metalness: 0.08 }),
    [0, 0.0, 0]
  );
  z1Disc.castShadow = false;

  // Camp Safe Sanctuary Disc (r <= 5)
  const campDisc = addMesh(
    terrain,
    new THREE.CylinderGeometry(campSafeRadius, campSafeRadius, 0.07, 24),
    makeFlatMat(PALETTE.terrainStone, { roughness: 0.82, metalness: 0.08 }),
    [0, 0.01, 0]
  );
  campDisc.castShadow = false;

  // Clear Zone Ring Borders for diorama readability
  const ringConfigs: Array<{ radius: number; width: number; color: number; emissive: number; intensity: number }> = [
    { radius: campSafeRadius, width: 0.14, color: PALETTE.campWarm, emissive: PALETTE.campWarm, intensity: 0.45 },
    { radius: 14, width: 0.14, color: PALETTE.botLight, emissive: PALETTE.techCyan, intensity: 0.18 },
    { radius: 24, width: 0.16, color: PALETTE.campEmber, emissive: PALETTE.campEmber, intensity: 0.35 },
  ];
  for (const cfg of ringConfigs) {
    const ring = addMesh(
      terrain,
      new THREE.RingGeometry(cfg.radius - cfg.width, cfg.radius + cfg.width, 48),
      makeFlatMat(cfg.color, {
        emissive: cfg.emissive,
        emissiveIntensity: cfg.intensity,
        side: THREE.DoubleSide,
      }),
      [0, 0.062, 0],
      [-Math.PI / 2, 0, 0],
      false
    );
    ring.receiveShadow = true;
  }

  return terrain;
}

function createShelterMesh(): THREE.Group {
  const shelter = new THREE.Group();
  shelter.name = "camp_shelter";
  shelter.position.set(-2.7, 0, -2.4);
  shelter.rotation.y = Math.PI / 4;

  const wallMat = makeFlatMat(PALETTE.terrainRuin, { roughness: 0.85 });
  const trimMat = makeFlatMat(PALETTE.botDark, { roughness: 0.7, metalness: 0.3 });
  const roofMat = makeFlatMat(PALETTE.campWarm, { roughness: 0.7 });
  const windowGlow = makeFlatMat(PALETTE.campWarm, {
    emissive: PALETTE.campWarm,
    emissiveIntensity: 1.5,
  });

  // Base bunker cabin
  addMesh(shelter, new THREE.BoxGeometry(2.1, 1.35, 1.75), wallMat, [0, 0.675, 0]);
  // Reinforced metal corners
  addMesh(shelter, new THREE.BoxGeometry(2.22, 0.2, 1.88), trimMat, [0, 0.1, 0]);
  // Pitched roof
  addMesh(
    shelter,
    new THREE.ConeGeometry(1.68, 0.9, 4),
    roofMat,
    [0, 1.76, 0],
    [0, Math.PI / 4, 0]
  );
  // Doorway facing campfire (+Z)
  addMesh(shelter, new THREE.BoxGeometry(0.62, 0.92, 0.12), trimMat, [0, 0.46, 0.86]);
  // Glowing lookout window
  addMesh(shelter, new THREE.BoxGeometry(0.45, 0.32, 0.1), windowGlow, [0.58, 0.82, 0.86]);
  // Radio mast on roof
  addMesh(shelter, new THREE.CylinderGeometry(0.03, 0.04, 0.95, 6), trimMat, [-0.55, 2.0, -0.35]);
  addMesh(
    shelter,
    new THREE.SphereGeometry(0.06, 6, 6),
    makeFlatMat(PALETTE.techCyan, { emissive: PALETTE.techCyan, emissiveIntensity: 1.4 }),
    [-0.55, 2.5, -0.35]
  );

  return shelter;
}

function createCampfireGreybox(): { group: THREE.Group; flameA: THREE.Mesh; flameB: THREE.Mesh } {
  const group = new THREE.Group();
  group.name = "camp_fire";

  const stoneMat = makeFlatMat(PALETTE.botDark, { roughness: 0.9 });
  const logMat = makeFlatMat(0x5d4037, { roughness: 0.9 });
  const emberMat = makeFlatMat(PALETTE.campEmber, {
    emissive: PALETTE.campEmber,
    emissiveIntensity: 1.8,
  });
  const flameMat = makeFlatMat(PALETTE.campWarm, {
    emissive: PALETTE.campWarm,
    emissiveIntensity: 2.2,
  });

  // Ring of 8 stones
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    addMesh(
      group,
      new THREE.DodecahedronGeometry(0.16, 0),
      stoneMat,
      [Math.cos(angle) * 0.52, 0.1, Math.sin(angle) * 0.52],
      [i * 0.4, angle, 0]
    );
  }
  // Crossed logs
  addMesh(group, new THREE.CylinderGeometry(0.07, 0.08, 0.72, 6), logMat, [0, 0.14, 0], [Math.PI / 2.6, 0.4, 0]);
  addMesh(group, new THREE.CylinderGeometry(0.07, 0.08, 0.72, 6), logMat, [0, 0.14, 0], [Math.PI / 2.6, -0.8, 0]);

  const flameA = addMesh(group, new THREE.ConeGeometry(0.24, 0.58, 5), flameMat, [0, 0.36, 0], undefined, false);
  const flameB = addMesh(group, new THREE.ConeGeometry(0.18, 0.44, 5), emberMat, [0.06, 0.3, -0.04], [0.1, 0.7, -0.1], false);

  return { group, flameA, flameB };
}

function createBoyGreybox(): THREE.Group {
  const boy = new THREE.Group();
  boy.name = "boy_actor";

  const bootMat = makeFlatMat(PALETTE.terrainDeep, { roughness: 0.8 });
  const pantsMat = makeFlatMat(PALETTE.terrainRuin, { roughness: 0.8 });
  const tunicMat = makeFlatMat(PALETTE.boyTunic, { roughness: 0.65 });
  const skinMat = makeFlatMat(PALETTE.boySkin, { roughness: 0.7 });
  const hairMat = makeFlatMat(PALETTE.boyHair, { roughness: 0.85 });
  const packMat = makeFlatMat(PALETTE.botLight, { roughness: 0.6 });
  const scannerMat = makeFlatMat(PALETTE.techCyan, {
    emissive: PALETTE.techCyan,
    emissiveIntensity: 1.4,
  });

  // Boots & legs (resting on y = 0)
  addMesh(boy, new THREE.BoxGeometry(0.15, 0.24, 0.22), bootMat, [0.11, 0.12, 0.02]);
  addMesh(boy, new THREE.BoxGeometry(0.15, 0.24, 0.22), bootMat, [-0.11, 0.12, 0.02]);
  addMesh(boy, new THREE.BoxGeometry(0.14, 0.22, 0.16), pantsMat, [0.11, 0.32, 0]);
  addMesh(boy, new THREE.BoxGeometry(0.14, 0.22, 0.16), pantsMat, [-0.11, 0.32, 0]);

  // Adventurer tunic & backpack
  addMesh(boy, new THREE.CylinderGeometry(0.18, 0.24, 0.46, 7), tunicMat, [0, 0.62, 0]);
  addMesh(boy, new THREE.BoxGeometry(0.32, 0.36, 0.2), packMat, [0, 0.68, -0.22]);
  // Arms
  addMesh(boy, new THREE.BoxGeometry(0.12, 0.34, 0.12), tunicMat, [0.24, 0.62, 0.04], [0, 0, -0.2]);
  addMesh(boy, new THREE.BoxGeometry(0.12, 0.34, 0.12), tunicMat, [-0.24, 0.62, 0.04], [0, 0, 0.2]);
  // Wrist scanner
  addMesh(boy, new THREE.BoxGeometry(0.14, 0.09, 0.14), scannerMat, [0.26, 0.48, 0.06]);

  // Head & cap
  addMesh(boy, new THREE.DodecahedronGeometry(0.22, 0), skinMat, [0, 1.03, 0.02]);
  addMesh(boy, new THREE.SphereGeometry(0.24, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.6), hairMat, [0, 1.08, 0]);
  addMesh(boy, new THREE.BoxGeometry(0.32, 0.06, 0.22), tunicMat, [0, 1.13, 0.14]);

  return boy;
}

function createObstacleGreybox(obs: Obstacle): THREE.Group {
  const group = new THREE.Group();
  group.name = obs.id;
  group.position.set(obs.x, 0, obs.z);

  const scale = obs.radius;

  if (obs.kind === "rock") {
    const rockMat = makeFlatMat(obs.zone === 3 ? PALETTE.botDark : PALETTE.terrainStone, { roughness: 0.9 });
    const accentMat = makeFlatMat(PALETTE.botMid, { roughness: 0.88 });
    addMesh(group, new THREE.DodecahedronGeometry(scale * 0.85, 0), rockMat, [0, scale * 0.45, 0], [0.2, 0.6, 0.1]);
    addMesh(
      group,
      new THREE.DodecahedronGeometry(scale * 0.52, 0),
      accentMat,
      [scale * 0.4, scale * 0.28, -scale * 0.2],
      [0.4, 1.1, 0]
    );
  } else if (obs.kind === "ruin") {
    const stoneMat = makeFlatMat(PALETTE.terrainRuin, { roughness: 0.85 });
    const trimMat = makeFlatMat(PALETTE.botLight, { roughness: 0.7 });
    const pillarH = 1.45 * scale;
    addMesh(group, new THREE.BoxGeometry(scale * 0.55, pillarH, scale * 0.55), stoneMat, [-scale * 0.35, pillarH / 2, 0]);
    addMesh(group, new THREE.BoxGeometry(scale * 0.55, pillarH * 0.72, scale * 0.55), stoneMat, [scale * 0.35, pillarH * 0.36, 0.15]);
    addMesh(group, new THREE.BoxGeometry(scale * 1.35, scale * 0.28, scale * 0.65), trimMat, [0, pillarH * 0.85, 0.05], [0, 0, -0.18]);
  } else {
    const trunkMat = makeFlatMat(PALETTE.botDark, { roughness: 0.92 });
    const leafColor = obs.zone === 1 ? PALETTE.dayGrassAccent : PALETTE.terrainMoss;
    const leafMat = makeFlatMat(leafColor, { roughness: 0.82 });
    addMesh(group, new THREE.CylinderGeometry(scale * 0.16, scale * 0.24, scale * 1.1, 6), trunkMat, [0, scale * 0.55, 0]);
    addMesh(group, new THREE.ConeGeometry(scale * 0.85, scale * 1.15, 6), leafMat, [0, scale * 1.3, 0]);
    addMesh(group, new THREE.ConeGeometry(scale * 0.62, scale * 0.95, 6), leafMat, [0, scale * 1.85, 0]);
  }

  return group;
}

function createLootGreybox(loot: LootNode): { root: THREE.Group; spinner: THREE.Object3D } {
  const root = new THREE.Group();
  root.name = loot.id;
  root.position.set(loot.x, 0, loot.z);

  const spinner = new THREE.Group();
  spinner.position.set(0, 0.48, 0);

  if (loot.tier === 1) {
    const scrapMat = makeFlatMat(PALETTE.botMid, { roughness: 0.55, metalness: 0.5 });
    const glowMat = makeFlatMat(PALETTE.campWarm, {
      emissive: PALETTE.campWarm,
      emissiveIntensity: 1.2,
    });
    addMesh(spinner, new THREE.BoxGeometry(0.45, 0.32, 0.45), scrapMat, [0, 0, 0], [0.2, 0.4, 0.1]);
    addMesh(spinner, new THREE.OctahedronGeometry(0.18, 0), glowMat, [0.16, 0.2, 0.12]);
  } else if (loot.tier === 2) {
    const coreMat = makeFlatMat(PALETTE.techCyan, {
      emissive: PALETTE.techCyan,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    addMesh(spinner, new THREE.OctahedronGeometry(0.32, 0), coreMat, [0, 0.08, 0]);
    addMesh(
      root,
      new THREE.RingGeometry(0.36, 0.48, 16),
      makeFlatMat(PALETTE.techCyan, {
        emissive: PALETTE.techCyan,
        emissiveIntensity: 1.0,
        side: THREE.DoubleSide,
      }),
      [0, 0.05, 0],
      [-Math.PI / 2, 0, 0],
      false
    );
  } else {
    const rareMat = makeFlatMat(PALETTE.techCyan, {
      emissive: PALETTE.techCyan,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const ringMat = makeFlatMat(PALETTE.campWarm, {
      emissive: PALETTE.campWarm,
      emissiveIntensity: 1.5,
    });
    addMesh(spinner, new THREE.OctahedronGeometry(0.4, 0), rareMat, [0, 0.15, 0]);
    addMesh(spinner, new THREE.TorusGeometry(0.45, 0.05, 6, 12), ringMat, [0, 0.15, 0], [Math.PI / 3, 0, 0]);
  }

  root.add(spinner);
  root.visible = !loot.collected;
  return { root, spinner };
}

function createHardwarePickupMesh(pickup: HardwarePickup): { root: THREE.Group; crystal: THREE.Object3D } {
  const root = new THREE.Group();
  root.name = pickup.id;
  root.position.set(pickup.x, 0, pickup.z);

  const frameMat = makeFlatMat(PALETTE.campWarm, {
    emissive: PALETTE.campWarm,
    emissiveIntensity: 0.55,
    roughness: 0.45,
  });
  const baseMat = makeFlatMat(PALETTE.botDark, { roughness: 0.65, metalness: 0.4 });
  const holoMat = makeFlatMat(PALETTE.techCyan, {
    emissive: PALETTE.techCyan,
    emissiveIntensity: 1.8,
  });

  addMesh(root, new THREE.BoxGeometry(0.75, 0.24, 0.75), baseMat, [0, 0.12, 0]);
  addMesh(root, new THREE.BoxGeometry(0.82, 0.08, 0.82), frameMat, [0, 0.26, 0]);

  const crystal = new THREE.Group();
  crystal.position.set(0, 0.68, 0);
  addMesh(crystal, new THREE.BoxGeometry(0.28, 0.28, 0.28), holoMat, [0, 0, 0], [0.5, 0.5, 0]);
  root.add(crystal);

  root.visible = !pickup.collected;
  return { root, crystal };
}

function createHazardMesh(hazard: HazardZone): { root: THREE.Group; pulseRing: THREE.Mesh } {
  const root = new THREE.Group();
  root.name = hazard.id;
  root.position.set(hazard.x, 0.05, hazard.z);

  const discMat = new THREE.MeshBasicMaterial({
    color: PALETTE.campEmber,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  addMesh(
    root,
    new THREE.CircleGeometry(hazard.radius, 24),
    discMat,
    [0, 0, 0],
    [-Math.PI / 2, 0, 0],
    false
  );

  const outerRingMat = new THREE.MeshBasicMaterial({
    color: PALETTE.dangerRed,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  addMesh(
    root,
    new THREE.RingGeometry(hazard.radius - 0.15, hazard.radius, 24),
    outerRingMat,
    [0, 0.01, 0],
    [-Math.PI / 2, 0, 0],
    false
  );

  const pulseMat = new THREE.MeshBasicMaterial({
    color: PALETTE.dangerRed,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pulseRing = addMesh(
    root,
    new THREE.RingGeometry(hazard.radius * 0.42, hazard.radius * 0.54, 24),
    pulseMat,
    [0, 0.02, 0],
    [-Math.PI / 2, 0, 0],
    false
  );

  return { root, pulseRing };
}

function createBeaconMesh(beacon: Beacon): { root: THREE.Group; diamond: THREE.Mesh } {
  const root = new THREE.Group();
  root.name = `beacon_${beacon.id}`;
  root.position.set(beacon.x, 0, beacon.z);

  const metalMat = makeFlatMat(PALETTE.botLight, { roughness: 0.45, metalness: 0.5 });
  const darkMat = makeFlatMat(PALETTE.botDark, { roughness: 0.7 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: PALETTE.techCyan,
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const diamondMat = makeFlatMat(PALETTE.techShield, {
    emissive: PALETTE.techShield,
    emissiveIntensity: 1.9,
  });

  addMesh(root, new THREE.CylinderGeometry(0.24, 0.38, 0.22, 6), darkMat, [0, 0.11, 0]);
  addMesh(root, new THREE.CylinderGeometry(0.08, 0.14, 1.25, 6), metalMat, [0, 0.72, 0]);
  addMesh(root, new THREE.CylinderGeometry(0.18, 0.18, 4.8, 12, 1, true), beamMat, [0, 2.45, 0], undefined, false);
  const diamond = addMesh(root, new THREE.OctahedronGeometry(0.22, 0), diamondMat, [0, 1.58, 0]);

  return { root, diamond };
}

function createEnemyGreybox(enemy: Enemy): {
  root: THREE.Group;
  alertRing: THREE.Mesh;
  eyeMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();
  root.name = enemy.id;
  root.position.set(enemy.x, 0, enemy.z);

  const bodyMat = makeFlatMat(PALETTE.terrainDeep, { roughness: 0.6, metalness: 0.45 });
  const plateMat = makeFlatMat(PALETTE.botDark, { roughness: 0.65, metalness: 0.35 });
  const eyeMat = makeFlatMat(PALETTE.dangerRed, {
    emissive: PALETTE.dangerRed,
    emissiveIntensity: 1.8,
  });

  if (enemy.kind === "patrol") {
    // Low-poly agile stalker
    addMesh(root, new THREE.CylinderGeometry(0.18, 0.34, 0.45, 6), bodyMat, [0, 0.24, 0]);
    addMesh(root, new THREE.BoxGeometry(0.62, 0.34, 0.64), plateMat, [0, 0.66, 0]);
    addMesh(root, new THREE.ConeGeometry(0.22, 0.36, 4), bodyMat, [0, 0.98, -0.1], [-0.3, 0, 0]);
    // Glowing red eyes facing +Z
    addMesh(root, new THREE.BoxGeometry(0.14, 0.08, 0.06), eyeMat, [0.14, 0.68, 0.33]);
    addMesh(root, new THREE.BoxGeometry(0.14, 0.08, 0.06), eyeMat, [-0.14, 0.68, 0.33]);
  } else {
    // Heavy Zone 3 Guardian
    addMesh(root, new THREE.BoxGeometry(0.32, 0.55, 0.36), bodyMat, [0.34, 0.28, 0]);
    addMesh(root, new THREE.BoxGeometry(0.32, 0.55, 0.36), bodyMat, [-0.34, 0.28, 0]);
    addMesh(root, new THREE.BoxGeometry(0.95, 0.85, 0.82), plateMat, [0, 0.95, 0]);
    addMesh(root, new THREE.BoxGeometry(0.34, 0.38, 0.48), bodyMat, [0.58, 1.15, 0.14]);
    addMesh(root, new THREE.BoxGeometry(0.34, 0.38, 0.48), bodyMat, [-0.58, 1.15, 0.14]);
    addMesh(root, new THREE.CylinderGeometry(0.18, 0.18, 0.14, 6), eyeMat, [0, 0.96, 0.42], [Math.PI / 2, 0, 0]);
    addMesh(root, new THREE.BoxGeometry(0.42, 0.12, 0.1), eyeMat, [0, 1.28, 0.42]);
  }

  const alertRingMat = new THREE.MeshBasicMaterial({
    color: PALETTE.dangerRed,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const radius = enemy.kind === "guardian" ? 0.95 : 0.65;
  const alertRing = addMesh(
    root,
    new THREE.RingGeometry(radius - 0.1, radius, 16),
    alertRingMat,
    [0, 0.06, 0],
    [-Math.PI / 2, 0, 0],
    false
  );

  return { root, alertRing, eyeMat };
}

interface TransientFx {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
  gravity: number;
}

interface EmberSpark {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  radius: number;
  angle: number;
}

export class WorldMesh {
  public readonly root: THREE.Group;
  private readonly dynamicLayer: THREE.Group;
  private readonly beaconLayer: THREE.Group;
  private readonly visorLayer: THREE.Group;
  private readonly decoyMesh: THREE.Group;
  private readonly dashRing: THREE.Mesh;
  private readonly boyGroup: THREE.Group;
  private readonly boyVisual: THREE.Group;
  private readonly boyFacingIndicator: THREE.Group;
  private readonly boyCompassPivot: THREE.Group;
  private readonly fireFlamesGroup: THREE.Group;
  private readonly flameA: THREE.Mesh;
  private readonly flameB: THREE.Mesh;
  private readonly flameInner: THREE.Mesh;
  private readonly fireGroundGlow: THREE.Mesh;
  private readonly emberSparks: EmberSpark[] = [];
  private campfireGroup: THREE.Group;

  private readonly lootMap = new Map<string, { root: THREE.Group; spinner: THREE.Object3D }>();
  private readonly hardwareMap = new Map<
    string,
    { root: THREE.Group; crystal: THREE.Object3D; pickup: HardwarePickup }
  >();
  private readonly hazardRings: Array<{ pulseRing: THREE.Mesh; phase: number }> = [];
  private readonly beaconDiamonds: THREE.Mesh[] = [];
  private readonly visorCones = new Map<string, THREE.Mesh>();
  private readonly visorPings = new Map<string, THREE.Mesh>();
  private readonly enemyMap = new Map<
    string,
    {
      root: THREE.Group;
      alertRing: THREE.Mesh;
      eyeMat: THREE.MeshStandardMaterial;
      lastX: number;
      lastZ: number;
    }
  >();
  private readonly transientFx: TransientFx[] = [];
  private readonly burstParticles: BurstParticle[] = [];
  private boyWalkPhase = 0;
  private boyJumpOffset = 0;
  private buildEpoch = 0;
  private campUpgradePromise: Promise<void> = Promise.resolve();
  private dynamicUpgradePromise: Promise<void> = Promise.resolve();

  constructor() {
    this.root = new THREE.Group();
    this.root.name = "world_mesh_root";

    this.dynamicLayer = new THREE.Group();
    this.dynamicLayer.name = "world_dynamic_layer";
    this.root.add(this.dynamicLayer);

    this.beaconLayer = new THREE.Group();
    this.beaconLayer.name = "world_beacon_layer";
    this.root.add(this.beaconLayer);

    this.visorLayer = new THREE.Group();
    this.visorLayer.name = "world_visor_layer";
    this.visorLayer.visible = false;
    this.root.add(this.visorLayer);

    this.decoyMesh = new THREE.Group();
    this.decoyMesh.name = "emp_decoy";
    this.decoyMesh.visible = false;
    addMesh(
      this.decoyMesh,
      new THREE.OctahedronGeometry(0.3, 0),
      makeFlatMat(PALETTE.techCyan, { emissive: PALETTE.techCyan, emissiveIntensity: 2.0 }),
      [0, 0.45, 0]
    );
    addMesh(
      this.decoyMesh,
      new THREE.RingGeometry(0.8, 1.0, 24),
      new THREE.MeshBasicMaterial({
        color: PALETTE.techCyan,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      [0, 0.08, 0],
      [-Math.PI / 2, 0, 0],
      false
    );
    this.root.add(this.decoyMesh);

    this.dashRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.72, 18),
      new THREE.MeshBasicMaterial({
        color: PALETTE.techShield,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.dashRing.rotation.x = -Math.PI / 2;
    this.dashRing.visible = false;
    this.root.add(this.dashRing);

    // Static Camp Shelter & Campfire
    this.root.add(createShelterMesh());
    const fire = createCampfireGreybox();
    this.campfireGroup = fire.group;
    this.root.add(this.campfireGroup);

    // Persistent animated multi-layered flames & embers (stays active even after camp_fire.glb loads!)
    this.fireFlamesGroup = new THREE.Group();
    this.fireFlamesGroup.name = "campfire_animated_flames";
    this.flameA = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 0.72, 5),
      makeFlatMat(PALETTE.campWarm, { emissive: PALETTE.campWarm, emissiveIntensity: 2.3 })
    );
    this.flameA.position.set(0, 0.44, 0);
    this.fireFlamesGroup.add(this.flameA);

    this.flameB = new THREE.Mesh(
      new THREE.ConeGeometry(0.19, 0.54, 5),
      makeFlatMat(PALETTE.campEmber, { emissive: PALETTE.campEmber, emissiveIntensity: 2.0 })
    );
    this.flameB.position.set(0.08, 0.38, -0.05);
    this.flameB.rotation.set(0.12, 0.6, -0.14);
    this.fireFlamesGroup.add(this.flameB);

    this.flameInner = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.38, 5),
      makeFlatMat(0xfff1a8, { emissive: 0xffe066, emissiveIntensity: 2.8 })
    );
    this.flameInner.position.set(-0.04, 0.34, 0.04);
    this.fireFlamesGroup.add(this.flameInner);

    this.fireGroundGlow = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 20),
      new THREE.MeshBasicMaterial({
        color: PALETTE.campWarm,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.fireGroundGlow.rotation.x = -Math.PI / 2;
    this.fireGroundGlow.position.set(0, 0.08, 0);
    this.fireFlamesGroup.add(this.fireGroundGlow);

    const sparkGeom = new THREE.OctahedronGeometry(0.04, 0);
    for (let i = 0; i < 16; i++) {
      const sparkMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? PALETTE.campWarm : 0xffe066,
        transparent: true,
        opacity: 0.9,
      });
      const sparkMesh = new THREE.Mesh(sparkGeom, sparkMat);
      this.fireFlamesGroup.add(sparkMesh);
      this.emberSparks.push({
        mesh: sparkMesh,
        phase: (i / 16) * 1.0,
        speed: 0.55 + (i % 4) * 0.14,
        radius: 0.1 + (i % 3) * 0.08,
        angle: i * 1.37,
      });
    }
    this.root.add(this.fireFlamesGroup);

    // Boy actor with visual bob pivot + clear directional facing indicator + objective compass
    this.boyGroup = new THREE.Group();
    this.boyGroup.name = "boy_root";
    this.boyGroup.position.set(-1.15, 0, 1.35);
    this.boyGroup.rotation.y = 0.45;

    this.boyVisual = createBoyGreybox();
    this.boyGroup.add(this.boyVisual);

    this.boyFacingIndicator = new THREE.Group();
    this.boyFacingIndicator.position.set(0, 0.09, 0);
    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.48, 20),
      new THREE.MeshBasicMaterial({
        color: PALETTE.campWarm,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    baseRing.rotation.x = -Math.PI / 2;
    this.boyFacingIndicator.add(baseRing);

    const noseCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.34, 3),
      new THREE.MeshBasicMaterial({
        color: PALETTE.campWarm,
        transparent: true,
        opacity: 0.92,
      })
    );
    noseCone.rotation.x = Math.PI / 2;
    noseCone.position.set(0, 0.03, 0.62);
    this.boyFacingIndicator.add(noseCone);
    this.boyGroup.add(this.boyFacingIndicator);

    this.boyCompassPivot = new THREE.Group();
    this.boyCompassPivot.position.set(0, 0.11, 0);
    this.boyCompassPivot.visible = false;
    const compassArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.32, 4),
      new THREE.MeshBasicMaterial({
        color: PALETTE.techCyan,
        transparent: true,
        opacity: 0.9,
      })
    );
    compassArrow.rotation.x = Math.PI / 2;
    compassArrow.position.set(0, 0.04, 1.08);
    this.boyCompassPivot.add(compassArrow);
    this.root.add(this.boyCompassPivot);

    this.root.add(this.boyGroup);

    this.campUpgradePromise = this.tryUpgradeCampAssets();
  }

  public async waitForAssetUpgrades(): Promise<void> {
    await Promise.all([this.campUpgradePromise, this.dynamicUpgradePromise]);
  }

  private async tryUpgradeCampAssets(): Promise<void> {
    if (!(await hasExternalAssetManifest())) {
      return;
    }
    const [boyGlb, fireGlb] = await Promise.all([
      loadGltfAsset("boy_base"),
      loadGltfAsset("camp_fire"),
    ]);
    if (boyGlb) {
      this.boyVisual.clear();
      this.boyVisual.add(boyGlb);
    }
    if (fireGlb) {
      this.root.remove(this.campfireGroup);
      disposeTree(this.campfireGroup);
      this.campfireGroup = fireGlb;
      this.root.add(this.campfireGroup);
    }
  }

  public setDayActorVisible(visible: boolean): void {
    this.boyGroup.visible = visible;
    if (!visible) {
      this.boyCompassPivot.visible = false;
    }
  }

  public setBoyPose(x: number, z: number, rotY: number): void {
    this.boyGroup.position.set(x, 0, z);
    this.boyGroup.rotation.y = rotY;
    this.boyCompassPivot.position.set(x, 0.11, z);
  }

  public triggerBoyHop(): void {
    this.boyJumpOffset = 0.34;
  }

  public spawnParticleBurst(
    x: number,
    z: number,
    color: number,
    count = 12,
    speed = 3.2,
    upwardSpeed = 3.6,
    size = 0.08
  ): void {
    const geom = new THREE.OctahedronGeometry(size, 0);
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.25;
      const spd = speed * (0.55 + ((i * 37) % 10) / 14);
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(x, 0.32, z);
      this.root.add(mesh);
      this.burstParticles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: upwardSpeed * (0.65 + ((i * 19) % 10) / 16),
        vz: Math.sin(angle) * spd,
        age: 0,
        duration: 0.48 + (i % 3) * 0.1,
        gravity: 9.8,
      });
    }
  }

  public spawnBoyAttackArc(x: number, z: number, rotY: number): void {
    const arcGeom = new THREE.RingGeometry(0.75, 2.55, 16, 1, -Math.PI / 3, (Math.PI * 2) / 3);
    arcGeom.rotateX(-Math.PI / 2);
    const arcMat = new THREE.MeshBasicMaterial({
      color: PALETTE.techCyan,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const arcMesh = new THREE.Mesh(arcGeom, arcMat);
    arcMesh.position.set(x, 0.45, z);
    arcMesh.rotation.y = rotY - Math.PI / 2;
    this.root.add(arcMesh);
    this.transientFx.push({
      mesh: arcMesh,
      age: 0,
      duration: 0.26,
      maxScale: 0.35,
    });

    const frontX = x + Math.sin(rotY) * 1.45;
    const frontZ = z + Math.cos(rotY) * 1.45;
    this.spawnParticleBurst(frontX, frontZ, PALETTE.techCyan, 10, 3.8, 2.4, 0.075);
  }

  public spawnBotScanPulse(x: number, z: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: PALETTE.techCyan,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.65, 24), mat);
    mesh.position.set(x, 0.1, z);
    mesh.rotation.x = -Math.PI / 2;
    this.root.add(mesh);
    this.transientFx.push({
      mesh,
      age: 0,
      duration: 0.85,
      maxScale: 6.0,
    });
  }

  public buildWorld(world: WorldState): void {
    const epoch = ++this.buildEpoch;

    // Dispose old dynamic meshes cleanly
    while (this.dynamicLayer.children.length > 0) {
      const child = this.dynamicLayer.children[0];
      if (!child) break;
      this.dynamicLayer.remove(child);
      disposeTree(child);
    }
    while (this.beaconLayer.children.length > 0) {
      const child = this.beaconLayer.children[0];
      if (!child) break;
      this.beaconLayer.remove(child);
      disposeTree(child);
    }
    while (this.visorLayer.children.length > 0) {
      const child = this.visorLayer.children[0];
      if (!child) break;
      this.visorLayer.remove(child);
      disposeTree(child);
    }
    this.lootMap.clear();
    this.hardwareMap.clear();
    this.hazardRings.length = 0;
    this.beaconDiamonds.length = 0;
    this.visorCones.clear();
    this.visorPings.clear();
    this.enemyMap.clear();

    // 1. Terrain & Zone Rings
    this.dynamicLayer.add(createTerrainMesh(world.campSafeRadius));

    // 2. Obstacles
    const obsAssets: Array<{ obs: Obstacle; node: THREE.Group }> = [];
    for (const obs of world.obstacles) {
      const node = createObstacleGreybox(obs);
      this.dynamicLayer.add(node);
      obsAssets.push({ obs, node });
    }

    // 3. Loot Nodes
    for (const loot of world.lootNodes) {
      const entry = createLootGreybox(loot);
      this.dynamicLayer.add(entry.root);
      this.lootMap.set(loot.id, entry);
    }

    // 4. Hardware Pickups + Visor Ping pillars
    for (const pickup of world.hardwarePickups) {
      const entry = createHardwarePickupMesh(pickup);
      this.dynamicLayer.add(entry.root);
      this.hardwareMap.set(pickup.id, { ...entry, pickup });

      const pingMat = new THREE.MeshBasicMaterial({
        color: PALETTE.techCyan,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ping = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 5.5, 10, 1, true), pingMat);
      ping.position.set(pickup.x, 2.75, pickup.z);
      ping.visible = !pickup.collected;
      this.visorLayer.add(ping);
      this.visorPings.set(pickup.id, ping);
    }

    // 5. Hazard Zones
    world.hazards.forEach((hazard, index) => {
      const entry = createHazardMesh(hazard);
      this.dynamicLayer.add(entry.root);
      this.hazardRings.push({ pulseRing: entry.pulseRing, phase: index * 1.1 });
    });

    // 6. Beacons
    this.rebuildBeacons(world.beacons);

    // 7. Enemies + Visor Sight Cones
    for (const enemy of world.enemies) {
      const entry = createEnemyGreybox(enemy);
      this.dynamicLayer.add(entry.root);
      this.enemyMap.set(enemy.id, {
        ...entry,
        lastX: enemy.x,
        lastZ: enemy.z,
      });

      const coneGeom = new THREE.CircleGeometry(
        enemy.sightRadius,
        18,
        -Math.PI / 2 - Math.PI / 5,
        (Math.PI / 5) * 2
      );
      coneGeom.rotateX(-Math.PI / 2);
      const coneMat = new THREE.MeshBasicMaterial({
        color: PALETTE.dangerRed,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const cone = new THREE.Mesh(coneGeom, coneMat);
      cone.position.set(enemy.x, 0.08, enemy.z);
      this.visorLayer.add(cone);
      this.visorCones.set(enemy.id, cone);
    }

    this.dynamicUpgradePromise = this.tryUpgradeDynamicAssets(epoch, obsAssets, world);
  }

  private async tryUpgradeDynamicAssets(
    epoch: number,
    obsAssets: Array<{ obs: Obstacle; node: THREE.Group }>,
    world: WorldState
  ): Promise<void> {
    if (!(await hasExternalAssetManifest())) {
      return;
    }

    for (const item of obsAssets) {
      if (epoch !== this.buildEpoch) return;
      const assetId = `prop_${item.obs.kind}`;
      const glb = await loadGltfAsset(assetId);
      if (glb && epoch === this.buildEpoch) {
        glb.scale.setScalar(item.obs.radius);
        item.node.clear();
        item.node.add(glb);
      }
    }

    for (const enemy of world.enemies) {
      if (epoch !== this.buildEpoch) return;
      const glb = await loadGltfAsset(`enemy_${enemy.kind}`);
      const slot = this.enemyMap.get(enemy.id);
      if (glb && slot && epoch === this.buildEpoch) {
        slot.root.clear();
        slot.root.add(glb);
        slot.root.add(slot.alertRing);
      }
    }

    for (const loot of world.lootNodes) {
      if (epoch !== this.buildEpoch) return;
      if (loot.tier >= 2) {
        const glb = await loadGltfAsset("loot_core");
        const slot = this.lootMap.get(loot.id);
        if (glb && slot && epoch === this.buildEpoch) {
          slot.spinner.clear();
          slot.spinner.add(glb);
        }
      }
    }
  }

  private rebuildBeacons(beacons: readonly Beacon[]): void {
    while (this.beaconLayer.children.length > 0) {
      const child = this.beaconLayer.children[0];
      if (!child) break;
      this.beaconLayer.remove(child);
      disposeTree(child);
    }
    this.beaconDiamonds.length = 0;

    for (const beacon of beacons) {
      const entry = createBeaconMesh(beacon);
      this.beaconLayer.add(entry.root);
      this.beaconDiamonds.push(entry.diamond);
    }
  }

  public syncWorldEntities(world: WorldState): void {
    for (const loot of world.lootNodes) {
      const entry = this.lootMap.get(loot.id);
      if (entry) {
        entry.root.visible = !loot.collected;
      }
    }
    for (const pickup of world.hardwarePickups) {
      const entry = this.hardwareMap.get(pickup.id);
      if (entry) {
        entry.root.visible = !pickup.collected;
      }
      const ping = this.visorPings.get(pickup.id);
      if (ping) {
        ping.visible = !pickup.collected;
      }
    }
    this.rebuildBeacons(world.beacons);
  }

  public updateDayVisuals(params: {
    visorActive: boolean;
    boyPos: { x: number; z: number };
    boyRotY: number;
    boyMoving: boolean;
    boyDashing: boolean;
    nearestPickupTarget: { x: number; z: number } | null;
    decoyPos: { x: number; z: number } | null;
    enemies: Array<{
      id: string;
      x: number;
      z: number;
      rotY: number;
      alert: boolean;
      stunned: boolean;
      disabled: boolean;
    }>;
    dt: number;
    elapsed: number;
  }): void {
    this.visorLayer.visible = params.visorActive;

    // Boy walk bounce & tilt
    if (params.boyMoving) {
      this.boyWalkPhase += params.dt * 14;
      this.boyVisual.position.y = Math.abs(Math.sin(this.boyWalkPhase)) * 0.14 + this.boyJumpOffset;
      this.boyVisual.rotation.z = Math.sin(this.boyWalkPhase) * 0.08;
      this.boyVisual.rotation.x = params.boyDashing ? 0.24 : 0.08;
    } else {
      this.boyVisual.position.y =
        this.boyVisual.position.y * Math.max(0, 1 - params.dt * 12) + this.boyJumpOffset;
      this.boyVisual.rotation.z *= Math.max(0, 1 - params.dt * 12);
      this.boyVisual.rotation.x *= Math.max(0, 1 - params.dt * 12);
    }
    if (this.boyJumpOffset > 0) {
      this.boyJumpOffset = Math.max(0, this.boyJumpOffset - params.dt * 1.8);
    }

    // Objective compass pointer toward nearest undiscovered hardware pickup
    if (params.nearestPickupTarget) {
      this.boyCompassPivot.visible = true;
      const dx = params.nearestPickupTarget.x - params.boyPos.x;
      const dz = params.nearestPickupTarget.z - params.boyPos.z;
      this.boyCompassPivot.rotation.y = Math.atan2(dx, dz);
      this.boyCompassPivot.position.y = 0.14 + Math.sin(params.elapsed * 5) * 0.04;
    } else {
      this.boyCompassPivot.visible = false;
    }

    for (const enemy of params.enemies) {
      const entry = this.enemyMap.get(enemy.id);
      if (entry) {
        entry.root.visible = !enemy.disabled;
        entry.root.position.set(enemy.x, enemy.stunned ? Math.abs(Math.sin(params.elapsed * 22)) * 0.08 : 0, enemy.z);
        entry.root.rotation.y = enemy.stunned ? enemy.rotY + Math.sin(params.elapsed * 26) * 0.35 : enemy.rotY;
        const ringMat = entry.alertRing.material;
        if (ringMat instanceof THREE.MeshBasicMaterial) {
          ringMat.color.setHex(enemy.stunned ? PALETTE.campWarm : enemy.alert ? PALETTE.dangerRed : PALETTE.campEmber);
          ringMat.opacity = enemy.stunned ? 0.9 : enemy.alert ? 0.85 : 0.25;
        }
        entry.alertRing.scale.setScalar(enemy.stunned ? 1.45 : enemy.alert ? 1.25 : 1.0);
      }
      const cone = this.visorCones.get(enemy.id);
      if (cone) {
        cone.visible = !enemy.disabled && !enemy.stunned;
        cone.position.set(enemy.x, 0.08, enemy.z);
        cone.rotation.y = enemy.rotY;
      }
    }

    if (params.decoyPos) {
      this.decoyMesh.visible = true;
      this.decoyMesh.position.set(params.decoyPos.x, 0, params.decoyPos.z);
      this.decoyMesh.rotation.y = params.elapsed * 3.5;
    } else {
      this.decoyMesh.visible = false;
    }

    if (params.boyDashing) {
      this.dashRing.visible = true;
      this.dashRing.position.set(params.boyPos.x, 0.12, params.boyPos.z);
      this.dashRing.scale.setScalar(1 + Math.sin(params.elapsed * 24) * 0.15);
    } else {
      this.dashRing.visible = false;
    }
  }

  public setLootCollected(lootId: string, collected: boolean): void {
    const entry = this.lootMap.get(lootId);
    if (entry) {
      entry.root.visible = !collected;
    }
  }

  public resetWorldStates(world: WorldState): void {
    for (const loot of world.lootNodes) {
      const entry = this.lootMap.get(loot.id);
      if (entry) {
        entry.root.visible = !loot.collected;
      }
    }
    for (const enemy of world.enemies) {
      const entry = this.enemyMap.get(enemy.id);
      if (entry) {
        entry.root.position.set(enemy.x, 0, enemy.z);
        entry.lastX = enemy.x;
        entry.lastZ = enemy.z;
      }
    }
  }

  public updateEnemies(enemies: ReplayEnemy[]): void {
    for (const enemy of enemies) {
      const entry = this.enemyMap.get(enemy.id);
      if (!entry) continue;

      const dx = enemy.x - entry.lastX;
      const dz = enemy.z - entry.lastZ;
      if (Math.hypot(dx, dz) > 0.005) {
        entry.root.rotation.y = Math.atan2(dx, dz);
      }
      entry.root.position.set(enemy.x, 0, enemy.z);
      entry.lastX = enemy.x;
      entry.lastZ = enemy.z;

      const ringMat = entry.alertRing.material;
      if (ringMat instanceof THREE.MeshBasicMaterial) {
        ringMat.opacity = enemy.alert ? 0.85 : 0.25;
        ringMat.color.setHex(enemy.alert ? PALETTE.dangerRed : PALETTE.campEmber);
      }
      entry.alertRing.scale.setScalar(enemy.alert ? 1.32 : 1.0);
      entry.eyeMat.emissiveIntensity = enemy.alert ? 3.2 : 1.5;
    }
  }

  public spawnEventEffect(event: ReplayEvent): void {
    const colorMap: Record<ReplayEvent["type"], number> = {
      hit: PALETTE.dangerRed,
      loot: PALETTE.techCyan,
      shield: PALETTE.techShield,
      stun: PALETTE.campWarm,
      hazard: PALETTE.campEmber,
      retreat: PALETTE.botLight,
      wrecked: PALETTE.campEmber,
    };

    const mat = new THREE.MeshBasicMaterial({
      color: colorMap[event.type],
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.55, 18), mat);
    mesh.position.set(event.x, 0.2, event.z);
    mesh.rotation.x = -Math.PI / 2;
    this.root.add(mesh);

    this.transientFx.push({
      mesh,
      age: 0,
      duration: 0.7,
      maxScale: event.type === "stun" || event.type === "wrecked" ? 4.2 : 2.8,
    });
  }

  public update(dt: number, elapsed: number): void {
    // Vivid campfire flame dance + rising ember sparks
    const flickerA = 1 + Math.sin(elapsed * 11.5) * 0.26 + Math.cos(elapsed * 18.2) * 0.14;
    const flickerB = 1 + Math.cos(elapsed * 13.7) * 0.3 + Math.sin(elapsed * 21.1) * 0.12;
    const flickerInner = 1 + Math.sin(elapsed * 16.4) * 0.32;
    this.flameA.scale.set(1 + Math.sin(elapsed * 8.2) * 0.1, flickerA, 1 + Math.cos(elapsed * 9.1) * 0.1);
    this.flameA.rotation.y = elapsed * 1.1;
    this.flameA.rotation.z = Math.sin(elapsed * 7.3) * 0.12;

    this.flameB.scale.set(1 + Math.cos(elapsed * 9.5) * 0.12, flickerB, 1);
    this.flameB.rotation.z = -0.14 + Math.cos(elapsed * 10.2) * 0.16;

    this.flameInner.scale.set(1, flickerInner, 1);
    const glowMat = this.fireGroundGlow.material;
    if (glowMat instanceof THREE.MeshBasicMaterial) {
      glowMat.opacity = 0.2 + Math.sin(elapsed * 10.5) * 0.08;
    }
    this.fireGroundGlow.scale.setScalar(1 + Math.sin(elapsed * 9.0) * 0.09);

    for (const spark of this.emberSparks) {
      const life = (elapsed * spark.speed + spark.phase) % 1;
      const swirl = spark.angle + life * 3.8;
      const radial = spark.radius + life * 0.28;
      spark.mesh.position.set(
        Math.cos(swirl) * radial,
        0.24 + life * 1.85,
        Math.sin(swirl) * radial
      );
      spark.mesh.scale.setScalar(Math.max(0.05, 1 - life * 0.85));
      const mat = spark.mesh.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = Math.sin(life * Math.PI) * 0.95;
      }
    }

    // Loot bob & spin
    let idx = 0;
    for (const [, entry] of this.lootMap) {
      if (entry.root.visible) {
        entry.spinner.rotation.y = elapsed * 1.6 + idx * 0.8;
        entry.spinner.position.y = 0.48 + Math.sin(elapsed * 2.5 + idx) * 0.08;
      }
      idx++;
    }

    // Hardware crystal float
    for (const [, entry] of this.hardwareMap) {
      if (entry.root.visible) {
        entry.crystal.rotation.y = elapsed * 1.4;
        entry.crystal.position.y = 0.68 + Math.sin(elapsed * 2.2) * 0.08;
      }
    }

    // Hazard pulse rings
    for (const haz of this.hazardRings) {
      const wave = 0.75 + 0.55 * ((elapsed * 0.9 + haz.phase) % 1);
      haz.pulseRing.scale.setScalar(wave);
      const mat = haz.pulseRing.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = Math.max(0.05, 0.75 * (1 - ((elapsed * 0.9 + haz.phase) % 1)));
      }
    }

    // Beacon floating diamonds
    this.beaconDiamonds.forEach((diamond, i) => {
      diamond.rotation.y = elapsed * 1.8 + i;
      diamond.position.y = 1.58 + Math.sin(elapsed * 2.6 + i) * 0.12;
    });

    // Transient event shockwaves
    for (let i = this.transientFx.length - 1; i >= 0; i--) {
      const fx = this.transientFx[i];
      if (!fx) continue;
      fx.age += dt;
      const progress = fx.age / fx.duration;
      if (progress >= 1) {
        this.root.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        if (fx.mesh.material instanceof THREE.Material) {
          fx.mesh.material.dispose();
        }
        this.transientFx.splice(i, 1);
      } else {
        const scale = 1 + progress * fx.maxScale;
        fx.mesh.scale.setScalar(scale);
        const mat = fx.mesh.material;
        if (mat instanceof THREE.MeshBasicMaterial) {
          mat.opacity = 0.9 * (1 - progress);
        }
      }
    }
    // Burst particles
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      if (!p) continue;
      p.age += dt;
      const progress = p.age / p.duration;
      if (progress >= 1) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        if (p.mesh.material instanceof THREE.Material) {
          p.mesh.material.dispose();
        }
        this.burstParticles.splice(i, 1);
      } else {
        p.vy -= p.gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y = Math.max(0.04, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 5;
        p.mesh.scale.setScalar(Math.max(0.1, 1 - progress * 0.85));
        const mat = p.mesh.material;
        if (mat instanceof THREE.MeshBasicMaterial) {
          mat.opacity = 1 - progress;
        }
      }
    }
  }

  public dispose(): void {
    while (this.burstParticles.length > 0) {
      const p = this.burstParticles.pop();
      if (p) {
        this.root.remove(p.mesh);
        p.mesh.geometry.dispose();
        if (p.mesh.material instanceof THREE.Material) {
          p.mesh.material.dispose();
        }
      }
    }
    while (this.transientFx.length > 0) {
      const fx = this.transientFx.pop();
      if (fx) {
        this.root.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        if (fx.mesh.material instanceof THREE.Material) {
          fx.mesh.material.dispose();
        }
      }
    }
    disposeTree(this.root);
  }
}
