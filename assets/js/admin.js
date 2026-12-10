/* ===== Backend hooks: replace these URLs later. Nothing calls them yet (see apiFetch below). =====
   Methods in the comments are a suggestion. Query strings and ids are added by you:  API.products + "/" + id  */
const API = {
  auth:        { login: "/api/admin/auth/login",       // POST { email, password }  ->  { token, user: { id, name, role } }
                 logout: "/api/admin/auth/logout",     // POST
                 me: "/api/admin/auth/me" },           // GET  -> { id, name, role }  (check a saved token)
  dashboard:   "/api/admin/dashboard",                 // GET  stats, sales, low stock, recent orders
  products:    "/api/admin/products",                  // GET list (?q &category &status &page), GET /:id, POST, PATCH /:id, DELETE /:id, POST /bulk-delete { ids }
  categories:  "/api/admin/categories",                // GET, POST, PATCH /:id, DELETE /:id, PATCH /reorder { ids }
  orders:      "/api/admin/orders",                    // GET list (?status &q &start_date &end_date), GET /:id, PATCH /:id/status { status }
  customers:   "/api/admin/customers",                 // GET list (?q &status), GET /:id, PATCH /:id/status { status }
  inventory:   "/api/admin/inventory",                 // GET list (?q &level), PATCH /:productId { stock }
  coupons:     "/api/admin/coupons",                   // GET, POST, PATCH /:id, DELETE /:id
  banners:     "/api/admin/banners",                   // GET, POST (multipart), PATCH /:id, DELETE /:id
  reports:     "/api/admin/reports",                   // GET (?start_date &end_date), GET /export (CSV)
  staff:       "/api/admin/staff",                     // GET, POST (invite), PATCH /:id, DELETE /:id
  permissions: "/api/admin/staff/permissions",         // GET (?role), PUT { role, permissions }
  activity:    "/api/admin/activity",                  // GET (?q &action &start_date &end_date)
  settings:    "/api/admin/settings"                   // GET, PATCH /profile, PATCH /tax, POST /password, PATCH /notifications
};

/* ===== Data shapes (field names and types) =====
   Dates are "YYYY-MM-DD" (times are ISO 8601). Money is a number in the store currency. Ids are numbers or strings.
   Field names match the form field names (name attributes) in panel.html.

   Login form (login.html)        request  { email: string, password: string }
                                  response { token: string, user: { id, name: string, role: "admin" | "manager" | "support" } }
   Product (form + table row)     { id, name: string, description: string, category: categoryId, price: number, stock: integer,
                                    status: "active" | "inactive", images: string[] (urls, first is main), specs: [{ name, value }] }
                                  The list answers { items: [Product], total: integer } and each Product also has category_name: string.
                                  Create and edit send multipart/form-data: the fields above, specs (JSON text), image_order (JSON text: saved
                                  image urls and the word "new", in final order) and the new files in the "images" field.
   Category (modal + list)        { id, name: string, description: string, position: integer, product_count: integer }
   Order (table + detail)         { id, status: "pending" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled", date,
                                    customer: { id, name, email, phone }, address: { address, city, state, pincode },
                                    items: [{ product_id, name, quantity: integer, price: number }],
                                    subtotal, shipping, tax, total: number, payment_method: "cod" | "upi" | "card" | "netbanking" }
                                  Status moves forward one step at a time: pending > confirmed > packed > shipped > delivered.
                                  Status update request { status }.
   Inventory row                  { product_id, name, category, stock: integer, level: "ok" | "low" | "out" }   update request { stock: integer }
   Customer (table + drawer)      { id, name, email, phone, joined, orders: integer, status: "active" | "blocked",
                                    addresses: [{ name, phone, address, city, state, pincode }] }
   Coupon (form + table)          { id, code: string (capitals), type: "percent" | "fixed", value: number, min_order: number | null,
                                    start_date, end_date: date | null, usage_limit: integer | null, used: integer, status: "active" | "inactive" }
   Banner (form + grid)           { id, title: string, image: url, link: string | null, order: integer, status: "active" | "inactive" }
   Staff (invite form + table)    { id, name, email, role: "admin" | "manager" | "support", status: "invited" | "active" | "disabled" }
   Permissions (checklist)        { role, permissions: string[] }  each "area:action", area = products | categories | orders | customers |
                                  inventory | coupons | banners | reports | staff | settings, action = view | edit | delete
   Activity row                   { id, time: ISO string, user: string, action: "login" | "create" | "update" | "delete" | "status", target: string, details: string }
   Dashboard                      { revenue: number, orders: integer, customers: integer, products: integer,
                                    sales: [{ date, total }], low_stock: [{ product_id, name, stock }], recent_orders: [Order] }
   Report (range form)            request { start_date, end_date }  response { revenue, orders, new_customers, average_order_value: number,
                                    sales: [{ date, total }], top_products: [{ name, units: integer }] }
   Settings                       profile { name, email, phone, address, city, state, pincode, description }
                                  tax { tax_rate: number (0-100), shipping_fee: number, free_shipping_min: number }
                                  password { current_password, password, confirm_password }
                                  notifications { notify_orders, notify_stock, notify_customers, notify_summary: boolean }
   Errors (all endpoints)         HTTP status 4xx/5xx with { message: string } (shown in a toast by apiFetch)

   ===== Auth hook (login form in login.html) =====
   The sign-in form below (form[data-validate][data-next]) only checks its fields and opens panel.html.
   DONE: the forms now do this in submitAuth() (near the top of this file) and the backend answers. This is the request it sends:
     apiFetch(API.auth.login, { method: 'POST', body: { email: form.elements.email.value, password: form.elements.password.value }, noAuth: true })
       .then(function (data) { Session.save(data); window.location.href = form.dataset.next; })   // data = { token, user: { id, name, role } }
       .catch(function () {});                                                                   // apiFetch already showed the error toast
   The route guard (AUTH.guard) is now ON, so panel.html needs a saved admin session. */

/* ===== Backend-ready layer: session, route guard, logout, apiFetch, setState =====
   Nothing in this block talks to a server until YOU call apiFetch(). The route guard is switched off.
   Read the "Backend guide" in README.md first. */

/* --- Session and route guard ---
   The login response ({ token, user: { id, name, role } }) is saved with Session.save() and read back by
   Session.token() and Session.user(). localStorage is the simplest choice for a prototype; for a real site
   prefer an httpOnly cookie set by your server and drop the Authorization header in apiFetch(). */
const AUTH = {
  guard: true,                          // route guard is ON. Set to false only to preview pages without signing in
  storageKey: 'vc_admin_session',
  loginUrl: 'login.html',               // where logout() and the guard send people
  roles: { admin: ['admin'], customer: ['customer'] }   // roles allowed per data-require-role value
};
const Session = {
  read: function () { try { return JSON.parse(localStorage.getItem(AUTH.storageKey)) || null; } catch (e) { return null; } },
  save: function (data) { try { localStorage.setItem(AUTH.storageKey, JSON.stringify({ token: data.token, user: data.user })); } catch (e) {} },
  clear: function () { try { localStorage.removeItem(AUTH.storageKey); } catch (e) {} },
  token: function () { var s = this.read(); return s && s.token || ''; },
  user: function () { var s = this.read(); return s && s.user || null; }
};

/* Route guard. A page asks for it with <body data-require-role="admin"> (panel.html) or "customer" (account.html).
   When AUTH.guard is true and nobody is signed in, or the user's role is not allowed, the visitor is sent to the
   login page. The guard only hides pages: your server MUST check the token and role on every API request too. */
function guardRoute() {
  if (!AUTH.guard) return true;                                   // switched off
  var need = document.body.dataset.requireRole;                   // pages without the attribute are public
  if (!need) return true;
  var user = Session.user(), allowed = AUTH.roles[need] || [need];
  if (!Session.token() || !user || allowed.indexOf(user.role) < 0) { window.location.replace(AUTH.loginUrl); return false; }
  return true;
}
guardRoute();   // runs while the page loads (this script sits at the end of <body>)

