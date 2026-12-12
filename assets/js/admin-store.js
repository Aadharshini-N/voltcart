/* ===== Admin store views (step 4): dashboard, inventory and customers =====
   Connects three views of panel.html to the backend:
     GET   /api/admin/dashboard                       the numbers, 30-day sales, low stock and recent orders
     GET   /api/admin/inventory?q=&level=             the stock list (answers { items, total })
     PATCH /api/admin/inventory/{productId}  { stock } sets the stock of one product
     GET   /api/admin/customers?q=&status=            the customer list (answers { items, total })
     GET   /api/admin/customers/{id}                  one customer with their addresses
     PATCH /api/admin/customers/{id}/status  { status }   "blocked" or "active"
   Searching and filtering is done by the server. Revenue, counts and stock levels are worked out by the server too.
   Uses admin.js: apiFetch, setState, fromTemplate, toast, closeModals and setCustomerStatus.
   Runs only on panel.html with a saved admin session. */
(function () {
  if (!document.querySelector('[data-view="dashboard"]') || !Session.token()) return;

  // ---------- Small helpers (same style as admin-orders.js) ----------
  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function price(n) { return money.format(Number(n) || 0); }
  function title(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function loadError(e) { return e && e.status === 0 ? 'Could not reach the server. Check that it is running.' : (e && e.message) || 'Something went wrong.'; }
  function busy(form, on) { all('[type=submit]', form).forEach(function (b) { b.disabled = on; }); }
  function hashName() { return location.hash.slice(1) || 'dashboard'; }

  var ORDER_CLASS = { pending: 'warning', confirmed: 'info', packed: 'info', shipped: 'info', delivered: 'success', cancelled: 'danger' };
  var STOCK_CLASS = { ok: 'success', low: 'warning', out: 'danger' };
  var STOCK_TEXT = { ok: 'In stock', low: 'Low stock', out: 'Out of stock' };

  /* ======================= Dashboard ======================= */
  var recentBody = $('[data-recent-orders]'), lowList = $('[data-lowstock-list]'), chartBox = $('[data-sales-chart]');
  var chartEmpty = chartBox.innerHTML;                      // the "No data yet" message from panel.html
  var dashLatest = 0;

  // A bar chart drawn as inline SVG: one bar per day, with the date and amount as a tooltip.
  // Also used by admin-reports.js. period is words for screen readers, for example "the last 30 days".
  window.drawSalesChart = drawChart;
  function drawChart(chartBox, chartEmpty, sales, period) {
    var max = 0;
    sales.forEach(function (d) { if (d.total > max) max = d.total; });
    if (!sales.length || max === 0) {                        // no sales in the period: keep the empty message
      chartBox.classList.remove('has-chart');
      chartBox.innerHTML = chartEmpty;
      chartBox.setAttribute('aria-label', 'Sales over time: no sales in ' + period);
      return;
    }
    var W = 600, H = 220, left = 8, bottom = 24, top = 8;
    var slot = (W - left) / sales.length, barW = Math.max(slot - Math.min(3, slot * 0.3), 1), plotH = H - bottom - top;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Sales for ' + period + '">';
    sales.forEach(function (d, i) {
      var h = d.total > 0 ? Math.max(Math.round(d.total / max * plotH), 2) : 0;
      var x = left + i * slot, y = top + plotH - h;
      var tip = d.date + ': ' + price(d.total);
      // The invisible full-height rect makes days with no sales easy to hover too
      svg += '<g><title>' + tip + '</title><rect x="' + x + '" y="' + top + '" width="' + barW + '" height="' + plotH + '" fill="transparent"/>' +
        (h ? '<rect class="bar" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + h + '" rx="2"/>' : '') + '</g>';
    });
    // Base line plus the first and last dates, and the largest day
    svg += '<line class="axis" x1="' + left + '" x2="' + W + '" y1="' + (top + plotH) + '" y2="' + (top + plotH) + '"/>';
    svg += '<text class="label" x="' + left + '" y="' + (H - 6) + '">' + sales[0].date + '</text>';
    svg += '<text class="label" x="' + W + '" y="' + (H - 6) + '" text-anchor="end">' + sales[sales.length - 1].date + '</text>';
    svg += '<text class="label" x="' + left + '" y="' + (top + 10) + '">Highest day: ' + price(max) + '</text>';
    svg += '</svg>';
    chartBox.classList.add('has-chart');
    chartBox.innerHTML = svg;
    chartBox.setAttribute('aria-label', 'Sales over ' + period + '. Highest day ' + price(max) + '.');
  }

  function recentRow(o) {
    var tr = fromTemplate('tpl-recent-order-row');
    tr.dataset.orderId = o.id; tr.dataset.status = o.status;
    $('[data-order-ref]', tr).textContent = '#' + o.id;
    $('[data-order-customer]', tr).textContent = o.customer.name;
    $('[data-order-date]', tr).textContent = o.date;
    $('[data-order-total]', tr).textContent = price(o.total);
    var b = $('[data-order-badge]', tr);
    b.textContent = title(o.status); b.className = 'status ' + (ORDER_CLASS[o.status] || '');
    return tr;
  }
  function lowItem(p) {
    var li = fromTemplate('tpl-lowstock-item');
    li.dataset.productId = p.product_id;
    $('[data-low-name]', li).textContent = p.name;
    var s = $('[data-low-stock]', li);
    s.textContent = p.stock === 0 ? 'Out of stock' : p.stock + ' left';
    s.className = 'status ' + (p.stock === 0 ? 'danger' : 'warning');
    return li;
  }

  function loadDashboard() {
    var mine = ++dashLatest;
    setState(recentBody, 'loading'); setState(lowList, 'loading');
    return apiFetch(API.dashboard, { quiet: true }).then(function (d) {
      if (mine !== dashLatest) return;
      $('[data-stat="revenue"]').textContent = price(d.revenue);
      $('[data-stat="orders"]').textContent = d.orders;
      $('[data-stat="customers"]').textContent = d.customers;
      $('[data-stat="products"]').textContent = d.products;
      drawChart(chartBox, chartEmpty, d.sales, 'the last 30 days');
      lowList.innerHTML = ''; d.low_stock.forEach(function (p) { lowList.appendChild(lowItem(p)); });
      setState(lowList, 'ready');
      recentBody.innerHTML = ''; d.recent_orders.forEach(function (o) { recentBody.appendChild(recentRow(o)); });
      setState(recentBody, 'ready');
    }).catch(function (e) {
      if (mine !== dashLatest) return;
      var m = loadError(e);
      setState(recentBody, 'error', { message: m, retry: loadDashboard });
      setState(lowList, 'error', { message: m, retry: loadDashboard });
    });
  }

  /* ======================= Inventory ======================= */
  var invForm = $('#inventory-filter'), invBody = $('[data-inventory-list]');
  var invEmpty = $('[data-inventory-empty]'), invNone = $('[data-inventory-none]');
  var invLatest = 0;

  function invRow(p) {
    var tr = fromTemplate('tpl-inventory-row');
    tr.dataset.productId = p.product_id; tr.dataset.level = p.level;
    $('[data-inv-name]', tr).textContent = p.name;
    $('[data-inv-category]', tr).textContent = p.category || '-';
    $('[data-inv-stock]', tr).textContent = p.stock;
    var b = $('[data-inv-level]', tr);
    b.textContent = STOCK_TEXT[p.level] || p.level; b.className = 'status ' + (STOCK_CLASS[p.level] || '');
    return tr;
  }
  // setState shows the "No stock to track yet" card for an empty list. With a search or filter active, show "No results" instead.
  function invCards() {
    var has = invBody.rows.length > 0, filtered = !!(invForm.elements.q.value.trim() || invForm.elements.level.value);
    invNone.classList.toggle('hidden', !(filtered && !has));
    invEmpty.classList.toggle('hidden', has || filtered);
  }
  function loadInventory() {
    var f = invForm.elements, params = new URLSearchParams(), mine = ++invLatest;
    if (f.q.value.trim()) params.set('q', f.q.value.trim());
    if (f.level.value) params.set('level', f.level.value);
    invNone.classList.add('hidden'); setState(invBody, 'loading');
    return apiFetch(API.inventory + (params.toString() ? '?' + params : ''), { quiet: true }).then(function (data) {
      if (mine !== invLatest) return;
      invBody.innerHTML = '';
      data.items.forEach(function (p) { invBody.appendChild(invRow(p)); });
      setState(invBody, 'ready'); invCards();
      if (data.total > data.items.length) toast('Showing ' + data.items.length + ' of ' + data.total + ' products. Narrow the search to see the rest.');
    }).catch(function (e) { if (mine === invLatest) setState(invBody, 'error', { message: loadError(e), retry: loadInventory }); });
  }

  invForm.addEventListener('submit', function (e) { e.preventDefault(); loadInventory(); });
  invForm.elements.level.addEventListener('change', loadInventory);
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-clear-inventory-filters]')) { invForm.reset(); loadInventory(); }
  });

  // Update stock: admin.js fills in the product and clears the field; here the form is saved after it passes the checks
  var stockForm = $('#stock-form');
  stockForm.addEventListener('validsubmit', function () {
    var id = stockForm.dataset.productId;
    if (!id) { toast('Choose a product from the inventory list first.', 'error'); return; }
    busy(stockForm, true);
    apiFetch(API.inventory + '/' + id, { method: 'PATCH', body: { stock: parseInt(stockForm.elements.stock.value, 10) } }).then(function () {
      closeModals(); toast('Stock updated.', 'success');
      loadInventory();                                       // the level badge and the filter result come from the server
    }).catch(function (e) { toast(loadError(e), 'error'); }).then(function () { busy(stockForm, false); });
  });

  /* ======================= Customers ======================= */
  var custForm = $('#customer-filter'), custBody = $('[data-customer-list]');
  var custEmpty = $('[data-customers-empty]'), custNone = $('[data-customers-none]');
  var drawer = $('#drawer-customer'), addrList = $('[data-cust-addresses]'), addrNone = $('[data-cust-no-addresses]');
  var custLatest = 0;

  function custBadge(el, status) {
    el.textContent = title(status); el.className = 'status ' + (status === 'blocked' ? 'danger' : 'success');
  }
  function custRow(c) {
    var tr = fromTemplate('tpl-customer-row');
    tr.dataset.customerId = c.id; tr.dataset.status = c.status;
    $('[data-cust-name]', tr).textContent = c.name;
    $('[data-cust-email]', tr).textContent = c.email;
    $('[data-cust-phone]', tr).textContent = c.phone || '-';
    $('[data-cust-orders]', tr).textContent = c.orders;
    $('[data-cust-joined]', tr).textContent = c.joined;
    custBadge($('[data-cust-badge]', tr), c.status);
    return tr;
  }
  function custCards() {
    var has = custBody.rows.length > 0, filtered = !!(custForm.elements.q.value.trim() || custForm.elements.status.value);
    custNone.classList.toggle('hidden', !(filtered && !has));
    custEmpty.classList.toggle('hidden', has || filtered);
  }
  function loadCustomers() {
    var f = custForm.elements, params = new URLSearchParams(), mine = ++custLatest;
    if (f.q.value.trim()) params.set('q', f.q.value.trim());
    if (f.status.value) params.set('status', f.status.value);
    custNone.classList.add('hidden'); setState(custBody, 'loading');
    return apiFetch(API.customers + (params.toString() ? '?' + params : ''), { quiet: true }).then(function (data) {
      if (mine !== custLatest) return;
      custBody.innerHTML = '';
      data.items.forEach(function (c) { custBody.appendChild(custRow(c)); });
      setState(custBody, 'ready'); custCards();
      if (data.total > data.items.length) toast('Showing ' + data.items.length + ' of ' + data.total + ' customers. Narrow the search to see the rest.');
    }).catch(function (e) { if (mine === custLatest) setState(custBody, 'error', { message: loadError(e), retry: loadCustomers }); });
  }

  custForm.addEventListener('submit', function (e) { e.preventDefault(); loadCustomers(); });
  custForm.elements.status.addEventListener('change', loadCustomers);
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-clear-customer-filters]')) { custForm.reset(); loadCustomers(); }
  });

  // Put one customer (the detail answer) into the drawer
  function fillDrawer(c) {
    drawer.dataset.customerId = c.id;
    $('[data-cust="name"]', drawer).textContent = c.name;
    $('[data-cust="email"]', drawer).textContent = c.email;
    $('[data-cust="phone"]', drawer).textContent = c.phone || '-';
    $('[data-cust="joined"]', drawer).textContent = c.joined;
    $('[data-cust="orders"]', drawer).textContent = c.orders;
    addrList.innerHTML = '';
    (c.addresses || []).forEach(function (a) {
      var li = document.createElement('li'), box = document.createElement('div'), who = document.createElement('strong'), line = document.createElement('div');
      who.textContent = a.name + (a.phone ? ' · ' + a.phone : '');
      line.textContent = [a.address, a.city, a.state, a.pincode].filter(Boolean).join(', ');
      box.appendChild(who); box.appendChild(line); li.appendChild(box); addrList.appendChild(li);
    });
    addrList.classList.toggle('hidden', !addrList.children.length);
    addrNone.classList.toggle('hidden', addrList.children.length > 0);
    setCustomerStatus(c.status);
  }
  function clearDrawer() {
    drawer.dataset.customerId = '';
    all('[data-cust]', drawer).forEach(function (d) { d.textContent = '-'; });
    addrList.innerHTML = ''; addrList.classList.add('hidden'); addrNone.classList.remove('hidden');
    setCustomerStatus('');
  }
  // Keep the table row in step with a change made in the drawer
  function updateRow(id, status) {
    var row = custBody.querySelector('tr[data-customer-id="' + id + '"]'); if (!row) return;
    row.dataset.status = status; custBadge($('[data-cust-badge]', row), status);
    // With a status filter on, the row may no longer belong in the list, so ask the server again
    if (custForm.elements.status.value && custForm.elements.status.value !== status) loadCustomers();
  }

  // View: admin.js opens the drawer; this loads the customer into it
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open-drawer="drawer-customer"]'); if (!b) return;
    var row = b.closest('tr'); if (!row) return;
    var id = row.dataset.customerId; clearDrawer();
    apiFetch(API.customers + '/' + id, { quiet: true }).then(fillDrawer).catch(function (err) {
      closeDrawers(); toast(loadError(err), 'error');
    });
  });

  // Block / unblock: admin.js asks "Are you sure?"; the red Confirm button sends the change
  $('[data-confirm-block]').addEventListener('click', function () {
    var id = drawer.dataset.customerId; if (!id) return;
    var next = drawer.dataset.status === 'blocked' ? 'active' : 'blocked';
    var btn = this; btn.disabled = true;
    apiFetch(API.customers + '/' + id + '/status', { method: 'PATCH', body: { status: next } }).then(function (c) {
      closeModals(); fillDrawer(c); updateRow(id, c.status);
      toast(c.status === 'blocked' ? 'Customer blocked. They can no longer sign in or order.' : 'Customer unblocked.', 'success');
    }).catch(function (e) { toast(loadError(e), 'error'); }).then(function () { btn.disabled = false; });
  });
  clearDrawer();

  /* ======================= Load the view that is showing ======================= */
  // Each visit asks the server again, so the numbers are never stale
  function route() {
    var v = hashName();
    if (v === 'dashboard') loadDashboard();
    else if (v === 'inventory') loadInventory();
    else if (v === 'customers') loadCustomers();
  }
  window.addEventListener('hashchange', route);
  route();
})();