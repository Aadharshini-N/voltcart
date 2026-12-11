"""Store totals, worked out on the server only.
  calc_totals(subtotal) -> { subtotal, shipping, tax, total }   every number rounded to 2 decimals
Rules (from the store settings):
  - Tax is a percentage of the subtotal (tax_rate 18 means 18 %).
  - Shipping is 0 when the subtotal reaches free_shipping_min. An empty free_shipping_min means no free-shipping limit.
  - An empty cart (subtotal 0) pays no shipping.
  - An empty tax or fee box counts as 0.
"""
from decimal import Decimal, ROUND_HALF_UP
from .database import SessionLocal
from .models import StoreSettings


def money(value) -> float:
    """Round to 2 decimals, halves up (2.675 becomes 2.68). None counts as 0."""
    return float(Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def calc_totals(subtotal: float) -> dict:
    # Read the one settings row in its own short session, so the function only needs the subtotal
    with SessionLocal() as db:
        store = db.get(StoreSettings, 1)
    tax_rate = (store.tax_rate if store else None) or 0
    fee = (store.shipping_fee if store else None) or 0
    free_from = store.free_shipping_min if store else None

    sub = money(subtotal)
    if sub <= 0:
        shipping = 0                                    # nothing in the cart, nothing to ship
    elif free_from is not None and sub >= free_from:
        shipping = 0                                    # free shipping
    else:
        shipping = fee

    shipping = money(shipping)
    tax = money(sub * tax_rate / 100)
    total = money(sub + shipping + tax)
    return {"subtotal": sub, "shipping": shipping, "tax": tax, "total": total}