/* logout(): clears the saved session and opens the right login page. Used by every [data-logout] link. */
function logout() {
  // Tell the server first (the result is ignored). keepalive lets the request finish while the page changes.
  // fetch is used directly, not apiFetch, so a 401 here cannot call logout() again.
  var token = Session.token();
  if (token) fetch(API.auth.logout, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, keepalive: true }).catch(function () {});
  Session.clear();
  window.location.href = AUTH.loginUrl;
}
document.addEventListener('click', function (e) {
  var l = e.target.closest('[data-logout]'); if (!l) return;
  e.preventDefault(); logout();
});

/* --- apiFetch(url, options) ---
   Wraps fetch(): adds the token, sends objects as JSON, shows a loading cursor (body.is-loading),
   turns errors into toasts and a rejected promise, and signs the user out on a 401.
   options: method, body (object, FormData or string), headers, plus
     noAuth: true  -> no token and no sign-out on 401 (use it for the login request)
     quiet: true   -> no error toast (you show your own message)
   Resolves with the parsed JSON (or null for 204). Rejects with an Error that has .status, .data and .handled = true.
   It is NOT called anywhere yet. Examples:
     // Login (see the auth hook below)
     apiFetch(API.auth.login, { method: 'POST', body: { email: email, password: password }, noAuth: true });
     // Load a list, then draw it (see setState and fromTemplate)
     apiFetch(API.products + '?q=' + encodeURIComponent(q)).then(function (list) { ... });
     // Save a form
     apiFetch(API.products + '/' + id, { method: 'PATCH', body: { name: name, price: price } });  */
var apiBusy = 0;
function apiSetBusy(on) {
  apiBusy = Math.max(0, apiBusy + (on ? 1 : -1));
  document.body.classList.toggle('is-loading', apiBusy > 0);
  document.body.setAttribute('aria-busy', apiBusy > 0 ? 'true' : 'false');
}
function apiFail(status, message, data) { var e = new Error(message); e.status = status; e.data = data || null; e.handled = true; return e; }
function apiFetch(url, options) {
  options = options || {};
  var headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
  var body = options.body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) { body = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  var token = Session.token(); if (token && !options.noAuth) headers.Authorization = 'Bearer ' + token;
  var init = Object.assign({}, options, { headers: headers, body: body }); delete init.noAuth; delete init.quiet;
  apiSetBusy(true);
  var request = fetch(url, init).then(function (res) {
    if (res.status === 401 && !options.noAuth) {
      toast('Your session has ended. Please sign in again.', 'error'); logout(); throw apiFail(401, 'Unauthorized');
    }
    if (!res.ok) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        var msg = data.message || 'Something went wrong. Please try again.';
        if (!options.quiet) toast(msg, 'error'); throw apiFail(res.status, msg, data);
      });
    }
    return res.status === 204 ? null : res.json();
  }, function () {
    if (!options.quiet) toast('Network error. Check your connection and try again.', 'error'); throw apiFail(0, 'Network error');
  });
  return request.then(function (v) { apiSetBusy(false); return v; }, function (e) { apiSetBusy(false); throw e; });
}


/* submitAuth(form): sends the login, register or forgot-password form to the backend.
   The form says which one with data-auth="login|register|forgot". Errors are shown in a toast by apiFetch. */
function submitAuth(form) {
  var kind = form.dataset.auth, f = form.elements, btn = form.querySelector('[type=submit]');
  var body = { email: f.email.value.trim() };                    // forgot password sends only the email
  if (kind !== 'forgot') body.password = f.password.value;       // login and register
  if (kind === 'register') {
    body['name'] = f['name'].value.trim(); body.phone = f.phone.value.trim(); body.confirm_password = f.confirm_password.value;
  }
  if (btn) btn.disabled = true;
  apiFetch(API.auth[kind], { method: 'POST', body: body, noAuth: true })
    .then(function (data) {
      if (kind === 'forgot') {                                   // show the answer under the form
        var box = form.querySelector('.form-success');
        if (box) { box.textContent = data.message; box.classList.add('show'); }
        return;
      }
      Session.save(data);                                        // data = { token, user: { id, name, role } }
      window.location.href = form.dataset.next;
    })
    .catch(function () {})                                       // apiFetch already showed the error toast
    .then(function () { if (btn) btn.disabled = false; });
}

/* --- Templates: fromTemplate("tpl-product-row") returns a fresh copy of the first element in that <template>.
   Fill its [data-...] cells and data-product-id / data-status, then append it to the list. --- */
function fromTemplate(id) {
  var t = document.getElementById(id);
  return t && t.content.firstElementChild ? t.content.firstElementChild.cloneNode(true) : null;
}

/* --- setState(container, "loading" | "empty" | "error" | "ready", options) ---
   container: a table body or list that has a data-state attribute (or a selector for it).
   For every [data-state] container, initStates() adds two hidden blocks just before it: a skeleton loader and an
   error block with a "Try again" button. setState() shows the right one:
     loading -> skeleton   empty -> the view's empty-state card   error -> error block   ready -> the rows
   "ready" with no rows becomes "empty". Which empty-state card belongs to which container is listed in EMPTY_MAP.
   options (error only): { message: "text", retry: function () { reload } }  - "Try again" calls retry().
   Search and filter "No results" cards are still handled by each view's own sync function: after you add rows and
   call setState(c, "ready"), call that sync function (for example syncProducts()).
   Example:
     var body = document.querySelector('[data-product-list]');
     function load() {
       setState(body, 'loading');
       apiFetch(API.products).then(function (list) {
         body.innerHTML = '';
         list.forEach(function (p) { var row = fromTemplate('tpl-product-row'); row.dataset.productId = p.id; ...; body.appendChild(row); });
         setState(body, 'ready'); syncProducts();
       }).catch(function () { setState(body, 'error', { retry: load }); });
     }  */
const EMPTY_MAP = {
  '[data-customer-list]': '[data-customers-empty]', '[data-coupon-list]': '[data-coupons-empty]', '[data-banner-list]': '[data-banners-empty]',
  '[data-staff-list]': '[data-staff-empty]', '[data-activity-list]': '[data-activity-empty]', '[data-product-list]': '[data-products-empty]',
  '[data-category-list]': '[data-categories-empty]', '[data-order-list]': '[data-orders-empty]', '[data-inventory-list]': '[data-inventory-empty]',
  '[data-recent-orders]': '[data-recent-empty]', '[data-lowstock-list]': '[data-lowstock-empty]', '[data-order-items-list]': '[data-order-items-empty]'
};
function stateEl(html) { var t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstChild; }
function stateBlocks(c) {
  if (c._blocks) return c._blocks;
  var anchor = c.closest('.table-wrap') || c;
  var sk = stateEl('<div class="state-block skeleton-block" data-state-loading role="status" hidden><span class="sr-only">Loading</span>' +
    '<span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>');
  var er = stateEl('<div class="card empty state-block state-error" data-state-error role="alert" hidden><span class="ico"><i class="bi bi-exclamation-triangle"></i></span>' +
    '<h3>Something went wrong.</h3><p data-error-text>We could not load this. Check your connection and try again.</p>' +
    '<button class="btn" type="button" data-retry><i class="bi bi-arrow-clockwise"></i> Try again</button></div>');
  anchor.parentNode.insertBefore(sk, anchor); anchor.parentNode.insertBefore(er, anchor);
  er._container = c; c._blocks = { skeleton: sk, error: er }; return c._blocks;
}
function setState(container, state, options) {
  var c = typeof container === 'string' ? document.querySelector(container) : container; if (!c) return;
  options = options || {};
  var isTable = c.tagName === 'TBODY', rows = isTable ? c.rows.length : c.children.length;
  if (state === 'ready' && !rows) state = 'empty';
  var b = stateBlocks(c), wrap = c.closest('.table-wrap') || c, empty = null;
  Object.keys(EMPTY_MAP).forEach(function (sel) { if (!empty && c.matches(sel)) empty = document.querySelector(EMPTY_MAP[sel]); });
  c.dataset.state = state;
  b.skeleton.hidden = state !== 'loading'; b.error.hidden = state !== 'error';
  if (state === 'error') { b.error.querySelector('[data-error-text]').textContent = options.message || 'We could not load this. Check your connection and try again.'; c._retry = options.retry || null; }
  // Tables keep their header row while empty; lists show only when they have rows
  wrap.classList.toggle('hidden', isTable ? (state === 'loading' || state === 'error') : state !== 'ready');
  if (empty) empty.classList.toggle('hidden', state !== 'empty');
  c.dispatchEvent(new CustomEvent('statechange', { detail: { state: state } }));
}
document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('[data-state]').forEach(stateBlocks);   // adds the hidden skeleton and error blocks
});
document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-retry]'); if (!b) return;
  var blk = b.closest('[data-state-error]'), c = blk && blk._container; if (!c) return;
  if (typeof c._retry === 'function') c._retry(); else c.dispatchEvent(new CustomEvent('retry'));
});

