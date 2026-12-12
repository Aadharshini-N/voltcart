"""Login, register, forgot password, logout and 'me' for customers (/api/auth) and admins (/api/admin/auth)."""
import time
from collections import defaultdict, deque
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..activity import record
from ..database import get_db
from ..models import User
from ..security import check_password, current_user, hash_password, make_token, user_out

customer = APIRouter(prefix="/api/auth", tags=["customer auth"])
admin = APIRouter(prefix="/api/admin/auth", tags=["admin auth"])
STAFF_ROLES = ("admin",)        # only the admin role can use the admin panel. Make extra admins with: python -m backend.create_admin

# ---- Simple login rate limit: 8 tries per minute per address + email (kept in memory) ----
_tries: dict[str, deque] = defaultdict(deque)


def limit(request: Request, email: str):
    key = "%s|%s" % (request.client.host if request.client else "?", email.lower())
    q, t = _tries[key], time.time()
    while q and t - q[0] > 60:
        q.popleft()
    if len(q) >= 8:
        raise HTTPException(429, "Too many attempts. Please wait a minute and try again.")
    q.append(t)


class Login(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class Register(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(default="", max_length=20)
    password: str = Field(min_length=8, max_length=72)
    confirm_password: str

    @field_validator("name")
    @classmethod
    def clean_name(cls, v):
        return v.strip()

    @field_validator("confirm_password")
    @classmethod
    def same(cls, v, info):
        if v != info.data.get("password"):
            raise ValueError("Passwords do not match.")
        return v


class Forgot(BaseModel):
    email: EmailStr


def sign_in(db: Session, body: Login, request: Request, roles: tuple[str, ...]):
    limit(request, body.email)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    # Same message for "no such user" and "wrong password" so nobody can probe which emails exist
    if not user or not check_password(body.password, user.password_hash):
        raise HTTPException(401, "Email or password is not correct.")
    if user.status != "active":
        raise HTTPException(403, "This account is blocked. Please contact support.")
    if user.role not in roles:
        raise HTTPException(403, "This account cannot sign in here.")
    return {"token": make_token(user), "user": user_out(user)}


# ---------------- Customer ----------------
@customer.post("/register", status_code=201)
def register(body: Register, db: Session = Depends(get_db)):
    if db.scalar(select(User).where(User.email == body.email.lower())):
        raise HTTPException(409, "An account with this email already exists.")
    user = User(name=body.name, email=body.email.lower(), phone=body.phone.strip(), password_hash=hash_password(body.password), role="customer")
    db.add(user)
    db.commit()
    return {"token": make_token(user), "user": user_out(user)}


@customer.post("/login")
def login(body: Login, request: Request, db: Session = Depends(get_db)):
    return sign_in(db, body, request, ("customer",))


@customer.post("/forgot-password")
def forgot(body: Forgot):
    # Email sending is not built yet, so nothing is sent. The answer is the same whether or not the email exists.
    return {"message": "If an account exists for this email, a reset link will be sent."}


@customer.post("/logout")
def logout(_: User = Depends(current_user)):
    # Tokens are stateless, so the browser simply forgets it. (A token block-list can be added later.)
    return {"message": "Signed out."}


@customer.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


# ---------------- Admin ----------------
@admin.post("/login")
def admin_login(body: Login, request: Request, db: Session = Depends(get_db)):
    result = sign_in(db, body, request, STAFF_ROLES)          # raises on a failed try, so only real logins are logged
    user = db.get(User, result["user"]["id"])
    record(db, user, "login", "Admin panel", user.email)
    db.commit()
    return result


@admin.post("/logout")
def admin_logout(_: User = Depends(current_user)):
    return {"message": "Signed out."}


@admin.get("/me")
def admin_me(user: User = Depends(current_user)):
    if user.role not in STAFF_ROLES:
        raise HTTPException(403, "You do not have permission to do this.")
    return user_out(user)