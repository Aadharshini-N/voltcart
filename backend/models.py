"""Database tables: users, categories, products, cart items and store settings. Field names match the data shapes in the frontend scripts."""
from datetime import datetime, timezone
from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, DateTime, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .database import Base


def now():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    phone: Mapped[str] = mapped_column(String(20), default="")
    password_hash: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(20), default="customer")      # customer | admin
    status: Mapped[str] = mapped_column(String(20), default="active")      # active | blocked
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Category(Base):
    __tablename__ = "categories"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(Text, default="")
    position: Mapped[int] = mapped_column(Integer, default=0)              # order in the admin list and the shop
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Product(Base):
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text, default="")
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), index=True)
    price: Mapped[float] = mapped_column(Float)
    stock: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="active")      # active | inactive
    images: Mapped[list] = mapped_column(JSON, default=list)               # urls, the first one is the main image
    specs: Mapped[list] = mapped_column(JSON, default=list)                # [{ name, value }]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    category_ref: Mapped[Category] = relationship()


class CartItem(Base):
    """One row per customer and product. saved=True means "saved for later" (not counted in the cart total).
    Rows go away by themselves when the product or the user is deleted (ON DELETE CASCADE)."""
    __tablename__ = "cart_items"
    __table_args__ = (UniqueConstraint("user_id", "product_id", name="uq_cart_user_product"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    product: Mapped[Product] = relationship()


class StoreSettings(Base):
    """The store's own details, tax and shipping. Exactly one row, with id 1 (created by init_db).
    Empty values are allowed. An empty tax, fee or free-shipping box is NULL and counts as 0 (no free-shipping limit)."""
    __tablename__ = "store_settings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    email: Mapped[str] = mapped_column(String(254), default="")
    phone: Mapped[str] = mapped_column(String(20), default="")
    address: Mapped[str] = mapped_column(String(300), default="")
    city: Mapped[str] = mapped_column(String(80), default="")
    state: Mapped[str] = mapped_column(String(80), default="")
    pincode: Mapped[str] = mapped_column(String(6), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    tax_rate: Mapped[float | None] = mapped_column(Float, nullable=True)           # percent, 0 to 100
    shipping_fee: Mapped[float | None] = mapped_column(Float, nullable=True)       # 0 or more
    free_shipping_min: Mapped[float | None] = mapped_column(Float, nullable=True)  # shipping is free at or above this subtotal