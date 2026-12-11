/* ===== Settings (step B3): store profile, tax and shipping, and password =====
   Loads GET /api/admin/settings into the forms, then saves each form with its own request:
     PATCH /api/admin/settings/profile, PATCH /api/admin/settings/tax, POST /api/admin/settings/password
   The three forms have data-api, so admin.js sends them here (the validsubmit event) after its checks pass.
   The notification toggles are not handled here: they stay a prototype in admin.js.
   Runs only on panel.html with a saved admin session. */
(function () {
  var pf = document.querySelector('[data-profile-form]'), tf = document.querySelector('[data-tax-form]'), wf = document.querySelector('[data-password-form]');
  if (!pf || !tf || !wf || !Session.token()) return;

  var PROFILE = ['name', 'email', 'phone', 'address', 'city', 'state', 'pincode', 'description'];
  var TAX = ['tax_rate', 'shipping_fee', 'free_shipping_min'];
  var loaded = false;                                    // nothing is saved until the current settings have loaded

  function busy(form, on) { form.querySelectorAll('[type=submit]').forEach(function (b) { b.disabled = on; }); }
  function fillProfile(s) { PROFILE.forEach(function (k) { pf.elements[k].value = s[k] || ''; }); }
  function fillTax(s) { TAX.forEach(function (k) { tf.elements[k].value = s[k] == null ? '' : s[k]; }); }   // null = empty box
  function numberOrNull(text) { return text.trim() === '' ? null : Number(text); }

  // Load once when the page opens (and again if the first try failed and the Settings view is opened)
  function load() {
    return apiFetch(API.settings).then(function (s) { fillProfile(s); fillTax(s); loaded = true; })
      .catch(function () {});                            // apiFetch already showed the error
  }
  load();
  window.addEventListener('hashchange', function () { if (!loaded && location.hash === '#settings') load(); });

  // Store profile
  pf.addEventListener('validsubmit', function () {
    if (!loaded) { toast('The settings have not loaded yet. Reload the page and try again.', 'error'); return; }
    var body = {};
    PROFILE.forEach(function (k) { body[k] = pf.elements[k].value.trim(); });
    busy(pf, true);
    apiFetch(API.settings + '/profile', { method: 'PATCH', body: body })
      .then(function (s) { fillProfile(s); toast('Store profile saved.', 'success'); })
      .catch(function () {})                             // apiFetch showed the reason (for example a bad pincode)
      .then(function () { busy(pf, false); });
  });

  // Tax and shipping: only these three fields are sent; an empty box is sent as null
  tf.addEventListener('validsubmit', function () {
    if (!loaded) { toast('The settings have not loaded yet. Reload the page and try again.', 'error'); return; }
    var body = {};
    TAX.forEach(function (k) { body[k] = numberOrNull(tf.elements[k].value); });
    busy(tf, true);
    apiFetch(API.settings + '/tax', { method: 'PATCH', body: body })
      .then(function (s) { fillTax(s); toast('Tax and shipping saved.', 'success'); })
      .catch(function () {})
      .then(function () { busy(tf, false); });
  });

  // Password: the admin's own account. The fields are cleared after a successful change.
  wf.addEventListener('validsubmit', function () {
    var f = wf.elements;
    var body = { current_password: f.current_password.value, password: f.password.value, confirm_password: f.confirm_password.value };
    busy(wf, true);
    apiFetch(API.settings + '/password', { method: 'POST', body: body })
      .then(function (r) {
        ['current_password', 'password', 'confirm_password'].forEach(function (k) { f[k].value = ''; });
        toast(r.message, 'success');
      })
      .catch(function () {})                             // for example "Your current password is not correct."
      .then(function () { busy(wf, false); });
  });
})();