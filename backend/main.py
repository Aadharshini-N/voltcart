"""VoltCart server. Run from the smartstore folder:  uvicorn backend.main:app --reload
Serves the API under /api and the frontend pages from the same address, so there are no cross-site (CORS) problems."""
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from .config import ROOT_DIR
from .database import init_db
from .routes import account, activity, addresses, admin_orders, auth, cart, categories, checkout, customers, dashboard, inventory, orders, products, reports, reviews, settings, shop
from .uploads import UPLOAD_DIR

app = FastAPI(title="VoltCart API", docs_url="/docs", redoc_url=None)
init_db()                       # creates the tables on first start
app.include_router(auth.customer)
app.include_router(auth.admin)
app.include_router(categories.router)
app.include_router(products.router)
app.include_router(shop.router)          # public shop: /api/categories, /api/products
app.include_router(reviews.router)       # product reviews: /api/products/{id}/reviews
app.include_router(cart.router)          # customer cart: /api/cart
app.include_router(settings.router)      # admin store settings: /api/admin/settings
app.include_router(account.router)       # customer account: /api/account (details and delete)
app.include_router(addresses.router)     # customer saved addresses: /api/addresses
app.include_router(checkout.router)      # place an order: /api/checkout
app.include_router(orders.router)        # customer orders: /api/orders
app.include_router(admin_orders.router)  # admin orders: /api/admin/orders
app.include_router(dashboard.router)     # admin dashboard: /api/admin/dashboard
app.include_router(inventory.router)     # admin inventory: /api/admin/inventory
app.include_router(customers.router)     # admin customers: /api/admin/customers
app.include_router(reports.router)       # admin reports: /api/admin/reports
app.include_router(activity.router)      # admin activity log: /api/admin/activity


@app.middleware("http")
async def safe_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"      # browsers must not guess file types
    return response


# ---- Errors always look like { "message": "..." } (the frontend shows this text in a toast) ----
@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    if not request.url.path.startswith("/api") and exc.status_code == 404:
        return FileResponse(ROOT_DIR / "404.html", status_code=404)
    return JSONResponse({"message": exc.detail if isinstance(exc.detail, str) else "Request failed."}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def invalid(request: Request, exc: RequestValidationError):
    e = exc.errors()[0]
    field = str(e["loc"][-1]).replace("_", " ")
    msg = str(e.get("msg", "")).replace("Value error, ", "")
    return JSONResponse({"message": "Check the %s field: %s" % (field, msg), "errors": [{"field": str(x["loc"][-1]), "message": x["msg"]} for x in exc.errors()]}, status_code=422)


# ---- Frontend. Only these folders and pages are public; backend/, .env and the database file are never served. ----
@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def home():
    return FileResponse(ROOT_DIR / "index.html")


@app.get("/404.html", include_in_schema=False)
def not_found_page():
    return FileResponse(ROOT_DIR / "404.html")


app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")      # product images (jpg, png, webp only)
for folder in ("assets", "customer", "admin"):
    app.mount("/" + folder, StaticFiles(directory=ROOT_DIR / folder, html=True), name=folder)