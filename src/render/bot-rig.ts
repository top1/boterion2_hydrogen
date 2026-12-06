import * as THREE from "three";
import { HardwareId, SocketName } from "../contracts";
import { loadGltfAsset } from "./asset-loader";
import { PALETTE } from "./palette";

const REQUIRED_SOCKETS: readonly SocketName[] = [
  "SOCKET_HEAD",
  "SOCKET_LEFT_ARM",
  "SOCKET_RIGHT_ARM",
  "SOCKET_BACK",
];

const HARDWARE_SOCKET_MAP: Record<HardwareId, SocketName> = {
  sensor_thermal: "SOCKET_HEAD",
  sensor_material: "SOCKET_HEAD",
  cpu_tactical: "SOCKET_BACK",
  module_shield: "SOCKET_LEFT_ARM",
  module_heavy_arm: "SOCKET_RIGHT_ARM",
};

function makeFlatMaterial(
  color: number,
  options?: {
    emissive?: number;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: options?.roughness ?? 0.65,
    metalness: options?.metalness ?? 0.25,
    emissive: options?.emissive ?? 0x000000,
    emissiveIntensity: options?.emissiveIntensity ?? 0,
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
    side: options?.side ?? THREE.FrontSide,
  });
}

function addShadowMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) {
    mesh.rotation.set(rot[0], rot[1], rot[2]);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function disposeObjectSubtree(root: THREE.Object3D): void {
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

function createGreyboxChassis(): {
  chassis: THREE.Group;
  sockets: Record<SocketName, THREE.Object3D>;
  baseLeftArm: THREE.Object3D;
  baseRightArm: THREE.Object3D;
  chestCoreMat: THREE.MeshStandardMaterial;
} {
  const chassis = new THREE.Group();
  chassis.name = "bot_chassis_greybox";

  const darkMat = makeFlatMaterial(PALETTE.botDark, { roughness: 0.72, metalness: 0.45 });
  const midMat = makeFlatMaterial(PALETTE.botMid, { roughness: 0.58, metalness: 0.42 });
  const lightMat = makeFlatMaterial(PALETTE.botLight, { roughness: 0.48, metalness: 0.35 });
  const accentMat = makeFlatMaterial(PALETTE.campWarm, { roughness: 0.52, metalness: 0.2 });
  const visorMat = makeFlatMaterial(PALETTE.terrainDeep, { roughness: 0.3, metalness: 0.6 });
  const eyeMat = makeFlatMaterial(PALETTE.techCyan, {
    emissive: PALETTE.techCyan,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const chestCoreMat = makeFlatMaterial(PALETTE.techCyan, {
    emissive: PALETTE.techCyan,
    emissiveIntensity: 1.2,
    roughness: 0.25,
  });

  // Grounded treads / feet (y >= 0, resting cleanly on y = 0)
  addShadowMesh(chassis, new THREE.BoxGeometry(0.24, 0.28, 0.68), darkMat, [0.33, 0.14, 0]);
  addShadowMesh(chassis, new THREE.BoxGeometry(0.24, 0.28, 0.68), darkMat, [-0.33, 0.14, 0]);
  // Tread roller hubs
  for (const xSign of [-1, 1]) {
    for (const zOff of [-0.22, 0.22]) {
      addShadowMesh(
        chassis,
        new THREE.CylinderGeometry(0.11, 0.11, 0.28, 8),
        midMat,
        [xSign * 0.33, 0.12, zOff],
        [0, 0, Math.PI / 2]
      );
    }
  }
  // Axle
  addShadowMesh(
    chassis,
    new THREE.CylinderGeometry(0.08, 0.08, 0.62, 8),
    midMat,
    [0, 0.22, 0],
    [0, 0, Math.PI / 2]
  );

  // Waist & Main Torso
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.26, 0.32, 0.18, 8), darkMat, [0, 0.35, 0]);
  addShadowMesh(chassis, new THREE.BoxGeometry(0.76, 0.62, 0.56), midMat, [0, 0.72, 0]);
  // Front chest plate (+Z)
  addShadowMesh(chassis, new THREE.BoxGeometry(0.62, 0.46, 0.12), lightMat, [0, 0.74, 0.27]);
  // Warm scrap stripe on chest
  addShadowMesh(chassis, new THREE.BoxGeometry(0.64, 0.09, 0.14), accentMat, [0, 0.87, 0.27]);
  // Glowing chest core
  addShadowMesh(
    chassis,
    new THREE.CylinderGeometry(0.11, 0.11, 0.08, 6),
    chestCoreMat,
    [0, 0.67, 0.33],
    [Math.PI / 2, 0, 0]
  );

  // Headlamp bezel on upper chest (+Z)
  addShadowMesh(
    chassis,
    new THREE.CylinderGeometry(0.085, 0.105, 0.12, 8),
    darkMat,
    [0, 1.01, 0.28],
    [Math.PI / 2, 0, 0]
  );
  addShadowMesh(
    chassis,
    new THREE.CylinderGeometry(0.06, 0.06, 0.04, 8),
    makeFlatMaterial(PALETTE.spotlightBeam, {
      emissive: PALETTE.spotlightBeam,
      emissiveIntensity: 1.5,
    }),
    [0, 1.01, 0.34],
    [Math.PI / 2, 0, 0]
  );

  // Shoulder mounts
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.11, 0.11, 0.16, 8), darkMat, [0.46, 0.82, 0.02], [0, 0, Math.PI / 2]);
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.11, 0.11, 0.16, 8), darkMat, [-0.46, 0.82, 0.02], [0, 0, Math.PI / 2]);

  // Base arms (shown when no arm module is mounted)
  const baseLeftArm = new THREE.Group();
  baseLeftArm.name = "base_left_arm";
  baseLeftArm.position.set(0.54, 0.82, 0.02);
  addShadowMesh(baseLeftArm, new THREE.BoxGeometry(0.14, 0.36, 0.14), midMat, [0.02, -0.16, 0]);
  addShadowMesh(baseLeftArm, new THREE.BoxGeometry(0.12, 0.12, 0.18), darkMat, [0.02, -0.36, 0.04]);
  chassis.add(baseLeftArm);

  const baseRightArm = new THREE.Group();
  baseRightArm.name = "base_right_arm";
  baseRightArm.position.set(-0.54, 0.82, 0.02);
  addShadowMesh(baseRightArm, new THREE.BoxGeometry(0.14, 0.36, 0.14), midMat, [-0.02, -0.16, 0]);
  addShadowMesh(baseRightArm, new THREE.BoxGeometry(0.12, 0.12, 0.18), darkMat, [-0.02, -0.36, 0.04]);
  chassis.add(baseRightArm);

  // Neck & Head
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.14, 0.18, 0.12, 8), darkMat, [0, 1.08, 0]);
  addShadowMesh(chassis, new THREE.BoxGeometry(0.54, 0.38, 0.44), lightMat, [0, 1.32, 0.02]);
  // Visor face (+Z)
  addShadowMesh(chassis, new THREE.BoxGeometry(0.42, 0.22, 0.06), visorMat, [0, 1.32, 0.23]);
  // Expressive Eyes
  addShadowMesh(chassis, new THREE.BoxGeometry(0.1, 0.08, 0.04), eyeMat, [0.1, 1.33, 0.26]);
  addShadowMesh(chassis, new THREE.BoxGeometry(0.1, 0.08, 0.04), eyeMat, [-0.1, 1.33, 0.26]);
  // Small ear bolts
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.07, 0.07, 0.08, 6), accentMat, [0.29, 1.32, 0.02], [0, 0, Math.PI / 2]);
  addShadowMesh(chassis, new THREE.CylinderGeometry(0.07, 0.07, 0.08, 6), accentMat, [-0.29, 1.32, 0.02], [0, 0, Math.PI / 2]);

  // Required Sockets
  const socketHead = new THREE.Group();
  socketHead.name = "SOCKET_HEAD";
  socketHead.position.set(0, 1.52, 0.04);
  chassis.add(socketHead);

  const socketLeftArm = new THREE.Group();
  socketLeftArm.name = "SOCKET_LEFT_ARM";
  socketLeftArm.position.set(0.55, 0.82, 0.04);
  chassis.add(socketLeftArm);

  const socketRightArm = new THREE.Group();
  socketRightArm.name = "SOCKET_RIGHT_ARM";
  socketRightArm.position.set(-0.55, 0.82, 0.04);
  chassis.add(socketRightArm);

  const socketBack = new THREE.Group();
  socketBack.name = "SOCKET_BACK";
  socketBack.position.set(0, 0.8, -0.32);
  chassis.add(socketBack);

  return {
    chassis,
    sockets: {
      SOCKET_HEAD: socketHead,
      SOCKET_LEFT_ARM: socketLeftArm,
      SOCKET_RIGHT_ARM: socketRightArm,
      SOCKET_BACK: socketBack,
    },
    baseLeftArm,
    baseRightArm,
    chestCoreMat,
  };
}

