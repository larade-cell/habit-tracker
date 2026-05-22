async function request(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || `${opts.method || "GET"} ${url} failed (${res.status})`);
  }
  if (res.status === 204) return null;
  return res.json();
}

const api = {
  habits: () => request("/api/habits"),
  createHabit: body =>
    request("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  removeHabit: id => request(`/api/habits/${id}`, { method: "DELETE" }),
  logCompletion: (habitId, day, time) =>
    request(`/api/habits/${habitId}/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ day, time }),
    }),
  removeCompletion: completionId =>
    request(`/api/completions/${completionId}`, { method: "DELETE" }),
  completions: (start, end) => request(`/api/completions?start=${start}&end=${end}`),
  stats: habitId => {
    const url = habitId == null
      ? "/api/stats?days=30"
      : `/api/stats?days=30&habit_id=${habitId}`;
    return request(url);
  },
  importCsv: file => {
    const fd = new FormData();
    fd.append("file", file);
    return request("/api/import", { method: "POST", body: fd });
  },
  suggestHabit: () => request("/api/habits/suggest", { method: "POST" }),
};

// ---------- Toast + loading helpers ----------

function confirmDialog({ title, message, confirmLabel = "Delete", cancelLabel = "Cancel" }) {
  return new Promise(resolve => {
    const dialog = document.getElementById("confirm-dialog");
    const okBtn = document.getElementById("confirm-ok");
    const cancelBtn = document.getElementById("confirm-cancel");
    const prevFocus = document.activeElement;

    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-message").textContent = message;
    okBtn.textContent = confirmLabel;
    cancelBtn.textContent = cancelLabel;

    const cleanup = () => {
      dialog.classList.add("hidden");
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      dialog.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey, true);
      if (prevFocus && typeof prevFocus.focus === "function") prevFocus.focus();
    };
    const onOk = () => { cleanup(); resolve(true); };
    const onCancel = () => { cleanup(); resolve(false); };
    const onBackdrop = e => { if (e.target === dialog) onCancel(); };
    const onKey = e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); onOk(); }
    };

    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    dialog.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey, true);

    dialog.classList.remove("hidden");
    okBtn.focus();
  });
}

function toast(arg, kindArg) {
  let title, description, kind;
  if (typeof arg === "string") {
    title = arg;
    description = "";
    kind = kindArg || "error";
  } else {
    title = arg.title || "";
    description = arg.description || "";
    kind = arg.kind || "error";
  }
  const stack = document.getElementById("toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  const variant = kind === "info" ? "info" : kind === "success" ? "success" : "";
  el.className = `toast ${variant}`.trim();
  if (title) {
    const t = document.createElement("div");
    t.className = "toast-title";
    t.textContent = title;
    el.appendChild(t);
  }
  if (description) {
    const d = document.createElement("div");
    d.className = "toast-desc";
    d.textContent = description;
    el.appendChild(d);
  }
  stack.appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity 0.2s";
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 220);
  }, 3500);
}

let _srTimer;
function announce(message) {
  const live = document.getElementById("sr-live");
  if (!live) return;
  clearTimeout(_srTimer);
  live.textContent = "";
  _srTimer = setTimeout(() => { live.textContent = message; }, 30);
}

function setCardBusy(cardEl, busy) {
  if (!cardEl) return;
  cardEl.classList.toggle("is-loading", busy);
  let s = cardEl.querySelector(":scope > .card-spinner");
  if (busy && !s) {
    s = document.createElement("span");
    s.className = "card-spinner spinner";
    cardEl.appendChild(s);
  } else if (!busy && s) {
    s.remove();
  }
}

function cardOf(id) {
  const el = document.getElementById(id);
  return el ? el.closest(".card") : null;
}

// ---------- Date utilities ----------

const iso = d => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
};

const parseIso = s => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const today = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

const fmtLongDate = d =>
  d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

const fmtMonth = d =>
  d.toLocaleDateString(undefined, { month: "long", year: "numeric" });

const fmtTime = hhmm => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};

// ---------- Theme ----------

const THEME_KEY = "habit-tracker-theme";

function preferredTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const btn = document.getElementById("theme-toggle");
  if (btn) {
    const icon = theme === "light"
      ? '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
      : '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
    const label = theme === "light" ? "Dark" : "Light";
    btn.innerHTML = `${icon}<span>${label}</span>`;
    btn.title = theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  }
}

function toggleTheme() {
  const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
  if (state.chart) renderChart();
}

applyTheme(preferredTheme());

// ---------- App state ----------

const state = {
  habits: [],
  // map<iso-day, Map<habit_id, Array<{id, time}>>>
  completionsByDay: new Map(),
  monthCursor: (() => {
    const d = today();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  })(),
  selectedDay: iso(today()),
  chart: null,
  // null = all habits, or a habit id
  progressHabit: null,
  habitsFilter: "all",
  habitsSort: "name",
};

function applyHabitsFilterSort(habits) {
  let out = habits;
  if (state.habitsFilter === "done") out = out.filter(h => h.done_today);
  else if (state.habitsFilter === "not-done") out = out.filter(h => !h.done_today);

  const cmp = {
    name: (a, b) => a.name.localeCompare(b.name),
    "current-streak": (a, b) => b.current_streak - a.current_streak || a.name.localeCompare(b.name),
    "longest-streak": (a, b) => b.longest_streak - a.longest_streak || a.name.localeCompare(b.name),
  }[state.habitsSort];

  return cmp ? [...out].sort(cmp) : out;
}

// ---------- Renderers ----------

function renderWeekdayRow() {
  const row = document.getElementById("weekday-row");
  if (row.children.length) return;
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(name => {
    const s = document.createElement("span");
    s.className = "weekday-label";
    s.textContent = name;
    row.appendChild(s);
  });
}

function renderHabitsList() {
  const list = document.getElementById("habits-list");
  const empty = document.getElementById("empty-habits");
  const emptyFilter = document.getElementById("empty-filter");
  list.innerHTML = "";
  empty.classList.add("hidden");
  emptyFilter.classList.add("hidden");

  if (state.habits.length === 0) {
    empty.classList.remove("hidden");
    return;
  }

  const visible = applyHabitsFilterSort(state.habits);
  if (visible.length === 0) {
    emptyFilter.classList.remove("hidden");
    return;
  }

  const todayIso = iso(today());
  visible.forEach((h, idx) => {
    const li = document.createElement("li");
    li.className = "habit-row" + (h.done_today ? " done-today" : "");
    li.style.borderLeftColor = h.color;
    li.style.animationDelay = `${Math.min(idx * 40, 280)}ms`;

    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = h.color;
    dot.setAttribute("aria-hidden", "true");

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = h.name;

    const chips = document.createElement("div");
    chips.className = "flex gap-1.5 flex-wrap items-center";
    const streak = document.createElement("span");
    streak.className = "chip streak-chip" + (h.current_streak >= 7 ? " hot" : "");
    streak.title = `Current streak: ${h.current_streak} · Longest: ${h.longest_streak}`;
    streak.innerHTML = `<span aria-hidden="true">${h.current_streak >= 7 ? "🔥" : "✨"}</span><span class="streak-num">${h.current_streak}</span><span class="text-muted">· best ${h.longest_streak}</span>`;
    chips.appendChild(streak);

    // Quick log toggle (today only) — log if not done; remove last log if done.
    const dayLogs = state.completionsByDay.get(todayIso) || new Map();
    const quick = document.createElement("button");
    quick.type = "button";
    quick.className = "quick-log" + (h.done_today ? " done" : "");
    quick.setAttribute("aria-pressed", h.done_today ? "true" : "false");
    quick.setAttribute("aria-label", h.done_today
      ? `Unmark "${h.name}" as done today`
      : `Mark "${h.name}" as done today`);
    quick.title = h.done_today ? "Unmark for today" : "Mark done for today";
    quick.innerHTML = h.done_today
      ? '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
      : "+";
    quick.addEventListener("click", async () => {
      quick.disabled = true;
      const prev = quick.innerHTML;
      quick.innerHTML = '<span class="spinner"></span>';
      try {
        if (h.done_today) {
          const logs = (state.completionsByDay.get(todayIso) || new Map()).get(h.id) || [];
          const last = logs[logs.length - 1];
          if (last) await api.removeCompletion(last.id);
          await refreshAll();
          announce(`Unmarked ${h.name} for today`);
        } else {
          await api.logCompletion(h.id, todayIso, null);
          await refreshAll();
          announce(`Marked ${h.name} as done today`);
        }
      } catch (err) {
        toast({ kind: "error", title: "Could not update habit", description: err.message });
        quick.disabled = false;
        quick.innerHTML = prev;
      }
    });

    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-icon";
    del.setAttribute("aria-label", `Delete ${h.name}`);
    del.title = "Delete habit";
    del.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
    del.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: `Delete "${h.name}"?`,
        message: "All of its completion history will be permanently lost. This cannot be undone.",
        confirmLabel: "Delete",
      });
      if (!ok) return;
      const origHtml = del.innerHTML;
      del.disabled = true;
      del.innerHTML = '<span class="spinner"></span>';
      try {
        await api.removeHabit(h.id);
        await refreshAll();
        toast({ kind: "success", title: `Deleted "${h.name}"` });
        announce(`Deleted ${h.name}`);
      } catch (err) {
        toast({ kind: "error", title: "Could not delete habit", description: err.message });
        del.disabled = false;
        del.innerHTML = origHtml;
      }
    });

    li.append(dot, name, chips, quick, del);
    list.appendChild(li);
  });
}

function renderCalendar() {
  document.getElementById("month-label").textContent = fmtMonth(state.monthCursor);

  const grid = document.getElementById("calendar-grid");
  grid.innerHTML = "";

  const year = state.monthCursor.getFullYear();
  const month = state.monthCursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = iso(today());

  for (let i = 0; i < firstWeekday; i++) {
    const b = document.createElement("div");
    b.className = "day-cell blank";
    grid.appendChild(b);
  }

  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const d = new Date(year, month, dayNum);
    const dIso = iso(d);
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "day-cell";
    cell.style.animationDelay = `${Math.min(dayNum * 8, 200)}ms`;
    if (dIso === todayIso) cell.classList.add("today");
    if (dIso === state.selectedDay) cell.classList.add("selected");
    if (dIso > todayIso) cell.classList.add("future");

    const num = document.createElement("span");
    num.className = "num";
    num.textContent = dayNum;
    cell.appendChild(num);

    const dots = document.createElement("div");
    dots.className = "day-dots";
    const byHabit = state.completionsByDay.get(dIso) || new Map();
    const colors = state.habits
      .filter(h => byHabit.has(h.id))
      .map(h => h.color);
    const MAX_DOTS = 4;
    colors.slice(0, MAX_DOTS).forEach(c => {
      const dot = document.createElement("span");
      dot.className = "d";
      dot.style.background = c;
      dots.appendChild(dot);
    });
    if (colors.length > MAX_DOTS) {
      const more = document.createElement("span");
      more.className = "more";
      more.textContent = `+${colors.length - MAX_DOTS}`;
      dots.appendChild(more);
    }
    cell.appendChild(dots);

    const labelParts = [fmtLongDate(d)];
    if (dIso === todayIso) labelParts.push("(today)");
    if (colors.length > 0) labelParts.push(`${colors.length} habit${colors.length === 1 ? "" : "s"} logged`);
    else if (dIso <= todayIso) labelParts.push("nothing logged");
    cell.setAttribute("aria-label", labelParts.join(", "));
    if (dIso === state.selectedDay) cell.setAttribute("aria-current", "date");

    cell.addEventListener("click", () => {
      state.selectedDay = dIso;
      renderCalendar();
      renderDayDetail();
    });

    grid.appendChild(cell);
  }
}

function currentHHMM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

function renderDayDetail() {
  const title = document.getElementById("day-detail-title");
  const body = document.getElementById("day-detail-body");
  if (!state.selectedDay) {
    title.textContent = "Select a day";
    body.innerHTML = `<p class="empty">Click a day in the calendar to log habits for that date.</p>`;
    return;
  }

  const sel = parseIso(state.selectedDay);
  title.textContent = fmtLongDate(sel);

  const todayIso = iso(today());
  const isFuture = state.selectedDay > todayIso;
  const isToday = state.selectedDay === todayIso;
  const isPast = state.selectedDay < todayIso;
  const dayLogs = state.completionsByDay.get(state.selectedDay) || new Map();

  const eligible = state.habits.filter(h => h.created_on <= state.selectedDay);
  if (eligible.length === 0) {
    body.innerHTML = `<p class="empty">No habits existed on this date.${
      isFuture ? " (future date)" : ""
    }</p>`;
    return;
  }

  // For past days, show only what was actually logged.
  const toShow = isPast ? eligible.filter(h => dayLogs.has(h.id)) : eligible;
  if (toShow.length === 0) {
    body.innerHTML = `<p class="empty">Nothing was logged on this day.</p>`;
    return;
  }

  body.innerHTML = "";
  toShow
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach(h => {
      const row = document.createElement("div");
      row.className = "detail-row flex-wrap";
      row.style.borderLeftColor = h.color;

      const name = document.createElement("span");
      name.className = "name";
      name.textContent = h.name;
      row.appendChild(name);

      const chips = document.createElement("div");
      chips.className = "flex gap-1.5 flex-wrap";
      const logs = (dayLogs.get(h.id) || [])
        .slice()
        .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
      logs.forEach(log => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip chip-removable";
        chip.textContent = (log.time ? fmtTime(log.time) : "logged") + " ×";
        chip.title = "Remove this log";
        chip.setAttribute("aria-label", `Remove log ${log.time ? "at " + fmtTime(log.time) : ""}`);
        chip.addEventListener("click", async () => {
          chip.disabled = true;
          const prev = chip.textContent;
          chip.textContent = "…";
          try {
            await api.removeCompletion(log.id);
            await refreshAll();
          } catch (err) {
            toast({ kind: "error", title: "Could not remove log", description: err.message });
            chip.disabled = false;
            chip.textContent = prev;
          }
        });
        chips.appendChild(chip);
      });
      row.appendChild(chips);

      if (isToday) {
        const addWrap = document.createElement("div");
        addWrap.className = "flex items-center gap-1.5";
        const timeInput = document.createElement("input");
        timeInput.type = "time";
        timeInput.value = currentHHMM();
        timeInput.className = "field py-1 px-2 text-xs";
        timeInput.title = "Time for the new log (optional)";
        timeInput.setAttribute("aria-label", `Time for new log of ${h.name}`);
        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "check";
        addBtn.innerHTML = "+";
        addBtn.title = logs.length ? "Add another log" : "Log this habit";
        addBtn.setAttribute("aria-label", logs.length
          ? `Add another log for ${h.name}`
          : `Log ${h.name}`);
        addBtn.addEventListener("click", async () => {
          addBtn.disabled = true;
          addBtn.innerHTML = '<span class="spinner"></span>';
          try {
            await api.logCompletion(h.id, state.selectedDay, timeInput.value || null);
            await refreshAll();
            announce(`Logged ${h.name}`);
          } catch (err) {
            toast({ kind: "error", title: "Could not log habit", description: err.message });
            addBtn.disabled = false;
            addBtn.innerHTML = "+";
          }
        });
        addWrap.append(timeInput, addBtn);
        row.appendChild(addWrap);
      }

      body.appendChild(row);
    });
}

function populateProgressSelect() {
  const sel = document.getElementById("progress-habit-select");
  const prev = state.progressHabit;
  sel.innerHTML = "";

  const all = document.createElement("option");
  all.value = "";
  all.textContent = "All habits";
  sel.appendChild(all);

  state.habits.forEach(h => {
    const o = document.createElement("option");
    o.value = String(h.id);
    o.textContent = h.name;
    sel.appendChild(o);
  });

  // Preserve selection if still valid, else reset to "all"
  const stillExists = prev != null && state.habits.some(h => h.id === prev);
  state.progressHabit = stillExists ? prev : null;
  sel.value = state.progressHabit == null ? "" : String(state.progressHabit);
}

async function renderChart() {
  const habitId = state.progressHabit;
  const chartCard = cardOf("progress-chart");
  setCardBusy(chartCard, true);
  let data;
  try {
    data = await api.stats(habitId);
  } catch (err) {
    toast({ kind: "error", title: "Could not load progress", description: err.message });
    setCardBusy(chartCard, false);
    return;
  }
  const labels = data.map(d =>
    new Date(d.day).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
  );
  const rates = data.map(d => Math.round(d.rate * 100));

  const styles = getComputedStyle(document.documentElement);
  const tickColor = styles.getPropertyValue("--muted").trim() || "#94a3b8";
  const gridColor = styles.getPropertyValue("--chart-grid").trim() || "#334155";
  const accentColor = styles.getPropertyValue("--accent").trim() || "#4f46e5";

  const habit = habitId == null ? null : state.habits.find(h => h.id === habitId);
  const barColor = habit ? habit.color : accentColor;
  const datasetLabel = habit ? habit.name : "Completion %";
  const tooltipLabel = habit
    ? c => (c.parsed.y >= 100 ? "✓ Completed" : "Not completed")
    : c => `${c.parsed.y}% of habits done`;

  const ctx = document.getElementById("progress-chart");
  if (state.chart) state.chart.destroy();
  state.chart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: datasetLabel,
          data: rates,
          backgroundColor: barColor,
          borderRadius: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: tooltipLabel,
          },
        },
      },
      scales: {
        x: {
          ticks: { color: tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          max: 100,
          ticks: {
            color: tickColor,
            callback: v => v + "%",
            stepSize: habit ? 100 : undefined,
          },
          grid: { color: gridColor },
        },
      },
    },
  });
  setCardBusy(chartCard, false);
}

// ---------- Data loading ----------

async function loadCompletionsForMonth() {
  const calendarCard = cardOf("calendar-grid");
  setCardBusy(calendarCard, true);
  try {
    const y = state.monthCursor.getFullYear();
    const m = state.monthCursor.getMonth();
    const start = iso(new Date(y, m, 1));
    const end = iso(new Date(y, m + 1, 0));
    const rows = await api.completions(start, end);
    state.completionsByDay = new Map();
    rows.forEach(r => {
      if (!state.completionsByDay.has(r.day)) state.completionsByDay.set(r.day, new Map());
      const byHabit = state.completionsByDay.get(r.day);
      if (!byHabit.has(r.habit_id)) byHabit.set(r.habit_id, []);
      byHabit.get(r.habit_id).push({ id: r.id, time: r.time });
    });
  } finally {
    setCardBusy(calendarCard, false);
  }
}

function renderHabitsSkeleton() {
  const list = document.getElementById("habits-list");
  const empty = document.getElementById("empty-habits");
  empty.classList.add("hidden");
  list.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const li = document.createElement("li");
    li.className = "skeleton skeleton-row";
    list.appendChild(li);
  }
}

async function refreshAll() {
  const habitsCard = cardOf("habits-list");
  const chartCard = cardOf("progress-chart");
  if (state.habits.length === 0) renderHabitsSkeleton();
  setCardBusy(habitsCard, true);
  setCardBusy(chartCard, true);
  try {
    state.habits = await api.habits();
    await loadCompletionsForMonth();
    renderHabitsList();
    renderCalendar();
    renderDayDetail();
    populateProgressSelect();
    await renderChart();
  } catch (err) {
    toast({ kind: "error", title: "Could not load data", description: err.message });
  } finally {
    setCardBusy(habitsCard, false);
    setCardBusy(chartCard, false);
  }
}

// ---------- Wiring ----------

// Null-safe helpers so a missing element never blocks later listeners.
const $ = id => document.getElementById(id);
const on = (id, evt, fn) => { const el = $(id); if (el) el.addEventListener(evt, fn); };

const todayLabelEl = $("today-label");
if (todayLabelEl) todayLabelEl.textContent = fmtLongDate(today());
applyTheme(preferredTheme());
on("theme-toggle", "click", toggleTheme);
on("progress-habit-select", "change", e => {
  const v = e.target.value;
  state.progressHabit = v === "" ? null : Number(v);
  renderChart();
});
on("habits-filter", "change", e => {
  state.habitsFilter = e.target.value;
  renderHabitsList();
});
on("habits-sort", "change", e => {
  state.habitsSort = e.target.value;
  renderHabitsList();
});
renderWeekdayRow();

async function navMonth(delta, btn) {
  const prev = btn.disabled;
  btn.disabled = true;
  try {
    state.monthCursor = new Date(
      state.monthCursor.getFullYear(),
      state.monthCursor.getMonth() + delta,
      1,
    );
    await loadCompletionsForMonth();
    renderCalendar();
  } catch (err) {
    toast({ kind: "error", title: "Could not load month", description: err.message });
  } finally {
    btn.disabled = prev;
  }
}

on("prev-month", "click", e => navMonth(-1, e.currentTarget));
on("next-month", "click", e => navMonth(1, e.currentTarget));

async function jumpToToday() {
  const t = today();
  const cursorMatch =
    state.monthCursor.getFullYear() === t.getFullYear() &&
    state.monthCursor.getMonth() === t.getMonth();
  state.selectedDay = iso(t);
  if (!cursorMatch) {
    state.monthCursor = new Date(t.getFullYear(), t.getMonth(), 1);
    try {
      await loadCompletionsForMonth();
    } catch (err) {
      toast({ kind: "error", title: "Could not load month", description: err.message });
    }
  }
  renderCalendar();
  renderDayDetail();
}

on("today-btn", "click", jumpToToday);

on("new-habit-form", "submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const nameEl = document.getElementById("habit-name");
  const colorEl = document.getElementById("habit-color");
  const submitBtn = form.querySelector('button[type="submit"]');
  const name = nameEl.value.trim();
  if (!name) return;
  const prevLabel = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span class="spinner"></span> Adding…';
  try {
    await api.createHabit({ name, color: colorEl.value });
    nameEl.value = "";
    await refreshAll();
    toast({ kind: "success", title: `Added "${name}"` });
    announce(`Added habit ${name}`);
  } catch (err) {
    toast({ kind: "error", title: "Could not add habit", description: err.message });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = prevLabel;
  }
});

on("suggest-habit-btn", "click", async e => {
  const btn = e.currentTarget;
  const prevHTML = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Thinking…';
  try {
    const s = await api.suggestHabit();
    $("habit-name").value = s.name;
    $("habit-color").value = s.color;
    toast({ kind: "info", title: `Suggested: ${s.name}`, description: s.reason });
    announce(`Suggested habit: ${s.name}`);
    $("habit-name").focus();
  } catch (err) {
    toast({ kind: "error", title: "Could not get a suggestion", description: err.message });
  } finally {
    btn.disabled = false;
    btn.innerHTML = prevHTML;
  }
});

on("export-csv-btn", "click", () => {
  const a = document.createElement("a");
  a.href = "/api/export.csv";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
});

on("import-csv-btn", "click", () => {
  const input = $("import-csv-input");
  if (input) input.click();
});

on("import-csv-input", "change", async e => {
  const input = e.currentTarget;
  const file = input.files && input.files[0];
  if (!file) return;
  const btn = document.getElementById("import-csv-btn");
  const prevLabel = btn.textContent;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Importing…';
  try {
    const r = await api.importCsv(file);
    const parts = [
      `${r.habits_created} new habit(s)`,
      `${r.completions_added} completion(s)`,
    ];
    if (r.habits_updated) parts.push(`${r.habits_updated} habit(s) backfilled`);
    if (r.rows_skipped) parts.push(`${r.rows_skipped} row(s) skipped`);
    await refreshAll();
    toast({ kind: "success", title: "Import complete", description: parts.join(", ") });
  } catch (err) {
    toast({ kind: "error", title: "Import failed", description: err.message });
  } finally {
    btn.disabled = false;
    btn.textContent = prevLabel;
    input.value = "";
  }
});

document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!document.getElementById("confirm-dialog").classList.contains("hidden")) return;

  const el = document.activeElement;
  const isTyping = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");

  if (e.key === "Escape") {
    if (isTyping) {
      if ("value" in el) el.value = "";
      el.blur();
      e.preventDefault();
    }
    return;
  }

  if (isTyping) return;

  if (e.key === "n") {
    document.getElementById("habit-name").focus();
    e.preventDefault();
  } else if (e.key === "d") {
    toggleTheme();
    e.preventDefault();
  } else if (e.key === "t") {
    jumpToToday();
    e.preventDefault();
  }
});

refreshAll();
