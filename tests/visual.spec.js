// Visual regression screenshots.
// Saves named screenshots under tests/screenshots/ for visual review.
// Not a strict pixel-comparison suite — these are inventory artifacts so you
// can eyeball the redesign across themes and breakpoints.

const { test } = require("@playwright/test");
const path = require("path");
const { resetState, seedHabits, mockSuggest, SAMPLE_HABITS } = require("./helpers");

const SHOT_DIR = path.join(__dirname, "screenshots");

function shotPath(name, project) {
  return path.join(SHOT_DIR, `${name}.${project}.png`);
}

test.beforeEach(async ({ request }) => {
  await resetState(request);
});

test("empty state — light", async ({ page }, info) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("habit-tracker-theme", "light");
  });
  await page.reload();
  await page.waitForSelector("#empty-habits");
  await page.screenshot({ path: shotPath("empty-light", info.project.name), fullPage: true });
});

test("empty state — dark", async ({ page }, info) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("habit-tracker-theme", "dark");
  });
  await page.reload();
  await page.waitForSelector("#empty-habits");
  await page.screenshot({ path: shotPath("empty-dark", info.project.name), fullPage: true });
});

test("populated — light", async ({ page, request }, info) => {
  await seedHabits(request, SAMPLE_HABITS);
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("habit-tracker-theme", "light");
  });
  await page.reload();
  await page.waitForSelector("#habits-list li");
  await page.screenshot({ path: shotPath("populated-light", info.project.name), fullPage: true });
});

test("populated — dark", async ({ page, request }, info) => {
  await seedHabits(request, SAMPLE_HABITS);
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("habit-tracker-theme", "dark");
  });
  await page.reload();
  await page.waitForSelector("#habits-list li");
  await page.screenshot({ path: shotPath("populated-dark", info.project.name), fullPage: true });
});

test("populated — mobile (390px)", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 390, height: 1600 });
  await seedHabits(request, SAMPLE_HABITS);
  await page.goto("/");
  await page.waitForSelector("#habits-list li");
  await page.screenshot({ path: shotPath("populated-mobile", info.project.name), fullPage: true });
});

test("after Suggest fills the form", async ({ page }, info) => {
  await mockSuggest(page, {
    name: "Take a 10-minute walk",
    color: "#22d3ee",
    reason: "Movement balances sedentary habits and boosts energy.",
  });
  await page.goto("/");
  await page.locator("#suggest-habit-btn").click();
  await page.waitForSelector(".toast.info");
  await page.screenshot({ path: shotPath("suggest-populated", info.project.name), fullPage: true });
});

test("habit done — quick-log toggled on", async ({ page, request }, info) => {
  const habits = await seedHabits(request, SAMPLE_HABITS);
  await page.goto("/");
  // Mark "Read 20 minutes" done.
  const row = page.locator("#habits-list li", { hasText: habits[0].name });
  await row.locator(".quick-log").click();
  await page.waitForSelector(".habit-row.done-today");
  await page.screenshot({ path: shotPath("habit-done", info.project.name), fullPage: true });
});
