import {
  ActionId,
  BotScript,
  BotScriptSchema,
  CapabilityManifest,
  HARDWARE_CATALOG,
  HardwareId,
  SensorId,
} from "../contracts";

export type ValidationResult =
  | { ok: true; script: BotScript }
  | { ok: false; errors: string[] };

function findUnlockingHardwareForSensor(sensor: SensorId): HardwareId | null {
  const entries = Object.values(HARDWARE_CATALOG);
  for (const spec of entries) {
    if (spec.unlockedSensors.includes(sensor)) {
      return spec.id;
    }
  }
  return null;
}

function findUnlockingHardwareForAction(action: ActionId): HardwareId | null {
  const entries = Object.values(HARDWARE_CATALOG);
  for (const spec of entries) {
    if (spec.unlockedActions.includes(action)) {
      return spec.id;
    }
  }
  return null;
}

/**
 * Validates a raw BotScript payload against BotScriptSchema and the bot's CapabilityManifest.
 * Reports precise errors naming the offending rule, limits, and locked sensors/actions.
 */
export function validateBotScript(
  raw: unknown,
  manifest: CapabilityManifest
): ValidationResult {
  const parsed = BotScriptSchema.safeParse(raw);
  if (!parsed.success) {
    const schemaErrors = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "root";
      return `Schema error at '${path}': ${issue.message}`;
    });
    return { ok: false, errors: schemaErrors };
  }

  const script = parsed.data;
  const errors: string[] = [];

  if (script.rules.length > manifest.maxRules) {
    errors.push(
      `Script '${script.scriptName}' defines ${script.rules.length} rules, exceeding limit of ${manifest.maxRules} (requires cpu_tactical)`
    );
  }

  const unlockedSensors = new Set<SensorId>(manifest.unlockedSensors);
  const unlockedActions = new Set<ActionId>(manifest.unlockedActions);

  for (const rule of script.rules) {
    if (rule.when.all.length > manifest.maxConditionsPerRule) {
      errors.push(
        `Rule ${rule.id} has ${rule.when.all.length} conditions, exceeding maxConditionsPerRule (${manifest.maxConditionsPerRule}; requires cpu_tactical)`
      );
    }

    for (const cond of rule.when.all) {
      if (!unlockedSensors.has(cond.sensor)) {
        const requiredHw = findUnlockingHardwareForSensor(cond.sensor);
        const hint = requiredHw ? ` (requires ${requiredHw})` : "";
        errors.push(
          `Rule ${rule.id} uses locked sensor '${cond.sensor}'${hint}`
        );
      }
    }

    if (!unlockedActions.has(rule.do.action)) {
      const requiredHw = findUnlockingHardwareForAction(rule.do.action);
      const hint = requiredHw ? ` (requires ${requiredHw})` : "";
      errors.push(
        `Rule ${rule.id} uses locked action '${rule.do.action}'${hint}`
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, script };
}