/* VoltCart admin base: password toggle, validation, sidebar, views, modal, toast, sorting. */
document.addEventListener('DOMContentLoaded', function () {
  function el(html) { var t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstChild; }

  // Show/hide password
  document.querySelectorAll('[data-toggle-pw]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = btn.parentElement.querySelector('input'), show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? '<i class="bi bi-eye-slash"></i>' : '<i class="bi bi-eye"></i>';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  // Form validation: <form data-validate data-next="page"> checks every .input[required].
  // Extra rules: input[data-min-value] (number above), input[data-whole] (whole number).
  document.querySelectorAll('form[data-validate]').forEach(function (form) {
    form.setAttribute('novalidate', '');
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var ok = true;
      form.querySelectorAll('.input[required]').forEach(function (i) {
        var v = i.value.trim(), bad = !v;
        if (!bad && i.type === 'email') bad = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
        if (!bad && i.dataset.minValue !== undefined) bad = !(parseFloat(v) > parseFloat(i.dataset.minValue));
        if (!bad && i.dataset.whole !== undefined) bad = !/^\d+$/.test(v);
        i.classList.toggle('invalid', bad); if (bad) ok = false;
      });
      if (!ok) { form.querySelector('.invalid').focus(); return; }
      // The login form goes to the backend (see submitAuth near the top of this file)
      if (form.dataset.auth) { submitAuth(form); return; }
      // data-api forms (category, product) are sent by the catalog code at the end of this file
      if (form.dataset.api !== undefined) { form.dispatchEvent(new CustomEvent('validsubmit')); return; }
      if (form.dataset.next) window.location.href = form.dataset.next;
      else { toast('Saved. This is a prototype, so nothing is stored.', 'success'); if (form.closest('.modal')) closeModals(); }
    });
    form.addEventListener('input', function (e) { e.target.classList.remove('invalid'); });
  });

  // Toast: toast("Message", "success" | "error")
  var wrap = el('<div class="toast-wrap" aria-live="polite"></div>'); document.body.appendChild(wrap);
  window.toast = function (msg, type) {
    var t = el('<div class="toast ' + (type || '') + '"><span></span></div>');
    t.firstChild.textContent = msg; wrap.appendChild(t); setTimeout(function () { t.remove(); }, 3500);
  };

  // Modal: open with data-open-modal="id", close with data-close-modal. Esc closes, Tab stays inside.
  var last = null;
  window.openModal = function (id) {
    var m = document.getElementById(id); if (!m) return;
    last = document.activeElement; m.hidden = false; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    var f = m.querySelector('input,select,textarea,button'); if (f) f.focus();
  };
  window.closeModals = function () { document.querySelectorAll('.modal').forEach(function (m) { m.hidden = true; }); if (last) last.focus(); };
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open-modal]'); if (o) openModal(o.dataset.openModal);
    if (e.target.closest('[data-close-modal]') || e.target.classList.contains('modal')) closeModals();
  });
  document.addEventListener('keydown', function (e) {
    var m = document.querySelector('.modal:not([hidden])');
    if (m) {
      if (e.key === 'Escape') return closeModals();
      if (e.key === 'Tab') {
        var f = m.querySelectorAll('input,select,textarea,button'); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
      return;
    }
    if (e.key === 'Escape') closeMenu();
    // "/" focuses the page search box
    var tag = document.activeElement.tagName;
    if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      var s = Array.prototype.filter.call(document.querySelectorAll('[data-search]'), function (x) { return x.offsetParent !== null; })[0]; if (s) { e.preventDefault(); s.focus(); }
    }
  });

  // Sidebar: mobile slide-in and desktop collapse
  var side = document.querySelector('.sidebar'), scrim = document.querySelector('.scrim');
  function closeMenu() { if (side) { side.classList.remove('open'); scrim.classList.remove('show'); } }
  document.querySelectorAll('[data-menu]').forEach(function (b) {
    b.addEventListener('click', function () { side.classList.add('open'); scrim.classList.add('show'); });
  });
  if (scrim) scrim.addEventListener('click', closeMenu);
  document.querySelectorAll('[data-collapse]').forEach(function (b) {
    b.addEventListener('click', function () { document.querySelector('.app').classList.toggle('collapsed'); });
  });

  // Views: <section data-view="orders"> shown when the hash is #orders. Updates title, breadcrumb and active link.
  var views = document.querySelectorAll('[data-view]');
  function showView() {
    if (!views.length) return;
    var name = location.hash.slice(1) || views[0].dataset.view;
    if (!document.querySelector('[data-view="' + name + '"]')) name = views[0].dataset.view;
    views.forEach(function (v) { v.classList.toggle('hidden', v.dataset.view !== name); });
    document.querySelectorAll('.side-nav a').forEach(function (a) {
      var on = a.getAttribute('href') === '#' + (document.querySelector('[data-view="' + name + '"]').dataset.nav || name); a.classList.toggle('active', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    var cur = document.querySelector('[data-view="' + name + '"]');
    document.querySelectorAll('[data-title]:not([data-view])').forEach(function (t) { t.textContent = cur.dataset.title || name; });
    closeMenu(); window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', showView); showView();

  // Sortable tables: click a th[data-sort] to sort rows by that column
  document.querySelectorAll('th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var table = th.closest('table'), body = table.tBodies[0], i = th.cellIndex, asc = !th.classList.contains('asc');
      table.querySelectorAll('th').forEach(function (h) { h.classList.remove('asc', 'desc'); });
      th.classList.add(asc ? 'asc' : 'desc');
      Array.prototype.slice.call(body.rows).sort(function (a, b) {
        return a.cells[i].textContent.localeCompare(b.cells[i].textContent, undefined, { numeric: true }) * (asc ? 1 : -1);
      }).forEach(function (r) { body.appendChild(r); });
    });
  });
});

