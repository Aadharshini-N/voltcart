"""Writes one line to the admin activity log.
Call record() BEFORE db.commit(): the line is then saved together with the change, or not at all."""
from sqlalchemy.orm import Session
from .models import Activity, User


def record(db: Session, user: User, action: str, target: str, details: str = ""):
    """action is one of: login, create, update, delete, status. Never pass passwords or tokens."""
    db.add(Activity(user_id=user.id, user_name=user.name, action=action, target=target[:200], details=details[:500]))