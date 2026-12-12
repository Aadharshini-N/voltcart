/* ===== Admin orders (step 3): list, detail, status update, cancel and print =====
   Connects the Orders and Order detail views of panel.html to /api/admin/orders:
     GET  /api/admin/orders?status=&q=&start_date=&end_date=   the list (answers { items, total })
     GET  /api/admin/orders/{id}                                 one order
     PATCH /api/admin/orders/{id}/status   { status }            moves the order one step forward
     POST /api/admin/orders/{id}/cancel                          pending, confirmed or packed only; the server puts the stock back
   All filtering is done by the server. An order opens as panel.html?order=ID#order-detail, so it survives a refresh.
   Uses admin.js: apiFetch, setState, fromTemplate, toast, setOrderStatus and fillOrderDetail.
   Runs only on panel.html with a saved admin session. */
(function () {
  var of = document.getElementById('order-filter'), detail = document.querySelector('[data-view="order-detail"]');
  if (!of || !detail || !Session.token()) return;

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function price(n) { return money.format(Number(n) || 0); }
  function title(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function loadError(e) { return e && e.status === 0 ? 'Could not reach the server. Check that it is running.' : (e && e.message) || 'Something went wrong.'; }

  var STATUS_CLASS = { pending: 'warning', confirmed: 'info', packed: 'info', shipped: 'info', delivered: 'success', cancelled: 'danger' };
  var CAN_CANCEL = ['pending', 'confirmed', 'packed'];
  var PAYMENT = { cod: 'Cash on delivery', upi: 'UPI', card: 'Card', netbanking: 'Net banking' };
  // The same wording as the customer's cancel and return popups
  var REASONS = { changed_mind: 'Changed my mind', ordered_by_mistake: 'Ordered by mistake', found_elsewhere: 'Found it elsewhere',
    damaged: 'Item arrived damaged', wrong_item: 'Wrong item received', not_as_described: 'Not as described', other: 'Other' };

  function badge(el, status) {
    el.textContent = status ? title(status) : '';
    el.className = 'status' + (STATUS_CLASS[status] ? ' ' + STATUS_CLASS[status] : '');
  }

  /* ---------------- List ---------------- */
  var tabs = $('[data-status-tabs]'), oBody = $('[data-order-list]');
  var oEmpty = $('[data-orders-empty]'), oNone = $('[data-orders-none]');
  var latest = 0;                                           // only the newest search may draw its answer

  function orderRow(o) {
    var tr = fromTemplate('tpl-order-row');
    tr.dataset.orderId = o.id; tr.dataset.status = o.status; tr.dataset.date = o.date;
    $('[data-order-ref]', tr).textContent = '#' + o.id;
    $('[data-order-customer]', tr).textContent = o.customer.name;
    $('[data-order-date]', tr).textContent = o.date;
    $('[data-order-items]', tr).textContent = o.item_count;
    $('[data-order-total]', tr).textContent = price(o.total);
    badge($('[data-order-badge]', tr), o.status);
    return tr;
  }
  // setState shows the "No orders yet" card for an empty list. When a search or filter is active, show "No results" instead.
  function syncCards() {
    var f = of.elements, has = oBody.rows.length > 0;
    var filtered = !!((tabs.dataset.activeStatus || '') || f.q.value.trim() || f.start_date.value || f.end_date.value);
    oNone.classList.toggle('hidden', !(filtered && !has));
    oEmpty.classList.toggle('hidden', has || filtered);
  }
  function loadOrders() {
    var f = of.elements, params = new URLSearchParams(), mine = ++latest;
    if (tabs.dataset.activeStatus) params.set('status', tabs.dataset.activeStatus);
    if (f.q.value.trim()) params.set('q', f.q.value.trim());
    if (f.start_date.value) params.set('start_date', f.start_date.value);
    if (f.end_date.value) params.set('end_date', f.end_date.value);
    oNone.classList.add('hidden'); setState(oBody, 'loading');
    return apiFetch(API.orders + (params.toString() ? '?' + params : ''), { quiet: true }).then(function (data) {
      if (mine !== latest) return;
      oBody.innerHTML = '';
      data.items.forEach(function (o) { oBody.appendChild(orderRow(o)); });
      setState(oBody, 'ready'); syncCards();
      if (data.total > data.items.length) toast('Showing the newest ' + data.items.length + ' of ' + data.total + ' orders. Narrow the search to see the rest.');
    }).catch(function (e) { if (mine === latest) setState(oBody, 'error', { message: loadError(e), retry: loadOrders }); });
  }

  of.addEventListener('submit', function (e) {
    e.preventDefault();
    var a = of.elements.start_date, b = of.elements.end_date;
    if (a.value && b.value && b.value < a.value) { b.focus(); toast('The end date must be on or after the start date.', 'error'); return; }
    loadOrders();
  });
  // admin.js (the status tab block) sets the active tab and data-active-status first; this runs after it
  tabs.addEventListener('click', function (e) {
    var t = e.target.closest('.tab'); if (!t) return;
    all('.tab', tabs).forEach(function (b) { b.setAttribute('aria-selected', String(b === t)); });
    loadOrders();
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-clear-order-filters]')) return;
    of.reset(); tabs.dataset.activeStatus = '';
    all('.tab', tabs).forEach(function (b, i) { b.classList.toggle('active', i === 0); b.setAttribute('aria-selected', String(i === 0)); });
    loadOrders();
  });
  // View links: put the order id in the address first, so the detail page can be refreshed
  oBody.addEventListener('click', function (e) {
    var link = e.target.closest('a[href="#order-detail"]'), tr = link && link.closest('tr');
    if (tr) history.replaceState(null, '', location.pathname + '?order=' + tr.dataset.orderId + location.hash);
  });

  /* ---------------- Detail ---------------- */
  var stack = $('.stack', detail), printButtons = all('[data-print]', detail), cancelButton = $('[data-cancel-order]', detail);
  var shown = '';                                           // id of the order drawn in the detail view
  var latestDetail = 0, saving = false;

  function orderIdFromUrl() {
    var id = new URLSearchParams(location.search).get('order') || '';
    return /^\d{1,9}$/.test(id) ? id : '';                  // order ids are plain numbers
  }
  // The text fillOrderDetail (admin.js) puts into the [data-od] fields. Money is formatted here, so a 0 still shows.
  function flat(o) {
    var a = o.address, c = o.customer;
    return { id: o.id, status: o.status, ref: '#' + o.id, name: c.name, email: c.email, phone: c.phone, date: o.date,
      payment: PAYMENT[o.payment_method] || o.payment_method, ship_name: a.name, ship_phone: a.phone,
      address: a.address, city: a.city, state: a.state, pincode: a.pincode,
      subtotal: price(o.subtotal), shipping: price(o.shipping), tax: price(o.tax), total: price(o.total) };
  }
  function cell(tr, text) { var td = document.createElement('td'); td.textContent = text; tr.appendChild(td); }

  function fillItems(o) {
    var body = $('[data-order-items-list]', detail); body.innerHTML = '';
    o.items.forEach(function (i) {
      var tr = fromTemplate('tpl-order-item-row');
      tr.dataset.productId = i.product_id || '';
      $('[data-item-name]', tr).textContent = i.name;
      $('[data-item-qty]', tr).textContent = i.quantity;
      $('[data-item-price]', tr).textContent = price(i.price);
      $('[data-item-total]', tr).textContent = price(i.price * i.quantity);
      body.appendChild(tr);
    });
    setState(body, 'ready');
    // The invoice lists price and total, the packing slip only the quantity
    all('[data-doc]', detail).forEach(function (doc) {
      var rows = $('[data-print-items]', doc), invoice = doc.dataset.doc === 'invoice'; rows.innerHTML = '';
      o.items.forEach(function (i) {
        var tr = document.createElement('tr'); cell(tr, i.name); cell(tr, i.quantity);
        if (invoice) { cell(tr, price(i.price)); cell(tr, price(i.price * i.quantity)); }
        rows.appendChild(tr);
      });
    });
  }

  // The customer's cancel reason and return request (user text, so it is only ever set with textContent)
  function requestRow(list, label, value) {
    var row = fromTemplate('tpl-order-request-row');
    $('[data-req-label]', row).textContent = label; $('[data-req-value]', row).textContent = value;
    list.appendChild(row);
  }
  function fillRequests(o) {
    var card = $('[data-order-requests]', detail), list = $('[data-request-list]', card); list.innerHTML = '';
    var c = o && o.cancel_request, r = o && o.return_request;
    if (c) {
      requestRow(list, 'Cancelled by', 'The customer');
      requestRow(list, 'Cancel reason', REASONS[c.reason] || c.reason);
      if (c.comment) requestRow(list, 'Customer note', c.comment);
      requestRow(list, 'Cancelled on', c.date);
    } else if (o && o.status === 'cancelled') {
      requestRow(list, 'Cancelled by', 'The store');
    }
    if (r) {
      requestRow(list, 'Return reason', REASONS[r.reason] || r.reason);
      requestRow(list, 'Return details', r.comment);
      requestRow(list, 'Return requested on', r.date);
    }
    card.classList.toggle('hidden', !list.children.length);
  }

  // Draws an order, or the "No order selected" state when o is null
  function show(o) {
    shown = o ? String(o.id) : '';
    fillOrderDetail(o ? flat(o) : null);                    // fields, stepper and the next-status control (admin.js)
    badge($('[data-order-badge]', detail), o ? o.status : '');
    stack.classList.toggle('hidden', !o);
    cancelButton.classList.toggle('hidden', !o || CAN_CANCEL.indexOf(o.status) < 0);
    printButtons.forEach(function (b) { b.disabled = !o; });
    fillRequests(o);
    if (o) fillItems(o); else { $('[data-order-items-list]', detail).innerHTML = ''; setState($('[data-order-items-list]', detail), 'empty'); }
  }
  function loadOrder(id) {
    var mine = ++latestDetail;
    return apiFetch(API.orders + '/' + id, { quiet: true }).then(function (o) { if (mine === latestDetail) show(o); })
      .catch(function (e) { if (mine !== latestDetail) return; show(null); toast(loadError(e), 'error'); });
  }
  show(null);

  // Update status: sends only the next step the select offers. The server checks it again.
  $('[data-save-status]', detail).addEventListener('click', function () {
    var id = shown, next = $('[data-order-status]', detail).value;
    if (!id || !next || saving) return;
    saving = true;
    apiFetch(API.orders + '/' + id + '/status', { method: 'PATCH', body: { status: next } })
      .then(function (o) { show(o); toast('Order #' + o.id + ' is now ' + o.status + '.', 'success'); })
      .catch(function () { loadOrder(id); })                // apiFetch showed the reason; draw the order as it really is now
      .then(function () { saving = false; });
  });

  // Cancel: the red button in the confirm popup. The server restores the stock, once.
  $('[data-confirm-cancel-order]').addEventListener('click', function () {
    var id = shown;
    if (!id || saving) return;
    saving = true;
    apiFetch(API.orders + '/' + id + '/cancel', { method: 'POST' })
      .then(function (o) { closeModals(); show(o); toast('Order #' + o.id + ' was cancelled and the stock was put back.', 'success'); })
      .catch(function () { closeModals(); loadOrder(id); })
      .then(function () { saving = false; });
  });

  /* ---------------- Views ---------------- */
  function route() {
    var view = location.hash.slice(1), id = orderIdFromUrl();
    if (view !== 'order-detail') {                          // leaving the detail view: forget the order and tidy the address
      shown = '';
      if (id) history.replaceState(null, '', location.pathname + location.hash);
    }
    if (view === 'orders') loadOrders();
    if (view === 'order-detail') {
      if (!id) show(null); else if (id !== shown) loadOrder(id);
    }
  }
  window.addEventListener('hashchange', route);
  route();
})();