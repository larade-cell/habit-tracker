from __future__ import annotations

import csv
import io
import json
import logging
import os
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import (
    Date,
    ForeignKey,
    Integer,
    String,
    create_engine,
    inspect,
    select,
    text,
)
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    Session,
    mapped_column,
    relationship,
    sessionmaker,
)

load_dotenv(override=True)

logger = logging.getLogger("habit_tracker")

BASE_DIR = Path(__file__).parent
DB_PATH = Path(os.environ.get("HABIT_DB_PATH") or (BASE_DIR / "habits.db"))

engine = create_engine(
    f"sqlite:///{DB_PATH}",
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)

TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class Base(DeclarativeBase):
    pass


class Habit(Base):
    __tablename__ = "habits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    color: Mapped[str] = mapped_column(String(16), nullable=False, default="#4f46e5")
    created_on: Mapped[date] = mapped_column(Date, nullable=False, default=date.today)

    completions: Mapped[list["Completion"]] = relationship(
        back_populates="habit",
        cascade="all, delete-orphan",
    )


class Completion(Base):
    __tablename__ = "completions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    habit_id: Mapped[int] = mapped_column(ForeignKey("habits.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date, nullable=False)
    time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)

    habit: Mapped[Habit] = relationship(back_populates="completions")


Base.metadata.create_all(engine)


def _migrate() -> None:
    """Apply in-place schema changes for existing SQLite files."""
    inspector = inspect(engine)
    tables = inspector.get_table_names()

    if "completions" in tables:
        comp_cols = {c["name"] for c in inspector.get_columns("completions")}
        if "time" not in comp_cols:
            # Add `time` AND drop the legacy UNIQUE(habit_id, day) constraint
            # by rebuilding the table (SQLite cannot drop constraints in place).
            with engine.begin() as conn:
                conn.execute(text(
                    "CREATE TABLE completions_new ("
                    "id INTEGER PRIMARY KEY, "
                    "habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE, "
                    "day DATE NOT NULL, "
                    "time VARCHAR(5)"
                    ")"
                ))
                conn.execute(text(
                    "INSERT INTO completions_new (id, habit_id, day, time) "
                    "SELECT id, habit_id, day, NULL FROM completions"
                ))
                conn.execute(text("DROP TABLE completions"))
                conn.execute(text("ALTER TABLE completions_new RENAME TO completions"))

    if "habits" in tables:
        habit_cols = {c["name"] for c in inspector.get_columns("habits")}
        if "time_of_day" in habit_cols:
            # Drop legacy column by rebuilding.
            with engine.begin() as conn:
                conn.execute(text(
                    "CREATE TABLE habits_new ("
                    "id INTEGER PRIMARY KEY, "
                    "name VARCHAR(80) NOT NULL, "
                    "color VARCHAR(16) NOT NULL DEFAULT '#4f46e5', "
                    "created_on DATE NOT NULL"
                    ")"
                ))
                conn.execute(text(
                    "INSERT INTO habits_new (id, name, color, created_on) "
                    "SELECT id, name, color, created_on FROM habits"
                ))
                conn.execute(text("DROP TABLE habits"))
                conn.execute(text("ALTER TABLE habits_new RENAME TO habits"))


_migrate()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------- Schemas ----------

class HabitCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(default="#4f46e5", pattern=r"^#[0-9a-fA-F]{6}$")


class HabitOut(BaseModel):
    id: int
    name: str
    color: str
    created_on: date
    done_today: bool
    current_streak: int
    longest_streak: int


class CompletionOut(BaseModel):
    id: int
    habit_id: int
    day: date
    time: Optional[str]


class CompletionCreate(BaseModel):
    day: Optional[date] = Field(default=None)
    time: Optional[str] = Field(default=None)


class StatsDay(BaseModel):
    day: date
    completed: int
    total: int
    rate: float


