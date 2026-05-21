from __future__ import annotations

import json
import logging
import os
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.types import Scope
from pydantic import BaseModel, Field
from sqlalchemy import (
    Date,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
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

logger = logging.getLogger("habit_tracker")

BASE_DIR = Path(__file__).parent
DB_PATH = BASE_DIR / "habits.db"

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
    time_of_day: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    created_on: Mapped[date] = mapped_column(Date, nullable=False, default=date.today)

    completions: Mapped[list["Completion"]] = relationship(
        back_populates="habit",
        cascade="all, delete-orphan",
    )


class Completion(Base):
    __tablename__ = "completions"
    __table_args__ = (UniqueConstraint("habit_id", "day", name="uq_habit_day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    habit_id: Mapped[int] = mapped_column(ForeignKey("habits.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date, nullable=False)

    habit: Mapped[Habit] = relationship(back_populates="completions")


Base.metadata.create_all(engine)


def _migrate() -> None:
    """Apply in-place schema changes for existing SQLite files."""
    inspector = inspect(engine)
    if "habits" not in inspector.get_table_names():
        return
    cols = {c["name"] for c in inspector.get_columns("habits")}
    if "time_of_day" not in cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE habits ADD COLUMN time_of_day VARCHAR(5)"))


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
    time_of_day: Optional[str] = Field(default=None)


class HabitOut(BaseModel):
    id: int
    name: str
    color: str
    time_of_day: Optional[str]
    created_on: date
    done_today: bool
    current_streak: int
    longest_streak: int


class CompletionOut(BaseModel):
    habit_id: int
    day: date


class StatsDay(BaseModel):
    day: date
    completed: int
    total: int
    rate: float


class HabitSuggestion(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    time_of_day: Optional[str] = Field(default=None)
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
        time_of_day=habit.time_of_day,
        created_on=habit.created_on,
        done_today=today in days_done,
        current_streak=current,
        longest_streak=longest,
    )


def _normalize_time(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    if not TIME_RE.match(value):
        raise HTTPException(status_code=422, detail="time_of_day must be HH:MM (24h)")
    return value


def _get_habit_or_404(db: Session, habit_id: int) -> Habit:
    habit = db.get(Habit, habit_id)
    if habit is None:
        raise HTTPException(status_code=404, detail="habit not found")
    return habit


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
    habits = db.scalars(
        select(Habit).order_by(Habit.time_of_day.is_(None), Habit.time_of_day, Habit.id)
    ).all()
    return [_serialize(h, today) for h in habits]


SUGGEST_SYSTEM_PROMPT = (
    "You suggest one new daily habit that complements a user's existing habits. "
    "Avoid duplicating or near-duplicating any existing habit. Prefer habits that "
    "fill an obvious gap (e.g. movement, mindfulness, learning, social, sleep). "
    "Respond with a single JSON object and nothing else, with keys: "
    '"name" (short imperative phrase, max 80 chars), '
    '"color" (hex like #4f46e5, distinct from existing colors when possible), '
    '"time_of_day" (24h HH:MM string or null), '
    '"reason" (one sentence, max 240 chars, explaining why this habit fits).'
)


def _suggest_habit_via_openai(existing: list[Habit]) -> HabitSuggestion:
    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="suggestions unavailable: OPENAI_API_KEY is not set",
        )

    from openai import OpenAI, OpenAIError

    summary = (
        "\n".join(
            f"- {h.name} (color {h.color}, time {h.time_of_day or 'anytime'})"
            for h in existing
        )
        or "(none yet)"
    )

    try:
        client = OpenAI(api_key=api_key)
        completion = client.chat.completions.create(
            model="gpt-4o-mini",
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": SUGGEST_SYSTEM_PROMPT},
                {"role": "user", "content": f"Existing habits:\n{summary}"},
            ],
        )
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
        suggestion = HabitSuggestion.model_validate(parsed)
    except ValueError as exc:
        logger.warning("openai suggestion failed validation: %s", exc)
        raise HTTPException(status_code=502, detail="suggestion service returned invalid data") from exc

    suggestion.time_of_day = _normalize_time(suggestion.time_of_day)
    return suggestion


@app.post("/api/habits/suggest", response_model=HabitSuggestion)
def suggest_habit(db: Session = Depends(get_db)) -> HabitSuggestion:
    existing = db.scalars(select(Habit)).all()
    return _suggest_habit_via_openai(existing)


@app.post("/api/habits", response_model=HabitOut, status_code=201)
def create_habit(payload: HabitCreate, db: Session = Depends(get_db)) -> HabitOut:
    habit = Habit(
        name=payload.name.strip(),
        color=payload.color,
        time_of_day=_normalize_time(payload.time_of_day),
    )
    db.add(habit)
    db.commit()
    db.refresh(habit)
    return _serialize(habit, date.today())


@app.delete("/api/habits/{habit_id}", status_code=204, response_class=Response)
def delete_habit(habit_id: int, db: Session = Depends(get_db)):
    habit = _get_habit_or_404(db, habit_id)
    db.delete(habit)
    db.commit()
    return Response(status_code=204)


@app.post("/api/habits/{habit_id}/toggle", response_model=HabitOut)
def toggle_completion(
    habit_id: int,
    day: Optional[date] = Query(default=None, alias="date"),
    db: Session = Depends(get_db),
) -> HabitOut:
    habit = _get_habit_or_404(db, habit_id)

    today = date.today()
    target = day or today
    if target > today:
        raise HTTPException(status_code=400, detail="cannot mark a future date")

    existing = db.scalar(
        select(Completion).where(
            Completion.habit_id == habit_id, Completion.day == target
        )
    )
    if existing is None:
        db.add(Completion(habit_id=habit_id, day=target))
    else:
        db.delete(existing)
    db.commit()
    db.refresh(habit)
    return _serialize(habit, today)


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
        .order_by(Completion.day)
    ).all()
    return [CompletionOut(habit_id=c.habit_id, day=c.day) for c in rows]


@app.get("/api/stats", response_model=list[StatsDay])
def stats(
    days: int = Query(default=30, ge=1, le=365),
    habit_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[StatsDay]:
    today = date.today()
    start = today - timedelta(days=days - 1)
    per_day: dict[date, int] = {start + timedelta(days=i): 0 for i in range(days)}

    if habit_id is not None:
        _get_habit_or_404(db, habit_id)
        rows = db.scalars(
            select(Completion).where(
                Completion.habit_id == habit_id,
                Completion.day >= start,
                Completion.day <= today,
            )
        ).all()
        for c in rows:
            if c.day in per_day:
                per_day[c.day] = 1
        return [
            StatsDay(day=d, completed=per_day[d], total=1, rate=float(per_day[d]))
            for d in sorted(per_day)
        ]

    habits = db.scalars(select(Habit)).all()
    total = len(habits)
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


# ---------- Static frontend ----------

class CachedStaticFiles(StaticFiles):
    """Serves /static with a Cache-Control header so browsers reuse assets."""

    def __init__(self, *args, cache_control: str, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._cache_control = cache_control

    async def get_response(self, path: str, scope: Scope):
        response = await super().get_response(path, scope)
        if response.status_code < 400:
            response.headers["Cache-Control"] = self._cache_control
        return response


app.mount(
    "/static",
    CachedStaticFiles(
        directory=BASE_DIR / "static",
        cache_control="public, max-age=300, must-revalidate",
    ),
    name="static",
)


@app.get("/")
def index() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")
