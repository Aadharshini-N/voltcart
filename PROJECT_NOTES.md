# VoltCart: project notes (read this first)

These notes are for anyone (or any AI chat) continuing this project. Read the whole file before changing anything.

## What this is
VoltCart is an electronics store built step by step as a student project.
- **Frontend:** plain HTML, CSS and JavaScript (no framework). Customer site in `customer/`, admin panel in `admin/`.
- **Backend:** FastAPI + SQLAlchemy in `backend/`. The same server serves the API (`/api/...`) and the pages.
- **Database:** SQLite for now (`backend/voltcart.db`). It moves to **MySQL in step B10**.
- Later the store connects to a multi-vendor platform called **SmartMart**, so keep field names clear and simple.

## Rules for every step
1. Do **only** the step asked for, then stop.
2. Give **only new or changed files**, each with its full path (for example `backend/routes/cart.py`).
3. **No fake or sample data**: no demo products, prices, customers, orders, reviews or revenue. Use empty states.
4. Keep code simple, readable and commented. **Reuse** what exists: `apiFetch`, `setState`, `fromTemplate`, `toast`, the `<template>` rows, `Session`.
5. Errors always return `{ "message": "..." }` with a 4xx/5xx status (the frontend shows it in a toast).
6. Check the role on **every** admin route (`require_roles("admin")`) and customer route (`require_roles("customer")`).
7. Prices, totals and stock are **always worked out on the server**, never trusted from the browser.
8. Customer pages never link to admin pages, and admin pages never link to customer pages.
9. Never collect card details. Payment is only a choice of method (cod, upi, card, netbanking).
10. End each step with a short **"How to test"** list.
11. After each step, update the **Progress** table and **Next step** below.

## How to run (Windows, VS Code terminal)
First time only:
```
cd smartstore
python -m venv venv
venv\Scripts\activate
python -m pip install -r requirements.txt
python -m backend.create_admin
```
Every time:
```
cd smartstore
venv\Scripts\activate
python -m uvicorn backend.main:app --reload
```
Then open:
- Customer site: http://localhost:8000
- Admin: http://localhost:8000/admin/login.html
- API docs: http://localhost:8000/docs

Always open the site through `localhost:8000`. Do **not** use VS Code "Go Live" or double-click the HTML files: the pages then cannot reach the API and show "Something went wrong".

`backend/.env` (secret key), `backend/voltcart.db` (data) and `uploads/` (images) are created on the first start. They stay on the computer and are **not** in GitHub (see `.gitignore`).

## Where things are
```
smartstore/
  index.html, 404.html          customer sign in / register / forgot password, page not found
  customer/                     home, shop (list + product page), cart (cart, checkout, confirmation), account, help
  admin/                        login.html, panel.html (all admin views, switched by #hash)
  assets/css/style.css          customer styles      assets/css/admin.css   admin styles
  assets/js/script.js           customer scripts     assets/js/admin.js     admin scripts
  backend/
    main.py                     app, routers, error format, which folders are public
    config.py  database.py      settings from .env, database connection, init_db()
    models.py                   tables
    security.py                 bcrypt passwords, JWT tokens, current_user, require_roles
    uploads.py                  product image checks and storage
    create_admin.py             makes the first admin from the terminal
    routes/auth.py              /api/auth (customer), /api/admin/auth
    routes/categories.py        /api/admin/categories
    routes/products.py          /api/admin/products (multipart, images)
    routes/shop.py              public /api/categories, /api/products
    routes/cart.py              /api/cart (customer)
  README.md                     full backend guide, endpoints and data shapes
```
Customer session is stored in localStorage key `vc_session`, admin session in `vc_admin_session`.
New tables are created automatically on server start (`Base.metadata.create_all`). If a step changes an **existing** table, add a small upgrade in `init_db()`.

