(() => {
  const captions = [
    'Register: the shop charges are frozen, and the customer joins by scanning the QR code.',
    'Evaluate: the gross weight, stones and fineness are recorded, and the valuation builds from them.',
    'Exchange: the offer is worked out from the day’s rate and any deduction, then presented to the customer.',
    'Verify: anyone holding a receipt can check, on this device, that its signature and record are unchanged.',
  ];
  const items = [...document.querySelectorAll('#stage-list li')];
  const shots = [...document.querySelectorAll('.shot-img')];
  const cap = document.getElementById('stage-cap');
  let current = 0;

  function show(i) {
    if (i === current) return;
    current = i;
    items.forEach((li, n) => li.classList.toggle('on', n === i));
    shots.forEach((s, n) => { s.hidden = n !== i; });
    cap.textContent = captions[i];
  }

  items.forEach((li, i) => li.addEventListener('click', () => show(i)));

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) show(Number(e.target.dataset.i)); });
    }, { rootMargin: '-40% 0px -40% 0px' });
    items.forEach((li) => io.observe(li));
  }

  const fmt = (n) => new Intl.NumberFormat('en-IN').format(n);
  const inr = (paise) => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(paise / 100));

  fetch('/api/stats', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((s) => {
      document.getElementById('c-exchanges').textContent = fmt(s.exchanges);
      document.getElementById('c-receipts').textContent = fmt(s.receipts);
      document.getElementById('c-rate').textContent = s.rate24kPerGramPaise == null ? '—' : inr(s.rate24kPerGramPaise);
      if (s.rateDate) document.getElementById('c-note').textContent = 'Rate published ' + s.rateDate + '. Counts from the public stats feed.';
    })
    .catch(() => { document.getElementById('c-note').textContent = 'Counts are unavailable right now.'; });
})();