/* ===== Step 2: image picker, specification rows, bulk select ===== */
(function () {
  // Image picker: click or drop files. Previews are shown; arrows reorder, x removes. data-image-picker on the wrapper.
  document.querySelectorAll('[data-image-picker]').forEach(function (box) {
    var zone = box.querySelector('.dropzone'), input = box.querySelector('input[type=file]'), list = box.querySelector('.thumbs');
    // One preview tile. Chosen files keep their File (li._file); saved images keep their url (li.dataset.url).
    function thumb(src) {
      var li = document.createElement('li'); li.className = 'thumb';
      li.innerHTML = '<img alt=""><div><button type="button" data-mv="-1" aria-label="Move earlier"><i class="bi bi-arrow-left"></i></button>' +
        '<button type="button" data-mv="1" aria-label="Move later"><i class="bi bi-arrow-right"></i></button>' +
        '<button type="button" data-rm aria-label="Remove image"><i class="bi bi-x-lg"></i></button></div>';
      li.querySelector('img').src = src; return li;
    }
    box.addExisting = function (url) { var li = thumb(url); li.dataset.url = url; list.appendChild(li); };
    function add(files) {
      Array.prototype.forEach.call(files, function (f) {
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast('Use JPG, PNG or WebP images.', 'error'); return; }
        if (f.size > 2 * 1024 * 1024) { toast('Images must be 2 MB or smaller.', 'error'); return; }
        if (list.children.length >= 8) { toast('You can add up to 8 images.', 'error'); return; }
        var li = thumb(URL.createObjectURL(f)); li._file = f; list.appendChild(li);
      });
    }
    input.addEventListener('change', function () { add(input.files); input.value = ''; });
    ['dragover', 'dragenter'].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.remove('over'); }); });
    zone.addEventListener('drop', function (e) { e.preventDefault(); add(e.dataTransfer.files); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest('.thumb'); if (!li) return;
      if (e.target.closest('[data-rm]')) li.remove();
      var mv = e.target.closest('[data-mv]');
      if (mv) { var n = +mv.dataset.mv; if (n < 0 && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
        if (n > 0 && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li); }
    });
  });

  // Specification rows: [data-add-spec] clones the row template, [data-rm-spec] removes a row
  document.addEventListener('click', function (e) {
    var add = e.target.closest('[data-add-spec]');
    if (add) { var t = document.getElementById('tpl-spec-row'); document.getElementById('spec-rows').appendChild(t.content.cloneNode(true)); }
    var rm = e.target.closest('[data-rm-spec]'); if (rm) rm.closest('.spec-row').remove();
  });

  // Bulk select: header checkbox [data-select-all] selects every .row-check in the same table
  document.querySelectorAll('[data-select-all]').forEach(function (all) {
    var table = all.closest('table'), bar = document.querySelector(all.dataset.selectAll);
    function sync() { var n = table.querySelectorAll('.row-check:checked').length; bar.hidden = !n; bar.querySelector('[data-count]').textContent = n + ' selected'; }
    all.addEventListener('change', function () { table.querySelectorAll('.row-check').forEach(function (c) { c.checked = all.checked; }); sync(); });
    table.addEventListener('change', function (e) { if (e.target.classList.contains('row-check')) sync(); });
  });
})();

/* ===== Step 3: order tabs, status control, printing ===== */
(function () {
  // Status tabs: marks the chosen tab and keeps its value in data-active-status for later filtering
  document.querySelectorAll('[data-status-tabs]').forEach(function (bar) {
    bar.addEventListener('click', function (e) {
      var t = e.target.closest('.tab'); if (!t) return;
      bar.querySelectorAll('.tab').forEach(function (b) { b.classList.remove('active'); });
      t.classList.add('active'); bar.dataset.activeStatus = t.dataset.status;
    });
  });

  // Order status control. Steps run in order; only the NEXT step is offered.
  var STEPS = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];
  var select = document.querySelector('[data-order-status]'), saveBtn = document.querySelector('[data-save-status]');
  // Call setOrderStatus("pending") when an order is loaded. Call setOrderStatus("") to clear.
  window.setOrderStatus = function (current) {
    var i = STEPS.indexOf(current);
    document.querySelectorAll('[data-order-steps] li').forEach(function (li, n) {
      li.classList.toggle('done', n < i); li.classList.toggle('current', n === i);
    });
    if (!select) return;
    select.innerHTML = '';
    var next = STEPS[i + 1], opt = document.createElement('option');
    opt.value = i < 0 ? '' : next || ''; opt.textContent = i < 0 ? 'No order selected' : next ? next.charAt(0).toUpperCase() + next.slice(1) : 'Order is complete';
    select.appendChild(opt); select.disabled = saveBtn.disabled = i < 0 || !next;
  };
  if (saveBtn) saveBtn.addEventListener('click', function () { toast('Status updated. This is a prototype, so nothing is stored.', 'success'); });

  // Print the invoice or the packing slip (only that layout shows in the print preview)
  document.querySelectorAll('[data-print]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.body.classList.add('print-' + b.dataset.print); window.print();
    });
  });
  window.addEventListener('afterprint', function () { document.body.classList.remove('print-invoice', 'print-packing'); });

  // Generic: data-toast="message" on a button shows that message
  document.addEventListener('click', function (e) { var t = e.target.closest('[data-toast]'); if (t) toast(t.dataset.toast); });
})();

