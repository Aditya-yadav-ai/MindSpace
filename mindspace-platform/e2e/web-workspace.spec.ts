import { expect, test } from "@playwright/test";

test.describe("MindSpace Web Workspace Flows", () => {
  test("home captures hides API Connected badge, surfaces offline alert on /health failure, and supports J/K nav", async ({
    page,
  }) => {
    await page.goto("/");

    // Primary header must never render raw developer telemetry badge "API Connected"
    await expect(page.getByText("API Connected")).toHaveCount(0);

    await expect(page.getByRole("heading", { name: /Recent Captures/i })).toBeVisible();
    const cards = page.locator("section").nth(1).locator("h3");
    await expect(cards.first()).toBeVisible();
    const secondTitle = ((await cards.nth(1).textContent()) || "").trim();
    expect(secondTitle.length).toBeGreaterThan(0);

    // Press J to highlight second card, then Enter to inspect modal, then Esc to close
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: secondTitle })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Blocking /health must surface clean non-intrusive offline alert banner
    await page.route("**/health", (route) => route.abort());
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: /offline|unreachable/i })).toBeVisible();

    // Global Control+k Command Palette opens, filters captures, and closes cleanly with Esc
    await page.keyboard.press("Control+k");
    const palette = page.locator('[data-testid="command-palette"]');
    await expect(palette).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
  });

  test("/chat renders compact source cards, [1] citation highlight, and empty-state tailored starters", async ({
    page,
  }) => {
    await page.goto("/chat");

    await expect(page.getByRole("heading", { name: "Hybrid RAG Workspace" })).toBeVisible();
    await expect(page.getByText("API Connected")).toHaveCount(0);

    // Compact horizontal Source Cards strip above synthesized answer
    const sourceStrip = page.locator('[data-testid="rag-source-strip"]');
    await expect(sourceStrip).toBeVisible();
    await sourceStrip.locator("button").first().click();
    await expect(page.getByText("Focused Citation [1]")).toBeVisible();

    const citeOne = page.getByRole("button", { name: "Jump to citation 1" }).first();
    await expect(citeOne).toBeVisible();
    await citeOne.click();
    await expect(page.getByText("Focused Citation [1]")).toBeVisible();
    await expect(sourceStrip.getByText(/Goa Flight Itinerary/i)).toHaveCount(0);

    // One-click Markdown (.md) study note download
    const exportBtn = page.locator('[data-testid="export-markdown-btn"]').first();
    await expect(exportBtn).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      exportBtn.click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.md$/i);

    // Clearing answer reveals 3 clickable starter prompt cards tailored to saved captures
    await page.getByRole("button", { name: /New Chat|Clear/i }).click();
    await expect(page.locator('[data-testid="starter-prompt-card"]')).toHaveCount(3);
  });

  test("/graph renders @xyflow/react nodes and click-to-inspect drawer with Esc close", async ({
    page,
  }) => {
    await page.goto("/graph");

    await expect(page.getByRole("heading", { name: "Semantic Knowledge Graph" })).toBeVisible();
    const firstNode = page.locator(".react-flow__node").first();
    await expect(firstNode).toBeVisible();

    await firstNode.click();
    await expect(page.getByRole("button", { name: "Close node inspector" })).toBeVisible();
    await expect(page.getByText("Connected Captures")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Close node inspector" })).toBeHidden();
  });

  test("/calendar surfaces overlap collision and resolves it optimistically on click", async ({
    page,
    request,
  }) => {
    const apiBase = process.env["NEXT_PUBLIC_API_URL"] || "http://localhost:3001";
    const createdIds: string[] = [];
    const baseStart = new Date(Date.now() + 3_600_000);
    const t1End = new Date(baseStart.getTime() + 3_600_000);
    const t2Start = new Date(baseStart.getTime() + 1_800_000);
    const t2End = new Date(baseStart.getTime() + 5_400_000);

    try {
      for (const ev of [
        {
          title: "E2E Collision Event A",
          startAt: baseStart.toISOString(),
          endAt: t1End.toISOString(),
          status: "scheduled",
        },
        {
          title: "E2E Collision Event B",
          startAt: t2Start.toISOString(),
          endAt: t2End.toISOString(),
          status: "pending_approval",
        },
      ]) {
        const res = await request
          .post(`${apiBase}/v1/calendar`, { data: ev })
          .catch(() => null);
        if (res && res.ok()) {
          const json = (await res.json()) as { event?: { id?: string } };
          if (json.event?.id) createdIds.push(json.event.id);
        }
      }

      await page.goto("/calendar");

      await expect(
        page.getByRole("heading", { name: "Built-In Calendar & Conflict Resolver" }),
      ).toBeVisible();

      const alertBanner = page.getByRole("alert").filter({ hasText: "collision" });
      await expect(alertBanner).toBeVisible();

      const approveBtn = page.getByRole("button", { name: "Approve" }).first();
      if (await approveBtn.isVisible()) {
        await approveBtn.click();
      }

      const autoResolveBtn = page
        .getByRole("button", { name: "Auto-Resolve to Next Free Slot" })
        .first();
      await expect(autoResolveBtn).toBeVisible();
      await autoResolveBtn.click();

      await expect(page.getByText(/Auto-resolved/i)).toBeVisible();
    } finally {
      for (const id of createdIds) {
        await request.delete(`${apiBase}/v1/calendar/${encodeURIComponent(id)}`).catch(() => {});
      }
    }
  });
});
