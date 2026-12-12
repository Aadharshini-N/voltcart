/* ===== Account > Orders: list, filters, detail, tracker, invoice, cancel and return (/api/orders) =====
   Loaded on customer/account.html after script.js (which switches the tabs and marks the tracker).
   An order opens as account.html?order=ID#order-detail, so it can be refreshed. */
document.addEventListener('DOMContentLoaded', function () {
  var list = document.querySelector('[data-order-list]');
  if (!list || !Session.token()) return;
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function price(n) { return money.format(Number(n) || 0); }
  function title(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function markStatus(badge, status) {
    badge.textContent = title(status);
    badge.classList.toggle('in', status === 'delivered');
    badge.classList.toggle('out', status === 'cancelled');
  }

  /* ---------- List ---------- */
  var search = document.getElementById('order-search'), tabs = document.querySelector('[data-status-tabs]');
  var emptyCard = document.querySelector('[data-orders-empty]'), noResults = document.querySelector('[data-view="orders"] [data-noresults]');
  var latest = 0;                                            // ignore answers to older clicks
  function load() {
    var active = tabs.querySelector('.tab.active'), status = active ? active.dataset.status : '';
    var q = search.elements.order_id.value.trim(), mine = ++latest;
    var params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('order_id', q);
    noResults.classList.add('hidden');
    setState(list, 'loading');
    apiFetch(API.orders + '?' + params.toString(), { quiet: true }).then(function (orders) {
      if (mine !== latest) return;
      list.innerHTML = '';
      orders.forEach(function (o) {
        var row = fromTemplate('tpl-order-row');
        row.dataset.orderId = o.id; row.dataset.status = o.status;
        row.querySelector('[data-order-ref]').textContent = '#' + o.id;
        row.querySelector('[data-order-date]').textContent = o.date;
        row.querySelector('[data-order-total]').textContent = price(o.total);
        markStatus(row.querySelector('[data-order-status]'), o.status);
        row.querySelector('a').href = 'account.html?order=' + o.id + '#order-detail';
        list.appendChild(row);
      });
      setState(list, 'ready');
      if (!orders.length && (status || q)) { emptyCard.classList.add('hidden'); noResults.classList.remove('hidden'); }
    }).catch(function () { if (mine === latest) setState(list, 'error', { retry: load }); });
  }
  // These run after the handlers in script.js, so the active tab and the search box are already up to date
  tabs.addEventListener('click', function (e) { if (e.target.closest('.tab')) load(); });
  search.addEventListener('submit', load);
  document.addEventListener('click', function (e) { if (e.target.closest('[data-clear-order-filters]')) load(); });
  load();

  /* ---------- Detail and invoice ---------- */
  var view = document.querySelector('[data-view="order-detail"]');
  var detail = view.querySelector('.order-detail'), none = view.querySelector('[data-order-none]'), invoice = view.querySelector('.invoice');
  var cancelButton = view.querySelector('[data-open-modal="modal-cancel"]'), returnButton = view.querySelector('[data-open-modal="modal-return"]');
  var current = null;

  function fillTotals(box, o) {
    var values = [o.subtotal, o.shipping, o.tax, o.total];
    box.querySelectorAll('.summary-row dd').forEach(function (dd, n) { dd.textContent = price(values[n]); });
  }
  function show(o) {
    current = o;
    none.classList.toggle('hidden', !!o); detail.classList.toggle('hidden', !o); invoice.hidden = !o;
    if (!o) return;
    detail.dataset.orderId = o.id; detail.dataset.status = o.status;
    detail.querySelector('[data-order-ref]').textContent = '#' + o.id;
    window.setOrderStatus(o.status);
    markStatus(detail.querySelector('[data-order-status]'), o.status);

    var note = detail.querySelector('[data-order-note]');
    note.textContent = o.status === 'cancelled' ? 'This order was cancelled.' : o.return_requested ? 'Return requested. The store will contact you.' : '';
    note.classList.toggle('hidden', !note.textContent);
    cancelButton.classList.toggle('hidden', ['pending', 'confirmed', 'packed'].indexOf(o.status) < 0);
    returnButton.classList.toggle('hidden', o.status !== 'delivered' || o.return_requested);

    var items = detail.querySelector('[data-order-items]'), body = invoice.querySelector('tbody');
    items.innerHTML = ''; body.innerHTML = '';
    o.items.forEach(function (i) {
      var line = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      line.className = 'summary-row';
      dt.textContent = i.name + ' × ' + i.quantity; dd.textContent = price(i.price * i.quantity);
      line.appendChild(dt); line.appendChild(dd); items.appendChild(line);
      var tr = body.insertRow();
      [i.name, i.quantity, price(i.price)].forEach(function (text) { tr.insertCell().textContent = text; });
    });
    fillTotals(items.parentNode.querySelector('.summary-rows:not([data-order-items])'), o);
    fillTotals(invoice, o);
    var a = o.address, info = invoice.querySelectorAll('.review-list dd');
    info[0].textContent = '#' + o.id; info[1].textContent = o.date;
    info[2].textContent = [a.name, a.address, a.city, a.state + ' ' + a.pincode, a.phone].join(', ');
  }

  show(null);
  var id = new URLSearchParams(location.search).get('order');
  if (id) {
    none.classList.add('hidden');                            // do not flash "No order selected" while loading
    apiFetch(API.orders + '/' + encodeURIComponent(id)).then(show).catch(function () { show(null); });
  }

  /* ---------- Cancel and return popups ---------- */
  function connect(formId, action, message) {
    var form = document.getElementById(formId);
    // Runs after the shared validator, which marks missing fields
    form.addEventListener('submit', function () {
      if (form.querySelector('.invalid') || !current) return;
      var btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      apiFetch(API.orders + '/' + current.id + '/' + action, { method: 'POST',
        body: { reason: form.elements.reason.value, comment: form.elements.comment.value.trim() } })
        .then(function (order) { form.reset(); closeModals(); show(order); toast(message, 'success'); load(); })
        .catch(function () {})                               // apiFetch already showed the error toast
        .then(function () { btn.disabled = false; });
    });
  }
  connect('cancel-form', 'cancel', 'Order cancelled.');
  connect('return-form', 'return', 'Return request sent.');
});