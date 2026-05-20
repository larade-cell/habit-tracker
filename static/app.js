const api = {
  habits: () => fetch("/api/habits").then(r => r.json()),
  createHabit: body =>
    fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(async r => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || "create failed");
      return r.json();
    }),
  removeHabit: id =>
    fetch(`/api/habits/${id}`, { method: "DELETE" }).then(r => {
      if (!r.ok) throw new Error("delete failed");
    }),
  toggle: (id, day) =>
    fetch(`/api/habits/${id}/toggle?date=${day}`, { method: "POST" }).then(r => r.json()),
  completions: (start, end) =>
    fetch(`/api/completions?start=${start}&end=${end}`).then(r => r.json()),
  stats: habitId => {
    const url = habitId == null
      ? "/api/stats?days=30"
      : `/api/stats?days=30&habit_id=${habitId}`;
    return fetch(url).then(r => r.json());
  },
};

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
    btn.textContent = theme === "light" ? "🌙 Dark mode" : "☀️ Light mode";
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
  // map<iso-day, Set<habit_id>>
  completionsByDay: new Map(),
  monthCursor: (() => {
    const d = today();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  })(),
  selectedDay: iso(today()),
  chart: null,
  // null = all habits, or a habit id
  progressHabit: null,
};

// ---------- Renderers ----------

function renderWeekdayRow() {
  const row = document.getElementById("weekday-row");
  if (row.children.length) return;
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(name => {
    const s = document.createElement("span");
    s.textContent = name;
    row.appendChild(s);
  });
}

