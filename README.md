# Habit Tracker

FastAPI + SQLite backend with a vanilla-JS frontend. No build step. Tailwind via CDN, Chart.js for the progress graph, Inter via Google Fonts.

## Features

### Tracking
- Create daily habits with a name and color
- Quick-log toggle button on every habit row — one click marks today done (and shows a green ✓), click again to remove
- Multiple timestamped completions per day (log "Read 20 minutes" at 8:15 *and* 21:30)
- Per-habit current streak + longest streak, with a 🔥 indicator once the current streak hits 7+ days

### Calendar
- Month view with **prev / Today / next** controls and a `t` shortcut to jump back
- Today highlighted with a gradient accent number
- Each day cell shows colored dots for the habits logged on that date
- Click any past day to open a detail card listing what was logged and let you remove individual entries
- Today's detail card lets you add timed completions (any HH:MM)

### AI suggestions
- "Suggest" button calls `gpt-5-nano` with your existing habits as context and pre-fills the name + color fields with a complementary habit
- The model's reasoning ("why this habit fits") surfaces as an info toast
- Distinct error toasts for quota, auth, and connection failures so you know exactly what's wrong
- API key read from `.env` via `python-dotenv` — see [Configuration](#configuration)

### UI / UX
- Light + dark themes with system-preference default; choice persists across reloads
- Sticky header with backdrop blur, gradient brand mark
- Subtle entrance animations on cards, rows, and day cells
- Filter habits by *all / done today / not done today*
- Sort habits by *name / current streak / longest streak*
- Toast notifications for every action (success / info / error variants)
- Empty state with a guided "add your first habit" prompt

### Data import / export
- Export everything (habits + completions, with timestamps) as CSV
- Import a CSV back in — handles UTF-8, UTF-8-BOM, UTF-16 (with BOM), and Windows-1252 spreadsheet exports
- Imports are de-duped: re-importing the same CSV adds nothing

### Accessibility
- Skip-to-content link, focus-visible rings everywhere, `aria-live` announcements for state changes
- Day cells expose the full date and completion count via `aria-label`; today's cell carries `aria-current="date"`
- Confirm dialog is a proper `role="dialog" aria-modal="true"` with focus management
- All animations honor `prefers-reduced-motion`

### Keyboard shortcuts
| Key | Action |
|---|---|
| `n` | Focus the new-habit name input |
| `d` | Toggle light / dark theme |
| `t` | Jump the calendar to today |
| `Esc` | Close the confirm dialog / clear and blur the focused input |
| `Enter` | Confirm the dialog (when it's open) |

## Run

```bash
cd ~/projects/habit-tracker
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload
```

Open <http://127.0.0.1:8000>.

The SQLite DB is created automatically at `habits.db` in the project root, with schema migrations applied on startup.

## Configuration

The app reads its config from a `.env` file in the project root (loaded via `python-dotenv` at startup with `override=True`, so `.env` wins over any shell-exported value).

| Variable | Purpose |
|---|---|
| `OPENAI_API_KEY` | Required for the **Suggest** feature. Without it, the Suggest button returns a `503` and an explanatory toast. |
| `HABIT_DB_PATH` | Optional. Overrides the SQLite database location — used by the test suite to isolate against a temp file, but useful anywhere you want a non-default DB path. |

**Note on `.env` changes**: `load_dotenv()` runs once at startup. After editing `.env`, restart `uvicorn` (`--reload` does *not* pick up env changes — only code changes).

## API

| Method | Path | Purpose |
|---|---|---|
| `GET`    | `/api/habits` | List habits with today's status, current + longest streak |
| `POST`   | `/api/habits` | Create a habit `{name, color}` |
| `DELETE` | `/api/habits/{id}` | Delete a habit (and its completions) |
| `POST`   | `/api/habits/{id}/completions` | Log a completion `{day?, time?}` (day defaults to today; time is optional `HH:MM`) |
| `DELETE` | `/api/completions/{id}` | Remove a single completion entry |
| `GET`    | `/api/completions?start=…&end=…` | Completions in a date range (used by the calendar) |
| `GET`    | `/api/stats?days=30` | Overall completion rate per day across all habits |
| `POST`   | `/api/habits/suggest` | GPT-suggested next habit `{name, color, reason}` |
| `GET`    | `/api/export.csv` | Stream all habits + completions as CSV |
| `POST`   | `/api/import` | Bulk-import a CSV (multipart `file` field) |

Interactive docs at <http://127.0.0.1:8000/docs>.

## Tests

Playwright test suite covering user flows, visual regression, accessibility (axe-core), and performance budgets. Runs across Chromium, Firefox, and WebKit.

```bash
npm install              # one-time
npx playwright install   # one-time — fetches browser binaries

npm test                 # full sweep across all 3 browsers (~1.5 min)
npm run test:flows       # 10 user-flow tests
npm run test:visual      # screenshot inventory at tests/screenshots/
npm run test:a11y        # axe-core audits (gates on critical only)
npm run test:perf        # navigation timing + interaction budgets (Chromium)
npm run report           # open the HTML report after a run
```

Tests run uvicorn themselves against an isolated SQLite file (`HABIT_DB_PATH` set to a `/tmp` path), so your real `habits.db` is untouched. The `/api/habits/suggest` endpoint is mocked by default — tests never spend real OpenAI credits.

## Project layout

```
app.py                   FastAPI app, schemas, OpenAI integration, CSV import/export, migrations
static/index.html        Single-page UI shell, Tailwind config, Inter font
static/style.css         Design tokens, animations, reduced-motion handling
static/app.js            All client logic (state, renderers, event wiring)
tests/                   Playwright specs + helpers + generated screenshots
playwright.config.js     Three-browser config; spawns uvicorn against a temp DB
.env                     Local config (gitignored) — OPENAI_API_KEY etc.
```
