/* ===== Account > Addresses: list, add, edit and delete saved addresses (/api/addresses) =====
   Loaded on customer/account.html after script.js. */
document.addEventListener('DOMContentLoaded', function () {
  var list = document.querySelector('.addr-grid[data-address-list]'), form = document.getElementById('address-form');
  if (!list || !form || !Session.token()) return;
  var FIELDS = ['name', 'phone', 'address', 'city', 'state', 'pincode'];
  var byId = {}, editingId = null, deletingId = null;

  function card(a) {
    var li = fromTemplate('tpl-address-card');
    li.dataset.addressId = a.id;
    li.querySelector('[data-addr-name]').textContent = a.name;
    li.querySelector('[data-addr-lines]').textContent = a.address + ', ' + a.city + ', ' + a.state + ' ' + a.pincode;
    li.querySelector('[data-addr-phone]').textContent = a.phone;
    return li;
  }
  function load() {
    setState(list, 'loading');
    apiFetch(API.addresses, { quiet: true }).then(function (rows) {
      list.innerHTML = ''; byId = {};
      rows.forEach(function (a) { byId[a.id] = a; list.appendChild(card(a)); });
      setState(list, 'ready');
    }).catch(function () { setState(list, 'error', { retry: load }); });
  }

  // Add, Edit and Delete buttons (the shared code opens the modals and sets the title)
  document.addEventListener('click', function (e) {
    var mode = e.target.closest('[data-address-mode]'), holder = e.target.closest('[data-address-id]');
    if (mode) {
      editingId = mode.dataset.addressMode === 'edit' && holder ? holder.dataset.addressId : null;
      form.reset();
      form.querySelectorAll('.invalid').forEach(function (i) { i.classList.remove('invalid'); });
      if (editingId) FIELDS.forEach(function (f) { form.elements[f].value = byId[editingId][f]; });
    }
    if (holder && e.target.closest('[data-open-modal="modal-delete-address"]')) deletingId = holder.dataset.addressId;
  });

  // Save. The shared validator has already run and marked bad fields.
  form.addEventListener('submit', function () {
    if (form.querySelector('.invalid')) return;
    var body = {}, btn = form.querySelector('[type=submit]'), id = editingId;
    FIELDS.forEach(function (f) { body[f] = form.elements[f].value.trim(); });
    btn.disabled = true;
    apiFetch(id ? API.addresses + '/' + id : API.addresses, { method: id ? 'PATCH' : 'POST', body: body })
      .then(function () { closeModals(); toast('Address saved.', 'success'); load(); })
      .catch(function () {})                                       // apiFetch already showed the error toast
      .then(function () { btn.disabled = false; });
  });

  document.getElementById('address-delete').addEventListener('click', function () {
    var btn = this; if (!deletingId) return;
    btn.disabled = true;
    apiFetch(API.addresses + '/' + deletingId, { method: 'DELETE' })
      .then(function () { toast('Address deleted.', 'success'); })
      .catch(function () {})
      .then(function () { btn.disabled = false; deletingId = null; closeModals(); load(); });
  });

  load();
});