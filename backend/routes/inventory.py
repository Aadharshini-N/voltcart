"""Admin inventory (/api/admin/inventory). Admin role only.
  GET   /api/admin/inventory?q=&level=     products by stock, lowest first, up to 200, answers { items: [row], total }
  PATCH /api/admin/inventory/{product_id}  { stock }  sets the stock to a new whole number (0 or more)
A row is { product_id, name, category, stock, level }.
level is "out" (0 left), "low" (1 to LOW_STOCK left) or "ok" (more than LOW_STOCK). The ?level filter accepts the same words."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload
from ..activity import record
from ..database import get_db
from ..models import Product, User
from ..security import require_roles

router = APIRouter(prefix="/api/admin/inventory", tags=["admin inventory"], dependencies=[Depends(require_roles("admin"))])
LOW_STOCK = 5          # a product with this many or fewer left (but not 0) counts as low stock. Change it here.
LEVELS = ("ok", "low", "out")


class StockChange(BaseModel):
    stock: int = Field(strict=True, ge=0, le=1_000_000)     # same limit as the product form


def level_of(stock: int) -> str:
    return "out" if stock <= 0 else "low" if stock <= LOW_STOCK else "ok"


def row(p: Product) -> dict:
    return {"product_id": p.id, "name": p.name, "category": p.category_ref.name, "stock": p.stock, "level": level_of(p.stock)}


def like(text: str) -> str:
    """A LIKE pattern for 'contains text' that treats % and _ as ordinary letters."""
    return "%" + text.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


@router.get("")
def list_inventory(q: str = "", level: str = "", limit: int = Query(200, ge=1, le=200), db: Session = Depends(get_db)):
    stmt = select(Product).options(joinedload(Product.category_ref))
    if q.strip():
        stmt = stmt.where(func.lower(Product.name).like(like(q.strip()), escape="\\"))
    if level:
        if level not in LEVELS:
            raise HTTPException(400, "Choose a valid stock level.")
        stmt = stmt.where({"out": Product.stock <= 0,
                           "low": (Product.stock > 0) & (Product.stock <= LOW_STOCK),
                           "ok": Product.stock > LOW_STOCK}[level])
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    items = db.scalars(stmt.order_by(Product.stock, Product.name, Product.id).limit(limit)).unique().all()
    return {"items": [row(p) for p in items], "total": total}


@router.patch("/{product_id}")
def update_stock(product_id: int, body: StockChange, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    before = db.get(Product, product_id)
    note = "Stock %d to %d" % (before.stock, body.stock) if before else ""
    changed = db.execute(update(Product).where(Product.id == product_id).values(stock=body.stock))
    if changed.rowcount != 1:
        raise HTTPException(404, "This product was not found. It may have been deleted.")
    record(db, admin, "update", "Product: " + before.name, note)
    db.commit()
    p = db.scalar(select(Product).options(joinedload(Product.category_ref)).where(Product.id == product_id))
    return row(p)