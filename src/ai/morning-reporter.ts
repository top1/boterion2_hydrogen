import {
  MorningReportSchema,
  type BotMindState,
  type MorningReport,
  type NightTelemetry,
  type PatchSuggestion,
  type SpeechTier,
} from "../contracts";
import { extractFirstJsonObject } from "./json-extract";
import type { LlmClient } from "./llm-client";

export interface GenerateMorningReportParams {
  client: LlmClient;
  telemetry: NightTelemetry;
  mind: BotMindState;
}

const MAX_MORNING_REPORT_ATTEMPTS = 2; // 1 initial attempt + 1 retry

function clampChars(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed.length > 0 ? trimmed : "-";
  }
  if (maxLength <= 3) {
    return trimmed.slice(0, maxLength);
  }
  return `${trimmed.slice(0, maxLength - 3).trimEnd()}...`;
}

function clampWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) {
    return "-";
  }
  if (words.length <= maxWords) {
    return words.join(" ");
  }
  return words.slice(0, maxWords).join(" ");
}

function getSpeechTierGuidance(tier: SpeechTier): string {
  if (tier === 1) {
    return [
      "speechTier = 1 (MECHANICAL / TELEGRAPHIC):",
      "- Speak in short, choppy, robotic fragments (mostly uppercase or terse telemetry phrases).",
      '- Example style: "KONTAKT SEKTOR 2. SCHADEN 35 %. RÜCKZUG. BEUTE: 3 SCHROTT."',
      "- No emotional reflection or casual chatter.",
    ].join("\n");
  }
  if (tier === 2) {
    return [
      "speechTier = 2 (FACTUAL / CURIOUS):",
      "- Speak factually in complete sentences with initial observations and 1 tactical follow-up question for the boy.",
      "- Curious about unknown signals or hazards; concise and constructive.",
    ].join("\n");
  }
  return [
    "speechTier = 3 (PARTNER-LIKE / REFLECTIVE):",
    "- Speak as a trusted partner to the boy, warm yet focused.",
    "- Connect sensor observations, your traits (caution/trustInBoy/curiosity), and memoryLog with the boy's gadget and exploration goals.",
  ].join("\n");
}

function buildMorningSystemPrompt(mind: BotMindState): string {
  return [
    "You are the Bot's morning chronicler in 'Boy & Bot'.",
    "Output ONLY a single valid JSON object matching MorningReportSchema. Do NOT output markdown or commentary.",
    "Schema constraints:",
    '- "reportText": string, non-empty, AT MOST 120 words, written in German matching the required speechTier voice.',
    '- "patchSuggestions": array of 1 to 2 objects, each with:',
    '  - "title": string (1..80 chars)',
    '  - "reason": string (1..240 chars)',
    '  - "suggestedInstruction": string (1..320 chars, actionable natural-language instruction for the script compiler)',
    '- "memoryEntry": single-sentence string (1..240 chars) summarizing tonight for the bot memory log.',
    "",
    getSpeechTierGuidance(mind.speechTier),
  ].join("\n");
}

function buildMorningContextPayload(
  telemetry: NightTelemetry,
  mind: BotMindState
): string {
  const payload = {
    mind: {
      speechTier: mind.speechTier,
      traits: mind.traits,
      memoryLog: mind.memoryLog,
    },
    telemetry,
  };
  return `[MORNING_REPORT_CONTEXT]\n${JSON.stringify(payload, null, 2)}`;
}

function buildInitialMorningUserPrompt(
  telemetry: NightTelemetry,
  mind: BotMindState
): string {
  const memoryText =
    mind.memoryLog.length > 0
      ? mind.memoryLog.map((m, idx) => `${idx + 1}. ${m}`).join("\n")
      : "(keine bisherigen Erinnerungen)";

  return [
    `Generate the morning report for Day ${telemetry.day}.`,
    `Active speechTier: ${mind.speechTier}`,
    `Bot traits: caution=${mind.traits.caution}, trustInBoy=${mind.traits.trustInBoy}, curiosity=${mind.traits.curiosity}`,
    "Recent memoryLog:",
    memoryText,
    "",
    buildMorningContextPayload(telemetry, mind),
  ].join("\n");
}

function buildRetryMorningUserPrompt(
  telemetry: NightTelemetry,
  mind: BotMindState,
  previousResponse: string,
  errors: string[]
): string {
  const truncatedPrev =
    previousResponse.length > 1500
      ? `${previousResponse.slice(0, 1500)}\n...(truncated)`
      : previousResponse;

  return [
    "RETRY ATTEMPT 2 of 2.",
    "Your previous MorningReport JSON was invalid. Fix ALL errors below and return a schema-compliant JSON object.",
    "",
    "Validation errors:",
    ...errors.map((err) => `- ${err}`),
    "",
    "Previous invalid output:",
    truncatedPrev.length > 0 ? truncatedPrev : "(empty response)",
    "",
    buildMorningContextPayload(telemetry, mind),
  ].join("\n");
}

