// User-flow tests: add, quick-log, delete, calendar nav, theme toggle,
// filter/sort, suggest (mocked).

const { test, expect } = require("@playwright/test");
const { resetState, seedHabits, mockSuggest, SAMPLE_HABITS } = require("./helpers");

test.beforeEach(async ({ request }) => {
  await resetState(request);
});

test.describe("Adding habits", () => {
  test("submits the form and renders the new habit", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#empty-habits")).toBeVisible();

    await page.locator("#habit-name").fill("Drink water");
    await page.locator("#habit-color").evaluate(el => (el.value = "#22d3ee"));
    await page.getByRole("button", { name: /^Add habit$/ }).click();

    await expect(page.locator("#habits-list li")).toHaveCount(1);
    await expect(page.locator("#habits-list li .name")).toHaveText("Drink water");
    await expect(page.locator("#habit-name")).toHaveValue("");
    await expect(page.locator(".toast.success")).toContainText(/Added "Drink water"/);
  });

  test("ignores empty submissions", async ({ page }) => {
    await page.goto("/");
    await page.locator("#habit-name").fill("   "); // whitespace only
    await page.getByRole("button", { name: /^Add habit$/ }).click();
    await expect(page.locator("#habits-list li")).toHaveCount(0);
  });
});

test.describe("Quick-log toggle", () => {
  test("marks a habit done and updates the streak", async ({ page, request }) => {
    await seedHabits(request, [SAMPLE_HABITS[0]]);
    await page.goto("/");

    const row = page.locator("#habits-list li", { hasText: "Read 20 minutes" });
    await expect(row).toHaveCount(1);
    await expect(row).not.toHaveClass(/done-today/);

    await row.locator(".quick-log").click();

    await expect(row).toHaveClass(/done-today/);
    await expect(row.locator(".quick-log.done")).toBeVisible();
    await expect(row.locator(".streak-num")).toHaveText("1");
  });

  test("clicking again removes the log", async ({ page, request }) => {
    await seedHabits(request, [SAMPLE_HABITS[0]]);
    await page.goto("/");
    const row = page.locator("#habits-list li", { hasText: "Read 20 minutes" });
    await row.locator(".quick-log").click();
    await expect(row).toHaveClass(/done-today/);
    await row.locator(".quick-log").click();
    await expect(row).not.toHaveClass(/done-today/);
    await expect(row.locator(".streak-num")).toHaveText("0");
  });
});

test.describe("Delete habit with confirm dialog", () => {
  test("Cancel keeps the habit, Delete removes it", async ({ page, request }) => {
    await seedHabits(request, [SAMPLE_HABITS[0]]);
    await page.goto("/");
    const row = page.locator("#habits-list li", { hasText: "Read 20 minutes" });
    const delBtn = row.locator('button[aria-label="Delete Read 20 minutes"]');

    await delBtn.click();
    const dialog = page.locator("#confirm-dialog");
    await expect(dialog).toBeVisible();
    await page.locator("#confirm-cancel").click();
    await expect(dialog).toBeHidden();
    await expect(row).toBeVisible();

    await delBtn.click();
    await expect(dialog).toBeVisible();
    await page.locator("#confirm-ok").click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("#habits-list li")).toHaveCount(0);
    await expect(page.locator(".toast.success")).toContainText(/Deleted "Read 20 minutes"/);
  });
});

test.describe("Calendar navigation", () => {
  test("prev/next month and Today button", async ({ page }) => {
    await page.goto("/");
    const monthLabel = page.locator("#month-label");
    const start = await monthLabel.textContent();

    await page.locator("#prev-month").click();
    await expect(monthLabel).not.toHaveText(start ?? "");

    await page.locator("#today-btn").click();
    await expect(monthLabel).toHaveText(start ?? "");

    // Today cell should have a "today" class and aria-current.
    const todayCell = page.locator(".day-cell.today");
    await expect(todayCell).toHaveCount(1);
    await expect(todayCell).toHaveAttribute("aria-current", "date");
  });
});

test.describe("Filter and sort", () => {
  test("filter to 'done today' hides not-yet-done habits", async ({ page, request }) => {
    const [reading, meditate] = await seedHabits(request, [
      SAMPLE_HABITS[0],
      SAMPLE_HABITS[1],
    ]);
    // Log only "Read 20 minutes".
    await request.post(`/api/habits/${reading.id}/completions`, { data: {} });

    await page.goto("/");
    await page.locator("#habits-filter").selectOption("done");
    await expect(page.locator("#habits-list li")).toHaveCount(1);
    await expect(page.locator("#habits-list li .name")).toHaveText("Read 20 minutes");

    await page.locator("#habits-filter").selectOption("not-done");
    await expect(page.locator("#habits-list li")).toHaveCount(1);
    await expect(page.locator("#habits-list li .name")).toHaveText("Meditate");
  });
});

test.describe("Theme toggle", () => {
  test("toggling theme persists across reloads", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const initial = await html.getAttribute("data-theme");
    const expected = initial === "light" ? "dark" : "light";

    await page.locator("#theme-toggle").click();
    await expect(html).toHaveAttribute("data-theme", expected);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", expected);
  });
});

test.describe("Suggest (mocked)", () => {
  test("Suggest button populates the form and toasts the reason", async ({ page }) => {
    await mockSuggest(page, {
      name: "Take a 10-minute walk",
      color: "#22d3ee",
      reason: "Movement balances sedentary habits and boosts energy.",
    });
    await page.goto("/");

    await page.locator("#suggest-habit-btn").click();

    await expect(page.locator("#habit-name")).toHaveValue("Take a 10-minute walk");
    await expect(page.locator("#habit-color")).toHaveValue("#22d3ee");
    await expect(page.locator(".toast.info")).toContainText(/Suggested: Take a 10-minute walk/);
    await expect(page.locator(".toast.info")).toContainText(/Movement balances/);
  });

  test("Suggest surfaces a quota error from the API", async ({ page }) => {
    await page.route("**/api/habits/suggest", async route =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          detail: "OpenAI quota exceeded — check billing on platform.openai.com",
        }),
      })
    );
    await page.goto("/");
    await page.locator("#suggest-habit-btn").click();
    await expect(page.locator(".toast").first()).toContainText(/Could not get a suggestion/);
    await expect(page.locator(".toast").first()).toContainText(/quota/);
  });
});
