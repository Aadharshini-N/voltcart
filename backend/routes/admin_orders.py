"""Admin orders (/api/admin/orders). Admin role only.
  GET   /api/admin/orders?status=&q=&start_date=&end_date=   newest first, up to 200, answers { items: [Order], total }
  GET   /api/admin/orders/{id}                                one order
  PATCH /api/admin/orders/{id}/status                         { status }  moves the order ONE step forward
  POST  /api/admin/orders/{id}/cancel                         pending, confirmed or packed only; puts the stock back once
Each order is the usual Order shape (see checkout.order_out) plus:
  item_count      total number of units on the order
  cancel_request  { reason, comment, date } the customer's reason for cancelling, or null
  return_request  { reason, comment, date } the customer's return request, or null
Dates in the filters are YYYY-MM-DD and use the same clock as the order date shown in the list."""
from datetime import date, datetime, time, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, selectinload
from ..activity import record
from ..database import get_db
from ..models import Order, OrderRequest, Product, User
from ..security import require_roles
from .checkout import order_out
from .orders import CAN_CANCEL

router = APIRouter(prefix="/api/admin/orders", tags=["admin orders"], dependencies=[Depends(require_roles("admin"))])
STEPS = ("pending", "confirmed", "packed", "shipped", "delivered")     # an order only ever moves along this line
ALL_STATUSES = STEPS + ("cancelled",)
LIMIT = 200


class StatusChange(BaseModel):
    status: str = Field(max_length=20)


def local_date(moment: datetime) -> str:
    """The date of a stored time on the store computer's clock (the same rule as order_out)."""
    if not moment.tzinfo:                                    # times are stored as UTC
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone().date().isoformat()


def request_out(r: OrderRequest | None):
    if not r:
        return None
    return {"reason": r.reason, "comment": r.comment, "date": local_date(r.created_at)}


def out(o: Order) -> dict:
    by_kind = {r.kind: r for r in o.requests}
    return {**order_out(o), "item_count": sum(i.quantity for i in o.items),
            "cancel_request": request_out(by_kind.get("cancel")), "return_request": request_out(by_kind.get("return"))}


def load_order(db: Session, order_id: int) -> Order:
    order = db.scalar(select(Order).options(selectinload(Order.items), selectinload(Order.requests)).where(Order.id == order_id))
    if not order:
        raise HTTPException(404, "This order was not found.")
    return order


def day_start(text: str, label: str) -> datetime:
    """Midnight at the start of a YYYY-MM-DD day on the store computer's clock, as a UTC time to compare with created_at."""
    try:
        return datetime.combine(date.fromisoformat(text), time.min).astimezone(timezone.utc)
    except (ValueError, OverflowError, OSError):
        raise HTTPException(400, "Enter a valid %s date." % label)


@router.get("")
def list_orders(status: str = "", q: str = "", start_date: str = "", end_date: str = "", db: Session = Depends(get_db)):
    filters = []
    if status:
        if status not in ALL_STATUSES:
            raise HTTPException(400, "Choose a valid status.")
        filters.append(Order.status == status)

    wanted = q.strip().lstrip("#")
    if wanted:
        if not (wanted.isdecimal() and len(wanted) <= 9):    # order ids are plain numbers, so anything else matches nothing
            return {"items": [], "total": 0}
        filters.append(Order.id == int(wanted))

    start, end = start_date.strip(), end_date.strip()
    if start and end and end < start:                        # YYYY-MM-DD text sorts like dates
        raise HTTPException(400, "The end date must be on or after the start date.")
    if start:
        filters.append(Order.created_at >= day_start(start, "start"))
    if end:                                                  # up to and including the whole end day
        filters.append(Order.created_at < day_start(end, "end") + timedelta(days=1))

    total = db.scalar(select(func.count(Order.id)).where(*filters))
    rows = db.scalars(select(Order).options(selectinload(Order.items), selectinload(Order.requests))
                      .where(*filters).order_by(Order.id.desc()).limit(LIMIT))
    return {"items": [out(o) for o in rows], "total": total}


@router.get("/{order_id}")
def get_order(order_id: int, db: Session = Depends(get_db)):
    return out(load_order(db, order_id))


@router.patch("/{order_id}/status")
def change_status(order_id: int, body: StatusChange, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if body.status == "cancelled":
        raise HTTPException(400, "Use Cancel order to cancel an order.")
    if body.status not in STEPS:
        raise HTTPException(400, "Choose a valid status.")
    order = load_order(db, order_id)
    if order.status not in STEPS:                            # cancelled
        raise HTTPException(409, "A cancelled order cannot be changed.")
    now, wanted = STEPS.index(order.status), STEPS.index(body.status)
    if wanted <= now:
        raise HTTPException(409, "An order can only move forward. This order is already %s." % order.status)
    if wanted != now + 1:
        raise HTTPException(409, "Move the order one step at a time. The next step is %s." % STEPS[now + 1])
    # Check the old status and set the new one in one statement, so two admins cannot both move the same order
    changed = db.execute(update(Order).where(Order.id == order.id, Order.status == order.status).values(status=body.status))
    if changed.rowcount != 1:
        raise HTTPException(409, "This order was just changed by someone else. Reload it and try again.")
    record(db, admin, "status", "Order #%d" % order.id, "%s to %s" % (STEPS[now], body.status))
    db.commit()
    db.expire_all()
    return out(load_order(db, order_id))


@router.post("/{order_id}/cancel")
def cancel(order_id: int, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    order = load_order(db, order_id)
    if order.status == "cancelled":
        raise HTTPException(409, "This order is already cancelled.")
    if order.status not in CAN_CANCEL:
        raise HTTPException(409, "An order that has been shipped cannot be cancelled.")
    before = order.status
    # Check and change the status in one statement, so the stock can never be put back twice
    changed = db.execute(update(Order).where(Order.id == order.id, Order.status.in_(CAN_CANCEL)).values(status="cancelled"))
    if changed.rowcount != 1:
        raise HTTPException(409, "This order can no longer be cancelled. Reload it and check its status.")
    for item in sorted(order.items, key=lambda i: i.product_id or 0):     # same order every time, so two cancels cannot deadlock
        if item.product_id:                                  # a deleted product has no stock to restore
            db.execute(update(Product).where(Product.id == item.product_id).values(stock=Product.stock + item.quantity))
    record(db, admin, "status", "Order #%d" % order.id, "%s to cancelled" % before)
    db.commit()
    db.expire_all()
    return out(load_order(db, order_id))