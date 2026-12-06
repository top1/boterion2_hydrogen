import {
  ALL_ACTIONS,
  ALL_SENSORS,
  BASE_ACTIONS,
  BASE_SENSORS,
  type ActionId,
  type BeaconTarget,
  type BotMindState,
  type BotScript,
  type Condition,
  type MorningReport,
  type NightTelemetry,
  type PatchSuggestion,
  type Rule,
  type SensorId,
} from "../contracts";
import { extractFirstJsonObject } from "./json-extract";

export interface LlmClient {
  completeJson(systemPrompt: string, userPrompt: string): Promise<string>;
}

export class LlmClientError extends Error {
  public readonly statusCode?: number;

  public constructor(message: string, options?: { statusCode?: number; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "LlmClientError";
    this.statusCode = options?.statusCode;
  }
}

export interface OpenAiCompatibleClientOptions {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  useResponseFormat?: boolean;
  fetchImpl?: typeof fetch;
}

const DEFAULT_BASE_URL = "http://localhost:8080/v1";
const DEFAULT_MODEL = "local-model";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_TEMPERATURE = 0.2;

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractContentFromCompletionPayload(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }
  const firstChoice = choices[0];
  if (!isRecord(firstChoice)) {
    return null;
  }
  const message = firstChoice.message;
  if (!isRecord(message)) {
    return null;
  }
  const content = message.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (isRecord(part) && typeof part.text === "string") {
        parts.push(part.text);
      }
    }
    if (parts.length > 0) {
      return parts.join("\n");
    }
  }
  return null;
}

export class OpenAiCompatibleClient implements LlmClient {
  public readonly baseUrl: string;
  public readonly model: string;
  public readonly timeoutMs: number;
  private readonly apiKey?: string;
  private readonly temperature: number;
  private readonly maxTokens?: number;
  private readonly useResponseFormat: boolean;
  private readonly fetchImpl: typeof fetch;

