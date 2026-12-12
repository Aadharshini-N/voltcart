"""Saved delivery addresses (signed-in customers only). Each customer sees and changes only their own.
  GET    /api/addresses          [ { id, name, phone, address, city, state, pincode } ]
  POST   /api/addresses          add        { name, phone, address, city, state, pincode }
  PATCH  /api/addresses/{id}     change     (same fields)
  DELETE /api/addresses/{id}     remove"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..database import get_db
from ..models import Address, User
from ..security import require_roles
from .settings import PHONE, PINCODE

router = APIRouter(prefix="/api/addresses", tags=["customer addresses"])
customer_only = require_roles("customer")
MAX_ADDRESSES = 10
FIELDS = ("name", "phone", "address", "city", "state", "pincode")


class AddressIn(BaseModel):
    """The address fields. Also used by checkout."""
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(max_length=20)
    address: str = Field(min_length=2, max_length=300)
    city: str = Field(min_length=2, max_length=80)
    state: str = Field(min_length=2, max_length=80)
    pincode: str = Field(max_length=6)

    @field_validator(*FIELDS, mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v):
        if not PHONE.match(v):
            raise ValueError("Enter a valid phone number (7 to 15 digits).")
        return v

    @field_validator("pincode")
    @classmethod
    def pincode_ok(cls, v):
        if not PINCODE.match(v):
            raise ValueError("Enter a 6-digit pincode.")
        return v


def out(a: Address) -> dict:
    return {"id": a.id, **{f: getattr(a, f) for f in FIELDS}}


def own_address(db: Session, user: User, address_id: int) -> Address:
    row = db.scalar(select(Address).where(Address.id == address_id, Address.user_id == user.id))
    if not row:                      # someone else's address looks the same as a missing one
        raise HTTPException(404, "This address was not found.")
    return row


@router.get("")
def list_addresses(user: User = Depends(customer_only), db: Session = Depends(get_db)):
    return [out(a) for a in db.scalars(select(Address).where(Address.user_id == user.id).order_by(Address.id.desc()))]


@router.post("")
def add(body: AddressIn, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    if db.scalar(select(func.count(Address.id)).where(Address.user_id == user.id)) >= MAX_ADDRESSES:
        raise HTTPException(409, "You can save up to %d addresses. Delete one first." % MAX_ADDRESSES)
    row = Address(user_id=user.id, **body.model_dump())
    db.add(row)
    db.commit()
    return out(row)


@router.patch("/{address_id}")
def change(address_id: int, body: AddressIn, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    row = own_address(db, user, address_id)
    for field, value in body.model_dump().items():
        setattr(row, field, value)
    db.commit()
    return out(row)


@router.delete("/{address_id}")
def remove(address_id: int, user: User = Depends(customer_only), db: Session = Depends(get_db)):
    db.delete(own_address(db, user, address_id))
    db.commit()
    return {"message": "Address deleted."}