"""Checkout (signed-in customers only). Cash on delivery only for now.
  GET  /api/checkout     the cart (same shape as GET /api/cart) plus delivery: { fee, free_shipping_min }
  POST /api/checkout     { name, phone, address, city, state, pincode, payment_method: "cod", expected_total? }  ->  Order
Placing an order is one transaction: it either does all of this or nothing:
  take the items out of the cart (saved-for-later stays), reduce stock, save the order with the names and prices of now.
expected_total is the total the customer was shown. It is only compared, never used as the price."""
from datetime import timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, joinedload
from ..database import get_db
from ..models import CartItem, Order, OrderItem, Product, StoreSettings, User
from ..security import require_roles
from ..totals import calc_totals, money
from .addresses import FIELDS, AddressIn
from .cart import cart_out, item_status

router = APIRouter(prefix="/api/checkout", tags=["checkout"])
customer_only = require_roles("customer")
CHANGED = "Your cart changed while ordering. Please check it and try again."


class PlaceOrder(AddressIn):
    payment_method: str = ""
    expected_total: float | None = None


def order_out(o: Order) -> dict:
    """The Order shape used by the frontend (see README, "Data shapes")."""
    created = o.created_at if o.created_at.tzinfo else o.created_at.replace(tzinfo=timezone.utc)
    return {
        "id": o.id, "status": o.status,
        "date": created.astimezone().date().isoformat(),           # the date on the store computer's clock
        "customer": {"id": o.user_id, "name": o.customer_name, "email": o.customer_email, "phone": o.customer_phone},
        "address": {f: getattr(o, f) for f in FIELDS},
        "items": [{"product_id": i.product_id, "name": i.name, "quantity": i.quantity, "price": i.price} for i in o.items],
        "subtotal": o.subtotal, "shipping": o.shipping, "tax": o.tax, "total": o.total,
        "payment_method": o.payment_method,
    }


@router.get("")
def summary(user: User = Depends(customer_only), db: Session = Depends(get_db)):
    data = cart_out(db, user)
    store = db.get(StoreSettings, 1)
    data["delivery"] = {"fee": money(store.shipping_fee), "free_shipping_min": store.free_shipping_min}
    return data


@router.post("")
def place(body: PlaceOrder, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    if body.payment_method != "cod":
        raise HTTPException(400, "Only cash on delivery is available right now.")
    rows = db.scalars(select(CartItem).options(joinedload(CartItem.product))
                      .where(CartItem.user_id == user.id, CartItem.saved == False)      # noqa: E712
                      .order_by(CartItem.product_id)).all()
    # Out of stock and unavailable items are not in the total, so they stay in the cart
    buy = [(r.id, r.quantity, r.product) for r in rows if item_status(r.product) == "in"]
    if not buy:
        raise HTTPException(409, "There is nothing in your cart that can be ordered.")

    # Any error below leaves without a commit, so the database undoes everything.
    items, subtotal = [], 0.0
    for row_id, quantity, product in buy:
        # Remove the cart row first: if the same order is sent twice, the second one finds nothing and stops
        removed = db.execute(delete(CartItem).where(CartItem.id == row_id, CartItem.quantity == quantity,
                                                    CartItem.saved == False))      # noqa: E712
        if removed.rowcount != 1:
            raise HTTPException(409, CHANGED)
        # Check and reduce the stock in one statement, so two buyers cannot both get the last one
        taken = db.execute(update(Product).where(Product.id == product.id, Product.status == "active",
                                                 Product.stock >= quantity).values(stock=Product.stock - quantity))
        db.refresh(product)
        if taken.rowcount != 1:
            if product.status != "active":
                raise HTTPException(409, "%s is not available right now." % product.name)
            raise HTTPException(409, "Only %d of %s left in stock." % (max(product.stock, 0), product.name))
        price = money(product.price)
        subtotal += price * quantity
        items.append(OrderItem(product_id=product.id, name=product.name, price=price, quantity=quantity))

    totals = calc_totals(subtotal)
    if body.expected_total is not None and abs(body.expected_total - totals["total"]) > 0.005:
        raise HTTPException(409, "A price, charge or stock level changed. Please check your order and try again.")

    order = Order(user_id=user.id, payment_method="cod", customer_name=user.name, customer_email=user.email,
                  customer_phone=user.phone, items=items, **{f: getattr(body, f) for f in FIELDS}, **totals)
    db.add(order)
    db.commit()
    return order_out(order)