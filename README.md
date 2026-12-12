# VoltCart

An electronics store built as a student project: a customer site and an admin panel in plain HTML, CSS and JavaScript, with a FastAPI + SQLAlchemy backend. The database is SQLite for now (MySQL is the next step). Payment is cash on delivery only. No sample data: everything starts empty.

Not built yet: forgot password (it needs an email service, so no reset link is sent) and online payment.

## Run locally (frontend and backend together)
You need Python 3.10 or newer. Run these in the `smartstore` folder:

```
python -m venv venv                       # optional but recommended
venv\Scripts\activate                     # Windows   (Mac/Linux: source venv/bin/activate)
pip install -r requirements.txt
python -m backend.create_admin            # asks for your name, email and password (do this once)
uvicorn backend.main:app --reload
```

Then open
- http://localhost:8000 (customer)
- http://localhost:8000/admin/login.html (admin)
- http://localhost:8000/docs (automatic API documentation)

Open the site through this address, not by double-clicking the HTML files: the pages now talk to the server, which also serves them.

On the first start the server creates `backend/.env` (with a random `SECRET_KEY`) and the database file `backend/voltcart.db`. Both stay on your computer. Never share or upload them. The database starts empty.

### What the backend does so far
- **Tables:** `users`, `categories`, `products`, `cart_items`, `addresses`, `orders`, `order_items`, `order_requests`, `activity_log`, `reviews` and `store_settings` (one row). Everything starts empty.
- **Login:** customer register, login, forgot password (no email is sent yet, so no reset link arrives), logout, me. Admin login, logout, me. Passwords use bcrypt, tokens are JWT (7 days, `TOKEN_MINUTES` in `.env`). Wrong logins get one message, and 8 tries a minute per email and address are allowed.
- **Categories (admin only):** list, add, edit, delete, reorder. Names must be unique. A category that still has products cannot be deleted.
- **Products (admin only):** list with search, category and status filters, get, add, edit, delete, bulk delete. The list returns the newest 200 matches with a `total`.
- **Product images:** up to 8 per product, 2 MB each, JPG, PNG or WebP only. The type is checked from the file's first bytes, not its name. Files are saved with random names in the `uploads` folder and served at `/uploads/products/...`. Images you remove, or that belong to a deleted product, are deleted from disk.
- **Admin screens connected:** Categories, Products and Product form load and save through the API, with loading, empty and error states. Prices show in INR; change `CURRENCY` in the catalog code at the end of `admin.js` for another currency.
- **Public files:** only `/assets`, `/customer`, `/admin`, `/uploads` and the home and 404 pages. `backend/`, `.env` and the database are never served.
- **Route guard:** on. `admin/panel.html` needs an admin account, `customer/account.html` needs a signed-in customer.
- **Shop (step B1):** public `GET /api/categories`, `GET /api/products` (search, category, price, stock, sort, 12 per page) and `GET /api/products/{id}` in `backend/routes/shop.py`. Only active products are shown. The home page lists categories that have products and the 8 newest products; shop.html loads the grid, filters, pages and the product page (`shop.html?id=ID#product`). Filters stay in the address bar.
- **Cart (step B2):** table `cart_items` and `/api/cart` (GET, POST, PATCH, DELETE) in `backend/routes/cart.py`, for signed-in customers only. Quantity is checked against stock on the server, inactive products show as unavailable, and deleted products drop out by themselves. The header badge, the cart drawer, Add to cart buttons and cart.html (with save for later) all use it. The cart is kept in the database, not in the browser.
- **Store settings and totals (step B3):** `/api/admin/settings` (GET, PATCH /profile, PATCH /tax, POST /password) for the admin Settings page. `calc_totals()` in `backend/totals.py` works out shipping (0 at or above the free-shipping limit), tax and the total, rounded to 2 decimals. `GET /api/cart` returns `subtotal`, `shipping`, `tax` and `total`, and the cart and checkout summaries show them.
- **Customer account (Profile page):** `/api/account` in `backend/routes/account.py`, for signed-in customers only. `GET` returns the name, email and phone given at registration (never the password) and the Profile page shows them read only, with no editing and no password change. `DELETE` with `{ password }` checks the password, removes the account and its cart, and signs the person out.
- **Checkout (step 1):** `/api/addresses` (saved addresses, up to 10, own addresses only) and `/api/checkout` for signed-in customers. Standard delivery uses the store's shipping fee and free-shipping limit. Cash on delivery only. Placing an order checks and reduces stock, saves item names, prices and the address as they were, and empties the bought items from the cart, all in one transaction. Deleting an account removes its cart and addresses and keeps its orders.
- **Customer orders (step 2):** `/api/orders` (own orders only): list with status and order ID filters, detail, cancel (pending, confirmed or packed; puts the stock back) and return request (delivered only, once). The order tracker and printable invoice use it.
- **Admin orders (step 3):** `/api/admin/orders` in `backend/routes/admin_orders.py` (admin only) and `assets/js/admin-orders.js`. The list filters by status, order ID and date range on the server and returns the newest 200 matches with a `total`. An order opens as `panel.html?order=ID#order-detail`. The status moves only one step forward (pending, confirmed, packed, shipped, delivered), checked and changed in one statement. Cancel works only while the order is pending, confirmed or packed and puts the stock back exactly once. The detail shows the customer's cancel reason or return request, and prints an invoice or a packing slip (the packing slip uses the delivery name and phone).
- **Admin dashboard, inventory and customers (step 4):** `/api/admin/dashboard`, `/api/admin/inventory` and `/api/admin/customers` (admin only), with `assets/js/admin-store.js`. All numbers and filters are worked out on the server.
  - *Dashboard:* revenue adds up the totals of orders that are not cancelled. The Orders count is every order placed (cancelled ones included), Customers is every customer account (blocked ones included) and Products is every product. The sales chart shows the last 30 days (cancelled orders left out, days with no sales shown as zero, dates by the store computer's clock). Low stock lists up to 10 active products, lowest first. Recent orders shows the 5 newest.
  - *Inventory:* a product is **low** at 5 or fewer left (`LOW_STOCK` in `backend/routes/inventory.py`) and **out** at 0. Setting stock takes a whole number from 0 to 1,000,000.
  - *Customers:* only customer accounts are listed (never admins). Search matches name, email or phone. Blocking sets the account to `blocked`: sign in is refused (403) and every request made with an old token is refused (401), so a blocked customer cannot order. Unblocking restores both. An admin account cannot be blocked from here.
- **Reports and activity log (step 5):** `/api/admin/reports` and `/api/admin/activity` (admin only), with `assets/js/admin-reports.js`.
  - *Reports:* for a date range of up to one year. Revenue and top products leave out cancelled orders, the Orders count includes them, and average order value is revenue divided by the orders not cancelled. Export CSV downloads the range on screen.
  - *Activity:* table `activity_log`. Records admin logins, creates, updates, deletes and status changes from this step on, never passwords. Search by user or target, filter by action and date, newest 200 with a `total`.

- **Reviews and recently viewed (step 6):**
  - *Reviews:* table `reviews`, `/api/products/{id}/reviews` in `backend/routes/reviews.py`, `assets/js/reviews.js`. Anyone can read them. Only a signed-in customer can write one (rating 1 to 5 and up to 1000 characters), one per product; buying the product is not required. The review shows the name given at registration. The average is over all reviews of the product, rounded to 1 decimal (`backend/ratings.py`), and also appears on product cards. The newest 100 are listed. Reviews are removed with the product or the account. There is no editing or deleting of a single review.
  - *Recently viewed:* up to 4 other products on the product page, remembered in this browser.
  - The delivery pincode check and the Q&A tab were removed, because nothing was behind them, and product comparison was removed because it is not wanted.

Your `uploads` folder and `backend/voltcart.db` hold your real data. Back them up together and do not share them. If you ran the first backend version, its empty `products` table is replaced automatically on the next start.

## Structure
HTML, CSS and JS stay in separate files. Views are switched by the URL hash. Admin pages never link to customer pages.

```
smartstore/
  index.html              sign in, register, forgot password   (#login #register #forgot)
  404.html                page not found
  customer/
    home.html  shop.html  cart.html  account.html
  admin/
    login.html            admin sign in
    panel.html            all admin views (below)
  backend/                FastAPI server (main.py, models.py, security.py, uploads.py, create_admin.py, routes/)
  uploads/                product images (created on first start, not in the zip)
  requirements.txt        Python packages
  assets/
    css/style.css         customer styles       css/admin.css   admin styles
    js/script.js          customer scripts      js/admin.js     admin scripts
    js/reviews.js         product reviews
    js/shop-extras.js     recently viewed
```

Admin views (`admin/panel.html#...`): `#dashboard #products #product-form #categories #orders #order-detail #inventory #customers #reports #activity #settings`.

Customer views: cart.html has `#cart` and `#checkout` (4 steps: address, delivery, payment, review) and `#confirmation`. account.html has profile, orders, addresses and security tabs, plus a signed-out state (`account.html#signed-out`).

## Backend guide

### 1. API URLs
`const API = { ... }` sits at the top of `assets/js/admin.js` and `assets/js/script.js`. All calls go through `apiFetch()`.

### 2. Login (done)
Forms marked `data-auth="login|register|forgot"` are sent by `submitAuth()` in each script. Request body: `{ email, password }`. Response: `{ token, user: { id, name, role } }`. `Session.save(data)` stores the response. `logout()` tells the server, clears the session and opens the login page. Every Logout and Sign out link has `data-logout`.

### 3. Route guard (on)
`AUTH.guard` is `true` in both scripts. Pages with `<body data-require-role="admin">` (panel.html) or `"customer"` (account.html) then redirect to the login page when nobody is signed in or the role does not match. This only hides pages. **Your server must check the token and role on every request.**

### 4. Load data with `apiFetch`, `setState` and templates
`apiFetch(url, options)` adds the token, sends objects as JSON, shows a loading cursor, shows error toasts, and signs the user out on a 401. Use `noAuth: true` for login and `quiet: true` to skip the error toast.

Every table or list has `data-state` and a hidden skeleton loader and error block (with a "Try again" button) added by `initStates()`.

```js
var body = document.querySelector('[data-product-list]');
function load() {
  setState(body, 'loading');                          // skeleton
  apiFetch(API.products).then(function (list) {
    body.innerHTML = '';
    list.forEach(function (p) {
      var row = fromTemplate('tpl-product-row');       // copy of the hidden <template>
      row.dataset.productId = p.id;                    // data-product-id
      row.dataset.status = p.status;                   // data-status
      // fill the data-... cells with p.name, p.price, ...
      body.appendChild(row);
    });
    setState(body, 'ready');                           // no rows -> empty state
    syncProducts();                                    // re-run the view's filter sync
  }).catch(function () { setState(body, 'error', { retry: load }); });
}
```

States: `loading` (skeleton), `empty` (the view's empty card), `error` (message and retry), `ready` (the rows). `EMPTY_MAP` in each script says which empty card belongs to which list.

Row and card templates: product, category, order, inventory, customer, activity, recent order, low-stock item and order item (admin); review (customer). Rows carry `data-product-id`, `data-order-id`, `data-customer-id`, `data-category-id` and `data-status` where they apply.

### 5. Forms
Forms use `form[data-validate]`. On success they redirect to `data-next` or show `data-success`. Replace that with your request in the handler. Field names are: `name, description, category, price, stock, status, email, password, phone, address, city, state, pincode`. Forms with `data-api` are sent by the catalog code at the end of `admin.js` after they pass the checks (the form fires a `validsubmit` event). Product images go as `multipart/form-data` (field `images`, 2 MB and 8 images maximum, checked again on the server).

### 6. Rules the server follows
- Validates everything again (the frontend checks are only for comfort).
- Checks the role on every admin and customer route.
- Returns `{ message }` with a 4xx or 5xx status for errors (shown in a toast).
- Allows only forward order status moves: pending, confirmed, packed, shipped, delivered (cancelled from pending, confirmed or packed).
- Never accepts card details.

Later improvement: keep the session in an `httpOnly` cookie instead of localStorage.

## Endpoints

### Admin (`admin.js`)
| Area | Endpoint | Suggested calls |
|---|---|---|
| auth | `/api/admin/auth/login`, `/logout`, `/me` | POST, POST, GET |
| dashboard | `/api/admin/dashboard` | GET returns `{ revenue, orders, customers, products, sales, low_stock, recent_orders }` |
| products | `/api/admin/products` | GET (?q &category &status &limit) returns `{ items, total }`, GET /:id, POST and PATCH /:id (multipart/form-data), DELETE /:id, POST /bulk-delete `{ ids }` |
| categories | `/api/admin/categories` | GET, POST, PATCH /:id, DELETE /:id, PATCH /reorder |
| orders | `/api/admin/orders` | GET (?status &q &start_date &end_date) returns `{ items, total }`, GET /:id, PATCH /:id/status `{ status }` (next step only), POST /:id/cancel |
| customers | `/api/admin/customers` | GET (?q &status) returns `{ items, total }`, GET /:id (adds `addresses`), PATCH /:id/status `{ status: "active" \| "blocked" }` |
| inventory | `/api/admin/inventory` | GET (?q &level `low` \| `out` \| `ok`) returns `{ items, total }`, PATCH /:productId `{ stock }` |
| reports | `/api/admin/reports` | GET (?start_date &end_date) returns `{ revenue, orders, new_customers, average_order_value, sales, top_products }`, GET /export (CSV, same range) |
| activity | `/api/admin/activity` | GET (?q &action &start_date &end_date) returns `{ items, total }` |
| settings | `/api/admin/settings` | GET, PATCH /profile, PATCH /tax, POST /password |

### Customer (`script.js`)
| Area | Endpoint | Suggested calls |
|---|---|---|
| auth | `/api/auth/login`, `/register`, `/forgot-password`, `/logout`, `/me` | POST, POST, POST, POST, GET |
| products | `/api/products` | GET (?q &category &price_min &price_max &stock &sort &page), GET /:id |
| categories | `/api/categories` | GET |
| reviews | `/api/products/:id/reviews` | GET returns `{ items, count, average, mine }`, POST `{ rating, comment }` returns the same |
| cart | `/api/cart` | GET, POST, PATCH /:productId, DELETE /:productId |
| checkout | `/api/checkout` | GET (cart plus `delivery`), POST (returns the Order) |
| orders | `/api/orders` | GET, GET /:id, POST /:id/cancel, POST /:id/return |
| account | `/api/account` | GET, DELETE `{ password }` |
| addresses | `/api/addresses` | GET, POST, PATCH /:id, DELETE /:id |

## Data shapes
Dates are `YYYY-MM-DD` (times are ISO 8601). Money is a number. The same shapes are in the comments at the top of each script.

**Auth**: login `{ email, password }` returns `{ token, user: { id, name, role } }`. Register `{ name, email, phone, password, confirm_password }`. Forgot `{ email }`.

**Product**: `{ id, name, description, category: categoryId, category_name, price: number, stock: integer, status: "active"|"inactive", images: string[], specs: [{ name, value }] }` (customer view uses `status: "in"|"out"`, `rating` (average or null) and `review_count`). Add and edit send `multipart/form-data`: `name, description, category, price, stock, status`, `specs` (JSON text), `image_order` (JSON text: saved image urls and the word `"new"`, in final order) and the new files in `images`.

**Category**: `{ id, name, description, position, product_count }`.

**Order**: `{ id, status: "pending"|"confirmed"|"packed"|"shipped"|"delivered"|"cancelled", date, customer: { id, name, email, phone }, address: { address, city, state, pincode }, items: [{ product_id, name, quantity, price }], subtotal, shipping, tax, total, payment_method: "cod"|"upi"|"card"|"netbanking" }`. `address` also holds the delivery `name` and `phone`. Admin orders add `item_count`, `cancel_request` and `return_request` (each `{ reason, comment, date }` or `null`). Status update: `{ status }`, one step forward only. Cancel has no body.

**Inventory row**: `{ product_id, name, category, stock, level: "ok"|"low"|"out" }`. Update: `{ stock }`.

**Customer**: `{ id, name, email, phone, joined, orders, status: "active"|"blocked", addresses: [...] }`.

**Activity row**: `{ id, time, date, user, action: "login"|"create"|"update"|"delete"|"status", target, details }`.

**Dashboard**: `{ revenue, orders, customers, products, sales: [{ date, total }], low_stock: [...], recent_orders: [...] }`.

**Checkout**: `{ name, phone, address, city, state, pincode, payment_method: "cod", expected_total? }`. `expected_total` is the total shown to the customer; if the server works out a different one, the order is refused.

**Review**: `{ id, author, rating: 1-5, comment, date }`. New review `{ rating, comment }`.

**Address**: `{ id, name, phone, address, city, state, pincode }`.

**Errors**: HTTP 4xx or 5xx with `{ message }`.

## Notes
- `404.html` sits in the root, so its links start with `customer/`.
- To use PostgreSQL or MySQL, set `DATABASE_URL` in `backend/.env` and install its driver.
- Fonts (Manrope, Inter) and Bootstrap Icons load from a CDN, so the pages need internet for those.