/* ===== Step 1: customers, coupons, banners ===== */
(function () {
  if (!document.getElementById('drawer-customer')) return;   // these views only exist on panel.html

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* --- Drawer: open with [data-open-drawer="id"], close with [data-close-drawer], the scrim or Esc. Tab stays inside. --- */
  var scrimEl = $('#drawer-scrim'), drawerFrom = null;
  window.openDrawer = function (id) {
    var d = document.getElementById(id); if (!d) return;
    drawerFrom = document.activeElement; d.classList.add('open'); scrimEl.classList.add('show');
    var f = d.querySelector('button:not([disabled])'); if (f) f.focus();
  };
  window.closeDrawers = function () {
    all('.drawer.open').forEach(function (d) { d.classList.remove('open'); });
    scrimEl.classList.remove('show');
    if (drawerFrom) { drawerFrom.focus(); drawerFrom = null; }
  };
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open-drawer]'); if (o) openDrawer(o.dataset.openDrawer);
    if (e.target.closest('[data-close-drawer]') || e.target === scrimEl) closeDrawers();
    // Links such as "Create a coupon" jump to the hash and focus a field
    var fl = e.target.closest('[data-focus]');
    if (fl) { var t = document.getElementById(fl.dataset.focus); if (t) { e.preventDefault(); t.scrollIntoView({ block: 'center' }); t.focus(); } }
  });
  document.addEventListener('keydown', function (e) {
    var d = $('.drawer.open'); if (!d || $('.modal:not([hidden])')) return;   // an open modal handles its own keys
    if (e.key === 'Escape') return closeDrawers();
    if (e.key !== 'Tab') return;
    var f = all('button:not([disabled]),a[href],input,select,textarea', d); if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  /* --- Customers: search and status filter. No customers exist yet, so any filter shows "No results". ---
     With a backend: read q and status here and call API.customers (see the API object at the top). */
  var cForm = $('#customer-filter'), cBody = $('[data-customer-list]');
  var cEmpty = $('[data-customers-empty]'), cNone = $('[data-customers-none]');
  function syncCustomers() {
    var q = cForm.elements.q.value.trim().toLowerCase(), s = cForm.elements.status.value, shown = 0;
    all('tr', cBody).forEach(function (r) {
      var ok = (!q || r.textContent.toLowerCase().indexOf(q) > -1) && (!s || r.dataset.status === s);
      r.classList.toggle('hidden', !ok); if (ok) shown++;
    });
    var has = cBody.rows.length > 0, filtered = !!(q || s);
    cNone.classList.toggle('hidden', !(filtered && !shown));
    cEmpty.classList.toggle('hidden', has || filtered);
  }
  cForm.addEventListener('submit', function (e) { e.preventDefault(); syncCustomers(); });
  cForm.elements.status.addEventListener('change', syncCustomers);
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-clear-customer-filters]')) return;
    cForm.reset(); syncCustomers();
  });
  syncCustomers();

  /* --- Block / unblock. Call setCustomerStatus("active" | "blocked") when a customer is loaded into the drawer,
         setCustomerStatus("") to clear it. The button asks for confirmation, then toggles. --- */
  var drawer = $('#drawer-customer'), blockBtn = $('[data-block-toggle]'), badge = $('[data-cust-status]');
  window.setCustomerStatus = function (status) {
    drawer.dataset.status = status;
    badge.textContent = status ? status.charAt(0).toUpperCase() + status.slice(1) : '-';
    badge.className = 'status' + (status === 'active' ? ' success' : status === 'blocked' ? ' danger' : '');
    var blocked = status === 'blocked';
    blockBtn.disabled = !status;
    blockBtn.classList.toggle('btn-danger', !blocked);
    blockBtn.querySelector('span').textContent = blocked ? 'Unblock customer' : 'Block customer';
    blockBtn.querySelector('i').className = blocked ? 'bi bi-check-circle' : 'bi bi-slash-circle';
    $('[data-customer-none]').classList.toggle('hidden', !!status);
  };
  setCustomerStatus('');
  blockBtn.addEventListener('click', function () {
    var blocked = drawer.dataset.status === 'blocked';
    $('[data-block-title]').textContent = blocked ? 'Unblock this customer?' : 'Block this customer?';
    $('[data-block-text]').textContent = blocked ? 'The customer will be able to sign in and place orders again.' : 'A blocked customer cannot sign in or place orders.';
    openModal('modal-block');
  });
  $('[data-confirm-block]').addEventListener('click', function () {
    var next = drawer.dataset.status === 'blocked' ? 'active' : 'blocked';
    setCustomerStatus(next); closeModals();
    toast('Prototype: the customer is not really ' + (next === 'blocked' ? 'blocked.' : 'unblocked.'), 'success');
  });

  /* --- Extra form rules. admin.js already checks required fields; these run first (capture phase) and only
         check fields that have a value. A failed check stops the submit and shows its own message. --- */
  function setErr(input, msg) {
    var span = input.parentNode.querySelector('.error-msg'); if (!span) return;
    if (!span.dataset.def) span.dataset.def = span.textContent;
    span.textContent = msg || span.dataset.def;
  }
  function addRules(form, rules) {
    form.addEventListener('submit', function (e) {
      var first = null;
      rules.forEach(function (r) {
        var input = form.elements[r.name], v = input.value.trim();
        var msg = v ? r.check(v, form) : '';
        if (msg) { input.classList.add('invalid'); setErr(input, msg); if (!first) first = input; }
        else setErr(input, '');
      });
      if (first) { e.preventDefault(); e.stopImmediatePropagation(); first.focus(); }
    }, true);
  }

  window.addFormRules = addRules;   // shared with the step 2 views below
  // Coupons: code in capitals, percent capped at 100, end date not before start date
  var cp = $('[data-coupon-form]');
  cp.elements.code.addEventListener('input', function () { this.value = this.value.toUpperCase(); });
  cp.elements.type.addEventListener('change', function () {
    $('[data-value-label]').textContent = this.value === 'percent' ? 'Value (%)' : this.value === 'fixed' ? 'Value (amount)' : 'Value';
  });
  addRules(cp, [
    { name: 'code', check: function (v) { return /^[A-Z0-9-]{3,20}$/.test(v) ? '' : 'Use 3 to 20 capital letters, numbers or hyphens.'; } },
    { name: 'value', check: function (v, f) { return f.elements.type.value === 'percent' && parseFloat(v) > 100 ? 'A percent value cannot be above 100.' : ''; } },
    { name: 'min_order', check: function (v) { return parseFloat(v) >= 0 ? '' : 'Enter 0 or more.'; } },
    { name: 'end_date', check: function (v, f) { var s = f.elements.start_date.value; return s && v < s ? 'The end date must be on or after the start date.' : ''; } },
    { name: 'usage_limit', check: function (v) { return /^[1-9]\d*$/.test(v) ? '' : 'Enter a whole number of 1 or more.'; } }
  ]);

  // Banners: image preview, link check, active switch text
  var bn = $('[data-banner-form]'), prev = $('[data-banner-preview]'), img = prev.querySelector('img'), ph = prev.querySelector('.banner-ph');
  var MAX = 2 * 1024 * 1024;
  function showPreview(file) {
    if (img.src && img.src.indexOf('blob:') === 0) URL.revokeObjectURL(img.src);
    if (file) { img.src = URL.createObjectURL(file); img.alt = 'Preview of the chosen banner image'; }
    else { img.removeAttribute('src'); img.alt = ''; }
    img.hidden = !file; ph.hidden = !!file;
  }
  bn.elements.image.addEventListener('change', function () {
    var f = this.files[0];
    if (f && (!/^image\//.test(f.type) || f.size > MAX)) { this.value = ''; this.classList.add('invalid'); showPreview(null); toast('Choose an image file up to 2 MB.', 'error'); return; }
    showPreview(f || null);
  });
  bn.addEventListener('reset', function () { showPreview(null); setTimeout(syncToggle, 0); });
  addRules(bn, [{ name: 'link', check: function (v) { return /^(https?:\/\/\S+|\/\S*)$/.test(v) ? '' : 'Start the link with https:// or /.'; } }]);
  var sw = bn.elements.status;
  function syncToggle() { $('[data-toggle-text]', bn).textContent = sw.checked ? 'On' : 'Off'; }
  sw.addEventListener('change', syncToggle); syncToggle();
})();

/* ===== Step 2: reports, staff, activity, settings ===== */
(function () {
  if (!document.getElementById('report-range')) return;   // these views only exist on panel.html

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function msg(input, text) {   // swap the error text next to a field (the default text is kept in data-def)
    var span = input.parentNode.querySelector('.error-msg'); if (!span) return;
    if (!span.dataset.def) span.dataset.def = span.textContent;
    span.textContent = text || span.dataset.def;
  }

  /* --- Reports: the preset fills both dates. Apply only checks them; there is no data to load yet.
         With a backend: read start_date and end_date here and call API.reports. --- */
  var rf = $('#report-range'), from = rf.elements.start_date, to = rf.elements.end_date;
  function iso(d) { var m = d.getMonth() + 1, n = d.getDate(); return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (n < 10 ? '0' : '') + n; }
  rf.elements.preset.addEventListener('change', function () {
    var days = +this.value; if (!days) return;
    var end = new Date(), start = new Date(); start.setDate(end.getDate() - days);
    from.value = iso(start); to.value = iso(end);
    from.classList.remove('invalid'); to.classList.remove('invalid');
  });
  [from, to].forEach(function (i) { i.addEventListener('change', function () { rf.elements.preset.value = ''; i.classList.remove('invalid'); }); });
  rf.addEventListener('submit', function (e) {
    e.preventDefault();
    var bad = null;
    [from, to].forEach(function (i) {
      var b = !i.value; msg(i, '');
      if (!b && i === to && from.value && to.value < from.value) { b = true; msg(i, 'The end date must be on or after the start date.'); }
      i.classList.toggle('invalid', b); if (b && !bad) bad = i;
    });
    if (bad) { bad.focus(); return; }
    toast('Prototype: there is no report data to load yet.');
  });

  /* --- Staff permissions: a header box ticks its whole column and follows the rows --- */
  document.addEventListener('change', function (e) {
    var h = e.target.closest('[data-col-all]');
    if (h) { all('[data-perm="' + h.dataset.colAll + '"]').forEach(function (c) { c.checked = h.checked; }); return; }
    var c = e.target.closest('[data-perm]');
    if (c) { var col = all('[data-perm="' + c.dataset.perm + '"]'), head = $('[data-col-all="' + c.dataset.perm + '"]'); head.checked = col.every(function (x) { return x.checked; }); }
  });
  var pf = $('[data-perm-table]').closest('form');
  pf.addEventListener('reset', function () { all('[data-col-all]').forEach(function (h) { h.checked = false; }); });

  /* --- Activity log filter. No rows exist yet, so any filter shows "No results".
         With a backend: read q, action, start_date, end_date here and call API.activity. --- */
  var af = $('#activity-filter'), abody = $('[data-activity-list]'), aEmpty = $('[data-activity-empty]'), aNone = $('[data-activity-none]');
  function syncActivity() {
    var q = af.elements.q.value.trim().toLowerCase(), act = af.elements.action.value, a = af.elements.start_date.value, b = af.elements.end_date.value, shown = 0;
    all('tr', abody).forEach(function (r) {
      var d = r.dataset.date || '';
      var ok = (!q || r.textContent.toLowerCase().indexOf(q) > -1) && (!act || r.dataset.action === act) && (!a || d >= a) && (!b || d <= b);
      r.classList.toggle('hidden', !ok); if (ok) shown++;
    });
    var has = abody.rows.length > 0, filtered = !!(q || act || a || b);
    aNone.classList.toggle('hidden', !(filtered && !shown));
    aEmpty.classList.toggle('hidden', has || filtered);
  }
  af.addEventListener('submit', function (e) { e.preventDefault(); syncActivity(); });
  af.elements.action.addEventListener('change', syncActivity);
  document.addEventListener('click', function (e) { if (e.target.closest('[data-clear-activity-filters]')) { af.reset(); syncActivity(); } });
  syncActivity();

  /* --- Settings: extra checks (admin.js already checks required fields; these only check filled fields) --- */
  var rules = window.addFormRules;
  rules($('[data-profile-form]'), [
    { name: 'phone', check: function (v) { return /^[0-9+\-\s]{7,15}$/.test(v) ? '' : 'Enter a valid phone number (7 to 15 digits).'; } },
    { name: 'pincode', check: function (v) { return /^[0-9]{6}$/.test(v) ? '' : 'Enter a 6-digit pincode.'; } }
  ]);
  rules($('[data-tax-form]'), [
    { name: 'tax_rate', check: function (v) { var n = parseFloat(v); return n >= 0 && n <= 100 ? '' : 'Enter a rate from 0 to 100.'; } },
    { name: 'shipping_fee', check: function (v) { return parseFloat(v) >= 0 ? '' : 'Enter 0 or more.'; } },
    { name: 'free_shipping_min', check: function (v) { return parseFloat(v) >= 0 ? '' : 'Enter 0 or more.'; } }
  ]);
  rules($('[data-password-form]'), [
    { name: 'password', check: function (v) { return v.length >= 8 ? '' : 'Use at least 8 characters.'; } },
    { name: 'confirm_password', check: function (v, f) { return v === f.elements.password.value ? '' : 'Passwords do not match.'; } }
  ]);

  // Notification toggles: nothing is stored in the prototype
  all('[data-notify]').forEach(function (box) {
    box.addEventListener('change', function () { toast('Prototype: this preference is not stored.'); });
  });
})();


