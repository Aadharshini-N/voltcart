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
  assets/js/admin-orders.js     admin orders: list and filters, detail, next status, cancel, print (loads and saves)
  assets/js/admin-store.js      admin dashboard, inventory and customers (loads and saves)
  assets/js/admin-reports.js    admin reports (with CSV export) and activity log
  assets/js/addresses.js        account Addresses tab
  assets/js/checkout.js         checkout and order confirmation
  assets/js/reviews.js          product reviews
  assets/js/shop-extras.js      recently viewed
  assets/js/orders.js           account Orders tab and order detail
  backend/
    main.py                     app, routers, error format, which folders are public
    config.py  database.py      settings from .env, database connection, init_db()
    models.py                   tables
    security.py                 bcrypt passwords, JWT tokens, current_user, require_roles
    uploads.py                  product image checks and storage
    ratings.py                  average rating and review count per product
    totals.py                   calc_totals(subtotal): shipping, tax and total from the store settings
    activity.py                 record(): adds a line to the admin activity log (call it before commit)
    create_admin.py             makes the first admin from the terminal
    routes/auth.py              /api/auth (customer), /api/admin/auth
    routes/categories.py        /api/admin/categories
    routes/products.py          /api/admin/products (multipart, images)
    routes/shop.py              public /api/categories, /api/products
    routes/reviews.py           /api/products/{id}/reviews (read: anyone, write: customer)
    routes/cart.py              /api/cart (customer)
    routes/settings.py          /api/admin/settings (profile, tax, password)
    routes/account.py           /api/account (details, delete)
    routes/addresses.py         /api/addresses (customer)
    routes/checkout.py          /api/checkout (customer): places the order
    routes/orders.py            /api/orders (customer): list, detail, cancel, return request
    routes/admin_orders.py      /api/admin/orders (admin): list with filters, detail, next status, cancel
    routes/dashboard.py         /api/admin/dashboard (admin): totals, 30-day sales, low stock, recent orders
    routes/inventory.py         /api/admin/inventory (admin): stock list with search and level filter, set stock
    routes/customers.py         /api/admin/customers (admin): list, search, detail, block and unblock
    routes/reports.py           /api/admin/reports (admin): figures for a date range, CSV export
    routes/activity.py          /api/admin/activity (admin): the log with search, action and date filters
  README.md                     full backend guide, endpoints and data shapes
```
Customer session is stored in localStorage key `vc_session`, admin session in `vc_admin_session`.
New tables are created automatically on server start (`Base.metadata.create_all`). If a step changes an **existing** table, add a small upgrade in `init_db()`.

#



## Progress
| Step | What | Status |
|---|---|---|
| B1 to B3, profile | Shop, cart, store settings and totals, account details and delete | Done |
| 1 | Checkout: saved addresses, delivery, cash on delivery, orders, confirmation | Done |
| 2 | Customer orders: list, detail, tracker, invoice, cancel, return request | Done |
| 3 | Admin orders: list with status, order ID and date filters, detail, print, forward-only status, cancel before shipped (stock restored once), customer cancel reason and return request | Done |
| 4 | Admin dashboard (revenue without cancelled orders, counts, 30-day sales chart, low stock, recent orders), inventory (search, low and out filters, update stock), customers (search, detail drawer, block and unblock) | Done |
| 5 | Reports (date ranges, summary, sales chart, top products, Export CSV), activity log (admin login, create, update, delete, status changes; search, action and date filters) | Done |
| 6 | Product reviews (signed-in customers, one per product, average rating), recently viewed now works, compare removed, dead controls and "prototype" text removed (forgot password left as is: it needs an email service) | Done |

## Next step
Step 7 (move to MySQL).

## Note for step 7 (MySQL)
`products.price` and the `store_settings` money columns use `Float`, which is single precision on MySQL. Change them to `Double` (the order tables already use it).

## Starting a new chat
Send this as the first message:
```
My project is at github.com/Aadharshini-N/voltcart. Read PROJECT_NOTES.md first and follow its rules. 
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