function createGreyboxHardwarePart(hardwareId: HardwareId): THREE.Group {
  const group = new THREE.Group();
  group.name = `part_${hardwareId}`;

  const darkMat = makeFlatMaterial(PALETTE.botDark, { roughness: 0.65, metalness: 0.5 });
  const midMat = makeFlatMaterial(PALETTE.botMid, { roughness: 0.55, metalness: 0.45 });
  const lightMat = makeFlatMaterial(PALETTE.botLight, { roughness: 0.4, metalness: 0.35 });
  const warmMat = makeFlatMaterial(PALETTE.campWarm, { roughness: 0.45, metalness: 0.25 });

  switch (hardwareId) {
    case "sensor_thermal": {
      const thermalLensMat = makeFlatMaterial(PALETTE.campEmber, {
        emissive: PALETTE.campEmber,
        emissiveIntensity: 1.6,
      });
      addShadowMesh(group, new THREE.BoxGeometry(0.18, 0.16, 0.24), darkMat, [0, 0.08, 0.02]);
      addShadowMesh(group, new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8), warmMat, [0, 0.09, 0.15], [Math.PI / 2, 0, 0]);
      addShadowMesh(group, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 8), thermalLensMat, [0, 0.09, 0.21], [Math.PI / 2, 0, 0]);
      addShadowMesh(group, new THREE.BoxGeometry(0.05, 0.12, 0.05), warmMat, [0.06, 0.2, -0.04]);
      break;
    }

    case "sensor_material": {
      const cyanGlow = makeFlatMaterial(PALETTE.techCyan, {
        emissive: PALETTE.techCyan,
        emissiveIntensity: 1.7,
      });
      addShadowMesh(group, new THREE.CylinderGeometry(0.05, 0.08, 0.16, 6), darkMat, [0, 0.08, 0]);
      const dishGroup = new THREE.Group();
      dishGroup.name = "scanner_rotor";
      dishGroup.position.set(0, 0.22, 0);
      addShadowMesh(dishGroup, new THREE.ConeGeometry(0.16, 0.12, 8), lightMat, [0, 0, 0.04], [-Math.PI / 2.4, 0, 0]);
      addShadowMesh(dishGroup, new THREE.OctahedronGeometry(0.065, 0), cyanGlow, [0, 0.03, 0.12]);
      group.add(dishGroup);
      break;
    }

    case "cpu_tactical": {
      const backMat = makeFlatMaterial(PALETTE.terrainMoss, { roughness: 0.6, metalness: 0.4 });
      const dataGlow = makeFlatMaterial(PALETTE.techCyan, {
        emissive: PALETTE.techCyan,
        emissiveIntensity: 1.5,
      });
      const tipGlow = makeFlatMaterial(PALETTE.techShield, {
        emissive: PALETTE.techShield,
        emissiveIntensity: 1.5,
      });
      addShadowMesh(group, new THREE.BoxGeometry(0.56, 0.56, 0.28), backMat, [0, 0.04, -0.14]);
      addShadowMesh(group, new THREE.BoxGeometry(0.42, 0.4, 0.06), lightMat, [0, 0.04, -0.3]);
      // Cooling fins & data tubes
      for (const xPos of [-0.16, 0, 0.16]) {
        addShadowMesh(group, new THREE.BoxGeometry(0.06, 0.44, 0.08), midMat, [xPos, 0.06, -0.32]);
      }
      addShadowMesh(group, new THREE.CylinderGeometry(0.04, 0.04, 0.36, 6), dataGlow, [0.22, 0.28, -0.14]);
      addShadowMesh(group, new THREE.CylinderGeometry(0.04, 0.04, 0.36, 6), dataGlow, [-0.22, 0.28, -0.14]);
      // High comms spire visible from front
      addShadowMesh(group, new THREE.CylinderGeometry(0.025, 0.035, 0.65, 6), darkMat, [0.24, 0.48, -0.12]);
      addShadowMesh(group, new THREE.OctahedronGeometry(0.07, 0), tipGlow, [0.24, 0.84, -0.12]);
      break;
    }

    case "module_shield": {
      const shieldGlow = makeFlatMaterial(PALETTE.techShield, {
        emissive: PALETTE.techShield,
        emissiveIntensity: 1.1,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      // Emitter arm + buckler frame
      addShadowMesh(group, new THREE.BoxGeometry(0.18, 0.34, 0.18), darkMat, [0.06, -0.12, 0.02]);
      addShadowMesh(group, new THREE.BoxGeometry(0.16, 0.22, 0.26), lightMat, [0.14, -0.14, 0.16]);
      // Hex energy shield plate & aligned emitter frame angled toward front-left
      const bucklerGroup = new THREE.Group();
      bucklerGroup.position.set(0.24, -0.1, 0.24);
      bucklerGroup.rotation.set(0.15, 0.65, 0);
      const buckler = addShadowMesh(
        bucklerGroup,
        new THREE.CylinderGeometry(0.35, 0.35, 0.04, 6),
        shieldGlow,
        [0, 0, 0],
        [Math.PI / 2, 0, 0]
      );
      buckler.castShadow = false;
      addShadowMesh(
        bucklerGroup,
        new THREE.TorusGeometry(0.35, 0.032, 6, 6),
        midMat,
        [0, 0, 0],
        [0, 0, Math.PI / 6]
      );
      group.add(bucklerGroup);
      break;
    }

    case "module_heavy_arm": {
      const powerCoilMat = makeFlatMaterial(PALETTE.techCyan, {
        emissive: PALETTE.techCyan,
        emissiveIntensity: 1.3,
      });
      // Heavy pauldron + hydraulic arm + claw
      addShadowMesh(group, new THREE.BoxGeometry(0.28, 0.26, 0.28), warmMat, [-0.08, 0.02, 0]);
      addShadowMesh(group, new THREE.BoxGeometry(0.2, 0.38, 0.22), darkMat, [-0.14, -0.22, 0.06], [0.28, 0, 0]);
      addShadowMesh(group, new THREE.CylinderGeometry(0.06, 0.06, 0.24, 6), powerCoilMat, [-0.14, -0.18, 0.18], [0.28, 0, 0]);
      addShadowMesh(group, new THREE.BoxGeometry(0.24, 0.16, 0.34), midMat, [-0.14, -0.38, 0.24]);
      // Dual pincer jaws pointing +Z
      addShadowMesh(group, new THREE.BoxGeometry(0.07, 0.12, 0.24), lightMat, [-0.22, -0.38, 0.48], [0, -0.18, 0]);
      addShadowMesh(group, new THREE.BoxGeometry(0.07, 0.12, 0.24), lightMat, [-0.06, -0.38, 0.48], [0, 0.18, 0]);
      break;
    }
  }

  return group;
}