/* ===== Step 1 (admin views): products, product form, categories ===== */
(function () {
  if (!document.getElementById('product-filter')) return;   // these views only exist on panel.html

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* --- Products: the search and filters are sent to the server (loadProducts, at the end of this file).
         This block only shows the right empty card. Rows carry data-category (category id) and data-status. --- */
  var pf = $('#product-filter'), pBody = $('[data-product-list]');
  var pEmpty = $('[data-products-empty]'), pNone = $('[data-products-none]');
  // Shows the right empty card after the list is drawn. The search itself runs on the server (see the catalog code at the end).
  window.syncProducts = function syncProducts() {
    var has = pBody.rows.length > 0, filtered = !!(pf.elements.q.value.trim() || pf.elements.category.value || pf.elements.status.value);
    pNone.classList.toggle('hidden', !(filtered && !has));
    pEmpty.classList.toggle('hidden', has || filtered);
  };
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-clear-product-filters]')) { pf.reset(); if (window.loadProducts) loadProducts(); else syncProducts(); }
  });
  syncProducts();

  /* --- "No categories yet" hint under a category select that has only its blank option.
         Call syncCategoryHints() after you fill the selects from the backend. --- */
  window.syncCategoryHints = function () {
    all('[data-category-select]').forEach(function (sel) {
      var field = sel.closest('.field'), hint = field && field.querySelector('[data-no-categories]');
      if (hint) hint.classList.toggle('hidden', sel.options.length > 1);
    });
  };
  syncCategoryHints();

  /* --- Product form --- */
  var form = $('[data-product-form]');
  window.addFormRules(form, [
    { name: 'name', check: function (v) { return v.length >= 2 ? '' : 'Enter at least 2 characters.'; } },
    { name: 'price', check: function (v) { return /^\d+(\.\d{1,2})?$/.test(v) ? '' : 'Use up to 2 decimal places.'; } }
  ]);
  // Call setProductFormMode("edit") when a product is loaded into the form, "add" for a blank form
  window.setProductFormMode = function (mode) {
    $('[data-product-form-title]').textContent = mode === 'edit' ? 'Edit product' : 'Add product';
  };
  // Clear removes previews, specification rows and error marks too
  form.addEventListener('reset', function () {
    all('.thumb img', form).forEach(function (i) { if (i.src.indexOf('blob:') === 0) URL.revokeObjectURL(i.src); });
    $('.thumbs', form).innerHTML = ''; $('#spec-rows').innerHTML = '';
    all('.invalid', form).forEach(function (i) { i.classList.remove('invalid'); });
  });
  // After "Add specification" (handled in the image picker block above) move focus into the new row
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-add-spec]')) return;
    var rows = all('#spec-rows .spec-row'), last = rows[rows.length - 1];
    if (last) last.querySelector('input').focus();
  });

  /* --- Categories: add / edit modal, reorder, empty state --- */
  var cList = $('[data-category-list]'), cEmpty = $('[data-categories-empty]'), cForm = $('#category-form');
  window.syncCategories = function () {
    var rows = all('.cat-item', cList), has = rows.length > 0;
    cList.classList.toggle('hidden', !has); cEmpty.classList.toggle('hidden', has);
    rows.forEach(function (li, i) {
      var up = li.querySelector('[data-cat-move="-1"]'), down = li.querySelector('[data-cat-move="1"]');
      if (up) up.disabled = i === 0;
      if (down) down.disabled = i === rows.length - 1;
    });
  };
  syncCategories();
  cList.addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat-move]'); if (!b || b.disabled) return;
    var li = b.closest('.cat-item'), dir = +b.dataset.catMove;
    if (dir < 0 && li.previousElementSibling) cList.insertBefore(li, li.previousElementSibling);
    if (dir > 0 && li.nextElementSibling) cList.insertBefore(li.nextElementSibling, li);
    syncCategories();
    var again = li.querySelector('[data-cat-move="' + dir + '"]');
    (again && !again.disabled ? again : li.querySelector('[data-cat-move="' + (-dir) + '"]')).focus();
    cList.dispatchEvent(new CustomEvent('reordered'));   // the catalog code saves the new order
  });
  // The Add and Edit buttons set the modal title. Add starts with a blank form.
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-category-mode]'); if (!b) return;
    var edit = b.dataset.categoryMode === 'edit';
    $('#cm-title').textContent = edit ? 'Edit category' : 'Add category';
    $('[data-category-submit]').textContent = edit ? 'Save changes' : 'Add category';
    if (!edit) { cForm.reset(); cForm.dataset.categoryId = ''; }
    all('.invalid', cForm).forEach(function (i) { i.classList.remove('invalid'); });
  });
})();