## Progress
| Step | What | Status |
|---|---|---|
| Frontend | All customer and admin pages | ✅ Done |
| Auth | Customer register/login, admin login, route guard | ✅ Done |
| Admin catalog | Categories, products, product images | ✅ Done |
| B1 | Public shop API, home and shop pages | ✅ Done |
| B2 | Cart (table, API, cart page, drawer, badge) | ✅ Done |
| B3 | Store settings, tax and shipping, real cart totals | ⬜ Next |
| B4 | Checkout and orders | ⬜ |
| B5 | Customer orders (list, detail, cancel) | ⬜ |
| B6 | Admin orders (list, detail, status) | ⬜ |
| B7 | Admin dashboard, inventory, customers | ⬜ |
| B8 | Customer account, addresses, wishlist | ⬜ |
| B9 | Coupons, banners, reviews | ⬜ |
| B10 | Move to MySQL | ⬜ |

## Next step
**B3.** Copy its prompt from the list below.

## Step prompts

**B3: Store settings and totals**
```
Step B3: Store settings, and real totals in the cart.
Backend:
- New table store_settings (one row): name, email, phone, address, city, state, pincode, description, tax_rate, shipping_fee, free_shipping_min (empty values allowed).
- /api/admin/settings (admin): GET, PATCH /profile, PATCH /tax (tax 0 to 100, fees 0 or more), POST /password { current_password, password, confirm_password }.
- One function calc_totals(subtotal) that returns { subtotal, shipping, tax, total }. Shipping is 0 when the subtotal reaches free_shipping_min. Tax is on the subtotal. Round to 2 decimals.
- GET /api/cart now also returns these totals.
Frontend:
- Admin Settings: load and save the profile, tax and password forms. The notification toggles stay as they are.
- Cart and checkout summaries show the real subtotal, shipping, tax and total.
```

**B4: Checkout and orders**
```
Step B4: Place real orders.
Backend:
- Tables orders (id, ref such as VC-20261210-0001, user_id, status, name, phone, address, city, state, pincode, payment_method, subtotal, shipping, tax, total, created_at) and order_items (order_id, product_id, name, price, quantity, stored as a snapshot at order time).
- POST /api/checkout (customer) { name, phone, address, city, state, pincode, payment_method }. Check the fields (6-digit pincode; payment cod, upi, card or netbanking).
- In ONE transaction: read the cart (not saved items), check each product is active with enough stock (409 with the product name if not), recalculate prices on the server, reduce stock, create the order with status "pending", and clear those cart items.
- No real payment is taken. Return the order.
Frontend:
- Checkout review step lists the cart items. Place order calls the API, then opens #confirmation filled with the order ref, date, items and totals.
- An empty cart cannot reach checkout.
```

**B5: Customer orders**
```
Step B5: Customers can see and cancel their orders.
Backend (customer only, own orders only, 404 for anyone else's):
- GET /api/orders?status=&order_id= returns a list (newest first).
- GET /api/orders/{id} returns the full order with items.
- POST /api/orders/{id}/cancel { reason, comment }: only from pending, confirmed or packed. Set it to cancelled, save the reason and restore the stock in one transaction.
Frontend (account.html):
- #orders: fill [data-order-list] from #tpl-order-row, and connect the status tabs and search.
- "View details" opens account.html?order=ID#order-detail. Fill the tracker (setOrderStatus), items, totals and the printable invoice.
- The cancel modal calls the API. Hide Cancel when the order can no longer be cancelled.
```

**B6: Admin orders**
```
Step B6: Admin manages orders.
Backend (admin only):
- GET /api/admin/orders?status=&q=&start_date=&end_date= returns { items, total }, with customer name, item count, total, status and date.
- GET /api/admin/orders/{id} returns the full order with customer and items.
- PATCH /api/admin/orders/{id}/status { status }. Forward moves only: pending > confirmed > packed > shipped > delivered. Cancelled is allowed from pending, confirmed or packed, and restores the stock.
Frontend (panel.html):
- #orders: fill the table from #tpl-order-row, and connect the status tabs, search and date filter.
- "View" opens #order-detail?id. Fill the stepper, customer, address, items and totals. The status select offers only the next allowed step.
- The invoice and packing slip print real data.
```

