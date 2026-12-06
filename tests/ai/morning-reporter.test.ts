import { describe, expect, it } from "vitest";
import {
  MorningReportSchema,
  type BotMindState,
  type NightTelemetry,
  type SpeechTier,
} from "../../src/contracts";
import {
  LlmClientError,
  MockLlmClient,
  buildFallbackMorningReport,
  generateMorningReport,
} from "../../src/ai";

const SAMPLE_TELEMETRY: NightTelemetry = {
  day: 3,
  outcome: "returned",
  ticksSurvived: 215,
  endHpPct: 68,
  endBatteryPct: 34,
  lootCollected: { scrap: 4, core_shard: 2, rare_core: 1 },
  lootLost: 0,
  ruleStats: [
    { ruleId: "r1", triggerCount: 1 },
    { ruleId: "r3", triggerCount: 14 },
  ],
  keyMoments: [
    {
      tick: 128,
      type: "ambush",
      zone: 2,
      detail: "Kontakt mit Patrouille nahe Ruinenwand ohne aktives Ausweichmanöver.",
      missingCapabilityHint: "sensor_thermal",
    },
  ],
};

describe("morning-reporter", () => {
  it("Gate: produces schema-valid MorningReports for speechTier 1, 2, and 3", async () => {
    const tiers: SpeechTier[] = [1, 2, 3];
    const reportsByTier: Record<SpeechTier, Awaited<ReturnType<typeof generateMorningReport>>> = {
      1: await generateMorningReport({
        client: new MockLlmClient(),
        telemetry: SAMPLE_TELEMETRY,
        mind: {
          speechTier: 1,
          traits: { caution: 45, trustInBoy: 55, curiosity: 40 },
          memoryLog: ["Tag 1: Schrott gesammelt."],
        },
      }),
      2: await generateMorningReport({
        client: new MockLlmClient(),
        telemetry: SAMPLE_TELEMETRY,
        mind: {
          speechTier: 2,
          traits: { caution: 52, trustInBoy: 62, curiosity: 60 },
          memoryLog: ["Tag 1: Schrott gesammelt.", "Tag 2: Erste Kerne aus Zone 2."],
        },
      }),
      3: await generateMorningReport({
        client: new MockLlmClient(),
        telemetry: SAMPLE_TELEMETRY,
        mind: {
          speechTier: 3,
          traits: { caution: 64, trustInBoy: 82, curiosity: 75 },
          memoryLog: ["Tag 2: Erste Kerne aus Zone 2."],
        },
      }),
    };

    for (const tier of tiers) {
      const report = reportsByTier[tier];
      expect(MorningReportSchema.safeParse(report).success).toBe(true);
      expect(report.reportText.trim().split(/\s+/).length).toBeLessThanOrEqual(120);
      expect(report.patchSuggestions.length).toBeGreaterThanOrEqual(1);
      expect(report.patchSuggestions.length).toBeLessThanOrEqual(2);
      expect(report.memoryEntry.length).toBeGreaterThan(0);
      expect(report.memoryEntry.length).toBeLessThanOrEqual(240);
    }

    // Distinct speechTier tones
    expect(reportsByTier[1].reportText).toMatch(/TAG 3\./);
    expect(reportsByTier[2].reportText).toContain("?");
    expect(reportsByTier[3].reportText).toContain("Guten Morgen");
  });

  it("includes speechTier, traits, memoryLog, and telemetry in the LLM prompt", async () => {
    const client = new MockLlmClient();
    const mind: BotMindState = {
      speechTier: 3,
      traits: { caution: 72, trustInBoy: 88, curiosity: 64 },
      memoryLog: ["Tag 1 überlebt.", "Tag 2: Wärmesensor montiert."],
    };

    await generateMorningReport({
      client,
      telemetry: SAMPLE_TELEMETRY,
      mind,
    });

    expect(client.calls).toHaveLength(1);
    const call = client.calls[0];
    expect(call?.systemPrompt).toContain("speechTier = 3");
    expect(call?.userPrompt).toContain("caution=72");
    expect(call?.userPrompt).toContain("trustInBoy=88");
    expect(call?.userPrompt).toContain("curiosity=64");
    expect(call?.userPrompt).toContain("Tag 2: Wärmesensor montiert.");
    expect(call?.userPrompt).toContain("sensor_thermal");
  });

  it("retries once with schema errors when first response is invalid and uses valid second response", async () => {
    const overlongWords = Array.from({ length: 125 }, () => "Wort").join(" ");
    const validRetryReport = {
      reportText: "Einsatzbericht Tag 3: Alles gesichert. Sollen wir Zone 2 weiter erkunden?",
      patchSuggestions: [
        {
          title: "Sicherheitspuffer erhöhen",
          reason: "Kontakt in Zone 2 senkte HP auf 68 %.",
          suggestedInstruction: "Ziehe bei unter 35 % HP zurück.",
        },
      ],
      memoryEntry: "Tag 3 erfolgreich abgeschlossen.",
    };

    const client = new MockLlmClient({
      scriptedResponses: [
        JSON.stringify({
          reportText: overlongWords,
          patchSuggestions: [],
          memoryEntry: "Zu kurz?",
        }),
        JSON.stringify(validRetryReport),
      ],
    });

    const report = await generateMorningReport({
      client,
      telemetry: SAMPLE_TELEMETRY,
      mind: {
        speechTier: 2,
        traits: { caution: 50, trustInBoy: 60, curiosity: 55 },
        memoryLog: [],
      },
    });

    expect(client.calls).toHaveLength(2);
    expect(client.calls[1]?.userPrompt).toContain("RETRY ATTEMPT 2 of 2");
    expect(client.calls[1]?.userPrompt).toContain("Validation errors:");
    expect(report).toEqual(validRetryReport);
  });

  it("falls back deterministically after 2 invalid responses or LLM exceptions", async () => {
    const badClient = new MockLlmClient({ mode: "always_invalid" });
    const mindTier1: BotMindState = {
      speechTier: 1,
      traits: { caution: 40, trustInBoy: 50, curiosity: 45 },
      memoryLog: [],
    };

    const wreckedTelemetry: NightTelemetry = {
      ...SAMPLE_TELEMETRY,
      outcome: "wrecked",
      endHpPct: 0,
      endBatteryPct: 45,
      lootLost: 3,
    };

    const reportFromGarbage = await generateMorningReport({
      client: badClient,
      telemetry: wreckedTelemetry,
      mind: mindTier1,
    });

    expect(badClient.calls).toHaveLength(2);
    expect(MorningReportSchema.safeParse(reportFromGarbage).success).toBe(true);
    expect(reportFromGarbage.reportText).toContain("WRACK");
    expect(reportFromGarbage.patchSuggestions.length).toBe(2);

    const throwingClient = {
      completeJson: async () => {
        throw new LlmClientError("Timeout");
      },
    };
    const reportFromThrow = await generateMorningReport({
      client: throwingClient,
      telemetry: wreckedTelemetry,
      mind: {
        speechTier: 3,
        traits: { caution: 75, trustInBoy: 42, curiosity: 60 },
        memoryLog: ["Letzte Nacht knapp entkommen."],
      },
    });

    expect(MorningReportSchema.safeParse(reportFromThrow).success).toBe(true);
    expect(reportFromThrow.reportText).toContain("Guten Morgen");
  });

  it("extracts MorningReport from markdown-fenced JSON with prose", async () => {
    const client = new MockLlmClient({
      scriptedResponses: [
        [
          "Hier ist der morgendliche Bericht:",
          "```json",
          JSON.stringify({
            reportText: "TAG 3. ALLES OK. BEUTE GESICHERT.",
            patchSuggestions: [
              {
                title: "Beacon B2 prüfen",
                reason: "Gute Ausbeute in Zone 2.",
                suggestedInstruction: "Steuere Beacon B2 bei ausreichend Batterie an.",
              },
            ],
            memoryEntry: "Tag 3 stabil überstanden.",
          }),
          "```",
        ].join("\n"),
      ],
    });

    const report = await generateMorningReport({
      client,
      telemetry: SAMPLE_TELEMETRY,
      mind: {
        speechTier: 1,
        traits: { caution: 40, trustInBoy: 50, curiosity: 45 },
        memoryLog: [],
      },
    });

    expect(MorningReportSchema.safeParse(report).success).toBe(true);
    expect(report.reportText).toBe("TAG 3. ALLES OK. BEUTE GESICHERT.");
    expect(client.calls).toHaveLength(1);
  });

  it("buildFallbackMorningReport handles extreme field lengths and all outcomes across tiers", () => {
    const longDetail = "Sehr langer Vorfallsbericht ".repeat(20);
    const emergencyTelemetry: NightTelemetry = {
      day: 7,
      outcome: "emergency_retreat",
      ticksSurvived: 300,
      endHpPct: 42,
      endBatteryPct: 0,
      lootCollected: { scrap: 2, core_shard: 1, rare_core: 0 },
      lootLost: 0,
      ruleStats: [],
      keyMoments: [
        {
          tick: 299,
          type: "battery_empty",
          zone: 3,
          detail: longDetail,
        },
      ],
    };

    for (const tier of [1, 2, 3] as const) {
      const report = buildFallbackMorningReport(emergencyTelemetry, {
        speechTier: tier,
        traits: { caution: 55, trustInBoy: 70, curiosity: 65 },
        memoryLog: ["Langer Eintrag ".repeat(15)],
      });
      expect(MorningReportSchema.safeParse(report).success).toBe(true);
    }
  });
});
