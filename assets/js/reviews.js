/* ===== Product reviews (customer/shop.html?id=ID#product) =====
   GET  /api/products/:id/reviews    anyone: the reviews, how many, and the average
   POST /api/products/:id/reviews    signed-in customers, one review per product
   Loaded after script.js. Review text is only ever written with textContent. */
document.addEventListener('DOMContentLoaded', function () {
  var form = document.getElementById('review-form'), list = document.querySelector('[data-review-list]');
  var id = new URLSearchParams(location.search).get('id');
  if (!form || !list || !id) return;

  var url = API.reviews.replace(':id', encodeURIComponent(id));
  var signIn = document.querySelector('[data-review-signin]'), done = document.querySelector('[data-review-done]');
  var writeButton = document.querySelector('[data-reviews-empty] [data-focus]');
  var tab = document.querySelector('[data-tab="t-rev"]'), summary = document.querySelector('[data-pd-rating]');
  var user = Session.user(), customer = !!(Session.token() && user && user.role === 'customer');

  function stars(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n); }

  function show(data) {
    list.innerHTML = '';
    data.items.forEach(function (r) {
      var li = fromTemplate('tpl-review-item');
      li.dataset.reviewId = r.id;
      li.querySelector('[data-review-author]').textContent = r.author;
      li.querySelector('[data-review-date]').textContent = r.date;
      var s = li.querySelector('[data-review-stars]');
      s.textContent = stars(r.rating); s.setAttribute('aria-label', r.rating + ' out of 5 stars');
      li.querySelector('[data-review-comment]').textContent = r.comment;
      list.appendChild(li);
    });
    setState(list, 'ready');                              // no rows shows the "No reviews yet" card
    tab.textContent = data.count ? 'Reviews (' + data.count + ')' : 'Reviews';
    summary.textContent = data.count
      ? '★ ' + data.average.toFixed(1) + ' out of 5 (' + data.count + (data.count === 1 ? ' review)' : ' reviews)')
      : 'No ratings yet';
    // The form is only for a signed-in customer who has not reviewed this product yet
    var canWrite = customer && !data.mine;
    form.classList.toggle('hidden', !canWrite);
    signIn.classList.toggle('hidden', customer);
    done.classList.toggle('hidden', !(customer && data.mine));
    writeButton.classList.toggle('hidden', !canWrite);
  }

  function load() {
    setState(list, 'loading');
    apiFetch(url, { quiet: true }).then(show).catch(function (err) {
      if (err.status !== 404) setState(list, 'error', { retry: load });   // 404: the product page already says it is gone
    });
  }

  // Runs after the shared validator, which marks an empty comment
  form.addEventListener('submit', function () {
    var picked = form.querySelector('[name=rating]:checked'), comment = form.elements.comment.value.trim();
    if (!picked) { toast('Choose a star rating.', 'error'); return; }
    if (!comment) return;
    var btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    apiFetch(url, { method: 'POST', body: { rating: Number(picked.value), comment: comment } })
      .then(function (data) { form.reset(); show(data); toast('Thanks for your review.', 'success'); })
      .catch(function (err) { if (err.status === 409) load(); })        // apiFetch already showed the message
      .then(function () { btn.disabled = false; });
  });

  load();
});