export class BotRig {
  public readonly root: THREE.Group;
  private chassisGroup: THREE.Group | null = null;
  private sockets: Record<SocketName, THREE.Object3D>;
  private baseLeftArm: THREE.Object3D | null = null;
  private baseRightArm: THREE.Object3D | null = null;
  private chestCoreMat: THREE.MeshStandardMaterial | null = null;

  private readonly spotlight: THREE.SpotLight;
  private readonly spotlightTarget: THREE.Object3D;
  private readonly nightBodyFill: THREE.PointLight;
  private readonly beamCone: THREE.Mesh;
  private readonly shieldDome: THREE.Mesh;
  private readonly hitFlashRing: THREE.Mesh;

  private mountedHardware: HardwareId[] = [];
  private readonly mountedNodes = new Map<HardwareId, THREE.Object3D>();
  private syncEpoch = 0;
  private usingExternalGlb = false;

  private shieldTimer = 0;
  private hitTimer = 0;
  private walkPhase = 0;

  private constructor() {
    this.root = new THREE.Group();
    this.root.name = "bot_rig_root";

    // Initialize fallback greybox chassis immediately so BotRig is valid synchronously
    const greybox = createGreyboxChassis();
    this.chassisGroup = greybox.chassis;
    this.sockets = greybox.sockets;
    this.baseLeftArm = greybox.baseLeftArm;
    this.baseRightArm = greybox.baseRightArm;
    this.chestCoreMat = greybox.chestCoreMat;
    this.root.add(greybox.chassis);

    // Night headlamp spotlight (faces +Z in bot local coordinates)
    this.spotlight = new THREE.SpotLight(PALETTE.spotlightBeam, 0, 26, Math.PI / 5.2, 0.52, 1.35);
    this.spotlight.position.set(0, 1.08, 0.42);
    this.spotlight.castShadow = true;
    this.spotlight.shadow.mapSize.set(1024, 1024);
    this.spotlight.shadow.camera.near = 0.5;
    this.spotlight.shadow.camera.far = 26;
    this.spotlight.shadow.bias = -0.0005;

    this.spotlightTarget = new THREE.Object3D();
    this.spotlightTarget.position.set(0, 0, 8.5);
    this.root.add(this.spotlight);
    this.root.add(this.spotlightTarget);
    this.spotlight.target = this.spotlightTarget;

    // Subtle night self-illumination so the bot chassis remains readable against dark terrain
    this.nightBodyFill = new THREE.PointLight(PALETTE.botLight, 0, 4.2, 1.8);
    this.nightBodyFill.position.set(0, 1.55, 0.55);
    this.root.add(this.nightBodyFill);

    // Subtle volumetric headlight cone mesh for night contrast
    const coneLength = 10.5;
    const coneRadius = Math.tan(Math.PI / 6.2) * coneLength;
    const coneGeom = new THREE.ConeGeometry(coneRadius, coneLength, 16, 1, true);
    coneGeom.translate(0, -coneLength / 2, 0);
    coneGeom.rotateX(-Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: PALETTE.spotlightBeam,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.beamCone = new THREE.Mesh(coneGeom, coneMat);
    this.beamCone.position.set(0, 1.0, 0.4);
    this.beamCone.rotation.x = 0.11;
    this.beamCone.visible = false;
    this.root.add(this.beamCone);

    // Shield pulse dome
    const domeMat = new THREE.MeshBasicMaterial({
      color: PALETTE.techShield,
      transparent: true,
      opacity: 0,
      wireframe: true,
      depthWrite: false,
    });
    this.shieldDome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.18, 1), domeMat);
    this.shieldDome.position.set(0, 0.85, 0);
    this.shieldDome.visible = false;
    this.root.add(this.shieldDome);