function buildFallbackSuggestions(telemetry: NightTelemetry): PatchSuggestion[] {
  const { scrap, core_shard: coreShard, rare_core: rareCore } = telemetry.lootCollected;
  const totalLoot = scrap + coreShard + rareCore;
  const firstMoment = telemetry.keyMoments[0];

  const suggestions: PatchSuggestion[] = [];

  if (telemetry.outcome === "wrecked" || telemetry.endHpPct <= 35) {
    suggestions.push({
      title: clampChars("Früher ins Camp zurückziehen", 80),
      reason: clampChars(
        `HP fiel auf ${Math.round(telemetry.endHpPct)} % (${telemetry.outcome}).`,
        240
      ),
      suggestedInstruction: clampChars(
        "Ziehe bei unter 40 % HP sofort ins Camp zurück, um Schäden zu vermeiden.",
        320
      ),
    });
  } else if (telemetry.outcome === "emergency_retreat" || telemetry.endBatteryPct <= 15) {
    suggestions.push({
      title: clampChars("Batterie-Reserve erhöhen", 80),
      reason: clampChars(
        `Restbatterie sank auf ${Math.round(telemetry.endBatteryPct)} %.`,
        240
      ),
      suggestedInstruction: clampChars(
        "Kehre bereits bei unter 25 % Batterie rechtzeitig ins Camp zurück.",
        320
      ),
    });
  } else {
    suggestions.push({
      title: clampChars("Sammel-Priorität verfeinern", 80),
      reason: clampChars(
        `Stabile Tour mit ${totalLoot} geborgenen Ressourcen.`,
        240
      ),
      suggestedInstruction: clampChars(
        "Sammle nahe Objekte im Radius 6 m ein und steuere danach den nächsten Beacon an.",
        320
      ),
    });
  }

  if (telemetry.lootLost > 0) {
    suggestions.push({
      title: clampChars("Vollen Frachtraum früher sichern", 80),
      reason: clampChars(
        `${telemetry.lootLost} Beutestücke gingen auf dem Rückweg verloren.`,
        240
      ),
      suggestedInstruction: clampChars(
        "Kehre sofort ins Camp zurück, sobald kein freier Cargo-Slot mehr frei ist.",
        320
      ),
    });
  } else if (firstMoment?.missingCapabilityHint !== undefined) {
    suggestions.push({
      title: clampChars(`Modul-Lücke (${firstMoment.missingCapabilityHint}) beachten`, 80),
      reason: clampChars(
        `Zone ${firstMoment.zone}: ${firstMoment.detail}`,
        240
      ),
      suggestedInstruction: clampChars(
        `Halte in Zone ${firstMoment.zone} mehr Abstand und brich bei unter 35 % HP ab.`,
        320
      ),
    });
  } else if (firstMoment !== undefined) {
    suggestions.push({
      title: clampChars(`Sektor ${firstMoment.zone} vorsichtiger ansteuern`, 80),
      reason: clampChars(firstMoment.detail, 240),
      suggestedInstruction: clampChars(
        `Priorisiere Sicherheit vor Gier in Zone ${firstMoment.zone}.`,
        320
      ),
    });
  }

  return suggestions.slice(0, 2);
}

/**
 * Generates a deterministic, schema-compliant MorningReport tailored to `mind.speechTier`,
 * `mind.traits`, and `mind.memoryLog` when the LLM output cannot be parsed or validated.
 */
