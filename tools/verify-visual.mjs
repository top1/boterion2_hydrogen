import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright";

const ROOT_DIR = process.cwd();
const SCREENSHOTS_DIR = path.join(ROOT_DIR, "artifacts", "screenshots");
const MIN_SCREENSHOT_BYTES = 10 * 1024;

function findFreePort(preferredPort = 5179) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on("error", reject);
      fallback.listen(0, "127.0.0.1", () => {
        const addr = fallback.address();
        const port = typeof addr === "object" && addr ? addr.port : preferredPort + 1;
        fallback.close(() => resolve(port));
      });
    });
    server.listen(preferredPort, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : preferredPort;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, proc, getLogs, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(
        `Vite server exited prematurely (code=${proc.exitCode}). Logs:\n${getLogs()}`
      );
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
    } catch {
      // Server not listening yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}. Logs:\n${getLogs()}`);
}

async function launchBrowser() {
  try {
    return await chromium.launch({
      headless: true,
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
      ],
    });
  } catch (err) {
    console.warn("SwiftShader Chromium launch failed, falling back to default headless:", err);
    return await chromium.launch({ headless: true });
  }
}

async function settleFrames(page, extraMs = 350) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      })
  );
  if (extraMs > 0) {
    await page.waitForTimeout(extraMs);
  }
}

async function stopProcess(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (proc.exitCode === null) {
        proc.kill("SIGKILL");
      }
      resolve();
    }, 2500);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function main() {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

  const viteEntry = path.join(ROOT_DIR, "node_modules", "vite", "bin", "vite.js");
  if (!fs.existsSync(viteEntry)) {
    throw new Error(`Vite CLI not found at ${viteEntry}`);
  }

  const port = await findFreePort(5179);
  const baseUrl = `http://127.0.0.1:${port}`;
  let viteLogs = "";

  const viteProc = spawn(
    process.execPath,
    [viteEntry, "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  viteProc.stdout?.on("data", (chunk) => {
    viteLogs += chunk.toString("utf8");
  });
  viteProc.stderr?.on("data", (chunk) => {
    viteLogs += chunk.toString("utf8");
  });

  let browser = null;

  try {
    await waitForServer(baseUrl, viteProc, () => viteLogs);
    browser = await launchBrowser();

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    // 1. camp_day.png
    await page.goto(`${baseUrl}/?mode=day&seed=42`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-scene-ready="true"][data-scene-mode="day"]', {
      timeout: 15000,
    });
    await page.waitForSelector("canvas", { timeout: 10000 });
    await settleFrames(page, 400);
    const campDayPath = path.join(SCREENSHOTS_DIR, "camp_day.png");
    await page.screenshot({ path: campDayPath });

    // 2. night_replay.png
    await page.goto(`${baseUrl}/?autorun=night_demo&seed=42`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-scene-ready="true"][data-scene-mode="night_replay"]', {
      timeout: 15000,
    });
    await page.waitForFunction(
      () => {
        const el = document.querySelector("[data-replay-tick]");
        return el !== null && Number(el.getAttribute("data-replay-tick")) >= 40;
      },
      null,
      { timeout: 15000 }
    );
    await settleFrames(page, 150);
    const nightReplayPath = path.join(SCREENSHOTS_DIR, "night_replay.png");
    await page.screenshot({ path: nightReplayPath });

    // 3. bot_closeup.png
    await page.goto(`${baseUrl}/?autorun=bot_closeup&seed=42`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(
      '[data-scene-ready="true"][data-scene-mode="bot_closeup"][data-mounted-hardware-count="5"]',
      { timeout: 15000 }
    );
    if (fs.existsSync(path.join(ROOT_DIR, "public", "assets", "models", "assets.manifest.json"))) {
      await page.waitForSelector('[data-asset-mode="glb"]', { timeout: 10000 });
    }
    await settleFrames(page, 400);
    const botCloseupPath = path.join(SCREENSHOTS_DIR, "bot_closeup.png");
    await page.screenshot({ path: botCloseupPath });

    // Verify zero browser errors
    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Browser errors detected!\nConsole errors (${consoleErrors.length}):\n${consoleErrors.join(
          "\n"
        )}\nPage errors (${pageErrors.length}):\n${pageErrors.join("\n")}`
      );
    }

    // Verify screenshot files exist and exceed 10 KB
    const requiredShots = [
      { name: "camp_day.png", filePath: campDayPath },
      { name: "night_replay.png", filePath: nightReplayPath },
      { name: "bot_closeup.png", filePath: botCloseupPath },
    ];

    for (const shot of requiredShots) {
      if (!fs.existsSync(shot.filePath)) {
        throw new Error(`Missing screenshot: ${shot.filePath}`);
      }
      const stats = fs.statSync(shot.filePath);
      if (stats.size <= MIN_SCREENSHOT_BYTES) {
        throw new Error(
          `Screenshot ${shot.name} is too small (${stats.size} bytes <= ${MIN_SCREENSHOT_BYTES})`
        );
      }
      console.log(`verify:visual OK -> ${shot.name} (${stats.size} bytes)`);
    }

    console.log("verify:visual completed with 0 console errors and 0 page errors.");
  } finally {
    if (browser) {
      await browser.close();
    }
    await stopProcess(viteProc);
  }
}

main().catch((err) => {
  console.error("verify:visual FAILED:", err);
  process.exit(1);
});
