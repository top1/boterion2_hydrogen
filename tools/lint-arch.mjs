import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx"]);

function walkDir(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(full));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function getLayer(srcRoot, filePath) {
  const rel = path.relative(srcRoot, filePath).replace(/\\/g, "/");
  const first = rel.split("/")[0];
  if (first === "contracts" || first === "core" || first === "ai" || first === "render" || first === "ui") {
    return first;
  }
  return "root";
}

function getPackageName(specifier) {
  if (specifier.startsWith("@")) {
    return specifier.split("/").slice(0, 2).join("/");
  }
  return specifier.split("/")[0];
}

function resolveImportTarget(srcRoot, fromFile, specifier) {
  if (specifier.endsWith(".css")) {
    return { kind: "css", specifier };
  }
  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    const resolved = specifier.startsWith("/")
      ? path.join(path.dirname(srcRoot), specifier)
      : path.resolve(path.dirname(fromFile), specifier);
    const relToSrc = path.relative(srcRoot, resolved).replace(/\\/g, "/");
    if (relToSrc.startsWith("..")) {
      return { kind: "outside-src", path: resolved };
    }
    const seg = relToSrc.split("/")[0];
    if (seg === "contracts" || seg === "core" || seg === "ai" || seg === "render" || seg === "ui") {
      return { kind: "layer", layer: seg, rel: relToSrc };
    }
    return { kind: "layer", layer: "root", rel: relToSrc };
  }
  return { kind: "package", pkg: getPackageName(specifier), specifier };
}

const ALLOWED_PACKAGES = {
  contracts: new Set(["zod"]),
  core: new Set([]),
  ai: new Set([]),
  render: new Set(["three"]),
  ui: new Set(["react", "react-dom"]),
  root: new Set(["react", "react-dom"]),
};

const ALLOWED_LAYERS = {
  contracts: new Set(["contracts"]),
  core: new Set(["contracts", "core"]),
  ai: new Set(["contracts", "ai"]),
  render: new Set(["contracts", "core", "render"]),
  ui: new Set(["contracts", "core", "ai", "render", "ui"]),
  root: new Set(["contracts", "core", "ai", "render", "ui", "root"]),
};

function checkImportSpecifier(violations, srcRoot, filePath, relFile, layer, specifier, line) {
  const target = resolveImportTarget(srcRoot, filePath, specifier);

  if (target.kind === "css") {
    if (layer !== "ui" && layer !== "root") {
      violations.push(`${relFile}:${line} – CSS import "${specifier}" is not allowed in src/${layer}/`);
    }
    return;
  }

  if (target.kind === "outside-src") {
    violations.push(`${relFile}:${line} – Import "${specifier}" escapes src/`);
    return;
  }

  if (target.kind === "package") {
    const allowed = ALLOWED_PACKAGES[layer];
    if (!allowed || !allowed.has(target.pkg)) {
      violations.push(
        `${relFile}:${line} – Forbidden external import "${specifier}" in src/${layer}/ (allowed: ${
          allowed && allowed.size > 0 ? [...allowed].join(", ") : "none"
        })`
      );
    }
    return;
  }

  const allowedLayers = ALLOWED_LAYERS[layer];
  if (!allowedLayers || !allowedLayers.has(target.layer)) {
    violations.push(
      `${relFile}:${line} – Forbidden cross-layer import "${specifier}" from src/${layer}/ to src/${target.layer}/`
    );
    return;
  }

  if (layer === "render" && target.layer === "core" && target.rel.includes("progression")) {
    violations.push(
      `${relFile}:${line} – Forbidden mutating core import "${specifier}" in src/render/`
    );
  }
}

export function lintArchitecture(rootDir = process.cwd()) {
  const srcRoot = path.join(rootDir, "src");
  const files = walkDir(srcRoot);
  const violations = [];

  for (const filePath of files) {
    const relFile = path.relative(rootDir, filePath).replace(/\\/g, "/");
    const layer = getLayer(srcRoot, filePath);
    const sourceText = fs.readFileSync(filePath, "utf8");
    const scriptKind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2022, true, scriptKind);

    // Check banned suppression comments
    const lines = sourceText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i] ?? "";
      if (/@ts-ignore\b|@ts-expect-error\b/.test(lineText)) {
        violations.push(`${relFile}:${i + 1} – Forbidden TypeScript suppression comment (@ts-ignore / @ts-expect-error)`);
      }
    }

    function lineOf(node) {
      return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    }

    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        checkImportSpecifier(
          violations,
          srcRoot,
          filePath,
          relFile,
          layer,
          node.moduleSpecifier.text,
          lineOf(node)
        );
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        checkImportSpecifier(
          violations,
          srcRoot,
          filePath,
          relFile,
          layer,
          node.moduleSpecifier.text,
          lineOf(node)
        );
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        checkImportSpecifier(
          violations,
          srcRoot,
          filePath,
          relFile,
          layer,
          node.arguments[0].text,
          lineOf(node)
        );
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        checkImportSpecifier(
          violations,
          srcRoot,
          filePath,
          relFile,
          layer,
          node.arguments[0].text,
          lineOf(node)
        );
      }

      // Ban `any` keyword
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        violations.push(`${relFile}:${lineOf(node)} – Forbidden "any" type`);
      }

      // Ban `as unknown as ...`
      if (
        ts.isAsExpression(node) &&
        ts.isAsExpression(node.expression) &&
        node.expression.type.kind === ts.SyntaxKind.UnknownKeyword
      ) {
        violations.push(`${relFile}:${lineOf(node)} – Forbidden "as unknown as ..." cast`);
      }

      // Ban eval() and new Function() everywhere in src/
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "eval"
      ) {
        violations.push(`${relFile}:${lineOf(node)} – Forbidden eval() call`);
      }
      if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "Function"
      ) {
        violations.push(`${relFile}:${lineOf(node)} – Forbidden new Function() call`);
      }

      // Core & Contracts & AI runtime restrictions
      if (layer === "core") {
        if (
          ts.isPropertyAccessExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "Math" &&
          node.name.text === "random"
        ) {
          violations.push(`${relFile}:${lineOf(node)} – Forbidden Math.random() in src/core/ (use rng.ts)`);
        }
        if (
          ts.isPropertyAccessExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "Date" &&
          node.name.text === "now"
        ) {
          violations.push(`${relFile}:${lineOf(node)} – Forbidden Date.now() in src/core/`);
        }
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "fetch"
        ) {
          violations.push(`${relFile}:${lineOf(node)} – Forbidden fetch() in src/core/`);
        }
      }

      if (layer === "core" || layer === "contracts" || layer === "ai") {
        if (ts.isIdentifier(node) && (node.text === "window" || node.text === "document")) {
          const parent = node.parent;
          const isPropertyName =
            (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
            (ts.isPropertyAssignment(parent) && parent.name === node) ||
            (ts.isPropertySignature(parent) && parent.name === node) ||
            (ts.isParameter(parent) && parent.name === node) ||
            (ts.isVariableDeclaration(parent) && parent.name === node);
          if (!isPropertyName) {
            violations.push(
              `${relFile}:${lineOf(node)} – Forbidden DOM global "${node.text}" in src/${layer}/`
            );
          }
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sf);
  }

  return { checkedFiles: files.length, violations };
}

const isCli =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
  const { checkedFiles, violations } = lintArchitecture(targetDir);
  if (violations.length > 0) {
    console.error(`Architecture lint failed (${violations.length} violation(s) across ${checkedFiles} files):`);
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log(`lint:arch OK (${checkedFiles} files checked, 0 violations)`);
}
