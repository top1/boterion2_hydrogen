import { describe, expect, it } from "vitest";
import {
  BotScriptSchema,
  DEFAULT_STARTER_SCRIPT,
  HARDWARE_CATALOG,
  type BotScript,
  type CapabilityManifest,
  type NightTelemetry,
} from "../../src/contracts";
import {
  LlmClientError,
  MockLlmClient,
  OpenAiCompatibleClient,
  compileBotScript,
  createLlmClientFromEnv,
  extractFirstJsonObject,
  type ScriptValidationResult,
} from "../../src/ai";

const BASE_MANIFEST: CapabilityManifest = {
  installedHardware: [],
  unlockedSensors: [
    "self.hpPct",
    "self.batteryPct",
    "self.cargoFree",
    "self.distToCamp",
    "nearestObjectDist",
  ],
  unlockedActions: [
    "retreatToCamp",
    "moveToBeacon",
    "collectNearest",
    "wander",
  ],
  maxRules: 4,
  maxConditionsPerRule: 1,
  maxHp: 100,
  maxBattery: 300,
  speed: 2.5,
  cargoCapacity: 4,
  collectTimeFactor: 1,
  speechTier: 1,
};

const UPGRADED_MANIFEST: CapabilityManifest = {
  installedHardware: ["sensor_thermal", "sensor_material", "cpu_tactical", "module_shield"],
  unlockedSensors: [
    ...BASE_MANIFEST.unlockedSensors,
    ...HARDWARE_CATALOG.sensor_thermal.unlockedSensors,
    ...HARDWARE_CATALOG.sensor_material.unlockedSensors,
    ...HARDWARE_CATALOG.cpu_tactical.unlockedSensors,
    ...HARDWARE_CATALOG.module_shield.unlockedSensors,
  ],
  unlockedActions: [
    ...BASE_MANIFEST.unlockedActions,
    ...HARDWARE_CATALOG.sensor_thermal.unlockedActions,
    ...HARDWARE_CATALOG.sensor_material.unlockedActions,
    ...HARDWARE_CATALOG.module_shield.unlockedActions,
  ],
  maxRules: 8,
  maxConditionsPerRule: 3,
  maxHp: 130,
  maxBattery: 300,
  speed: 2.5,
  cargoCapacity: 4,
  collectTimeFactor: 1,
  speechTier: 2,
};

function strictValidateBotScript(
  raw: unknown,
  manifest: CapabilityManifest
): ScriptValidationResult {
  const parsed = BotScriptSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message
      ),
    };
  }

  const script = parsed.data;
  const errors: string[] = [];

  if (script.rules.length > manifest.maxRules) {
    errors.push(
      `Script has ${script.rules.length} rules, exceeding maxRules (${manifest.maxRules}).`
    );
  }

  for (const rule of script.rules) {
    if (rule.when.all.length > manifest.maxConditionsPerRule) {
      errors.push(
        `Rule ${rule.id} has ${rule.when.all.length} conditions, exceeding maxConditionsPerRule (${manifest.maxConditionsPerRule}).`
      );
    }
    for (const cond of rule.when.all) {
      if (!manifest.unlockedSensors.includes(cond.sensor)) {
        errors.push(`Rule ${rule.id} uses locked sensor '${cond.sensor}'.`);
      }
    }
    if (!manifest.unlockedActions.includes(rule.do.action)) {
      errors.push(`Rule ${rule.id} uses locked action '${rule.do.action}'.`);
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, script };
}

describe("json-extract", () => {
  it("extracts JSON wrapped in markdown codefences and surrounding prose", () => {
    const raw = [
      "Natürlich! Hier ist dein Bot-Skript für die Nacht:",
      "```json",
      '{"scriptName": "Test", "rules": []}',
      "```",
      "Viel Erfolg beim Farmen!",
    ].join("\n");

    const res = extractFirstJsonObject(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({ scriptName: "Test", rules: [] });
    }
  });

  it("handles nested braces, escaped quotes, backslashes, and braces inside strings", () => {
    const raw =
      '\uFEFFProse prefix {unclosed in prose? Wait: ```json\n' +
      '{"scriptName":"A { } \\"B\\" \\\\","nested":{"arr":[{"x":"}"}]},"ok":true}\n' +
      "```\nTrailing {ignored: 1}";

    const res = extractFirstJsonObject(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({
        scriptName: 'A { } "B" \\',
        nested: { arr: [{ x: "}" }] },
        ok: true,
      });
    }
  });

  it("extracts only the first valid balanced JSON object when multiple exist", () => {
    const raw = 'First: {"id": 1, "inner": {"a": 2}} Second: {"id": 2}';
    const res = extractFirstJsonObject(raw);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({ id: 1, inner: { a: 2 } });
    }
  });

  it("skips invalid {prose} tokens before valid JSON and fails cleanly on garbage/arrays/unclosed braces", () => {
    const proseThenJson = 'Hinweis {kein json} folgt: {"valid": 42}';
    const validRes = extractFirstJsonObject(proseThenJson);
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.value).toEqual({ valid: 42 });
    }

    expect(extractFirstJsonObject("   ").ok).toBe(false);
    expect(extractFirstJsonObject("[1, 2, 3]").ok).toBe(false);
    expect(extractFirstJsonObject('{"unclosed": 1').ok).toBe(false);
    expect(extractFirstJsonObject('{"bad": }').ok).toBe(false);
  });
});

