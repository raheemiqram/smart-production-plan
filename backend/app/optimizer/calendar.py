"""Shift calendars -> concrete availability intervals inside the horizon."""
from __future__ import annotations

import itertools
from collections import defaultdict
from datetime import datetime, timedelta
from uuid import UUID

from app.optimizer.inputs import PlanningInput, ShiftIn

Interval = tuple[int, int]  # minutes from horizon start, [start, end)


def shift_intervals(shift: ShiftIn, data: PlanningInput) -> list[Interval]:
    """Every occurrence of ``shift`` clipped to the planning horizon."""
    out: list[Interval] = []
    day = data.horizon_start.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=1)
    while day < data.horizon_end:
        if day.weekday() in shift.days_of_week:
            start = datetime.combine(day.date(), shift.start_time, tzinfo=day.tzinfo)
            end = datetime.combine(day.date(), shift.end_time, tzinfo=day.tzinfo)
            if end <= start:  # overnight shift
                end += timedelta(days=1)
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
