/* ===== Recently viewed (customer/shop.html) =====
   Uses the ordinary product route, GET /api/products/:id, so it always shows today's price and stock.
   Loaded after script.js. */
document.addEventListener('DOMContentLoaded', function () {
  // Loads several products. One that was removed comes back as { gone: id }; other failures as null.
  function getProducts(ids) {
    return Promise.all(ids.map(function (id) {
      return apiFetch(API.products + '/' + encodeURIComponent(id), { quiet: true })
        .catch(function (err) { return err.status === 404 ? { gone: id } : null; });
    }));
  }
  function found(p) { return p && !p.gone; }

  /* ---------- Recently viewed (product page) ---------- */
  var KEY = 'vc_viewed';
  var id = Number(new URLSearchParams(location.search).get('id'));
  var grid = document.querySelector('[data-recent-grid]'), empty = document.querySelector('[data-recent-none]');
  if (!id || !grid) return;
  var seen = [];
  try { seen = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) {}
  var others = seen.filter(function (x) { return x !== id; }).slice(0, 4);
  getProducts([id].concat(others)).then(function (list) {
    // Remember the newest five that still exist, this product first
    var gone = list.filter(function (p) { return p && p.gone; }).map(function (p) { return Number(p.gone); });
    var keep = [id].concat(others).filter(function (x) { return gone.indexOf(x) < 0; });
    try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch (e) {}
    list.slice(1).filter(found).forEach(function (p) { grid.appendChild(window.fillProductCard(p)); });
    grid.classList.toggle('hidden', !grid.children.length);
    empty.classList.toggle('hidden', grid.children.length > 0);
  });
});