describe("llm-client", () => {
  it("OpenAiCompatibleClient sends chat/completions request with json_object format and handles errors/timeouts", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const okFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"scriptName":"Live","rules":[]}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const client = new OpenAiCompatibleClient({
      baseUrl: "http://localhost:8080/v1/",
      model: "qwen2.5-7b",
      apiKey: "secret-key",
      timeoutMs: 5000,
      fetchImpl: okFetch,
    });

    const out = await client.completeJson("sys", "usr");
    expect(out).toBe('{"scriptName":"Live","rules":[]}');
    expect(capturedUrl).toBe("http://localhost:8080/v1/chat/completions");
    expect(capturedInit?.method).toBe("POST");

    const parsedBody = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    expect(parsedBody.model).toBe("qwen2.5-7b");
    expect(parsedBody.response_format).toEqual({ type: "json_object" });

    // Non-OK status throws LlmClientError
    const errorClient = new OpenAiCompatibleClient({
      fetchImpl: async () => new Response("Backend down", { status: 503 }),
    });
    await expect(errorClient.completeJson("s", "u")).rejects.toThrow(LlmClientError);

    // Timeout triggers AbortController
    const slowClient = new OpenAiCompatibleClient({
      timeoutMs: 20,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
    });
    await expect(slowClient.completeJson("s", "u")).rejects.toThrow(/timed out/i);
  });

  it("createLlmClientFromEnv safely resolves mock by default, reads process.env, and switches to live", () => {
    const prevMode = process.env.VITE_LLM_MODE;
    const prevUrl = process.env.VITE_LLM_BASE_URL;
    const prevModel = process.env.VITE_LLM_MODEL;

    try {
      delete process.env.VITE_LLM_MODE;
      const mockClient = createLlmClientFromEnv();
      expect(mockClient).toBeInstanceOf(MockLlmClient);

      process.env.VITE_LLM_MODE = "live";
      process.env.VITE_LLM_BASE_URL = "http://127.0.0.1:11434/v1/";
      process.env.VITE_LLM_MODEL = "mistral:7b";

      const envLiveClient = createLlmClientFromEnv();
      expect(envLiveClient).toBeInstanceOf(OpenAiCompatibleClient);
      if (envLiveClient instanceof OpenAiCompatibleClient) {
        expect(envLiveClient.baseUrl).toBe("http://127.0.0.1:11434/v1");
        expect(envLiveClient.model).toBe("mistral:7b");
      }

      const overrideClient = createLlmClientFromEnv({ mode: "mock" });
      expect(overrideClient).toBeInstanceOf(MockLlmClient);
    } finally {
      if (prevMode === undefined) delete process.env.VITE_LLM_MODE;
      else process.env.VITE_LLM_MODE = prevMode;
      if (prevUrl === undefined) delete process.env.VITE_LLM_BASE_URL;
      else process.env.VITE_LLM_BASE_URL = prevUrl;
      if (prevModel === undefined) delete process.env.VITE_LLM_MODEL;
      else process.env.VITE_LLM_MODEL = prevModel;
    }
  });
});

