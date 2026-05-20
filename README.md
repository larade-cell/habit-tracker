# Habit Tracker

FastAPI + SQLite backend, vanilla-JS frontend. No build step.

## Features

- Create daily habits with a name and color
- Toggle today's completion (and any past day in the heatmap)
- Per-habit current streak + longest streak
- 30-day per-habit heatmap
- Last-30-days overall completion-rate chart (Chart.js)

## Run

```bash
cd ~/projects/habit-tracker
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload
```

Open http://127.0.0.1:8000

The SQLite DB is created automatically at `habits.db` in the project root.

## API

| Method | Path | Purpose |
|---|---|---|
| GET    | `/api/habits` | List habits with today's status, current + longest streak |
| POST   | `/api/habits` | Create a habit `{name, color}` |
| DELETE | `/api/habits/{id}` | Delete a habit (and its completions) |
| POST   | `/api/habits/{id}/toggle?date=YYYY-MM-DD` | Toggle completion for a date (defaults to today) |
| GET    | `/api/habits/{id}/history?days=30` | Per-day completion flags for the last N days |
| GET    | `/api/stats?days=30` | Overall completion rate per day across all habits |

Interactive docs at http://127.0.0.1:8000/docs