  public constructor(options: OpenAiCompatibleClientOptions = {}) {
    const rawBaseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.baseUrl = normalizeBaseUrl(rawBaseUrl.length > 0 ? rawBaseUrl : DEFAULT_BASE_URL);
    this.model = options.model && options.model.trim().length > 0 ? options.model.trim() : DEFAULT_MODEL;
    this.apiKey = options.apiKey && options.apiKey.trim().length > 0 ? options.apiKey.trim() : undefined;
    this.timeoutMs =
      typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    this.temperature =
      typeof options.temperature === "number" && Number.isFinite(options.temperature)
        ? options.temperature
        : DEFAULT_TEMPERATURE;
    this.maxTokens =
      typeof options.maxTokens === "number" && Number.isFinite(options.maxTokens) && options.maxTokens > 0
        ? Math.floor(options.maxTokens)
        : undefined;
    this.useResponseFormat = options.useResponseFormat ?? true;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  public async completeJson(systemPrompt: string, userPrompt: string): Promise<string> {
    if (typeof this.fetchImpl !== "function") {
      throw new LlmClientError("No fetch implementation available for OpenAiCompatibleClient.");
    }

    const endpoint = `${this.baseUrl}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey !== undefined) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const requestBody: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: this.temperature,
    };

    if (this.useResponseFormat) {
      requestBody.response_format = { type: "json_object" };
    }
    if (this.maxTokens !== undefined) {
      requestBody.max_tokens = this.maxTokens;
    }

    try {
      const response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        const snippet = errorText.trim().slice(0, 240);
        throw new LlmClientError(
          `LLM endpoint returned HTTP ${response.status}${snippet.length > 0 ? `: ${snippet}` : ""}`,
          { statusCode: response.status }
        );
      }

      const payload: unknown = await response.json();
      const content = extractContentFromCompletionPayload(payload);
      if (content === null || content.trim().length === 0) {
        throw new LlmClientError("LLM response payload missing choices[0].message.content.");
      }
      return content;
    } catch (err) {
      if (err instanceof LlmClientError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new LlmClientError(`LLM request timed out after ${this.timeoutMs} ms.`, { cause: err });
      }
      throw new LlmClientError(
        `LLM request failed: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export type MockLlmMode =
  | "valid"
  | "repair_once_locked_sensor"
  | "always_invalid"
  | "invalid_json";

export interface MockPromptContext {
  callIndex: number;
  kind: "script_compiler" | "morning_report";
  systemPrompt: string;
  userPrompt: string;
  isRepairAttempt: boolean;
}

export type MockScriptedResponse = string | ((ctx: MockPromptContext) => string);

export interface MockLlmClientOptions {
  mode?: MockLlmMode;
  scriptedResponses?: MockScriptedResponse[];
}

export interface MockPromptCall {
  callIndex: number;
  kind: "script_compiler" | "morning_report";
  systemPrompt: string;
  userPrompt: string;
  response: string;
}

function detectPromptKind(systemPrompt: string, userPrompt: string): "script_compiler" | "morning_report" {
  const combined = `${systemPrompt}\n${userPrompt}`;
  if (
    combined.includes("[MORNING_REPORT_CONTEXT]") ||
    combined.includes("MorningReportSchema") ||
    combined.includes("patchSuggestions") ||
    combined.includes("speechTier")
  ) {
    return "morning_report";
  }
  return "script_compiler";
}

function detectRepairAttempt(userPrompt: string): boolean {
  return (
    userPrompt.includes("REPAIR ATTEMPT") ||
    userPrompt.includes("RETRY ATTEMPT") ||
    userPrompt.includes("Validation errors:")
  );
}

function extractTaggedJsonBlock(text: string, marker: string): Record<string, unknown> | null {
  const markerIdx = text.indexOf(marker);
  if (markerIdx === -1) {
    return null;
  }
  const extracted = extractFirstJsonObject(text.slice(markerIdx + marker.length));
  return extracted.ok ? extracted.value : null;
}

interface ParsedCompilerPrompt {
  instruction: string;
  unlockedSensors: SensorId[];
  unlockedActions: ActionId[];
  maxRules: number;
  maxConditionsPerRule: number;
}

function isSensorId(value: unknown): value is SensorId {
  return typeof value === "string" && (ALL_SENSORS as readonly string[]).includes(value);
}

function isActionId(value: unknown): value is ActionId {
  return typeof value === "string" && (ALL_ACTIONS as readonly string[]).includes(value);
}

function parseCompilerPrompt(userPrompt: string): ParsedCompilerPrompt {
  const contextObj = extractTaggedJsonBlock(userPrompt, "[SCRIPT_COMPILER_CONTEXT]");
  const unlockedSensors: SensorId[] = [];
  const unlockedActions: ActionId[] = [];
  let maxRules = 4;
  let maxConditionsPerRule = 1;
  let instruction = userPrompt;

  if (contextObj !== null) {
    if (typeof contextObj.instruction === "string") {
      instruction = contextObj.instruction;
    }
    if (isRecord(contextObj.manifest)) {
      const m = contextObj.manifest;
      if (Array.isArray(m.unlockedSensors)) {
        for (const item of m.unlockedSensors) {
          if (isSensorId(item)) unlockedSensors.push(item);
        }
      }
      if (Array.isArray(m.unlockedActions)) {
        for (const item of m.unlockedActions) {
          if (isActionId(item)) unlockedActions.push(item);
        }
      }
      if (typeof m.maxRules === "number" && m.maxRules > 0) {
        maxRules = Math.floor(m.maxRules);
      }
      if (typeof m.maxConditionsPerRule === "number" && m.maxConditionsPerRule > 0) {
        maxConditionsPerRule = Math.floor(m.maxConditionsPerRule);
      }
    }
  } else {
    // Fallback heuristic parsing if caller wrote a custom prompt without structured tag
    for (const s of ALL_SENSORS) {
      if (userPrompt.includes(s)) unlockedSensors.push(s);
    }
    for (const a of ALL_ACTIONS) {
      if (userPrompt.includes(a)) unlockedActions.push(a);
    }
    const maxRulesMatch = /maxRules["']?\s*[:=]\s*(\d+)/i.exec(userPrompt);
    if (maxRulesMatch?.[1] !== undefined) {
      const parsed = Number.parseInt(maxRulesMatch[1], 10);
      if (parsed > 0) maxRules = parsed;
    }
    const maxCondMatch = /maxConditionsPerRule["']?\s*[:=]\s*(\d+)/i.exec(userPrompt);
    if (maxCondMatch?.[1] !== undefined) {
      const parsed = Number.parseInt(maxCondMatch[1], 10);
      if (parsed > 0) maxConditionsPerRule = parsed;
    }
  }

  return {
    instruction,
    unlockedSensors: unlockedSensors.length > 0 ? unlockedSensors : [...BASE_SENSORS],
    unlockedActions: unlockedActions.length > 0 ? unlockedActions : [...BASE_ACTIONS],
    maxRules,
    maxConditionsPerRule,
  };
}

function extractHpThreshold(instruction: string): number {
  const hpPattern = /(?:unter|below|<|<=|bei)\s*(\d{1,2})\s*%?\s*(?:hp|leben|health)/i;
  const hpAfterPattern = /(?:hp|leben|health)[^0-9]{0,12}(\d{1,2})\s*%/i;
  const match = hpPattern.exec(instruction) ?? hpAfterPattern.exec(instruction);
  if (match?.[1] !== undefined) {
    const val = Number.parseInt(match[1], 10);
    if (val >= 5 && val <= 90) {
      return val;
    }
  }
  return 25;
}

function extractBeaconTarget(instruction: string): BeaconTarget {
  const lower = instruction.toLowerCase();
  if (/\bb1\b|beacon\s*a\b/.test(lower)) return "B1";
  if (/\bb2\b|beacon\s*b\b/.test(lower)) return "B2";
  if (/\bb3\b|beacon\s*c\b/.test(lower)) return "B3";
  return "nearest";
}

function buildValidMockScript(prompt: ParsedCompilerPrompt): BotScript {
  const hasSensor = (s: SensorId): boolean => prompt.unlockedSensors.includes(s);
  const hasAction = (a: ActionId): boolean => prompt.unlockedActions.includes(a);
  const lower = prompt.instruction.toLowerCase();

  const rules: Rule[] = [];
  const hpThreshold = extractHpThreshold(prompt.instruction);
  const beaconTarget = extractBeaconTarget(prompt.instruction);

  if (hasSensor("self.hpPct") && hasAction("retreatToCamp")) {
    rules.push({
      id: "r1",
      priority: 100,
      when: { all: [{ sensor: "self.hpPct", op: "<=", value: hpThreshold }] },
      do: { action: "retreatToCamp", params: {} },
      reason: `Rückzug unter ${hpThreshold} % HP`,
    });
  }

  if (
    hasSensor("shieldReady") &&
    hasAction("activateShield") &&
    (hasSensor("nearestEnemyDist") || /schild|shield/.test(lower))
  ) {
    const conditions: Condition[] =
      prompt.maxConditionsPerRule >= 2 && hasSensor("nearestEnemyDist")
        ? [
            { sensor: "shieldReady", op: "==", value: 1 },
            { sensor: "nearestEnemyDist", op: "<=", value: 7 },
          ]
        : [{ sensor: "shieldReady", op: "==", value: 1 }];
    rules.push({
      id: "r_shield",
      priority: 95,
      when: { all: conditions },
      do: { action: "activateShield", params: {} },
      reason: "Schild bei Gefahr aktivieren",
    });
  }

  if (hasSensor("self.cargoFree") && hasAction("retreatToCamp")) {
    rules.push({
      id: "r_cargo",
      priority: 90,
      when: { all: [{ sensor: "self.cargoFree", op: "==", value: 0 }] },
      do: { action: "retreatToCamp", params: {} },
      reason: "Frachtraum voll – Rückkehr ins Camp",
    });
  }

  if (
    hasSensor("nearestEnemyDist") &&
    hasAction("evadeEnemy") &&
    /meide|ausweich|evade|patrouil|gegner|enemy|flieh|sicher/.test(lower)
  ) {
    rules.push({
      id: "r_evade",
      priority: 85,
      when: { all: [{ sensor: "nearestEnemyDist", op: "<=", value: 7 }] },
      do: { action: "evadeEnemy", params: { minSafeDist: 8 } },
      reason: "Gegnern rechtzeitig ausweichen",
    });
  }

  if (
    hasSensor("hazardAhead") &&
    hasAction("avoidHazard") &&
    /gefahr|hazard|säure|störfeld|ausweich/.test(lower)
  ) {
    rules.push({
      id: "r_hazard",
      priority: 80,
      when: { all: [{ sensor: "hazardAhead", op: "==", value: 1 }] },
      do: { action: "avoidHazard", params: {} },
      reason: "Gefahrenfeld umgehen",
    });
  }

  if (
    hasSensor("nearestLootTier") &&
    hasSensor("nearestLootDist") &&
    hasAction("collectHighTier") &&
    /kern|tier|hoch|selten|rare|core/.test(lower)
  ) {
    const conditions: Condition[] =
      prompt.maxConditionsPerRule >= 2
        ? [
            { sensor: "nearestLootTier", op: ">=", value: 2 },
            { sensor: "nearestLootDist", op: "<=", value: 6 },
          ]
        : [{ sensor: "nearestLootTier", op: ">=", value: 2 }];
    rules.push({
      id: "r_hightier",
      priority: 70,
      when: { all: conditions },
      do: { action: "collectHighTier", params: { minTier: 2 } },
      reason: "Hochwertige Kerne priorisieren",
    });
  }

  if (hasSensor("nearestObjectDist") && hasAction("collectNearest")) {
    rules.push({
      id: "r_collect",
      priority: 60,
      when: { all: [{ sensor: "nearestObjectDist", op: "<=", value: 6 }] },
      do: { action: "collectNearest", params: {} },
      reason: "Nahes Loot-Objekt einsammeln",
    });
  }

  if (hasSensor("self.batteryPct") && hasAction("moveToBeacon")) {
    rules.push({
      id: "r_beacon",
      priority: 30,
      when: { all: [{ sensor: "self.batteryPct", op: ">", value: 20 }] },
      do: { action: "moveToBeacon", params: { beaconId: beaconTarget } },
      reason: `Beacon ${beaconTarget} ansteuern`,
    });
  }

  if (rules.length === 0) {
    const fallbackSensor = prompt.unlockedSensors[0] ?? "self.hpPct";
    const fallbackAction = prompt.unlockedActions[0] ?? "wander";
    rules.push({
      id: "r1",
      priority: 50,
      when: { all: [{ sensor: fallbackSensor, op: ">=", value: 0 }] },
      do: { action: fallbackAction, params: {} },
      reason: "Basis-Fallback-Regel",
    });
  }

  const trimmedRules = rules
    .sort((a, b) => b.priority - a.priority)
    .slice(0, prompt.maxRules)
    .map((rule, index) => ({
      ...rule,
      id: `r${index + 1}`,
      when: {
        all: rule.when.all.slice(0, prompt.maxConditionsPerRule),
      },
    }));

  return {
    scriptName: "KI-Taktik-Skript",
    rules: trimmedRules,
  };
}

function buildLockedSensorAttempt(prompt: ParsedCompilerPrompt): BotScript {
  const lockedSensor =
    ALL_SENSORS.find((sensor) => !prompt.unlockedSensors.includes(sensor)) ?? "nearestEnemyDist";

  return {
    scriptName: "Ungültiger Entwurf",
    rules: [
      {
        id: "r1",
        priority: 90,
        when: { all: [{ sensor: lockedSensor, op: "<=", value: 7 }] },
        do: { action: prompt.unlockedActions[0] ?? "retreatToCamp", params: {} },
        reason: `Nutzt gesperrten Sensor ${lockedSensor}`,
      },
    ],
  };
}

interface ParsedMorningContext {
  telemetry: NightTelemetry;
  mind: BotMindState;
}

function parseMorningContext(userPrompt: string): ParsedMorningContext {
  const defaultTelemetry: NightTelemetry = {
    day: 1,
    outcome: "returned",
    ticksSurvived: 120,
    endHpPct: 85,
    endBatteryPct: 60,
    lootCollected: { scrap: 3, core_shard: 1, rare_core: 0 },
    lootLost: 0,
    ruleStats: [],
    keyMoments: [],
  };
  const defaultMind: BotMindState = {
    speechTier: 1,
    traits: { caution: 40, trustInBoy: 50, curiosity: 45 },
    memoryLog: [],
  };

  const ctx = extractTaggedJsonBlock(userPrompt, "[MORNING_REPORT_CONTEXT]");
  if (ctx !== null) {
    const rawTelemetry = isRecord(ctx.telemetry) ? ctx.telemetry : null;
    const rawMind = isRecord(ctx.mind) ? ctx.mind : null;

    if (rawTelemetry !== null) {
      const outcome =
        rawTelemetry.outcome === "returned" ||
        rawTelemetry.outcome === "emergency_retreat" ||
        rawTelemetry.outcome === "wrecked"
          ? rawTelemetry.outcome
          : "returned";
      const loot = isRecord(rawTelemetry.lootCollected) ? rawTelemetry.lootCollected : {};
      defaultTelemetry.day = typeof rawTelemetry.day === "number" ? rawTelemetry.day : 1;
      defaultTelemetry.outcome = outcome;
      defaultTelemetry.ticksSurvived =
        typeof rawTelemetry.ticksSurvived === "number" ? rawTelemetry.ticksSurvived : 120;
      defaultTelemetry.endHpPct =
        typeof rawTelemetry.endHpPct === "number" ? rawTelemetry.endHpPct : 85;
      defaultTelemetry.endBatteryPct =
        typeof rawTelemetry.endBatteryPct === "number" ? rawTelemetry.endBatteryPct : 60;
      defaultTelemetry.lootCollected = {
        scrap: typeof loot.scrap === "number" ? loot.scrap : 0,
        core_shard: typeof loot.core_shard === "number" ? loot.core_shard : 0,
        rare_core: typeof loot.rare_core === "number" ? loot.rare_core : 0,
      };
      defaultTelemetry.lootLost =
        typeof rawTelemetry.lootLost === "number" ? rawTelemetry.lootLost : 0;
      if (Array.isArray(rawTelemetry.keyMoments)) {
        for (const item of rawTelemetry.keyMoments) {
          if (
            isRecord(item) &&
            typeof item.tick === "number" &&
            typeof item.type === "string" &&
            (item.zone === 1 || item.zone === 2 || item.zone === 3) &&
            typeof item.detail === "string"
          ) {
            defaultTelemetry.keyMoments.push({
              tick: item.tick,
              type: item.type,
              zone: item.zone,
              detail: item.detail,
            });
          }
        }
      }
    }

    if (rawMind !== null) {
      if (rawMind.speechTier === 1 || rawMind.speechTier === 2 || rawMind.speechTier === 3) {
        defaultMind.speechTier = rawMind.speechTier;
      }
      if (isRecord(rawMind.traits)) {
        defaultMind.traits = {
          caution: typeof rawMind.traits.caution === "number" ? rawMind.traits.caution : 40,
          trustInBoy: typeof rawMind.traits.trustInBoy === "number" ? rawMind.traits.trustInBoy : 50,
          curiosity: typeof rawMind.traits.curiosity === "number" ? rawMind.traits.curiosity : 45,
        };
      }
      if (Array.isArray(rawMind.memoryLog)) {
        defaultMind.memoryLog = rawMind.memoryLog.filter(
          (entry): entry is string => typeof entry === "string" && entry.length > 0
        );
      }
    }
    return { telemetry: defaultTelemetry, mind: defaultMind };
  }

  // Fallback regex extraction for free-form prompts
  const tierMatch = /speechTier["']?\s*[:=]\s*([123])/i.exec(userPrompt);
  if (tierMatch?.[1] === "2") defaultMind.speechTier = 2;
  else if (tierMatch?.[1] === "3") defaultMind.speechTier = 3;
  else defaultMind.speechTier = 1;

  if (userPrompt.includes("wrecked")) defaultTelemetry.outcome = "wrecked";
  else if (userPrompt.includes("emergency_retreat")) defaultTelemetry.outcome = "emergency_retreat";

  return { telemetry: defaultTelemetry, mind: defaultMind };
}

function buildMockMorningReport(ctx: ParsedMorningContext): MorningReport {
  const { telemetry, mind } = ctx;
  const { scrap, core_shard: coreShard, rare_core: rareCore } = telemetry.lootCollected;
  const totalLoot = scrap + coreShard + rareCore;
  const firstMoment = telemetry.keyMoments[0];

  const suggestions: PatchSuggestion[] = [];
  if (telemetry.outcome === "wrecked" || telemetry.endHpPct <= 35) {
    suggestions.push({
      title: "Früher ins Camp zurückkehren",
      reason: `HP fiel auf ${telemetry.endHpPct} % (${telemetry.outcome}).`,
      suggestedInstruction: "Ziehe bei unter 40 % HP sofort ins Camp zurück.",
    });
  } else if (telemetry.outcome === "emergency_retreat" || telemetry.endBatteryPct <= 15) {
    suggestions.push({
      title: "Batterie-Reserve sichern",
      reason: `Restbatterie lag bei ${telemetry.endBatteryPct} %.`,
      suggestedInstruction: "Brich die Tour bei unter 25 % Batterie rechtzeitig ab.",
    });
  } else {
    suggestions.push({
      title: "Sammelradius und Beacon verknüpfen",
      reason: `${totalLoot} Ressourcen erfolgreich geborgen.`,
      suggestedInstruction: "Sammle nahes Loot bis 6 m ein und steuere danach Beacon B1 an.",
    });
  }

  if (telemetry.lootLost > 0) {
    suggestions.push({
      title: "Cargo rechtzeitig sichern",
      reason: `${telemetry.lootLost} Beute ging beim Ausfall verloren.`,
      suggestedInstruction: "Kehre sofort zurück, sobald der Frachtraum voll ist.",
    });
  } else if (firstMoment !== undefined) {
    suggestions.push({
      title: `Sektor ${firstMoment.zone} vorsichtiger erkunden`,
      reason: firstMoment.detail.slice(0, 220),
      suggestedInstruction: `Meide Risiken in Zone ${firstMoment.zone} und halte Abstand zu unbekannten Signalen.`,
    });
  }

  if (mind.speechTier === 1) {
    const statusToken =
      telemetry.outcome === "wrecked"
        ? "WRACK-NOTBERGUNG"
        : telemetry.outcome === "emergency_retreat"
          ? "NOT-RÜCKZUG"
          : "RÜCKKEHR OK";
    return {
      reportText: `TAG ${telemetry.day}. STATUS: ${statusToken}. HP ${telemetry.endHpPct} %. BATTERIE ${telemetry.endBatteryPct} %. BEUTE: ${scrap} SCHROTT, ${coreShard} KERNE, ${rareCore} SELTEN.${firstMoment ? ` KONTAKT ZONE ${firstMoment.zone}.` : ""} SYSTEM BEREIT.`,
      patchSuggestions: suggestions.slice(0, 2),
      memoryEntry: `Tag ${telemetry.day}: ${statusToken}, ${totalLoot} Beute gesichert.`,
    };
  }

  if (mind.speechTier === 2) {
    return {
      reportText: `Einsatzbericht Tag ${telemetry.day}: Einsatz mit Status '${telemetry.outcome}' beendet (${telemetry.endHpPct} % HP, ${telemetry.endBatteryPct} % Batterie). Ich habe ${scrap} Schrott, ${coreShard} Energiekerne und ${rareCore} seltene Kerne gesammelt.${firstMoment ? ` In Zone ${firstMoment.zone} registrierte ich: ${firstMoment.detail}.` : ""} Sollen wir die Rückzugsschwelle für den nächsten Durchlauf nachjustieren?`,
      patchSuggestions: suggestions.slice(0, 2),
      memoryEntry: `Tag ${telemetry.day}: ${totalLoot} Ressourcen geborgen, Status ${telemetry.outcome}.`,
    };
  }

  const lastMemory = mind.memoryLog[mind.memoryLog.length - 1];
  const memoryClause = lastMemory ? ` Seit „${lastMemory.slice(0, 60)}“ arbeite ich spürbar ruhiger.` : "";
  const traitNote =
    mind.traits.caution >= 60
      ? "Meine Sensorik bleibt nach den letzten Kontakten besonders wachsam."
      : `Mit Vertrauen ${mind.traits.trustInBoy}/100 und Neugier ${mind.traits.curiosity}/100 bin ich bereit für tiefere Sektoren.`;

  return {
    reportText: `Guten Morgen! Tag ${telemetry.day} liegt hinter uns (${telemetry.outcome}, ${telemetry.endHpPct} % HP). Ich bringe ${scrap} Schrott, ${coreShard} Kerne und ${rareCore} seltene Kerne für unsere Gadgets mit.${firstMoment ? ` In Zone ${firstMoment.zone} fiel mir auf: ${firstMoment.detail}.` : ""} ${traitNote}${memoryClause} Welchen Sektor nehmen wir als Nächstes ins Visier?`,
    patchSuggestions: suggestions.slice(0, 2),
    memoryEntry: `Tag ${telemetry.day} gemeinsam ausgewertet (${totalLoot} Teile, Vertrauen ${mind.traits.trustInBoy}/100).`,
  };
}

export class MockLlmClient implements LlmClient {
  private readonly mode: MockLlmMode;
  private readonly scriptedQueue: MockScriptedResponse[];
  private readonly recordedCalls: MockPromptCall[] = [];

  public constructor(options: MockLlmClientOptions = {}) {
    this.mode = options.mode ?? "valid";
    this.scriptedQueue = [...(options.scriptedResponses ?? [])];
  }

  public get calls(): readonly MockPromptCall[] {
    return this.recordedCalls;
  }

  public enqueueResponse(...responses: MockScriptedResponse[]): void {
    this.scriptedQueue.push(...responses);
  }

  public reset(): void {
    this.scriptedQueue.length = 0;
    this.recordedCalls.length = 0;
  }

  public async completeJson(systemPrompt: string, userPrompt: string): Promise<string> {
    const callIndex = this.recordedCalls.length + 1;
    const kind = detectPromptKind(systemPrompt, userPrompt);
    const isRepairAttempt = detectRepairAttempt(userPrompt);

    let response: string;
    const scripted = this.scriptedQueue.shift();

    if (scripted !== undefined) {
      response =
        typeof scripted === "function"
          ? scripted({ callIndex, kind, systemPrompt, userPrompt, isRepairAttempt })
          : scripted;
    } else if (this.mode === "always_invalid" || this.mode === "invalid_json") {
      response = "INVALID_MOCK_RESPONSE {{{ nicht parsebar";
    } else if (kind === "morning_report") {
      const parsedMorning = parseMorningContext(userPrompt);
      response = JSON.stringify(buildMockMorningReport(parsedMorning));
    } else {
      const parsedCompiler = parseCompilerPrompt(userPrompt);
      if (this.mode === "repair_once_locked_sensor" && !isRepairAttempt) {
        response = JSON.stringify(buildLockedSensorAttempt(parsedCompiler));
      } else {
        response = JSON.stringify(buildValidMockScript(parsedCompiler));
      }
    }

    this.recordedCalls.push({
      callIndex,
      kind,
      systemPrompt,
      userPrompt,
      response,
    });

    return response;
  }
}

export interface LlmEnvConfig {
  mode: "mock" | "live";
  baseUrl: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
}

export interface LlmEnvOverrides {
  mode?: "mock" | "live";
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
  mockOptions?: MockLlmClientOptions;
  fetchImpl?: typeof fetch;
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readProcessEnvVar(key: string): string | undefined {
  if (typeof process === "undefined" || !process.env) {
    return undefined;
  }
  return readNonEmptyString(process.env[key]);
}

function readViteAndProcessEnv(): Record<string, string | undefined> {
  const hasMetaEnv = typeof import.meta !== "undefined" && Boolean(import.meta.env);
  return {
    VITE_LLM_MODE:
      (hasMetaEnv ? readNonEmptyString(import.meta.env.VITE_LLM_MODE) : undefined) ??
      readProcessEnvVar("VITE_LLM_MODE"),
    VITE_LLM_BASE_URL:
      (hasMetaEnv ? readNonEmptyString(import.meta.env.VITE_LLM_BASE_URL) : undefined) ??
      readProcessEnvVar("VITE_LLM_BASE_URL"),
    VITE_LLM_MODEL:
      (hasMetaEnv ? readNonEmptyString(import.meta.env.VITE_LLM_MODEL) : undefined) ??
      readProcessEnvVar("VITE_LLM_MODEL"),
    VITE_LLM_API_KEY:
      (hasMetaEnv ? readNonEmptyString(import.meta.env.VITE_LLM_API_KEY) : undefined) ??
      readProcessEnvVar("VITE_LLM_API_KEY"),
    VITE_LLM_TIMEOUT_MS:
      (hasMetaEnv ? readNonEmptyString(import.meta.env.VITE_LLM_TIMEOUT_MS) : undefined) ??
      readProcessEnvVar("VITE_LLM_TIMEOUT_MS"),
  };
}

export function resolveLlmEnvConfig(overrides: LlmEnvOverrides = {}): LlmEnvConfig {
  const env = readViteAndProcessEnv();
  const rawMode = overrides.mode ?? env.VITE_LLM_MODE;
  const mode: "mock" | "live" = rawMode === "live" ? "live" : "mock";

  const baseUrl = overrides.baseUrl ?? env.VITE_LLM_BASE_URL ?? DEFAULT_BASE_URL;
  const model = overrides.model ?? env.VITE_LLM_MODEL ?? DEFAULT_MODEL;
  const apiKey = overrides.apiKey ?? env.VITE_LLM_API_KEY;

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (typeof overrides.timeoutMs === "number" && overrides.timeoutMs > 0) {
    timeoutMs = overrides.timeoutMs;
  } else if (env.VITE_LLM_TIMEOUT_MS !== undefined) {
    const parsed = Number.parseInt(env.VITE_LLM_TIMEOUT_MS, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      timeoutMs = parsed;
    }
  }

  return {
    mode,
    baseUrl: normalizeBaseUrl(baseUrl),
    model,
    apiKey,
    timeoutMs,
  };
}

export function createLlmClientFromEnv(overrides: LlmEnvOverrides = {}): LlmClient {
  const config = resolveLlmEnvConfig(overrides);
  if (config.mode === "live") {
    return new OpenAiCompatibleClient({
      baseUrl: config.baseUrl,
      model: config.model,
      apiKey: config.apiKey,
      timeoutMs: config.timeoutMs,
      fetchImpl: overrides.fetchImpl,
    });
  }
  return new MockLlmClient(overrides.mockOptions);
}