    // Hit flash ring
    const hitMat = new THREE.MeshBasicMaterial({
      color: PALETTE.dangerRed,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hitFlashRing = new THREE.Mesh(new THREE.RingGeometry(0.65, 1.05, 16), hitMat);
    this.hitFlashRing.rotation.x = -Math.PI / 2;
    this.hitFlashRing.position.set(0, 0.08, 0);
    this.hitFlashRing.visible = false;
    this.root.add(this.hitFlashRing);
  }

  public static async create(): Promise<BotRig> {
    const rig = new BotRig();
    await rig.tryLoadExternalChassis();
    return rig;
  }

  private async tryLoadExternalChassis(): Promise<void> {
    const loaded = await loadGltfAsset("bot_chassis");
    if (!loaded) {
      return;
    }

    // Extract required SOCKET_* nodes (or create defensive anchors if missing)
    const nextSockets: Partial<Record<SocketName, THREE.Object3D>> = {};
    const defaults: Record<SocketName, [number, number, number]> = {
      SOCKET_HEAD: [0, 1.52, 0.04],
      SOCKET_LEFT_ARM: [0.55, 0.82, 0.04],
      SOCKET_RIGHT_ARM: [-0.55, 0.82, 0.04],
      SOCKET_BACK: [0, 0.8, -0.32],
    };

    for (const socketName of REQUIRED_SOCKETS) {
      const found = loaded.getObjectByName(socketName);
      if (found) {
        nextSockets[socketName] = found;
      } else {
        const fallback = new THREE.Group();
        fallback.name = socketName;
        const pos = defaults[socketName];
        fallback.position.set(pos[0], pos[1], pos[2]);
        loaded.add(fallback);
        nextSockets[socketName] = fallback;
      }
    }

    if (this.chassisGroup) {
      this.root.remove(this.chassisGroup);
      disposeObjectSubtree(this.chassisGroup);
    }

    this.chassisGroup = loaded;
    this.baseLeftArm = null;
    this.baseRightArm = null;
    this.chestCoreMat = null;
    this.usingExternalGlb = true;
    this.sockets = {
      SOCKET_HEAD: nextSockets.SOCKET_HEAD ?? new THREE.Group(),
      SOCKET_LEFT_ARM: nextSockets.SOCKET_LEFT_ARM ?? new THREE.Group(),
      SOCKET_RIGHT_ARM: nextSockets.SOCKET_RIGHT_ARM ?? new THREE.Group(),
      SOCKET_BACK: nextSockets.SOCKET_BACK ?? new THREE.Group(),
    };
    this.root.add(loaded);

    if (this.mountedHardware.length > 0) {
      await this.syncHardware(this.mountedHardware);
    }
  }

  public getSocketNames(): SocketName[] {
    return [...REQUIRED_SOCKETS];
  }

  public getMountedHardware(): HardwareId[] {
    return [...this.mountedHardware];
  }

  public isUsingExternalAssets(): boolean {
    return this.usingExternalGlb;
  }

  public setNightMode(isNight: boolean): void {
    this.spotlight.intensity = isNight ? 44 : 0;
    this.nightBodyFill.intensity = isNight ? 2.4 : 0;
    this.beamCone.visible = isNight;
  }

  public async syncHardware(installed: HardwareId[]): Promise<void> {
    const epoch = ++this.syncEpoch;
    const uniqueInstalled = Array.from(new Set(installed));

    // Pre-load any external GLBs first
    const loadedParts = await Promise.all(
      uniqueInstalled.map(async (id) => {
        const external = await loadGltfAsset(`part_${id}`);
        return { id, node: external ?? createGreyboxHardwarePart(id) };
      })
    );

    if (epoch !== this.syncEpoch) {
      // A newer syncHardware call superseded this one
      for (const item of loadedParts) {
        disposeObjectSubtree(item.node);
      }
      return;
    }

    // Clear previous mounted parts
    for (const [, prevNode] of this.mountedNodes) {
      prevNode.parent?.remove(prevNode);
      disposeObjectSubtree(prevNode);
    }
    this.mountedNodes.clear();

    const hasBothHeadSensors =
      uniqueInstalled.includes("sensor_thermal") && uniqueInstalled.includes("sensor_material");

    for (const { id, node } of loadedParts) {
      const socketName = HARDWARE_SOCKET_MAP[id];
      const socket = this.sockets[socketName];
      node.name = `part_${id}`;

      // Keep dual head sensors separated in greybox mode; Blender .glb parts are designed coaxially on SOCKET_HEAD
      if (socketName === "SOCKET_HEAD" && !this.usingExternalGlb) {
        if (id === "sensor_thermal") {
          node.position.set(hasBothHeadSensors ? 0.17 : 0, 0, 0.02);
        } else if (id === "sensor_material") {
          node.position.set(hasBothHeadSensors ? -0.17 : 0, 0, -0.02);
        }
      }

      socket.add(node);
      this.mountedNodes.set(id, node);
    }

    // Hide greybox stub arms when arm modules are mounted so arms look cleanly replaced
    if (this.baseLeftArm) {
      this.baseLeftArm.visible = !uniqueInstalled.includes("module_shield");
    }
    if (this.baseRightArm) {
      this.baseRightArm.visible = !uniqueInstalled.includes("module_heavy_arm");
    }

    this.mountedHardware = uniqueInstalled;
  }

  public triggerEffect(type: "shield" | "hit" | "loot" | "stun" | "hazard" | "retreat" | "wrecked"): void {
    if (type === "shield") {
      this.shieldTimer = 1.6;
    } else if (type === "hit" || type === "hazard" || type === "wrecked") {
      this.hitTimer = 0.65;
    }
  }

  public update(dt: number, elapsed: number, isMoving = false): void {
    // Subtle movement bob & head scanner spin
    if (isMoving) {
      this.walkPhase += dt * 10;
      if (this.chassisGroup) {
        this.chassisGroup.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.045;
        this.chassisGroup.rotation.z = Math.sin(this.walkPhase) * 0.03;
      }
    } else if (this.chassisGroup) {
      this.chassisGroup.position.y *= Math.max(0, 1 - dt * 10);
      this.chassisGroup.rotation.z *= Math.max(0, 1 - dt * 10);
    }

    const materialNode = this.mountedNodes.get("sensor_material");
    if (materialNode) {
      const rotor = materialNode.getObjectByName("scanner_rotor");
      if (rotor) {
        rotor.rotation.y = elapsed * 2.2;
      }
    }

    if (this.chestCoreMat) {
      this.chestCoreMat.emissiveIntensity = 1.1 + Math.sin(elapsed * 3.5) * 0.25;
    }

    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      this.shieldDome.visible = true;
      this.shieldDome.rotation.y += dt * 1.4;
      const mat = this.shieldDome.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = Math.min(0.45, this.shieldTimer * 0.35);
      }
    } else {
      this.shieldDome.visible = false;
    }

