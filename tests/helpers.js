// Shared test helpers.
//
// resetState: wipe all habits via the API so each test starts from empty.
// seedHabits: create a list of {name, color} habits and return them.
// logCompletion: log a completion for a habit on a given day (defaults to today).
// mockSuggest: install a route handler that returns a fixed suggestion payload.

const { expect } = require("@playwright/test");

async function resetState(request) {
  const res = await request.get("/api/habits");
  if (!res.ok()) throw new Error(`GET /api/habits failed: ${res.status()}`);
  const habits = await res.json();
  for (const h of habits) {
    const del = await request.delete(`/api/habits/${h.id}`);
    if (!del.ok() && del.status() !== 404) {
      throw new Error(`DELETE /api/habits/${h.id} failed: ${del.status()}`);
    }
  }
}

async function seedHabits(request, habits) {
  const created = [];
  for (const h of habits) {
    const res = await request.post("/api/habits", { data: h });
    expect(res.ok(), `POST /api/habits ${h.name}`).toBeTruthy();
    created.push(await res.json());
  }
  return created;
}

async function logCompletion(request, habitId, day = null, time = null) {
  const res = await request.post(`/api/habits/${habitId}/completions`, {
    data: { day, time },
  });
  expect(res.ok(), `log completion for ${habitId}`).toBeTruthy();
  return res.json();
}

async function mockSuggest(page, payload) {
  await page.route("**/api/habits/suggest", async route => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });
}

const SAMPLE_HABITS = [
  { name: "Read 20 minutes", color: "#6366f1" },
  { name: "Meditate", color: "#10b981" },
  { name: "Stretch", color: "#f59e0b" },
];

module.exports = {
  resetState,
  seedHabits,
  logCompletion,
  mockSuggest,
  SAMPLE_HABITS,
};
