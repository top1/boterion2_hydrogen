import {
  BotMindState,
  BotMindStateSchema,
  BotScript,
  BotScriptSchema,
  CAMP_CENTER,
  CAMP_SAFE_RADIUS,
  CapabilityManifest,
  CapabilityManifestSchema,
  DEFAULT_STARTER_SCRIPT,
  GadgetId,
  HARDWARE_CATALOG,
  HardwareId,
  MorningReport,
  MorningReportSchema,
  NavCell,
  NightResult,
  NightResultSchema,
  ReplayEnemy,
  ReplayEvent,
  ReplayFrame,
  ResourceInventory,
  Vec2,
  WORLD_HALF,
  WORLD_SIZE,
  WorldState,
  WorldStateSchema,
  ZoneId,
} from "../contracts";

export interface MockDemoScenario {
  seed: number;
  worldState: WorldState;
  nightResult: NightResult;
  botScript: BotScript;
  capabilityManifest: CapabilityManifest;
  morningReport: MorningReport;
  botMindState: BotMindState;
  inventory: ResourceInventory;
  unlockedGadgets: GadgetId[];
  discoveredHardware: HardwareId[];
  installedHardware: HardwareId[];
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function zoneForRadius(r: number): ZoneId {
  if (r <= 14) return 1;
  if (r <= 24) return 2;
  return 3;
}

function buildCapabilityManifest(installed: HardwareId[]): CapabilityManifest {
  const sensors = new Set<CapabilityManifest["unlockedSensors"][number]>([
    "self.hpPct",
    "self.batteryPct",
    "self.cargoFree",
    "self.distToCamp",
    "nearestObjectDist",
  ]);
  const actions = new Set<CapabilityManifest["unlockedActions"][number]>([
    "retreatToCamp",
    "moveToBeacon",
    "collectNearest",
    "wander",
  ]);

  let maxRules = 4;
  let maxConditionsPerRule = 1;
  let maxHp = 100;
  let cargoCapacity = 4;
  let collectTimeFactor = 1;
  let speechTier: 1 | 2 | 3 = 1;

  for (const id of installed) {
    const spec = HARDWARE_CATALOG[id];
    for (const s of spec.unlockedSensors) sensors.add(s);
    for (const a of spec.unlockedActions) actions.add(a);
    maxRules += spec.statBonuses.maxRulesBonus ?? 0;
    maxConditionsPerRule += spec.statBonuses.maxConditionsPerRuleBonus ?? 0;
    maxHp += spec.statBonuses.maxHpBonus ?? 0;
    cargoCapacity += spec.statBonuses.cargoSlotsBonus ?? 0;
    if (spec.statBonuses.collectTimeMultiplier !== undefined) {
      collectTimeFactor *= spec.statBonuses.collectTimeMultiplier;
    }
    if (spec.statBonuses.minSpeechTier !== undefined && spec.statBonuses.minSpeechTier > speechTier) {
      speechTier = spec.statBonuses.minSpeechTier;
    }
  }

  return CapabilityManifestSchema.parse({
    installedHardware: [...installed],
    unlockedSensors: [...sensors],
    unlockedActions: [...actions],
    maxRules,
    maxConditionsPerRule,
    maxHp,
    maxBattery: 300,
    speed: 2.5,
    cargoCapacity,
    collectTimeFactor,
    speechTier,
  });
}

function createDemoWorld(seed: number): WorldState {
  const rng = createMulberry32(seed);
  const navGrid: NavCell[][] = Array.from({ length: WORLD_SIZE }, () =>
    Array.from({ length: WORLD_SIZE }, () => "walkable" as const)
  );

  // Hand-curated scenic anchors + seeded variation so the camp & routes are crisp and obstacle-free
  const obstacles: WorldState["obstacles"] = [
    { id: "obs_z1_rock_1", x: 5.5, z: -7.5, radius: 1.15, kind: "rock", zone: 1 },
    { id: "obs_z1_tree_1", x: -8.0, z: -5.5, radius: 1.0, kind: "tree", zone: 1 },
    { id: "obs_z1_ruin_1", x: -6.2, z: 7.4, radius: 1.25, kind: "ruin", zone: 1 },
    { id: "obs_z1_tree_2", x: 10.5, z: 1.5, radius: 0.95, kind: "tree", zone: 1 },
    { id: "obs_z2_ruin_1", x: 13.5, z: 10.5, radius: 1.4, kind: "ruin", zone: 2 },
    { id: "obs_z2_rock_1", x: -12.5, z: 15.5, radius: 1.3, kind: "rock", zone: 2 },
    { id: "obs_z2_tree_1", x: -17.5, z: -6.5, radius: 1.1, kind: "tree", zone: 2 },
    { id: "obs_z2_ruin_2", x: 6.5, z: -17.5, radius: 1.45, kind: "ruin", zone: 2 },
    { id: "obs_z3_ruin_1", x: 22.5, z: -13.5, radius: 1.6, kind: "ruin", zone: 3 },
    { id: "obs_z3_rock_1", x: -22.5, z: 17.5, radius: 1.55, kind: "rock", zone: 3 },
    { id: "obs_z3_rock_2", x: -18.5, z: -20.5, radius: 1.5, kind: "rock", zone: 3 },
  ];

  // Add seeded ambient obstacles away from camp and bot corridor
  const kinds: Array<"rock" | "ruin" | "tree"> = ["rock", "ruin", "tree"];
  for (let i = 0; i < 16; i++) {
    const angle = rng() * Math.PI * 2;
    const radius = 8 + rng() * 21;
    const ox = Math.round((Math.cos(angle) * radius) * 10) / 10;
    const oz = Math.round((Math.sin(angle) * radius) * 10) / 10;
    // Keep clear of camp and main B1/B2 sightseeing corridor
    if (Math.hypot(ox, oz) < 6.8) continue;
    if (ox > -2 && ox < 12 && oz > 0 && oz < 10) continue;
    const kind = kinds[i % kinds.length] ?? "rock";
    obstacles.push({
      id: `obs_seed_${i + 1}`,
      x: clamp(ox, -29, 29),
      z: clamp(oz, -29, 29),
      radius: 0.9 + rng() * 0.65,
      kind,
      zone: zoneForRadius(Math.hypot(ox, oz)),
    });
  }

  const hazards: WorldState["hazards"] = [
    { id: "haz_1", x: 11.5, z: 13.5, radius: 2.4, damagePerTick: 4, slowFactor: 0.4, zone: 2 },
    { id: "haz_2", x: -15.5, z: 4.5, radius: 2.6, damagePerTick: 5, slowFactor: 0.4, zone: 2 },
    { id: "haz_3", x: 16.0, z: -21.0, radius: 3.0, damagePerTick: 7, slowFactor: 0.4, zone: 3 },
    { id: "haz_4", x: -21.0, z: -15.0, radius: 2.8, damagePerTick: 7, slowFactor: 0.4, zone: 3 },
  ];

  // Populate navGrid
  for (let gx = 0; gx < WORLD_SIZE; gx++) {
    const row = navGrid[gx];
    if (!row) continue;
    for (let gz = 0; gz < WORLD_SIZE; gz++) {
      const wx = gx - WORLD_HALF + 0.5;
      const wz = gz - WORLD_HALF + 0.5;
      let cell: NavCell = "walkable";
      for (const obs of obstacles) {
        if (dist2D(wx, wz, obs.x, obs.z) <= obs.radius + 0.35) {
          cell = "blocked";
          break;
        }
      }
      if (cell === "walkable") {
        for (const haz of hazards) {
          if (dist2D(wx, wz, haz.x, haz.z) <= haz.radius) {
            cell = "hazard";
            break;
          }
        }
      }
      row[gz] = cell;
    }
  }

  const lootNodes: WorldState["lootNodes"] = [
    { id: "loot_1", x: 7.2, z: 5.8, zone: 1, tier: 1, resourceType: "scrap", amount: 3, collectTicks: 3, collected: false },
    { id: "loot_2", x: -6.8, z: 4.2, zone: 1, tier: 1, resourceType: "scrap", amount: 2, collectTicks: 3, collected: false },
    { id: "loot_3", x: 11.5, z: -4.2, zone: 1, tier: 1, resourceType: "scrap", amount: 3, collectTicks: 3, collected: false },
    { id: "loot_4", x: 13.8, z: 6.2, zone: 2, tier: 2, resourceType: "core_shard", amount: 2, collectTicks: 5, collected: false },
    { id: "loot_5", x: -13.2, z: 12.2, zone: 2, tier: 2, resourceType: "core_shard", amount: 2, collectTicks: 5, collected: false },
    { id: "loot_6", x: 3.5, z: -18.5, zone: 2, tier: 2, resourceType: "core_shard", amount: 2, collectTicks: 5, collected: false },
    { id: "loot_7", x: 20.5, z: -17.5, zone: 3, tier: 3, resourceType: "rare_core", amount: 1, collectTicks: 7, collected: false },
    { id: "loot_8", x: -23.5, z: 10.5, zone: 3, tier: 3, resourceType: "rare_core", amount: 1, collectTicks: 7, collected: false },
  ];

  const hardwarePickups: WorldState["hardwarePickups"] = [
    { id: "hw_thermal", hardwareId: "sensor_thermal", x: 9.2, z: -7.0, zone: 1, collected: false },
    { id: "hw_material", hardwareId: "sensor_material", x: -15.2, z: 10.8, zone: 2, collected: false },
    { id: "hw_cpu", hardwareId: "cpu_tactical", x: 15.0, z: 16.0, zone: 2, collected: false },
    { id: "hw_shield", hardwareId: "module_shield", x: -22.0, z: -18.5, zone: 3, collected: false },
    { id: "hw_heavy", hardwareId: "module_heavy_arm", x: 24.0, z: -10.5, zone: 3, collected: false },
  ];

  const beacons: WorldState["beacons"] = [
    { id: "B1", x: 7.4, z: 5.2, label: "Schrottfeld Ost" },
    { id: "B2", x: -12.6, z: 11.4, label: "Nebel-Tor" },
    { id: "B3", x: 18.8, z: -16.8, label: "Kern-Krater" },
  ];

  const enemies: WorldState["enemies"] = [
    {
      id: "en_patrol_1",
      kind: "patrol",
      zone: 1,
      x: 9.8,
      z: 8.8,
      hp: 40,
      maxHp: 40,
      speed: 2.1,
      sightRadius: 6,
      damage: 10,
      threatLevel: 1,
      waypoints: [
        { x: 9.8, z: 8.8 },
        { x: 14.2, z: 5.5 },
        { x: 10.5, z: 2.8 },
      ],
    },
    {
      id: "en_patrol_2",
      kind: "patrol",
      zone: 2,
      x: -11.0,
      z: 9.5,
      hp: 55,
      maxHp: 55,
      speed: 2.4,
      sightRadius: 6,
      damage: 14,
      threatLevel: 2,
      waypoints: [
        { x: -11.0, z: 9.5 },
        { x: -16.0, z: 14.5 },
        { x: -8.5, z: 16.0 },
      ],
    },
    {
      id: "en_guardian_1",
      kind: "guardian",
      zone: 3,
      x: 20.5,
      z: -16.0,
      hp: 110,
      maxHp: 110,
      speed: 1.5,
      sightRadius: 8,
      damage: 24,
      threatLevel: 3,
      waypoints: [
        { x: 20.5, z: -16.0 },
        { x: 23.0, z: -19.5 },
      ],
    },
    {
      id: "en_guardian_2",
      kind: "guardian",
      zone: 3,
      x: -22.5,
      z: 11.0,
      hp: 110,
      maxHp: 110,
      speed: 1.5,
      sightRadius: 8,
      damage: 24,
      threatLevel: 3,
      waypoints: [
        { x: -22.5, z: 11.0 },
        { x: -25.0, z: 7.5 },
      ],
    },
  ];

  return WorldStateSchema.parse({
    seed,
    size: 64,
    campCenter: CAMP_CENTER,
    campSafeRadius: CAMP_SAFE_RADIUS,
    navGrid,
    obstacles,
    lootNodes,
    hardwarePickups,
    hazards,
    beacons,
    enemies,
  });
}

function interpolateWaypoints(waypoints: Vec2[], progress: number): Vec2 {
  if (waypoints.length === 0) return { x: 0, z: 0 };
  if (waypoints.length === 1) return waypoints[0] ?? { x: 0, z: 0 };

  const segments = waypoints.length;
  const scaled = (progress % 1) * segments;
  const idx = Math.floor(scaled) % segments;
  const nextIdx = (idx + 1) % segments;
  const localT = scaled - Math.floor(scaled);
  const a = waypoints[idx] ?? { x: 0, z: 0 };
  const b = waypoints[nextIdx] ?? a;
  return {
    x: a.x + (b.x - a.x) * localT,
    z: a.z + (b.z - a.z) * localT,
  };
}

function createDemoReplayFrames(world: WorldState): ReplayFrame[] {
  // Keyframe waypoints along a scenic night raid:
  // Camp -> Beacon B1 (loot_1) -> Zone 2 edge (loot_4 + patrol encounter + shield/stun) -> hazard graze -> retreat to Camp
  const pathAnchors: Array<{
    tick: number;
    x: number;
    z: number;
    ruleId: string | null;
    action: string;
    hp: number;
    bat: number;
    events: ReplayEvent[];
  }> = [
    { tick: 0, x: 0.6, z: 2.2, ruleId: "r4", action: "moveToBeacon", hp: 100, bat: 100, events: [] },
    { tick: 20, x: 4.5, z: 4.1, ruleId: "r4", action: "moveToBeacon", hp: 100, bat: 93, events: [] },
    {
      tick: 36,
      x: 7.1,
      z: 5.5,
      ruleId: "r3",
      action: "collectNearest",
      hp: 100,
      bat: 87,
      events: [{ type: "loot", x: 7.2, z: 5.8, value: 3 }],
    },
    {
      tick: 54,
      x: 10.6,
      z: 6.4,
      ruleId: "r2",
      action: "activateShield",
      hp: 96,
      bat: 80,
      events: [{ type: "shield", x: 10.6, z: 6.4, value: 50 }],
    },
    {
      tick: 70,
      x: 13.4,
      z: 6.3,
      ruleId: "r3",
      action: "collectHighTier",
      hp: 84,
      bat: 73,
      events: [
        { type: "hit", x: 12.6, z: 6.5, value: 12 },
        { type: "loot", x: 13.8, z: 6.2, value: 2 },
      ],
    },
    {
      tick: 86,
      x: 12.2,
      z: 9.8,
      ruleId: "r5",
      action: "stunStrike",
      hp: 76,
      bat: 66,
      events: [{ type: "stun", x: 11.4, z: 8.6, value: 15 }],
    },
    {
      tick: 102,
      x: 10.1,
      z: 11.6,
      ruleId: "r6",
      action: "avoidHazard",
      hp: 68,
      bat: 59,
      events: [{ type: "hazard", x: 10.4, z: 11.8, value: 8 }],
    },
    {
      tick: 120,
      x: 5.6,
      z: 8.4,
      ruleId: "r1",
      action: "retreatToCamp",
      hp: 68,
      bat: 51,
      events: [{ type: "retreat", x: 5.6, z: 8.4 }],
    },
    { tick: 145, x: 1.4, z: 2.5, ruleId: "r1", action: "retreatToCamp", hp: 68, bat: 42, events: [] },
  ];

  const totalTicks = 145;
  const frames: ReplayFrame[] = [];

  for (let tick = 0; tick <= totalTicks; tick++) {
    let segIdx = 0;
    for (let i = 0; i < pathAnchors.length - 1; i++) {
      const next = pathAnchors[i + 1];
      if (next && tick <= next.tick) {
        segIdx = i;
        break;
      }
      segIdx = i;
    }

    const a = pathAnchors[segIdx] ?? pathAnchors[0];
    const b = pathAnchors[Math.min(segIdx + 1, pathAnchors.length - 1)] ?? a;
    if (!a || !b) continue;

    const span = Math.max(1, b.tick - a.tick);
    const t = clamp((tick - a.tick) / span, 0, 1);

    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const botRotY = Math.hypot(dx, dz) > 0.001 ? Math.atan2(dx, dz) : 0;

    const botHpPct = Math.round(a.hp + (b.hp - a.hp) * t);
    const botBatteryPct = Math.round(a.bat + (b.bat - a.bat) * t);

    const activeAnchor = tick === b.tick ? b : a;
    const events: ReplayEvent[] = [];
    for (const anchor of pathAnchors) {
      if (anchor.tick === tick && anchor.events.length > 0) {
        events.push(...anchor.events);
      }
    }

    const enemies: ReplayEnemy[] = world.enemies.map((enemy, idx) => {
      const pos = interpolateWaypoints(enemy.waypoints, tick / 75 + idx * 0.25);
      const alert = dist2D(x, z, pos.x, pos.z) <= enemy.sightRadius + 1.5;
      return {
        id: enemy.id,
        x: Math.round(pos.x * 100) / 100,
        z: Math.round(pos.z * 100) / 100,
        alert,
      };
    });

    frames.push({
      tick,
      botPos: {
        x: Math.round(x * 1000) / 1000,
        z: Math.round(z * 1000) / 1000,
      },
      botRotY: Math.round(botRotY * 1000) / 1000,
      botHpPct,
      botBatteryPct,
      activeRuleId: activeAnchor.ruleId,
      activeAction: activeAnchor.action,
      enemies,
      events,
    });
  }

  return frames;
}

/**
 * Creates a deterministic, contract-validated demo scenario for standalone M4 rendering & visual tests.
 */
export function createMockDemoScenario(seed = 42): MockDemoScenario {
  const worldState = createDemoWorld(seed);
  const frames = createDemoReplayFrames(worldState);
  const lastFrame = frames[frames.length - 1];

  const installedHardware: HardwareId[] = ["sensor_thermal", "module_shield"];
  const capabilityManifest = buildCapabilityManifest(installedHardware);

  const botScript: BotScript = BotScriptSchema.parse({
    ...DEFAULT_STARTER_SCRIPT,
    scriptName: "Nacht-Erkundung v1",
    rules: [
      ...DEFAULT_STARTER_SCRIPT.rules,
      {
        id: "r5",
        priority: 85,
        when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 5 }] },
        do: { action: "evadeEnemy", params: { minSafeDist: 6 } },
        reason: "Patrouille auf Abstand halten",
      },
    ],
  });

  const nightResult: NightResult = NightResultSchema.parse({
    day: 2,
    seed,
    outcome: "returned",
    endHp: lastFrame?.botHpPct ?? 68,
    endHpPct: lastFrame?.botHpPct ?? 68,
    endBattery: Math.round(((lastFrame?.botBatteryPct ?? 42) / 100) * 300),
    endBatteryPct: lastFrame?.botBatteryPct ?? 42,
    lootCollected: { scrap: 3, core_shard: 2, rare_core: 0 },
    lootLost: 0,
    collectedLootNodeIds: ["loot_1", "loot_4"],
    discoveredHardwareIds: ["sensor_material"],
    frames,
    telemetry: {
      day: 2,
      outcome: "returned",
      ticksSurvived: lastFrame?.tick ?? 145,
      endHpPct: lastFrame?.botHpPct ?? 68,
      endBatteryPct: lastFrame?.botBatteryPct ?? 42,
      lootCollected: { scrap: 3, core_shard: 2, rare_core: 0 },
      lootLost: 0,
      ruleStats: [
        { ruleId: "r4", triggerCount: 36 },
        { ruleId: "r3", triggerCount: 34 },
        { ruleId: "r2", triggerCount: 16 },
        { ruleId: "r1", triggerCount: 44 },
      ],
      keyMoments: [
        {
          tick: 36,
          type: "loot",
          zone: 1,
          detail: "3x Schrott bei Beacon B1 geborgen.",
        },
        {
          tick: 70,
          type: "hit",
          zone: 2,
          detail: "Streiftreffer von Patrouille während Energiekern-Bergung.",
        },
        {
          tick: 102,
          type: "hazard",
          zone: 2,
          detail: "Störfeld am Rand gestreift – Material-Scanner empfohlen.",
          missingCapabilityHint: "sensor_material",
        },
      ],
    },
  });

  const morningReport: MorningReport = MorningReportSchema.parse({
    reportText:
      "NACHT-PROTOKOLL TAG 2. BEACON B1 ERREICHT: 3 SCHROTT UND 2 ENERGIEKERNE GESICHERT. KONTAKT MIT PATROUILLE IN ZONE 2, SCHILD ABSORBIERTE HAUPTSCHADEN. LEICHTER STÖRFELD-SCHADEN BEIM RÜCKZUG. EMPFEHLUNG: MATERIAL-SCANNER FÜR GEFAHRENFELDER MONTIEREN.",
    patchSuggestions: [
      {
        title: "Störfelder meiden",
        reason: "Bot hat bei Tick 102 ein Gefahrenfeld gestreift (-8 % HP).",
        suggestedInstruction: "Weiche Gefahrenfeldern aus, sobald ein Hazard voraus erkannt wird.",
      },
      {
        title: "Früherer Rückzug bei 45 % Batterie",
        reason: "Batterie sank auf 42 %, sicherer Puffer empfohlen.",
        suggestedInstruction: "Kehre ins Camp zurück, sobald die Batterie unter 45 % fällt.",
      },
    ],
    memoryEntry: "Tag 2 überstanden: 2 Energiekerne aus Zone 2 geborgen, Störfeld entdeckt.",
  });

  const botMindState: BotMindState = BotMindStateSchema.parse({
    speechTier: 1,
    traits: {
      caution: 42,
      trustInBoy: 56,
      curiosity: 50,
    },
    memoryLog: [
      "Erste Tour zu Beacon B1 verlief ohne Zwischenfälle.",
      "Tag 2 überstanden: 2 Energiekerne aus Zone 2 geborgen, Störfeld entdeckt.",
    ],
  });

  return {
    seed,
    worldState,
    nightResult,
    botScript,
    capabilityManifest,
    morningReport,
    botMindState,
    inventory: {
      scrap: 14,
      core_shard: 4,
      rare_core: 1,
    },
    unlockedGadgets: [],
    discoveredHardware: [
      "sensor_thermal",
      "sensor_material",
      "cpu_tactical",
      "module_shield",
      "module_heavy_arm",
    ],
    installedHardware,
  };
}
