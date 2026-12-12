"""Customer account (signed-in customers only).
  GET    /api/account    { name, email, phone }  the details given when registering (the password is never sent)
  DELETE /api/account    { password }            deletes the signed-in customer's account after checking the password
                                        (cart, saved addresses and reviews go too; past orders are kept)
Details are shown on the Profile page and cannot be edited there, so there is no PATCH route."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, update
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Address, CartItem, Order, Review, User
from ..security import check_password, require_roles

router = APIRouter(prefix="/api/account", tags=["customer account"])
customer_only = require_roles("customer")


class DeleteAccount(BaseModel):
    password: str = Field(min_length=1, max_length=200)


@router.get("")
def get_account(user: User = Depends(customer_only)):
    return {"name": user.name, "email": user.email, "phone": user.phone}


@router.delete("")
def delete_account(body: DeleteAccount, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    # 400 (not 401) for a wrong password: a 401 would sign the person out in the browser
    if not check_password(body.password, user.password_hash):
        raise HTTPException(400, "Password is not correct.")
    db.execute(delete(CartItem).where(CartItem.user_id == user.id))     # the cart goes with the account
    db.execute(delete(Address).where(Address.user_id == user.id))
    db.execute(delete(Review).where(Review.user_id == user.id))
    # Past orders stay in the store records, just no longer linked to an account
    db.execute(update(Order).where(Order.user_id == user.id).values(user_id=None))
    db.delete(user)
    db.commit()
    return {"message": "Your account has been deleted."}