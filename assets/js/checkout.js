/* ===== Checkout: saved addresses, delivery, place order, confirmation (customer/cart.html) =====
   Loaded after script.js. Uses GET/POST /api/checkout and GET /api/addresses. All prices come from the server. */
document.addEventListener('DOMContentLoaded', function () {
  var form = document.getElementById('checkout-form');
  if (!form) return;
  var FIELDS = ['name', 'phone', 'address', 'city', 'state', 'pincode'];
  var LAST_ORDER = 'vc_last_order';                        // so the confirmation survives a page refresh
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function price(n) { return money.format(Number(n) || 0); }
  var addressList = form.querySelector('[data-address-list]');
  var placeButton = form.querySelector('[type=submit]');
  var shownTotal = null, sending = false;

  function signedIn() { var u = Session.user(); return !!(Session.token() && u && u.role === 'customer'); }

  // "Name x 2 ... price" lines for the review step and the confirmation
  function renderItems(box, items) {
    box.innerHTML = '';
    items.forEach(function (i) {
      var row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      row.className = 'summary-row';
      dt.textContent = i.name + ' × ' + i.quantity; dd.textContent = price(i.price * i.quantity);
      row.appendChild(dt); row.appendChild(dd); box.appendChild(row);
    });
  }

  /* ---------- Saved addresses ---------- */
  function useAddress(a) {
    FIELDS.forEach(function (f) { form.elements[f].value = a[f]; form.elements[f].classList.remove('invalid'); });
  }
  function loadAddresses() {
    setState(addressList, 'loading');
    apiFetch(API.addresses, { quiet: true }).then(function (rows) {
      addressList.innerHTML = '';
      rows.forEach(function (a) {
        var label = document.createElement('label'), radio = document.createElement('input'), text = document.createElement('span');
        label.className = 'pay-option'; radio.type = 'radio'; radio.name = 'saved_address';
        text.textContent = a.name + ', ' + a.address + ', ' + a.city + ', ' + a.state + ' ' + a.pincode + ' (' + a.phone + ')';
        radio.addEventListener('change', function () { useAddress(a); });
        label.appendChild(radio); label.appendChild(text); addressList.appendChild(label);
      });
      setState(addressList, 'ready');
      // Start with the newest address, unless the customer has already typed something
      if (rows.length && FIELDS.every(function (f) { return !form.elements[f].value.trim(); })) {
        addressList.querySelector('input').checked = true; useAddress(rows[0]);
      }
    }).catch(function () { setState(addressList, 'error', { retry: loadAddresses }); });
  }
  // Editing a field by hand means the saved address is no longer the one selected
  form.addEventListener('input', function (e) {
    if (FIELDS.indexOf(e.target.name) < 0) return;
    var picked = addressList.querySelector('input:checked'); if (picked) picked.checked = false;
  });

  /* ---------- Delivery, items and totals ---------- */
  function loadSummary() {
    placeButton.disabled = true;
    return apiFetch(API.checkout, { quiet: true }).then(function (data) {
      Cart.render(data);                                   // header badge, drawer and order summary
      if (!data.count) { toast('Your cart is empty.', 'error'); window.location.replace('#cart'); return; }
      shownTotal = data.total;
      form.querySelector('[data-delivery-fee]').textContent = data.shipping ? price(data.shipping) : 'Free';
      var note = form.querySelector('[data-delivery-note]'), min = data.delivery.free_shipping_min;
      note.classList.toggle('hidden', min === null || !data.delivery.fee);
      if (min !== null) note.textContent = data.subtotal >= min
        ? 'Your order qualifies for free delivery (orders of ' + price(min) + ' or more).'
        : 'Delivery is free on orders of ' + price(min) + ' or more. Add ' + price(min - data.subtotal) + ' to qualify.';
      renderItems(form.querySelector('[data-review-items]'), data.items.filter(function (i) { return !i.saved && i.status === 'in'; }));
      placeButton.disabled = false;
    }).catch(function (err) { toast(err.message, 'error'); });
  }

  /* ---------- Place order ---------- */
  // Runs after the shared validator (registered first), which marks bad fields. Steps 1 to 3 never get here.
  form.addEventListener('submit', function () {
    if (form.querySelector('.input.invalid')) { toast('Please check the delivery address.', 'error'); return; }
    if (sending) return;
    var body = { payment_method: 'cod', expected_total: shownTotal };
    FIELDS.forEach(function (f) { body[f] = form.elements[f].value.trim(); });
    sending = true; placeButton.disabled = true;
    apiFetch(API.checkout, { method: 'POST', body: body }).then(function (order) {
      var user = Session.user();
      try {
        sessionStorage.setItem(LAST_ORDER, JSON.stringify({ user_id: user.id, order: order }));
        window.location.hash = 'confirmation';
        window.location.reload();                          // fresh page: empty checkout form, new cart count
      } catch (e) { showOrder(order); window.location.hash = 'confirmation'; Cart.load(); }
    }).catch(function () {                                 // apiFetch showed why; reload what changed
      sending = false; loadSummary();
    });
  });

  /* ---------- Confirmation ---------- */
  function showOrder(o) {
    var view = document.querySelector('[data-view="confirmation"]');
    var values = Object.assign({ order_id: o.id, date: o.date, payment: 'Cash on delivery' }, o.address);
    Object.keys(values).forEach(function (k) {
      var el = view.querySelector('[data-confirm="' + k + '"]'); if (el) el.textContent = values[k];
    });
    renderItems(view.querySelector('[data-confirm-items]'), o.items);
    var totals = [o.subtotal, o.shipping, o.tax, o.total];
    view.querySelectorAll('.summary-rows:not([data-confirm-items]) dd').forEach(function (dd, n) { dd.textContent = price(totals[n]); });
  }
  function lastOrder() {
    try {
      var saved = JSON.parse(sessionStorage.getItem(LAST_ORDER)), user = Session.user();
      return saved && user && saved.user_id === user.id ? saved.order : null;
    } catch (e) { return null; }
  }

  /* ---------- Which view is open ---------- */
  function onView() {
    if (location.hash === '#checkout') {
      if (!signedIn()) { window.location.replace(AUTH.loginUrl); return; }
      loadSummary(); loadAddresses();
    } else if (location.hash === '#confirmation') {
      var order = signedIn() && lastOrder();
      if (order) showOrder(order); else window.location.replace('#cart');
    }
  }
  window.addEventListener('hashchange', onView);
  onView();
});