"""Customer orders (signed-in customers only). Each customer sees and changes only their own.
  GET  /api/orders?status=&order_id=     newest first
  GET  /api/orders/{id}
  POST /api/orders/{id}/cancel           { reason, comment? }   pending, confirmed or packed; puts the stock back
  POST /api/orders/{id}/return           { reason, comment }    delivered only, one request per order
Each order is the usual Order shape plus return_requested: true or false."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload
from ..database import get_db
from ..models import Order, OrderRequest, Product, User
from ..security import require_roles
from .checkout import order_out

router = APIRouter(prefix="/api/orders", tags=["customer orders"])
customer_only = require_roles("customer")
CAN_CANCEL = ("pending", "confirmed", "packed")
# The same values as the options in the two popups
CANCEL_REASONS = ("changed_mind", "ordered_by_mistake", "found_elsewhere", "other")
RETURN_REASONS = ("damaged", "wrong_item", "not_as_described", "other")


class Request(BaseModel):
    reason: str = Field(max_length=40)
    comment: str = Field(default="", max_length=500)

    @field_validator("comment", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v


def out(o: Order) -> dict:
    return {**order_out(o), "return_requested": any(r.kind == "return" for r in o.requests)}


def own_orders(user: User):
    """A query for this customer's orders only. Every route below starts from it."""
    return select(Order).options(selectinload(Order.items), selectinload(Order.requests)).where(Order.user_id == user.id)


def own_order(db: Session, user: User, order_id: int) -> Order:
    order = db.scalar(own_orders(user).where(Order.id == order_id))
    if not order:                    # someone else's order looks the same as a missing one
        raise HTTPException(404, "This order was not found.")
    return order


@router.get("")
def list_orders(status: str = "", order_id: str = "", user: User = Depends(customer_only), db: Session = Depends(get_db)):
    query = own_orders(user)
    if status:
        query = query.where(Order.status == status)
    wanted = order_id.strip().lstrip("#")
    if wanted:
        if not (wanted.isdecimal() and len(wanted) <= 9):    # order ids are plain numbers
            return []
        query = query.where(Order.id == int(wanted))
    return [out(o) for o in db.scalars(query.order_by(Order.id.desc()).limit(200))]


@router.get("/{order_id}")
def get_order(order_id: int, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    return out(own_order(db, user, order_id))


@router.post("/{order_id}/cancel")
def cancel(order_id: int, body: Request, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    if body.reason not in CANCEL_REASONS:
        raise HTTPException(400, "Choose a reason.")
    order = own_order(db, user, order_id)
    # Check and change the status in one statement, so the stock can never be put back twice
    changed = db.execute(update(Order).where(Order.id == order.id, Order.status.in_(CAN_CANCEL)).values(status="cancelled"))
    if changed.rowcount != 1:
        raise HTTPException(409, "This order can no longer be cancelled.")
    for item in sorted(order.items, key=lambda i: i.product_id or 0):
        if item.product_id:                                  # a deleted product has no stock to restore
            db.execute(update(Product).where(Product.id == item.product_id).values(stock=Product.stock + item.quantity))
    db.add(OrderRequest(order_id=order.id, kind="cancel", reason=body.reason, comment=body.comment))
    db.commit()
    db.expire_all()
    return out(own_order(db, user, order_id))


@router.post("/{order_id}/return")
def request_return(order_id: int, body: Request, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    if body.reason not in RETURN_REASONS:
        raise HTTPException(400, "Choose a reason.")
    if not body.comment:
        raise HTTPException(400, "Add a few details.")
    order = own_order(db, user, order_id)
    if order.status != "delivered":
        raise HTTPException(409, "Only delivered orders can be returned.")
    db.add(OrderRequest(order_id=order.id, kind="return", reason=body.reason, comment=body.comment))
    try:
        db.commit()
    except IntegrityError:                                   # the unique rule: one return request per order
        db.rollback()
        raise HTTPException(409, "You have already asked to return this order.")
    db.expire_all()
    return out(own_order(db, user, order_id))