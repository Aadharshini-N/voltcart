/* ===== Backend hooks: replace these URLs later. Nothing calls them yet (see apiFetch below). =====
   Methods in the comments are a suggestion. Query strings and ids are added by you:  API.products + "/" + id  */
const API = {
  auth:       { login: "/api/auth/login",              // POST { email, password }  ->  { token, user: { id, name, role } }
                register: "/api/auth/register",        // POST { name, email, phone, password, confirm_password }  ->  same response as login
                forgot: "/api/auth/forgot-password",   // POST { email }
                logout: "/api/auth/logout",            // POST
                me: "/api/auth/me" },                  // GET  (check a saved token)
  products:   "/api/products",                         // GET list (?q &category &price_min &price_max &stock &sort &page), GET /:id
  categories: "/api/categories",                       // GET
  reviews:    "/api/products/:id/reviews",             // GET, POST { rating, comment }   (replace :id)
  cart:       "/api/cart",                             // GET, POST { product_id, quantity }, PATCH /:productId { quantity, saved }, DELETE /:productId
  coupons:    "/api/cart/coupon",                      // POST { coupon }
  checkout:   "/api/checkout",                         // POST { address, payment_method }  ->  Order  (opens #confirmation)
  orders:     "/api/orders",                           // GET list (?status &order_id), GET /:id, POST /:id/cancel { reason, comment }, POST /:id/return { reason, comment }
  account:    "/api/account",                          // GET, PATCH { name, email, phone }, POST /password, DELETE { password }
  addresses:  "/api/addresses",                        // GET, POST, PATCH /:id, DELETE /:id
  wishlist:   "/api/wishlist",                         // GET, POST { product_id }, DELETE /:productId
  contact:    "/api/contact",                          // POST (help page contact form)
  newsletter: "/api/newsletter"                        // POST { email }
};

/* ===== Data shapes (field names and types) =====
   Dates are "YYYY-MM-DD". Money is a number in the store currency. Ids are numbers or strings.
   Field names match the form field names (name attributes) in the pages.

   Login form (index.html)        request  { email: string, password: string }
                                  response { token: string, user: { id, name: string, role: "customer" } }
   Register form                  { name, email, phone, password (8+ characters), confirm_password }  -> same response as login
   Forgot password form           { email }
   Product card / product page    { id, name: string, description: string, price: number, stock: integer, status: "in" | "out",
                                    category: string, images: string[], specs: [{ name, value }], rating: number | null }
   Filters (shop sidebar)         { category, price_min: number, price_max: number, stock: "" | "in" | "out", sort: "" | "price_asc" | "price_desc" | "newest" }
   Review                         { id, author: string, rating: integer (1-5), comment: string, date }     new review request { rating, comment }
   Cart row                       { product_id, name, price: number, quantity: integer, status: "in" | "out", saved: boolean (saved for later) }
   Coupon form                    request { coupon: string }
   Checkout form                  { name, phone, address, city, state, pincode, payment_method: "cod" | "upi" | "card" | "netbanking" }
                                  No card details are ever collected by this frontend.
   Order (list, detail, confirmation) { id, status: "pending" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled", date,
                                    items: [{ product_id, name, quantity, price }], subtotal, shipping, tax, total: number,
                                    address: { name, phone, address, city, state, pincode }, payment_method }
   Cancel / return modals         { reason: string, comment: string }
   Address (list, modal)          { id, name, phone, address, city, state, pincode }
   Profile form                   { name, email, phone }      password form { current_password, password, confirm_password }
   Delete account                 { password }
   Wishlist item                  { product_id, name, price, status: "in" | "out" }
   Contact form                   { name, email, order_id (optional), subject, message }
   Newsletter form                { email }
   Notification preferences       { notify_orders, notify_offers, notify_stock, notify_newsletter: boolean }
   Errors (all endpoints)         HTTP status 4xx/5xx with { message: string } (shown in a toast by apiFetch)

   ===== Auth hook (login and register forms in index.html) =====
   The forms below (form[data-validate][data-next]) only check their fields and open customer/home.html.
   DONE: the forms now do this in submitAuth() (near the top of this file) and the backend answers. This is the request it sends:
     apiFetch(API.auth.login, { method: 'POST', body: { email: form.elements.email.value, password: form.elements.password.value }, noAuth: true })
       .then(function (data) { Session.save(data); window.location.href = form.dataset.next; })   // data = { token, user: { id, name, role } }
       .catch(function () {});                                                                   // apiFetch already showed the error toast
   Register works the same with API.auth.register, and the forgot-password form with API.auth.forgot (show its data-success message on success).
   The route guard (AUTH.guard) is now ON, so account.html needs a saved customer session. */

/* ===== Backend-ready layer: session, route guard, logout, apiFetch, setState =====
   Nothing in this block talks to a server until YOU call apiFetch(). The route guard is switched off.
   Read the "Backend guide" in README.md first. */

/* --- Session and route guard ---
   The login response ({ token, user: { id, name, role } }) is saved with Session.save() and read back by
   Session.token() and Session.user(). localStorage is the simplest choice for a prototype; for a real site
   prefer an httpOnly cookie set by your server and drop the Authorization header in apiFetch(). */