class HabitSuggestion(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    reason: str = Field(min_length=1, max_length=240)


# ---------- Streak helpers ----------

def _streaks(days_done: set[date], today: date) -> tuple[int, int]:
    """Return (current_streak, longest_streak).

    Current streak: walk backward from today. If today isn't done, start from
    yesterday so the user still has the rest of today to keep the streak.
    """
    if not days_done:
        return 0, 0

    cursor = today if today in days_done else today - timedelta(days=1)
    current = 0
    while cursor in days_done:
        current += 1
        cursor -= timedelta(days=1)

    longest = 0
    run = 0
    prev: Optional[date] = None
    for d in sorted(days_done):
        if prev is not None and d == prev + timedelta(days=1):
            run += 1
        else:
            run = 1
        longest = max(longest, run)
        prev = d

    return current, longest


def _serialize(habit: Habit, today: date) -> HabitOut:
    days_done = {c.day for c in habit.completions}
    current, longest = _streaks(days_done, today)
    return HabitOut(
        id=habit.id,
        name=habit.name,
        color=habit.color,
        created_on=habit.created_on,
        done_today=today in days_done,
        current_streak=current,
        longest_streak=longest,
    )


def _normalize_time(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    if not TIME_RE.match(value):
        raise HTTPException(status_code=422, detail="time must be HH:MM (24h)")
    return value


# ---------- App ----------

app = FastAPI(title="Habit Tracker")


@app.exception_handler(IntegrityError)
def _integrity_error_handler(request: Request, exc: IntegrityError) -> JSONResponse:
    logger.warning("integrity error on %s %s: %s", request.method, request.url.path, exc.orig)
    return JSONResponse(status_code=409, content={"detail": "conflict with existing record"})


@app.exception_handler(SQLAlchemyError)
def _db_error_handler(request: Request, exc: SQLAlchemyError) -> JSONResponse:
    logger.exception("database error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=503, content={"detail": "database unavailable"})


@app.exception_handler(Exception)
def _unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "internal server error"})


@app.get("/api/habits", response_model=list[HabitOut])
def list_habits(db: Session = Depends(get_db)) -> list[HabitOut]:
    today = date.today()
    habits = db.scalars(select(Habit).order_by(Habit.id)).all()
    return [_serialize(h, today) for h in habits]


SUGGEST_SYSTEM_PROMPT = (
    "You suggest one new daily habit that complements a user's existing habits. "
    "Avoid duplicating or near-duplicating any existing habit. Prefer habits that "
    "fill an obvious gap (movement, mindfulness, learning, social, sleep, hydration). "
    "If the user has no habits yet, suggest a widely recommended starter habit. "
    "Respond with a single JSON object and nothing else, with keys: "
    '"name" (short imperative phrase, max 80 chars), '
    '"color" (hex like #6366f1, distinct from existing colors when possible), '
    '"reason" (one sentence, max 240 chars, explaining why this habit fits).'
)


def _suggest_habit_via_openai(existing: list[Habit]) -> HabitSuggestion:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="suggestions unavailable: OPENAI_API_KEY is not set",
        )

    from openai import (
        APIConnectionError,
        AuthenticationError,
        OpenAI,
        OpenAIError,
        RateLimitError,
    )

    if existing:
        summary = "\n".join(f"- {h.name} (color {h.color})" for h in existing)
    else:
        summary = "(none yet — suggest a good starter habit)"

    try:
        client = OpenAI(api_key=api_key)
        completion = client.chat.completions.create(
            model="gpt-5-nano",
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": SUGGEST_SYSTEM_PROMPT},
                {"role": "user", "content": f"Existing habits:\n{summary}"},
            ],
        )
    except RateLimitError as exc:
        logger.warning("openai rate limit / quota: %s", exc)
        raise HTTPException(
            status_code=429,
            detail="OpenAI quota exceeded — check billing on platform.openai.com",
        ) from exc
    except AuthenticationError as exc:
        logger.warning("openai auth failed: %s", exc)
        raise HTTPException(status_code=502, detail="OpenAI rejected the API key") from exc
    except APIConnectionError as exc:
        logger.warning("openai connection failed: %s", exc)
        raise HTTPException(status_code=502, detail="could not reach OpenAI") from exc
    except OpenAIError as exc:
        logger.warning("openai request failed: %s", exc)
        raise HTTPException(status_code=502, detail="suggestion service failed") from exc

    raw = completion.choices[0].message.content or ""
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        logger.warning("openai returned non-json: %r", raw)
        raise HTTPException(status_code=502, detail="suggestion service returned invalid data") from exc

    try:
        return HabitSuggestion.model_validate(parsed)
    except ValueError as exc:
        logger.warning("openai suggestion failed validation: %s", exc)
        raise HTTPException(status_code=502, detail="suggestion service returned invalid data") from exc


