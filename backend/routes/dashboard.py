"""Admin dashboard (/api/admin/dashboard). Admin role only.
  GET /api/admin/dashboard  answers
    revenue        the total of every order that is not cancelled
    orders         how many orders were placed (cancelled ones included)
    customers      how many customer accounts exist
    products       how many products exist
    sales          [{ date, total }] one entry for each of the last 30 days (today last), cancelled orders left out
    low_stock      [{ product_id, name, stock }] active products with LOW_STOCK or fewer left, lowest first (up to 10)
    recent_orders  the 5 newest orders, in the same shape as /api/admin/orders
Dates use the same clock as the order dates in the orders list."""
from datetime import datetime, time, timedelta, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload
from ..database import get_db
from ..models import Order, Product, User
from ..security import require_roles
from .admin_orders import local_date, out as order_out
from .inventory import LOW_STOCK

router = APIRouter(prefix="/api/admin/dashboard", tags=["admin dashboard"], dependencies=[Depends(require_roles("admin"))])
CHART_DAYS = 30
RECENT_ORDERS = 5
LOW_STOCK_LIST = 10


def sales_by_day(db: Session) -> list[dict]:
    today = datetime.now().astimezone().date()
    first = today - timedelta(days=CHART_DAYS - 1)
    since = datetime.combine(first, time.min).astimezone(timezone.utc)          # midnight of the first day, as UTC
    totals = {(first + timedelta(days=i)).isoformat(): 0.0 for i in range(CHART_DAYS)}
    for created, total in db.execute(select(Order.created_at, Order.total).where(Order.status != "cancelled", Order.created_at >= since)):
        day = local_date(created)
        if day in totals:
            totals[day] += total
    return [{"date": d, "total": round(t, 2)} for d, t in totals.items()]


@router.get("")
def dashboard(db: Session = Depends(get_db)):
    revenue = db.scalar(select(func.coalesce(func.sum(Order.total), 0)).where(Order.status != "cancelled"))
    low = db.scalars(select(Product).where(Product.status == "active", Product.stock <= LOW_STOCK)
                     .order_by(Product.stock, Product.name, Product.id).limit(LOW_STOCK_LIST))
    recent = db.scalars(select(Order).options(selectinload(Order.items), selectinload(Order.requests))
                        .order_by(Order.id.desc()).limit(RECENT_ORDERS))
    return {
        "revenue": round(revenue, 2),
        "orders": db.scalar(select(func.count(Order.id))),
        "customers": db.scalar(select(func.count(User.id)).where(User.role == "customer")),
        "products": db.scalar(select(func.count(Product.id))),
        "sales": sales_by_day(db),
        "low_stock": [{"product_id": p.id, "name": p.name, "stock": p.stock} for p in low],
        "recent_orders": [order_out(o) for o in recent],
    }