const AUTH = {
  guard: true,                          // route guard is ON. Set to false only to preview pages without signing in
  storageKey: 'vc_session',
  loginUrl: location.pathname.indexOf('/customer/') > -1 ? '../index.html#login' : 'index.html#login',               // where logout() and the guard send people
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
  '#product-grid': '[data-products-empty]', '[data-order-list]': '[data-orders-empty]', '[data-address-list]': '[data-addresses-empty]',
  '[data-wishlist-grid]': '[data-wishlist-empty]', '[data-cart-items]': '[data-cart-empty]', '[data-saved-items]': '[data-saved-empty]',
  '[data-policy-list]': '[data-policies-empty]', '[data-review-list]': '[data-reviews-empty]',
  '[data-home-categories]': '[data-home-cat-empty]', '[data-home-products]': '[data-home-products-empty]'
};
function stateEl(html) { var t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstChild; }
function stateBlocks(c) {
  if (c._blocks) return c._blocks;
  var anchor = c.closest('.table-wrap') || c;
  var sk = stateEl('<div class="state-block skeleton-block" data-state-loading role="status" hidden><span class="sr-only">Loading</span>' +
    '<span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>');
  var er = stateEl('<div class="empty state-block state-error" data-state-error role="alert" hidden><span class="ico"><i class="bi bi-exclamation-triangle"></i></span>' +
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

/* VoltCart shared script. Vanilla JS, no backend. */
document.addEventListener('DOMContentLoaded', function () {

  // Show/hide password: any button with data-toggle-pw next to an input
  document.querySelectorAll('[data-toggle-pw]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = btn.parentElement.querySelector('input');
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? '<i class="bi bi-eye-slash"></i>' : '<i class="bi bi-eye"></i>';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });

  // Account menu and cart drawer
  var menu = document.querySelector('.menu');
  if (menu) menu.querySelector('.icon-btn').addEventListener('click', function () { menu.classList.toggle('open'); });
  var drawer = document.getElementById('cart-drawer'), overlay = document.getElementById('overlay');
  function setDrawer(open) {
    if (!drawer) return;
    drawer.classList.toggle('open', open);
    overlay.classList.toggle('show', open);
  }
  document.querySelectorAll('[data-open-cart]').forEach(function (b) { b.addEventListener('click', function () { setDrawer(true); }); });
  document.querySelectorAll('[data-close-cart]').forEach(function (b) { b.addEventListener('click', function () { setDrawer(false); }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setDrawer(false); });

  // Tabs: buttons [data-tab="id"] show panels with that id
  document.querySelectorAll('[data-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('[data-tab]').forEach(function (t) { t.classList.remove('active'); });
      document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.add('hidden'); });
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.remove('hidden');
    });
  });

  // Form validation. Add data-validate and data-next="page.html" (or data-success="message") to a form.
  document.querySelectorAll('form[data-validate]').forEach(function (form) {
    form.setAttribute('novalidate', '');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = true;
      form.querySelectorAll('.input[required]').forEach(function (inp) {
        var v = inp.value.trim(), bad = !v;
        if (!bad && inp.type === 'email') bad = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
        if (!bad && inp.name === 'phone') bad = !/^[0-9+\-\s]{7,15}$/.test(v);
        if (!bad && inp.name === 'pincode') bad = !/^[0-9]{6}$/.test(v);
        if (!bad && inp.name === 'password' && inp.dataset.min) bad = v.length < +inp.dataset.min;
        if (!bad && inp.name === 'confirm_password') bad = v !== form.querySelector('[name=password]').value;
        inp.classList.toggle('invalid', bad);
        if (bad) ok = false;
      });
      if (!ok) { var f = form.querySelector('.invalid'); if (f) f.focus(); return; }
      // Login, register and forgot-password forms go to the backend (see submitAuth near the top of this file)
      if (form.dataset.auth) { submitAuth(form); return; }
      if (form.dataset.next) window.location.href = form.dataset.next;
      else if (form.dataset.success) {
        var box = form.querySelector('.form-success');
        box.textContent = form.dataset.success; box.classList.add('show');
      }
    });
    form.addEventListener('input', function (e) { e.target.classList && e.target.classList.remove('invalid'); });
  });
});

/* Multi-view pages: show the [data-view] block named in the URL hash (#login, #register, #forgot). */
(function () {
  var views = document.querySelectorAll('[data-view]');
  if (!views.length) return;
  function show() {
    var name = location.hash.slice(1) || views[0].dataset.view;
    if (!document.querySelector('[data-view="' + name + '"]')) name = views[0].dataset.view;
    views.forEach(function (v) { v.classList.toggle('hidden', v.dataset.view !== name); });
  }
  window.addEventListener('hashchange', show);
  show();
})();

/* ===== Shared UI components (step 1) ===== */
(function () {
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  function el(html) { var t = document.createElement('div'); t.innerHTML = html.trim(); return t.firstChild; }

  // Dark mode: saved choice, else the system setting
  var theme = store.get('vc_theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelectorAll('[data-theme-toggle] i').forEach(function (i) { i.className = theme === 'dark' ? 'bi bi-sun' : 'bi bi-moon'; });
  }
  applyTheme();
  document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
    b.addEventListener('click', function () { theme = theme === 'dark' ? 'light' : 'dark'; store.set('vc_theme', theme); applyTheme(); });
  });

  // Toast: window.toast("Saved", "success" | "error")
  var wrap = el('<div class="toast-wrap" aria-live="polite"></div>');
  document.body.appendChild(wrap);
  window.toast = function (msg, type) {
    var t = el('<div class="toast ' + (type || '') + '"><i class="bi bi-' + (type === 'error' ? 'x-circle' : 'check-circle') + '"></i><span></span></div>');
    t.querySelector('span').textContent = msg; wrap.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  };

  // Modal: <div class="modal" id="x" hidden><div class="modal-box">...</div></div>
  // Open with data-open-modal="x", close with data-close-modal. Esc closes; Tab stays inside.
  var lastFocus = null;
  function openModal(id) {
    var m = document.getElementById(id); if (!m) return;
    lastFocus = document.activeElement; m.hidden = false;
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    var f = m.querySelector('input,select,textarea,button,a[href]'); if (f) f.focus();
  }
  function closeModals() { document.querySelectorAll('.modal').forEach(function (m) { m.hidden = true; }); if (lastFocus) lastFocus.focus(); }
  window.openModal = openModal; window.closeModals = closeModals;
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open-modal]'); if (o) openModal(o.dataset.openModal);
    if (e.target.closest('[data-close-modal]') || e.target.classList.contains('modal')) closeModals();
  });
  document.addEventListener('keydown', function (e) {
    var m = document.querySelector('.modal:not([hidden])'); if (!m) return;
    if (e.key === 'Escape') return closeModals();
    if (e.key !== 'Tab') return;
    var f = m.querySelectorAll('input,select,textarea,button,a[href]'); if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // Accordion: .acc-btn toggles the .acc-panel after it
  document.querySelectorAll('.acc-btn').forEach(function (b) {
    var panel = b.nextElementSibling; panel.hidden = true; b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', function () {
      var open = b.getAttribute('aria-expanded') === 'true';
      b.setAttribute('aria-expanded', String(!open)); panel.hidden = open;
    });
  });

  // Stepper: [data-stepper] holds ol.stepper, .step-panel[data-step="1.."], buttons [data-step-next] / [data-step-prev]
  document.querySelectorAll('[data-stepper]').forEach(function (box) {
    var n = 1, items = box.querySelectorAll('.stepper li'), panels = box.querySelectorAll('.step-panel');
    function render() {
      items.forEach(function (li, i) { li.classList.toggle('current', i + 1 === n); li.classList.toggle('done', i + 1 < n); });
      panels.forEach(function (p) { p.classList.toggle('hidden', +p.dataset.step !== n); });
    }
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-step-next]') && n < panels.length) { n++; render(); }
      if (e.target.closest('[data-step-prev]') && n > 1) { n--; render(); }
    });
    render();
  });

  // Back to top
  var up = el('<button class="to-top" type="button" aria-label="Back to top" hidden><i class="bi bi-arrow-up"></i></button>');
  document.body.appendChild(up);
  up.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  window.addEventListener('scroll', function () { up.hidden = window.scrollY < 400; });

  // Cookie notice (layout only, no tracking). Dismissal is remembered.
  if (!store.get('vc_cookie_ok', false)) {
    var c = el('<div class="cookie" role="region" aria-label="Cookie notice"><span>This prototype remembers your theme and recent searches on this device.</span><button class="btn btn-primary" type="button">Got it</button></div>');
    c.querySelector('button').addEventListener('click', function () { store.set('vc_cookie_ok', true); c.hidden = true; });
    document.body.appendChild(c);
  }

  // Cart count: the Cart block (step B2, end of this file) sets every .badge from the server.
  // The old prototype kept the cart in localStorage (vc_cart); remove that leftover.
  try { localStorage.removeItem('vc_cart'); } catch (e) {}

  // Search: recent searches dropdown under every .search form
  document.querySelectorAll('form.search').forEach(function (form) {
    var input = form.querySelector('input'), box = el('<div class="suggest" hidden></div>');
    form.appendChild(box);
    function render() {
      var list = store.get('vc_recent', []); box.innerHTML = '';
      var head = el('<div class="suggest-head"><span>Recent searches</span><button type="button">Clear</button></div>');
      head.querySelector('button').addEventListener('click', function () { store.set('vc_recent', []); render(); });
      box.appendChild(head);
      if (!list.length) box.appendChild(el('<p>No recent searches yet.</p>'));
      list.forEach(function (q) {
        // Link to the page this search form submits to, so it also works from the root 404.html
        var a = el('<a href="shop.html"></a>'); a.textContent = q;
        a.href = form.getAttribute('action') + '?q=' + encodeURIComponent(q); box.appendChild(a);
      });
    }
    input.addEventListener('focus', function () { render(); box.hidden = false; });
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) box.hidden = true; });
    form.addEventListener('submit', function () {
      var q = input.value.trim(); if (!q) return;
      var list = store.get('vc_recent', []).filter(function (x) { return x !== q; });
      list.unshift(q); store.set('vc_recent', list.slice(0, 5));
    });
  });
})();

