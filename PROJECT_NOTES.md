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
  customer/                     home, shop (list + product page), cart (cart, checkout, confirmation), account
  admin/                        login.html, panel.html (all admin views, switched by #hash)
  assets/css/style.css          customer styles      assets/css/admin.css   admin styles
  assets/js/script.js           customer scripts     assets/js/admin.js     admin scripts
  assets/js/admin-settings.js   admin settings: profile, tax, password (loads and saves the forms)
  backend/
    main.py                     app, routers, error format, which folders are public
    config.py  database.py      settings from .env, database connection, init_db()
    models.py                   tables
    security.py                 bcrypt passwords, JWT tokens, current_user, require_roles
    uploads.py                  product image checks and storage
    totals.py                   calc_totals(subtotal): shipping, tax and total from the store settings
    create_admin.py             makes the first admin from the terminal
    routes/auth.py              /api/auth (customer), /api/admin/auth
    routes/categories.py        /api/admin/categories
    routes/products.py          /api/admin/products (multipart, images)
    routes/shop.py              public /api/categories, /api/products
    routes/cart.py              /api/cart (customer)
    routes/settings.py          /api/admin/settings (profile, tax, password)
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
| R1 | Remove coupons, wishlist, banners, staff | ✅ Done |
| B3 | Store settings, tax and shipping, real cart totals | ✅ Done |
| R2 | Remove the Help feature (FAQ, contact, policies) | ✅ Done |
| B4 | Checkout and orders | ⬜ Next |
| B5 | Customer orders (list, detail, cancel) | ⬜ |
| B6 | Admin orders (list, detail, status) | ⬜ |
| B7 | Admin dashboard, inventory, customers | ⬜ |
| B8 | Customer account, addresses | ⬜ |
| B9 | Reviews | ⬜ |
| B10 | Move to MySQL | ⬜ |

## Next step
**B4.** The owner will give the prompt.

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