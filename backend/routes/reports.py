"""Admin reports (/api/admin/reports). Admin role only.
  GET /api/admin/reports?start_date=&end_date=          the figures for those days (both included)
  GET /api/admin/reports/export?start_date=&end_date=   the same figures as a CSV file
The answer is
  revenue              total of the orders that are not cancelled
  orders               orders placed (cancelled ones included, as on the dashboard)
  new_customers        customer accounts created (deleted accounts are not counted)
  average_order_value  revenue divided by the orders that are not cancelled
  sales                [{ date, total }] one entry per day, cancelled orders left out
  top_products         [{ name, units }] the best sellers by units, cancelled orders left out"""
import csv
import io
from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Order, OrderItem, User
from ..security import require_roles
from .admin_orders import day_start, local_date

router = APIRouter(prefix="/api/admin/reports", tags=["admin reports"], dependencies=[Depends(require_roles("admin"))])
MAX_DAYS = 366
TOP_PRODUCTS = 10


def build(db: Session, start_date: str, end_date: str) -> dict:
    since = day_start(start_date.strip(), "start")
    until = day_start(end_date.strip(), "end") + timedelta(days=1)      # includes the whole end day
    first, last = date.fromisoformat(start_date.strip()), date.fromisoformat(end_date.strip())
    days = (last - first).days + 1
    if days < 1:
        raise HTTPException(400, "The end date must be on or after the start date.")
    if days > MAX_DAYS:
        raise HTTPException(400, "Choose a range of one year or less.")

    in_range = (Order.created_at >= since, Order.created_at < until)
    sold = (*in_range, Order.status != "cancelled")

    sales = {(first + timedelta(days=i)).isoformat(): 0.0 for i in range(days)}
    revenue, sold_count = 0.0, 0
    for created, total in db.execute(select(Order.created_at, Order.total).where(*sold)):
        revenue += total
        sold_count += 1
        day = local_date(created)
        if day in sales:
            sales[day] += total

    # Add up units per product. A deleted product has no id any more, so it is grouped by its name
    units, names = {}, {}
    lines = select(OrderItem.product_id, OrderItem.name, OrderItem.quantity).join(Order, Order.id == OrderItem.order_id)
    for product_id, name, quantity in db.execute(lines.where(*sold).order_by(OrderItem.id)):
        key = product_id or name
        units[key] = units.get(key, 0) + quantity
        names[key] = name                                        # the newest name wins
    top = sorted(units, key=lambda k: (-units[k], names[k].lower()))[:TOP_PRODUCTS]

    return {
        "revenue": round(revenue, 2),
        "orders": db.scalar(select(func.count(Order.id)).where(*in_range)),
        "new_customers": db.scalar(select(func.count(User.id)).where(User.role == "customer",
                                                                     User.created_at >= since, User.created_at < until)),
        "average_order_value": round(revenue / sold_count, 2) if sold_count else 0,
        "sales": [{"date": d, "total": round(t, 2)} for d, t in sales.items()],
        "top_products": [{"name": names[k], "units": units[k]} for k in top],
    }


def safe_cell(text: str) -> str:
    """Spreadsheets run cells that start like a formula, so put a quote in front of those."""
    return "'" + text if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


@router.get("")
def report(start_date: str = "", end_date: str = "", db: Session = Depends(get_db)):
    return build(db, start_date, end_date)


@router.get("/export")
def export(start_date: str = "", end_date: str = "", db: Session = Depends(get_db)):
    data = build(db, start_date, end_date)
    start, end = data["sales"][0]["date"], data["sales"][-1]["date"]
    out = io.StringIO()
    w = csv.writer(out)
    w.writerows([["VoltCart report"], ["From", start], ["To", end], [],
                 ["Summary"], ["Revenue", "%.2f" % data["revenue"]], ["Orders", data["orders"]],
                 ["New customers", data["new_customers"]], ["Average order value", "%.2f" % data["average_order_value"]], [],
                 ["Date", "Sales"]])
    w.writerows([[d["date"], "%.2f" % d["total"]] for d in data["sales"]])
    w.writerows([[], ["Top products", "Units sold"]])
    w.writerows([[safe_cell(p["name"]), p["units"]] for p in data["top_products"]])
    # The first character (BOM) tells Excel the file is UTF-8
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="voltcart-report-%s-to-%s.csv"' % (start, end)})