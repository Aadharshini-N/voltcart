"""Admin products: list with filters, get one, create, edit, delete, bulk delete, image upload. Admin role only.
Create and edit take multipart/form-data (the admin form sends it): text fields plus the image files.
  image_order  JSON list that gives the final image order. Each item is either the url of a picture the product
               already has, or the word "new" (the next uploaded file, in the order they were sent).
  specs        JSON list of { name, value }."""
import json
import math
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import or_, select, func
from sqlalchemy.orm import Session, joinedload
from ..activity import record
from ..database import get_db
from ..models import Category, Product, User
from ..security import require_roles
from ..uploads import MAX_IMAGES, delete_image, save_image

router = APIRouter(prefix="/api/admin/products", tags=["admin products"], dependencies=[Depends(require_roles("admin"))])


class BulkIds(BaseModel):
    ids: list[int]


def out(p: Product) -> dict:
    return {"id": p.id, "name": p.name, "description": p.description, "category": p.category_id, "category_name": p.category_ref.name,
            "price": p.price, "stock": p.stock, "status": p.status, "images": p.images or [], "specs": p.specs or []}


class ProductForm:
    """Reads and checks the form fields. Raises 422 with a plain message when something is wrong."""
    def __init__(self, name: str = Form(...), description: str = Form(""), category: int = Form(...), price: float = Form(...),
                 stock: int = Form(...), status: str = Form(...), specs: str = Form("[]"), image_order: str = Form("[]"),
                 images: list[UploadFile] = File(default=[])):
        self.name, self.description = name.strip(), description.strip()
        if not 2 <= len(self.name) <= 120:
            raise HTTPException(422, "The name must be 2 to 120 characters.")
        if len(self.description) > 5000:
            raise HTTPException(422, "The description is too long (5000 characters at most).")
        if not math.isfinite(price) or not 0 < price <= 10_000_000:
            raise HTTPException(422, "The price must be above 0.")
        if not 0 <= stock <= 1_000_000:
            raise HTTPException(422, "The stock must be a whole number, 0 or more.")
        if status not in ("active", "inactive"):
            raise HTTPException(422, "Choose a status.")
        self.category, self.price, self.stock, self.status = category, round(price, 2), stock, status
        self.specs = self._specs(specs)
        self.order = self._json_list(image_order, "image_order")
        self.files = [f for f in images if f.filename]

    @staticmethod
    def _json_list(text: str, field: str) -> list:
        try:
            value = json.loads(text or "[]")
        except ValueError:
            value = None
        if not isinstance(value, list):
            raise HTTPException(422, "The %s field is not valid." % field)
        return value

    def _specs(self, text: str) -> list:
        rows = []
        for r in self._json_list(text, "specs"):
            if not isinstance(r, dict):
                raise HTTPException(422, "The specs field is not valid.")
            n, v = str(r.get("name", "")).strip(), str(r.get("value", "")).strip()
            if n or v:
                if not n or not v:
                    raise HTTPException(422, "Each specification needs a name and a value.")
                if len(n) > 80 or len(v) > 200:
                    raise HTTPException(422, "A specification is too long.")
                rows.append({"name": n, "value": v})
        if len(rows) > 30:
            raise HTTPException(422, "Use 30 specifications or fewer.")
        return rows


def apply_form(db: Session, p: Product, f: ProductForm):
    """Copies the form into the product and settles the images. Returns images to delete once the save succeeded."""
    if not db.get(Category, f.category):
        raise HTTPException(422, "Choose a category.")
    existing = list(p.images or [])
    order = f.order
    if len(order) > MAX_IMAGES:
        raise HTTPException(422, "You can add up to %d images." % MAX_IMAGES)
    if order.count("new") != len(f.files):
        raise HTTPException(422, "The images do not match the image order.")
    kept = [u for u in order if u != "new"]
    if len(set(kept)) != len(kept) or any(u not in existing for u in kept):
        raise HTTPException(422, "The image list is out of date. Reload and try again.")
    saved, final = [], []
    try:
        queue = iter(f.files)
        for token in order:
            if token == "new":
                url = save_image(next(queue))
                saved.append(url)
                final.append(url)
            else:
                final.append(token)
    except HTTPException:
        for u in saved:
            delete_image(u)          # do not leave half-saved files behind
        raise
    p.name, p.description, p.category_id, p.price, p.stock, p.status = f.name, f.description, f.category, f.price, f.stock, f.status
    p.specs, p.images = f.specs, final
    return [u for u in existing if u not in final], saved


def load(db: Session, product_id: int) -> Product:
    p = db.scalar(select(Product).options(joinedload(Product.category_ref)).where(Product.id == product_id))
    if not p:
        raise HTTPException(404, "Product not found.")
    return p


@router.get("")
def list_products(q: str = "", category: int | None = None, status: str = "", limit: int = Query(200, ge=1, le=200),
                  db: Session = Depends(get_db)):
    stmt = select(Product).options(joinedload(Product.category_ref))
    q = q.strip()
    if q:
        like = "%" + q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        stmt = stmt.where(or_(func.lower(Product.name).like(like, escape="\\"), func.lower(Product.description).like(like, escape="\\")))
    if category:
        stmt = stmt.where(Product.category_id == category)
    if status in ("active", "inactive"):
        stmt = stmt.where(Product.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    items = db.scalars(stmt.order_by(Product.id.desc()).limit(limit)).unique().all()
    return {"items": [out(p) for p in items], "total": total}


@router.post("/bulk-delete")
def bulk_delete(body: BulkIds, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    products = db.scalars(select(Product).where(Product.id.in_(body.ids))).all()
    urls = [u for p in products for u in (p.images or [])]
    for p in products:
        record(db, admin, "delete", "Product: " + p.name, "Bulk delete")
        db.delete(p)
    db.commit()
    for u in urls:
        delete_image(u)
    return {"message": "%d product%s deleted." % (len(products), "" if len(products) == 1 else "s"), "deleted": len(products)}


@router.get("/{product_id}")
def get_product(product_id: int, db: Session = Depends(get_db)):
    return out(load(db, product_id))


@router.post("", status_code=201)
def create(f: ProductForm = Depends(), admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    p = Product(name=f.name, category_id=f.category, price=f.price)
    _, saved = apply_form(db, p, f)
    try:
        db.add(p)
        record(db, admin, "create", "Product: " + p.name)
        db.commit()
    except Exception:
        db.rollback()
        for u in saved:
            delete_image(u)
        raise
    return out(load(db, p.id))


@router.patch("/{product_id}")
def edit(product_id: int, f: ProductForm = Depends(), admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    p = load(db, product_id)
    old_price, old_stock, old_status = p.price, p.stock, p.status
    removed, saved = apply_form(db, p, f)
    changes = []
    if p.price != old_price:
        changes.append("Price %.2f to %.2f" % (old_price, p.price))
    if p.stock != old_stock:
        changes.append("Stock %d to %d" % (old_stock, p.stock))
    record(db, admin, "update", "Product: " + p.name, ", ".join(changes))
    if p.status != old_status:
        record(db, admin, "status", "Product: " + p.name, "%s to %s" % (old_status, p.status))
    try:
        db.commit()
    except Exception:
        db.rollback()
        for u in saved:
            delete_image(u)
        raise
    for u in removed:
        delete_image(u)
    return out(load(db, p.id))


@router.delete("/{product_id}")
def delete(product_id: int, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    p = load(db, product_id)
    urls = list(p.images or [])
    record(db, admin, "delete", "Product: " + p.name)
    db.delete(p)
    db.commit()
    for u in urls:
        delete_image(u)
    return {"message": "Product deleted."}