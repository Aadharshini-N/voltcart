"""Store settings for admins (/api/admin/settings). Admin role only.
  GET    /api/admin/settings            the store profile, tax and shipping
  PATCH  /api/admin/settings/profile    name, email, phone, address, city, state, pincode, description
  PATCH  /api/admin/settings/tax        tax_rate (0 to 100), shipping_fee (0 or more), free_shipping_min (0 or more)
  POST   /api/admin/settings/password   { current_password, password, confirm_password } for the signed-in admin
An empty tax, fee or free-shipping box is sent as null and stored as empty."""
import re
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy.orm import Session
from ..activity import record
from ..database import get_db
from ..models import StoreSettings, User
from ..security import check_password, hash_password, require_roles
from ..totals import money

router = APIRouter(prefix="/api/admin/settings", tags=["admin settings"], dependencies=[Depends(require_roles("admin"))])
PHONE = re.compile(r"^[0-9+\-\s]{7,15}$")
PINCODE = re.compile(r"^[0-9]{6}$")


class Profile(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(max_length=20)
    address: str = Field(min_length=2, max_length=300)
    city: str = Field(min_length=2, max_length=80)
    state: str = Field(min_length=2, max_length=80)
    pincode: str = Field(max_length=6)
    description: str = Field(default="", max_length=1000)

    @field_validator("name", "phone", "address", "city", "state", "pincode", "description", mode="before")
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


class Tax(BaseModel):
    tax_rate: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)
    shipping_fee: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    free_shipping_min: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=72)
    confirm_password: str

    @field_validator("confirm_password")
    @classmethod
    def same(cls, v, info):
        if v != info.data.get("password"):
            raise ValueError("Passwords do not match.")
        return v


def get_row(db: Session) -> StoreSettings:
    row = db.get(StoreSettings, 1)
    if not row:                                  # init_db creates it on start; this is only a safety net
        row = StoreSettings(id=1)
        db.add(row)
        db.commit()
    return row


def out(s: StoreSettings) -> dict:
    return {"name": s.name, "email": s.email, "phone": s.phone, "address": s.address, "city": s.city,
            "state": s.state, "pincode": s.pincode, "description": s.description,
            "tax_rate": s.tax_rate, "shipping_fee": s.shipping_fee, "free_shipping_min": s.free_shipping_min}


@router.get("")
def get_settings(db: Session = Depends(get_db)):
    return out(get_row(db))


@router.patch("/profile")
def save_profile(body: Profile, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    s = get_row(db)
    s.name, s.email, s.phone = body.name, body.email.lower(), body.phone
    s.address, s.city, s.state, s.pincode = body.address, body.city, body.state, body.pincode
    s.description = body.description
    record(db, admin, "update", "Settings: store profile")
    db.commit()
    return out(s)


@router.patch("/tax")
def save_tax(body: Tax, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    s = get_row(db)
    s.tax_rate = body.tax_rate
    s.shipping_fee = None if body.shipping_fee is None else money(body.shipping_fee)
    s.free_shipping_min = None if body.free_shipping_min is None else money(body.free_shipping_min)
    shown = ["not set" if v is None else "%g" % v for v in (s.tax_rate, s.shipping_fee, s.free_shipping_min)]
    record(db, admin, "update", "Settings: tax and shipping", "Tax %s, shipping %s, free above %s" % tuple(shown))
    db.commit()
    return out(s)


@router.post("/password")
def change_password(body: PasswordChange, user: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    if not check_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Your current password is not correct.")
    user.password_hash = hash_password(body.password)
    record(db, user, "update", "Settings: password")
    db.commit()
    return {"message": "Password changed."}