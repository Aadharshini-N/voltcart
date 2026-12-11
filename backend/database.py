"""Database connection (SQLAlchemy). SQLite by default."""
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from .config import DATABASE_URL

# check_same_thread is only needed for SQLite
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {})
if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _foreign_keys_on(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")      # SQLite ignores foreign keys unless asked

SessionLocal = sessionmaker(bind=engine, autoflush=False)


class Base(DeclarativeBase):
    pass


def get_db():
    """One database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    from . import models
    # Upgrade: the first version had an unused products table without category_id. Replace it if it is empty.
    insp = inspect(engine)
    if insp.has_table("products") and "category_id" not in {c["name"] for c in insp.get_columns("products")}:
        with engine.begin() as conn:
            if conn.execute(text("SELECT COUNT(*) FROM products")).scalar():
                raise RuntimeError("The old products table has rows. Back up backend/voltcart.db and remove the table first.")
        models.Product.__table__.drop(engine)
    Base.metadata.create_all(engine)
    # The store settings are always one row (id 1), so the settings page and the cart always find it
    with SessionLocal() as db:
        if not db.get(models.StoreSettings, 1):
            db.add(models.StoreSettings(id=1))
            db.commit()