describe("script-compiler", () => {
  it("compiles a valid BotScript on first attempt with MockLlmClient", async () => {
    const client = new MockLlmClient({ mode: "valid" });
    const telemetry: NightTelemetry = {
      day: 1,
      outcome: "returned",
      ticksSurvived: 110,
      endHpPct: 78,
      endBatteryPct: 55,
      lootCollected: { scrap: 3, core_shard: 0, rare_core: 0 },
      lootLost: 0,
      ruleStats: [{ ruleId: "r1", triggerCount: 2 }],
      keyMoments: [],
    };

    const result = await compileBotScript({
      client,
      instruction: "Sammle bei Beacon B1 und ziehe unter 30 % HP zurück.",
      manifest: BASE_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      lastTelemetry: telemetry,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempts).toBe(1);
      expect(result.repairHistory).toEqual([]);
      expect(result.script.rules.length).toBeLessThanOrEqual(BASE_MANIFEST.maxRules);
      expect(strictValidateBotScript(result.script, BASE_MANIFEST).ok).toBe(true);
    }
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]?.userPrompt).toContain("Beacon B1");
  });

  it("Gate: repairs locked sensor on 1st attempt and succeeds on 2nd attempt (attempts: 2)", async () => {
    const client = new MockLlmClient({ mode: "repair_once_locked_sensor" });

    const result = await compileBotScript({
      client,
      instruction: "Sammle Schrott bei Beacon A und meide Gefahren.",
      manifest: BASE_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempts).toBe(2);
      expect(result.repairHistory).toHaveLength(1);
      expect(result.repairHistory[0]?.attempt).toBe(1);
      expect(result.repairHistory[0]?.errors[0]).toContain("nearestEnemyDist");
      expect(strictValidateBotScript(result.script, BASE_MANIFEST).ok).toBe(true);
    }

    // Verify exact validation error was fed back into the 2nd prompt
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1]?.userPrompt).toContain("REPAIR ATTEMPT 2 of 3");
    expect(client.calls[1]?.userPrompt).toContain("nearestEnemyDist");
  });

  it("repairs malformed JSON output on attempt 1 when attempt 2 returns fenced valid JSON", async () => {
    const validScript: BotScript = {
      scriptName: "Repariert",
      rules: [
        {
          id: "r1",
          priority: 100,
          when: { all: [{ sensor: "self.hpPct", op: "<=", value: 35 }] },
          do: { action: "retreatToCamp", params: {} },
          reason: "Rückzug unter 35 % HP",
        },
      ],
    };

    const client = new MockLlmClient({
      scriptedResponses: [
        "Ups, kein gültiges JSON { kaputt",
        `Hier korrigiert:\n\`\`\`json\n${JSON.stringify(validScript)}\n\`\`\``,
      ],
    });

    const result = await compileBotScript({
      client,
      instruction: "Bei unter 35 % HP abbrechen",
      manifest: BASE_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attempts).toBe(2);
      expect(result.script.scriptName).toBe("Repariert");
      expect(result.repairHistory[0]?.errors[0]).toContain("JSON extraction failed");
    }
  });

  it("Gate: returns fallbackScript without crashing when MockLlmClient produces 3x garbage", async () => {
    const client = new MockLlmClient({ mode: "always_invalid" });

    const result = await compileBotScript({
      client,
      instruction: "Erstelle ein komplexes Skript.",
      manifest: BASE_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.attempts).toBe(3);
      expect(result.fallbackScript).toEqual(DEFAULT_STARTER_SCRIPT);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.repairHistory).toHaveLength(3);
    }
    expect(client.calls).toHaveLength(3);
  });

  it("handles 3x LLM client rejections cleanly without throwing", async () => {
    const failingClient = {
      completeJson: async () => {
        throw new LlmClientError("Connection refused");
      },
    };

    const result = await compileBotScript({
      client: failingClient,
      instruction: "Test",
      manifest: BASE_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.attempts).toBe(3);
      expect(result.fallbackScript).toEqual(DEFAULT_STARTER_SCRIPT);
      expect(result.errors[0]).toContain("Connection refused");
    }
  });

  it("supports upgraded manifest capabilities including multi-condition rules and new actions", async () => {
    const client = new MockLlmClient({ mode: "valid" });

    const result = await compileBotScript({
      client,
      instruction:
        "Aktiviere Schild bei Gegnern, weiche Patrouillen und Gefahren aus und sammle hochwertige Kerne bei Beacon B2.",
      manifest: UPGRADED_MANIFEST,
      currentScript: DEFAULT_STARTER_SCRIPT,
      validate: strictValidateBotScript,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(strictValidateBotScript(result.script, UPGRADED_MANIFEST).ok).toBe(true);
      const actions = result.script.rules.map((r) => r.do.action);
      expect(actions).toContain("evadeEnemy");
      expect(actions).toContain("activateShield");
      expect(actions).toContain("collectHighTier");
    }
  });
});