export function buildFallbackMorningReport(
  telemetry: NightTelemetry,
  mind: BotMindState
): MorningReport {
  const { scrap, core_shard: coreShard, rare_core: rareCore } = telemetry.lootCollected;
  const totalLoot = scrap + coreShard + rareCore;
  const hp = Math.round(telemetry.endHpPct);
  const battery = Math.round(telemetry.endBatteryPct);
  const firstMoment = telemetry.keyMoments[0];
  const patchSuggestions = buildFallbackSuggestions(telemetry);

  if (mind.speechTier === 1) {
    const statusCode =
      telemetry.outcome === "wrecked"
        ? "WRACK"
        : telemetry.outcome === "emergency_retreat"
          ? "NOT-RÜCKZUG"
          : "RÜCKKEHR";
    const momentClause = firstMoment
      ? ` KONTAKT SEKTOR ${firstMoment.zone}. EREIGNIS: ${firstMoment.type.toUpperCase()}.`
      : "";
    const lossClause =
      telemetry.lootLost > 0 ? ` VERLUST: ${telemetry.lootLost}.` : "";

    return MorningReportSchema.parse({
      reportText: clampWords(
        `TAG ${telemetry.day}. STATUS: ${statusCode}. HP ${hp} %. BATTERIE ${battery} %. BEUTE: ${scrap} SCHROTT, ${coreShard} KERNE, ${rareCore} SELTEN.${lossClause}${momentClause} BEREIT FÜR WARTUNG.`,
        120
      ),
      patchSuggestions,
      memoryEntry: clampChars(
        `Tag ${telemetry.day}: ${statusCode}, ${totalLoot} Beute, ${hp}% HP.`,
        240
      ),
    });
  }

  const outcomeGerman =
    telemetry.outcome === "wrecked"
      ? "einem Wrack-Ausfall"
      : telemetry.outcome === "emergency_retreat"
        ? "einem Batterie-Notrückzug"
        : "einer sicheren Rückkehr";

  if (mind.speechTier === 2) {
    const momentClause = firstMoment
      ? ` In Zone ${firstMoment.zone} registrierte ich: ${clampChars(firstMoment.detail, 90)}.`
      : "";
    const lossClause =
      telemetry.lootLost > 0
        ? ` Leider gingen ${telemetry.lootLost} Einheiten verloren.`
        : "";

    return MorningReportSchema.parse({
      reportText: clampWords(
        `Einsatzbericht Tag ${telemetry.day}: Die Tour endete mit ${outcomeGerman} (${hp} % HP, ${battery} % Batterie). Geborgen: ${scrap} Schrott, ${coreShard} Kerne und ${rareCore} seltene Kerne.${lossClause}${momentClause} Sollen wir für die nächste Nacht die Rückzugsschwelle anpassen?`,
        120
      ),
      patchSuggestions,
      memoryEntry: clampChars(
        `Tag ${telemetry.day} (${telemetry.outcome}): ${totalLoot} Ressourcen geborgen bei ${hp}% Rest-HP.`,
        240
      ),
    });
  }

  const lastMemory = mind.memoryLog[mind.memoryLog.length - 1];
  const memoryClause = lastMemory
    ? ` Aus „${clampChars(lastMemory, 50)}“ habe ich gelernt.`
    : "";
  const traitClause =
    mind.traits.caution >= 60
      ? "Meine Vorsicht ist erhöht, deshalb achte ich stärker auf sichere Rückwege."
      : `Mit Vertrauen ${Math.round(mind.traits.trustInBoy)}/100 und Neugier ${Math.round(mind.traits.curiosity)}/100 plane ich mutiger mit dir.`;
  const momentClause = firstMoment
    ? ` In Zone ${firstMoment.zone} fiel mir auf: ${clampChars(firstMoment.detail, 80)}.`
    : "";

  return MorningReportSchema.parse({
    reportText: clampWords(
      `Guten Morgen! Tag ${telemetry.day} endete mit ${outcomeGerman} (${hp} % HP, ${battery} % Batterie). Ich habe ${scrap} Schrott, ${coreShard} Kerne und ${rareCore} seltene Kerne für deine Gadgets mitgebracht.${momentClause} ${traitClause}${memoryClause} Welchen Plan schmieden wir als Nächstes?`,
      120
    ),
    patchSuggestions,
    memoryEntry: clampChars(
      `Tag ${telemetry.day} gemeinsam ausgewertet: ${totalLoot} Ressourcen heimgebracht, Vertrauen ${Math.round(mind.traits.trustInBoy)}/100.`,
      240
    ),
  });
}

/**
 * Generates a character-driven MorningReport from night telemetry and BotMindState.
 * Validates against MorningReportSchema, performs up to 1 LLM retry with exact error details,
 * and falls back deterministically to a speechTier-appropriate template if validation still fails.
 */
export async function generateMorningReport(
  params: GenerateMorningReportParams
): Promise<MorningReport> {
  const { client, telemetry, mind } = params;
  const systemPrompt = buildMorningSystemPrompt(mind);

  let lastRawResponse = "";
  let lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_MORNING_REPORT_ATTEMPTS; attempt++) {
    const userPrompt =
      attempt === 1
        ? buildInitialMorningUserPrompt(telemetry, mind)
        : buildRetryMorningUserPrompt(telemetry, mind, lastRawResponse, lastErrors);

    let rawResponse = "";
    try {
      rawResponse = await client.completeJson(systemPrompt, userPrompt);
    } catch (err) {
      lastRawResponse = "";
      lastErrors = [
        `LLM request failed: ${err instanceof Error ? err.message : String(err)}`,
      ];
      continue;
    }

    lastRawResponse = rawResponse;

    const extracted = extractFirstJsonObject(rawResponse);
    if (!extracted.ok) {
      lastErrors = [`JSON extraction failed: ${extracted.error}`];
      continue;
    }

    const parsed = MorningReportSchema.safeParse(extracted.value);
    if (parsed.success) {
      return parsed.data;
    }

    lastErrors = parsed.error.issues.map((issue) =>
      issue.path.length > 0
        ? `${issue.path.join(".")}: ${issue.message}`
        : issue.message
    );
  }

  return buildFallbackMorningReport(telemetry, mind);
}
