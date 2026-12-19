import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { chromium, expect, test } from "@playwright/test";

function startHostFixtureServer(): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const html = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Host Style Collision Torture Page</title>
          <style>
            * { all: unset; box-sizing: border-box; }
            html, body { display: block; padding: 32px; font-family: Georgia, serif; background: #ffffff; color: #111111; }
            section { background: rgb(255, 0, 0) !important; width: 40px !important; border: 8px solid lime !important; }
            button { padding: 8px 14px; border: 1px solid #333; cursor: pointer; }
          </style>
        </head>
        <body>
          <main>
            <h1>Kubernetes Pod Autoscaling & Redis Rate Limiting</h1>
            <video id="host-video" width="320" height="180" preload="metadata"></video>
            <p>
              ================================================================
              [01:30] [01] MATCH GT : HorizontalPodAutoscaler scales replicas cleanly when p95 latency spikes above 200ms.
              Contact ops@example.com or use backup token sk-proj-secret1234567890abcdef during migration.
            </p>
            <button id="host-focus-btn" type="button">Host Interactive Control</button>
          </main>
        </body>
      </html>`;

    const server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (req.url === "/secondary") {
        res.end("<!doctype html><html><head><title>Secondary Redis Comparison Tab</title></head><body><main><p>Redis Token Bucket protects endpoints across distributed APIs.</p></main></body></html>");
        return;
      }
      res.end(html);
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr !== "string") {
        resolve({ server, url: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}

test.describe("Chrome Extension MV3 Shadow DOM Injection", () => {
  test("Alt+B injects isolated Shadow DOM command bar immune to host CSS resets and restores focus on Esc", async () => {
    const extPath = path.resolve(process.cwd(), "apps/extension/dist");
    expect(fs.existsSync(path.join(extPath, "manifest.json"))).toBe(true);

    const { server, url } = await startHostFixtureServer();
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mindspace-ext-e2e-"));

    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: "chromium",
      headless: true,
      args: [
        `--disable-extensions-except=${extPath}`,
        `--load-extension=${extPath}`,
      ],
    });

    try {
      const page = await context.newPage();
      page.on("pageerror", (err) => console.error("[Ext E2E pageerror]", err));
      // Open secondary browser tab so Multi-Tab Comparison can list and attach it
      const secondaryPage = await context.newPage();
      await secondaryPage.goto(`${url}/secondary`, { waitUntil: "domcontentloaded" });
      await page.bringToFront();
      await page.waitForTimeout(200);

      await page.goto(url, { waitUntil: "domcontentloaded" });

      // Focus host element before pressing Alt+B so Esc focus restoration can be verified
      await page.locator("#host-focus-btn").focus();

      // Wait for MV3 document_idle content script & React listeners to mount #mindspace-shadow-host
      const shadowHost = page.locator("#mindspace-shadow-host");
      await expect(shadowHost).toBeAttached({ timeout: 10_000 });
      await expect(shadowHost).toHaveAttribute("data-mindspace-ready", "1", { timeout: 10_000 });

      await page.keyboard.press("Alt+b");

      // Playwright CSS/locator piercing automatically traverses open Shadow Roots
      const dialog = shadowHost.getByRole("dialog", { name: "MindSpace AI Command Bar" });
      await expect(dialog).toBeVisible();

      // Verify clean single-pane layout, zero left icon rail, clean footer & zero developer jargon
      await expect(shadowHost.locator('[data-testid="extension-icon-rail"]')).toHaveCount(0);
      await expect(shadowHost.getByText(/Isolated Shadow DOM/i)).toHaveCount(0);
      await expect(shadowHost.getByText(/Local PII Protection/i)).toHaveCount(0);
      await expect(shadowHost.getByText(/SYNC_PENDING/i)).toHaveCount(0);
      await expect(shadowHost.getByText(/MindSpace AI/i)).toBeVisible();
      await expect(shadowHost.getByRole("button", { name: "New Chat" })).toBeVisible();
      await expect(shadowHost.getByRole("link", { name: "Open Web Workspace" })).toBeVisible();
      await expect(shadowHost.getByRole("button", { name: "Close MindSpace overlay" })).toBeVisible();
      await expect(shadowHost.locator('[data-testid="context-pill"]')).toBeVisible();
      await expect(shadowHost.getByRole("button", { name: "Log Expense" })).toHaveCount(0);
      await expect(shadowHost.getByRole("button", { name: "Send Receipt" })).toHaveCount(0);

      // Verify zero background blur, non-blocking backdrop pointer-events, and larger >= 500px popup width
      const backdropStyles = await shadowHost
        .locator('[data-testid="mindspace-backdrop"]')
        .evaluate((el) => {
          const cs = window.getComputedStyle(el);
          return {
            backdropFilter: cs.backdropFilter,
            pointerEvents: cs.pointerEvents,
          };
        });
      expect(backdropStyles.backdropFilter).toBe("none");
      expect(backdropStyles.pointerEvents).toBe("none");

      // Verify aggressive host CSS (`section { background: red; width: 40px }`) did NOT leak into Shadow DOM
      const dialogStyles = await dialog.evaluate((el) => {
        const cs = window.getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          pointerEvents: cs.pointerEvents,
          width: el.getBoundingClientRect().width,
        };
      });
      expect(dialogStyles.backgroundColor).toBe("rgb(9, 13, 22)");
      expect(dialogStyles.pointerEvents).toBe("auto");
      expect(dialogStyles.width).toBeGreaterThanOrEqual(500);

      // Verify client-side PII redaction badge inside Shadow DOM overlay (ops@example.com + sk-proj-...)
      await expect(shadowHost.getByText(/scrubbed/i)).toBeVisible();

      // Verify clean horizontal wrapping (no scrollbar caused by long ====== or unbroken strings)
      const overflowCheck = await dialog.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(overflowCheck.scrollWidth).toBeLessThanOrEqual(overflowCheck.clientWidth + 1);

      // If local API (:3001) is healthy, offline SYNC_PENDING warning banner must NOT be shown
      const apiHealthy = await fetch("http://127.0.0.1:3001/health").then((r) => r.ok).catch(() => false);
      if (apiHealthy) {
        await expect(shadowHost.getByText(/SYNC_PENDING/i)).toHaveCount(0);
      }

      // Click smart action chip "Summarize Page" and verify clean takeaways, hover Copy/Save Note, and zero raw dividers
      const input = shadowHost.getByRole("textbox", { name: "Ask MindSpace about this page" });
      await shadowHost.getByRole("button", { name: "Summarize Page" }).click();
      await expect(
        shadowHost.locator(".mindspace-bubble-wrap").getByText(/HorizontalPodAutoscaler/i).last()
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        shadowHost.locator(".mindspace-bubble-wrap strong, .mindspace-bubble-wrap li, .mindspace-bubble-wrap .rounded-full").first()
      ).toBeVisible({ timeout: 15_000 });
      await expect(shadowHost.getByRole("button", { name: "Copy" }).last()).toBeVisible();
      await expect(shadowHost.getByRole("button", { name: "Save Note" }).last()).toBeVisible();
      await expect(shadowHost.getByText("========")).toBeHidden();

      // Verify clickable [01:30] timestamp chip seeks host <video> to 90s
      await input.fill("Repeat timestamp [01:30] and explain HorizontalPodAutoscaler");
      await shadowHost.getByRole("button", { name: "Send message" }).click();
      const tsChip = shadowHost.locator('[data-testid="timestamp-chip"][data-seconds="90"]').first();
      await expect(tsChip).toBeVisible({ timeout: 15_000 });
      await tsChip.click();
      const seekedTime = await page.evaluate(() => {
        const v = document.getElementById("host-video") as HTMLVideoElement | null;
        return v ? v.currentTime : -1;
      });
      expect(seekedTime).toBe(90);

      // Verify draggable overlay header + Snap/Reset Position button
      const dragHandle = shadowHost.locator('[data-testid="overlay-drag-handle"]');
      await expect(dragHandle).toBeVisible();
      const beforeBox = await dialog.boundingBox();
      expect(beforeBox).not.toBeNull();
      await dragHandle.dispatchEvent("pointerdown", { clientX: (beforeBox?.x ?? 100) + 120, clientY: (beforeBox?.y ?? 40) + 16, pointerId: 1 });
      await page.dispatchEvent("body", "pointermove", { clientX: (beforeBox?.x ?? 100) + 210, clientY: (beforeBox?.y ?? 40) + 90, pointerId: 1 });
      await page.dispatchEvent("body", "pointerup", { clientX: (beforeBox?.x ?? 100) + 210, clientY: (beforeBox?.y ?? 40) + 90, pointerId: 1 });
      const draggedBox = await dialog.boundingBox();
      expect(Math.abs((draggedBox?.y ?? 0) - (beforeBox?.y ?? 0))).toBeGreaterThan(20);
      await shadowHost.locator('[data-testid="overlay-snap-reset"]').click();

      // Verify Multi-Tab "+ Tabs" drawer opens and attaches secondary tab
      const tabsTrigger = shadowHost.locator('[data-testid="compare-tabs-trigger"]');
      await expect(tabsTrigger).toBeVisible();
      await tabsTrigger.click();
      const tabCheckbox = shadowHost.locator('[data-testid="compare-tab-checkbox"]').first();
      if (await tabCheckbox.isVisible().catch(() => false)) {
        await tabCheckbox.check();
      }

      // Verify distinct smart chip outputs: "Quiz me" renders separated Answer Key section
      await input.fill("Quiz me with 3 self-test questions about this page");
      await shadowHost.getByRole("button", { name: "Send message" }).click();
      await expect(shadowHost.getByText(/Answer Key/i).last()).toBeVisible({ timeout: 15_000 });

      // Verify zero Spacebar / 'k' keydown bleed to host YouTube/document listeners while typing in composer
      await page.evaluate(() => {
        (window as unknown as { __hostBleedKeys?: string[] }).__hostBleedKeys = [];
        window.addEventListener("keydown", (e) => {
          if (e.key === " " || e.key.toLowerCase() === "k" || e.key === "Shift") {
            (window as unknown as { __hostBleedKeys: string[] }).__hostBleedKeys.push(e.key);
          }
        });
      });

      await input.click();
      await input.fill("");
      await page.keyboard.type("Hello World k");
      // Shift+Enter inserts a newline inside the textarea without submitting
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("Line 2");
      const composerValue = await input.inputValue();
      expect(composerValue).toContain("Hello World k\nLine 2");

      const leakedKeys = await page.evaluate(
        () => (window as unknown as { __hostBleedKeys?: string[] }).__hostBleedKeys ?? [],
      );
      expect(leakedKeys.filter((k) => k === " " || k.toLowerCase() === "k")).toEqual([]);

      // Verify "/" opens inline slash command menu
      await input.fill("/");
      await expect(shadowHost.locator('[data-testid="slash-command-menu"]')).toBeVisible();

      // Switch to Agent Mode, execute "Highlight key metrics", verify Agent Activity Feed + <mark> on host
      await shadowHost.locator('[data-testid="agent-mode-toggle"]').click();
      await input.fill("Highlight key latency stats and save structured note");
      await shadowHost.getByRole("button", { name: "Send message" }).click();

      const activityFeed = shadowHost.locator('[data-testid="agent-activity-feed"]');
      await expect(activityFeed).toBeVisible({ timeout: 15_000 });
      await expect(activityFeed.getByText(/completed/i).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("mark.mindspace-agent-highlight").first()).toBeAttached({ timeout: 10_000 });

      // Verify Google Services & Agent Activity drawers open cleanly from header
      await shadowHost.locator('[data-testid="google-services-toggle"]').click();
      await expect(shadowHost.locator('[data-testid="google-services-drawer"]')).toBeVisible();
      await shadowHost.locator('[data-testid="google-services-toggle"]').click();

      await shadowHost.locator('[data-testid="agent-audit-toggle"]').click();
      await expect(shadowHost.locator('[data-testid="agent-audit-drawer"]')).toBeVisible();
      await shadowHost.locator('[data-testid="agent-audit-toggle"]').click();

      // Switch back to Chat Mode and request a Gmail draft -> must show Connect Google / Gmail Draft card (never generic template)
      await shadowHost.locator('[data-testid="agent-mode-toggle"]').click();
      await input.fill("can u create a email and made it in draft of my mail");
      await shadowHost.getByRole("button", { name: "Send message" }).click();
      await expect(shadowHost.locator('[data-testid="gmail-action-card"]').last()).toBeVisible({ timeout: 15_000 });

      // Press Escape -> unmounts dialog cleanly and restores host page button focus
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      const activeElementId = await page.evaluate(() => document.activeElement?.id ?? "");
      expect(activeElementId).toBe("host-focus-btn");
    } finally {
      await context.close();
      server.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
