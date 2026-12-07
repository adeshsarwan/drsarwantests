(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const root = $('#booker');
  if (!root) return;
  const state = { date: null, slot: null, slotLabel: '', booking: null, cfg: null, timer: null };
  // package pages (/package/<slug>) preselect their package
  const PKG = root.dataset.package || '';
  const PREVIEW = root.dataset.preview === '1';
  const online = () => state.cfg && state.cfg.gateway === 'instamojo';
  const params = new URLSearchParams(location.search);
  // where the visitor came from (ad click id + UTMs, remembered for 30 days so a later visit still counts) and the
  // Google Analytics visitor/session ids – the server sends the "purchase" to Analytics with these once Instamojo confirms the payment
  const AD_KEYS = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  let adSrc = AD_KEYS.filter((k) => params.get(k)).map((k) => `${k}=${encodeURIComponent(params.get(k).slice(0, 120))}`).join('&');
  try {
    if (adSrc) localStorage.setItem('dsl_src', JSON.stringify({ v: adSrc, t: Date.now() }));
    else { const o = JSON.parse(localStorage.getItem('dsl_src') || 'null'); if (o && Date.now() - o.t < 30 * 864e5) adSrc = o.v; }
  } catch (e) { /* storage blocked */ }
  const ga = {};
  if (window.gtag && window.GA4_ID) {
    gtag('get', window.GA4_ID, 'client_id', (v) => { ga.cid = v; });
    gtag('get', window.GA4_ID, 'session_id', (v) => { ga.sid = v; });
  }
  const source = () => [adSrc, ga.cid && `ga_cid=${encodeURIComponent(ga.cid)}`, ga.sid && `ga_sid=${encodeURIComponent(ga.sid)}`]
    .filter(Boolean).join('&').slice(0, 300);

  // ---- where people stop in the booking box (Google Analytics events, no personal data) ----
  // bk_slot → bk_form → bk_name / bk_phone / bk_pin / bk_tick → bk_submit → generate_lead (request saved).
  // bk_err_<field> when a check fails; bk_quit_<step> once if the visitor leaves after starting but before finishing.
  const funnel = { started: false, done: false, seen: {} };
  function track(ev, params) {
    if (PREVIEW || !window.gtag) return;
    gtag('event', ev, Object.assign({ package_id: PKG ? 'pkg_' + PKG : '' }, params || {}));
  }
  function once(ev, params) { if (funnel.seen[ev]) return; funnel.seen[ev] = 1; track(ev, params); }
  function quitStep() {
    if (!state.slot) return 'slot';
    const v = (id) => (($('#' + id) || {}).value || '').trim();
    if (v('bk-name').length < 2) return 'name';
    if (!/^[6-9]\d{9}$/.test(v('bk-phone').replace(/\D/g, '').slice(-10))) return 'phone';
    if (!/^\d{6}$/.test(v('bk-pin'))) return 'pin';
    if (!($('#bk-consent') || {}).checked) return 'tick';
    return 'submit';
  }
  function onLeave() {
    if (!funnel.started || funnel.done || funnel.left) return;
    funnel.left = true;
    track('bk_quit_' + quitStep(), { transport_type: 'beacon' });
  }
  addEventListener('pagehide', onLeave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') onLeave(); else funnel.left = false; });

  function show(step) {
    root.querySelectorAll('[data-step]').forEach((el) => { el.hidden = el.dataset.step !== String(step); });
    if (String(step) !== '1') root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

  const fmtDate = (d, opts) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', ...opts });
  async function api(path, opts = {}) {
    const r = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Please call 8368143677.'), { status: r.status, code: j.code });
    return j;
  }

  if (PKG && !PREVIEW && window.gtag) gtag('event', 'view_item', { item_id: 'pkg_' + PKG });
  async function init() {
    try {
      state.cfg = await api('/api/config' + (PKG ? '?package=' + encodeURIComponent(PKG) : ''));
    } catch (e) {
      $('#bk-dates').innerHTML = '<span class="bk-err">Online booking is unavailable right now. Please call <a href="tel:8368143677">8368143677</a>.</span>';
      return;
    }
    root.querySelectorAll('.bk-amt').forEach((el) => (el.textContent = state.cfg.amount));
    if (state.cfg.mapsKey) initPlaces(state.cfg.mapsKey);
    const fasting = /fast/i.test((state.cfg.test && state.cfg.test.prep) || '') && !/no fasting/i.test((state.cfg.test && state.cfg.test.prep) || '');
    $('#bk-part-hint').textContent = fasting ? '(fasting test: please choose Morning)' : '';
    if (!renderDates(state.cfg.reqDays ? 'part' : 'slot')) return;
    if (params.get('pay_return')) return payReturn();
    openPayLink();
  }

  // Date chips. 'part': a date + time of day (website booking request); 'slot': exact 30-min slots (only when moving a paid booking)
  function renderDates(mode) {
    const box = $('#bk-dates');
    const days = mode === 'part' ? state.cfg.reqDays.map((x) => x.date) : state.cfg.dates;
    $('#bk-partbox').hidden = mode !== 'part'; $('#bk-slotbox').hidden = mode === 'part';
    box.innerHTML = '';
    if (!days.length) { box.innerHTML = '<span class="bk-muted">No dates open right now. Please call 8368143677.</span>'; return false; }
    days.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'bk-chip'; b.dataset.date = d;
      b.innerHTML = `<span>${fmtDate(d, { weekday: 'short' })}</span><strong>${fmtDate(d, { day: 'numeric' })}</strong><span>${fmtDate(d, { month: 'short' })}</span>`;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => { funnel.started = true; once('bk_date'); (mode === 'part' ? pickDay : pickDate)(d); });
      box.appendChild(b);
    });
    (mode === 'part' ? pickDay : pickDate)(days[0]);
    return true;
  }
  function pickDay(d) {
    state.date = d; state.part = null; state.slot = null;
    root.querySelectorAll('.bk-chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.date === d)));
    const day = state.cfg.reqDays.find((x) => x.date === d) || { parts: [] };
    const box = $('#bk-parts'); box.innerHTML = '';
    state.cfg.parts.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'bk-part'; b.disabled = !day.parts.includes(p.key);
      b.innerHTML = `<b>${p.label}</b><span>${p.range}${b.disabled ? ' · not available' : ''}</span>`;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        state.part = p.key; state.slot = p.key; state.slotLabel = `${p.label} (${p.range})`;
        box.querySelectorAll('.bk-part').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        $('#bk-picked-text').textContent = `${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })} · ${p.label}, ${p.range}`;
        funnel.started = true; once('bk_slot'); once('bk_form');
        show(2);
        setTimeout(() => $('#bk-name').focus(), 300);
      });
      box.appendChild(b);
    });
  }

  // Payment link sent on WhatsApp by our team (?pay=ID&t=TOKEN): go straight to the payment step for that booking.
  async function openPayLink() {
    const id = params.get('pay'), t = params.get('t');
    if (!id || !t) return;
    try {
      const r = await api(`/api/bookings/${encodeURIComponent(id)}/pay?t=${encodeURIComponent(t)}`);
      state.booking = r;
      state.form = { name: r.name, phone: r.phone, address: r.address, city: r.city, state: r.state, pincode: r.pincode };
      root.querySelectorAll('.bk-amt').forEach((el) => (el.textContent = r.amount));
      // UPI by QR (no gateway fee) or card / net banking through Instamojo
      if (online() && r.upiId) { $('#bk-pc-ref').innerHTML = `Ref <strong>${r.id}</strong> · ${r.dateLabel} · ${r.slotLabel}`; show('paychoice'); }
      else if (online()) goPay(); else startPayment();
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      const n = document.createElement('p');
      n.className = 'bk-err'; n.style.cssText = 'margin:0 0 12px;font-weight:700';
      n.textContent = e.message;
      root.prepend(n); root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function pickDate(d) {
    state.date = d; state.slot = null;
    root.querySelectorAll('.bk-chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.date === d)));
    const box = $('#bk-slots');
    box.innerHTML = '<span class="bk-muted">Checking availability…</span>';
    try {
      const cityEl = document.getElementById('bk-city');
      const { slots } = await api('/api/slots?date=' + d + (cityEl && cityEl.value.trim() ? '&city=' + encodeURIComponent(cityEl.value.trim()) : ''));
      box.innerHTML = '';
      slots.forEach((s) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'bk-slot'; b.textContent = s.label.split(' – ')[0];
        b.disabled = !s.available;
        b.setAttribute('aria-label', `${s.label}${s.available ? '' : ' (booked)'}`);
        if (!s.available) b.title = 'Booked';
        b.addEventListener('click', () => {
          if (state.reslot) return moveBooking(d, s);
          state.slot = s.time; state.slotLabel = s.label;
          funnel.started = true; once('bk_slot'); once('bk_form');
          $('#bk-picked-text').textContent = `${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })} · ${s.label}`;
          show(2);
          setTimeout(() => $('#bk-name').focus(), 300);
        });
        box.appendChild(b);
      });
      if (!slots.some((s) => s.available)) box.insertAdjacentHTML('beforeend', '<p class="bk-muted" style="width:100%;margin:6px 0 0">All slots are booked for this day. Please pick another date.</p>');
    } catch (e) { box.innerHTML = `<span class="bk-err">${e.message}</span>`; }
  }

  // fields done (once each)
  [['bk-name', 'bk_name', (v) => v.trim().length >= 2], ['bk-phone', 'bk_phone', (v) => /^[6-9]\d{9}$/.test(v.replace(/\D/g, '').slice(-10))],
    ['bk-pin', 'bk_pin', (v) => /^\d{6}$/.test(v)]].forEach(([id, ev, ok]) => {
    const el = $('#' + id); if (!el) return;
    el.addEventListener('change', () => { if (ok(el.value)) once(ev); });
    el.addEventListener('blur', () => { if (ok(el.value)) once(ev); });
  });
  const tick = $('#bk-consent'); if (tick) tick.addEventListener('change', () => { if (tick.checked) once('bk_tick'); });

  // field checks: [event name, input id, test, message shown under the field]
  const phoneOk = (v) => /^[6-9]\d{9}$/.test(String(v).replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '').slice(-10)) && String(v).replace(/\D/g, '').length <= 12;
  const FIELD_CHECKS = [
    ['name', 'bk-name', (v) => String(v).trim().length >= 2, "Please enter the patient's name."],
    ['phone', 'bk-phone', phoneOk, 'Please enter a 10-digit mobile number, e.g. 98111 22333.'],
    ['pin', 'bk-pin', (v) => /^\d{6}$/.test(String(v).trim()), 'Please enter your 6-digit pincode.'],
    ['tick', 'bk-consent', (v) => v === true, 'Please tick this box so our team can WhatsApp you.'],
  ];
  function markFields(bad) {
    document.querySelectorAll('#bk-form .bk-field.bad').forEach((w) => w.classList.remove('bad'));
    document.querySelectorAll('#bk-form .bk-ferr').forEach((s) => s.remove());
    bad.forEach(([, id, , msg]) => {
      const el = $('#' + id), w = el && el.closest('.bk-field'); if (!w) return;
      w.classList.add('bad');
      const s = document.createElement('span'); s.className = 'bk-ferr'; s.textContent = msg;
      (id === 'bk-consent' ? w.parentNode.insertBefore(s, w.nextSibling) : w.appendChild(s));
    });
  }
  // the red mark goes as soon as the field is right
  FIELD_CHECKS.forEach(([, id, ok]) => {
    const el = $('#' + id); if (!el) return;
    el.addEventListener(id === 'bk-consent' ? 'change' : 'input', () => {
      const w = el.closest('.bk-field'); if (!w || !w.classList.contains('bad')) return;
      if (ok(id === 'bk-consent' ? el.checked : el.value)) {
        w.classList.remove('bad'); const s = id === 'bk-consent' ? w.nextSibling : w.querySelector('.bk-ferr'); if (s && s.className === 'bk-ferr') s.remove();
        if (!document.querySelector('#bk-form .bk-field.bad')) $('#bk-err2').textContent = '';
      }
    });
  });

  // "Book on WhatsApp instead": opens a chat with what they picked and typed so far
  document.querySelectorAll('[data-wa-alt]').forEach((a) => a.addEventListener('click', () => {
    const v = (id) => (($('#' + id) || {}).value || '').trim();
    const pkg = (state.cfg && state.cfg.test && state.cfg.test.name) || 'home test';
    const when = ($('#bk-picked-text') || {}).textContent || '';
    // the last line lets our WhatsApp number turn this chat into a booking request automatically: package · date · time of day
    const code = `H${(state.cfg && state.cfg.test && state.cfg.test.id) || 0}-${state.date ? state.date.replace(/-/g, '') : 'X'}-${({ morning: 'M', midday: 'L', afternoon: 'A' })[state.part] || 'X'}`;
    const lines = [`Hi Dr. Sarwan Diagnostic Labs, I want to book the ${pkg} home test.`,
      when ? `Preferred: ${when}` : null, v('bk-name') ? `Name: ${v('bk-name')}` : null, v('bk-pin') ? `Pincode: ${v('bk-pin')}` : null, `Booking code: ${code}`].filter(Boolean);
    a.href = 'https://wa.me/919818028755?text=' + encodeURIComponent(lines.join('\n')); // our WhatsApp Business number: it replies at once and alerts the team
    track('bk_whatsapp', { step: state.slot ? 'details' : 'date' });
  }));

  // "Call me back": just a name and mobile number – our lab calls to book (no date, address or payment asked here)
  const cbOpen = $('#bk-cb-open'), cbForm = $('#bk-cb');
  if (cbOpen && cbForm) {
    cbOpen.addEventListener('click', () => {
      const open = cbForm.hidden; cbForm.hidden = !open; cbOpen.setAttribute('aria-expanded', String(open));
      if (open) { funnel.started = true; once('bk_cb_open'); cbForm.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => $('#bk-cb-name').focus({ preventScroll: true }), 250); }
    });
    cbForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const name = $('#bk-cb-name').value.trim(), phone = $('#bk-cb-phone').value, err = $('#bk-cb-err'), btn = $('#bk-cb-send');
      err.textContent = ''; track('bk_cb_submit');
      const bad = [];
      if (name.length < 2) bad.push(['bk-cb-name', 'Please enter your name.']);
      if (!phoneOk(phone)) bad.push(['bk-cb-phone', 'Please enter a 10-digit mobile number, e.g. 98111 22333.']);
      cbForm.querySelectorAll('.bk-field.bad').forEach((w) => w.classList.remove('bad')); cbForm.querySelectorAll('.bk-ferr').forEach((x) => x.remove());
      if (bad.length) {
        bad.forEach(([id, msg]) => { const w = $('#' + id).closest('.bk-field'); w.classList.add('bad'); const sp = document.createElement('span'); sp.className = 'bk-ferr'; sp.textContent = msg; w.appendChild(sp); track('bk_cb_err_' + id.slice(6)); });
        $('#' + bad[0][0]).focus(); return;
      }
      if (PREVIEW) { err.textContent = 'This is a preview – booking is switched off here.'; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const body = { callback: true, name, phone, date: state.date || '', source: source(), website: cbForm.elements.website.value };
        if (state.cfg && state.cfg.test) body.package_id = state.cfg.test.id;
        const r = await api('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
        funnel.done = true;
        track('generate_lead', { method: 'callback', value: state.cfg && state.cfg.amount, currency: 'INR' });
        const done = $('#bk-cb-done');
        done.innerHTML = `<b>Thank you, ${name.split(' ')[0].replace(/[<>&]/g, '')}!</b> Our lab will call you on <b>+91 ${phone.replace(/\D/g, '').slice(-10)}</b> ${r.opsNext || 'shortly'} to book your test.${r.id ? `<br><small>Ref ${r.id}</small>` : ''}`;
        done.hidden = false; cbForm.hidden = true; cbOpen.setAttribute('aria-expanded', 'false');
      } catch (e) {
        err.textContent = e.message;
      } finally { btn.disabled = false; btn.textContent = 'Call me back'; }
    });
    ['bk-cb-name', 'bk-cb-phone'].forEach((id) => $('#' + id).addEventListener('input', (e) => { const w = e.target.closest('.bk-field'); if (w.classList.contains('bad')) { w.classList.remove('bad'); const x = w.querySelector('.bk-ferr'); if (x) x.remove(); } }));
  }

  // Step 2: a booking request – slot + name, phone, pincode. No payment now: our team confirms on WhatsApp and sends the payment link.
  $('#bk-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, err = $('#bk-err2'), btn = $('#bk-continue');
    err.textContent = '';
    funnel.started = true; track('bk_submit');
    const data = Object.fromEntries(new FormData(f).entries());
    // check every field at once and mark each problem right under its field (on a phone the keyboard hides a message at the bottom)
    const bad = FIELD_CHECKS.filter(([field, id, ok]) => !ok(id === 'bk-consent' ? !!data.consent : (data[$('#' + id).name] || '')));
    markFields(bad);
    if (bad.length) {
      bad.forEach(([field]) => track('bk_err_' + field));
      err.textContent = bad.length === 1 ? bad[0][3] : `Please fill the ${bad.length} fields marked in red.`;
      const first = $('#' + bad[0][1]);
      first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => first.focus({ preventScroll: true }), 350);
      return;
    }
    if (PREVIEW) { err.textContent = 'This is a preview – booking is switched off here.'; return; }
    const body = { request: true, name: data.name.trim(), phone: data.phone, pincode: data.pincode, city: data.city || '', state: data.state || '',
      consent: true, website: data.website || '', date: state.date, source: source() };
    if (state.part) body.part = state.part; else body.slot = state.slot;
    if (state.cfg.test) body.package_id = state.cfg.test.id;
    btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = 'Booking your slot…';
    try {
      const r = await api('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
      funnel.done = true;
      track('generate_lead', { value: r.amount || state.cfg.amount, currency: 'INR' });
      $('#bk-req-name').textContent = body.name.split(' ')[0];
      $('#bk-req-ref').innerHTML = r.id ? `Ref <strong>${r.id}</strong> · ${r.dateLabel} · ${r.slotLabel}` : `${state.slotLabel}`;
      $('#bk-req-phone').textContent = '+91 ' + body.phone.replace(/\D/g, '').slice(-10);
      $('#bk-req-when').textContent = r.opsNext || 'shortly';
      show('req');
    } catch (e) {
      fail('server', e.message);
      if (e.status === 409) { if (state.part) api('/api/config' + (PKG ? '?package=' + encodeURIComponent(PKG) : '')).then((c) => { state.cfg = c; renderDates('part'); }).catch(() => {}); else pickDate(state.date); setTimeout(() => show(1), 1800); }
    } finally { btn.disabled = false; btn.textContent = btn.dataset.t; }
  });

  function startPayment() {
    const b = state.booking;
    $('#bk-ref').innerHTML = `Ref <strong>${b.id}</strong> · ${b.dateLabel} · ${b.slotLabel}`;
    const upiId = b.upiId;
    if (!upiId) {
      $('#bk-qr').innerHTML = '<p class="bk-muted" style="padding:12px">UPI details coming soon. Please call 8368143677 to pay.</p>';
    } else {
      const fixed = !!b.upiQr;
      const link = fixed ? b.upiQr : `upi://pay?pa=${upiId.replace(/[^A-Za-z0-9.@_-]/g, "")}&pn=${encodeURIComponent(b.upiName)}&am=${b.amount}.00&cu=INR&tn=${encodeURIComponent('Home test ' + b.id)}`;
      $('#bk-amount-note').hidden = !fixed;
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || navigator.maxTouchPoints > 1;
      if (isMobile) {
        $('#bk-upi-link').href = link;
        $('#bk-upi-link').hidden = false;
        $('#bk-pay-hint').textContent = 'Tap the button to open your UPI app, or scan the QR.';
      }
      $('#bk-upi-id').textContent = upiId;
      if (fixed) {
        $('#bk-qr').innerHTML = '<img src="/assets/upi-qr.png" alt="Payment QR code" style="width:100%;height:100%;display:block;object-fit:contain">';
      } else if (window.qrcode) {
        const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
        $('#bk-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      } else {
        $('#bk-qr').innerHTML = '<p class="bk-muted" style="padding:12px">Use the UPI ID below to pay.</p>';
      }
    }
    show(3);
  }

  $('#bk-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#bk-upi-id').textContent); $('#bk-copy').textContent = 'Copied'; } catch (e) {}
  });

  // ---- payment screenshot: compress in the browser, then upload with the booking ----
  async function compressImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const max = 1600, scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      let q = 0.75, out = c.toDataURL('image/jpeg', q);
      while (out.length > 900000 && q > 0.35) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      return out;
    } finally { URL.revokeObjectURL(url); }
  }
  $('#bk-shot').addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    const err = $('#bk-err3'); err.textContent = '';
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) { err.textContent = 'Please choose an image (your payment screenshot).'; return; }
    try {
      state.shot = await compressImage(file);
      $('#bk-shot-preview').src = state.shot;
      $('#bk-upload-empty').hidden = true; $('#bk-upload-done').hidden = false; $('#bk-upload-box').classList.add('has');
    } catch (e) { state.shot = null; err.textContent = 'Could not read that image. Please try a different screenshot.'; }
  });

  $('#bk-paid-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#bk-err3'), btn = $('#bk-paid-btn'), utr = $('#bk-utr').value.replace(/\s/g, '');
    err.textContent = '';
    if (!state.shot && !utr) { err.textContent = 'Please upload your payment screenshot first.'; $('#bk-upload-box').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (utr && !/^[A-Za-z0-9]{10,22}$/.test(utr)) { err.textContent = "That transaction ID doesn't look right. You can leave it empty and just upload the screenshot."; return; }
    btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = 'Uploading…';
    try {
      const b = state.booking;
      const r = await api(`/api/bookings/${b.id}/paid`, { method: 'POST', body: JSON.stringify({ token: b.token, utr, screenshot: state.shot || undefined }) });
      finishBooking(b, r, utr);
    } catch (e) {
      if (e.code === 'slot_taken') return startReslot(e.message);
      err.textContent = e.message;
    }
    finally { btn.disabled = false; btn.textContent = btn.dataset.t; }
  });

  function finishBooking(b, r, utr, paidOnline) {
      $('#bk-done-ref').textContent = b.id;
      if (paidOnline) {
        $('#bk-done-h').textContent = 'Payment received – you\'re booked!';
        if (r.waAuto) {
          // confirmation already went out from our WhatsApp number – nothing for the patient to send
          $('#bk-done-wa-h').textContent = '✅ Confirmation sent on WhatsApp';
          $('#bk-done-wa-p').textContent = `We've sent your booking details to ${(state.form && state.form.phone) || r.phone || 'your number'} on WhatsApp from +91 98180 28755. Your collector's name and number will follow there. Questions? Just reply in that chat.`;
          $('#bk-done-wa').lastChild.textContent = 'Open WhatsApp chat';
          const note = root.querySelector('[data-pk="done-note"]');
          if (note) note.textContent = note.textContent.replace("We'll confirm your slot on WhatsApp and send you how to prepare.", 'How to prepare is in your WhatsApp message.')
            .replace("We'll verify your payment and confirm your slot on WhatsApp. ", '').replace("We'll confirm your slot on WhatsApp. ", '');
        } else {
          $('#bk-done-wa-h').textContent = 'Want updates on WhatsApp? Say hi to us';
          $('#bk-done-wa-p').textContent = 'We\'ll send your confirmation and collector details on WhatsApp. You can also message us any time with your booking ref.';
        }
      }
      $('#bk-done-slot').textContent = `${r.dateLabel || b.dateLabel} · ${r.slotLabel || b.slotLabel}`;
      const f = state.form || {};
      const msg = [
        `Hi Dr. Sarwan Diagnostic Labs, I have booked the ${b.testName || (state.cfg && state.cfg.test && state.cfg.test.name) || 'home test'} home test and paid${paidOnline ? ' online' : ''}.`,
        `Booking Ref: ${b.id}`,
        `Slot: ${b.dateLabel}, ${b.slotLabel}`,
        `Name: ${f.name || ''}`,
        `Mobile: ${f.phone || ''}`,
        f.address ? `Address: ${f.address}, ${f.city || ''}, ${f.state || ''} - ${f.pincode || ''}` : null,
        `Amount paid: Rs. ${b.amount}`,
        paidOnline ? (utr ? `Payment ID: ${utr}` : null) : state.shot ? 'Payment screenshot uploaded on the website.' : `UPI UTR: ${utr}`,
      ].filter((x) => x !== null).join('\n');
      const waMsg = paidOnline && r.waAuto ? `Hi, my booking ref is ${b.id}.` : msg;
      $('#bk-done-wa').href = 'https://wa.me/919818028755?text=' + encodeURIComponent(waMsg);
      // our receipt for this payment (opens a printable page)
      const old = $('#bk-done-rcpt'); if (old) old.remove();
      if (r.receipt) $('#bk-done-ref').parentNode.insertAdjacentHTML('afterend', `<p id="bk-done-rcpt" style="margin:8px 0 0"><a href="${r.receipt}" target="_blank" rel="noopener" style="color:#1f6977;font-weight:700">🧾 View / download your receipt</a></p>`);
      // the 'purchase' event is sent by the server (it also counts patients who never come back to this page)
      show(4);
  }

  // ---- online payment (Instamojo): open the hosted payment page, then check the result when the patient comes back ----
  async function goPay() {
    const b = state.booking;
    root.querySelectorAll('.bk-amt').forEach((el) => (el.textContent = b.amount));
    $('#bk-pay-ref').innerHTML = `Ref <strong>${b.id}</strong> · ${b.dateLabel} · ${b.slotLabel}`;
    $('#bk-err-pay').textContent = '';
    $('#bk-pay-status').textContent = 'Taking you to our secure payment page (UPI, cards, net banking, wallets)…';
    show('pay');
    const btn = $('#bk-pay-btn'); btn.disabled = true;
    try {
      const r = await api(`/api/bookings/${b.id}/checkout`, { method: 'POST', body: JSON.stringify({ token: b.token, back: location.pathname }) });
      if (r.paid) return checkPaid(b.id, b.token, {});
      location.href = r.url;
      setTimeout(() => { btn.disabled = false; $('#bk-pay-status').textContent = 'If the payment page didn\'t open, tap the button below.'; }, 4000);
    } catch (e) {
      $('#bk-err-pay').textContent = e.message; btn.disabled = false;
      $('#bk-pay-status').textContent = '';
    }
  }
  $('#bk-pay-btn').addEventListener('click', () => state.booking && goPay());
  $('#bk-pc-upi').addEventListener('click', () => state.booking && startPayment());
  $('#bk-pc-card').addEventListener('click', () => state.booking && goPay());

  async function checkPaid(id, token, q, tries = 0) {
    $('#bk-pay-status').textContent = 'Checking your payment…';
    $('#bk-err-pay').textContent = '';
    $('#bk-pay-btn').disabled = true;
    show('pay');
    try {
      const r = await api(`/api/bookings/${encodeURIComponent(id)}/verify`, { method: 'POST', body: JSON.stringify({ token, payment_id: q.payment_id || '', payment_request_id: q.payment_request_id || '' }) });
      state.booking = { ...(state.booking || {}), ...r };
      root.querySelectorAll('.bk-amt').forEach((el) => (el.textContent = r.amount));
      $('#bk-pay-ref').innerHTML = `Ref <strong>${r.id}</strong> · ${r.dateLabel} · ${r.slotLabel}`;
      if (r.paid) {
        state.form = state.form || { name: r.name, phone: r.phone };
        return finishBooking(state.booking, r, r.paymentId, true);
      }
      if (r.pending && tries < 6) { $('#bk-pay-status').textContent = 'Waiting for your bank to confirm the payment…'; return setTimeout(() => checkPaid(id, token, q, tries + 1), 5000); }
      $('#bk-pay-status').textContent = '';
      const why = r.reason ? r.reason.replace(/[.\s]*$/, '. ') : 'The payment didn\'t go through. ';
      $('#bk-err-pay').textContent = why + 'Your booking isn\'t paid yet – please try again. If money left your account, your bank usually returns it within a few days.';
      $('#bk-pay-btn').disabled = false;
    } catch (e) {
      $('#bk-pay-status').textContent = '';
      $('#bk-err-pay').textContent = e.message;
      $('#bk-pay-btn').disabled = false;
    }
  }
  function payReturn() {
    const id = params.get('pay_return'), t = params.get('t');
    const q = { payment_id: params.get('payment_id') || '', payment_request_id: params.get('payment_request_id') || '' };
    state.booking = { id, token: t };
    try { history.replaceState(null, '', location.pathname + '#book'); } catch (e) {}
    setTimeout(() => root.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    checkPaid(id, t, q);
  }

  // ---- slot taken after payment: let the patient pick a new slot without paying again ----
  function startReslot(message) {
    state.reslot = true;
    $('#bk-reslot-text').textContent = message;
    $('#bk-reslot').hidden = false;
    $('#bk-step1-kicker').textContent = 'Choose a new collection slot'; $('#bk-step1-kicker').hidden = false;
    show(1);
    renderDates('slot');
  }
  async function moveBooking(d, s) {
    const b = state.booking;
    try {
      const r = await api(`/api/bookings/${b.id}/reslot`, { method: 'POST', body: JSON.stringify({ token: b.token, date: d, slot: s.time }) });
      state.reslot = false; $('#bk-reslot').hidden = true;
      b.date = r.date; b.dateLabel = r.dateLabel; b.slot = r.slot; b.slotLabel = r.slotLabel;
      finishBooking(b, r, $('#bk-utr').value.replace(/\s/g, ''));
    } catch (e) {
      $('#bk-reslot-text').textContent = e.message;
      pickDate(d);
    }
  }

  // ---- Save QR to Photos (iPhone share sheet → "Save Image"; elsewhere a normal download) ----
  $('#bk-save-qr').addEventListener('click', async () => {
    try {
      const blob = await fetch('/assets/upi-qr.png').then((r) => r.blob());
      const file = new File([blob], 'DrSarwan-UPI-QR.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Dr. Sarwan UPI QR' });
        return;
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { /* user closed the share sheet */ }
  });


  // ---- PIN code → city / state ----
  const pinEl = $('#bk-pin'), cityEl = $('#bk-city'), stateEl = $('#bk-state'), pinMsg = $('#bk-pin-msg');
  const auto = { city: '', state: '' };
  async function lookupPin(pin) {
    pinMsg.textContent = 'Looking up…';
    try {
      const r = await api('/api/pincode/' + pin);
      if (pinEl.value !== pin) return;
      if (r.found) {
        // only overwrite fields the user hasn't typed themselves
        if (!cityEl.value || cityEl.value === auto.city) { cityEl.value = r.city; auto.city = r.city; }
        if (!stateEl.value || stateEl.value === auto.state) { stateEl.value = r.state; auto.state = r.state; }
        pinMsg.textContent = r.areas && r.areas.length ? r.areas.slice(0, 3).join(', ') + (r.areas.length > 3 ? '…' : '') : '';
      } else pinMsg.textContent = 'PIN not found. Please check it, or type city and state.';
    } catch (e) { pinMsg.textContent = ''; }
  }
  pinEl.addEventListener('input', () => {
    pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 6);
    if (pinEl.value.length === 6) lookupPin(pinEl.value); else pinMsg.textContent = '';
  });

  // ---- Google Maps address suggestions (only if a key is configured) ----
  const areaEl = $('#bk-area'), list = $('#bk-ac-list');
  let places = null, session = null, items = [], active = -1, timer = null, reqNo = 0;
  function loadMaps(key) {
    return new Promise((resolve, reject) => {
      if (window.google && google.maps && google.maps.importLibrary) return resolve();
      window.__dslMapsReady = resolve;
      const sc = document.createElement('script');
      sc.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=__dslMapsReady&region=IN&language=en`;
      sc.async = true; sc.onerror = reject; document.head.appendChild(sc);
    });
  }
  async function initPlaces(key) {
    try {
      await loadMaps(key);
      places = await google.maps.importLibrary('places');
      session = new places.AutocompleteSessionToken();
      $('#bk-ac-note').hidden = false;
    } catch (e) { places = null; }
  }
  function closeList() { list.hidden = true; list.innerHTML = ''; items = []; active = -1; areaEl.setAttribute('aria-expanded', 'false'); }
  function render() {
    list.innerHTML = '';
    items.forEach((s, i) => {
      const p = s.placePrediction;
      const li = document.createElement('li');
      li.id = 'bk-ac-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === active));
      const main = document.createElement('span'); main.textContent = p.mainText ? p.mainText.text : p.text.text;
      const sub = document.createElement('small'); sub.textContent = p.secondaryText ? p.secondaryText.text : '';
      li.append(main, sub);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(i); });
      list.appendChild(li);
    });
    list.hidden = !items.length; areaEl.setAttribute('aria-expanded', String(!!items.length));
    if (active >= 0) areaEl.setAttribute('aria-activedescendant', 'bk-ac-' + active); else areaEl.removeAttribute('aria-activedescendant');
  }
  async function suggest() {
    const q = areaEl.value.trim();
    if (!places || q.length < 3) return closeList();
    const my = ++reqNo;
    try {
      const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: q, includedRegionCodes: ['in'], sessionToken: session, language: 'en-IN', region: 'in',
      });
      if (my !== reqNo) return;
      items = (suggestions || []).filter((s) => s.placePrediction).slice(0, 5); active = -1; render();
    } catch (e) { closeList(); }
  }
  async function choose(i) {
    const pred = items[i] && items[i].placePrediction;
    closeList();
    if (!pred) return;
    areaEl.value = pred.text.text.replace(/,?\s*India$/, '');
    try {
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['addressComponents', 'formattedAddress'] });
      session = new places.AutocompleteSessionToken(); // new session after each selection
      const get = (t) => { const c = (place.addressComponents || []).find((x) => x.types.includes(t)); return c ? c.longText : ''; };
      const pin = get('postal_code'), city = get('locality') || get('administrative_area_level_3') || get('administrative_area_level_2'), st = get('administrative_area_level_1');
      // keep the area text short: drop city / state / PIN / country from the end
      let area = (place.formattedAddress || areaEl.value).replace(/,?\s*India$/, '');
      [pin, st, city].forEach((x) => { if (x) area = area.replace(new RegExp(',?\\s*' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s+\\d{6})?\\s*$', 'i'), ''); });
      area = area.replace(/,?\s*\d{6}\s*$/, '').trim();
      if (area) areaEl.value = area;
      if (city) { cityEl.value = city; auto.city = city; }
      if (st) { stateEl.value = st; auto.state = st; }
      if (pin) { pinEl.value = pin; pinMsg.textContent = ''; } else if (!pinEl.value) pinEl.focus();
    } catch (e) {}
  }
  areaEl.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(suggest, 250); });
  areaEl.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') closeList();
  });
  areaEl.addEventListener('blur', () => setTimeout(closeList, 150));

  const bar = document.querySelector('.bookbar'), sec = document.getElementById('book');
  if (bar && sec && 'IntersectionObserver' in window) {
    new IntersectionObserver((es) => es.forEach((e) => bar.classList.toggle('away', e.isIntersecting)), { threshold: 0.05 }).observe(sec);
  }

  // On phones, "Book Home Test" lands on the booking card itself, just under the sticky header,
  // so the dates, times and the WhatsApp button fill the screen (not the hero text above the card).
  const phone = window.matchMedia('(max-width: 900px)');
  const toBooker = (smooth) => {
    const hdr = document.querySelector('header'), off = (hdr && getComputedStyle(hdr).position === 'sticky' ? hdr.offsetHeight : 0) + 12;
    window.scrollTo({ top: root.getBoundingClientRect().top + window.scrollY - off, behavior: smooth ? 'smooth' : 'auto' });
  };
  document.querySelectorAll('a[href="#book"]').forEach((a) => a.addEventListener('click', (e) => {
    if (!phone.matches) return;
    e.preventDefault(); toBooker(true);
    try { history.replaceState(null, '', location.pathname + location.search + '#book'); } catch (_) {}
  }));
  if (location.hash === '#book' && phone.matches) setTimeout(() => toBooker(false), 80);

  init();
})();
