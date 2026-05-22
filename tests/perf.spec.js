// Performance budgets, Chromium-only (PerformancePaintTiming API).
// Budgets are tuned for local-loopback dev. They will be tighter than real
// network conditions; loosen if you start seeing flakes.

const { test, expect } = require("@playwright/test");
const { resetState, seedHabits, SAMPLE_HABITS } = require("./helpers");

// Tunable budgets (milliseconds).
const BUDGET = {
  domContentLoaded: 1500,
  load: 2500,
  firstContentfulPaint: 1800,
  largestContentfulPaint: 2500,
};

test.skip(({ browserName }) => browserName !== "chromium", "Chromium-only timing APIs");

test.beforeEach(async ({ request }) => {
  await resetState(request);
});

async function captureMetrics(page) {
  return page.evaluate(async () => {
    // Wait for LCP to settle (one rAF after load).
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcpEntry = paints.find(p => p.name === "first-contentful-paint");

    // LCP via PerformanceObserver buffered entries.
    let lcp = 0;
    try {
      const lcpEntries = performance.getEntriesByType("largest-contentful-paint");
      if (lcpEntries.length > 0) lcp = lcpEntries[lcpEntries.length - 1].startTime;
    } catch {}

    return {
      domContentLoaded: nav ? nav.domContentLoadedEventEnd - nav.startTime : null,
      load: nav ? nav.loadEventEnd - nav.startTime : null,
      firstContentfulPaint: fcpEntry ? fcpEntry.startTime : null,
      largestContentfulPaint: lcp,
      transferSize: nav ? nav.transferSize : null,
      resourceCount: performance.getEntriesByType("resource").length,
    };
  });
}

test("empty page load is within budget", async ({ page }, info) => {
  await page.goto("/", { waitUntil: "load" });
  await page.waitForSelector("#empty-habits");

  const metrics = await captureMetrics(page);
  await info.attach("perf-empty.json", {
    body: JSON.stringify(metrics, null, 2),
    contentType: "application/json",
  });

  console.log("perf (empty):", metrics);
  expect(metrics.domContentLoaded, "DOMContentLoaded").toBeLessThan(BUDGET.domContentLoaded);
  expect(metrics.load, "load").toBeLessThan(BUDGET.load);
  if (metrics.firstContentfulPaint) {
    expect(metrics.firstContentfulPaint, "FCP").toBeLessThan(BUDGET.firstContentfulPaint);
  }
  if (metrics.largestContentfulPaint) {
    expect(metrics.largestContentfulPaint, "LCP").toBeLessThan(BUDGET.largestContentfulPaint);
  }
});

test("page load with habits is within budget", async ({ page, request }, info) => {
  await seedHabits(request, SAMPLE_HABITS);
  await page.goto("/", { waitUntil: "load" });
  await page.waitForSelector("#habits-list li");

  const metrics = await captureMetrics(page);
  await info.attach("perf-populated.json", {
    body: JSON.stringify(metrics, null, 2),
    contentType: "application/json",
  });

  console.log("perf (populated):", metrics);
  expect(metrics.load, "load").toBeLessThan(BUDGET.load);
  if (metrics.largestContentfulPaint) {
    expect(metrics.largestContentfulPaint, "LCP").toBeLessThan(BUDGET.largestContentfulPaint);
  }
});

test("interaction — add habit completes quickly", async ({ page }) => {
  await page.goto("/");
  const start = Date.now();
  await page.locator("#habit-name").fill("Stretch");
  await page.getByRole("button", { name: /^Add habit$/ }).click();
  await page.waitForSelector("#habits-list li");
  const elapsed = Date.now() - start;
  console.log(`add-habit interaction: ${elapsed}ms`);
  expect(elapsed, "add-habit round trip").toBeLessThan(1500);
});