function renderHabitsList() {
  const list = document.getElementById("habits-list");
  const empty = document.getElementById("empty-habits");
  list.innerHTML = "";
  if (state.habits.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  state.habits.forEach(h => {
    const li = document.createElement("li");
    li.className = "habit-row";
    li.style.borderLeftColor = h.color;

    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = h.color;

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = h.name;

    const chips = document.createElement("div");
    chips.style.display = "flex";
    chips.style.gap = "6px";
    chips.style.flexWrap = "wrap";
    if (h.time_of_day) {
      const c = document.createElement("span");
      c.className = "chip";
      c.textContent = fmtTime(h.time_of_day);
      chips.appendChild(c);
    }
    const streak = document.createElement("span");
    streak.className = "chip";
    streak.textContent = `${h.current_streak}🔥 · best ${h.longest_streak}`;
    chips.appendChild(streak);

    const del = document.createElement("button");
    del.className = "icon";
    del.innerHTML = "&times;";
    del.title = "Delete habit";
    del.addEventListener("click", async () => {
      if (confirm(`Delete "${h.name}"? All its history will be lost.`)) {
        await api.removeHabit(h.id);
        await refreshAll();
      }
    });

    li.append(dot, name, chips, del);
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
    if (dIso === todayIso) cell.classList.add("today");
    if (dIso === state.selectedDay) cell.classList.add("selected");
    if (dIso > todayIso) cell.classList.add("future");

    const num = document.createElement("span");
    num.className = "num";
    num.textContent = dayNum;
    cell.appendChild(num);

    const dots = document.createElement("div");
    dots.className = "day-dots";
    const completedIds = state.completionsByDay.get(dIso) || new Set();
    const colors = state.habits
      .filter(h => completedIds.has(h.id))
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

    cell.addEventListener("click", () => {
      state.selectedDay = dIso;
      renderCalendar();
      renderDayDetail();
    });

    grid.appendChild(cell);
  }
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
  const completedIds = state.completionsByDay.get(state.selectedDay) || new Set();

  const eligible = state.habits.filter(h => h.created_on <= state.selectedDay);
  if (eligible.length === 0) {
    body.innerHTML = `<p class="empty">No habits existed on this date.${
      isFuture ? " (future date)" : ""
    }</p>`;
    return;
  }

  // group by time-of-day bucket
  const buckets = new Map();
  const bucketFor = h => {
    if (!h.time_of_day) return { key: "zzzz", label: "Anytime" };
    const hr = Number(h.time_of_day.slice(0, 2));
    if (hr < 12) return { key: "a-morning", label: "Morning" };
    if (hr < 17) return { key: "b-afternoon", label: "Afternoon" };
    if (hr < 21) return { key: "c-evening", label: "Evening" };
    return { key: "d-night", label: "Night" };
  };
  eligible.forEach(h => {
    const b = bucketFor(h);
    if (!buckets.has(b.key)) buckets.set(b.key, { label: b.label, items: [] });
    buckets.get(b.key).items.push(h);
  });

  body.innerHTML = "";
  [...buckets.keys()]
    .sort()
    .forEach(k => {
      const { label, items } = buckets.get(k);
      const group = document.createElement("div");
      group.className = "time-group";
      const lbl = document.createElement("div");
      lbl.className = "group-label";
      lbl.textContent = label;
      group.appendChild(lbl);

      items
        .sort((a, b) => (a.time_of_day || "").localeCompare(b.time_of_day || ""))
        .forEach(h => {
          const row = document.createElement("div");
          row.className = "detail-row";
          row.style.borderLeftColor = h.color;

          const check = document.createElement("button");
          check.className = "check" + (completedIds.has(h.id) ? " done" : "");
          check.innerHTML = completedIds.has(h.id) ? "&#10003;" : "";
          check.disabled = isFuture;
          check.title = isFuture
            ? "Cannot log a future date"
            : completedIds.has(h.id)
              ? "Mark undone"
              : "Mark done";
          check.addEventListener("click", async () => {
            if (isFuture) return;
            await api.toggle(h.id, state.selectedDay);
            await refreshAll();
          });

          const name = document.createElement("span");
          name.className = "name";
          name.textContent = h.name;

          const right = document.createElement("div");
          right.style.display = "flex";
          right.style.gap = "6px";
          if (h.time_of_day) {
            const c = document.createElement("span");
            c.className = "chip";
            c.textContent = fmtTime(h.time_of_day);
            right.appendChild(c);
          }

          row.append(check, name, right);
          group.appendChild(row);
        });
      body.appendChild(group);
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
  const data = await api.stats(habitId);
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
}

// ---------- Data loading ----------

async function loadCompletionsForMonth() {
  const y = state.monthCursor.getFullYear();
  const m = state.monthCursor.getMonth();
  const start = iso(new Date(y, m, 1));
  const end = iso(new Date(y, m + 1, 0));
  const rows = await api.completions(start, end);
  state.completionsByDay = new Map();
  rows.forEach(r => {
    if (!state.completionsByDay.has(r.day)) state.completionsByDay.set(r.day, new Set());
    state.completionsByDay.get(r.day).add(r.habit_id);
  });
}

async function refreshAll() {
  state.habits = await api.habits();
  await loadCompletionsForMonth();
  renderHabitsList();
  renderCalendar();
  renderDayDetail();
  populateProgressSelect();
  await renderChart();
}

// ---------- Wiring ----------

document.getElementById("today-label").textContent = fmtLongDate(today());
applyTheme(preferredTheme());
document.getElementById("theme-toggle").addEventListener("click", toggleTheme);
document.getElementById("progress-habit-select").addEventListener("change", e => {
  const v = e.target.value;
  state.progressHabit = v === "" ? null : Number(v);
  renderChart();
});
renderWeekdayRow();

document.getElementById("prev-month").addEventListener("click", async () => {
  state.monthCursor = new Date(
    state.monthCursor.getFullYear(),
    state.monthCursor.getMonth() - 1,
    1,
  );
  await loadCompletionsForMonth();
  renderCalendar();
});

document.getElementById("next-month").addEventListener("click", async () => {
  state.monthCursor = new Date(
    state.monthCursor.getFullYear(),
    state.monthCursor.getMonth() + 1,
    1,
  );
  await loadCompletionsForMonth();
  renderCalendar();
});

document.getElementById("new-habit-form").addEventListener("submit", async e => {
  e.preventDefault();
  const nameEl = document.getElementById("habit-name");
  const timeEl = document.getElementById("habit-time");
  const colorEl = document.getElementById("habit-color");
  const name = nameEl.value.trim();
  if (!name) return;
  try {
    await api.createHabit({
      name,
      color: colorEl.value,
      time_of_day: timeEl.value || null,
    });
    nameEl.value = "";
    timeEl.value = "";
    await refreshAll();
  } catch (err) {
    alert("Could not create habit: " + err.message);
  }
});

refreshAll();
