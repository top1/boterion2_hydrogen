import type {
  BotScript,
  CapabilityManifest,
  NightTelemetry,
} from "../contracts";
import { extractFirstJsonObject } from "./json-extract";
import type { LlmClient } from "./llm-client";

export const MAX_COMPILE_ATTEMPTS = 3;

export type ScriptValidationResult =
  | {
      ok: true;
      script: BotScript;
    }
  | {
      ok: false;
      errors: string[];
    };

export type ValidationResult = ScriptValidationResult;

export interface RepairAttemptEntry {
  attempt: number;
  rawResponse: string;
  errors: string[];
}

export interface CompileBotScriptParams {
  client: LlmClient;
  instruction: string;
  manifest: CapabilityManifest;
  currentScript: BotScript;
  lastTelemetry?: NightTelemetry;
  validate: (raw: unknown, manifest: CapabilityManifest) => ScriptValidationResult;
}

export type CompileResult =
  | {
      ok: true;
      script: BotScript;
      attempts: number;
      repairHistory: RepairAttemptEntry[];
    }
  | {
      ok: false;
      fallbackScript: BotScript;
      attempts: number;
      errors: string[];
      repairHistory: RepairAttemptEntry[];
    };

function buildCompilerSystemPrompt(): string {
  return [
    "You are the tactical BotScript compiler for 'Boy & Bot'.",
    "Output ONLY a single valid JSON object matching BotScriptSchema. Do NOT output code, explanations, or markdown.",
    "Schema rules:",
    '- "scriptName": string (1..40 chars)',
    '- "rules": array of rule objects (length <= manifest.maxRules), each with:',
    '  - "id": string (1..32 chars, unique e.g. "r1")',
    '  - "priority": integer 0..1000 (highest runs first)',
    '  - "when": { "all": [ { "sensor": SensorId, "op": "<" | "<=" | "==" | ">=" | ">", "value": number } ] } (1..manifest.maxConditionsPerRule items)',
    '  - "do": { "action": ActionId, "params": { ... } }',
    '  - "reason": string (1..160 chars)',
    "Allowed ActionParams keys (strict object, omit unused keys):",
    '- moveToBeacon: { "beaconId": "B1" | "B2" | "B3" | "nearest" }',
    '- evadeEnemy: { "minSafeDist": number (> 0 and <= 32) }',
    '- collectHighTier: { "minTier": 1 | 2 | 3 }',
    "- All other actions: {}",
    "HARD CONSTRAINTS: Use ONLY sensors in manifest.unlockedSensors and actions in manifest.unlockedActions.",
    "Never exceed manifest.maxRules or manifest.maxConditionsPerRule.",
  ].join("\n");
}

function summarizeTelemetry(telemetry: NightTelemetry): Record<string, unknown> {
  return {
    day: telemetry.day,
    outcome: telemetry.outcome,
    ticksSurvived: telemetry.ticksSurvived,
    endHpPct: telemetry.endHpPct,
    endBatteryPct: telemetry.endBatteryPct,
    lootCollected: telemetry.lootCollected,
    lootLost: telemetry.lootLost,
    keyMoments: telemetry.keyMoments.slice(0, 4),
  };
}

function buildContextPayload(params: CompileBotScriptParams): string {
  const payload: Record<string, unknown> = {
    instruction: params.instruction,
    manifest: {
      installedHardware: params.manifest.installedHardware,
      unlockedSensors: params.manifest.unlockedSensors,
      unlockedActions: params.manifest.unlockedActions,
      maxRules: params.manifest.maxRules,
      maxConditionsPerRule: params.manifest.maxConditionsPerRule,
      maxHp: params.manifest.maxHp,
      maxBattery: params.manifest.maxBattery,
      cargoCapacity: params.manifest.cargoCapacity,
    },
    currentScript: params.currentScript,
  };

  if (params.lastTelemetry !== undefined) {
    payload.lastTelemetry = summarizeTelemetry(params.lastTelemetry);
  }

  return `[SCRIPT_COMPILER_CONTEXT]\n${JSON.stringify(payload, null, 2)}`;
}

function buildInitialUserPrompt(params: CompileBotScriptParams): string {
  return [
    "Compile the player instruction into a valid BotScript JSON object.",
    `Player instruction: ${params.instruction}`,
    "",
    buildContextPayload(params),
  ].join("\n");
}

function buildRepairUserPrompt(
  params: CompileBotScriptParams,
  attempt: number,
  previousResponse: string,
  errors: string[]
): string {
  const truncatedPrevious =
    previousResponse.length > 1500
      ? `${previousResponse.slice(0, 1500)}\n...(truncated)`
      : previousResponse;

  return [
    `REPAIR ATTEMPT ${attempt} of ${MAX_COMPILE_ATTEMPTS}.`,
    "Your previous BotScript JSON failed validation. Fix ALL errors listed below and return a valid JSON object.",
    "",
    "Validation errors:",
    ...errors.map((err) => `- ${err}`),
    "",
    "Reminder of hard limits:",
    `- unlockedSensors: ${params.manifest.unlockedSensors.join(", ")}`,
    `- unlockedActions: ${params.manifest.unlockedActions.join(", ")}`,
    `- maxRules: ${params.manifest.maxRules}`,
    `- maxConditionsPerRule: ${params.manifest.maxConditionsPerRule}`,
    "",
    "Previous invalid output:",
    truncatedPrevious.length > 0 ? truncatedPrevious : "(empty response)",
    "",
    buildContextPayload(params),
  ].join("\n");
}

/**
 * Compiles a natural-language player instruction into a validated BotScript
 * using a self-healing repair loop of up to 3 LLM attempts.
 * Falls back cleanly to `currentScript` if all attempts fail.
 */
export async function compileBotScript(
  params: CompileBotScriptParams
): Promise<CompileResult> {
  const systemPrompt = buildCompilerSystemPrompt();
  const repairHistory: RepairAttemptEntry[] = [];
  let lastErrors: string[] = [];
  let lastRawResponse = "";

  for (let attempt = 1; attempt <= MAX_COMPILE_ATTEMPTS; attempt++) {
    const userPrompt =
      attempt === 1
        ? buildInitialUserPrompt(params)
        : buildRepairUserPrompt(params, attempt, lastRawResponse, lastErrors);

    let rawResponse = "";
    try {
      rawResponse = await params.client.completeJson(systemPrompt, userPrompt);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastRawResponse = "";
      lastErrors = [`LLM request failed: ${message}`];
      repairHistory.push({
        attempt,
        rawResponse: "",
        errors: [...lastErrors],
      });
      continue;
    }

    lastRawResponse = rawResponse;

    const extracted = extractFirstJsonObject(rawResponse);
    if (!extracted.ok) {
      lastErrors = [`JSON extraction failed: ${extracted.error}`];
      repairHistory.push({
        attempt,
        rawResponse,
        errors: [...lastErrors],
      });
      continue;
    }

    let validation: ScriptValidationResult;
    try {
      validation = params.validate(extracted.value, params.manifest);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      validation = { ok: false, errors: [`Validator threw an error: ${message}`] };
    }

    if (validation.ok) {
      return {
        ok: true,
        script: validation.script,
        attempts: attempt,
        repairHistory,
      };
    }

    lastErrors =
      validation.errors.length > 0
        ? [...validation.errors]
        : ["BotScript validation failed with unknown error."];
    repairHistory.push({
      attempt,
      rawResponse,
      errors: [...lastErrors],
    });
  }

  return {
    ok: false,
    fallbackScript: params.currentScript,
    attempts: MAX_COMPILE_ATTEMPTS,
    errors: lastErrors,
    repairHistory,
  };
}