@app.post("/api/habits/suggest", response_model=HabitSuggestion)
def suggest_habit(db: Session = Depends(get_db)) -> HabitSuggestion:
    existing = db.scalars(select(Habit)).all()
    return _suggest_habit_via_openai(existing)


@app.post("/api/habits", response_model=HabitOut, status_code=201)
def create_habit(payload: HabitCreate, db: Session = Depends(get_db)) -> HabitOut:
    habit = Habit(name=payload.name.strip(), color=payload.color)
    db.add(habit)
    db.commit()
    db.refresh(habit)
    return _serialize(habit, date.today())


@app.delete("/api/habits/{habit_id}", status_code=204, response_class=Response)
def delete_habit(habit_id: int, db: Session = Depends(get_db)):
    habit = db.get(Habit, habit_id)
    if habit is None:
        raise HTTPException(status_code=404, detail="habit not found")
    db.delete(habit)
    db.commit()
    return Response(status_code=204)


@app.post("/api/habits/{habit_id}/completions", response_model=HabitOut, status_code=201)
def create_completion(
    habit_id: int,
    payload: CompletionCreate,
    db: Session = Depends(get_db),
) -> HabitOut:
    habit = db.get(Habit, habit_id)
    if habit is None:
        raise HTTPException(status_code=404, detail="habit not found")

    today = date.today()
    target = payload.day or today
    if target > today:
        raise HTTPException(status_code=400, detail="cannot log a future date")

    db.add(Completion(habit_id=habit_id, day=target, time=_normalize_time(payload.time)))
    db.commit()
    db.refresh(habit)
    return _serialize(habit, today)


@app.delete("/api/completions/{completion_id}", status_code=204, response_class=Response)
def delete_completion(completion_id: int, db: Session = Depends(get_db)):
    completion = db.get(Completion, completion_id)
    if completion is None:
        raise HTTPException(status_code=404, detail="completion not found")
    db.delete(completion)
    db.commit()
    return Response(status_code=204)


@app.get("/api/completions", response_model=list[CompletionOut])
def completions_range(
    start: date = Query(...),
    end: date = Query(...),
    db: Session = Depends(get_db),
) -> list[CompletionOut]:
    if end < start:
        raise HTTPException(status_code=400, detail="end must be >= start")
    rows = db.scalars(
        select(Completion)
        .where(Completion.day >= start, Completion.day <= end)
        .order_by(Completion.day, Completion.time)
    ).all()
    return [
        CompletionOut(id=c.id, habit_id=c.habit_id, day=c.day, time=c.time)
        for c in rows
    ]


@app.get("/api/stats", response_model=list[StatsDay])
def stats(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
) -> list[StatsDay]:
    today = date.today()
    start = today - timedelta(days=days - 1)

    habits = db.scalars(select(Habit)).all()
    total = len(habits)

    per_day: dict[date, int] = {start + timedelta(days=i): 0 for i in range(days)}
    if total > 0:
        rows = db.scalars(
            select(Completion).where(
                Completion.day >= start, Completion.day <= today
            )
        ).all()
        for c in rows:
            if c.day in per_day:
                per_day[c.day] += 1

    return [
        StatsDay(
            day=d,
            completed=per_day[d],
            total=total,
            rate=(per_day[d] / total) if total else 0.0,
        )
        for d in sorted(per_day)
    ]


