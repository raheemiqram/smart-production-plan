"""Shift calendars -> concrete availability intervals inside the horizon."""
from __future__ import annotations

import itertools
from collections import defaultdict
from datetime import datetime, timedelta
from uuid import UUID

from app.core.timeutil import zone
from app.optimizer.inputs import PlanningInput, ShiftIn

Interval = tuple[int, int]  # minutes from horizon start, [start, end)


def shift_intervals(shift: ShiftIn, data: PlanningInput) -> list[Interval]:
    """Every occurrence of ``shift`` clipped to the planning horizon.

    Shift times and weekdays are wall-clock values in the factory's timezone (DST-aware).
    """
    tz = zone(data.timezone)
    out: list[Interval] = []
    day = data.horizon_start.astimezone(tz).date() - timedelta(days=1)
    last = data.horizon_end.astimezone(tz).date()
    while day <= last:
        if day.weekday() in shift.days_of_week:
            start = datetime.combine(day, shift.start_time, tzinfo=tz)
            end_day = day + timedelta(days=1) if shift.end_time <= shift.start_time else day  # overnight
            end = datetime.combine(end_day, shift.end_time, tzinfo=tz)
            s, e = max(0, data.minutes(start)), min(data.horizon_minutes, data.minutes(end))
            if e > s:
                out.append((s, e))
        day += timedelta(days=1)
    return out


def worker_availability(data: PlanningInput) -> dict[UUID, list[Interval]]:
    by_shift = {s.id: shift_intervals(s, data) for s in data.shifts}
    return {w.id: by_shift.get(w.shift_id, []) for w in data.workers if w.shift_id}


def capacity_profile(intervals_per_worker: list[list[Interval]], horizon: int) -> list[tuple[int, int, int]]:
    """Piecewise-constant headcount: list of (start, end, count) covering [0, horizon)."""
    delta: dict[int, int] = defaultdict(int)
    for intervals in intervals_per_worker:
        for s, e in intervals:
            delta[s] += 1
            delta[e] -= 1
    points = sorted(set(delta) | {0, horizon})
    profile, count = [], 0
    for a, b in itertools.pairwise(points):
        count += delta.get(a, 0)
        if b > a and a < horizon:
            profile.append((a, min(b, horizon), count))
    return profile


def covers(intervals: list[Interval], start: int, end: int) -> bool:
    return any(s <= start and end <= e for s, e in intervals)
