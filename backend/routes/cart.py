"""Customer cart (signed-in customers only).
  GET    /api/cart                    the whole cart
  POST   /api/cart                    { product_id, quantity }   add, or increase if it is already in the cart
  PATCH  /api/cart/{product_id}       { quantity?, saved? }      change quantity, or move to / from "saved for later"
  DELETE /api/cart/{product_id}       remove it
Every call answers with the whole cart, so the page can redraw from one reply:
  { items: [{ product_id, name, price, image, quantity, stock, status, saved }], count, subtotal, shipping, tax, total }
status is "in" (can be bought), "out" (no stock) or "unavailable" (the product was set to inactive).
count and the totals only include items that are in the cart (not saved) and can be bought.
subtotal, shipping, tax and total come from calc_totals() (store settings), all worked out on the server.
Prices are always read from the products table, never from the browser."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload
from ..database import get_db
from ..models import CartItem, Product, User
from ..security import require_roles
from ..totals import calc_totals

router = APIRouter(prefix="/api/cart", tags=["customer cart"])
customer_only = require_roles("customer")
MAX_ROWS = 50            # different products in one cart (cart + saved for later)
MAX_QTY = 99             # most of one product in one order


class AddItem(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1, le=MAX_QTY)


class ChangeItem(BaseModel):
    quantity: int | None = Field(default=None, ge=1, le=MAX_QTY)
    saved: bool | None = None


def item_status(p: Product) -> str:
    if p.status != "active":
        return "unavailable"
    return "in" if p.stock > 0 else "out"


def cart_out(db: Session, user: User) -> dict:
    rows = db.scalars(select(CartItem).options(joinedload(CartItem.product))
                      .where(CartItem.user_id == user.id).order_by(CartItem.id.desc())).all()
    items, count, subtotal, changed = [], 0, 0.0, False
    for r in rows:
        p, status = r.product, item_status(r.product)
        # Stock went down since the item was added: lower the quantity to what is left
        if status == "in" and r.quantity > p.stock:
            r.quantity, changed = p.stock, True
        if status == "in" and not r.saved:
            count += r.quantity
            subtotal += p.price * r.quantity
        items.append({"product_id": p.id, "name": p.name, "price": p.price, "image": (p.images or [None])[0],
                      "quantity": r.quantity, "stock": max(p.stock, 0), "status": status, "saved": r.saved})
    if changed:
        db.commit()
    return {"items": items, "count": count, **calc_totals(subtotal)}


def find_row(db: Session, user: User, product_id: int) -> CartItem:
    row = db.scalar(select(CartItem).options(joinedload(CartItem.product))
                    .where(CartItem.user_id == user.id, CartItem.product_id == product_id))
    if not row:
        raise HTTPException(404, "This item is not in your cart.")
    return row


def check_quantity(p: Product, quantity: int):
    if item_status(p) == "unavailable":
        raise HTTPException(409, "%s is not available right now." % p.name)
    if p.stock <= 0:
        raise HTTPException(409, "%s is out of stock." % p.name)
    if quantity > p.stock:
        raise HTTPException(409, "Only %d of %s left in stock." % (p.stock, p.name))


@router.get("")
def get_cart(user: User = Depends(customer_only), db: Session = Depends(get_db)):
    return cart_out(db, user)


@router.post("")
def add(body: AddItem, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    p = db.get(Product, body.product_id)
    if not p:
        raise HTTPException(404, "This product is not available.")
    row = db.scalar(select(CartItem).where(CartItem.user_id == user.id, CartItem.product_id == p.id))
    if row:
        # Already there: add to the quantity (capped at the stock), and bring it back from "saved for later"
        new_qty = (0 if row.saved else row.quantity) + body.quantity
        check_quantity(p, min(new_qty, MAX_QTY))
        row.quantity, row.saved = min(new_qty, MAX_QTY), False
    else:
        check_quantity(p, body.quantity)
        if len(db.scalars(select(CartItem.id).where(CartItem.user_id == user.id)).all()) >= MAX_ROWS:
            raise HTTPException(409, "Your cart is full. Remove something first.")
        db.add(CartItem(user_id=user.id, product_id=p.id, quantity=body.quantity))
    db.commit()
    return cart_out(db, user)


@router.patch("/{product_id}")
def change(product_id: int, body: ChangeItem, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    row = find_row(db, user, product_id)
    if body.quantity is not None:
        check_quantity(row.product, body.quantity)
        row.quantity = body.quantity
    if body.saved is not None:
        # Moving back into the cart needs stock; saving for later always works
        if not body.saved and row.saved:
            check_quantity(row.product, min(row.quantity, max(row.product.stock, 1)))
            row.quantity = min(row.quantity, row.product.stock)
        row.saved = body.saved
    db.commit()
    return cart_out(db, user)


@router.delete("/{product_id}")
def remove(product_id: int, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    db.delete(find_row(db, user, product_id))
    db.commit()
    return cart_out(db, user)