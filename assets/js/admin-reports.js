/* ===== Admin reports and activity log (step 5) =====
   Connects two views of panel.html to the backend:
     GET /api/admin/reports?start_date=&end_date=                 summary, sales per day, top products
     GET /api/admin/reports/export?start_date=&end_date=          the same as a CSV file
     GET /api/admin/activity?q=&action=&start_date=&end_date=     answers { items, total }
   All figures and filtering come from the server.
   Uses admin.js (apiFetch, setState, fromTemplate, toast, logout) and drawSalesChart from admin-store.js.
   Runs only on panel.html with a saved admin session. */
(function () {
  if (!document.getElementById('report-range') || !Session.token()) return;

  function $(s, r) { return (r || document).querySelector(s); }
  function all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  function loadError(e) { return e && e.status === 0 ? 'Could not reach the server. Check that it is running.' : (e && e.message) || 'Something went wrong.'; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hashName() { return location.hash.slice(1); }

  /* ======================= Reports ======================= */
  var rf = $('#report-range'), from = rf.elements.start_date, to = rf.elements.end_date;
  var chart = $('[data-report-chart]'), chartEmpty = chart.innerHTML;
  var topList = $('[data-top-list]'), topEmpty = $('[data-top-empty]'), exportBtn = $('[data-export]');
  var applied = null;          // the range on screen: Export CSV downloads exactly this one
  var reportLatest = 0;

  function msg(input, text) {   // swap the error text next to a field (the default text is kept in data-def)
    var span = input.parentNode.querySelector('.error-msg'); if (!span) return;
    if (!span.dataset.def) span.dataset.def = span.textContent;
    span.textContent = text || span.dataset.def;
  }
  // "Last N days" counts today as one of the N days
  function usePreset(days) {
    var end = new Date(), start = new Date(); start.setDate(end.getDate() - (days - 1));
    from.value = iso(start); to.value = iso(end);
    from.classList.remove('invalid'); to.classList.remove('invalid');
  }
  function checkRange() {
    var bad = null;
    [from, to].forEach(function (i) {
      var b = !i.value; msg(i, '');
      if (!b && i === to && from.value && to.value < from.value) { b = true; msg(i, 'The end date must be on or after the start date.'); }
      i.classList.toggle('invalid', b); if (b && !bad) bad = i;
    });
    if (bad) bad.focus();
    return !bad;
  }
  function rangeQuery(r) { return '?' + new URLSearchParams(r); }

  function clearReport() {
    applied = null; exportBtn.disabled = true;
    all('[data-report]').forEach(function (el) { el.textContent = '-'; });
    drawSalesChart(chart, chartEmpty, [], 'this range');
    topList.innerHTML = ''; topList.classList.add('hidden'); topEmpty.classList.remove('hidden');
  }
  function showReport(d) {
    $('[data-report="revenue"]').textContent = money.format(d.revenue);
    $('[data-report="orders"]').textContent = d.orders;
    $('[data-report="new_customers"]').textContent = d.new_customers;
    $('[data-report="average_order_value"]').textContent = money.format(d.average_order_value);
    drawSalesChart(chart, chartEmpty, d.sales, 'the chosen dates');
    topList.innerHTML = '';
    d.top_products.forEach(function (p) {
      var li = fromTemplate('tpl-top-product-row');
      $('[data-top-name]', li).textContent = p.name;
      $('[data-top-units]', li).textContent = p.units + ' sold';
      topList.appendChild(li);
    });
    topList.classList.toggle('hidden', !d.top_products.length);
    topEmpty.classList.toggle('hidden', d.top_products.length > 0);
  }
  function loadReport() {
    if (!from.value && !to.value) { rf.elements.preset.value = '30'; usePreset(30); }   // first visit
    if (!checkRange()) return;
    var range = { start_date: from.value, end_date: to.value }, mine = ++reportLatest;
    clearReport();                                            // never leave old figures under new dates
    apiFetch(API.reports + rangeQuery(range)).then(function (d) {
      if (mine !== reportLatest) return;
      showReport(d); applied = range; exportBtn.disabled = false;
    }).catch(function () {});                                 // apiFetch showed the error
  }

  rf.elements.preset.addEventListener('change', function () { if (+this.value) { usePreset(+this.value); loadReport(); } });
  [from, to].forEach(function (i) { i.addEventListener('change', function () { rf.elements.preset.value = ''; i.classList.remove('invalid'); }); });
  rf.addEventListener('submit', function (e) { e.preventDefault(); loadReport(); });

  // The CSV route needs the sign-in token, so a plain link cannot be used: fetch the file, then save it
  exportBtn.addEventListener('click', function () {
    if (!applied) return;
    var range = applied; exportBtn.disabled = true;
    fetch(API.reports + '/export' + rangeQuery(range), { headers: { Authorization: 'Bearer ' + Session.token() } })
      .then(function (res) {
        if (res.status === 401) { logout(); throw new Error('Your session has ended. Please sign in again.'); }
        if (!res.ok) throw new Error('Could not export the report.');
        return res.blob();
      })
      .then(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'voltcart-report-' + range.start_date + '-to-' + range.end_date + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      })
      .catch(function (e) { toast(e.message, 'error'); })
      .then(function () { exportBtn.disabled = !applied; });
  });

  /* ======================= Activity log ======================= */
  var af = $('#activity-filter'), body = $('[data-activity-list]');
  var aEmpty = $('[data-activity-empty]'), aNone = $('[data-activity-none]');
  var ACTION_TEXT = { login: 'Login', create: 'Create', update: 'Update', delete: 'Delete', status: 'Status change' };
  var activityLatest = 0, timer;

  function activityRow(a) {
    var tr = fromTemplate('tpl-activity-row'), t = new Date(a.time);
    tr.dataset.activityId = a.id; tr.dataset.action = a.action; tr.dataset.date = a.date;
    // YYYY-MM-DD HH:MM sorts correctly when the Time column header is clicked
    $('[data-ac-time]', tr).textContent = iso(t) + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
    $('[data-ac-user]', tr).textContent = a.user;
    $('[data-ac-action]', tr).textContent = ACTION_TEXT[a.action] || a.action;
    $('[data-ac-target]', tr).textContent = a.target;
    $('[data-ac-details]', tr).textContent = a.details || '-';
    return tr;
  }
  function loadActivity() {
    var f = af.elements, params = new URLSearchParams(), mine = ++activityLatest;
    ['q', 'action', 'start_date', 'end_date'].forEach(function (k) { var v = f[k].value.trim(); if (v) params.set(k, v); });
    var filtered = !!params.toString();
    aNone.classList.add('hidden'); setState(body, 'loading');
    apiFetch(API.activity + (filtered ? '?' + params : ''), { quiet: true }).then(function (data) {
      if (mine !== activityLatest) return;
      body.innerHTML = '';
      data.items.forEach(function (a) { body.appendChild(activityRow(a)); });
      setState(body, 'ready');
      var has = data.items.length > 0;
      aNone.classList.toggle('hidden', !(filtered && !has));
      aEmpty.classList.toggle('hidden', has || filtered);
      if (data.total > data.items.length) toast('Showing the newest ' + data.items.length + ' of ' + data.total + ' entries. Narrow the filters to see older ones.');
    }).catch(function (e) { if (mine === activityLatest) setState(body, 'error', { message: loadError(e), retry: loadActivity }); });
  }

  af.addEventListener('submit', function (e) { e.preventDefault(); loadActivity(); });
  af.elements.action.addEventListener('change', loadActivity);
  af.elements.q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(loadActivity, 300); });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-clear-activity-filters]')) { af.reset(); loadActivity(); }
  });

  /* ======================= Load the view that is showing ======================= */
  function route() {
    if (hashName() === 'reports') loadReport();
    else if (hashName() === 'activity') loadActivity();
  }
  exportBtn.disabled = true;
  window.addEventListener('hashchange', route);
  route();
})();