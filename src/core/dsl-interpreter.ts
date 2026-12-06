import { BotScript, Condition, Operator, Rule } from "../contracts";

/**
 * Evaluates a single numeric comparison condition against a perception snapshot.
 * Missing/locked sensors always evaluate to false.
 */
export function evaluateCondition(
  condition: Condition,
  perception: Partial<Record<string, number>>
): boolean {
  const actual = perception[condition.sensor];
  if (actual === undefined || !Number.isFinite(actual)) {
    return false;
  }

  const op: Operator = condition.op;
  switch (op) {
    case "<":
      return actual < condition.value;
    case "<=":
      return actual <= condition.value;
    case "==":
      return actual === condition.value;
    case ">=":
      return actual >= condition.value;
    case ">":
      return actual > condition.value;
  }
}

/**
 * Returns rules sorted deterministically by priority descending, then rule ID ascending.
 */
export function sortRulesDeterministically(rules: readonly Rule[]): Rule[] {
  return [...rules].sort((a, b) => {
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}

/**
 * Selects the highest-priority rule whose `when.all` conditions are all satisfied.
 * Returns null if no rule matches (the simulator falls back to `wander`).
 */
export function selectActiveRule(
  script: BotScript,
  perception: Partial<Record<string, number>>
): Rule | null {
  const sorted = sortRulesDeterministically(script.rules);
  for (const rule of sorted) {
    let allMatch = true;
    for (const cond of rule.when.all) {
      if (!evaluateCondition(cond, perception)) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return rule;
    }
  }
  return null;
}
