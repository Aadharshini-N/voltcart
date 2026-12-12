"""Product reviews.
  GET  /api/products/{id}/reviews    public: { items: [Review], count, average, mine }
  POST /api/products/{id}/reviews    { rating: 1-5, comment }   signed-in customers only, one review per product
A Review is { id, author, rating, comment, date }. average is rounded to 1 decimal and is null with no reviews.
mine is true when the signed-in customer has already reviewed this product."""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from ..database import get_db
from ..models import Product, Review, User
from ..ratings import ratings_for
from ..security import bearer, current_user, require_roles
from .admin_orders import local_date

router = APIRouter(prefix="/api/products", tags=["reviews"])
customer_only = require_roles("customer")


class NewReview(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(min_length=1, max_length=1000)

    @field_validator("comment", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v


def visible_product(db: Session, product_id: int) -> Product:
    p = db.scalar(select(Product).where(Product.id == product_id, Product.status == "active"))
    if not p:
        raise HTTPException(404, "This product is not available.")
    return p


def review_list(db: Session, product_id: int, user: User | None) -> dict:
    """The newest 100 reviews. The count and average come from ALL reviews of the product."""
    rows = db.scalars(select(Review).options(joinedload(Review.user))
                      .where(Review.product_id == product_id).order_by(Review.id.desc()).limit(100)).all()
    average, count = ratings_for(db, [product_id]).get(product_id, (None, 0))
    mine = bool(user) and db.scalar(select(Review.id).where(Review.product_id == product_id, Review.user_id == user.id)) is not None
    return {"items": [{"id": r.id, "author": r.user.name, "rating": r.rating, "comment": r.comment, "date": local_date(r.created_at)}
                      for r in rows], "count": count, "average": average, "mine": mine}


@router.get("/{product_id}/reviews")
def get_reviews(product_id: int, cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)):
    visible_product(db, product_id)
    user = None
    if cred:                                    # signing in is optional here: a bad or old token just means "a visitor"
        try:
            user = current_user(cred, db)
        except HTTPException:
            pass
    return review_list(db, product_id, user)


@router.post("/{product_id}/reviews", status_code=201)
def add_review(product_id: int, body: NewReview, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    visible_product(db, product_id)
    db.add(Review(user_id=user.id, product_id=product_id, rating=body.rating, comment=body.comment))
    try:
        db.commit()
    except IntegrityError:                      # the unique rule: one review per customer and product
        db.rollback()
        raise HTTPException(409, "You have already reviewed this product.")
    return review_list(db, product_id, user)