/* ===== Step 2 (admin views): orders, order detail, inventory ===== */
(function () {
  if (!document.getElementById('order-filter')) return;   // these views only exist on panel.html

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* --- Orders: status tab, order ID search and date range. No orders exist yet, so any filter shows "No results".
         With a backend: read the active status, q, start_date and end_date here and call API.orders.
         Rows carry data-order-id, data-status and data-date="YYYY-MM-DD". --- */
  var of = $('#order-filter'), tabs = $('[data-status-tabs]'), oBody = $('[data-order-list]');
  var oEmpty = $('[data-orders-empty]'), oNone = $('[data-orders-none]');
  function syncOrders() {
    var st = tabs.dataset.activeStatus || '', q = of.elements.q.value.trim().toLowerCase();
    var a = of.elements.start_date.value, b = of.elements.end_date.value, shown = 0;
    all('tr', oBody).forEach(function (r) {
      var d = r.dataset.date || '';
      var ok = (!st || r.dataset.status === st) && (!q || (r.dataset.orderId || '').toLowerCase().indexOf(q) > -1) && (!a || d >= a) && (!b || d <= b);
      r.classList.toggle('hidden', !ok); if (ok) shown++;
    });
    var has = oBody.rows.length > 0, filtered = !!(st || q || a || b);
    oNone.classList.toggle('hidden', !(filtered && !shown));
    oEmpty.classList.toggle('hidden', has || filtered);
  }
  of.addEventListener('submit', function (e) {
    e.preventDefault();
    var a = of.elements.start_date, b = of.elements.end_date;
    if (a.value && b.value && b.value < a.value) { b.focus(); toast('The end date must be on or after the start date.', 'error'); return; }
    syncOrders();
  });
  // The status tab handler in the step 3 block above sets data-active-status first; this runs after it
  tabs.addEventListener('click', function (e) {
    var t = e.target.closest('.tab'); if (!t) return;
    all('.tab', tabs).forEach(function (b) { b.setAttribute('aria-selected', String(b === t)); });
    syncOrders();
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-clear-order-filters]')) return;
    of.reset(); tabs.dataset.activeStatus = '';
    all('.tab', tabs).forEach(function (b, i) { b.classList.toggle('active', i === 0); b.setAttribute('aria-selected', String(i === 0)); });
    syncOrders();
  });
  syncOrders();

  /* --- Order detail: no order is loaded yet, so the stepper and status control start empty.
         With a backend: call setOrderStatus(order.status) after loading an order and fill the [data-od] fields
         (ref, name, email, phone, date, address, city, state, pincode). Use fillOrderDetail(order) below. --- */
  var detail = $('[data-view="order-detail"]');
  setOrderStatus('');
  window.fillOrderDetail = function (order) {
    order = order || {};
    detail.dataset.orderId = order.id || ''; detail.dataset.status = order.status || '';
    all('[data-od]', detail).forEach(function (el) {
      var v = order[el.dataset.od]; el.textContent = v ? v : '-';
    });
    $('[data-order-ref]', detail).textContent = order.id || '-';
    $('[data-order-none]', detail).classList.toggle('hidden', !!order.id);
    setOrderStatus(order.status || '');
  };
  fillOrderDetail(null);

  /* --- Inventory: search and stock level filter. No products exist yet, so any filter shows "No results".
         Rows carry data-level ("ok", "low" or "out"). With a backend: call API.inventory (see the API object). --- */
  var inv = $('#inventory-filter'), iBody = $('[data-inventory-list]');
  var iEmpty = $('[data-inventory-empty]'), iNone = $('[data-inventory-none]');
  function syncInventory() {
    var q = inv.elements.q.value.trim().toLowerCase(), lv = inv.elements.level.value, shown = 0;
    all('tr', iBody).forEach(function (r) {
      var ok = (!q || r.textContent.toLowerCase().indexOf(q) > -1) && (!lv || r.dataset.level === lv);
      r.classList.toggle('hidden', !ok); if (ok) shown++;
    });
    var has = iBody.rows.length > 0, filtered = !!(q || lv);
    iNone.classList.toggle('hidden', !(filtered && !shown));
    iEmpty.classList.toggle('hidden', has || filtered);
  }
  inv.addEventListener('submit', function (e) { e.preventDefault(); syncInventory(); });
  inv.elements.level.addEventListener('change', syncInventory);
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-clear-inventory-filters]')) { inv.reset(); syncInventory(); }
  });
  syncInventory();

  // Update stock modal: the row button sets the product name and clears the field
  var stockForm = $('#stock-form');
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open-modal="modal-stock"]'); if (!b) return;
    var row = b.closest('tr');
    stockForm.reset(); stockForm.elements.stock.classList.remove('invalid');
    stockForm.dataset.productId = row ? row.dataset.productId || '' : '';
    $('[data-stock-product]').textContent = row && $('[data-inv-name]', row) && $('[data-inv-name]', row).textContent || 'Choose a product from the inventory list.';
  });
})();

/* ===== Buttons inside row templates: coupon, banner and staff actions =====
   These buttons only exist once a backend fills a list from a template, so the handlers are delegated (they work for rows added later).
   With a backend: call apiFetch(API.coupons + '/' + id, { method: 'DELETE' }) (or banners / staff) and remove the row only when it succeeds. */
(function () {
  var kinds = {
    '[data-cp-delete]': { row: 'tr', label: 'coupon' },
    '[data-bn-delete]': { row: 'article', label: 'banner' },
    '[data-st-remove]': { row: 'tr', label: 'team member' }
  };
  document.addEventListener('click', function (e) {
    var edit = e.target.closest('[data-cp-edit]');
    if (edit) {
      // Copy the code from the row into the coupon form and jump to it
      var tr = edit.closest('tr'), code = tr && tr.querySelector('[data-cp-code]'), field = document.getElementById('cp-code');
      if (field) { if (code) field.value = code.textContent.trim(); field.scrollIntoView({ block: 'center' }); field.focus(); }
      return;
    }
    Object.keys(kinds).forEach(function (sel) {
      var b = e.target.closest(sel); if (!b) return;
      var k = kinds[sel], row = b.closest(k.row), list = row && row.parentElement;
      if (!row || !window.confirm('Remove this ' + k.label + '?')) return;
      row.remove(); setState(list, 'ready'); toast('Removed.');
    });
  });
})();

/* ===== Catalog: categories and products, connected to the backend =====
   Loads with apiFetch + setState + fromTemplate (see the notes at the top of this file), saves forms that have data-api,
   and handles the delete confirms (data-confirm-delete). Runs only on panel.html with a saved session. */
