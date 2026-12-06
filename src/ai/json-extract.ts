export type JsonExtractResult =
  | {
      ok: true;
      value: Record<string, unknown>;
      rawJson: string;
    }
  | {
      ok: false;
      error: string;
    };

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface ScanAttemptResult {
  found?: {
    value: Record<string, unknown>;
    rawJson: string;
  };
  sawBrace: boolean;
  sawUnclosedBrace: boolean;
  lastParseError?: string;
}

/**
 * Scans text for the first balanced `{ ... }` substring that parses as a JSON object.
 * Correctly handles nested braces, JSON string literals, and escape sequences (`\"`, `\\`).
 */
function scanForFirstJsonObject(text: string): ScanAttemptResult {
  let sawBrace = false;
  let sawUnclosedBrace = false;
  let lastParseError: string | undefined;

  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "{") {
      continue;
    }

    sawBrace = true;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let closedAt = -1;

    for (let cursor = start; cursor < text.length; cursor++) {
      const ch = text[cursor];
      if (ch === undefined) {
        break;
      }

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          closedAt = cursor;
          break;
        }
      }
    }

    if (closedAt === -1) {
      sawUnclosedBrace = true;
      continue;
    }

    const candidate = text.slice(start, closedAt + 1);
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isPlainJsonObject(parsed)) {
        return {
          found: { value: parsed, rawJson: candidate },
          sawBrace,
          sawUnclosedBrace,
        };
      }
      lastParseError = "Extracted JSON value is not an object.";
    } catch (err) {
      lastParseError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    sawBrace,
    sawUnclosedBrace,
    lastParseError,
  };
}

/**
 * Collects candidate inner contents from markdown code fences (e.g. ```json ... ```).
 */
function extractCodeFenceBlocks(text: string): string[] {
  const blocks: string[] = [];
  const fenceRegex = /```(?:[a-zA-Z0-9_-]+)?[ \t]*\r?\n?([\s\S]*?)```/g;
  let match: RegExpExecArray | null = fenceRegex.exec(text);
  while (match !== null) {
    const inner = match[1];
    if (inner !== undefined && inner.trim().length > 0) {
      blocks.push(inner);
    }
    match = fenceRegex.exec(text);
  }
  return blocks;
}

/**
 * Extracts and parses the first balanced JSON object from an arbitrary LLM response.
 * Strips markdown code fences (```json ... ```) and surrounding prose if present.
 */
export function extractFirstJsonObject(raw: string): JsonExtractResult {
  const normalized = raw.replace(/^\uFEFF/, "").trim();
  if (normalized.length === 0) {
    return {
      ok: false,
      error: "Empty LLM response: no JSON object found.",
    };
  }

  // First inspect fenced code blocks so stray `{` in leading prose does not interfere.
  const fencedBlocks = extractCodeFenceBlocks(normalized);
  let fenceParseError: string | undefined;
  let fenceUnclosed = false;

  for (const block of fencedBlocks) {
    const attempt = scanForFirstJsonObject(block);
    if (attempt.found) {
      return {
        ok: true,
        value: attempt.found.value,
        rawJson: attempt.found.rawJson,
      };
    }
    if (attempt.lastParseError) {
      fenceParseError = attempt.lastParseError;
    }
    if (attempt.sawUnclosedBrace) {
      fenceUnclosed = true;
    }
  }

  // Fall back to scanning the full text (handles unclosed fences or inline JSON with prose).
  const fullAttempt = scanForFirstJsonObject(normalized);
  if (fullAttempt.found) {
    return {
      ok: true,
      value: fullAttempt.found.value,
      rawJson: fullAttempt.found.rawJson,
    };
  }

  const parseError = fenceParseError ?? fullAttempt.lastParseError;
  if (parseError !== undefined) {
    return {
      ok: false,
      error: `Invalid JSON object: ${parseError}`,
    };
  }

  if (fenceUnclosed || fullAttempt.sawUnclosedBrace) {
    return {
      ok: false,
      error: "Unbalanced JSON braces: missing closing '}'.",
    };
  }

  return {
    ok: false,
    error: "No JSON object found in LLM response.",
  };
}