/* ===== Shop: layout toggle, filters, chips, quantity, share, wishlist, compare ===== */
(function () {
  var grid = document.getElementById('product-grid');
  if (!grid) return;
  // Grid / list toggle
  document.querySelectorAll('[data-layout]').forEach(function (b) {
    b.addEventListener('click', function () {
      grid.classList.toggle('list', b.dataset.layout === 'list');
      document.querySelectorAll('[data-layout]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
  });
  // Mobile filter drawer
  var panel = document.getElementById('filters'), ov = document.getElementById('filter-overlay');
  function filters(open) { panel.classList.toggle('open', open); ov.classList.toggle('show', open); }
  document.querySelectorAll('[data-open-filters]').forEach(function (b) { b.addEventListener('click', function () { filters(true); }); });
  document.querySelectorAll('[data-close-filters]').forEach(function (b) { b.addEventListener('click', function () { filters(false); }); });
  ov.addEventListener('click', function () { filters(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') filters(false); });

  // Active filter chips. Apply builds chips from the form; "Clear all" or the x removes them.
  var form = document.getElementById('filter-form'), chips = document.getElementById('chips'), none = document.querySelector('[data-noresults]');
  function showChips() {
    var d = new FormData(form), list = [];
    var search = new URLSearchParams(location.search).get('q');
    if (search) list.push(['q', 'Search: ' + search]);
    if (d.get('category')) { var opt = form.elements.category.selectedOptions[0]; list.push(['category', opt ? opt.textContent : d.get('category')]); }
    if (d.get('price_min')) list.push(['price_min', 'Min ' + d.get('price_min')]);
    if (d.get('price_max')) list.push(['price_max', 'Max ' + d.get('price_max')]);
    if (d.get('stock')) list.push(['stock', d.get('stock') === 'in' ? 'In stock' : 'Out of stock']);
    chips.innerHTML = '';
    list.forEach(function (c) {
      var s = document.createElement('span'); s.className = 'chip'; s.textContent = c[1] + ' ';
      var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Remove filter'); x.innerHTML = '<i class="bi bi-x"></i>';
      x.addEventListener('click', function () {
        if (c[0] === 'q') { setUrlParam('q', ''); document.querySelectorAll('form.search input[name=q]').forEach(function (i) { i.value = ''; }); }
        else { var f = form.elements[c[0]]; if (f.length && f[0].type === 'radio') f[0].checked = true; else f.value = ''; }
        showChips();
      });
      s.appendChild(x); chips.appendChild(s);
    });
    if (window.loadProducts) window.loadProducts(1);   // reload the grid from the server (Shop data block, step B1)
  }
  // Keeps the address bar in step with the filters, so a filtered page can be refreshed or shared
  function setUrlParam(name, value) {
    var u = new URL(location.href); if (value) u.searchParams.set(name, value); else u.searchParams.delete(name);
    history.replaceState(null, '', u);
  }
  window.showChips = showChips;
  form.addEventListener('submit', function (e) { e.preventDefault(); showChips(); filters(false); });
  form.addEventListener('reset', function () { setTimeout(showChips, 0); });

  // Quantity selector, copy link, wishlist heart, compare (max 3)
  document.addEventListener('click', function (e) {
    var q = e.target.closest('[data-qty]');
    if (q) {
      var input = q.querySelector('input'), n = parseInt(input.value, 10) || 1;
      if (e.target.closest('[data-qty-plus]')) n++; if (e.target.closest('[data-qty-minus]')) n--;
      var max = parseInt(input.dataset.max, 10);
      input.value = Math.max(1, max > 0 ? Math.min(max, n) : n);
    }
    if (e.target.closest('[data-copy-link]')) {
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { toast('Link copied', 'success'); });
      else toast('Copy the link from the address bar.');
    }
    var w = e.target.closest('[data-wish]');
    if (w) { var on = w.getAttribute('aria-pressed') !== 'true'; w.setAttribute('aria-pressed', String(on)); w.querySelector('i').className = on ? 'bi bi-heart-fill' : 'bi bi-heart'; toast(on ? 'Added to wishlist' : 'Removed from wishlist'); }
  });
  document.addEventListener('change', function (e) {
    if (!e.target.matches('[data-compare]')) return;
    var checked = document.querySelectorAll('[data-compare]:checked');
    if (checked.length > 3) { e.target.checked = false; toast('You can compare up to 3 products.', 'error'); checked = document.querySelectorAll('[data-compare]:checked'); }
    var bar = document.getElementById('compare-bar'); bar.hidden = !checked.length;
    bar.querySelector('[data-compare-count]').textContent = checked.length + ' selected';
  });
})();

/* ===== Cart page: cart rows, saved for later, checkout steps (customer step 1) ===== */
(function () {
  var cartView = document.querySelector('[data-view="cart"]');
  var form = document.getElementById('checkout-form');
  if (!cartView || !form) return;   // only runs on customer/cart.html

  // Jump to the top when switching between #cart and #checkout
  window.addEventListener('hashchange', function () { window.scrollTo(0, 0); });

  // --- Cart lists: show the empty card when a list has no rows, the list when it has rows ---
  var items = cartView.querySelector('[data-cart-items]'), itemsEmpty = cartView.querySelector('[data-cart-empty]');
  var saved = cartView.querySelector('[data-saved-items]'), savedEmpty = cartView.querySelector('[data-saved-empty]');
  function syncLists() {
    var has = items.children.length > 0, hasSaved = saved.children.length > 0;
    items.classList.toggle('hidden', !has); itemsEmpty.classList.toggle('hidden', has);
    saved.classList.toggle('hidden', !hasSaved); savedEmpty.classList.toggle('hidden', hasSaved);
  }
  syncLists();

  // Quantity, remove and save for later are handled by the Cart block (step B2, end of this file), which calls the API

  // --- Checkout steps. The shared Stepper block moves between steps; this block adds checks on top. ---
  var panels = form.querySelectorAll('.step-panel');
  function currentPanel() {
    for (var i = 0; i < panels.length; i++) if (!panels[i].classList.contains('hidden')) return panels[i];
    return panels[0];
  }
  // Same rules as the shared form validator, limited to one step panel
  function validatePanel(panel) {
    var first = null;
    panel.querySelectorAll('.input[required]').forEach(function (inp) {
      var v = inp.value.trim(), bad = !v;
      if (!bad && inp.name === 'phone') bad = !/^[0-9+\-\s]{7,15}$/.test(v);
      if (!bad && inp.name === 'pincode') bad = !/^[0-9]{6}$/.test(v);
      inp.classList.toggle('invalid', bad);
      if (bad && !first) first = inp;
    });
    // Radio groups marked data-radio-required (payment method) need one choice
    panel.querySelectorAll('fieldset[data-radio-required]').forEach(function (fs) {
      var bad = !fs.querySelector('input:checked'); fs.classList.toggle('invalid', bad);
      if (bad && !first) first = fs.querySelector('input');
    });
    if (first) { first.focus(); toast('Please fix the highlighted fields.', 'error'); }
    return !first;
  }
  // Capture phase runs before the Stepper block: an invalid step stops the click so the step does not change
  form.addEventListener('click', function (e) {
    if (e.target.closest('[data-step-next]') && !validatePanel(currentPanel())) e.stopPropagation();
  }, true);
  // Enter key on steps 1 and 2 acts like "Continue" instead of submitting the order
  form.addEventListener('submit', function (e) {
    if (currentPanel() === panels[panels.length - 1]) return;   // last step: let the shared validator handle it
    e.preventDefault(); e.stopImmediatePropagation();
    var next = currentPanel().querySelector('[data-step-next]'); if (next) next.click();
  }, true);
  // Copy the address fields into the review step and move focus to the new step heading
  // The same values also go to the confirmation view ([data-confirm]); order ID, date and totals stay "-" until a backend fills them
  function fillReview() {
    var vals = {};
    ['name', 'phone', 'address', 'city', 'state', 'pincode'].forEach(function (n) {
      var f = form.querySelector('[name="' + n + '"]'); vals[n] = (f && f.value.trim()) || '-';
    });
    var pay = form.querySelector('[name="payment_method"]:checked');
    vals.payment = pay ? pay.closest('label').textContent.trim() : '-';
    Object.keys(vals).forEach(function (n) {
      var out = form.querySelector('[data-review="' + n + '"]'), conf = document.querySelector('[data-confirm="' + n + '"]');
      if (out) out.textContent = vals[n]; if (conf) conf.textContent = vals[n];
    });
  }
  // Choosing a payment method clears its error mark
  form.addEventListener('change', function (e) {
    if (e.target.name === 'payment_method') e.target.closest('fieldset').classList.remove('invalid');
  });
  // Opening #confirmation (after Place order): move focus to its heading for screen readers
  window.addEventListener('hashchange', function () {
    if (location.hash !== '#confirmation') return;
    var h = document.querySelector('[data-confirm-title]'); if (h) h.focus();
  });
  form.addEventListener('click', function (e) {
    if (!e.target.closest('[data-step-next],[data-step-prev]')) return;
    fillReview();
    var h = currentPanel().querySelector('h2'); if (h) h.focus();
  });
  // Later: when a saved address is chosen, copy its values into the form fields (name, phone, address, city, state, pincode)
})();

/* ===== Account page: nav, order tabs and search, tracker, print, password meter, address modal, notifications (customer step 2) ===== */
(function () {
  var profile = document.querySelector('[data-view="profile"]');
  if (!profile || !document.querySelector('.account-nav')) return;   // only runs on customer/account.html

  // Highlight the current view in the account nav; #order-detail counts as Orders. Also scroll to the top.
  var navLinks = document.querySelectorAll('.account-nav a[href^="#"]');
  function syncNav() {
    var name = location.hash.slice(1) || 'profile';
    if (!document.querySelector('[data-view="' + name + '"]')) name = 'profile';
    if (name === 'order-detail') name = 'orders';
    navLinks.forEach(function (a) {
      if (a.getAttribute('href') === '#' + name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', function () { syncNav(); window.scrollTo(0, 0); });
  syncNav();

  // Orders: status tabs and search by order ID. No orders exist yet, so any filter shows "No results".
  // With a backend, read the active status and query here and call the orders endpoint (see API.orders).
  var tabs = document.querySelector('[data-status-tabs]'), search = document.getElementById('order-search');
  var ordersEmpty = document.querySelector('[data-orders-empty]'), ordersNone = document.querySelector('[data-view="orders"] [data-noresults]');
  var orderList = document.querySelector('[data-order-list]');
  function filterOrders() {
    var active = tabs.querySelector('.tab.active'), status = active ? active.dataset.status : '';
    var q = search.elements.order_id.value.trim(), filtered = !!(status || q);
    var hasRows = orderList.children.length > 0;
    ordersNone.classList.toggle('hidden', !filtered || hasRows);
    ordersEmpty.classList.toggle('hidden', filtered || hasRows);
    orderList.classList.toggle('hidden', !hasRows);
  }
  tabs.addEventListener('click', function (e) {
    var t = e.target.closest('.tab'); if (!t) return;
    tabs.querySelectorAll('.tab').forEach(function (b) { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    t.classList.add('active'); t.setAttribute('aria-selected', 'true'); filterOrders();
  });
  search.addEventListener('submit', function (e) { e.preventDefault(); filterOrders(); });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-clear-order-filters]')) return;
    search.reset(); tabs.querySelectorAll('.tab').forEach(function (b, i) { b.classList.toggle('active', i === 0); b.setAttribute('aria-selected', String(i === 0)); });
    filterOrders();
  });

  // Order tracker. Call setOrderStatus("pending") when an order is loaded, setOrderStatus("") to clear.
  var STEPS = ['pending', 'confirmed', 'packed', 'shipped', 'delivered'];
  window.setOrderStatus = function (current) {
    var i = STEPS.indexOf(current);
    document.querySelectorAll('[data-order-steps] li').forEach(function (li, n) {
      li.classList.toggle('done', i >= 0 && n < i); li.classList.toggle('current', n === i);
    });
    var badge = document.querySelector('.order-detail [data-order-status]');
    if (badge) badge.textContent = i < 0 ? 'Status -' : current.charAt(0).toUpperCase() + current.slice(1);
  };
  window.setOrderStatus('');

  // Print invoice: the print rules in style.css show only the invoice
  document.addEventListener('click', function (e) { if (e.target.closest('[data-print]')) window.print(); });

  // Generic: data-toast="message" on a button shows that message
  document.addEventListener('click', function (e) { var t = e.target.closest('[data-toast]'); if (t) toast(t.dataset.toast); });

  // Address modal: the Add and Edit buttons set the modal title
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-address-mode]'); if (!b) return;
    document.getElementById('address-modal-title').textContent = b.dataset.addressMode === 'edit' ? 'Edit address' : 'Add address';
  });

  // Password strength meter: 0 (empty) to 4. Length, mixed case with a digit, and a symbol each add a point.
  var pw = document.getElementById('pw-new'), meter = document.querySelector('[data-meter]'), meterLabel = document.querySelector('[data-meter-label]');
  var LABELS = ['-', 'Weak', 'Fair', 'Good', 'Strong'];
  function strength(v) {
    if (!v) return 0;
    var s = (v.length >= 8 ? 1 : 0) + (v.length >= 12 ? 1 : 0) + (/[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v) ? 1 : 0) + (/[^A-Za-z0-9]/.test(v) ? 1 : 0);
    return Math.max(1, Math.min(4, s));
  }
  pw.addEventListener('input', function () { var n = strength(pw.value); meter.dataset.level = n; meterLabel.textContent = LABELS[n]; });

  // Notification toggles: remembered on this device only
  var KEY = 'vc_notify', saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (err) { saved = {}; }
  document.querySelectorAll('[data-notify]').forEach(function (box) {
    box.checked = !!saved[box.name];
    box.addEventListener('change', function () {
      saved[box.name] = box.checked;
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (err) {}
      toast('Preference saved on this device.', 'success');
    });
  });
})();

/* ===== Help page: highlight the current topic in the side nav (customer step 3) ===== */
(function () {
  var nav = document.querySelector('.account-nav');
  if (!nav || !document.querySelector('[data-view="faq"]')) return;   // only runs on customer/help.html
  var links = nav.querySelectorAll('a[href^="#"]');
  function sync() {
    var name = location.hash.slice(1) || 'faq';
    if (!document.querySelector('[data-view="' + name + '"]')) name = 'faq';
    links.forEach(function (a) {
      if (a.getAttribute('href') === '#' + name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', function () { sync(); window.scrollTo(0, 0); });
  sync();
})();


/* ===== Customer gaps (step 3): jump-to-field links and the not-signed-in state ===== */
(function () {
  // Buttons with data-focus="field-id" scroll to that field and focus it (for example "Write a review")
  document.addEventListener('click', function (e) {
    var fl = e.target.closest('[data-focus]'); if (!fl) return;
    var t = document.getElementById(fl.dataset.focus);
    if (t) { e.preventDefault(); t.scrollIntoView({ block: 'center' }); t.focus(); }
  });

  // Account pages: setSignedIn(false) hides the account area and shows the "You are not signed in" block.
  // The route guard added in step 4 will call it. Opening account.html#signed-out previews the state.
  var area = document.querySelector('[data-account-area]'), notice = document.querySelector('[data-signed-out]');
  if (!area || !notice) return;
  var signedIn = true;
  function render() {
    var on = signedIn && location.hash !== '#signed-out';
    area.classList.toggle('hidden', !on); notice.classList.toggle('hidden', on);
  }
  window.setSignedIn = function (on) { signedIn = !!on; render(); };
  window.addEventListener('hashchange', render);
  render();
})();

/* ===== Buttons inside row templates: add to cart and wishlist remove =====
   These buttons only exist once a backend fills a list from a template, so the handlers are delegated (they work for rows added later).
   With a backend: call apiFetch(API.cart, { method: 'POST', body: { product_id, quantity: 1 } }) and apiFetch(API.wishlist + '/' + id, { method: 'DELETE' }) first. */
(function () {
  document.addEventListener('click', function (e) {
    // [data-add-cart] (Add to cart on product cards) is handled by the Cart block (step B2, end of this file)
    var rm = e.target.closest('[data-remove-wish]');
    if (rm) {
      var item = rm.closest('[data-product-id], article, li'), grid = item && item.parentElement;
      // apiFetch(API.wishlist + '/' + item.dataset.productId, { method: 'DELETE' })
      if (item) { item.remove(); setState(grid, 'ready'); toast('Removed from wishlist.'); }
    }
  });
})();

/* ===== Shop data (step B1): home page, product list and product page load from the backend =====
   GET /api/categories, GET /api/products (?q &category &price_min &price_max &stock &sort &page), GET /api/products/:id
   These calls need no login. Everything is written with textContent, so product text is never run as HTML. */
(function () {
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });   // change for another currency
  function price(n) { return money.format(Number(n) || 0); }
  function productUrl(id) { return 'shop.html?id=' + encodeURIComponent(id) + '#product'; }

  // Puts the main image (or the placeholder icon) inside a .media / .gallery-main box
  function setImage(box, url, alt) {
    box.innerHTML = '';
    if (url) { var img = document.createElement('img'); img.src = url; img.alt = alt || ''; img.loading = 'lazy'; box.appendChild(img); }
    else box.innerHTML = '<i class="bi bi-image" aria-hidden="true"></i>';
  }
  function setStock(badge, p) {
    badge.classList.remove('in', 'out'); badge.classList.add(p.status);
    badge.textContent = p.status === 'in' ? 'In stock' : 'Out of stock';
  }

  // Fills one product card (shop grid and home page share the same template fields)
  function fillCard(p) {
    var card = fromTemplate('tpl-product-card'); if (!card) return null;
    card.dataset.productId = p.id; card.dataset.status = p.status;
    card.querySelectorAll('[data-product-link]').forEach(function (a) { a.href = productUrl(p.id); });
    setImage(card.querySelector('.media'), p.images[0], p.name);
    card.querySelector('[data-card-name]').textContent = p.name;
    var cat = card.querySelector('[data-card-category]'); if (cat) cat.textContent = p.category_name;
    card.querySelector('[data-card-price]').textContent = price(p.price);
    setStock(card.querySelector('[data-status]'), p);
    var add = card.querySelector('[data-add-cart]');
    if (add && p.status === 'out') { add.disabled = true; add.textContent = 'Out of stock'; }
    var cmp = card.querySelector('[data-compare]'); if (cmp) cmp.value = p.id;
    return card;
  }

  /* ---------- Home page: categories and the 8 newest products ---------- */
  var homeCats = document.querySelector('[data-home-categories]'), homeProducts = document.querySelector('[data-home-products]');
  if (homeCats) {
    var loadHomeCats = function () {
      setState(homeCats, 'loading');
      apiFetch(API.categories, { quiet: true }).then(function (list) {
        homeCats.innerHTML = '';
        list.filter(function (c) { return c.product_count > 0; }).forEach(function (c) {   // hide empty categories
          var a = fromTemplate('tpl-home-category');
          a.href = 'shop.html?category=' + encodeURIComponent(c.id); a.dataset.categoryId = c.id;
          a.querySelector('[data-cat-name]').textContent = c.name;
          a.querySelector('[data-cat-count]').textContent = c.product_count + (c.product_count === 1 ? ' product' : ' products');
          homeCats.appendChild(a);
        });
        setState(homeCats, 'ready');
      }).catch(function () { setState(homeCats, 'error', { retry: loadHomeCats }); });
    };
    loadHomeCats();
  }
  if (homeProducts) {
    var loadHomeProducts = function () {
      setState(homeProducts, 'loading');
      apiFetch(API.products + '?sort=newest', { quiet: true }).then(function (data) {
        homeProducts.innerHTML = '';
        data.items.slice(0, 8).forEach(function (p) { var c = fillCard(p); if (c) homeProducts.appendChild(c); });
        setState(homeProducts, 'ready');
      }).catch(function () { setState(homeProducts, 'error', { retry: loadHomeProducts }); });
    };
    loadHomeProducts();
  }

  /* ---------- Shop page: product grid with filters, sort and pages ---------- */
  var grid = document.getElementById('product-grid'), form = document.getElementById('filter-form');
  if (!grid || !form) return;   // the rest only runs on customer/shop.html
  var params = new URLSearchParams(location.search);
  var sortSel = document.getElementById('sort'), pager = document.querySelector('[data-pagination]');
  var noResults = document.querySelector('[data-noresults]'), emptyCard = document.querySelector('[data-products-empty]');
  var countLine = document.querySelector('[data-result-count]');
  var page = Math.max(1, parseInt(params.get('page'), 10) || 1), pages = 1, ticket = 0;

  // The header search keeps the words that were searched for
  var q0 = params.get('q') || '';
  document.querySelectorAll('form.search input[name=q]').forEach(function (i) { i.value = q0; });

  // Build the query string from the search words, the filter form and the sort menu
  function query(p) {
    var d = new FormData(form), out = new URLSearchParams();
    var q = new URLSearchParams(location.search).get('q'); if (q) out.set('q', q);
    ['category', 'price_min', 'price_max', 'stock'].forEach(function (k) { var v = (d.get(k) || '').toString().trim(); if (v) out.set(k, v); });
    if (sortSel.value) out.set('sort', sortSel.value);
    if (p > 1) out.set('page', p);
    return out;
  }
  // Keep filters in the address bar (refresh and Back keep them). The product id is dropped from the list view.
  function syncUrl(qs) {
    var u = new URL(location.href); u.search = qs.toString(); history.replaceState(null, '', u);
  }

  window.loadProducts = function (p) {
    var mine = ++ticket;                                          // ignore answers to older requests
    var qs = query(p || 1), filtered = ['q', 'category', 'price_min', 'price_max', 'stock'].some(function (k) { return qs.has(k); });
    var min = parseFloat(qs.get('price_min')), max = parseFloat(qs.get('price_max'));
    if (min > max) { toast('The minimum price is higher than the maximum price.', 'error'); return; }
    if (location.hash !== '#product') syncUrl(qs);
    noResults.classList.add('hidden'); pager.classList.add('hidden'); countLine.textContent = '';
    setState(grid, 'loading');
    apiFetch(API.products + '?' + qs.toString(), { quiet: true }).then(function (data) {
      if (mine !== ticket) return;
      page = data.page; pages = data.pages;
      grid.innerHTML = '';
      data.items.forEach(function (prod) { var c = fillCard(prod); if (c) grid.appendChild(c); });
      setState(grid, 'ready');
      // No rows: "No results" when a search or filter is on, "No products yet" when the shop is empty
      if (!data.total && filtered) { emptyCard.classList.add('hidden'); noResults.classList.remove('hidden'); }
      if (data.total) countLine.textContent = data.total + (data.total === 1 ? ' product' : ' products');
      pager.classList.toggle('hidden', data.pages <= 1);
      pager.querySelector('[data-page-label]').textContent = 'Page ' + data.page + ' of ' + data.pages;
      pager.querySelector('[data-page-prev]').disabled = data.page <= 1;
      pager.querySelector('[data-page-next]').disabled = data.page >= data.pages;
    }).catch(function (err) {
      if (mine !== ticket) return;
      setState(grid, 'error', { message: err.status === 0 ? 'Could not reach the store. Check that the server is running.' : err.message, retry: function () { window.loadProducts(page); } });
    });
  };

  pager.addEventListener('click', function (e) {
    if (e.target.closest('[data-page-prev]') && page > 1) window.loadProducts(page - 1);
    else if (e.target.closest('[data-page-next]') && page < pages) window.loadProducts(page + 1);
    else return;
    grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  sortSel.addEventListener('change', function () { window.loadProducts(1); });

  // Put the address-bar filters back into the form before the first load
  ['price_min', 'price_max'].forEach(function (k) { if (params.get(k)) form.elements[k].value = params.get(k); });
  if (params.get('stock')) form.querySelectorAll('[name=stock]').forEach(function (r) { r.checked = r.value === params.get('stock'); });
  if (params.get('sort')) sortSel.value = params.get('sort');

  // Category menu, then the first page of products
  var catSel = form.elements.category;
  apiFetch(API.categories, { quiet: true }).then(function (list) {
    list.forEach(function (c) { var o = document.createElement('option'); o.value = c.id; o.textContent = c.name; catSel.appendChild(o); });
    if (params.get('category')) catSel.value = params.get('category');
  }).catch(function () {}).then(function () {
    if (window.showChips) window.showChips(); else window.loadProducts(1);   // showChips() also loads page 1
    if (page > 1) window.loadProducts(page);
  });

  /* ---------- Product page: shop.html?id=ID#product ---------- */
  var none = document.querySelector('[data-product-none]'), detail = document.querySelector('[data-product-detail]');
  var loadingBox = document.querySelector('[data-product-loading]');
  var id = params.get('id');
  if (!id || !detail) return;
  none.classList.add('hidden'); loadingBox.classList.remove('hidden');
  apiFetch(API.products + '/' + encodeURIComponent(id), { quiet: true }).then(function (p) {
    var f = function (sel) { return detail.querySelector(sel); };
    detail.querySelector('.product-layout').dataset.productId = p.id;
    document.title = p.name + ' | VoltCart';
    document.querySelector('[data-pd-crumb]').textContent = p.name;
    f('[data-pd-category]').textContent = p.category_name;
    f('[data-pd-name]').textContent = p.name;
    f('[data-pd-price]').textContent = price(p.price);
    setStock(f('[data-pd-stock]'), p);
    var qty = f('[data-pd-qty]'); qty.dataset.max = Math.max(1, p.stock);
    var add = f('[data-pd-add]'); add.dataset.productId = p.id; add.removeAttribute('title');
    if (p.status === 'out') add.innerHTML = '<i class="bi bi-x-circle"></i> Out of stock'; else add.disabled = false;
    if (p.description) { f('[data-pd-desc]').textContent = p.description; f('[data-pd-desc]').classList.remove('muted'); }
    // Specifications as a name / value list
    if (p.specs.length) {
      var dl = f('[data-pd-specs]');
      p.specs.forEach(function (s) {
        var row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = s.name; dd.textContent = s.value; row.appendChild(dt); row.appendChild(dd); dl.appendChild(row);
      });
      dl.classList.remove('hidden'); f('[data-pd-specs-empty]').classList.add('hidden');
    }
    // Gallery: the first image is the main one; thumbnails swap it
    var main = f('[data-pd-main]'), thumbs = f('[data-pd-thumbs]');
    setImage(main, p.images[0], p.name);
    if (p.images.length > 1) p.images.forEach(function (url, i) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Show image ' + (i + 1));
      if (i === 0) b.setAttribute('aria-current', 'true');
      setImage(b, url, ''); b.addEventListener('click', function () {
        setImage(main, url, p.name);
        thumbs.querySelectorAll('button').forEach(function (x) { x.removeAttribute('aria-current'); }); b.setAttribute('aria-current', 'true');
      });
      thumbs.appendChild(b);
    });
    loadingBox.classList.add('hidden'); detail.classList.remove('hidden');
  }).catch(function (err) {
    loadingBox.classList.add('hidden'); none.classList.remove('hidden');
    document.querySelector('[data-product-none-title]').textContent = err.status === 404 ? 'Product not available.' : 'Something went wrong.';
    document.querySelector('[data-product-none-text]').textContent = err.status === 404
      ? 'This product was removed or is not for sale right now.' : 'We could not load this product. Check your connection and try again.';
  });
})();

/* ===== Cart (step B2): badge, drawer, Add to cart buttons and the cart page, all from /api/cart =====
   Only signed-in customers have a cart. Every cart call answers with the whole cart:
     { items: [{ product_id, name, price, image, quantity, stock, status: "in"|"out"|"unavailable", saved }], count, subtotal }
   Cart.render(cart) redraws everything from that one answer, so the page never guesses. */
(function () {
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function price(n) { return money.format(Number(n) || 0); }
  var base = location.pathname.indexOf('/customer/') > -1 ? '' : 'customer/';   // 404.html sits in the root
  var STATUS_TEXT = { 'in': 'In stock', out: 'Out of stock', unavailable: 'Unavailable' };
  function signedIn() { var u = Session.user(); return !!(Session.token() && u && u.role === 'customer'); }
  function goSignIn() {
    toast('Please sign in to use your cart.', 'error');
    setTimeout(function () { window.location.href = AUTH.loginUrl; }, 900);
  }
  function setImage(box, url, alt) {
    box.innerHTML = '';
    if (url) { var img = document.createElement('img'); img.src = url; img.alt = alt || ''; img.loading = 'lazy'; box.appendChild(img); }
    else box.innerHTML = '<i class="bi bi-image" aria-hidden="true"></i>';
  }

  var Cart = window.Cart = { data: null };

  // ---- Header badge (every page) ----
  function renderBadge(cart) {
    document.querySelectorAll('[data-open-cart] .badge').forEach(function (b) { b.textContent = cart ? cart.count : 0; });
  }

  // ---- Cart drawer (every page): built inside the existing drawer, the empty card stays for an empty cart ----
  var drawerBody = document.querySelector('#cart-drawer .drawer-body');
  var drawerEmpty = drawerBody && drawerBody.querySelector('.empty');
  var drawerList, drawerFoot;
  if (drawerBody) {
    drawerList = document.createElement('ul'); drawerList.className = 'drawer-list hidden'; drawerList.setAttribute('aria-label', 'Items in your cart');
    drawerBody.appendChild(drawerList);
    drawerFoot = document.createElement('div'); drawerFoot.className = 'drawer-foot hidden';
    drawerFoot.innerHTML = '<div class="summary-row total"><span>Subtotal</span><strong data-drawer-subtotal>-</strong></div>' +
      '<a class="btn btn-primary btn-block" href="' + base + 'cart.html">View cart</a>';
    drawerBody.parentNode.appendChild(drawerFoot);
  }
  function renderDrawer(cart) {
    if (!drawerBody) return;
    var rows = cart ? cart.items.filter(function (i) { return !i.saved; }) : [];
    drawerList.innerHTML = '';
    rows.forEach(function (i) {
      var li = document.createElement('li'); li.className = 'drawer-item'; li.dataset.productId = i.product_id;
      var media = document.createElement('a'); media.className = 'media'; media.href = base + 'shop.html?id=' + i.product_id + '#product';
      media.setAttribute('tabindex', '-1'); media.setAttribute('aria-hidden', 'true'); setImage(media, i.image, '');
      var info = document.createElement('div');
      var name = document.createElement('a'); name.className = 'drawer-name'; name.href = media.href; name.textContent = i.name;
      var line = document.createElement('p'); line.className = 'muted';
      line.textContent = i.status === 'in' ? i.quantity + ' × ' + price(i.price) : STATUS_TEXT[i.status];
      info.appendChild(name); info.appendChild(line); li.appendChild(media); li.appendChild(info); drawerList.appendChild(li);
    });
    var has = rows.length > 0;
    drawerList.classList.toggle('hidden', !has); drawerFoot.classList.toggle('hidden', !has);
    drawerEmpty.classList.toggle('hidden', has); drawerBody.classList.toggle('has-items', has);
    if (has) drawerFoot.querySelector('[data-drawer-subtotal]').textContent = price(cart.subtotal);
  }

  // ---- Cart page (cart.html#cart) ----
  var cartView = document.querySelector('[data-view="cart"]');
  var listCart = cartView && cartView.querySelector('[data-cart-items]'), listSaved = cartView && cartView.querySelector('[data-saved-items]');
  function fillRow(i) {
    var row = fromTemplate('tpl-cart-row');
    row.dataset.productId = i.product_id; row.dataset.status = i.status;
    var link = base + 'shop.html?id=' + i.product_id + '#product';
    var media = row.querySelector('.media'); setImage(media, i.image, i.name);
    var h = row.querySelector('h3'), a = document.createElement('a'); a.href = link; a.textContent = i.name; h.appendChild(a);
    row.querySelector('.price').textContent = price(i.price);
    var badge = row.querySelector('.stock-badge');
    badge.textContent = i.status === 'in' && i.stock <= 5 ? 'Only ' + i.stock + ' left' : STATUS_TEXT[i.status];
    badge.classList.add(i.status === 'in' ? 'in' : 'out');
    var qty = row.querySelector('[data-qty] input');
    qty.value = i.quantity; qty.dataset.max = i.stock; qty.setAttribute('aria-label', 'Quantity of ' + i.name);
    var canChange = i.status === 'in' && !i.saved;
    row.querySelectorAll('[data-qty] button, [data-qty] input').forEach(function (el) { el.disabled = !canChange; });
    row.querySelector('[data-qty-minus]').disabled = !canChange || i.quantity <= 1;
    row.querySelector('[data-qty-plus]').disabled = !canChange || i.quantity >= i.stock;
    var later = row.querySelector('[data-save-later]');
    later.innerHTML = i.saved ? '<i class="bi bi-cart-plus"></i> Move to cart' : '<i class="bi bi-bookmark"></i> Save for later';
    if (i.saved && i.status !== 'in') later.disabled = true;           // nothing to buy, so it cannot go back into the cart
    return row;
  }
  function renderPage(cart) {
    if (!listCart) return;
    listCart.innerHTML = ''; listSaved.innerHTML = '';
    (cart ? cart.items : []).forEach(function (i) { (i.saved ? listSaved : listCart).appendChild(fillRow(i)); });
    setState(listCart, 'ready'); setState(listSaved, 'ready');
    // Summary: the subtotal is real now. Shipping, tax and total come in step B3 (store settings).
    var sub = cartView.querySelector('.summary .summary-row dd'); if (sub) sub.textContent = cart && cart.count ? price(cart.subtotal) : '-';
    var go = cartView.querySelector('.summary a[href="#checkout"]');
    if (go) { var off = !cart || !cart.count; go.classList.toggle('is-disabled', off); go.setAttribute('aria-disabled', String(off)); }
  }
  if (cartView) {
    // Signed out: the empty card asks the visitor to sign in instead
    if (!signedIn()) {
      var empty = cartView.querySelector('[data-cart-empty]');
      empty.querySelector('h3').textContent = 'Sign in to see your cart.';
      empty.querySelector('p').textContent = 'Your cart is saved to your account, so it is there on any device.';
      var btn = empty.querySelector('a'); btn.textContent = 'Sign in'; btn.href = AUTH.loginUrl;
    }
    cartView.addEventListener('click', function (e) {
      var go = e.target.closest('a.is-disabled'); if (go) { e.preventDefault(); toast('Your cart is empty.', 'error'); return; }
      var row = e.target.closest('.cart-row'); if (!row || row.classList.contains('busy')) return;
      var id = row.dataset.productId, input = row.querySelector('[data-qty] input');
      if (e.target.closest('[data-qty-plus]')) change(row, id, { quantity: (+input.value || 1) + 1 });
      else if (e.target.closest('[data-qty-minus]')) change(row, id, { quantity: Math.max(1, (+input.value || 1) - 1) });
      else if (e.target.closest('[data-remove-item]')) change(row, id, null, 'Item removed.');
      else if (e.target.closest('[data-save-later]')) {
        var toSaved = row.parentNode === listCart;
        change(row, id, { saved: toSaved }, toSaved ? 'Saved for later.' : 'Moved to cart.');
      }
    });
    // Typing a quantity: sent when the box loses focus or Enter is pressed
    cartView.addEventListener('change', function (e) {
      if (!e.target.matches('[data-qty] input')) return;
      var row = e.target.closest('.cart-row'), n = parseInt(e.target.value, 10);
      var max = parseInt(e.target.dataset.max, 10) || 1;
      if (!(n >= 1)) n = 1; if (n > max) { n = max; toast('Only ' + max + ' left in stock.', 'error'); }
      change(row, row.dataset.productId, { quantity: n });
    });
  }
  // One change on the cart page. body null means delete.
  function change(row, id, body, message) {
    row.classList.add('busy');
    var req = body ? apiFetch(API.cart + '/' + encodeURIComponent(id), { method: 'PATCH', body: body })
                   : apiFetch(API.cart + '/' + encodeURIComponent(id), { method: 'DELETE' });
    req.then(function (cart) { Cart.render(cart); if (message) toast(message, 'success'); })
       .catch(function () { row.classList.remove('busy'); Cart.load(); });   // apiFetch showed the error; redraw from the server
  }

  // ---- Shared ----
  Cart.render = function (cart) { Cart.data = cart; renderBadge(cart); renderDrawer(cart); renderPage(cart); };
  Cart.load = function () {
    if (!signedIn()) { Cart.render(null); return Promise.resolve(null); }
    if (listCart) { setState(listCart, 'loading'); }
    return apiFetch(API.cart, { quiet: true }).then(Cart.render).catch(function (err) {
      if (listCart) setState(listCart, 'error', { message: err.status === 0 ? 'Could not reach the store. Check that the server is running.' : err.message, retry: Cart.load });
    });
  };
  Cart.add = function (productId, quantity, button) {
    if (!signedIn()) { goSignIn(); return; }
    if (button) button.disabled = true;
    apiFetch(API.cart, { method: 'POST', body: { product_id: Number(productId), quantity: quantity || 1 } })
      .then(function (cart) { Cart.render(cart); toast('Added to cart.', 'success'); })
      .catch(function () {})                                         // apiFetch already showed why (for example "Only 2 left")
      .then(function () { if (button) button.disabled = false; });
  };

  // Add to cart: product cards ([data-add-cart]) and the product page ([data-pd-add] with its quantity box)
  document.addEventListener('click', function (e) {
    var card = e.target.closest('[data-add-cart]');
    if (card) { var holder = card.closest('[data-product-id]'); if (holder) Cart.add(holder.dataset.productId, 1, card); return; }
    var pd = e.target.closest('[data-pd-add]');
    if (pd && pd.dataset.productId) {
      var q = document.querySelector('[data-pd-qty]');
      Cart.add(pd.dataset.productId, Math.max(1, parseInt(q && q.value, 10) || 1), pd);
    }
  });

  Cart.load();
})();
