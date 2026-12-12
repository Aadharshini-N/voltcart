"""Average rating and number of reviews per product (used by the shop and the reviews routes)."""
import math
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from .models import Review


def ratings_for(db: Session, product_ids: list[int]) -> dict[int, tuple[float, int]]:
    """{ product_id: (average, count) } in one query. Products with no reviews are left out.
    The average is rounded to 1 decimal, halves going up (4.25 shows as 4.3)."""
    if not product_ids:
        return {}
    rows = db.execute(select(Review.product_id, func.sum(Review.rating), func.count())
                      .where(Review.product_id.in_(product_ids)).group_by(Review.product_id))
    return {pid: (math.floor(int(total) * 10 / n + 0.5) / 10, n) for pid, total, n in rows}