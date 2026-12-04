"""Factory-local time: shifts are wall-clock times in the company's timezone; dashboards use its 'today'."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, time, timedelta

from app.core.timeutil import local_day_bounds, zone
from app.optimizer.calendar import shift_intervals
from app.optimizer.inputs import PlanningInput, ShiftIn
from tests.conftest import publish_new_schedule

MORNING = ShiftIn(id=uuid.uuid4(), name="Morning", start_time=time(6), end_time=time(14), days_of_week=list(range(7)))
NIGHT = ShiftIn(id=uuid.uuid4(), name="Night", start_time=time(22), end_time=time(6), days_of_week=list(range(7)))


def _intervals(shift, tz, start):
    data = PlanningInput(horizon_start=start, horizon_end=start + timedelta(days=2), timezone=tz)
    return [(data.horizon_start + timedelta(minutes=s), data.horizon_start + timedelta(minutes=e))
            for s, e in shift_intervals(shift, data)]


def test_shift_hours_are_local_to_the_factory():
    start = datetime(2026, 12, 7, 0, 0, tzinfo=UTC)
    colombo = _intervals(MORNING, "Asia/Colombo", start)   # UTC+05:30
    assert colombo[0] == (datetime(2026, 12, 7, 0, 30, tzinfo=UTC), datetime(2026, 12, 7, 8, 30, tzinfo=UTC))
    assert _intervals(MORNING, "UTC", start)[0][0] == datetime(2026, 12, 7, 6, 0, tzinfo=UTC)


def test_overnight_shift_and_daylight_saving_change():
    # Europe/London leaves summer time on 25 Oct 2026: that night shift lasts 9 hours, not 8.
    start = datetime(2026, 10, 24, 12, 0, tzinfo=UTC)
    nights = _intervals(NIGHT, "Europe/London", start)
    assert nights[0] == (datetime(2026, 10, 24, 21, 0, tzinfo=UTC), datetime(2026, 10, 25, 6, 0, tzinfo=UTC))
    assert nights[0][1] - nights[0][0] == timedelta(hours=9)


def test_unknown_timezone_falls_back_to_utc():
    assert zone("Not/AZone") is UTC and zone(None) is UTC
    day_start, day_end = local_day_bounds(datetime(2026, 12, 5).date(), zone("Asia/Colombo"))
    assert day_start == datetime(2026, 12, 4, 18, 30, tzinfo=UTC) and day_end - day_start == timedelta(days=1)


async def test_published_plan_runs_inside_local_shift_hours(client, as_):
    published = await publish_new_schedule(client, as_)  # furniture company: Asia/Colombo, shifts 06-14, 14-22
    tz = zone("Asia/Colombo")
    for item in published["items"]:
        start = datetime.fromisoformat(item["start_at"]).astimezone(tz)
        end = datetime.fromisoformat(item["end_at"]).astimezone(tz)
        assert time(6) <= start.time() and (end.time() <= time(22) or end.time() == time(0)), item


async def test_dashboard_today_and_trend_use_the_factory_day(client, as_):
    await publish_new_schedule(client, as_)
    dash = (await client.get("/dashboard", headers=await as_("planner"))).json()
    local_today = datetime.now(UTC).astimezone(zone("Asia/Colombo")).date()
    assert dash["performance"][-1]["date"] == local_today.isoformat()
    assert dash["schedule_preview"], "the preview falls back to the plan's first working day"


async def test_dashboard_returns_counters_added_after_the_basics(client, as_):
    published = await publish_new_schedule(client, as_)
    planner = (await client.get("/dashboard", headers=await as_("planner"))).json()["counters"]
    assert planner["scheduled_operations"] == len(published["items"]) and "operations_today" in planner
    manager = (await client.get("/dashboard", headers=await as_("manager"))).json()["counters"]
    assert manager["approved_this_month"] >= 1 and "rejected_this_month" in manager
    admin = (await client.get("/dashboard", headers=await as_("admin"))).json()["counters"]
    assert admin["users"] == 4 and admin["active_users"] == 4


async def test_published_date_filter_uses_the_factory_day(client, as_):
    published = await publish_new_schedule(client, as_)
    tz = zone("Asia/Colombo")
    first = min(datetime.fromisoformat(i["start_at"]) for i in published["items"]).astimezone(tz).date()
    sup = await as_("supervisor")
    day = (await client.get("/schedules/published", params={"date": first.isoformat()}, headers=sup)).json()["items"]
    assert day and all(datetime.fromisoformat(i["start_at"]).astimezone(tz).date() <= first
                       <= datetime.fromisoformat(i["end_at"]).astimezone(tz).date() for i in day)