(function () {
  var pf = document.getElementById('product-filter');
  if (!pf || !Session.token()) return;

  var CURRENCY = 'INR';                                   // change to your store currency code, e.g. 'USD'
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY });
  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  var cList = $('[data-category-list]'), cForm = $('#category-form');
  var pBody = $('[data-product-list]'), pForm = $('[data-product-form]');
  var categories = [], products = {};                     // the loaded lists (products by id, used by the edit form)
  var pending = { category: null, product: null };        // id waiting in a delete confirm
  var editingId = null;                                   // set by an Edit link, read when the product form opens

  // Text for a failed load (apiFetch had no toast: quiet). The error block has a "Try again" button.
  function loadError(e) { return e && e.status === 0 ? 'Could not reach the server. Check that it is running.' : (e && e.message) || 'Something went wrong.'; }
  function busy(form, on) { all('[type=submit]', form).forEach(function (b) { b.disabled = on; }); }

  /* ---------------- Categories ---------------- */
  function fillCategorySelects() {
    all('[data-category-select]').forEach(function (sel) {
      var keep = sel.value;
      while (sel.options.length > 1) sel.remove(1);        // keep the first "All / Choose" option
      categories.forEach(function (c) { var o = document.createElement('option'); o.value = c.id; o.textContent = c.name; sel.appendChild(o); });
      sel.value = keep;
    });
    syncCategoryHints();
  }
  function loadCategories() {
    setState(cList, 'loading');
    return apiFetch(API.categories, { quiet: true }).then(function (list) {
      categories = list; cList.innerHTML = '';
      list.forEach(function (c) {
        var li = fromTemplate('tpl-category-row'); li.dataset.categoryId = c.id;
        li.querySelector('[data-cat-name]').textContent = c.name;
        li.querySelector('[data-cat-desc]').textContent = c.description;
        li.querySelector('[data-cat-count]').textContent = c.product_count + (c.product_count === 1 ? ' product' : ' products');
        cList.appendChild(li);
      });
      setState(cList, 'ready'); syncCategories(); fillCategorySelects();
    }).catch(function (e) { setState(cList, 'error', { message: loadError(e), retry: loadCategories }); });
  }
  function category(id) { return categories.filter(function (c) { return String(c.id) === String(id); })[0]; }

  // Add or edit: the modal form is sent here after it passes the checks
  cForm.addEventListener('validsubmit', function () {
    var id = cForm.dataset.categoryId;
    busy(cForm, true);
    apiFetch(id ? API.categories + '/' + id : API.categories, { method: id ? 'PATCH' : 'POST', body: { name: cForm.elements['name'].value.trim(), description: cForm.elements.description.value.trim() } })
      .then(function () { closeModals(); toast(id ? 'Category saved.' : 'Category added.', 'success'); return loadCategories(); })
      .catch(function () {})                                // apiFetch showed the error (for example a duplicate name)
      .then(function () { busy(cForm, false); });
  });
  cList.addEventListener('click', function (e) {
    var edit = e.target.closest('[data-category-mode="edit"]'), del = e.target.closest('[data-open-modal="modal-delete-category"]');
    var li = e.target.closest('.cat-item'), c = li && category(li.dataset.categoryId);
    if (edit && c) { cForm.dataset.categoryId = c.id; cForm.elements['name'].value = c.name; cForm.elements.description.value = c.description; }
    if (del && c) { pending.category = c.id; $('#dcat-title').textContent = 'Delete “' + c.name + '”?'; }
  });
  cList.addEventListener('reordered', function () {         // the up and down buttons were used
    var ids = all('.cat-item', cList).map(function (li) { return +li.dataset.categoryId; });
    apiFetch(API.categories + '/reorder', { method: 'PATCH', body: { ids: ids } })
      .then(function () { toast('Order saved.', 'success'); }).catch(loadCategories);   // on a failure, show the saved order again
  });

  /* ---------------- Products ---------------- */
  var seq = 0;                                              // only the newest search may draw its answer
  function productRow(p) {
    var tr = fromTemplate('tpl-product-row'); tr.dataset.productId = p.id; tr.dataset.category = p.category; tr.dataset.status = p.status;
    tr.querySelector('[data-product-name]').textContent = p.name;
    tr.querySelector('[data-product-category]').textContent = p.category_name;
    tr.querySelector('[data-product-price]').textContent = money.format(p.price);
    tr.querySelector('[data-product-stock]').textContent = p.stock;
    var badge = tr.querySelector('[data-product-status]');
    badge.textContent = p.status === 'active' ? 'Active' : 'Inactive'; badge.className = 'status ' + (p.status === 'active' ? 'success' : 'warning');
    if (p.images[0]) { var img = document.createElement('img'); img.alt = ''; img.src = p.images[0]; tr.querySelector('.prod-thumb').replaceChildren(img); }
    return tr;
  }
  function resetBulk() { var h = $('[data-select-all]'); if (h) h.checked = false; $('#product-bulk').hidden = true; }
  window.loadProducts = function loadProducts() {
    var q = new URLSearchParams(), f = pf.elements, mine = ++seq;
    if (f.q.value.trim()) q.set('q', f.q.value.trim());
    if (f.category.value) q.set('category', f.category.value);
    if (f.status.value) q.set('status', f.status.value);
    $('[data-products-none]').classList.add('hidden'); setState(pBody, 'loading');
    return apiFetch(API.products + (q.toString() ? '?' + q : ''), { quiet: true }).then(function (data) {
      if (mine !== seq) return;
      products = {}; pBody.innerHTML = '';
      data.items.forEach(function (p) { products[p.id] = p; pBody.appendChild(productRow(p)); });
      setState(pBody, 'ready'); syncProducts(); resetBulk();
      if (data.total > data.items.length) toast('Showing the newest ' + data.items.length + ' of ' + data.total + ' products. Narrow the search to see the rest.');
    }).catch(function (e) { if (mine === seq) setState(pBody, 'error', { message: loadError(e), retry: loadProducts }); });
  };
  var timer; pf.addEventListener('submit', function (e) { e.preventDefault(); loadProducts(); });
  pf.elements.q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(loadProducts, 300); });   // search as you type
  pf.elements.category.addEventListener('change', loadProducts);
  pf.elements.status.addEventListener('change', loadProducts);

  // Edit links open the form with that product. Any other link to the form (Add product) opens a blank one.
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href="#product-form"]'); if (!a) return;
    var tr = a.closest('tr'); editingId = tr && tr.dataset.productId ? tr.dataset.productId : null;
  });
  pBody.addEventListener('click', function (e) {
    var del = e.target.closest('[data-open-modal="modal-delete-product"]'), tr = e.target.closest('tr');
    if (del && tr && products[tr.dataset.productId]) { pending.product = tr.dataset.productId; $('#dprod-title').textContent = 'Delete “' + products[pending.product].name + '”?'; }
  });

  function addSpecRow(name, value) {
    $('#spec-rows').appendChild($('#tpl-spec-row').content.cloneNode(true));
    var rows = all('#spec-rows .spec-row'), last = rows[rows.length - 1];
    last.querySelector('[name=spec_name]').value = name; last.querySelector('[name=spec_value]').value = value;
  }
  function fillProductForm(p) {
    var f = pForm.elements;
    pForm.dataset.productId = p.id; setProductFormMode('edit');
    f['name'].value = p.name; f.description.value = p.description; f.category.value = p.category; f.status.value = p.status;
    f.price.value = p.price; f.stock.value = p.stock;
    p.images.forEach(function (url) { $('[data-image-picker]', pForm).addExisting(url); });
    p.specs.forEach(function (sp) { addSpecRow(sp.name, sp.value); });
  }
  function openProductForm() {
    var id = editingId; editingId = null;
    pForm.reset(); pForm.dataset.productId = ''; setProductFormMode('add');   // reset also clears images and specification rows
    if (!id || !products[id]) return;
    if (categories.length) fillProductForm(products[id]); else loadCategories().then(function () { fillProductForm(products[id]); });
  }

  // Save: one multipart request with the fields, the specifications and the images in their final order
  pForm.addEventListener('validsubmit', function () {
    var id = pForm.dataset.productId, f = pForm.elements, fd = new FormData(), order = [];
    ['name', 'description', 'category', 'price', 'stock', 'status'].forEach(function (k) { fd.append(k, f[k].value.trim()); });
    fd.append('specs', JSON.stringify(all('#spec-rows .spec-row', pForm).map(function (r) {
      return { name: r.querySelector('[name=spec_name]').value, value: r.querySelector('[name=spec_value]').value };
    })));
    all('.thumb', pForm).forEach(function (li) {            // order of the tiles = order of the images
      if (li._file) { fd.append('images', li._file, li._file.name); order.push('new'); } else order.push(li.dataset.url);
    });
    fd.append('image_order', JSON.stringify(order));
    busy(pForm, true);
    apiFetch(id ? API.products + '/' + id : API.products, { method: id ? 'PATCH' : 'POST', body: fd })
      .then(function () { toast(id ? 'Product saved.' : 'Product added.', 'success'); window.location.hash = '#products'; })
      .catch(function () {})
      .then(function () { busy(pForm, false); });
  });

  /* ---------------- Delete confirms ---------------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-confirm-delete]'); if (!b) return;
    var kind = b.dataset.confirmDelete, req;
    if (kind === 'category') req = apiFetch(API.categories + '/' + pending.category, { method: 'DELETE' });
    else if (kind === 'product') req = apiFetch(API.products + '/' + pending.product, { method: 'DELETE' });
    else {
      var ids = all('.row-check:checked', pBody).map(function (c) { return +c.closest('tr').dataset.productId; });
      if (!ids.length) { closeModals(); return; }
      req = apiFetch(API.products + '/bulk-delete', { method: 'POST', body: { ids: ids } });
    }
    b.disabled = true;
    req.then(function (r) { toast(r.message, 'success'); }).catch(function () {})       // a refused delete (409) already showed its message
      .then(function () { b.disabled = false; closeModals(); loadCategories(); loadProducts(); });
  });

  /* ---------------- Start and view changes ---------------- */
  function route() {
    var view = location.hash.slice(1);
    if (view === 'products') loadProducts();
    if (view === 'categories') loadCategories();
    if (view === 'product-form') openProductForm();
  }
  window.addEventListener('hashchange', route);
  loadCategories();                                         // fills the category lists and selects
  if (location.hash === '#products') loadProducts();
  if (location.hash === '#product-form') openProductForm();
})();
