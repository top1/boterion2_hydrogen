import { expect, test } from "@playwright/test";

test.describe("Boy & Bot M6 End-to-End 3-Day Loop", () => {
  test("plays through Day 1 -> Evening -> Night -> Morning -> Day 2 -> Day 3 with 0 console errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err instanceof Error ? err.message : String(err));
    });

    // === DAY 1 ===
    await page.goto("/?seed=42", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-scene-ready="true"][data-asset-mode="glb"]');

    const shell = page.locator(".app-shell");
    await expect(shell).toHaveAttribute("data-game-phase", "DAY");
    await expect(shell).toHaveAttribute("data-game-day", "1");

    // Turn Boy right with D, walk forward with W, fire Pulse Attack with J, place Beacon B1, test remove with X, re-place B1
    await page.keyboard.down("KeyD");
    await page.waitForTimeout(260);
    await page.keyboard.up("KeyD");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(450);
    await page.keyboard.up("KeyW");
    await page.keyboard.press("KeyJ");
    await page.keyboard.press("KeyB");
    await expect(page.getByTestId("beacon-count-badge")).toContainText("Beacons: 1 / 3");
    await page.keyboard.press("KeyX");
    await expect(page.getByTestId("beacon-count-badge")).toContainText("Beacons: 0 / 3");
    await page.keyboard.press("KeyB");
    await expect(page.getByTestId("beacon-count-badge")).toContainText("Beacons: 1 / 3");

    // Open Evening Workbench
    await page.getByTestId("start-evening-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "EVENING");
    await expect(shell).toHaveAttribute("data-scene-mode", "bot_closeup");

    // Compile BotScript with Mock AI
    const instructionInput = page.getByTestId("workbench-instruction-input");
    await instructionInput.fill(
      "Steuere Beacon B1 an, sammle nahe Objekte und ziehe unter 30% HP ins Camp zurück."
    );
    await page.getByTestId("compile-script-btn").click();
    await expect(page.getByTestId("compile-feedback")).toContainText("kompiliert");

    // Start Night 1 Replay
    await page.getByTestId("start-night-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "NIGHT_REPLAY");
    await expect(shell).toHaveAttribute("data-scene-mode", "night_replay");

    // Wait for replay frames to advance, toggle speed & skip, then open Morning Report
    await page.waitForFunction(() => {
      const el = document.querySelector("[data-replay-tick]");
      return el !== null && Number(el.getAttribute("data-replay-tick")) >= 5;
    });
    await page.getByTestId("replay-skip-btn").click();
    await page.getByTestId("open-morning-report-btn").click();

    // Verify Morning 1 Report & adopt first patch suggestion
    await expect(shell).toHaveAttribute("data-game-phase", "MORNING");
    const reportText1 = await page.getByTestId("morning-report-text").textContent();
    expect((reportText1 ?? "").trim().length).toBeGreaterThan(20);

    await page.getByTestId("adopt-patch-0").click();
    await page.getByTestId("next-day-btn").click();

    // === DAY 2 ===
    await expect(shell).toHaveAttribute("data-game-phase", "DAY");
    await expect(shell).toHaveAttribute("data-game-day", "2");

    // Verify resources persisted/increased from Night 1
    const resourceTextDay2 = await page.getByTestId("resource-strip").textContent();
    expect(resourceTextDay2).toMatch(/Schrott:\s*[1-9]\d*/);

    // Move Boy and place Beacon B2
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(500);
    await page.keyboard.up("KeyW");
    await page.getByTestId("place-beacon-btn").click();
    await expect(page.getByTestId("beacon-count-badge")).toContainText("Beacons: 2 / 3");

    // Open Evening 2 & verify adopted patch instruction is pre-filled
    await page.getByTestId("start-evening-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "EVENING");
    const prefilled = await page.getByTestId("workbench-instruction-input").inputValue();
    expect(prefilled.trim().length).toBeGreaterThan(10);

    // Compile Day 2 script & adjust rule priority manually
    await page.getByTestId("compile-script-btn").click();
    await expect(page.getByTestId("compile-feedback")).toContainText("kompiliert");
    const firstUpBtn = page.locator('[aria-label^="Priorität erhöhen"]').first();
    await firstUpBtn.click();

    // Night 2 -> Morning 2 -> Day 3
    await page.getByTestId("start-night-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "NIGHT_REPLAY");
    await page.getByTestId("replay-skip-btn").click();
    await page.getByTestId("open-morning-report-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "MORNING");
    await expect(page.getByTestId("morning-report-text")).not.toBeEmpty();
    await page.getByTestId("next-day-btn").click();

    // === DAY 3 ===
    await expect(shell).toHaveAttribute("data-game-phase", "DAY");
    await expect(shell).toHaveAttribute("data-game-day", "3");

    // Place Beacon B3 & complete Day 3 night cycle
    await page.keyboard.down("KeyA");
    await page.waitForTimeout(500);
    await page.keyboard.up("KeyA");
    await page.keyboard.press("KeyB");
    await expect(page.getByTestId("beacon-count-badge")).toContainText("Beacons: 3 / 3");

    await page.getByTestId("start-evening-btn").click();
    await page.getByTestId("start-night-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "NIGHT_REPLAY");
    await page.getByTestId("replay-skip-btn").click();
    await page.getByTestId("open-morning-report-btn").click();
    await expect(shell).toHaveAttribute("data-game-phase", "MORNING");

    await page.screenshot({ path: "artifacts/screenshots/e2e_day3_morning.png" });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