# ---------- CSV import / export ----------

CSV_FIELDS = ["habit_name", "color", "day", "time"]


def _stream_export(db: Session):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(CSV_FIELDS)
    yield buf.getvalue()
    buf.seek(0)
    buf.truncate(0)

    habits = db.scalars(select(Habit).order_by(Habit.id)).all()
    for habit in habits:
        rows = sorted(habit.completions, key=lambda c: (c.day, c.time or ""))
        if not rows:
            writer.writerow([habit.name, habit.color, "", ""])
        else:
            for c in rows:
                writer.writerow([habit.name, habit.color, c.day.isoformat(), c.time or ""])
        yield buf.getvalue()
        buf.seek(0)
        buf.truncate(0)


@app.get("/api/export.csv")
def export_csv(db: Session = Depends(get_db)) -> StreamingResponse:
    today = date.today().isoformat()
    return StreamingResponse(
        _stream_export(db),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="habits-{today}.csv"'},
    )


COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _decode_csv_bytes(data: bytes) -> str:
    # UTF-16 only when a BOM is present (without one, utf-16 may "succeed" on
    # garbage). UTF-8 first, then Windows-1252 covers most spreadsheet exports.
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return data.decode("utf-16")
        except UnicodeDecodeError:
            pass
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    raise HTTPException(
        status_code=400,
        detail="could not decode file; please save as UTF-8 CSV",
    )


@app.post("/api/import")
async def import_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    raw = _decode_csv_bytes(await file.read())

    reader = csv.DictReader(io.StringIO(raw))
    if not reader.fieldnames or "habit_name" not in reader.fieldnames:
        raise HTTPException(status_code=400, detail="missing required column: habit_name")

    # Pass 1: parse CSV into per-habit groups so we can compute the earliest
    # completion day before deciding each habit's created_on.
    parsed: dict[str, dict] = {}
    rows_skipped = 0

    for row in reader:
        name = (row.get("habit_name") or "").strip()
        if not name or len(name) > 80:
            rows_skipped += 1
            continue

        entry = parsed.setdefault(name, {"color": None, "completions": set()})
        if entry["color"] is None:
            color = (row.get("color") or "").strip()
            entry["color"] = color if COLOR_RE.match(color) else "#4f46e5"

        day_raw = (row.get("day") or "").strip()
        if not day_raw:
            continue
        try:
            day_value = date.fromisoformat(day_raw)
        except ValueError:
            rows_skipped += 1
            continue
        log_time_raw = (row.get("time") or "").strip()
        log_time = log_time_raw if TIME_RE.match(log_time_raw) else None
        entry["completions"].add((day_value, log_time))

    # Pass 2: apply to DB.
    existing = {h.name: h for h in db.scalars(select(Habit)).all()}
    existing_logs: dict[int, set[tuple[date, Optional[str]]]] = {
        h.id: {(c.day, c.time) for c in h.completions} for h in existing.values()
    }

    habits_created = 0
    habits_updated = 0
    completions_added = 0

    for name, data in parsed.items():
        completions: set[tuple[date, Optional[str]]] = data["completions"]
        earliest = min((d for d, _ in completions), default=None)

        habit = existing.get(name)
        if habit is None:
            habit = Habit(
                name=name,
                color=data["color"],
                created_on=earliest or date.today(),
            )
            db.add(habit)
            db.flush()
            existing[name] = habit
            existing_logs[habit.id] = set()
            habits_created += 1
        elif earliest is not None and earliest < habit.created_on:
            habit.created_on = earliest
            habits_updated += 1

        for key in completions:
            if key in existing_logs[habit.id]:
                continue
            db.add(Completion(habit_id=habit.id, day=key[0], time=key[1]))
            existing_logs[habit.id].add(key)
            completions_added += 1

    db.commit()
    return {
        "habits_created": habits_created,
        "habits_updated": habits_updated,
        "completions_added": completions_added,
        "rows_skipped": rows_skipped,
    }


# ---------- Static frontend ----------

app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")
