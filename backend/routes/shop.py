"""Public shop API for the customer site (no login needed).
  GET /api/categories          categories in shop order, with the number of ACTIVE products in each
  GET /api/products            active products with search, filters, sort and pages (12 per page)
  GET /api/products/{id}       one active product (404 when it is missing or inactive)
Only active products are ever shown here. The admin routes (/api/admin/...) still see everything."""
import math
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload
from ..database import get_db
from ..models import Category, Product
from ..ratings import ratings_for

router = APIRouter(prefix="/api", tags=["shop"])
PAGE_SIZE = 12
SORTS = {
    "price_asc": (Product.price.asc(), Product.id.desc()),
    "price_desc": (Product.price.desc(), Product.id.desc()),
    "newest": (Product.id.desc(),),
    "": (Product.id.desc(),),                      # default: newest first
}


def out(p: Product, ratings: dict) -> dict:
    """Customer product shape. status is "in" or "out" (stock), not the admin active/inactive status."""
    average, count = ratings.get(p.id, (None, 0))
    return {"id": p.id, "name": p.name, "description": p.description, "price": p.price, "stock": p.stock,
            "status": "in" if p.stock > 0 else "out", "category": p.category_id, "category_name": p.category_ref.name,
            "images": p.images or [], "specs": p.specs or [], "rating": average, "review_count": count}


@router.get("/categories")
def list_categories(db: Session = Depends(get_db)):
    counts = dict(db.execute(select(Product.category_id, func.count())
                             .where(Product.status == "active").group_by(Product.category_id)).all())
    cats = db.scalars(select(Category).order_by(Category.position, Category.id))
    return [{"id": c.id, "name": c.name, "product_count": counts.get(c.id, 0)} for c in cats]


@router.get("/products")
def list_products(q: str = Query("", max_length=100), category: int | None = None,
                  price_min: float | None = Query(None, ge=0), price_max: float | None = Query(None, ge=0),
                  stock: str = "", sort: str = "", page: int = Query(1, ge=1, le=10_000),
                  db: Session = Depends(get_db)):
    stmt = select(Product).options(joinedload(Product.category_ref)).where(Product.status == "active")
    q = q.strip()
    if q:
        # Escape % and _ so they are searched as plain characters
        like = "%" + q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        stmt = stmt.where(or_(func.lower(Product.name).like(like, escape="\\"),
                              func.lower(Product.description).like(like, escape="\\")))
    if category:
        stmt = stmt.where(Product.category_id == category)
    if price_min is not None:
        stmt = stmt.where(Product.price >= price_min)
    if price_max is not None:
        stmt = stmt.where(Product.price <= price_max)
    if stock == "in":
        stmt = stmt.where(Product.stock > 0)
    elif stock == "out":
        stmt = stmt.where(Product.stock <= 0)

    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    pages = max(1, math.ceil(total / PAGE_SIZE))
    page = min(page, pages)                        # a page past the end shows the last page
    items = db.scalars(stmt.order_by(*SORTS.get(sort, SORTS[""])).offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)).unique().all()
    found = ratings_for(db, [p.id for p in items])
    return {"items": [out(p, found) for p in items], "total": total, "page": page, "pages": pages}


@router.get("/products/{product_id}")
def get_product(product_id: int, db: Session = Depends(get_db)):
    p = db.scalar(select(Product).options(joinedload(Product.category_ref))
                  .where(Product.id == product_id, Product.status == "active"))
    if not p:
        raise HTTPException(404, "This product is not available.")
    return out(p, ratings_for(db, [p.id]))