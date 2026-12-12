"""Admin categories: list, create, edit, delete, reorder. Admin role only."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..activity import record
from ..database import get_db
from ..models import Category, Product, User
from ..security import require_roles

router = APIRouter(prefix="/api/admin/categories", tags=["admin categories"], dependencies=[Depends(require_roles("admin"))])


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    description: str = Field(default="", max_length=1000)

    @field_validator("name", "description")
    @classmethod
    def strip(cls, v):
        return v.strip()


class Reorder(BaseModel):
    ids: list[int]


def out(c: Category, count: int) -> dict:
    return {"id": c.id, "name": c.name, "description": c.description, "position": c.position, "product_count": count}


def counts(db: Session) -> dict[int, int]:
    return dict(db.execute(select(Product.category_id, func.count()).group_by(Product.category_id)).all())


def same_name(db: Session, name: str, ignore_id: int | None = None):
    q = select(Category).where(func.lower(Category.name) == name.lower())
    found = db.scalar(q)
    if found and found.id != ignore_id:
        raise HTTPException(409, "A category with this name already exists.")


@router.get("")
def list_categories(db: Session = Depends(get_db)):
    n = counts(db)
    return [out(c, n.get(c.id, 0)) for c in db.scalars(select(Category).order_by(Category.position, Category.id))]


@router.post("", status_code=201)
def create(body: CategoryIn, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    same_name(db, body.name)
    last = db.scalar(select(func.max(Category.position))) or 0
    c = Category(name=body.name, description=body.description, position=last + 1)
    db.add(c)
    record(db, admin, "create", "Category: " + c.name)
    db.commit()
    return out(c, 0)


# "/reorder" is declared before "/{category_id}" so the word "reorder" is not read as an id
@router.patch("/reorder")
def reorder(body: Reorder, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    cats = {c.id: c for c in db.scalars(select(Category))}
    if sorted(body.ids) != sorted(cats):
        raise HTTPException(422, "The list of categories is out of date. Reload and try again.")
    for position, cid in enumerate(body.ids, start=1):
        cats[cid].position = position
    record(db, admin, "update", "Categories", "Changed the display order")
    db.commit()
    return {"message": "Order saved."}


@router.patch("/{category_id}")
def edit(category_id: int, body: CategoryIn, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    c = db.get(Category, category_id)
    if not c:
        raise HTTPException(404, "Category not found.")
    same_name(db, body.name, c.id)
    renamed = "Renamed from " + c.name if c.name != body.name else ""
    c.name, c.description = body.name, body.description
    record(db, admin, "update", "Category: " + c.name, renamed)
    db.commit()
    return out(c, counts(db).get(c.id, 0))


@router.delete("/{category_id}")
def delete(category_id: int, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    c = db.get(Category, category_id)
    if not c:
        raise HTTPException(404, "Category not found.")
    n = counts(db).get(c.id, 0)
    if n:
        raise HTTPException(409, "This category still has %d product%s. Move or delete them first." % (n, "" if n == 1 else "s"))
    record(db, admin, "delete", "Category: " + c.name)
    db.delete(c)
    db.commit()
    return {"message": "Category deleted."}