    if (this.hitTimer > 0) {
      this.hitTimer = Math.max(0, this.hitTimer - dt);
      this.hitFlashRing.visible = true;
      const scale = 1 + (0.65 - this.hitTimer) * 1.5;
      this.hitFlashRing.scale.set(scale, scale, 1);
      const mat = this.hitFlashRing.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = Math.min(0.8, this.hitTimer * 1.2);
      }
    } else {
      this.hitFlashRing.visible = false;
    }
  }

  public dispose(): void {
    this.spotlight.dispose();
    this.nightBodyFill.dispose();
    this.beamCone.geometry.dispose();
    if (this.beamCone.material instanceof THREE.Material) {
      this.beamCone.material.dispose();
    }
    this.shieldDome.geometry.dispose();
    if (this.shieldDome.material instanceof THREE.Material) {
      this.shieldDome.material.dispose();
    }
    this.hitFlashRing.geometry.dispose();
    if (this.hitFlashRing.material instanceof THREE.Material) {
      this.hitFlashRing.material.dispose();
    }
    if (this.chassisGroup) {
      disposeObjectSubtree(this.chassisGroup);
    }
    for (const [, node] of this.mountedNodes) {
      disposeObjectSubtree(node);
    }
    this.mountedNodes.clear();
  }
}
