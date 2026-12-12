"""Admin customers (/api/admin/customers). Admin role only. Only accounts with the customer role are listed.
  GET   /api/admin/customers?q=&status=    newest first, up to 200, answers { items: [Customer], total }
  GET   /api/admin/customers/{id}          one customer, with their saved addresses
  PATCH /api/admin/customers/{id}/status   { status: "active" | "blocked" }
A Customer is { id, name, email, phone, joined, orders, status } (the detail adds addresses).
Blocking works through current_user in security.py: a blocked customer is refused at sign-in and on every
request after that (cart, checkout, orders), even with a token that was issued earlier."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session
from ..activity import record
from ..database import get_db
from ..models import Address, Order, User
from ..security import require_roles
from .admin_orders import local_date
from .inventory import like

router = APIRouter(prefix="/api/admin/customers", tags=["admin customers"], dependencies=[Depends(require_roles("admin"))])
STATUSES = ("active", "blocked")


class StatusChange(BaseModel):
    status: Literal["active", "blocked"]


def row(u: User, orders: int) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "joined": local_date(u.created_at),
            "orders": orders, "status": u.status}


def order_count(db: Session, user_ids: list[int]) -> dict[int, int]:
    """How many orders each customer placed (cancelled ones included), in one query."""
    if not user_ids:
        return {}
    found = db.execute(select(Order.user_id, func.count(Order.id)).where(Order.user_id.in_(user_ids)).group_by(Order.user_id))
    return {uid: n for uid, n in found}


def detail(db: Session, user: User) -> dict:
    addresses = db.scalars(select(Address).where(Address.user_id == user.id).order_by(Address.id)).all()
    return {**row(user, order_count(db, [user.id]).get(user.id, 0)),
            "addresses": [{"name": a.name, "phone": a.phone, "address": a.address, "city": a.city, "state": a.state, "pincode": a.pincode}
                          for a in addresses]}


def load_customer(db: Session, customer_id: int) -> User:
    user = db.scalar(select(User).where(User.id == customer_id, User.role == "customer"))
    if not user:
        raise HTTPException(404, "This customer was not found.")
    return user


@router.get("")
def list_customers(q: str = "", status: str = "", limit: int = Query(200, ge=1, le=200), db: Session = Depends(get_db)):
    stmt = select(User).where(User.role == "customer")
    if q.strip():
        pattern = like(q.strip())
        stmt = stmt.where(or_(*[func.lower(col).like(pattern, escape="\\") for col in (User.name, User.email, User.phone)]))
    if status:
        if status not in STATUSES:
            raise HTTPException(400, "Choose a valid status.")
        stmt = stmt.where(User.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    users = db.scalars(stmt.order_by(User.id.desc()).limit(limit)).all()
    counts = order_count(db, [u.id for u in users])
    return {"items": [row(u, counts.get(u.id, 0)) for u in users], "total": total}


@router.get("/{customer_id}")
def get_customer(customer_id: int, db: Session = Depends(get_db)):
    return detail(db, load_customer(db, customer_id))


@router.patch("/{customer_id}/status")
def change_status(customer_id: int, body: StatusChange, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    before = load_customer(db, customer_id)
    old = before.status
    # The role check is part of the update itself, so an admin account can never be blocked from here
    changed = db.execute(update(User).where(User.id == customer_id, User.role == "customer").values(status=body.status))
    if changed.rowcount != 1:
        raise HTTPException(404, "This customer was not found.")
    if old != body.status:                                   # saving the same status again is not a change
        record(db, admin, "status", "Customer: " + before.email, "%s to %s" % (old, body.status))
    db.commit()
    db.expire_all()
    return detail(db, load_customer(db, customer_id))