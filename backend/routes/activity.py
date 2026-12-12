"""Admin activity log (/api/admin/activity). Admin role only. Read only: lines are written by backend/activity.py.
  GET /api/admin/activity?q=&action=&start_date=&end_date=   newest first, up to 200, answers { items: [row], total }
A row is { id, time, date, user, action, target, details }. q searches the user and the target."""
from datetime import timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Activity
from ..security import require_roles
from .admin_orders import day_start, local_date
from .inventory import like

router = APIRouter(prefix="/api/admin/activity", tags=["admin activity"], dependencies=[Depends(require_roles("admin"))])
ACTIONS = ("login", "create", "update", "delete", "status")
LIMIT = 200


def row(a: Activity) -> dict:
    moment = a.created_at if a.created_at.tzinfo else a.created_at.replace(tzinfo=timezone.utc)   # stored as UTC
    return {"id": a.id, "time": moment.isoformat(), "date": local_date(moment), "user": a.user_name,
            "action": a.action, "target": a.target, "details": a.details}


@router.get("")
def list_activity(q: str = "", action: str = "", start_date: str = "", end_date: str = "", db: Session = Depends(get_db)):
    filters = []
    if q.strip():
        pattern = like(q.strip())
        filters.append(or_(*[func.lower(col).like(pattern, escape="\\") for col in (Activity.user_name, Activity.target)]))
    if action:
        if action not in ACTIONS:
            raise HTTPException(400, "Choose a valid action.")
        filters.append(Activity.action == action)
    start, end = start_date.strip(), end_date.strip()
    if start and end and end < start:
        raise HTTPException(400, "The end date must be on or after the start date.")
    if start:
        filters.append(Activity.created_at >= day_start(start, "start"))
    if end:                                                  # up to and including the whole end day
        filters.append(Activity.created_at < day_start(end, "end") + timedelta(days=1))
    total = db.scalar(select(func.count(Activity.id)).where(*filters))
    rows = db.scalars(select(Activity).where(*filters).order_by(Activity.id.desc()).limit(LIMIT))
    return {"items": [row(a) for a in rows], "total": total}