**B7: Dashboard, inventory and customers**
```
Step B7: Admin dashboard, inventory and customers.
Backend (admin only):
- GET /api/admin/dashboard: revenue (sum of non-cancelled orders), order count, customer count, product count, sales per day for the last 30 days, low stock (active products with stock 5 or less), latest 5 orders.
- GET /api/admin/inventory?q=&level= with level ok, low or out. PATCH /api/admin/inventory/{product_id} { stock }.
- GET /api/admin/customers?q=&status= with order count and joined date. GET /{id}. PATCH /{id}/status { status: active | blocked }. Admin accounts cannot be blocked.
Frontend (panel.html):
- Fill the dashboard stat cards, low stock list and recent orders. Draw the sales chart with plain SVG (no library).
- Inventory table and the update stock modal.
- Customers table, the customer drawer and the block or unblock modal.
```

**B8: Customer account**
```
Step B8: The account page works fully.
Backend (customer only):
- /api/account: GET, PATCH { name, email, phone } (email must stay unique), POST /password { current_password, password, confirm_password }, DELETE { password } (refuse while the customer has open orders).
- Table addresses (id, user_id, name, phone, address, city, state, pincode). /api/addresses: GET, POST, PATCH /{id}, DELETE /{id}, own addresses only, 10 at most.
- Table wishlist (user_id, product_id, unique). /api/wishlist: GET, POST { product_id }, DELETE /{product_id}.
Frontend:
- account.html: load and save the profile, password, delete account, addresses (#tpl-address-card and the modal) and wishlist (#tpl-wishlist-item).
- Heart buttons on shop cards add and remove from the wishlist.
- Checkout step 1 lists saved addresses. Picking one fills the address fields.
```

**B9: Coupons, banners and reviews**
```
Step B9: Coupons, banners and reviews.
Coupons:
- Table coupons (code in capitals and unique, type percent | fixed, value, min_order, start_date, end_date, usage_limit, used, status). Admin CRUD at /api/admin/coupons.
- POST /api/cart/coupon { coupon } checks active, dates, min order and usage limit. Cart totals show the discount. Checkout saves the code and discount on the order and increases "used".
Banners:
- Table banners (title, image, link, order, status). Admin upload at /api/admin/banners (same image checks as products, saved in uploads/banners). Public GET /api/banners (active, in order). Show them on home.html above the categories.
Reviews:
- Table reviews (product_id, user_id, rating 1-5, comment, created_at), one per customer per product. GET /api/products/{id}/reviews (public), POST (customer). Show the list and average rating on the product page.
```

**B10: Move to MySQL**
```
Step B10: Move the database from SQLite to MySQL on Windows.
- Explain step by step: install MySQL Server and Workbench, create database voltcart and a user with a password, and grant access.
- Add pymysql to requirements.txt. Set DATABASE_URL in backend/.env to mysql+pymysql://user:password@localhost:3306/voltcart?charset=utf8mb4.
- Check the models work on MySQL (string lengths, JSON columns, dates, unique keys). Make the SQLite-only code in database.py run only for SQLite.
- Write a small script, backend/move_to_mysql.py, that copies all existing data from voltcart.db into MySQL in the right order.
- Show how to check the tables and data in Workbench, and how to switch back to SQLite if needed.
```

## Starting a new chat
Send this as the first message:
```
My project is at github.com/Aadharshini-N/voltcart. Read PROJECT_NOTES.md first and follow its rules. Then do the next step.
```
If the chat cannot open GitHub: on the repo page click **Code → Download ZIP** and upload that one file instead.

## After each step
1. Copy the changed files in, restart the server, and test.
2. Update **Progress** and **Next step** in this file.
3. Push:
```
git add .
git commit -m "B3 done"
git push
```
