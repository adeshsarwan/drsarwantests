(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------- helpers ----------
  // signed-in team member: KEY = session token, ME = { name, username, role: 'admin' | 'operator' }
  let KEY = '', ME = null;
  try { KEY = sessionStorage.getItem('dsl_staff') || ''; ME = JSON.parse(sessionStorage.getItem('dsl_me') || 'null'); } catch (e) {}
  const isOp = () => !!ME && ME.role !== 'admin';
  const pref = {
    get(k, d) { try { const v = localStorage.getItem('dsl_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dsl_' + k, JSON.stringify(v)); } catch (e) {} },
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ist = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const istMin = () => { const d = new Date(Date.now() + 330 * 60000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', ...o });
  const fmtD = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const dowMon = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
  const monthStart = (d) => d.slice(0, 8) + '01';
  const monthEnd = (d) => { const x = new Date(d.slice(0, 8) + '01T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); };
  const addMonths = (d, n) => { const x = new Date(d.slice(0, 8) + '01T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
  const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const slotMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmtT = (m) => { const h = Math.floor(m / 60), mm = m % 60; return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
  const slotLabel = (t) => `${fmtT(slotMin(t))} – ${fmtT(slotMin(t) + 30)}`;
  // home collection 7 AM – 6 PM in 30-minute slots, no limit on bookings per slot
  const SLOTS = []; for (let m = 420; m < 1080; m += 30) SLOTS.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const isPast = (date, slot) => { const t = ist(); return date < t || (date === t && slotMin(slot) <= istMin()); };
  const fullAddr = (b) => [b.address, b.city, b.state].filter(Boolean).join(', ') + (b.pincode ? ` – ${b.pincode}` : '');
  const mapUrl = (b) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([b.address, b.city, b.state, b.pincode].filter(Boolean).join(', '));
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const ST = {
    pending: { label: 'Awaiting payment', fg: '#8a5a00', bg: '#fff4d6', stripe: '#e9a23b', tag: 'Awaiting payment' },
    payment_submitted: { label: 'Paid – check & confirm', fg: '#a33a1f', bg: '#ffe3d9', stripe: '#e2603f', tag: 'Paid · confirm' },
    confirmed: { label: 'Confirmed', fg: '#17694a', bg: '#dff3ea', stripe: '#1f8a6a', tag: 'Confirmed' },
    collected: { label: 'Collected – report pending', fg: '#2a4a8a', bg: '#e6ecfb', stripe: '#4c6fd8', tag: 'Collected' },
    report_ready: { label: 'Report ready – send', fg: '#5b2d8a', bg: '#f1e8fb', stripe: '#8a55c9', tag: 'Report ready' },
    completed: { label: 'Completed', fg: '#3b4a68', bg: '#e9edf2', stripe: '#6b7686', tag: 'Completed ✓' },
    no_show: { label: 'Patient not available', fg: '#9b1c31', bg: '#fbe4e6', stripe: '#c2334d', tag: 'Not available' },
    cancelled: { label: 'Cancelled', fg: '#5a6880', bg: '#f1f3f5', stripe: '#b8c1cc', tag: 'Cancelled' },
    expired: { label: 'Expired (unpaid)', fg: '#5a6880', bg: '#f1f3f5', stripe: '#b8c1cc', tag: 'Expired' },
    blocked: { label: 'Blocked', fg: '#ffffff', bg: '#2b2f36', stripe: '#2b2f36', tag: 'Blocked' },
    request: { label: 'New request – call', fg: '#0b5c8a', bg: '#dff0fb', stripe: '#2b8fd6', tag: 'New request' },
    not_converted: { label: 'Not converted', fg: '#5a6880', bg: '#f1f3f5', stripe: '#b8c1cc', tag: 'Not converted' },
  };
  // website booking request (slot + name, phone, pincode; no payment yet): call, complete the address, send the payment link
  // …or someone who started paying online on the website and didn't finish (their hold ran out) – also someone to call
  const triedOnline = (b) => !!b && !b.request_at && b.pay_method === 'instamojo' && (b.source || '') !== 'admin' && b.status === 'expired';
  const isReq = (b) => !!b && (!!b.request_at || triedOnline(b)) && ['pending', 'expired'].includes(b.status);
  const needsAddr = (b) => String((b && b.address) || '').trim().length < 4;
  const stKey = (b) => (isReq(b) ? 'request' : b.status);
  const stOf = (b) => ST[stKey(b)] || ST[b.status];
  // a website request gives a time of day; the exact 30-min slot is set by our team (Reschedule) on the call
  const PARTS = { morning: ['Morning', '7 – 10 AM'], midday: ['Late morning', '10 AM – 1 PM'], afternoon: ['Afternoon', '1 – 6 PM'] };
  const prefOf = (b) => (b && b.pref_time && PARTS[b.pref_time] ? PARTS[b.pref_time] : null);
  const whenOf = (b) => (prefOf(b) ? `${prefOf(b)[0]} (${prefOf(b)[1]}) · time to set` : slotLabel(b.slot));
  const unpaidOf = (b) => ['pending', 'expired', 'payment_submitted'].includes(b.status);
  const OCCUPY = ['payment_submitted', 'confirmed', 'collected', 'report_ready', 'completed', 'no_show', 'blocked'];
  const PAID = ['payment_submitted', 'confirmed', 'collected', 'report_ready', 'completed', 'no_show'];
  const MOVABLE = ['pending', 'payment_submitted', 'confirmed', 'expired', 'no_show'];
  const CANCELLABLE = ['pending', 'payment_submitted', 'confirmed', 'expired', 'no_show'];
  const live = (b) => !['cancelled', 'expired', 'not_converted'].includes(b.status) || isReq(b);
  const revenue = (list) => list.reduce((a, b) => a + (PAID.includes(b.status) ? b.amount || 0 : 0) + (b.fee_paid_at ? b.fee_due || 0 : 0), 0);

  function srcLabel(src) {
    if (!src) return 'Website';
    if (src === 'admin') return 'Added by admin';
    if (src === 'whatsapp') return 'WhatsApp';
    const p = new URLSearchParams(src);
    if (p.get('gclid') || /google/i.test(p.get('utm_source') || '')) return 'Google Ads' + (p.get('utm_content') ? ' · ' + p.get('utm_content') : '');
    return p.get('utm_source') || 'Website';
  }

  function toast(m, action) {
    const t = $('#toast');
    t.innerHTML = esc(m) + (action ? ` <button type="button" class="btn ghost sm" style="margin-left:10px;min-height:28px;padding:2px 10px">${esc(action.label)}</button>` : '');
    if (action) t.querySelector('button').onclick = () => { t.style.display = 'none'; action.fn(); };
    t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(() => (t.style.display = 'none'), action ? 7000 : 2600);
  }

  async function api(path, opts = {}) {
    const r = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-session': KEY, ...(opts.headers || {}) } });
    if (r.status === 401) { const j = await r.json().catch(() => ({})); logout(); throw new Error(j.error || 'Please sign in again'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Request failed'); e.code = j.code; throw e; }
    return j;
  }
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

  // ---------- state ----------
  let data = null; // bookings tab (last 90 days → next 14)
  let CFG = { amount: 1899, upiId: '', visitFee: 300, dates: [] };
  const cal = {
    view: pref.get('view', 'week'), anchor: ist(), mm: monthStart(ist()), sel: null, data: null,
    filters: new Set(pref.get('filters2', ['payment_submitted', 'pending', 'confirmed', 'collected', 'report_ready', 'completed', 'no_show'])),
  };
  let tab = pref.get('tab', 'bookings');
  let PKGS = [];
  let CENTRES = [];
  let WA = null; // WhatsApp settings, message texts, menus (Admin → WhatsApp)
  let waDirty = false; // the WhatsApp settings form has unsaved changes
  let detailId = null;

  const findB = (id) => (cal.data && cal.data.bookings.find((b) => b.id === id)) || (data && data.bookings.find((b) => b.id === id));

  // ---------- auth ----------
  function logout() {
    if (KEY) fetch('/api/staff/logout', { method: 'POST', headers: { 'x-session': KEY } }).catch(() => {});
    KEY = ''; ME = null; try { sessionStorage.removeItem('dsl_staff'); sessionStorage.removeItem('dsl_me'); } catch (e) {}
    $('#app').hidden = true; $('#login').hidden = false;
  }
  $('#logout').onclick = logout;
  // admin sees everything; an operator gets Operations, Bookings, Calendar and Inbox (no money, settings or sending by hand)
  const ADMIN_TABS = ['bookings', 'tests', 'labtests', 'payments', 'page', 'centres', 'users', 'inbox', 'wa']; // not shown to operators
  function applyRole() {
    document.body.classList.toggle('is-op', isOp());
    $$('.tab').forEach((t) => (t.hidden = isOp() && ADMIN_TABS.includes(t.dataset.tab)));
    $('#whoAmI').textContent = ME ? `${ME.name} · ${ME.role === 'admin' ? 'Admin' : 'Operator'}` : '';
    if (isOp() && ADMIN_TABS.includes(tab)) tab = 'ops';
  }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); $('#loginErr').textContent = '';
    try {
      const r = await fetch('/api/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: $('#un').value.trim(), password: $('#pw').value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not sign in');
      KEY = j.token; ME = j.user;
      try { sessionStorage.setItem('dsl_staff', KEY); sessionStorage.setItem('dsl_me', JSON.stringify(ME)); } catch (e2) {}
      if (isOp()) tab = 'ops';
      applyRole(); $('#pw').value = '';
    } catch (err) { $('#loginErr').textContent = err.message; return; }
    // signed in – a failing data load must not look like a failed sign-in
    let loadErr = null;
    try { await refreshAll(); } catch (err) { loadErr = err; }
    $('#login').hidden = true; $('#app').hidden = false;
    try { showTab(/^#(page\/\d+|home)$/.test(location.hash) ? 'page' : tab); } catch (err) { loadErr = loadErr || err; }
    if (loadErr) toast('Signed in, but bookings could not load: ' + loadErr.message);
  };
  fetch('/api/config').then((r) => r.json()).then((c) => (CFG = { ...CFG, ...c })).catch(() => {});

  // ---------- tabs ----------
  function showTab(name) {
    if (isOp() && ADMIN_TABS.includes(name)) name = 'ops';
    // the page editor is its own screen (opened from Packages → Edit page, address #page/<id>)
    if (name === 'page' && !/^#(page\/\d+|home)$/.test(location.hash)) name = 'tests';
    if (name !== 'page' && /^#(page\/|home)/.test(location.hash)) { if (window.DSLPage && !window.DSLPage.canLeave()) return; history.replaceState(null, '', location.pathname); }
    tab = name; if (name !== 'page') pref.set('tab', name);
    const hl = name === 'page' ? 'tests' : name;
    $$('.tab').forEach((t) => (t.getAttribute('data-tab') === hl ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    $('#view-bookings').hidden = name !== 'bookings';
    $('#view-calendar').hidden = name !== 'calendar';
    $('#view-tests').hidden = name !== 'tests';
    $('#view-labtests').hidden = name !== 'labtests';
    $('#view-centres').hidden = name !== 'centres';
    $('#view-users').hidden = name !== 'users';
    $('#view-wa').hidden = name !== 'wa';
    $('#view-inbox').hidden = name !== 'inbox';
    $('#view-ops').hidden = name !== 'ops';
    $('#view-payments').hidden = name !== 'payments';
    $('#view-page').hidden = name !== 'page';
    document.body.classList.toggle('pe-on', name === 'page');
    if (name === 'page' && window.DSLPage) window.DSLPage.open(location.hash === '#home' ? 'home' : Number(location.hash.split('/')[1]));
    if (name === 'payments') loadPays().catch((e) => toast(e.message));
    if (name === 'ops') renderOps();
    if (name === 'inbox') loadChats().catch((e) => toast(e.message));
    if (name === 'calendar') loadCal().catch((e) => toast(e.message));
    if (name === 'tests') loadPkgs().catch((e) => toast(e.message));
    if (name === 'labtests') loadLabTests().catch((e) => toast(e.message));
    if (name === 'centres') loadCentres().catch((e) => toast(e.message));
    if (name === 'users') loadUsers().catch((e) => toast(e.message));
    if (name === 'wa') loadWa().catch((e) => toast(e.message));
  }
  $$('.tab').forEach((t) => (t.onclick = () => showTab(t.getAttribute('data-tab'))));
  window.addEventListener('hashchange', () => { if (/^#(page\/\d+|home)$/.test(location.hash) && KEY && !isOp()) showTab('page'); });

  async function refreshAll() {
    await Promise.all([load(), loadPkgs().catch(() => {}), isOp() ? null : loadPays(true).catch(() => {}), loadCentres().catch(() => {}), loadReview().catch(() => {}), isOp() ? null : loadWa(true).catch(() => {}), isOp() ? null : loadChats().catch(() => {})]);
    renderOps();
    if (tab === 'calendar' || cal.data) await loadCal();
    if (detailId && $('#detailDlg').open) { const b = findB(detailId); if (b) $('#detailBody').innerHTML = detailHTML(b); }
    else if (slotOpen && $('#detailDlg').open && cal.data) $('#detailBody').innerHTML = slotListHTML(slotOpen.date, slotOpen.slot);
    if (repId && $('#repDlg').open) renderRepDlg();
    
  }

  // ================= WORKFLOW (shared by list, calendar, detail) =================
  // kind → latest time. "done:<kind>" rows are steps ticked by hand (sent outside the system); sentMap(b).manual says which.
  const sentMap = (b) => {
    const m = {}, man = {};
    String(b.msgs || '').split(',').filter(Boolean).forEach((x) => {
      const i = x.indexOf('@'); let k = x.slice(0, i); const at = x.slice(i + 1);
      const hand = k.startsWith('done:'); if (hand) k = k.slice(5);
      if (!m[k] || at > m[k]) { m[k] = at; man[k] = hand; }
    });
    Object.defineProperty(m, 'manual', { value: man, enumerable: false });
    return m;
  };
  const hasPaidProof = (b) => !!(b.has_proof || b.utr);
  const testsOf = (b) => (b.tests && b.tests.length ? b.tests : b.package_name ? [{ name: b.package_name, package_id: b.package_id, price: b.amount, margin: null }] : []);
  const testNames = (b) => testsOf(b).map((t) => t.name).join(', ');
  const pkgFor = (t) => PKGS.find((p) => p.id === t.package_id);
  const reportsOf = (b) => b.reports || [];
  const marginOf = (b) => { const t = testsOf(b); return t.reduce((a, x) => a + (x.margin || 0), 0) - (t.reduce((a, x) => a + (x.price || 0), 0) - (b.amount || 0)); };
  const CALL_LINE = '• Our phlebotomist will call you before arriving';
  // "Before the test" for all the booking's tests together (no repeats; fasting wins over "no fasting")
  const prepOf = (b) => {
    const lines = []; let call = !testsOf(b).some(pkgFor);
    testsOf(b).forEach((t) => {
      const p = pkgFor(t);
      String(p ? p.prep || '' : '').split('\n').map((l) => l.trim()).filter(Boolean).forEach((l) => { if (/phlebotomist will call/i.test(l)) call = true; else if (!lines.includes(l)) lines.push(l); });
    });
    const fasting = lines.some((l) => /^•?\s*fast for/i.test(l));
    const out = lines.filter((l) => !(fasting && /no fasting needed/i.test(l)));
    if (call) out.push(CALL_LINE);
    return out.join('\n');
  };
  const testLine = (b) => (testsOf(b).length ? `<span class="test-l">🧪 ${esc(testNames(b))}</span>` : '');
  const PAID_LIKE = ['confirmed', 'collected', 'report_ready', 'completed'];
  // the booking's collection centre and the WhatsApp number its details go to (first number of the centre)
  const centreOf = (b) => CENTRES.find((c) => c.id === b.centre_id) || null;
  const centrePhone = (b) => { const c = centreOf(b); return c && c.numbers.length ? c.numbers[0].phone : ''; };
  const AFTER_COLLECT = ['collected', 'report_ready', 'completed'];

  // The process: the 4 steps someone in our team acts on (also drives the "next step" button everywhere).
  // Everything in between (job to the centre, confirmation to the patient, reminder, "sample received", the report)
  // goes out automatically on WhatsApp – those messages are shown under the step they belong to (autoLines).
  function steps(b) {
    const s = b.status, sent = sentMap(b), reps = reportsOf(b), nSent = reps.filter((r) => r.sent_at).length;
    const unpaid = ['pending', 'expired'].includes(s), paidLike = PAID_LIKE.includes(s);
    const btn = (act, label, cls, extra) => `<button type="button" class="btn ${cls || ''} sm" data-act="${act}" data-id="${b.id}"${extra || ''}>${label}</button>`;
    const accepted = b.centre_status === 'accepted' || !!sent.centre_ok;
    return [
      // payment is never confirmed by hand: online payments are checked with Instamojo, team bookings are already paid
      { key: 'pay', label: needsAddr(b) && s !== 'cancelled' ? 'Call & complete details' : prefOf(b) && s !== 'cancelled' ? 'Set exact time' : unpaid || s === 'payment_submitted' ? 'Payment' : 'Centre assigned', done: paidLike && !!b.centre_id, at: b.paid_at, avail: true,
        act: needsAddr(b) && s !== 'cancelled' ? btn('details', 'Complete details', 'blue')
          : prefOf(b) && s !== 'cancelled' ? btn('move', 'Set exact time', 'blue')
          : isReq(b) && unpaid && !hasPaidProof(b) ? `<button type="button" class="btn wa sm" data-act="wa" data-kind="paylink" data-id="${b.id}">Send payment link</button>` + btn('markpaid', 'Mark paid', 'ghost')
          : unpaid && !hasPaidProof(b) ? `<button type="button" class="btn wa sm" data-act="wa" data-kind="pay" data-id="${b.id}">Payment reminder</button>`
          : unpaid || s === 'payment_submitted' ? btn('markpaid', 'Confirm payment', 'blue') + (b.has_proof ? btn('shot', 'Screenshot', 'ghost') : '')
          : btn('assign-open', 'Assign centre'),
        again: btn('assign-open', 'Change centre', 'ghost'),
        detail: b.centre_id && centreOf(b) ? `Centre: ${centreOf(b).name}` : b.centre_status === 'declined' ? 'The centre declined – assign another one' : b.centre_status === 'cancelled' ? 'Job cancelled at the centre – assign a centre' : '',
        autos: [['center', 'Job sent to the centre']] },
      { key: 'centre', label: 'Centre confirmed', done: accepted, at: b.centre_status === 'accepted' ? b.centre_status_at : sent.centre_ok, hand: !b.centre_status && !!sent.centre_ok, avail: paidLike && !!b.centre_id,
        act: `<button type="button" class="btn sm" data-act="step-mark" data-kind="centre_ok" data-id="${b.id}">Mark confirmed</button>` + `<button type="button" class="btn ghost sm" data-act="wa" data-kind="center" data-id="${b.id}">Remind centre</button>`,
        again: '', detail: b.collector_info ? `Collector: ${b.collector_info}` : '',
        autos: [['confirm', 'Booking confirmation to the patient'], ['collector', 'Collector details to the patient'], ['reminder', 'Visit reminder (evening before)']] },
      { key: 'collect', label: 'Vial submitted to lab', done: AFTER_COLLECT.includes(s), at: b.collected_at, avail: s === 'confirmed' && accepted,
        act: btn('collect', b.vial_reported ? 'Check &amp; confirm vial' : 'Enter vial no.', 'blue'), again: isOp() ? '' : b.vial_no ? btn('vial-edit', 'Edit vial', 'ghost') : btn('vial-edit', 'Add vial no.'),
        detail: AFTER_COLLECT.includes(s) ? (b.vial_no ? `Vial ${b.vial_no}` : '⚠ vial no. missing') + (b.vial_reported ? ` · the centre sent ${b.vial_reported} – check it` : '')
          : b.vial_reported ? `The centre sent vial ${b.vial_reported} – check it against the tube and confirm` : '',
        autos: [['collected', '"Lab has received your sample" to the patient']] },
      { key: 'send', label: 'Report uploaded & sent', done: s === 'completed' || (reps.length > 0 && nSent === reps.length), at: b.completed_at, avail: AFTER_COLLECT.includes(s),
        act: reps.length ? `<button type="button" class="btn purple sm" data-act="reports" data-id="${b.id}">Check &amp; send report</button>` : `<button type="button" class="btn purple sm" data-act="reports" data-id="${b.id}">Upload report</button>`,
        again: `<button type="button" class="btn ghost sm" data-act="reports" data-id="${b.id}">Reports</button>`,
        detail: reps.length ? `${reps.length} report${reps.length === 1 ? '' : 's'} · ${nSent} sent` : '',
        autos: [['report', 'Report to the patient (after you press Send)']] },
    ];
  }
  // the automatic messages under a step: sent (when), couldn't be sent (admin: send by hand), or still to come
  const failedOf = (b) => { const m = {}; String(b.failed || '').split(',').filter(Boolean).forEach((x) => { const [k, id] = x.split(':'); m[k] = Number(id); }); return m; };
  function autoLines(b, st) {
    const sent = sentMap(b), failed = failedOf(b);
    return st.autos.map(([kind, label]) => {
      if (sent[kind]) return `<li class="au ok"><span class="au-i" aria-hidden="true">✓</span><span>${esc(label)} · <b>sent ${when(sent[kind])}</b>${sent.manual[kind] ? ' (by hand)' : ''}</span></li>`;
      if (failed[kind]) return `<li class="au bad"><span class="au-i" aria-hidden="true">!</span><span>${esc(label)} · couldn't send on WhatsApp${isOp() ? ' · passed to admin' : ''}</span>${isOp() ? '' : `<button type="button" class="btn ghost sm" data-act="wa-hand" data-oid="${failed[kind]}">Send by hand</button>`}</li>`;
      return `<li class="au"><span class="au-i" aria-hidden="true">·</span><span>${esc(label)} · automatic</span></li>`;
    }).join('');
  }
  // Steps with where the booking really is: a message step left undone before a later finished step is "skipped",
  // and the next step is the first one after that (so a forgotten reminder doesn't hold the booking back).
  const NO_FLOW = ['cancelled', 'no_show', 'blocked'];
  function flow(b) {
    const all = steps(b);
    let last = -1; all.forEach((st, i) => { if (st.done) last = i; });
    all.forEach((st, i) => { st.skipped = !st.done && i < last; });
    const cur = all.find((st) => !st.done && !st.skipped && st.avail) || null;
    return { all, cur };
  }
  // can this step be done from the steps pop-up right now? (later steps open once the patient has paid)
  const canDo = (b, st) => st.key === 'pay' || ['payment_submitted', ...PAID_LIKE].includes(b.status);
  // The one most useful next action for a booking
  function nextStep(b) {
    if (b.status === 'cancelled' || b.status === 'blocked') return '';
    if (b.status === 'no_show') return `<button type="button" class="btn dark sm" data-act="move" data-id="${b.id}">Rebook (${money(b.fee_due || CFG.visitFee)} fee)</button>`;
    if (b.status === 'completed') return '<span class="m-ok">Done ✓</span>';
    const { cur } = flow(b);
    return cur ? cur.act : '';
  }
  // small icon (steps done, e.g. 4/8) that opens every step in a pop-up
  const STEPS_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3.5h1.5M2 8h1.5M2 12.5h1.5M6 3.5h8M6 8h8M6 12.5h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  function stepsBtn(b) {
    if (NO_FLOW.includes(b.status)) return '';
    const { all } = flow(b), n = all.filter((st) => st.done).length, sk = all.filter((st) => st.skipped).length;
    return `<button type="button" class="stp-ic${sk ? ' sk' : ''}" data-act="steps" data-id="${b.id}" title="All steps${sk ? ` · ${sk} skipped` : ''} – click to do any step" aria-label="All steps, ${n} of ${all.length} done${sk ? `, ${sk} skipped` : ''}">${STEPS_SVG}<span>${n}/${all.length}</span></button>`;
  }
  const nextBar = (b) => `<div class="nx">${nextStep(b)}${stepsBtn(b)}</div>`;
  const vialWarn = (b) => (AFTER_COLLECT.includes(b.status) && !b.vial_no ? (isOp() ? '<span class="vial miss">⚠ vial no. missing</span>' : `<button type="button" class="vial miss" data-act="vial-edit" data-id="${b.id}" title="Add the vial number">⚠ vial no. missing</button>`) : '');

  // Turning a request into a booking (before the 4 booking steps): call & address → exact time → payment
  function requestList(b) {
    const s = b.status, sent = sentMap(b), unpaid = ['pending', 'expired'].includes(s);
    if (!(isReq(b) || needsAddr(b) || prefOf(b) || (unpaid && !hasPaidProof(b)))) return null;
    const btn = (act, label, cls) => `<button type="button" class="btn ${cls || ''} sm" data-act="${act}" data-id="${b.id}">${label}</button>`;
    const paidish = !unpaid || hasPaidProof(b);
    const list = [
      { label: 'Call the patient & add the address', done: !needsAddr(b), act: btn('details', 'Complete details', 'blue'), detail: needsAddr(b) ? `Call +91 ${b.phone}${b.pincode ? ' · PIN ' + b.pincode : ''}` : '' },
      { label: 'Fix the exact time', done: !prefOf(b), act: btn('move', 'Set exact time', 'blue'), detail: prefOf(b) ? `Patient asked for ${whenOf(b)}` : `${fmtD(b.date)}, ${whenOf(b)}` },
      { label: 'Payment', done: paidish, act: `<button type="button" class="btn wa sm" data-act="wa" data-kind="paylink" data-id="${b.id}">${sent.paylink ? 'Send link again' : 'Send payment link'}</button>` + btn('markpaid', 'Mark paid', 'ghost'),
        detail: paidish ? (s === 'payment_submitted' || (unpaid && hasPaidProof(b)) ? 'Patient says paid – confirm it in booking step 1' : 'Paid') : sent.paylink ? `Payment link sent ${when(sent.paylink)} · waiting for the patient` : 'Payment link not sent yet' },
    ];
    let open = false; list.forEach((st) => { st.state = st.done ? 'done' : open ? 'wait' : ((open = true), 'cur'); });
    return list;
  }
  const stepRow = (b, st, n) => {
    const sub = [st.done && st.at ? when(st.at) + (st.hand ? ' · ticked by hand' : '') : '', st.skipped ? 'Not done' : '', st.detail || ''].filter(Boolean).join(' · ');
    const acts = st.state === 'cur' || st.state === 'skip' ? st.act || '' : st.state === 'done' ? (st.hand ? `<button type="button" class="btn ghost sm" data-act="step-unmark" data-kind="centre_ok" data-id="${b.id}">Undo</button>` : st.again || '') : '';
    return `<li class="stp ${st.state}"><span class="n" aria-hidden="true">${st.done ? '✓' : n}</span>
<div class="t"><b>${esc(st.label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}${st.autos && st.autos.length ? `<ul class="aul">${autoLines(b, st)}</ul>` : ''}</div><div class="a">${acts}</div></li>`;
  };
  // the pop-up's step sections: "Request → booking" (only while it's a request) and the 4 booking steps of the Operations dashboard
  function stepsFull(b) {
    if (NO_FLOW.includes(b.status) || b.status === 'not_converted') return `<section class="bp-card bp-steps"><h3>Booking steps</h3><p class="meta" style="margin:0">${b.status === 'not_converted' ? 'Marked not converted – reopen the request to continue.' : 'No steps – this booking is ' + esc(stOf(b).label.toLowerCase()) + '.'}</p></section>`;
    const req = requestList(b), reqDone = !req || req.every((st) => st.done);
    const { all, cur } = flow(b);
    const LABELS = ['Confirm payment & centre', 'Centre confirmation', 'Vial submitted to lab', 'Upload & send report'];
    const main = all.map((st, i) => ({ ...st, label: LABELS[i] || st.label,
      state: st.done ? 'done' : st.skipped ? 'skip' : reqDone && st === cur ? 'cur' : 'wait' }));
    const left = main.filter((st) => !st.done).length;
    const reqHTML = req ? `<section class="bp-card bp-req"><h3>Request → booking <span class="meta" style="text-transform:none;letter-spacing:0;font-weight:600">${reqDone ? 'done ✓' : 'to do before it becomes a booking'}</span></h3><ol class="steps">${req.map((st, i) => stepRow(b, st, String.fromCharCode(97 + i))).join('')}</ol></section>` : '';
    return `${reqHTML}<section class="bp-card bp-steps"><h3>Booking steps <span class="meta" style="text-transform:none;letter-spacing:0;font-weight:600">${left ? `${left} of 4 left` : 'all done ✓'}</span></h3><ol class="steps">${main.map((st, i) => stepRow(b, st, i + 1)).join('')}</ol><p class="meta" style="margin:8px 0 0">Messages under a step go out automatically from WhatsApp +91 98180 28755.</p></section>`;
  }

  // compact progress for the booking panel: dots + the next step + "All steps"
  function stepsCompact(b) {
    if (NO_FLOW.includes(b.status)) return '';
    const { all, cur } = flow(b), sk = all.filter((st) => st.skipped).length, i = cur ? all.indexOf(cur) : -1;
    const dots = all.map((st) => `<i class="${st.done ? 'd' : st.skipped ? 's' : st === cur ? 'c' : ''}" title="${esc(st.label)}${st.skipped ? ' – skipped' : ''}"></i>`).join('');
    const head = cur ? `<small>Next · step ${i + 1} of ${all.length}</small><b>${esc(cur.label)}</b>` : b.status === 'completed' ? '<b>All done ✓</b>' : all[0].done && !all[1].done ? '<b>Waiting for the centre to confirm</b>' : isReq(b) && needsAddr(b) ? '<b>New request – call the patient</b>' : ['pending', 'expired'].includes(b.status) ? '<b>Waiting for payment</b>' : '<b>Nothing to do right now</b>';
    return `<div class="stc"><div class="stc-dots">${dots}</div>
<div class="stc-row"><div class="stc-t">${head}${sk ? `<small class="m-skip">${sk} step${sk === 1 ? '' : 's'} not done</small>` : ''}</div>
<div class="stc-a">${cur ? cur.act : ''}<button type="button" class="btn ghost sm" data-act="steps" data-id="${b.id}">${STEPS_SVG} All steps</button></div></div></div>`;
  }

  // reschedule request from the patient (WhatsApp menu): handled by our team by hand
  function reschedBox(b) {
    if (!b.resched_req) return '';
    const can = MOVABLE.includes(b.status);
    return `<div class="rq"><div class="rq-h"><b>Reschedule request</b><span>${b.resched_at ? when(b.resched_at) : ''} · on WhatsApp</span></div>
<p>${esc(b.resched_req)}</p>
<div class="rq-a">${can ? `<button type="button" class="btn sm" data-act="move" data-id="${b.id}">Move to a new slot</button>` : ''}${b.centre_id && !AFTER_COLLECT.includes(b.status) ? `<button type="button" class="btn warn sm" data-act="cancel-centre" data-id="${b.id}">Cancel job at centre</button>` : ''}${isOp() ? '' : `<button type="button" class="btn ghost sm" data-act="chat" data-id="${b.id}">Reply in Inbox</button>`}<button type="button" class="lnk-b" data-act="resched-dismiss" data-id="${b.id}">Dismiss</button></div>
<small>Moving sends the new time to the patient and to the centre (the centre accepts it again). "Cancel job at centre" sends the centre a cancellation – then assign a centre again.</small></div>`;
  }
  // the pop-up: the 4 steps, what's been sent automatically under each, and the next action
  function stepsPopHTML(b) {
    const { all, cur } = flow(b);
    const rows = all.map((st, i) => {
      const locked = !st.done && !st.avail && st !== cur;
      const cls = st.done ? 'done' : st.skipped ? 'skip' : st === cur ? 'cur' : locked ? 'wait' : '';
      const sub = [st.done && st.at ? when(st.at) + (st.hand ? ' · ticked by hand' : '') : '', st.skipped ? 'Not done' : '', st.detail || ''].filter(Boolean).join(' · ');
      const acts = st.done ? (st.hand ? `<button type="button" class="btn ghost sm" data-act="step-unmark" data-kind="centre_ok" data-id="${b.id}">Undo</button>` : st.again || '')
        : st === cur || st.skipped ? st.act : '';
      return `<li class="stp ${cls}"><span class="n" aria-hidden="true">${st.done ? '✓' : i + 1}</span>
<div class="t"><b>${esc(st.label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}<ul class="aul">${autoLines(b, st)}</ul></div><div class="a">${acts}</div></li>`;
    }).join('');
    return `<div class="dlg-h"><b>Steps · ${esc(b.name)}</b><div class="meta">${esc(b.id)} · ${fmtD(b.date)}, ${esc(whenOf(b))} · <span class="pill st-${stKey(b)}" style="margin:0">${stOf(b).label}</span></div></div>
<div class="dlg-b">${reschedBox(b)}<p class="meta" style="margin:0 0 10px">Messages go out automatically from WhatsApp +91 98180 28755.${isOp() ? ' If one can’t be delivered, it’s passed to the admin.' : ''}</p><ol class="steps">${rows}</ol>
${histHTML(b.id)}</div>`;
  }
  // "History – who did what": collapsed by default, remembers open/closed and the last list while the page refreshes
  const ACT = {}, histOpen = new Set();
  const actItems = (id) => ACT[id] == null ? '<li class="meta">Loading…</li>' : typeof ACT[id] === 'string' ? `<li class="meta">${esc(ACT[id])}</li>`
    : ACT[id].length ? ACT[id].map((a) => `<li><span class="act-w">${when(a.at)}</span><span><b>${esc(a.what)}</b><small>${esc(a.who || '')}</small></span></li>`).join('')
    : '<li class="meta">Nothing recorded yet. History is kept from 15 Nov 2026 onwards.</li>';
  const histHTML = (id) => `<details class="act-log" data-hist="${esc(id)}"${histOpen.has(id) ? ' open' : ''}><summary>History – who did what</summary><ol class="act-l" data-act-for="${esc(id)}">${actItems(id)}</ol></details>`;
  async function loadActivity(id) {
    try { ACT[id] = (await api(`/api/admin/bookings/${id}/activity`)).activity; }
    catch (e) { ACT[id] = e.message; }
    $$('[data-act-for]').forEach((el) => { if (el.getAttribute('data-act-for') === id) el.innerHTML = actItems(id); });
  }
  document.addEventListener('toggle', (e) => {
    const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.hasAttribute('data-hist')) return;
    const id = d.getAttribute('data-hist');
    if (d.open) { if (!histOpen.has(id)) { histOpen.add(id); loadActivity(id); } } else histOpen.delete(id);
  }, true);
  let stepsId = null;
  // "All steps" opens the one booking pop-up, scrolled to its steps
  function openSteps(id) {
    openDetail(id);
    setTimeout(() => { const el = $('#detailBody .bp-steps'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
  }
  // do a step from the pop-up; earlier steps it needs are done first (payment verified, sample collected)
  async function runStep(id, key) {
    let b = findB(id); if (!b) return;
    const needsSample = ['received', 'upload', 'send'].includes(key) && !AFTER_COLLECT.includes(b.status);
    if (key === 'assign') { openAssign(id); return; }
    if (key === 'centre_ok') { markStep(id, 'centre_ok', false); return; }
    if (key === 'collect' || needsSample) { openVial(id, false, key === 'collect' ? null : key); return; }
    if (b.status === 'payment_submitted') {
      if (!confirm(`${b.name}'s payment isn't verified yet.\n\nMark the payment as verified and continue?`)) return;
      try { await post(`/api/admin/bookings/${id}/status`, { status: 'confirmed' }); await refreshAll(); b = findB(id); }
      catch (e) { toast(e.message); return; }
    }
    if (key === 'upload' || key === 'send') { openReports(id); return; }
    sendWa(id, key === 'received' ? 'collected' : key);
  }
  async function markStep(id, kind, undo) {
    try {
      await post(`/api/admin/bookings/${id}/sent`, undo ? { kind: 'undo-done', target: kind } : { kind: 'done:' + kind });
      await refreshAll();
      if (undo) toast('Step un-ticked');
      else toast(`${MSG[kind]} ticked as done`, { label: 'Undo', fn: () => markStep(id, kind, true) });
    } catch (e) { toast(e.message); }
  }

  // ---------- WhatsApp messages ----------
  const MSG = {
    pay: 'Payment reminder', paylink: 'Payment link', confirm: 'Booking confirmation', center: 'Booking details to collection centre', reminder: 'Visit reminder', slots: 'Suggest new slots',
    missed: 'Missed visit · fee & new slots', collected: 'Sample received at lab', report: 'Reports', chat: 'Open chat', moved: 'New date / time', centre_cancel: 'Job cancelled (to centre)',
    collector: 'Collector details to patient', centre_ok: 'Centre accepted', prep: 'How to prepare',
  };
  const NEEDS_SLOTS = ['slots', 'missed'];
  const dayWord = (d) => (d === ist() ? 'today' : d === addDays(ist(), 1) ? 'tomorrow' : 'on ' + fmtD(d));

  // texts come from /shared/msgs.js (+ edits in Admin → WhatsApp) – the server uses the same ones for automatic sending
  const tmplBody = (kind) => { const t = ((WA && WA.templates) || DSLMsg.TEMPLATES).find((x) => x.key === kind); return t ? t.body : ''; };
  function msgText(b, kind, sug, files) {
    if (kind === 'chat') return '';
    const tests = testsOf(b).map((t) => { const p = pkgFor(t); return { name: t.name, includes: p ? p.tests || '' : '', prep: p ? p.prep || '' : undefined }; });
    const v = DSLMsg.vars(b, { tests, cfg: { amount: CFG.amount, upiId: CFG.upiId, visitFee: CFG.visitFee }, centre: centreOf(b),
      files: files || (kind === 'report' ? reportsOf(b).filter((f) => !f.sent_at) : []), sug, kind });
    return DSLMsg.render(tmplBody(kind), v);
  }
  const confirmText = (b) => msgText(b, 'confirm');

  async function suggestSlots(b, n = 3) {
    const start = b.date > ist() && b.status !== 'no_show' ? b.date : ist();
    const dates = (CFG.dates || []).filter((d) => d >= start).slice(0, 7);
    const out = [];
    for (const d of dates) {
      try {
        const r = await fetch('/api/slots?date=' + d + (b.city ? '&city=' + encodeURIComponent(b.city) : '')).then((x) => x.json());
        r.slots.filter((s) => s.available && !(d === b.date && s.time === b.slot)).forEach((s) => out.push({ date: d, slot: s.time }));
      } catch (e) {}
      if (out.length >= n) break;
    }
    return out.slice(0, n);
  }

  // where WhatsApp opens: phone → wa.me (opens the app); computer → WhatsApp desktop app
  const isTouch = () => window.matchMedia && window.matchMedia('(pointer:coarse)').matches && window.innerWidth < 1000;
  function openWhatsApp(phone, text) {
    const ph = phone ? '91' + phone : '';
    const t = text ? encodeURIComponent(text) : '';
    let url;
    if (isTouch()) url = `https://wa.me/${ph}${t ? '?text=' + t : ''}`;
    else url = `whatsapp://send?${ph ? 'phone=' + ph + '&' : ''}text=${t}`;
    if (window.__dslOpen) return window.__dslOpen(url); // test hook
    if (url.startsWith('whatsapp:')) { const a = document.createElement('a'); a.href = url; a.click(); }
    else window.open(url, '_blank', 'noopener');
  }

  async function logSent(b, kind, extra = {}) {
    try {
      const r = await post(`/api/admin/bookings/${b.id}/sent`, { kind, ...extra });
      await refreshAll();
      if (kind === 'report') {
        const undo = { label: 'Undo', fn: async () => { await post(`/api/admin/bookings/${b.id}/sent`, { kind: 'report-undo', reportIds: r.marked || [] }); await refreshAll(); toast('Marked as not sent'); } };
        toast(r.completed ? 'Reports sent · job marked completed ✓' : `${(r.marked || []).length} report${(r.marked || []).length === 1 ? '' : 's'} marked as sent`, undo);
      } else if (kind !== 'chat') toast(`${MSG[kind]} opened in WhatsApp`);
    } catch (e) { toast(e.message); }
  }

  // one click: open WhatsApp with the message (slot suggestions are looked up first, in a preview)
  async function sendWa(id, kind) {
    const b = findB(id); if (!b) return;
    if (kind === 'chat') { if (!isOp()) openWhatsApp(b.phone, ''); return; }
    if (kind === 'report') { openReports(id); return; }
    if (isOp()) {
      // operators never send by hand: the message goes from 98180 28755, or it's passed to the admin
      if (kind === 'center' && !b.centre_id) { openAssign(id); return; }
      try {
        const sug = NEEDS_SLOTS.includes(kind) ? await suggestSlots(b) : undefined;
        const r = await post(`/api/admin/bookings/${id}/send`, { kind, sug });
        toast(r.sent ? `${MSG[kind]} sent on WhatsApp ✓` : `Couldn't send on WhatsApp – passed to the admin`);
        await refreshAll();
      } catch (e) { toast(e.message); }
      return;
    }
    if (WA && WA.auto && !NEEDS_SLOTS.includes(kind) && !(kind === 'center' && !b.centre_id)) {
      // automatic: the server sends it through the WhatsApp API; if it can't, the same text opens here to send by hand
      try {
        const r = await post(`/api/admin/bookings/${id}/send`, { kind });
        if (r.sent) { toast(`${MSG[kind]} sent on WhatsApp ✓`); await refreshAll(); return; }
        const to = kind === 'center' ? centrePhone(b) : b.phone;
        openMsg({ b, kind, title: MSG[kind], sub: `Couldn't send automatically: ${r.error || 'API not available'} – send it by hand`, text: msgText(b, kind), phone: to });
        if (kind === 'center' && $('#msgDlg').dataset) $('#msgDlg').dataset.phone = to;
        return;
      } catch (e) { toast(e.message); return; }
    }
    if (kind === 'center') {
      if (!centrePhone(b)) { toast(b.centre_id ? 'This centre has no WhatsApp number – add one in the Centres tab' : 'Choose the collection centre first'); if (!b.centre_id) openAssign(id, 'center'); return; }
      openWhatsApp(centrePhone(b), msgText(b, 'center')); logSent(b, 'center'); return;
    }
    if (NEEDS_SLOTS.includes(kind)) {
      openMsg({ b, kind, title: MSG[kind], sub: `To ${b.name} · +91 ${b.phone}`, text: 'Finding free slots…' });
      const sug = await suggestSlots(b);
      if ($('#msgDlg').open && $('#msgDlg').dataset.id === b.id) $('#msgText').value = msgText(b, kind, sug);
      return;
    }
    openWhatsApp(b.phone, msgText(b, kind));
    logSent(b, kind);
  }

  // preview dialog (used after confirming / collecting, and for slot suggestions)
  function openMsg({ b, kind, title, sub, text, phone }) {
    const d = $('#msgDlg');
    $('#msgTitle').textContent = title; $('#msgSub').textContent = sub || '';
    $('#msgText').value = text;
    d.dataset.id = b ? b.id : ''; d.dataset.kind = kind || ''; d.dataset.phone = b ? b.phone : (phone || '');
    $('#msgCopy').textContent = 'Copy';
    $$('dialog[open]').forEach((x) => x !== d && x.close());
    if (!d.open) d.showModal();
  }
  $('#msgSend').onclick = () => {
    const d = $('#msgDlg'), b = d.dataset.id ? findB(d.dataset.id) : null;
    openWhatsApp(d.dataset.phone, $('#msgText').value);
    d.close();
    if (b && d.dataset.kind) logSent(b, d.dataset.kind);
  };
  $('#msgCopy').onclick = async () => {
    const t = $('#msgText'); let ok = false;
    try { ok = await Promise.race([navigator.clipboard.writeText(t.value).then(() => true), new Promise((r) => setTimeout(() => r(false), 1200))]); } catch (e) { ok = false; }
    if (!ok) { t.focus(); t.select(); t.setSelectionRange(0, t.value.length); try { document.execCommand('copy'); } catch (e) {} }
    $('#msgCopy').textContent = 'Copied ✓';
  };

  // ---------- detail (side panel on calendar, dialog everywhere else) ----------
  // address is tucked behind the location icon next to the name; stays open across refreshes
  const addrOpen = new Set();
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-addr]'); if (!btn) return;
    const id = btn.getAttribute('data-addr'), box = btn.closest('.dt-h')?.querySelector('.dt-addr');
    if (addrOpen.has(id)) addrOpen.delete(id); else addrOpen.add(id);
    if (box) box.hidden = !addrOpen.has(id);
    btn.classList.toggle('on', addrOpen.has(id));
  });
  function detailHTML(b) {
    if (!b) return `<div class="dt-empty"><b>Select a booking</b>Click any booking in the calendar to see the patient's details, the steps and WhatsApp messages here.</div>`;
    const s = stOf(b), reps = reportsOf(b);
    const f = [];
    if (b.status === 'no_show') f.push(nextStep(b));
    if (b.status === 'report_ready') f.push(`<button class="btn ghost" data-act="status" data-id="${b.id}" data-st="completed">Mark job complete</button>`);
    if (b.status === 'confirmed' && !b.vial_reported) f.push(`<button class="btn warn" data-act="status" data-id="${b.id}" data-st="no_show">Reached – patient not available</button>`);
    if (b.status === 'cancelled' && hasPaidProof(b)) f.push(`<button class="btn ghost" data-act="status" data-id="${b.id}" data-st="confirmed">Restore &amp; confirm</button>`);
    if (['pending', 'expired'].includes(b.status) && !hasPaidProof(b)) f.push(`<button class="btn ghost" data-act="status" data-id="${b.id}" data-st="not_converted" title="Called, but they won't book now – kept in the records, hidden from the lists">Not converted</button>`);
    if (b.status === 'not_converted') f.push(`<button class="btn blue" data-act="status" data-id="${b.id}" data-st="pending">Reopen request</button>`);
    if (CANCELLABLE.includes(b.status) && !(isReq(b) && !hasPaidProof(b))) f.push(`<button class="btn warn" data-act="status" data-id="${b.id}" data-st="cancelled">Cancel &amp; free slot</button>`);
    if (!isOp()) f.push(`<button class="btn ghost" data-act="del-booking" data-id="${b.id}" title="For test or fake bookings only – removes everything about it">Delete permanently</button>`);
    const payNote = b.pay_method === 'instamojo' && (b.status === 'payment_submitted' || PAID.includes(b.status)) ? `Paid online (Instamojo)${b.utr ? ' · payment ' + b.utr : ''}`
      : b.status === 'payment_submitted' ? 'Paid · choose a centre to confirm'
      : b.status === 'not_converted' ? `Not converted${b.lost_reason ? ' · ' + esc(b.lost_reason) : ''}`
      : triedOnline(b) && !hasPaidProof(b) ? 'Started paying online on the website but didn\'t finish · call the patient'
      : isReq(b) && !hasPaidProof(b) ? `Booking request ${b.source === 'whatsapp' ? 'on WhatsApp' : 'from the website'} · not paid yet${needsAddr(b) ? ' · address missing' : ''}`
      : ['pending', 'expired'].includes(b.status) ? (hasPaidProof(b) ? 'Screenshot uploaded · slot not held' : 'Not paid yet · slot not reserved')
      : PAID.includes(b.status) ? 'Payment verified' : '—';
    const t = testsOf(b);
    // once the sample is collected (centre sent a vial no., or it's confirmed) the visit can't be moved or given to another centre
    const locked = AFTER_COLLECT.includes(b.status) || !!b.vial_reported;
    const lockTip = 'The sample is already collected, so this can’t be changed.';
    const resBtn = b.status === 'no_show' ? `<button type="button" class="btn ghost sm" data-act="move" data-id="${b.id}">Rebook</button>`
      : MOVABLE.includes(b.status) || locked ? `<button type="button" class="btn ghost sm" data-act="move" data-id="${b.id}"${locked ? ` disabled title="${lockTip}"` : ''}>Reschedule</button>` : '';
    const icons = `<span class="dt-ic"><a class="ic-call" href="tel:+91${esc(b.phone)}" title="Call +91 ${esc(b.phone)}" aria-label="Call"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg></a>${isOp() ? '' : `<a class="ic-wa" href="#" data-act="wa" data-kind="chat" data-id="${b.id}" title="WhatsApp" aria-label="WhatsApp"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.25-.12-1.47-.72-1.7-.8s-.39-.12-.56.12-.64.8-.78.97-.29.19-.54.06a6.7 6.7 0 0 1-3.3-2.9c-.25-.43.25-.4.71-1.33a.45.45 0 0 0-.02-.42c-.06-.12-.56-1.34-.76-1.84s-.4-.42-.56-.43h-.48a.92.92 0 0 0-.66.31 2.8 2.8 0 0 0-.87 2.07 4.8 4.8 0 0 0 1 2.56 11 11 0 0 0 4.2 3.7c1.56.67 2.17.73 2.95.62a2.5 2.5 0 0 0 1.66-1.17 2 2 0 0 0 .14-1.17c-.06-.1-.23-.17-.48-.29z"/></svg></a>`}</span>`;
    const kv = (k, v) => (v ? `<div class="bp-kv"><span>${k}</span><b>${v}</b></div>` : '');
    const addr = needsAddr(b) ? `<span class="bp-miss">Not given yet</span>${b.pincode ? ` · PIN ${esc(b.pincode)}` : ''}`
      : `${esc(b.address)}${b.city ? ', ' + esc(b.city) : ''}${b.state ? ', ' + esc(b.state) : ''} – ${esc(b.pincode)} <a href="${mapUrl(b)}" target="_blank" rel="noopener">Map ↗</a>`;
    return `<div class="bp-h"><div style="min-width:0"><div class="dt-name">${esc(b.name)}</div><div class="meta">Ref ${esc(b.id)} · ${esc(srcLabel(b.source))}</div></div><span class="pill st-${stKey(b)}" style="margin:0">${s.label}</span></div>
<div class="bp-b">
${reschedBox(b)}
${b.status === 'no_show' ? `<div class="fee">Phlebotomist reached${b.missed_slot ? ` on ${fmtD(b.missed_slot.slice(0, 10))}, ${fmtT(slotMin(b.missed_slot.slice(11)))}` : ''} – patient not available. <b>${money(b.fee_due || CFG.visitFee)} visit fee</b> is due before rebooking.</div>` : ''}
<div class="bp-cols">
<section class="bp-card"><h3>Patient ${icons}</h3>
${kv('Mobile', `+91 ${esc(b.phone)}`)}${kv('Address', addr)}${kv('Date of birth', b.dob ? fmt(b.dob, { day: 'numeric', month: 'short', year: 'numeric' }) : '')}${kv('Cycle', b.cycle ? esc(b.cycle) : '')}${kv('Notes', b.notes ? esc(b.notes) : '')}
${!['cancelled', 'blocked', 'completed'].includes(b.status) && !needsAddr(b) ? `<button type="button" class="btn ghost sm" data-act="details" data-id="${b.id}">Edit details</button>` : ''}
</section>
<section class="bp-card"><h3>Booking</h3>
<ul class="tl">${t.map((x) => `<li><b>${esc(x.name)}</b><span>${money(x.price)}</span></li>`).join('') || '<li class="meta">No test recorded</li>'}</ul>
${kv('Visit', `${fmtD(b.date)} · ${esc(whenOf(b))}`)}
${kv('Amount', `${money(b.amount)}${!isOp() && t.some((x) => x.margin != null) ? ` <span class="meta">· margin ${money(marginOf(b))}</span>` : ''}`)}
${kv('Payment', `${payNote}${b.utr && b.pay_method !== 'instamojo' ? ` · UTR ${esc(b.utr)}` : ''}`)}
${b.status !== 'blocked' ? kv('Centre', centreOf(b) ? `${esc(centreOf(b).name)}${centrePhone(b) ? ` <span class="meta">· ${esc(centrePhone(b))}</span>` : ''}` : `<span class="meta">${unpaidOf(b) ? 'Chosen after the payment is confirmed' : 'Not chosen yet'}</span>`) : ''}
${kv('Reports', reps.length ? reps.map((r) => `📄 ${esc(r.name)} <span class="${r.sent_at ? 'm-ok' : 'meta'}">${r.sent_at ? 'sent' : 'not sent'}</span>`).join('<br>') : '')}
<div class="bp-row">${b.status !== 'cancelled' ? `<button type="button" class="btn ghost sm" data-act="tests-edit" data-id="${b.id}">Edit tests</button>` : ''}${resBtn}${PAID.includes(b.status) && b.token ? `<a class="btn ghost sm" href="/receipt/${encodeURIComponent(b.id)}?t=${encodeURIComponent(b.token)}" target="_blank" rel="noopener">Receipt</a>` : ''}${b.has_proof ? `<button type="button" class="btn ghost sm" data-act="shot" data-id="${b.id}">Screenshot</button>` : ''}${AFTER_COLLECT.includes(b.status) ? `<button type="button" class="btn ghost sm" data-act="reports" data-id="${b.id}">${reps.length ? 'Reports' : 'Upload report'}</button>` : ''}</div>
</section>
</div>
${b.status !== 'blocked' ? stepsFull(b) : ''}
${histHTML(b.id)}
</div>
${f.length ? `<div class="bp-f">${f.join('')}</div>` : ''}`;
  }

  function openDetail(id) {
    const b = findB(id); if (!b) return;
    detailId = id;
    $('#detailBody').innerHTML = detailHTML(b);
    $$('dialog[open]').forEach((x) => x !== $('#detailDlg') && x.close());
    if (!$('#detailDlg').open) $('#detailDlg').showModal();
  }
  $('#detailDlg').addEventListener('close', () => (detailId = null));

  // ================= BOOKINGS TAB =================
  const period = { preset: pref.get('period', 'month'), from: pref.get('pfrom', ''), to: pref.get('pto', '') };
  function presetRange(p) {
    const t = ist();
    switch (p) {
      case 'today': return [t, t];
      case 'tomorrow': return [addDays(t, 1), addDays(t, 1)];
      case 'next7': return [t, addDays(t, 6)];
      case 'week': { const s = addDays(t, -dowMon(t)); return [s, addDays(s, 6)]; }
      case 'lastmonth': { const s = addMonths(monthStart(t), -1); return [s, monthEnd(s)]; }
      case 'last30': return [addDays(t, -29), t];
      case 'custom': return [period.from || t, period.to || period.from || t];
      default: return [monthStart(t), monthEnd(t)];
    }
  }
  function syncPeriod() {
    [period.from, period.to] = presetRange(period.preset);
    $('#perPreset').value = period.preset; $('#perFrom').value = period.from; $('#perTo').value = period.to;
  }
  syncPeriod();
  $('#perPreset').onchange = () => { period.preset = $('#perPreset').value; pref.set('period', period.preset); syncPeriod(); load().catch((e) => toast(e.message)); };
  ['perFrom', 'perTo'].forEach((id) => ($('#' + id).onchange = () => {
    let f = $('#perFrom').value, t = $('#perTo').value; if (!f || !t) return;
    if (t < f) [f, t] = [t, f];
    period.preset = 'custom'; period.from = f; period.to = t; pref.set('period', 'custom'); pref.set('pfrom', f); pref.set('pto', t);
    syncPeriod(); load().catch((e) => toast(e.message));
  }));

  async function load() {
    const today = ist();
    syncPeriod();
    const from = [period.from, addDays(today, -90)].sort()[0], to = [period.to, addDays(today, 14)].sort()[1];
    data = await api(`/api/admin/bookings?from=${from}&to=${to}&all=1`);
    renderBookings();
  }
  const inPeriod = (b) => b.date >= period.from && b.date <= period.to;

  function renderBookings() {
    const list = data.bookings.filter((b) => b.status !== 'blocked' && inPeriod(b));
    const active = list.filter((b) => HOLD_ST.includes(b.status));
    const reps = list.flatMap(reportsOf);
    const paid = list.filter((b) => PAID.includes(b.status));
    const card = ([v, l, filt, cls]) => `<${filt ? `button type="button" data-filt="${filt}"` : 'div'} class="stat ${cls || ''}"><b>${v}</b><span>${l}</span></${filt ? 'button' : 'div'}>`;
    $('#stats1').innerHTML = [
      [active.reduce((a, b) => a + Math.max(1, testsOf(b).length), 0), 'Total tests', 'active'],
      [list.filter((b) => AFTER_COLLECT.includes(b.status)).length, 'Total samples collected', 'collected_any'],
      [reps.length, 'Total reports'],
      [list.filter((b) => NEW_ST.includes(b.status)).reduce((a, b) => a + Math.max(1, testsOf(b).length), 0), 'New tests (not collected yet)', 'new'],
    ].map(card).join('');
    $('#stats2').innerHTML = [
      ...(isOp() ? [] : [[money(revenue(list)), 'Total price'],
      [money(paid.reduce((a, b) => a + marginOf(b), 0) + list.reduce((a, b) => a + (b.fee_paid_at ? b.fee_due || 0 : 0), 0)), 'Total margin']]),
      [list.filter((b) => b.status === 'no_show').length, 'Patient not available', 'no_show', 'red'],
      [list.filter((b) => isReq(b)).length, 'New requests to call', 'request', 'blue'],
      [list.filter((b) => b.status === 'pending' && !isReq(b)).length, 'Unpaid bookings', 'pending', 'amber'],
      [data.bookings.filter((b) => b.resched_req && !['cancelled', 'not_converted'].includes(b.status)).length, '↻ Reschedule requests', 'resched', 'amber'],
    ].map(card).join('');
    const ver = data.bookings.filter((b) => b.status === 'payment_submitted' || (['pending', 'expired'].includes(b.status) && hasPaidProof(b) && b.date >= ist()));
    const rs = data.bookings.filter((b) => b.resched_req && !['cancelled', 'not_converted'].includes(b.status));
    $('#verifyNote').innerHTML = (ver.length ? `<div class="vnote">⚠ ${ver.length} payment${ver.length === 1 ? '' : 's'} to verify <button type="button" class="btn sm" data-filt="payment_submitted">Show</button></div>` : '')
      + (rs.length ? `<div class="vnote rs">↻ ${rs.length} patient${rs.length === 1 ? ' has' : 's have'} asked to reschedule <button type="button" class="btn sm" data-filt="resched">Show</button></div>` : '');
    renderTable();
  }
  const NEW_ST = ['payment_submitted', 'confirmed'];
  const HOLD_ST = ['payment_submitted', 'confirmed', 'collected', 'report_ready', 'completed', 'no_show'];

  function renderTable() {
    if (!data) return;
    const st = $('#fStatus').value, q = $('#fSearch').value.trim().toLowerCase();
    // "Not converted" bookings stay out of every view unless the toggle is on (or that status is picked)
    const showLost = $('#fLost') && $('#fLost').checked;
    let rows = data.bookings.filter((b) => b.status !== 'blocked' && (st === 'payment_submitted' || inPeriod(b)) && (b.status !== 'not_converted' || showLost || st === 'not_converted'));
    if (st === 'active') rows = rows.filter((b) => live(b) || (showLost && b.status === 'not_converted'));
    else if (st === 'collected_any') rows = rows.filter((b) => AFTER_COLLECT.includes(b.status));
    else if (st === 'new') rows = rows.filter((b) => NEW_ST.includes(b.status));
    else if (st === 'request') rows = rows.filter((b) => isReq(b) || (showLost && b.status === 'not_converted'));
    else if (st === 'resched') rows = rows.filter((b) => b.resched_req);
    else if (st !== 'all') rows = rows.filter((b) => b.status === st || (showLost && b.status === 'not_converted'));
    if (q) rows = rows.filter((b) => [b.name, b.phone, b.address, b.city, b.state, b.pincode, b.id, b.utr, b.vial_no, testNames(b)].join(' ').toLowerCase().includes(q));
    rows.sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));
    $('#tbody').innerHTML = rows.length ? rows.map((b) => {
      const reps = reportsOf(b), nSent = reps.filter((r) => r.sent_at).length;
      const repBtn = AFTER_COLLECT.includes(b.status) ? `<button type="button" class="btn ghost sm rep-b" data-act="reports" data-id="${b.id}">📄 ${reps.length ? `Reports (${nSent}/${reps.length} sent)` : 'Upload reports'}</button>` : '';
      return `<tr class="row" data-row="${b.id}">
<td style="white-space:nowrap"><b>${fmt(b.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b><small>${esc(whenOf(b))}</small><small>${esc(b.id)}</small></td>
<td><button type="button" class="lnk" data-act="open" data-id="${b.id}">${esc(b.name)}</button>${b.resched_req ? '<span class="rs-tag">↻ Wants to reschedule</span>' : ''}${testsOf(b).map((t) => `<span class="test-l">🧪 ${esc(t.name)}</span>`).join('')}${b.vial_no ? `<span class="vial">${esc(b.vial_no)}</span>` : vialWarn(b)}${repBtn}</td>
<td style="white-space:nowrap"><a href="tel:+91${esc(b.phone)}">${esc(b.phone)}</a>${isOp() ? '' : `<small><a href="#" data-act="wa" data-kind="chat" data-id="${b.id}">WhatsApp</a></small>`}</td>
<td class="addr">${esc(b.address)}<small>PIN ${esc(b.pincode)} · <a href="${mapUrl(b)}" target="_blank" rel="noopener">Map</a></small></td>
<td>${esc(b.city || '–')}</td>
<td>${esc(b.state || '–')}</td>
<td class="num"><b>${money(b.amount)}</b>${testsOf(b).some((x) => x.margin != null) ? `<small>margin ${money(marginOf(b))}</small>` : ''}${b.utr ? `<small>${b.pay_method === 'instamojo' ? 'Payment' : 'UTR'} ${esc(b.utr)}</small>` : ''}</td>
<td><div class="next"><span class="pill st-${stKey(b)}" style="margin:0">${stOf(b).label}</span>${nextBar(b)}</div></td>
</tr>`;
    }).join('') : '<tr><td colspan="8" class="meta" style="padding:18px">No bookings in this period.</td></tr>';
    $('#tblCount').textContent = `${rows.length} booking${rows.length === 1 ? '' : 's'} · ${fmtD(period.from)}${period.to !== period.from ? ' – ' + fmtD(period.to) : ''} · click a name for the steps & WhatsApp messages`;
  }
  $('#fStatus').onchange = renderTable;
  $('#fLost').onchange = renderTable;
  $('#fSearch').oninput = renderTable;
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-filt]'); if (!c) return;
    const v = c.dataset.filt, sel = $('#fStatus');
    if (![...sel.options].some((o) => o.value === v)) sel.insertAdjacentHTML('beforeend', `<option value="${v}">${v === 'new' ? 'New – not collected yet' : 'Collected (incl. reports)'}</option>`);
    sel.value = v; renderTable(); $('.tbl-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ================= CALENDAR TAB =================
  function viewRange() {
    if (cal.view === 'day') return [cal.anchor, cal.anchor];
    if (cal.view === 'month') { const s = monthStart(cal.anchor), e = monthEnd(cal.anchor); return [addDays(s, -dowMon(s)), addDays(e, 6 - dowMon(e))]; }
    return [cal.anchor, addDays(cal.anchor, 6)];
  }
  async function loadCal() {
    if (window.innerWidth < 960 && cal.view === 'week') cal.view = 'day';
    const [vs, ve] = viewRange();
    const ms = cal.mm, me = monthEnd(cal.mm);
    const mmS = addDays(ms, -dowMon(ms)), mmE = addDays(me, 6 - dowMon(me));
    const dayStrip = cal.view === 'day' ? [addDays(cal.anchor, -3), addDays(cal.anchor, 3)] : [vs, ve];
    const from = [vs, mmS, dayStrip[0]].sort()[0], to = [ve, mmE, dayStrip[1]].sort()[2];
    cal.data = await api(`/api/admin/bookings?from=${from}&to=${to}&all=1`);
    renderCal();
  }

  // the calendar shows a booking only once it's paid and its exact time is fixed (requests and unpaid ones stay on Operations / Bookings)
  const onCal = (b) => b.status === 'blocked' || ((PAID_LIKE.includes(b.status) || b.status === 'no_show') && !prefOf(b));
  const calBookings = () => cal.data.bookings.filter(onCal);
  const at = (date, slot) => calBookings().filter((b) => b.date === date && b.slot === slot);
  const HOLD = OCCUPY.filter((x) => x !== 'blocked');
  const CAP = () => (CFG.slotCapacity > 0 ? CFG.slotCapacity : Infinity); // no limit unless SLOT_CAPACITY is set
  const cityKey = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const isBlocked = (date, slot) => at(date, slot).some((b) => b.status === 'blocked');
  const dayBooked = (date) => calBookings().filter((b) => b.date === date && HOLD.includes(b.status)).length;
  const slotsUsed = (date) => new Set(calBookings().filter((b) => b.date === date && HOLD.includes(b.status)).map((b) => b.slot)).size;
  // rows to draw: the 7 AM – 6 PM slots plus any older booking outside them (e.g. 6 AM bookings made before the change)
  const rowsFor = (days) => [...new Set([...SLOTS, ...calBookings().filter((b) => days.includes(b.date) && b.status !== 'blocked').map((b) => b.slot)])].sort();
  const busiest = (days) => Math.max(1, ...days.map(dayBooked));
  const loadPct = (n, max) => Math.round((n / max) * 100);
  // bookings to show in a slot (respecting the filters): paid first, then unpaid, then cancelled
  const rank = (st) => (HOLD.includes(st) ? 0 : st === 'pending' ? 1 : 2);
  const slotItems = (date, slot) => at(date, slot).filter((b) => b.status !== 'blocked' && shown(b))
    .sort((a, b) => rank(a.status) - rank(b.status) || String(a.created_at).localeCompare(String(b.created_at)));
  function slotSummary(items) {
    const cities = {}; items.forEach((b) => { const c = b.city || '—'; cities[c] = (cities[c] || 0) + 1; });
    return Object.entries(cities).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(' · ');
  }

  function renderCal() {
    if (!cal.data) return;
    const [vs, ve] = viewRange();
    const sameMonth = vs.slice(0, 7) === ve.slice(0, 7);
    $('#calTitle').textContent = cal.view === 'day' ? fmt(cal.anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : cal.view === 'month' ? fmt(cal.anchor, { month: 'long', year: 'numeric' })
      : sameMonth ? `${fmt(vs, { day: 'numeric' })} – ${fmt(ve, { day: 'numeric', month: 'long', year: 'numeric' })}`
      : `${fmt(vs, { day: 'numeric', month: 'short' })} – ${fmt(ve, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    $$('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === cal.view)));
    renderMini(); renderRail(); renderReschedRail();
    if (cal.view === 'week') renderWeek(); else if (cal.view === 'day') renderDay(); else renderMonth();
    renderSide();
  }

  function renderMini() {
    const s = cal.mm, e = monthEnd(s), today = ist();
    const [vs, ve] = viewRange();
    $('#mmTitle').textContent = fmt(s, { month: 'long', year: 'numeric' });
    let h = '';
    for (let i = 0; i < dowMon(s); i++) h += '<span></span>';
    for (let d = s; d <= e; d = addDays(d, 1)) {
      const cls = ['mm-d', d === today ? 'today' : '', d >= vs && d <= ve && cal.view !== 'month' ? 'inrange' : '', dayBooked(d) ? 'has' : ''].join(' ');
      h += `<button type="button" class="${cls}" data-act="goday" data-date="${d}" aria-label="${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}">${Number(d.slice(8))}<i></i></button>`;
    }
    $('#mmGrid').innerHTML = h;
  }

  function inView(b) { const [vs, ve] = cal.view === 'month' ? [monthStart(cal.anchor), monthEnd(cal.anchor)] : viewRange(); return b.date >= vs && b.date <= ve; }
  function renderRail() {
    const list = calBookings().filter(inView);
    const occ = list.filter((b) => OCCUPY.includes(b.status) && b.status !== 'blocked');
    const [vs, ve] = cal.view === 'month' ? [monthStart(cal.anchor), monthEnd(cal.anchor)] : viewRange();
    let top = 0; for (let d = vs; d <= ve; d = addDays(d, 1)) top = Math.max(top, dayBooked(d));
    const c = (s) => list.filter((b) => b.status === s).length;
    $('#railStatsTitle').textContent = cal.view === 'day' ? 'This day' : cal.view === 'month' ? 'This month' : 'This week';
    $('#railStats').innerHTML = `
<div class="rs"><b>${occ.length}</b><span>Bookings</span></div>
<div class="rs"><b>${top}</b><span>Busiest day</span></div>
<div class="rs v"><b>${c('payment_submitted')}</b><span>To verify</span></div>
<div class="rs c"><b>${c('confirmed')}</b><span>Confirmed</span></div>
<div class="rs"><b>${c('collected')}</b><span>Awaiting report</span></div>
<div class="rs"><b>${c('report_ready')}</b><span>Report to send</span></div>
${isOp() ? '' : `<div class="rs-wide"><span class="meta">Revenue (paid)</span><b>${money(revenue(list))}</b></div>`}`;
    const F = [['payment_submitted', 'Paid – choose centre'], ['pending', 'Awaiting payment'], ['confirmed', 'Confirmed'], ['collected', 'Collected'], ['report_ready', 'Report ready'], ['completed', 'Completed'], ['no_show', 'Not available'], ['cancelled', 'Cancelled / expired']];
    $('#filters').innerHTML = F.map(([k, l]) => `<label class="flt"><input type="checkbox" data-flt="${k}" ${cal.filters.has(k) ? 'checked' : ''}> ${l} <span>${k === 'cancelled' ? c('cancelled') + c('expired') : c(k)}</span></label>`).join('');
    $$('[data-flt]').forEach((x) => (x.onchange = () => { x.checked ? cal.filters.add(x.dataset.flt) : cal.filters.delete(x.dataset.flt); pref.set('filters2', [...cal.filters]); renderCal(); }));
  }
  const shown = (b) => b.status === 'blocked' || cal.filters.has(['cancelled', 'expired'].includes(b.status) ? 'cancelled' : b.status);

  function cellHTML(date, slot) {
    const items = slotItems(date, slot), past = isPast(date, slot), blocked = isBlocked(date, slot);
    const lock = blocked ? ' · 🔒' : '';
    if (!items.length) {
      if (blocked) return `<button type="button" class="blk" data-act="unblock" data-date="${date}" data-slot="${slot}" title="Click to unblock">Blocked</button>`;
      return `<button type="button" class="fr" data-act="add" data-date="${date}" data-slot="${slot}" ${past ? 'disabled' : ''} aria-label="Free slot ${esc(slotLabel(slot))}, add booking">+</button>`;
    }
    if (items.length === 1) {
      const b = items[0], st = stOf(b);
      const cls = ['bk', b.id === cal.sel ? 'sel' : '', b.status === 'pending' ? 'dash' : '', ['cancelled', 'expired'].includes(b.status) ? 'cx' : ''].join(' ');
      return `<button type="button" class="${cls}" data-act="sel" data-id="${b.id}" data-tip="${date}|${slot}" style="background:${st.bg};border-left-color:${st.stripe}" aria-label="${esc(b.name)}, ${esc(b.package_name || '')}, ${esc(slotLabel(slot))}, ${st.label}">
<span class="nm">${esc(b.name)}</span><span class="ar">${b.vial_no ? '🧪 ' + esc(b.vial_no) : esc(b.city || '') + (b.pincode ? ' · ' + esc(b.pincode) : '')}</span><span class="tg" style="color:${st.fg}">${b.status === 'payment_submitted' && b.pay_method === 'instamojo' ? 'Paid online ✓' : st.tag}${b.has_proof && b.status === 'payment_submitted' ? ' · 📎' : ''}${b.resched_req ? ' · ↻' : ''}${lock}</span></button>`;
    }
    const held = items.filter((b) => HOLD.includes(b.status)).length;
    const dots = items.slice(0, 12).map((b) => `<i style="background:${stOf(b).stripe}"></i>`).join('');
    return `<button type="button" class="bk multi" data-act="slotlist" data-date="${date}" data-slot="${slot}" data-tip="${date}|${slot}" aria-label="${items.length} bookings at ${esc(slotLabel(slot))}: ${esc(items.map((b) => b.name).join(', '))}">
<span class="nm"><b class="cnt">${items.length}</b> bookings${lock}</span><span class="ar">${esc(slotSummary(items))}</span><span class="dots">${dots}</span>${held !== items.length ? `<span class="tg" style="color:#5a6880">${held} paid</span>` : ''}</button>`;
  }

  function renderWeek() {
    const days = []; for (let i = 0; i < 7; i++) days.push(addDays(cal.anchor, i));
    const today = ist();
    let h = '<div class="wk"><div class="wk-grid"><div class="wk-h" style="cursor:default;border-left:0"></div>';
    const mx = busiest(days);
    days.forEach((d) => { const n = dayBooked(d), u = slotsUsed(d); h += `<button type="button" class="wk-h ${d === today ? 'today' : ''}" data-act="goday" data-date="${d}" style="border-top:0;border-right:0" title="${n} bookings across ${u} time slot${u === 1 ? '' : 's'}"><div class="dw">${fmt(d, { weekday: 'short' })}</div><div class="dn">${fmt(d, { day: 'numeric' })}</div><div class="cap"><i style="width:${loadPct(n, mx)}%;background:#1f8a6a"></i></div><div class="cn"><b>${n}</b> booked</div></button>`; });
    rowsFor(days).forEach((s) => {
      h += `<div class="wk-t">${fmtT(slotMin(s))}</div>`;
      days.forEach((d) => { h += `<div class="wk-c ${d === today ? 'today' : ''}">${cellHTML(d, s)}</div>`; });
    });
    $('#calMain').innerHTML = h + '</div></div>';
  }

  function runStops(date) {
    return calBookings().filter((b) => b.date === date && ['payment_submitted', 'confirmed'].includes(b.status)).sort((a, b) => a.slot.localeCompare(b.slot) || String(a.city || '').localeCompare(String(b.city || '')) || String(a.pincode).localeCompare(String(b.pincode)));
  }

  function renderDay() {
    const d = cal.anchor, list = calBookings().filter((b) => b.date === d);
    let strip = '';
    const near = []; for (let i = -3; i <= 3; i++) near.push(addDays(d, i));
    const mx = busiest(near);
    near.forEach((x) => {
      const n = dayBooked(x), on = x === d;
      strip += `<button type="button" class="sd ${on ? 'on' : ''}" data-act="goday" data-date="${x}" title="${n} bookings"><span class="l"><span>${fmt(x, { weekday: 'short', day: 'numeric' })}</span><b>${n}</b></span><span class="bar"><i style="width:${loadPct(n, mx)}%;background:${on ? '#7fd1b9' : '#1f8a6a'}"></i></span></button>`;
    });
    const occ = list.filter((b) => OCCUPY.includes(b.status) && b.status !== 'blocked');
    const c = (s) => list.filter((b) => b.status === s).length;
    let rows = '';
    const dbk = (oc) => {
      const st = ST[oc.status];
      return `<div class="dbk ${['cancelled', 'expired'].includes(oc.status) ? 'cx' : ''}" data-act="open" data-id="${oc.id}" style="border-left-color:${st.stripe};background:${['completed', 'collected'].includes(oc.status) ? '#fafbff' : '#fff'}" role="button" tabindex="0" aria-label="Open ${esc(oc.name)}">
<div class="p1"><b>${esc(oc.name)}</b><div>+91 ${esc(oc.phone)}</div>${testLine(oc)}${oc.vial_no ? `<span class="vial">${esc(oc.vial_no)}</span>` : vialWarn(oc)}</div>
<div class="p2">${esc(oc.address)}<br><b style="color:#1b2a4e">${esc(oc.city || '')}</b> · ${esc(oc.pincode)}</div>
<span class="pill st-${oc.status}" style="margin:0">${st.label}</span>
<div class="acts" style="margin:0">${oc.status === 'payment_submitted' && oc.has_proof ? `<button type="button" class="btn ghost sm" data-act="shot" data-id="${oc.id}">Screenshot</button>` : ''}${nextBar(oc)}</div></div>`;
    };
    const hidePast = d === ist();
    rowsFor([d]).forEach((s) => {
      const items = slotItems(d, s), past = isPast(d, s), blocked = isBlocked(d, s);
      if (hidePast && past && !items.length && !blocked) return; // today: skip empty slots that are already over
      const held = at(d, s).filter((b) => HOLD.includes(b.status)).length;
      const tm = `<div class="tm"><b>${fmtT(slotMin(s))}</b><small>to ${fmtT(slotMin(s) + 30)}</small>${items.length > 1 ? `<span class="tmc" data-tip="${d}|${s}">${items.length} bookings</span>` : ''}</div>`;
      let tools;
      if (blocked) tools = `<div class="dblk">${items.length ? 'Closed to new bookings' : 'Blocked'} <button type="button" class="btn ghost sm" data-act="unblock" data-date="${d}" data-slot="${s}">Unblock</button></div>`;
      else if (past) tools = items.length ? '' : '<div class="dfree">Free (past)</div>';
      else tools = `<div class="dfree">${items.length ? `${held} paid booking${held === 1 ? '' : 's'}` : 'Free slot'} <button type="button" class="btn ghost sm" data-act="add" data-date="${d}" data-slot="${s}">+ Add booking</button><button type="button" class="btn warn sm" data-act="block" data-date="${d}" data-slot="${s}">Block</button></div>`;
      rows += `<div class="drow">${tm}<div class="dcol">${items.map(dbk).join('')}${tools}</div></div>`;
    });
    $('#calMain').innerHTML = `<div class="strip">${strip}</div>
<div class="dsum">
<div class="ds"><b>${occ.length}</b><span>Bookings · ${slotsUsed(d)} time slot${slotsUsed(d) === 1 ? '' : 's'}</span></div>
<div class="ds v"><b>${c('payment_submitted')}</b><span>Payment to verify</span></div>
<div class="ds p"><b>${c('pending')}</b><span>Awaiting payment</span></div>
<div class="ds c"><b>${c('confirmed')}</b><span>Confirmed</span></div>
<div class="ds"><b>${c('collected') + c('report_ready') + c('completed')}</b><span>Collected</span></div>
</div>
<button type="button" class="btn ghost run-btn" data-act="run-open">Phlebotomist run sheet · ${runStops(d).length} pickup${runStops(d).length === 1 ? '' : 's'}</button>
<div class="dlist">${rows}</div>`;
    const on = $('.strip .sd.on'); if (on && on.scrollIntoView && window.innerWidth < 960) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function renderMonth() {
    const s = monthStart(cal.anchor), e = monthEnd(cal.anchor), today = ist();
    const gs = addDays(s, -dowMon(s)), ge = addDays(e, 6 - dowMon(e));
    const mdays = []; for (let d = gs; d <= ge; d = addDays(d, 1)) mdays.push(d);
    const mx = busiest(mdays);
    let h = '<div class="mo"><div class="mo-grid">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<div class="mo-dow">${x}</div>`).join('');
    for (let d = gs; d <= ge; d = addDays(d, 1)) {
      const list = calBookings().filter((b) => b.date === d);
      const n = dayBooked(d), u = slotsUsed(d), cnt = (st) => list.filter((b) => b.status === st).length;
      const v = cnt('payment_submitted'), p = cnt('pending'), r = cnt('report_ready'), w = cnt('collected');
      const out = d < s || d > e;
      h += `<button type="button" class="mo-c ${out ? 'out' : ''} ${d === today ? 'today' : ''}" data-act="goday" data-date="${d}" aria-label="${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}: ${n} booked">
<span class="num">${Number(d.slice(8))}</span>
<span class="chips">${n ? `<span class="chip" style="background:#dff3ea;color:#17694a">${n} booked</span>` : ''}${v ? `<span class="chip st-payment_submitted">${v} to verify</span>` : ''}${w ? `<span class="chip st-collected">${w} awaiting report</span>` : ''}${r ? `<span class="chip st-report_ready">${r} report to send</span>` : ''}${p && cal.filters.has('pending') ? `<span class="chip st-pending">${p} unpaid</span>` : ''}</span>
${n ? `<span class="cap" style="width:100%;margin:auto 0 0"><i style="width:${loadPct(n, mx)}%;background:#1f8a6a"></i></span>` : ''}</button>`;
    }
    $('#calMain').innerHTML = h + '</div></div>';
  }

  // all bookings in one slot (click on a "3 bookings" cell)
  function slotListHTML(date, slot) {
    const items = slotItems(date, slot), blocked = isBlocked(date, slot), past = isPast(date, slot);
    const byCity = {}; at(date, slot).filter((b) => HOLD.includes(b.status)).forEach((b) => { const k = b.city || '—'; byCity[k] = (byCity[k] || 0) + 1; });
    return `<div class="dt-h"><div class="dt-name">${esc(slotLabel(slot))}</div><div class="meta">${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${items.length} booking${items.length === 1 ? '' : 's'}${blocked ? ' · closed to new bookings' : ''}</div>
<div class="cityc">${Object.entries(byCity).map(([c, n]) => `<span class="badge ${n >= CAP() ? 'full' : 'web'}">${esc(c)} ${n}${CAP() < Infinity ? '/' + CAP() : ''}</span>`).join('')}</div></div>
<div class="dt-b">${items.map((b) => `<div class="sl-row" style="border-left-color:${stOf(b).stripe}"><div style="min-width:0;flex:1"><button type="button" class="lnk" data-act="open" data-id="${b.id}">${esc(b.name)}</button>${testLine(b)}<div class="meta">${esc(b.city || '')} · ${esc(b.pincode || '')} · +91 ${esc(b.phone)}</div></div><div class="next" style="align-items:flex-end"><span class="pill st-${stKey(b)}" style="margin:0">${stOf(b).label}</span>${nextBar(b)}</div></div>`).join('') || '<p class="meta">No bookings shown (check the filters).</p>'}</div>
<div class="dt-f">${!past && !blocked ? `<button class="btn" data-act="add" data-date="${date}" data-slot="${slot}">+ Add booking in this slot</button>` : ''}${blocked ? `<button class="btn ghost" data-act="unblock" data-date="${date}" data-slot="${slot}">Unblock slot</button>` : !past ? `<button class="btn warn" data-act="block" data-date="${date}" data-slot="${slot}">Block slot (no new bookings)</button>` : ''}</div>`;
  }
  let slotOpen = null;
  function openSlotList(date, slot) {
    slotOpen = { date, slot }; detailId = null;
    $('#detailBody').innerHTML = slotListHTML(date, slot);
    $$('dialog[open]').forEach((x) => x !== $('#detailDlg') && x.close());
    if (!$('#detailDlg').open) $('#detailDlg').showModal();
  }
  $('#detailDlg').addEventListener('close', () => (slotOpen = null));

  // hover card listing every booking in a slot
  const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  function showTip(el) {
    if (!cal.data) return;
    const [date, slot] = el.dataset.tip.split('|');
    const items = slotItems(date, slot); if (!items.length) return;
    tip.innerHTML = `<div class="tip-h">${esc(slotLabel(slot))} · ${fmtD(date)} · ${items.length} booking${items.length === 1 ? '' : 's'}</div>` + items.slice(0, 20).map((b) => `<div class="tip-r"><i style="background:${stOf(b).stripe}"></i><div><b>${esc(b.name)}</b> <span>${esc(b.city || '')}</span><div class="tip-s">${esc(b.package_name || '')}${b.package_name ? ' · ' : ''}${stOf(b).label}${b.vial_no ? ' · ' + esc(b.vial_no) : ''}</div></div></div>`).join('') + (items.length > 20 ? `<div class="tip-s">+${items.length - 20} more – click to see all</div>` : '');
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.right + 8, y = r.top;
    if (x + w > window.innerWidth - 8) x = Math.max(8, r.left - w - 8);
    if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el); else tip.hidden = true; });
  document.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) showTip(el); else tip.hidden = true; });
  window.addEventListener('scroll', () => (tip.hidden = true), true);

  function runSheetHTML(date) {
    const stops = runStops(date);
    return `<div class="run-h"><div class="run-k">Phlebotomist run sheet</div><div class="run-t">${stops.length} pickup${stops.length === 1 ? '' : 's'} · ${fmtD(date)}</div><div class="meta" style="margin-top:2px">Confirmed + paid-to-verify bookings, in slot order</div></div>
<div class="run-b">${stops.length ? stops.map((b, i) => `<div class="stop"><div style="display:flex;flex-direction:column;align-items:center"><span class="n">${i + 1}</span><span class="ln"></span></div><div class="bd"><div style="font-weight:800">${fmtT(slotMin(b.slot))} · <a href="#" data-act="open" data-id="${b.id}" style="color:inherit">${esc(b.name)}</a> <span class="meta" style="font-weight:600">${esc(b.city || '')}</span></div><div style="font-size:12.5px;color:#3b4a68;margin-top:2px">${esc(b.address)}, ${esc(b.city || '')} · ${esc(b.pincode)}</div><div style="font-size:12px;color:#8492a6;margin-top:2px">${b.package_name ? esc(b.package_name) + ' · ' : ''}+91 ${esc(b.phone)}${b.status === 'payment_submitted' ? ' · payment to verify' : ''}</div></div></div>`).join('') : '<p class="meta">No confirmed pickups for this day yet.</p>'}</div>
<div class="dt-f">
<button class="btn wa" data-act="run-wa" ${stops.length ? '' : 'disabled'}>Send run sheet on WhatsApp</button>
<div style="display:flex;gap:8px"><button class="btn ghost" style="flex:1" data-act="run-map" ${stops.length ? '' : 'disabled'}>Open route in Maps</button><button class="btn ghost" style="flex:1" data-act="run-print" ${stops.length ? '' : 'disabled'}>Print</button></div>
</div>`;
  }

  // patients who asked (on WhatsApp) to move their visit – handled from the calendar, where the free slots are
  function renderReschedRail() {
    const box = $('#calResched'); if (!box) return;
    const seen = new Set(), list = [...(cal.data ? cal.data.bookings : []), ...(data ? data.bookings : [])]
      .filter((b) => b.resched_req && !['cancelled', 'not_converted'].includes(b.status) && !seen.has(b.id) && seen.add(b.id))
      .sort((a, b) => String(a.resched_at).localeCompare(String(b.resched_at)));
    box.hidden = false;
    box.innerHTML = `<b class="panel-t">↻ Reschedule requests <span class="rs-n${list.length ? '' : ' z'}">${list.length}</span></b>` + (list.length ? list.map((b) => `<button type="button" class="rs-item" data-act="open" data-id="${b.id}"><b>${esc(b.name)}</b><span>Booked ${fmtD(b.date)} · ${esc(whenOf(b))}</span><small>“${esc(String(b.resched_req).slice(0, 90))}”</small></button>`).join('') : '<p class="meta" style="margin:6px 0 0;font-size:13px">None right now. When a patient asks on WhatsApp to change their visit, it shows here and on Operations.</p>');
  }
  function renderSide() {
    const side = $('#side');
    if (cal.view === 'month') { side.hidden = true; return; }
    side.hidden = false;
    if (cal.view === 'day') { side.innerHTML = runSheetHTML(cal.anchor); return; }
    side.innerHTML = detailHTML(cal.sel ? findB(cal.sel) : null);
  }

  // ---------- run sheet actions ----------
  function runText(date) {
    const stops = runStops(date);
    return [`🩸 Home collections – ${fmt(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}`, `${stops.length} pickup${stops.length === 1 ? '' : 's'}`, '',
      ...stops.flatMap((b, i) => [`${i + 1}) ${slotLabel(b.slot)} · ${b.name} · +91 ${b.phone}`, `   Test: ${b.package_name || '-'}`, `   ${b.address}, ${b.city || ''} – ${b.pincode}`, `   Map: ${mapUrl(b)}`, b.notes ? `   Note: ${b.notes}` : null, ''].filter((x) => x !== null)),
      'Please write the vial no. against each patient and share it after collection.'].join('\n');
  }
  function runMap(date) {
    const stops = runStops(date).map((b) => [b.address, b.city, b.state, b.pincode].filter(Boolean).join(', '));
    if (!stops.length) return;
    const dest = stops[stops.length - 1], way = stops.slice(0, -1).slice(0, 9);
    window.open(`https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(dest)}${way.length ? '&waypoints=' + encodeURIComponent(way.join('|')) : ''}`, '_blank', 'noopener');
  }
  function runPrint(date) {
    const stops = runStops(date);
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to print'); return; }
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Run sheet ${date}</title><style>body{font-family:system-ui,sans-serif;margin:28px;color:#111}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}td,th{border:1px solid #bbb;padding:8px;text-align:left;vertical-align:top}th{background:#f2f2f2}</style>
<h1>Dr. Sarwan Diagnostic Labs – Home collections</h1><div>${esc(fmt(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${stops.length} pickups</div>
<table><tr><th>#</th><th>Time</th><th>Patient</th><th>Phone</th><th>Address</th><th>Payment</th><th>Vial no.</th></tr>
${stops.map((b, i) => `<tr><td>${i + 1}</td><td>${esc(slotLabel(b.slot))}</td><td>${esc(b.name)}<br><small>${esc(b.package_name || '')} · ${esc(b.id)}</small></td><td>+91 ${esc(b.phone)}</td><td>${esc(b.address)}, ${esc(b.city || '')} – ${esc(b.pincode)}${b.notes ? `<br><small>${esc(b.notes)}</small>` : ''}</td><td>${b.status === 'payment_submitted' ? 'To verify' : 'Paid'}</td><td style="min-width:110px"></td></tr>`).join('')}</table>`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  }

  async function viewShot(id) {
    try {
      const r = await fetch(`/api/admin/bookings/${id}/screenshot`, { headers: { 'x-session': KEY } });
      if (!r.ok) throw new Error('Screenshot not found');
      const u = URL.createObjectURL(await r.blob());
      const im = $('#shotImg'); if (im.dataset.u) URL.revokeObjectURL(im.dataset.u); im.src = u; im.dataset.u = u;
      const b = findB(id); $('#shotTitle').textContent = `Payment screenshot · ${b ? b.name : ''}`;
      $('#shotDlg').showModal();
    } catch (e) { toast(e.message); }
  }
  // take the job away from its centre (e.g. after a reschedule request) – the centre is told on WhatsApp
  async function cancelAtCentre(id) {
    const b = findB(id); if (!b) return;
    const c = centreOf(b);
    if (!confirm(`Cancel this job at ${c ? c.name : 'the centre'}?\n\nThe centre gets a cancellation message on WhatsApp and the booking waits for a new centre.`)) return;
    try {
      const r = await post(`/api/admin/bookings/${id}/cancel-centre`, {});
      await refreshAll();
      if (r.sent) toast('Job cancelled – the centre was told on WhatsApp');
      else if (r.manual && r.phone) openMsg({ b, kind: '', title: 'Job cancelled at the centre', sub: `Tell the centre · ${r.phone}`, text: r.text || '', phone: r.phone });
      else toast(r.queued ? "Job cancelled – couldn't send on WhatsApp, passed to the admin" : 'Job cancelled');
    } catch (e) { toast(e.message); }
  }
  // ---------- mutations ----------
  async function setStatus(id, st, opts = {}) {
    const b0 = findB(id);
    if (st === 'cancelled' && !confirm('Cancel this booking and free the slot?')) return false;
    if (st === 'not_converted') {
      const why = prompt(`Mark ${b0 ? b0.name : 'this booking'} as not converted?\n\nThey stay in the records (hidden from the lists – turn on "Show not converted" to see them).\nWhy didn't they book? (optional – e.g. price, no answer, booked elsewhere)`, '');
      if (why === null) return false;
      opts.reason = why.trim();
    }
    if (st === 'no_show' && !confirm(`Mark "Reached – patient not available"?\n\nA ${money(CFG.visitFee)} visit fee will be due before the patient can rebook.`)) return false;
    try {
      await post(`/api/admin/bookings/${id}/status`, opts.reason ? { status: st, reason: opts.reason } : { status: st });
      await refreshAll();
      const b = findB(id) || b0;
      const autoSend = isOp() || (WA && WA.auto);
      if (st === 'confirmed' && autoSend) toast(b.centre_id ? `Payment confirmed ✓ – the job goes to ${centreOf(b) ? centreOf(b).name : 'the centre'} on WhatsApp` : 'Payment confirmed ✓ – now assign a collection centre');
      else if (st === 'confirmed') { if (b.centre_id && centrePhone(b)) openMsg({ b, kind: 'center', title: 'Payment confirmed ✓', sub: `Send the job to the centre · ${centrePhone(b)}`, text: msgText(b, 'center'), phone: centrePhone(b) }); else toast('Payment confirmed ✓ – now assign a collection centre'); }
      else if (st === 'no_show') { sendWa(id, 'missed'); }
      else if (!opts.quiet) toast('Updated');
      else toast('Marked as not sent');
      return true;
    } catch (e) { toast(e.message); return false; }
  }
  async function block(date, slot, on) {
    if (!on && !confirm(`Unblock ${slotLabel(slot)} on ${fmt(date, { day: 'numeric', month: 'short' })}?`)) return;
    try { await post('/api/admin/block', { date, slot, block: on }); toast(on ? 'Slot blocked' : 'Slot unblocked'); await refreshAll(); }
    catch (e) { toast(e.message); }
  }

  // ---------- complete / edit a booking's details (website requests come with only name, phone and pincode) ----------
  let detCtx = null;
  function openDetails(id) {
    const b = findB(id); if (!b) return;
    detCtx = { id };
    $('#detSub').textContent = `${b.id} · ${fmtD(b.date)}, ${whenOf(b)} · +91 ${b.phone}`;
    $('#detName').value = b.name || ''; $('#detAddr').value = b.address || ''; $('#detPin').value = b.pincode || '';
    $('#detCity').value = b.city || ''; $('#detState').value = b.state || ''; $('#detDob').value = b.dob || ''; $('#detNotes').value = b.notes || '';
    $('#detErr').textContent = '';
    $('#detNote').hidden = !isReq(b);
    $$('dialog[open]').forEach((x) => x.close());
    $('#detDlg').showModal(); setTimeout(() => (needsAddr(b) ? $('#detAddr') : $('#detName')).focus(), 50);
  }
  $('#detPin').addEventListener('input', async () => {
    const pin = $('#detPin').value.replace(/\D/g, '').slice(0, 6); $('#detPin').value = pin;
    if (pin.length !== 6) return;
    try { const r = await api('/api/pincode/' + pin); if (r.found) { if (!$('#detCity').value) $('#detCity').value = r.city; if (!$('#detState').value) $('#detState').value = r.state; } } catch (e) {}
  });
  $('#detForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!detCtx) return;
    const body = { name: $('#detName').value.trim(), address: $('#detAddr').value.trim(), pincode: $('#detPin').value.trim(), city: $('#detCity').value.trim(),
      state: $('#detState').value.trim(), dob: $('#detDob').value, notes: $('#detNotes').value.trim() };
    try {
      await post(`/api/admin/bookings/${detCtx.id}/details`, body);
      $('#detDlg').close(); toast('Details saved ✓'); await refreshAll();
      const b = findB(detCtx.id);
      if (b && isReq(b)) openDetail(b.id);
    } catch (err) { $('#detErr').textContent = err.message; }
  });

  // ---------- sample collected (vial no.) ----------
  let vialCtx = null;
  // then = the step to carry on with once the sample is marked collected (when jumping ahead from the steps pop-up)
  const THEN_LBL = { received: 'send "Sample received"', upload: 'upload reports', send: 'send reports' };
  function openVial(id, edit, then) {
    const b = findB(id); if (!b) return;
    vialCtx = { id, edit, force: false, then: then || null };
    $('#vialTitle').textContent = edit ? (b.vial_no ? 'Edit vial number' : 'Add vial number') : 'Confirm vial at lab';
    $('#vialSub').textContent = `${b.name} · ${fmtD(b.date)}, ${slotLabel(b.slot)}`;
    const notes = [];
    if (!edit && then) notes.push(`The sample has to be marked collected first – then you'll ${THEN_LBL[then]}.`);
    if (!edit && b.status === 'payment_submitted') notes.push('This also marks the payment as verified.');
    if (!edit && b.vial_reported) notes.push('The centre has also sent a vial number. Type the number from the tube label – it is checked against the centre’s.');
    if (!edit && isOp()) notes.push('Once confirmed, only an admin can change it.');
    if (!edit) notes.push('Confirming tells the patient on WhatsApp that the lab has received the sample.');
    $('#vialNote').textContent = notes.join(' '); $('#vialNote').hidden = !notes.length;
    $('#vialSkip').hidden = true; // only offered (to admins) after trying to save with an empty vial no.
    $('#vialNo').value = edit ? b.vial_no || '' : ''; $('#vialErr').textContent = '';
    $('#vialSave').textContent = edit ? 'Save vial number' : then ? 'Save & continue' : 'Confirm vial at lab';
    $('#vialEg').textContent = (b.vial_no || 'AB1234') + '.pdf';
    $$('dialog[open]').forEach((x) => x.close());
    $('#vialDlg').showModal(); setTimeout(() => $('#vialNo').focus(), 50);
  }
  $('#vialNo').oninput = () => { if (vialCtx) vialCtx.force = false; $('#vialEg').textContent = (norm($('#vialNo').value) || 'AB1234') + '.pdf'; };
  async function saveVial(noVial) {
    const v = noVial ? '' : $('#vialNo').value.trim();
    if (!v && !noVial) {
      $('#vialErr').textContent = 'The vial number is empty. Enter it exactly as written on the tube.';
      if (!isOp() && !vialCtx.edit) $('#vialSkip').hidden = false;
      $('#vialNo').focus(); return;
    }
    const { id, edit, force, then } = vialCtx;
    const bk = findB(id);
    if (!edit && v && bk && bk.vial_reported && norm(v) !== norm(bk.vial_reported) &&
      !confirm(`${norm(v)} doesn't match the vial number the centre sent (${bk.vial_reported}).\n\nCheck the tube label. Press OK only if ${norm(v)} is correct.`)) { $('#vialNo').focus(); return; }
    $('#vialSave').disabled = $('#vialSkip').disabled = true;
    try {
      if (edit) await post(`/api/admin/bookings/${id}/vial`, { vial_no: v, force });
      else await post(`/api/admin/bookings/${id}/status`, { status: 'collected', vial_no: v, no_vial: noVial || undefined, force });
      $('#vialDlg').close();
      await refreshAll();
      const b = findB(id);
      if (edit || !b) toast('Vial number saved');
      else if (then) { toast(noVial ? 'Sample collected ✓ (add the vial no. later)' : 'Sample collected ✓'); runStep(id, then); }
      else { toast(noVial ? 'Sample collected ✓ – add the vial no. when you have it' : 'Sample collected ✓ – once the centre confirms, send "Sample received" to the patient'); openDetail(id); }
    } catch (err) {
      $('#vialErr').textContent = err.message + (err.code === 'dup_vial' ? ' Click save again to use it anyway.' : '');
      if (err.code === 'dup_vial') vialCtx.force = true;
    } finally { $('#vialSave').disabled = $('#vialSkip').disabled = false; }
  }
  $('#vialForm').onsubmit = (e) => { e.preventDefault(); saveVial(false); };
  $('#vialSkip').onclick = () => {
    if (!confirm('The vial number is empty.\n\nConfirm the sample WITHOUT a vial number? The patient is told the lab has the sample, and the booking shows "vial no. missing" until you add it.\n\nPress Cancel to go back and enter the vial number.')) return;
    saveVial(true);
  };

  // ---------- reports of one patient ----------
  async function uploadReport(id, file) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error(`${file.name} is not a PDF`);
    if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name} is larger than 10 MB`);
    const r = await fetch(`/api/admin/bookings/${id}/reports`, { method: 'POST', body: file, headers: { 'content-type': 'application/pdf', 'x-session': KEY, 'x-filename': encodeURIComponent(file.name) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    return j;
  }
  let repId = null, repPicked = null, repSm = null, repSmartOn = true;
  async function loadRepSmart(id) {
    try { repSm = await api(`/api/admin/smart/${id}`); } catch (e) { repSm = null; }
    if (repId === id) renderRepSmart();
    clearTimeout(loadRepSmart._t);
    if (repSm && ['queued', 'building', 'retry'].includes(repSm.status) && $('#repDlg').open) loadRepSmart._t = setTimeout(() => repId === id && loadRepSmart(id), 15000);
  }
  function renderRepSmart() {
    const s = repSm, el = $('#repSmart');
    if (!s || ['no_reports', 'off'].includes(s.status)) { el.innerHTML = ''; return; }
    const ready = s.status === 'ready' && s.up_to_date;
    const t = ready ? `<b>✨ Smart report ready</b> · ${s.data.counts.total} results, ${s.data.counts.flagged} outside the range${s.released_at ? ' · <span class="m-ok">patient can see it</span>' : ''}`
      : s.status === 'ready' ? '<b>✨ Smart report</b> · being updated with the newest report…'
      : ['queued', 'building', 'retry'].includes(s.status) ? '<b>✨ Smart report being made…</b> <span class="meta">(about a minute)</span>'
      : s.status === 'failed' ? `<b>✨ Smart report couldn't be made</b> <span class="meta">${esc(s.error || '')}</span>` : '<b>✨ No smart report yet</b>';
    el.innerHTML = `<div class="sm-box"><span class="sm-t">${t}</span>
${ready ? `<button type="button" class="btn ghost sm" data-act="sm-view" data-id="${esc(repId)}">Preview</button>` : ''}
${!['queued', 'building'].includes(s.status) ? `<button type="button" class="btn ghost sm" data-act="sm-build" data-id="${esc(repId)}">${s.status === 'none' ? 'Make smart report' : 'Make again'}</button>` : ''}
${ready && s.released_at ? `<button type="button" class="btn ghost sm" data-act="sm-hide" data-id="${esc(repId)}">Hide from patient</button>` : ''}
${ready ? `<label><input type="checkbox" id="repSmartOn" ${repSmartOn ? 'checked' : ''}> Send the smart report too</label>` : ''}</div>`;
  }
  $('#repSmart').addEventListener('change', (e) => { if (e.target.id === 'repSmartOn') repSmartOn = e.target.checked; });
  const repWithSmart = () => !!(repSm && repSm.status === 'ready' && repSm.up_to_date && repSmartOn);
  function openReports(id) {
    repId = id; repPicked = null; repSm = null; repSmartOn = true; $('#repErr').textContent = ''; $('#repSmart').innerHTML = '';
    renderRepDlg(); loadRepSmart(id);
    $$('dialog[open]').forEach((x) => x !== $('#repDlg') && x.close());
    if (!$('#repDlg').open) $('#repDlg').showModal();
  }
  function renderRepDlg() {
    const b = findB(repId); if (!b) return;
    const reps = reportsOf(b), can = AFTER_COLLECT.includes(b.status);
    if (!repPicked) repPicked = new Set(reps.filter((r) => !r.sent_at).map((r) => r.id));
    $('#repTitle').textContent = `Reports · ${b.name}`;
    $('#repSub').textContent = `${testNames(b)}${b.vial_no ? ' · vial ' + b.vial_no : ' · ⚠ vial no. missing'} · +91 ${b.phone}`;
    $('#repList').innerHTML = reps.length ? `<ul class="rp-l">${reps.map((r) => `<li class="rp">
<label><input type="checkbox" data-rp="${r.id}" ${repPicked.has(r.id) ? 'checked' : ''}><span><b>📄 ${esc(r.name)}</b><small>${kb(r.size)} · uploaded ${when(r.created_at)}${r.sent_at ? ` · <span class="m-ok">sent ${when(r.sent_at)}</span>` : ' · not sent yet'}</small></span></label>
<span class="rp-a"><button type="button" class="btn ghost sm" data-act="rp-view" data-rid="${r.id}">View</button><button type="button" class="btn warn sm" data-act="rp-del" data-rid="${r.id}" aria-label="Delete ${esc(r.name)}">Delete</button></span></li>`).join('')}</ul>` : '<p class="meta" style="margin:0 0 10px">No reports uploaded yet.</p>';
    $('#repDrop').hidden = !can; $('#repLocked').hidden = can;
    const n = repPicked.size;
    $('#repSend').disabled = !n;
    $('#repSend').textContent = n ? `Send ${n} report${n === 1 ? '' : 's'} on WhatsApp` : 'Tick the reports to send';
    $('#repDone').hidden = b.status !== 'report_ready';
    if (b.rev_n) $('#repList').insertAdjacentHTML('afterbegin', `<p class="note" style="margin:0 0 10px">⏳ ${b.rev_n} report${b.rev_n === 1 ? '' : 's'} from the centre ${b.rev_n === 1 ? 'is' : 'are'} waiting for approval in <b>Operations → Reports to approve</b>. ${b.rev_n === 1 ? 'It shows' : 'They show'} here once approved.</p>`);
  }
  $('#repList').addEventListener('change', (e) => { const id = Number(e.target.dataset.rp); if (!id) return; e.target.checked ? repPicked.add(id) : repPicked.delete(id); renderRepDlg(); });
  async function addRepFiles(files) {
    const list = Array.from(files); if (!list.length) return;
    $('#repErr').textContent = ''; let ok = 0;
    for (const [i, f] of list.entries()) {
      $('#repErr').innerHTML = `<span class="meta">Uploading ${i + 1} of ${list.length}: ${esc(f.name)}…</span>`;
      try { const r = await uploadReport(repId, f); ok++; repPicked && repPicked.add(r.id); }
      catch (e) { $('#repErr').textContent = e.message; await new Promise((r) => setTimeout(r, 1200)); }
    }
    await refreshAll(); renderRepDlg(); if (ok) setTimeout(() => repId && loadRepSmart(repId), 1500);
    if (ok) { $('#repErr').innerHTML = `<span class="m-ok">${ok} report${ok === 1 ? '' : 's'} uploaded ✓</span>`; }
  }
  $('#repFiles').onchange = () => { const f = $('#repFiles').files; addRepFiles(f).finally(() => ($('#repFiles').value = '')); };
  const drop = $('#repDrop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addRepFiles(e.dataTransfer.files); });
  $('#repSend').onclick = async () => {
    const b = findB(repId); if (!b) return;
    const files = reportsOf(b).filter((r) => repPicked.has(r.id)); if (!files.length) return;
    if (isOp() || (WA && WA.auto)) { // the patient gets a "reports ready" message and receives the PDFs after a date-of-birth check
      $('#repSend').disabled = true;
      try {
        const r = await post(`/api/admin/bookings/${b.id}/send`, { kind: 'report', reportIds: files.map((f) => f.id), smart: repWithSmart() });
        if (r.sent) { $('#repDlg').close(); toast('Patient told on WhatsApp ✓ They get the PDFs after a date-of-birth check.'); await refreshAll(); return; }
        if (isOp()) { $('#repDlg').close(); toast("Couldn't send on WhatsApp – passed to the admin"); await refreshAll(); return; }
        toast(`Couldn't send automatically (${r.error || 'API not available'}) – sending by hand`);
      } catch (e) { toast(e.message); return; } finally { $('#repSend').disabled = false; }
    }
    openWhatsApp(b.phone, msgText(b, 'report', null, files));
    $('#repDlg').close();
    logSent(b, 'report', { reportIds: files.map((f) => f.id), smart: repWithSmart() });
  };
  $('#repDone').onclick = () => { const id = repId; $('#repDlg').close(); setStatus(id, 'completed'); };
  async function smartAct(id, action) {
    try {
      await post(`/api/admin/smart/${id}`, { action });
      toast(action === 'build' ? 'Making the smart report – it takes about a minute' : 'Hidden from the patient');
      if (repId === id && $('#repDlg').open) loadRepSmart(id);
      loadReview().catch(() => {});
    } catch (e) { toast(e.message); }
  }
  async function previewSmart(id) {
    const w = window.open('', '_blank');
    try {
      const s = await api(`/api/admin/smart/${id}`);
      if (!s.data) throw new Error('The smart report is not ready yet');
      const b = findB(id);
      const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Smart report preview · ${DSLSmart.esc(s.data.patient.name)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800&family=Figtree:wght@400;500;600;700&display=swap">
<style>body{margin:0;background:#f4f7fa}main{max-width:720px;margin:0 auto;padding:16px 16px 40px}${DSLSmart.css}</style></head><body><main>
${DSLSmart.html(s.data, { banner: `Preview · ${b ? b.name + ' · ' : ''}${id} · the patient sees this after you send it${s.released_at ? ' (already sent)' : ''}`, pdfAttr: 'data-none', doctorHref: '#' })}
</main></body></html>`;
      if (!w) throw new Error('Allow pop-ups to see the preview');
      w.document.open(); w.document.write(doc); w.document.close();
    } catch (e) { if (w) w.close(); toast(e.message); }
  }
  async function viewReportFile(rid) {
    const w = window.open('', '_blank');
    try {
      const r = await fetch(`/api/admin/reports/${rid}`, { headers: { 'x-session': KEY } });
      if (!r.ok) throw new Error('Report not found');
      const u = URL.createObjectURL(await r.blob());
      if (w) w.location = u; else window.open(u, '_blank');
    } catch (e) { if (w) w.close(); toast(e.message); }
  }
  async function deleteReportFile(rid) {
    const b = findB(repId), f = b && reportsOf(b).find((r) => r.id === rid);
    if (!confirm(`Delete "${f ? f.name : 'this report'}"? It will be removed from our records.`)) return;
    try { await api(`/api/admin/reports/${rid}`, { method: 'DELETE' }); repPicked && repPicked.delete(rid); await refreshAll(); renderRepDlg(); toast('Report deleted'); }
    catch (e) { $('#repErr').textContent = e.message; }
  }

  // ---------- tests / packages ----------
  async function loadPkgs() {
    const r = await api('/api/admin/packages');
    PKGS = r.packages;
    renderPkgs();
  }
  // the tests in a package, one per line, for the hover list ("FSH, LH, PRL" → three lines; long free text stays as written)
  function testList(t) {
    const s = String(t || '').trim();
    if (!s) return [];
    const parts = s.split(/\s*(?:\n|,|•|;)\s*/).map((x) => x.trim()).filter(Boolean);
    return parts.length > 1 ? parts : [s];
  }
  function testsTip(p) {
    const linked = p.linked || [];
    if (!linked.length && !testList(p.tests).length) return `<button type="button" class="prep-i none tests-i" data-pt="${p.id}" aria-label="No tests yet – add them">⚠</button>`;
    // count: linked tests; else "85 tests: …" at the start, the sum of "(N Tests)" groups, or one per listed test
    const txt = String(p.tests || ''), lead = /^\s*(\d+)\s*tests?\b/i.exec(txt), l = testList(txt);
    const groups = [...txt.matchAll(/\((\d+)\s*tests?\)/gi)].reduce((a, m) => a + Number(m[1]), 0);
    const n = linked.length || (lead ? lead[1] : groups || (l.length > 1 ? l.length : ''));
    return `<button type="button" class="prep-i tests-i${linked.length ? ' linked' : ''}" data-pt="${p.id}" aria-label="Tests in ${esc(p.name)} – add or remove">🧪${n ? `<small>${n}</small>` : ''}</button>`;
  }
  function renderPkgs() {
    const q = ($('#pkgSearch').value || '').trim().toLowerCase();
    const rows = PKGS.filter((p) => !q || (p.name + ' ' + (p.tests || '')).toLowerCase().includes(q));
    $('#pkgBody').innerHTML = rows.length ? rows.map((p) => `<tr class="${p.active ? '' : 'off'}">
<td><b>${esc(p.name)}</b></td>
<td style="text-align:center">${testsTip(p)}</td>
<td style="text-align:center">${p.prep
  ? `<button type="button" class="prep-i" data-tip="${esc(p.prep)}" data-tip-title="Before the test" data-act="pkg-edit" data-pid="${p.id}" aria-label="Before the test: ${esc(p.prep).replace(/\n/g, ' ')}">📋</button>`
  : `<button type="button" class="prep-i none" data-tip="No “before the test” instructions yet. Click to add them." data-act="pkg-edit" data-pid="${p.id}" aria-label="No before-the-test instructions – add them">⚠</button>`}</td>
<td class="num">${p.mrp ? money(p.mrp) : '—'}</td>
<td class="num"><b>${money(p.price)}</b></td>
<td class="num">${p.margin != null ? money(p.margin) : '—'}</td>
<td class="num">${p.bookings || 0}</td>
<td>${p.is_default ? '<span class="badge web">Website test</span>' : ''}<span class="badge ${p.active ? 'on' : 'off'}">${p.active ? 'Active' : 'Hidden'}</span></td>
<td class="pg-cell">${p.page_live && p.active ? `<a class="pg-live" href="/package/${esc(p.slug)}" target="_blank" rel="noopener" title="Open the live page">● Live page</a>` : p.has_page ? '<span class="pg-draft">Draft page</span>' : '<span class="pg-none">No page yet</span>'}<a class="pg-edit" href="#page/${p.id}">Edit page →</a></td>
<td><button type="button" class="btn ghost sm" data-act="pkg-edit" data-pid="${p.id}">Edit</button></td></tr>`).join('')
      : '<tr><td colspan="10" class="meta" style="padding:18px">No tests match.</td></tr>';
    $('#pkgCount').textContent = `${PKGS.filter((p) => p.active).length} active · ${PKGS.filter((p) => !p.active).length} hidden`;
  }
  $('#pkgSearch').oninput = renderPkgs;

  // ================= TESTS (single lab tests; packages link to them) =================
  let LT = null;
  async function loadLabTests(quiet) {
    LT = await api('/api/admin/labtests');
    const sel = $('#ltCat'), cur = sel.value;
    sel.innerHTML = '<option value="">All categories</option>' + LT.cats.map((c) => `<option>${esc(c)}</option>`).join('');
    sel.value = cur;
    if (!quiet) renderLabTests();
    return LT;
  }
  const ltPkgsOf = (tid) => LT.links.filter((l) => l.test_id === tid).map((l) => LT.packages.find((p) => p.id === l.package_id)).filter(Boolean);
  function renderLabTests() {
    if (!LT) return;
    const q = ($('#ltSearch').value || '').trim().toLowerCase(), cat = $('#ltCat').value;
    const rows = LT.tests.filter((t) => (!cat || t.category === cat) && (!q || [t.name, t.code, t.also_called, t.purpose].join(' ').toLowerCase().includes(q)));
    $('#ltBody').innerHTML = rows.length ? rows.map((t) => {
      const pk = ltPkgsOf(t.id);
      return `<tr class="${t.active ? '' : 'off'} lt-row" data-tid="${t.id}"><td class="lt-n"><b>${esc(t.name)}</b>${t.purpose
        ? ` <button type="button" class="lt-i" data-tip="${esc(t.purpose)}" data-tip-title="What it's for" aria-label="What it's for: ${esc(t.purpose)}">i</button>`
        : ` <button type="button" class="lt-i none" data-tip="Not written yet – open the test to add it" aria-label="What it's for: not written yet">i</button>`}</td>
<td>${esc(t.category || '—')}</td><td>${esc(t.sample || '—')}</td>
<td>${pk.length ? pk.map((p) => `<span class="lt-chip">${esc(p.name)}</span>`).join('') : '<span class="meta">Not in a package</span>'}</td>
<td class="num">${t.price != null ? money(t.price) : '<span class="meta">—</span>'}</td><td class="num">${t.margin != null ? money(t.margin) : '<span class="meta">—</span>'}</td>
<td><span class="badge ${t.active ? 'on' : 'off'}">${t.active ? 'Active' : 'Hidden'}</span></td>
<td><button type="button" class="btn ghost sm" data-act="lt-edit" data-tid="${t.id}">Edit</button></td></tr>`;
    }).join('') : `<tr><td colspan="8" class="meta" style="padding:18px">${LT.tests.length ? 'No tests match.' : 'No tests yet. Press <b>✨ Build from packages with AI</b> to list every test from your packages, explain each one and link them – or add tests by hand.'}</td></tr>`;
    $('#ltCount').textContent = `${LT.tests.length} tests · ${new Set(LT.links.map((l) => l.package_id)).size} of ${LT.packages.length} packages linked`;
  }
  $('#ltSearch').oninput = renderLabTests;
  $('#ltBody').addEventListener('click', (e) => { const tr = e.target.closest('tr.lt-row'); if (tr && !e.target.closest('button:not(.lt-i),a')) openLabTest(Number(tr.dataset.tid)); });
  $('#ltCat').onchange = renderLabTests;

  let ltEditing = null;
  function openLabTest(id, preset) {
    const t = id ? LT.tests.find((x) => x.id === id) : null;
    ltEditing = t ? t.id : null;
    $('#ltTitle').textContent = t ? `Edit ${t.name}` : 'Add test';
    $('#ltName').value = t ? t.name : (preset || ''); $('#ltCode').value = t ? t.code || '' : '';
    $('#ltCatSel').innerHTML = '<option value="">—</option>' + LT.cats.map((c) => `<option>${esc(c)}</option>`).join('');
    $('#ltCatSel').value = t ? t.category || '' : '';
    $('#ltSample').value = t ? t.sample || '' : 'Blood'; $('#ltAlso').value = t ? t.also_called || '' : '';
    $('#ltPurpose').value = t ? t.purpose || '' : '';
    $('#ltPrice').value = t && t.price != null ? t.price : ''; $('#ltMargin').value = t && t.margin != null ? t.margin : '';
    $('#ltActive').checked = t ? !!t.active : true;
    const mine = t ? ltPkgsOf(t.id).map((p) => p.id) : [];
    $('#ltPkgs').innerHTML = LT.packages.map((p) => `<label><input type="checkbox" value="${p.id}"${mine.includes(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('');
    $('#ltAi').hidden = !LT.ai; $('#ltDel').hidden = !t; $('#ltErr').textContent = '';
    $('#ltDlg').showModal();
  }
  $('#ltForm').onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: $('#ltName').value, code: $('#ltCode').value, category: $('#ltCatSel').value, sample: $('#ltSample').value, also_called: $('#ltAlso').value,
      purpose: $('#ltPurpose').value, price: $('#ltPrice').value, margin: $('#ltMargin').value, active: $('#ltActive').checked,
      package_ids: [...$('#ltPkgs').querySelectorAll('input:checked')].map((x) => Number(x.value)) };
    $('#ltSave').disabled = true;
    try { await post(ltEditing ? `/api/admin/labtests/${ltEditing}` : '/api/admin/labtests', body); $('#ltDlg').close(); toast('Test saved'); await loadLabTests(); if (PKGS.length) loadPkgs().catch(() => {}); }
    catch (err) { $('#ltErr').textContent = err.message; }
    finally { $('#ltSave').disabled = false; }
  };
  $('#ltDel').onclick = async () => {
    const t = LT.tests.find((x) => x.id === ltEditing); if (!t) return;
    const pk = ltPkgsOf(t.id);
    if (!confirm(`Delete ${t.name}?${pk.length ? `\n\nIt is taken out of ${pk.length} package(s): ${pk.map((p) => p.name).join(', ')}.` : ''}`)) return;
    try { await api(`/api/admin/labtests/${t.id}`, { method: 'DELETE' }); $('#ltDlg').close(); toast('Test deleted'); await loadLabTests(); if (PKGS.length) loadPkgs().catch(() => {}); }
    catch (err) { $('#ltErr').textContent = err.message; }
  };
  $('#ltAi').onclick = async () => {
    const b = $('#ltAi'), name = $('#ltName').value.trim();
    if (name.length < 2) { $('#ltErr').textContent = 'Type the test name first.'; $('#ltName').focus(); return; }
    if ($('#ltPurpose').value.trim() && !confirm('Replace what is written in “What it’s for”?')) return;
    b.disabled = true; b.textContent = 'Getting…'; $('#ltErr').textContent = '';
    try {
      const r = await post('/api/admin/labtests/ai', { name, code: $('#ltCode').value });
      if (r.purpose) $('#ltPurpose').value = r.purpose;
      // fill the other fields only where they are still empty
      if (r.code && !$('#ltCode').value.trim()) $('#ltCode').value = r.code;
      if (r.category && !$('#ltCatSel').value) $('#ltCatSel').value = r.category;
      if (r.sample && (!$('#ltSample').value.trim() || (!ltEditing && $('#ltSample').value === 'Blood'))) $('#ltSample').value = r.sample;
    } catch (err) { $('#ltErr').textContent = err.message; }
    finally { b.disabled = false; b.textContent = '✨ Get with AI'; }
  };
  // ---------- hover form on Packages → 🧪: the package's tests, add / remove ----------
  const pop = $('#ptPop');
  let popPid = null, popPinned = false, popTimer = null;
  const popPkg = () => PKGS.find((x) => x.id === popPid);
  function placePop(anchor) {
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let left = r.right + 10, top = Math.max(8, Math.min(window.innerHeight - h - 8, r.top - 20));
    if (left + w > window.innerWidth - 8) left = Math.max(8, r.left - w - 10);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  async function openPop(pid, anchor, pin) {
    clearTimeout(popTimer);
    if (popPid === pid && !pop.hidden) { if (pin) popPinned = true; return; }
    popPid = pid; popPinned = !!pin;
    if (!LT) { pop.innerHTML = '<div class="pt-h"><b>Loading…</b></div>'; pop.hidden = false; placePop(anchor); try { await loadLabTests(true); } catch (e) { toast(e.message); } }
    renderPop(); pop.hidden = false; placePop(anchor);
  }
  function closePop() { pop.hidden = true; popPid = null; popPinned = false; }
  function renderPop(keepQuery) {
    const p = popPkg(); if (!p) return closePop();
    const ids = (p.linked || []).map((x) => x.id);
    const rows = ids.map((id) => LT.tests.find((t) => t.id === id)).filter(Boolean);
    const q = keepQuery || '';
    pop.innerHTML = `<div class="pt-h"><div><b>${esc(p.name)}</b><div class="meta">${rows.length ? `${rows.length} test${rows.length === 1 ? '' : 's'} linked` : 'No tests linked yet'}</div></div><button type="button" class="pt-x" data-pop="close" aria-label="Close">×</button></div>
<div class="pt-l">${rows.length ? rows.map((t) => `<div class="pt-r"><div class="pt-t"><b>${esc(t.name)}</b>${t.purpose ? `<small>${esc(t.purpose)}</small>` : ''}</div><button type="button" class="pt-rm" data-pop="rm" data-tid="${t.id}" aria-label="Remove ${esc(t.name)}" title="Remove from this package">×</button></div>`).join('')
  : `<p class="meta" style="margin:8px 6px">${p.tests ? `Written in the package: <i>${esc(String(p.tests).slice(0, 400))}</i>` : 'Add the tests below.'}</p>`}</div>
<div class="pt-add"><input class="inp" id="ptQ" placeholder="Add a test – type to search…" autocomplete="off" value="${esc(q)}"><div class="pt-sug" id="ptSug" hidden></div></div>
<div class="pt-f"><span class="meta" id="ptMsg"></span></div>`;
    if (q) { const i = $('#ptQ'); i.focus(); i.setSelectionRange(q.length, q.length); suggest(); }
  }
  function suggest() {
    const p = popPkg(), q = $('#ptQ').value.trim().toLowerCase(), box = $('#ptSug');
    if (!q) { box.hidden = true; return; }
    const have = new Set((p.linked || []).map((x) => x.id));
    const hits = LT.tests.filter((t) => !have.has(t.id) && [t.name, t.code, t.also_called].join(' ').toLowerCase().includes(q)).slice(0, 12);
    const exact = LT.tests.some((t) => t.name.toLowerCase() === q);
    box.innerHTML = hits.map((t) => `<button type="button" data-pop="add" data-tid="${t.id}">${esc(t.name)}${t.code ? ` <span class="meta">${esc(t.code)}</span>` : ''}</button>`).join('')
      + (exact ? '' : `<button type="button" data-pop="new"><b>+ Create “${esc($('#ptQ').value.trim())}”</b> <span class="meta">as a new test</span></button>`);
    box.hidden = false;
  }
  async function savePop(ids, msg, summary) {
    const p = popPkg(); if (!p) return;
    $('#ptMsg').textContent = 'Saving…';
    await post(`/api/admin/labtests/package/${p.id}`, { test_ids: ids, summary: true }); // "Tests included" always follows the linked tests
    await Promise.all([loadPkgs(), loadLabTests(true)]);
    if (!pop.hidden) { renderPop(); $('#ptMsg').textContent = msg; }
  }
  pop.addEventListener('mouseenter', () => clearTimeout(popTimer));
  pop.addEventListener('mouseleave', () => { if (!popPinned) popTimer = setTimeout(closePop, 350); });
  pop.addEventListener('focusin', () => { popPinned = true; });
  pop.addEventListener('input', (e) => { if (e.target.id === 'ptQ') { popPinned = true; suggest(); } });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closePop();
    if (e.key === 'Enter' && e.target.id === 'ptQ') { e.preventDefault(); const b = $('#ptSug button'); if (b) b.click(); }
  });
  pop.addEventListener('click', async (e) => {
    popPinned = true;
    const b = e.target.closest('[data-pop]'); if (!b) return;
    const p = popPkg(), ids = (p.linked || []).map((x) => x.id), act = b.dataset.pop;
    try {
      if (act === 'close') closePop();
      else if (act === 'rm') await savePop(ids.filter((x) => x !== Number(b.dataset.tid)), 'Removed ✓');
      else if (act === 'add') await savePop([...ids, Number(b.dataset.tid)], 'Added ✓');
      else if (act === 'new') {
        const name = $('#ptQ').value.trim();
        const r = await post('/api/admin/labtests', { name, sample: 'Blood' });
        await savePop([...ids, r.id], 'New test added ✓ – describe it in the Tests tab');
      }
    } catch (err) { if ($('#ptMsg')) $('#ptMsg').textContent = err.message; else toast(err.message); }
  });
  document.addEventListener('mouseover', (e) => {
    const b = e.target.closest && e.target.closest('.tests-i[data-pt]');
    if (b) { clearTimeout(popTimer); const pid = Number(b.dataset.pt); popTimer = setTimeout(() => openPop(pid, b, false), 220); }
  });
  document.addEventListener('mouseout', (e) => {
    const b = e.target.closest && e.target.closest('.tests-i[data-pt]');
    if (b && !b.contains(e.relatedTarget) && !pop.contains(e.relatedTarget) && !popPinned) { clearTimeout(popTimer); popTimer = setTimeout(closePop, 350); }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.tests-i[data-pt]');
    if (b) { e.stopPropagation(); openPop(Number(b.dataset.pt), b, true); return; }
    if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('dialog')) closePop();
  }, true);
  window.addEventListener('scroll', () => { if (!pop.hidden && !popPinned) closePop(); }, { passive: true });

  let pkgEditing = null;
  // tests picked for the package (ids from Admin → Tests)
  let pkPick = [];
  function renderPkPick() {
    const byId = (id) => (LT ? LT.tests.find((t) => t.id === id) : null);
    $('#pTestChips').innerHTML = pkPick.length ? pkPick.map((id) => { const t = byId(id); return t ? `<span class="pk-chip">${esc(t.name)}<button type="button" data-pk-rm="${id}" aria-label="Remove ${esc(t.name)}">×</button></span>` : ''; }).join('')
      : '<span class="meta">No tests picked yet.</span>';
    $('#pTestNote').textContent = pkPick.length ? `${pkPick.length} test${pkPick.length === 1 ? '' : 's'} · patients see these names as “Tests included”` : '';
  }
  function pkSuggest() {
    const q = $('#pTestQ').value.trim().toLowerCase(), box = $('#pTestSug');
    if (!q || !LT) { box.hidden = true; return; }
    const hits = LT.tests.filter((t) => !pkPick.includes(t.id) && [t.name, t.code, t.also_called].join(' ').toLowerCase().includes(q)).slice(0, 12);
    const exact = LT.tests.some((t) => t.name.toLowerCase() === q);
    box.innerHTML = hits.map((t) => `<button type="button" data-pk-add="${t.id}">${esc(t.name)}${t.code ? ` <span class="meta">${esc(t.code)}</span>` : ''}</button>`).join('')
      + (exact ? '' : `<button type="button" data-pk-new="1"><b>+ Create “${esc($('#pTestQ').value.trim())}”</b> <span class="meta">as a new test</span></button>`);
    box.hidden = false;
  }
  $('#pTestQ').addEventListener('input', pkSuggest);
  $('#pTestQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = $('#pTestSug button'); if (b && !$('#pTestSug').hidden) b.click(); } if (e.key === 'Escape') { $('#pTestSug').hidden = true; e.stopPropagation(); } });
  $('#pkgDlg').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-pk-rm]'), add = e.target.closest('[data-pk-add]'), nw = e.target.closest('[data-pk-new]');
    if (rm) { pkPick = pkPick.filter((x) => x !== Number(rm.dataset.pkRm)); renderPkPick(); }
    else if (add) { pkPick.push(Number(add.dataset.pkAdd)); $('#pTestQ').value = ''; $('#pTestSug').hidden = true; renderPkPick(); $('#pTestQ').focus(); }
    else if (nw) {
      const name = $('#pTestQ').value.trim(); nw.disabled = true;
      try { const r = await post('/api/admin/labtests', { name, sample: 'Blood' }); await loadLabTests(true); pkPick.push(r.id); $('#pTestQ').value = ''; $('#pTestSug').hidden = true; renderPkPick(); toast('New test added – describe it in the Tests tab'); }
      catch (err) { $('#pkgErr').textContent = err.message; }
    } else if (!e.target.closest('.pk-pick')) $('#pTestSug').hidden = true;
  });
  async function openPkg(id) {
    const p = id ? PKGS.find((x) => x.id === id) : null;
    pkgEditing = p ? p.id : null;
    $('#pkgForm').reset(); $('#pkgErr').textContent = '';
    $('#pkgTitle').textContent = p ? `Edit ${p.name}` : 'Add package';
    $('#pName').value = p ? p.name : '';
    $('#pPrice').value = p ? p.price : ''; $('#pMrp').value = p && p.mrp != null ? p.mrp : '';
    $('#pMargin').value = p && p.margin != null ? p.margin : ''; $('#pTarget').value = p ? p.target || '' : '';
    $('#pCardH').value = p ? p.card_headline || '' : ''; $('#pCardT').value = p ? p.card_text || '' : ''; $('#pCardP').value = p ? p.card_points || '' : ''; $('#pCardIns').value = '';
    $('#pPrep').value = p ? p.prep || '' : '• Our phlebotomist will call you before arriving';
    $('#pActive').checked = p ? !!p.active : true; $('#pDefault').checked = p ? !!p.is_default : false;
    $('#pkgDel').hidden = !p;
    pkPick = p ? (p.linked || []).map((x) => x.id) : []; $('#pTestSug').hidden = true;
    $('#pTestChips').innerHTML = '<span class="meta">Loading tests…</span>';
    $$('dialog[open]').forEach((d) => d.close());
    $('#pkgDlg').showModal(); setTimeout(() => $('#pName').focus(), 50);
    try { if (!LT) await loadLabTests(true); } catch (err) { $('#pkgErr').textContent = err.message; }
    renderPkPick();
    if (p && !pkPick.length && p.tests) $('#pTestNote').textContent = `Written before: “${String(p.tests).slice(0, 200)}” – pick the matching tests.`;
  }
  $('#pkgForm').onsubmit = async (e) => {
    e.preventDefault(); $('#pkgErr').textContent = '';
    if (!pkPick.length && !confirm('No tests picked for this package. Save it anyway?')) return;
    const body = { name: $('#pName').value, test_ids: pkPick, price: $('#pPrice').value, mrp: $('#pMrp').value, margin: $('#pMargin').value, target: $('#pTarget').value, card_headline: $('#pCardH').value, card_text: $('#pCardT').value, card_points: $('#pCardP').value, prep: $('#pPrep').value, active: $('#pActive').checked, is_default: $('#pDefault').checked };
    $('#pkgSave').disabled = true;
    try {
      await post(pkgEditing ? `/api/admin/packages/${pkgEditing}` : '/api/admin/packages', body);
      $('#pkgDlg').close(); toast(pkgEditing ? 'Package updated' : 'Package added');
      await loadPkgs(); if (LT) loadLabTests(true).catch(() => {});
    } catch (err) { $('#pkgErr').textContent = err.message; }
    finally { $('#pkgSave').disabled = false; }
  };
  $('#pCardAi').onclick = async () => {
    const btn = $('#pCardAi'); $('#pkgErr').textContent = '';
    if (($('#pCardH').value || $('#pCardT').value) && !confirm('Replace the headline, sub-text and questions with a new AI draft?')) return;
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Writing…';
    try {
      const r = await post('/api/admin/packages/card-ai', { name: $('#pName').value, target: $('#pTarget').value, test_ids: pkPick, instructions: $('#pCardIns').value });
      $('#pCardH').value = r.card_headline || ''; $('#pCardT').value = r.card_text || ''; $('#pCardP').value = r.card_points || '';
      toast('Draft written – check it, then Save package');
    } catch (err) { $('#pkgErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = '✨ Write with AI'; }
  };
  $('#pkgDel').onclick = async () => {
    const p = PKGS.find((x) => x.id === pkgEditing); if (!p) return;
    if (!confirm(`Delete "${p.name}"? This can't be undone.`)) return;
    try { await api(`/api/admin/packages/${p.id}`, { method: 'DELETE' }); $('#pkgDlg').close(); toast('Package deleted'); await loadPkgs(); }
    catch (err) { $('#pkgErr').textContent = err.message; }
  };

  // ---------- online payments (Instamojo) ----------
  let PAYS = null;
  const PAY_ST = {
    success: ['Paid', '#17694a', '#dff3ea'], failed: ['Failed', '#a33a1f', '#ffe3d9'], abandoned: ['Not completed', '#8a5a00', '#fff4d6'], created: ['On payment page', '#2a4a8a', '#e6ecfb'],
  };
  async function loadPays(quiet) {
    PAYS = await api('/api/admin/payments?days=' + ($('#payDays').value || 30));
    const since = Date.now() - 2 * 86400000;
    const n = PAYS.payments.filter((x) => ['failed', 'abandoned'].includes(x.status) && !x.paid_later && Date.parse(x.created_at) > since).length;
    $('#payN').textContent = n; $('#payN').hidden = !n;
    if (!quiet || tab === 'payments') renderPays();
  }
  function renderPays() {
    if (!PAYS) return;
    const g = PAYS.gateway;
    $('#payGw').innerHTML = g.on
      ? `<div class="gw ok"><b>Instamojo is on${g.test ? ' – TEST mode (sandbox, no real money)' : ''}.</b> Patients pay online when they book on the website. ${g.salt ? '' : '<br><span style="color:#a33a1f">Add the secret <code>INSTAMOJO_SALT</code> (Private salt) so webhook calls can be checked.</span>'}
<div class="meta" style="margin-top:6px">Webhook (Instamojo is told this automatically for each payment): <code>${esc(g.webhook)}</code></div></div>`
      : `<div class="gw off"><b>Online payment is off</b> – the website still uses the UPI QR + screenshot. To turn Instamojo on, add these <b>Secrets</b> in Cloudflare → Workers &amp; Pages → drsarwantests → Settings → Variables and Secrets:
<ul style="margin:8px 0 0;padding-left:18px"><li><code>INSTAMOJO_API_KEY</code> – Instamojo dashboard → API &amp; Plugins → “Private API Key”</li><li><code>INSTAMOJO_AUTH_TOKEN</code> – “Private Auth Token” on the same page</li><li><code>INSTAMOJO_SALT</code> – “Private Salt” on the same page</li><li>(Or, if Instamojo gave you OAuth app keys: <code>INSTAMOJO_CLIENT_ID</code> and <code>INSTAMOJO_CLIENT_SECRET</code> instead of the first two)</li><li>Optional: a plain variable <code>INSTAMOJO_ENV</code> = <code>test</code> to try the sandbox first</li></ul></div>`;
    const f = $('#payFilter').value, list = PAYS.payments.filter((x) => f === 'all' || (f === 'problem' ? ['failed', 'abandoned'].includes(x.status) : x.status === f));
    const c = (st) => PAYS.payments.filter((x) => x.status === st).length;
    const paidAmt = PAYS.payments.filter((x) => x.status === 'success').reduce((a, x) => a + (x.amount || 0), 0);
    $('#payStats').innerHTML = `<div class="stat"><span class="meta">Paid online</span><b>${c('success')}</b><span class="meta">${money(paidAmt)}</span></div>
<div class="stat"><span class="meta">Failed</span><b style="color:#a33a1f">${c('failed')}</b></div>
<div class="stat"><span class="meta">Not completed</span><b style="color:#8a5a00">${c('abandoned')}</b></div>
<div class="stat"><span class="meta">On payment page now</span><b>${c('created')}</b></div>`;
    $('#payBody').innerHTML = list.length ? list.map((x) => {
      const [lbl, fg, bg] = PAY_ST[x.status] || [x.status, '#3b4a68', '#eef2f6'];
      const wa = x.phone ? `https://wa.me/91${x.phone}?text=${encodeURIComponent(`Hi ${x.name || ''}, this is Dr. Sarwan Diagnostic Labs. We saw your payment for the ${x.package_name || 'home test'} booking (${x.booking_id}) didn't go through. Can we help you complete it?`)}` : '';
      return `<tr><td style="white-space:nowrap">${when(x.created_at)}</td>
<td><b>${esc(x.name || '—')}</b><br><span class="meta">${x.phone ? '+91 ' + esc(x.phone) : ''} · ${esc(x.booking_id)}</span></td>
<td>${esc(x.package_name || '—')}</td><td class="num">${money(x.amount)}</td>
<td style="white-space:nowrap">${x.date ? fmtD(x.date) + '<br><span class="meta">' + esc(x.slotLabel) + '</span>' : '—'}</td>
<td><span class="pill" style="margin:0;color:${fg};background:${bg}">${lbl}</span>${x.paid_later ? '<br><span class="meta" style="color:#17694a;font-weight:700">✓ paid later</span>' : ''}${x.method ? `<br><span class="meta">${esc(x.method)}</span>` : ''}</td>
<td style="max-width:260px">${esc(x.reason || '')}${x.payment_id ? `<br><span class="meta">${esc(x.payment_id)}</span>` : ''}</td>
<td style="white-space:nowrap">${x.status !== 'success' && x.request_id && !x.paid_later ? `<button type="button" class="btn ghost sm" data-act="pay-check" data-pid="${x.id}">Check again</button> ` : ''}${wa && x.status !== 'success' && !x.paid_later ? `<a class="btn wa sm" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${x.status === 'success' || x.paid_later ? `<button type="button" class="btn ghost sm" data-act="open" data-id="${esc(x.booking_id)}">Open booking</button>` : ''}${x.status === 'success' && x.token ? ` <a class="btn ghost sm" href="/receipt/${encodeURIComponent(x.booking_id)}?t=${encodeURIComponent(x.token)}" target="_blank" rel="noopener">Receipt</a>` : ''}${ME && ME.role === 'admin' && x.status !== 'success' && !x.paid_later ? ` <button type="button" class="btn warn sm" data-act="pay-del" data-pid="${x.id}" title="Remove this unpaid attempt (e.g. a test)">Remove</button>` : ''}</td></tr>`;
    }).join('') : `<tr><td colspan="8" class="meta" style="padding:18px">${f === 'problem' ? 'No failed or unfinished payments 🎉' : 'Nothing here.'}</td></tr>`;
  }
  $('#payFilter').onchange = renderPays;
  $('#payDays').onchange = () => loadPays().catch((e) => toast(e.message));
  async function payDel(id) {
    const x = PAYS && PAYS.payments.find((y) => y.id === id); if (!x) return;
    if (!confirm(`Remove this unpaid attempt${x.name ? ` by ${x.name}` : ''}${x.booking_id ? ` (${x.booking_id})` : ''}? Its unpaid booking is removed too. This can't be undone.`)) return;
    try { await api(`/api/admin/payments/${id}`, { method: 'DELETE' }); toast('Payment attempt removed'); await loadPays(); }
    catch (e) { toast(e.message); }
  }
  async function payCheck(id, btn) {
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const r = await post(`/api/admin/payments/${id}/check`);
      toast(r.paid ? 'Payment found ✓ – the booking is now Paid' : `Still not paid${r.reason ? ': ' + r.reason : ''}`);
      await loadPays(); if (r.paid) await load();
    } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'Check again'; }
  }

  // ---------- add / reschedule form ----------
  let form = { mode: 'add', id: null, fee: false };
  async function fillSlots(date, keep, ownId) {
    const sel = $('#fSlot'), cur = sel.value;
    const city = form.mode === 'add' ? $('#fCity').value.trim() : form.city || '';
    sel.innerHTML = '<option>Loading…</option>';
    try {
      const r = await api(`/api/admin/bookings?from=${date}&to=${date}&all=1`);
      const blocked = new Set(r.bookings.filter((b) => b.status === 'blocked').map((b) => b.slot));
      const n = {}; r.bookings.filter((b) => HOLD.includes(b.status) && b.id !== ownId && cityKey(b.city) === cityKey(city)).forEach((b) => (n[b.slot] = (n[b.slot] || 0) + 1));
      const want = keep || cur;
      sel.innerHTML = SLOTS.map((s) => {
        const c = n[s] || 0, off = blocked.has(s) || c >= CAP();
        const note = blocked.has(s) ? ' (blocked)' : c >= CAP() ? ` (full${city ? ' for ' + city : ''})` : c ? ` (${c} booked${city ? ' in ' + city : ''})` : '';
        return `<option value="${s}" ${off ? 'disabled' : ''} ${s === want ? 'selected' : ''}>${slotLabel(s)}${note}</option>`;
      }).join('');
      if (!sel.selectedOptions[0] || sel.selectedOptions[0].disabled) { const free = $$('option:not([disabled])', sel)[0]; if (free) free.selected = true; }
    } catch (e) { sel.innerHTML = ''; toast(e.message); }
  }
  let cityT; $('#fCity').addEventListener('input', () => { clearTimeout(cityT); cityT = setTimeout(() => fillSlots($('#fDate').value, null, form.id), 400); });
  function openForm(mode, ctx) {
    form = { mode, id: ctx.id || null, fee: mode === 'move' && ctx.status === 'no_show', city: ctx.city || '' };
    $('#bkForm').reset(); $('#formErr').textContent = '';
    $$('input, select, textarea, button', $('#bkForm')).forEach((el) => (el.disabled = false)); $('#fPayHint').classList.remove('ok', 'warn');
    $$('.add-only', $('#bkForm')).forEach((el) => (el.hidden = mode !== 'add'));
    $$('.tests-f', $('#bkForm')).forEach((el) => (el.hidden = !(mode === 'add' || mode === 'tests')));
    $$('.slot-f', $('#bkForm')).forEach((el) => (el.hidden = mode === 'tests'));
    $$('.fee-only', $('#bkForm')).forEach((el) => (el.hidden = !form.fee));
    $('#fFeeLbl').textContent = `${money(ctx.fee_due || CFG.visitFee)} visit fee received`;
    if (mode === 'add') { $('#formTitle').textContent = 'Add booking'; $('#formSub').textContent = isOp() ? 'Paid booking – the job goes to the collection centre on WhatsApp' : 'Phone or walk-in booking'; $('#formSave').textContent = 'Save booking'; }
    else if (mode === 'tests') { $('#formTitle').textContent = `Tests for ${ctx.name}`; $('#formSub').textContent = `${fmtD(ctx.date)} · ${slotLabel(ctx.slot)} · currently ${money(ctx.amount)}`; $('#formSave').textContent = 'Save tests'; }
    else { $('#formTitle').textContent = `${form.fee ? 'Rebook' : 'Reschedule'} ${ctx.name}`; $('#formSub').textContent = `Currently ${fmtD(ctx.date)} · ${slotLabel(ctx.slot)}`; $('#formSave').textContent = form.fee ? 'Rebook' : 'Move booking'; }
    $('#tSearch').value = '';
    if (mode === 'add') {
      // collection centre: the default one is pre-selected; operators must choose one (their bookings are always paid)
      const live = CENTRES.filter((c) => c.active), defC = live.find((c) => c.is_default);
      $('#fCentre').innerHTML = (isOp() ? '<option value="">Choose the centre</option>' : '<option value="">Default centre / choose later</option>') + live.map((c) => `<option value="${c.id}">${esc(c.name)}${c.is_default ? ' (default)' : ''}</option>`).join('');
      $('#fCentre').value = defC ? String(defC.id) : live.length === 1 ? String(live[0].id) : '';
      $('#fStatusNew').value = 'confirmed'; payUI();
      // operators only add paid bookings: no payment choice, just the optional transaction ID
      $('#fPayLbl').textContent = isOp() ? 'Transaction ID / UTR (optional)' : 'Payment';
      $('#fPayLbl').htmlFor = isOp() ? 'fUtr' : 'fStatusNew';
      $('#fStatusNew').hidden = isOp(); $('#fPayHint').hidden = isOp();
      const def = PKGS.find((p) => p.active && p.is_default) || PKGS.find((p) => p.active);
      pick = new Set(def ? [def.id] : []); amtTouched = false; renderPick();
      if (!PKGS.length) loadPkgs().then(() => { const d = PKGS.find((p) => p.active && p.is_default); if (d && !pick.size) pick.add(d.id); renderPick(); }).catch(() => {});
    }
    if (mode === 'tests') {
      pick = new Set(testsOf(ctx).map((t) => t.package_id).filter(Boolean));
      const total = [...pick].reduce((a, id) => a + ((PKGS.find((p) => p.id === id) || {}).price || 0), 0);
      amtTouched = total !== ctx.amount; renderPick(); $('#fAmt').value = ctx.amount;
    }
    if (mode !== 'tests') {
      const date = mode === 'move' && ctx.date < ist() ? ist() : (ctx.date || ist());
      $('#fDate').value = date;
      fillSlots(date, mode === 'move' && ctx.date < ist() ? null : ctx.slot, form.id);
    }
    $$('dialog[open]').forEach((d) => d.close());
    $('#formDlg').showModal();
    $('#fFound').hidden = true; $('#fFound').innerHTML = ''; found = null;
    setTimeout(() => (mode === 'add' ? $('#fPhone') : mode === 'tests' ? $('#tSearch') : $('#fDate')).focus(), 50);
  }
  // payment: paid → optional transaction ID; not paid / to verify → WhatsApp button (payment link / reminder), also sent on save
  const PAY_MSG = { pending: ['paylink', 'Send payment link', 'Payment link'], payment_submitted: ['pay', 'Send payment reminder', 'Payment reminder'] };
  function payUI() {
    const v = $('#fStatusNew').value, m = PAY_MSG[v];
    $('#fUtr').hidden = !!m; $('#fPaySend').hidden = !m;
    if (m) $('#fPaySend span').textContent = m[1];
    if (form.created) return;
    $('#fPayHint').textContent = !m ? 'The job goes to the collection centre on WhatsApp when you save.'
      : v === 'pending' ? 'The patient gets a WhatsApp link to pay by scanning our QR code. If you don\'t send it now, it goes when you save.'
      : 'The patient gets a WhatsApp reminder to complete the payment. If you don\'t send it now, it goes when you save.';
  }
  $('#fStatusNew').onchange = payUI;
  $('#fPaySend').onclick = () => saveForm(true);
  // pick one or more tests
  let pick = new Set(), amtTouched = false;
  function renderPick() {
    const q = $('#tSearch').value.trim().toLowerCase();
    const shown = PKGS.filter((p) => (p.active || pick.has(p.id)) && (!q || (p.name + ' ' + (p.tests || '')).toLowerCase().includes(q)));
    $('#tList').innerHTML = shown.map((p) => `<label class="tp ${pick.has(p.id) ? 'on' : ''}"><input type="checkbox" data-tp="${p.id}" ${pick.has(p.id) ? 'checked' : ''}><span><b>${esc(p.name)}</b>${p.tests ? `<small>${esc(p.tests)}</small>` : ''}</span><em>${money(p.price)}</em></label>`).join('') || '<p class="meta" style="padding:8px 10px;margin:0">No test matches.</p>';
    const sel = PKGS.filter((p) => pick.has(p.id)), total = sel.reduce((a, p) => a + p.price, 0);
    $('#tSum').innerHTML = sel.length ? `<b>${sel.length} selected:</b> ${esc(sel.map((p) => p.name).join(', '))} · total ${money(total)}` : '<span class="m-no">Pick at least one test</span>';
    if (!amtTouched) $('#fAmt').value = sel.length ? total : '';
  }
  $('#tList').addEventListener('change', (e) => { const id = Number(e.target.dataset.tp); if (!id) return; e.target.checked ? pick.add(id) : pick.delete(id); renderPick(); });
  $('#tSearch').oninput = renderPick;
  $('#tSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('#fAmt').oninput = () => (amtTouched = true);
  function setState(name) {
    const sel = $('#fState'); if (!name) return;
    const want = name.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
    let o = $$('option', sel).find((x) => x.value && x.value.toLowerCase() === want);
    if (!o) { o = document.createElement('option'); o.value = o.textContent = name; sel.appendChild(o); }
    sel.value = o.value;
  }
  $('#fDate').onchange = () => fillSlots($('#fDate').value, $('#fSlot').value, form.id);
  // mobile number first: type a few digits → pick the patient from the list → the form fills in
  let found = null, lookT, sugIdx = -1;
  const digitsOf = () => $('#fPhone').value.replace(/\D/g, '').slice(-10);
  const sugBox = () => $('#fFound');
  function hideSug() { sugBox().hidden = true; $('#fPhone').setAttribute('aria-expanded', 'false'); sugIdx = -1; }
  $('#fPhone').addEventListener('input', () => {
    clearTimeout(lookT);
    const q = digitsOf();
    if (q.length < 3) { hideSug(); found = null; return; }
    lookT = setTimeout(async () => {
      try {
        const r = await api('/api/admin/lookup?q=' + q);
        if (digitsOf() !== q) return;
        found = r.matches; sugIdx = -1; renderSug(q);
      } catch (e) {}
    }, 200);
  });
  function renderSug(q) {
    const box = sugBox(), full = /^[6-9]\d{9}$/.test(q);
    const rows = found.map((m, i) => `<button type="button" role="option" class="sug-i" id="sug${i}" data-si="${i}"><span class="sug-t"><b>${esc(m.name)}</b><span>+91 ${esc(m.phone)}</span></span><small>${esc([m.address, m.city].filter(Boolean).join(', '))}${m.pincode ? ' · ' + esc(m.pincode) : ''}</small><small>${m.dob ? 'Born ' + fmt(m.dob, { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' : ''}${m.last_package ? 'last: ' + esc(m.last_package) : ''}${m.last_date ? ' (' + fmtD(m.last_date) + ')' : ''}</small></button>`);
    if (full) rows.push(`<button type="button" role="option" class="sug-i sug-new" id="sug${found.length}" data-si="new"><span class="sug-t"><b>+ ${found.some((m) => m.phone === q) ? 'Someone else on this number' : 'New patient'}</b><span>+91 ${q}</span></span><small>Fill in the details below – they're saved for next time</small></button>`);
    if (!rows.length) { box.innerHTML = '<p class="sug-none">No patient found yet – keep typing the number</p>'; }
    else box.innerHTML = rows.join('');
    box.hidden = false; $('#fPhone').setAttribute('aria-expanded', 'true');
  }
  function pickSug(i) {
    const q = digitsOf();
    hideSug();
    if (i === 'new') {
      const same = (found || []).find((m) => m.phone === q);
      $('#fPhone').value = q; $('#fName').value = ''; $('#fDob').value = '';
      if (same && !$('#fAddr').value) fillAddr(same);
      return; // stay at the top: tests come next
    }
    const m = found[Number(i)]; if (!m) return;
    $('#fPhone').value = m.phone; $('#fName').value = m.name || ''; $('#fDob').value = m.dob || '';
    fillAddr(m);
    if (m.last_package) { const pk = PKGS.find((x) => x.active && x.name === m.last_package); if (pk) { pick = new Set([pk.id]); amtTouched = false; renderPick(); } }
    toast(`${m.name}'s details filled in – pick the tests, then the date`);
    $('#tSearch').focus({ preventScroll: true }); // keep the form where it is: tests are right below
  }
  function fillAddr(m) {
    $('#fAddr').value = m.address || ''; $('#fPin').value = m.pincode || ''; $('#fCity').value = m.city || ''; setState(m.state || '');
    fillSlots($('#fDate').value, $('#fSlot').value, form.id);
  }
  $('#fFound').addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the number box while clicking
  $('#fFound').addEventListener('click', (e) => { const o = e.target.closest('[data-si]'); if (o) pickSug(o.dataset.si); });
  $('#fPhone').addEventListener('keydown', (e) => {
    const opts = $$('[data-si]', sugBox());
    if (sugBox().hidden || !opts.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach((o, k) => o.classList.toggle('on', k === sugIdx));
      opts[sugIdx].scrollIntoView({ block: 'nearest' });
      $('#fPhone').setAttribute('aria-activedescendant', opts[sugIdx].id);
    } else if (e.key === 'Enter' && sugIdx >= 0) { e.preventDefault(); pickSug(opts[sugIdx].dataset.si); }
    else if (e.key === 'Escape') { e.preventDefault(); hideSug(); }
  });
  $('#fPhone').addEventListener('blur', () => setTimeout(hideSug, 150));
  $('#fPin').oninput = async () => {
    const v = $('#fPin').value.replace(/\D/g, '').slice(0, 6); $('#fPin').value = v;
    if (v.length !== 6) return;
    try {
      const r = await fetch('/api/pincode/' + v).then((x) => x.json());
      if (r.found) { $('#fCity').value = r.city; setState(r.state); fillSlots($('#fDate').value, null, form.id); }
      else toast('Pincode not found – enter city and state');
    } catch (e) {}
  };
  $('#bkForm').onsubmit = (e) => { e.preventDefault(); saveForm(false); };
  async function saveForm(keepOpen) {
    $('#formErr').textContent = '';
    if (form.created) { $('#formDlg').close(); return; } // the booking was already saved by the Send button
    const fd = Object.fromEntries(new FormData($('#bkForm')).entries());
    if (form.fee && !$('#fFee').checked) { $('#formErr').textContent = 'Tick "visit fee received" once the patient has paid it.'; return; }
    const btn = keepOpen ? $('#fPaySend') : $('#formSave'); btn.disabled = true;
    try {
      if (form.mode === 'add') {
        delete fd.feePaid;
        if (!pick.size) throw new Error('Pick at least one test.');
        if (!fd.state) throw new Error('Pick the state.');
        fd.package_ids = [...pick];
        if (isOp()) { fd.status = 'confirmed'; if (!fd.centre_id) throw new Error('Choose the collection centre.'); }
        if (fd.status !== 'confirmed') delete fd.utr;
        const r = await post('/api/admin/bookings', fd);
        const c = CENTRES.find((x) => String(x.id) === String(fd.centre_id));
        if (!r.msg) { toast(c ? `Booking added ✓ – the job goes to ${c.name} on WhatsApp` : 'Booking added'); }
        else {
          const what = PAY_MSG[fd.status][2];
          const line = r.msg.sent ? `✓ ${what} sent on WhatsApp · booking ${r.id} saved`
            : r.msg.queued ? `Booking ${r.id} saved. The ${what.toLowerCase()} couldn't go out automatically – it's passed to the admin to send.`
            : `Booking ${r.id} saved.`;
          if (r.msg.manual) { // admin without automatic sending: send it by hand now
            $('#formDlg').close(); await refreshAll();
            const b = findB(r.id);
            if (b) openMsg({ b, kind: r.msg.kind, title: 'Booking added ✓', sub: `Send the ${what.toLowerCase()} to ${b.name} · +91 ${b.phone}`, text: msgText(b, r.msg.kind) });
            return;
          }
          if (keepOpen) {
            form.created = r.id;
            $$('input, select, textarea, button', $('#bkForm')).forEach((el) => { if (el.id !== 'formSave' && !el.dataset.close) el.disabled = true; });
            $('#fPayHint').textContent = line; $('#fPayHint').classList.add(r.msg.sent ? 'ok' : 'warn');
            $('#fPaySend span').textContent = r.msg.sent ? 'Sent' : 'Saved';
            $('#formSave').textContent = 'Close';
            refreshAll().catch(() => {});
            return;
          }
          toast(line);
        }
      }
      else if (form.mode === 'tests') {
        if (!pick.size) throw new Error('Pick at least one test.');
        await post(`/api/admin/bookings/${form.id}/tests`, { package_ids: [...pick], amount: $('#fAmt').value });
        toast('Tests updated');
      }
      else { await post(`/api/admin/bookings/${form.id}/move`, { date: fd.date, slot: fd.slot, feePaid: form.fee ? true : undefined }); }
      $('#formDlg').close();
      if (form.mode === 'move' && cal.view !== 'week') cal.anchor = fd.date;
      await refreshAll();
      if (form.mode === 'tests') openDetail(form.id);
      if (form.mode === 'move') {
        const b = findB(form.id);
        if (b && (isOp() || (WA && WA.auto))) toast(`${form.fee ? 'Rebooked' : 'Moved'} ✓ – the new time goes to the patient${b.centre_id ? ' and the centre' : ''} on WhatsApp`);
        else if (b) openMsg({ b, kind: 'moved', title: form.fee ? 'Rebooked ✓' : 'Booking moved ✓', sub: `Send the new time to ${b.name} · +91 ${b.phone}`, text: msgText(b, 'moved') });
      }
    } catch (err) { $('#formErr').textContent = err.message; }
    finally { if (!form.created) btn.disabled = false; }
  }

  // ================= COLLECTION CENTRES =================
  async function loadCentres() {
    const r = await api('/api/admin/centres');
    CENTRES = r.centres;
    if (tab === 'centres') renderCentres();
  }
  function renderCentres() {
    $('#centreNote').innerHTML = CENTRES.some((c) => c.is_default && c.active)
      ? `Bookings added by the team without a centre go to <b>${esc(CENTRES.find((c) => c.is_default && c.active).name)}</b>. Online-paid bookings wait in <b>Operations → Assign centre</b> for you to choose. Change it on any booking with <b>Collection centre → Change</b>.`
      : 'No default centre: after the payment is approved, choose the centre for each booking (or mark a centre as <b>Default</b> to do it automatically).';
    $('#centreBody').innerHTML = CENTRES.length ? CENTRES.map((c) => `<tr class="${c.active ? '' : 'off'}">
<td><b>${esc(c.name)}</b>${c.is_default ? ' <span class="badge web" title="New paid bookings go here automatically">Default</span>' : ''}${c.contact_name ? `<small>${esc(c.contact_name)}</small>` : ''}</td>
<td class="addr">${esc([c.address, c.city, c.pincode].filter(Boolean).join(', ')) || '<span class="meta">—</span>'}</td>
<td>${c.numbers.length ? c.numbers.map((n, i) => `<div style="white-space:nowrap">${esc(n.phone)}${n.name ? ` <span class="meta">${esc(n.name)}</span>` : ''}${i === 0 ? ' <span class="meta">· gets bookings</span>' : ''}</div>`).join('') : '<span class="meta">No number</span>'}</td>
<td class="num">${c.users || 0}</td><td class="num">${c.open_jobs || 0}</td>
<td><span class="pill ${c.active ? 'st-confirmed' : 'st-cancelled'}" style="margin:0">${c.active ? 'Active' : 'Off'}</span></td>
<td><button type="button" class="btn ghost sm" data-act="centre-edit" data-cid="${c.id}">Edit</button></td></tr>`).join('')
      : '<tr><td colspan="7" class="meta">No centres yet.</td></tr>';
  }
  let centreEditing = null;
  function addNumRow(n, focus) {
    const row = document.createElement('div');
    row.className = 'num-row'; row.style.cssText = 'display:flex;gap:6px;align-items:center';
    row.innerHTML = `<input class="inp n-phone" inputmode="numeric" placeholder="10-digit mobile" style="flex:1;min-width:0" value="${esc(n.phone || '')}" aria-label="WhatsApp number">
<input class="inp n-name" placeholder="Name (optional)" style="flex:1;min-width:0" value="${esc(n.name || '')}" aria-label="Person's name">
<button type="button" class="ibtn" data-act="centre-num-del" aria-label="Remove number">×</button>`;
    $('#cNums').appendChild(row);
    if (focus) row.querySelector('.n-phone').focus();
  }
  function openCentre(id) {
    const c = id ? CENTRES.find((x) => x.id === id) : null;
    centreEditing = c ? c.id : null;
    $('#centreForm').reset(); $('#centreErr').textContent = ''; $('#cNums').innerHTML = '';
    $('#centreTitle').textContent = c ? `Edit ${c.name}` : 'Add centre';
    if (c) { $('#cName').value = c.name; $('#cContact').value = c.contact_name || ''; $('#cPin').value = c.pincode || ''; $('#cAddr').value = c.address || ''; $('#cCity').value = c.city || ''; $('#cNotes').value = c.notes || ''; $('#cActive').checked = !!c.active; }
    $('#cDefault').checked = c ? !!c.is_default : !CENTRES.some((x) => x.is_default && x.active);
    (c && c.numbers.length ? c.numbers : [{}]).forEach((n) => addNumRow(n));
    $('#centreDel').hidden = !c;
    $('#centreDlg').showModal(); setTimeout(() => $('#cName').focus(), 50);
  }
  $('#centreForm').onsubmit = async (e) => {
    e.preventDefault(); $('#centreErr').textContent = '';
    const fd = Object.fromEntries(new FormData($('#centreForm')).entries());
    fd.active = $('#cActive').checked;
    fd.is_default = $('#cDefault').checked;
    fd.numbers = $$('#cNums .num-row').map((r) => ({ phone: r.querySelector('.n-phone').value.trim(), name: r.querySelector('.n-name').value.trim() })).filter((n) => n.phone);
    $('#centreSave').disabled = true;
    try {
      await post(centreEditing ? `/api/admin/centres/${centreEditing}` : '/api/admin/centres', fd);
      $('#centreDlg').close(); toast(centreEditing ? 'Centre updated' : 'Centre added');
      await loadCentres(); if (data) renderBookings(); if (cal.data) renderCal();
    } catch (err) { $('#centreErr').textContent = err.message; }
    finally { $('#centreSave').disabled = false; }
  };
  $('#centreDel').onclick = async () => {
    const c = CENTRES.find((x) => x.id === centreEditing); if (!c) return;
    if (!confirm(`Delete ${c.name}?`)) return;
    try { await api(`/api/admin/centres/${c.id}`, { method: 'DELETE' }); $('#centreDlg').close(); toast('Centre deleted'); await loadCentres(); }
    catch (err) { $('#centreErr').textContent = err.message; }
  };

  // pick the collection centre for a booking (then = message step to carry on with)
  let assign = null;
  function openAssign(id, then) {
    const b = findB(id); if (!b) return;
    assign = { id, then };
    const opts = CENTRES.filter((c) => c.active || c.id === b.centre_id);
    $('#assignSel').innerHTML = `<option value="">— Not chosen yet —</option>` + opts.map((c) => `<option value="${c.id}"${c.id === b.centre_id ? ' selected' : ''}>${esc(c.name)}${c.city ? ' · ' + esc(c.city) : ''}</option>`).join('');
    if (!b.centre_id && opts.length === 1) $('#assignSel').value = String(opts[0].id);
    $('#assignSub').textContent = `${b.name} · ${fmtD(b.date)}, ${slotLabel(b.slot)} · ${b.city || b.pincode}`;
    $('#assignErr').textContent = '';
    $('#assignDlg').showModal();
  }
  $('#assignForm').onsubmit = async (e) => {
    e.preventDefault(); if (!assign) return;
    const v = $('#assignSel').value;
    $('#assignSave').disabled = true;
    try {
      await post(`/api/admin/bookings/${assign.id}/centre`, { centre_id: v ? Number(v) : null });
      $('#assignDlg').close(); toast(v ? 'Centre chosen' : 'Centre removed');
      const { id, then } = assign; assign = null;
      await refreshAll();
      if (v && then) sendWa(id, then);
    } catch (err) { $('#assignErr').textContent = err.message; }
    finally { $('#assignSave').disabled = false; }
  };

  // ================= USERS =================
  let userRole = 'staff', USERS = [], userEditing = null;
  const ROLE_L = { admin: 'Admin', operator: 'Operator', centre: 'Collection centre', patient: 'Patient' };
  const genPw = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; const r = crypto.getRandomValues(new Uint8Array(10)); return Array.from(r, (x) => a[x % a.length]).join(''); };
  function renderUsersHead() {
    $$('[data-act="users-role"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === userRole)));
    $('#userAddBtn').hidden = userRole !== 'staff';
    $('#userNote').innerHTML = userRole === 'staff'
      ? '<b>Admins</b> and <b>operators</b> sign in here at drsarwantests.com/admin. <b>Collection centres</b> sign in at drsarwantests.com/centre to accept jobs, add vial numbers and upload reports.'
      : 'Created automatically from bookings. Patients open <b>drsarwantests.com/reports</b> with their mobile number and date of birth.';
    $('#userHead').innerHTML = userRole === 'staff'
      ? '<tr><th>Name</th><th>Role</th><th>Username</th><th>Mobile</th><th>Last sign-in</th><th>Status</th><th></th></tr>'
      : '<tr><th>Patient</th><th>Mobile</th><th>Date of birth</th><th class="num">Bookings</th><th class="num">Reports</th><th>Last sign-in</th><th>Status</th><th></th></tr>';
  }
  async function loadUsers() {
    renderUsersHead();
    const q = ($('#userSearch').value || '').trim();
    const r = await api(`/api/admin/users?role=${userRole}${userRole === 'patient' && q ? '&q=' + encodeURIComponent(q) : ''}`);
    USERS = r.users; renderUsers();
  }
  function renderUsers() {
    const q = ($('#userSearch').value || '').trim().toLowerCase();
    const rows = USERS.filter((u) => !q || `${u.name} ${u.phone || ''} ${u.username || ''} ${u.centre_name || ''}`.toLowerCase().includes(q));
    const st = (u) => `<span class="pill ${u.active ? 'st-confirmed' : 'st-cancelled'}" style="margin:0">${u.active ? 'Active' : 'Blocked'}</span>`;
    const last = (u) => (u.last_login_at ? when(u.last_login_at) : '<span class="meta">Never</span>');
    $('#userBody').innerHTML = rows.length ? rows.map((u) => userRole === 'staff'
      ? `<tr class="${u.active ? '' : 'off'}"><td><b>${esc(u.name)}</b></td><td><span class="role-p r-${u.role}">${ROLE_L[u.role] || u.role}</span>${u.role === 'centre' && u.centre_name ? `<small>${esc(u.centre_name)}</small>` : ''}</td><td>${esc(u.username)}</td><td>${esc(u.phone || '—')}</td><td>${last(u)}</td><td>${st(u)}</td><td><button type="button" class="btn ghost sm" data-act="user-edit" data-uid="${u.id}">Edit</button></td></tr>`
      : `<tr class="${u.active ? '' : 'off'}"><td><b>${esc(u.name)}</b>${u.last_date ? `<small>Last booking ${fmtD(u.last_date)}</small>` : ''}</td><td>${esc(u.phone)}</td><td>${u.dob ? fmt(u.dob, { day: 'numeric', month: 'short', year: 'numeric' }) : '<span class="meta">Missing – can\'t sign in</span>'}</td><td class="num">${u.bookings}</td><td class="num">${u.reports}</td><td>${last(u)}</td><td>${st(u)}</td><td><button type="button" class="btn ghost sm" data-act="user-edit" data-uid="${u.id}">Edit</button></td></tr>`).join('')
      : `<tr><td colspan="8" class="meta">${userRole === 'staff' ? 'No users yet.' : 'No patients found.'}</td></tr>`;
    $('#userCount').textContent = userRole === 'patient' ? `${rows.length} patient${rows.length === 1 ? '' : 's'}${rows.length >= 1000 ? ' (first 1,000 – search to narrow)' : ''} · ${rows.filter((u) => !u.dob).length} without date of birth` : `${rows.length} login${rows.length === 1 ? '' : 's'}`;
  }
  let ut; $('#userSearch').oninput = () => { if (userRole === 'patient') { clearTimeout(ut); ut = setTimeout(() => loadUsers().catch(() => {}), 300); } else renderUsers(); };
  function openUser(id) {
    const u = id ? USERS.find((x) => x.id === id) : null;
    const patient = u && u.role === 'patient';
    userEditing = u ? u.id : null;
    $('#userForm').reset(); $('#userErr').textContent = '';
    $$('#userForm .c-only').forEach((x) => (x.hidden = patient));
    $$('#userForm .p-only').forEach((x) => (x.hidden = !patient));
    $('#uCentre').innerHTML = '<option value="">Choose centre</option>' + CENTRES.map((c) => `<option value="${c.id}">${esc(c.name)}${c.active ? '' : ' (off)'}</option>`).join('');
    $('#uPhone').readOnly = patient;
    $('#userTitle').textContent = !u ? 'Add user' : patient ? `Patient · ${u.name}` : `Edit ${u.name}`;
    $('#userSub').textContent = patient ? 'Patients sign in at drsarwantests.com/reports with mobile + date of birth.' : u ? 'Leave the password empty to keep it.' : 'Share the username and password with the person.';
    $('#uRole').value = u && !patient ? u.role : 'operator';
    const syncRole = () => $$('#userForm .centre-only').forEach((x) => (x.hidden = patient || $('#uRole').value !== 'centre'));
    $('#uRole').onchange = syncRole;
    $('#uPwLbl').textContent = u ? 'New password (optional)' : 'Password';
    $('#uActiveLbl').textContent = patient ? 'can open the reports portal' : 'can sign in';
    if (u) { $('#uName').value = u.name; $('#uPhone').value = u.phone || ''; $('#uActive').checked = !!u.active;
      if (patient) $('#uDob').value = u.dob || ''; else { $('#uUser').value = u.username || ''; $('#uCentre').value = String(u.centre_id || ''); } }
    else { $('#uPw').value = genPw(); if (CENTRES.length === 1) $('#uCentre').value = String(CENTRES[0].id); }
    syncRole();
    $('#userDel').hidden = !u || patient;
    $('#userDlg').showModal(); setTimeout(() => $('#uName').focus(), 50);
  }
  $('#userForm').onsubmit = async (e) => {
    e.preventDefault(); $('#userErr').textContent = '';
    const fd = Object.fromEntries(new FormData($('#userForm')).entries());
    fd.active = $('#uActive').checked;
    $('#userSave').disabled = true;
    try {
      await post(userEditing ? `/api/admin/users/${userEditing}` : '/api/admin/users', fd);
      $('#userDlg').close();
      await loadUsers();
      if (!userEditing || fd.password) {
        // show the login once so it can be sent to the person (it can't be read back later)
        const ph = fd.phone ? fd.phone.replace(/\D/g, '').slice(-10) : '';
        openMsg({ title: userEditing ? 'Password changed ✓' : 'Login created ✓', sub: ph ? `Send it to ${fd.name} · +91 ${ph}` : 'Copy it and send it to the person', phone: ph,
          text: fd.role === 'centre'
            ? [`Hi ${fd.name.split(' ')[0]} 👋`, 'Your login for the Dr. Sarwan Diagnostic Labs centre portal:', '', 'https://drsarwantests.com/centre/', `Username: ${fd.username}`, `Password: ${fd.password}`, '', 'Here you can see your bookings, mark samples collected with the vial no. and upload reports.'].join('\n')
            : [`Hi ${fd.name.split(' ')[0]} 👋`, `Your ${fd.role === 'admin' ? 'admin' : 'operator'} login for Dr. Sarwan Diagnostic Labs:`, '', 'https://drsarwantests.com/admin/', `Username: ${fd.username}`, `Password: ${fd.password}`].join('\n') });
      } else toast('Saved');
    } catch (err) { $('#userErr').textContent = err.message; }
    finally { $('#userSave').disabled = false; }
  };
  $('#userDel').onclick = async () => {
    const u = USERS.find((x) => x.id === userEditing); if (!u) return;
    if (!confirm(`Delete the login for ${u.name}?`)) return;
    try { await api(`/api/admin/users/${u.id}`, { method: 'DELETE' }); $('#userDlg').close(); toast('Login deleted'); await loadUsers(); }
    catch (err) { $('#userErr').textContent = err.message; }
  };

  // ================= OPERATIONS (the operator's dashboard; admins can open it too) =================
  // Each open booking sits in the step someone in our team has to act on; "late" = waiting longer than usual.
  const OPS = [
    { key: 'request', tag: 'New', title: 'Booking requests', who: 'Website · call, add address, send payment link' },
    { key: 'pay', tag: 'Step 1', title: 'Confirm payment & centre', who: 'Check UPI payments · then choose the centre' },
    { key: 'centre', tag: 'Step 2', title: 'Centre confirmation', who: 'Centre taps Accept · you chase if late' },
    { key: 'collect', tag: 'Step 3', title: 'Vial submitted to lab', who: 'You confirm after the visit' },
    { key: 'send', tag: 'Step 4', title: 'Upload & send report', who: 'You check before it goes' },
    { key: 'resched', tag: 'Request', title: 'Reschedule requests', who: 'The patient asked · move it in Calendar' },
  ];
  const LATE_MIN = { request: 30, resched: 30, pay: 60, assign: 30, centre: 30, collect: 60, report_wait: 24 * 60, report_send: 120 };
  let opsView = 'request'; // Operations opens on the new booking requests
  const minsSince = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 60000 : 0);
  const ago = (m) => (m < 60 ? `${Math.max(1, Math.round(m))} min` : m < 1440 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} m` : `${Math.floor(m / 1440)} day${m >= 2880 ? 's' : ''}`);
  const visitEnd = (b) => Date.parse(`${b.date}T${b.slot}:00+05:30`) + 30 * 60000;
  // the sample has to be confirmed at the lab by the end of the visit day (7 PM IST); after that it shows red
  const COLLECT_EOD = '19:00';
  const collectDeadline = (b) => Date.parse(`${b.date}T${COLLECT_EOD}:00+05:30`);
  function opsItems() {
    if (!data) return { items: [], waitingVisit: 0, atLab: 0, unpaid: 0 };
    const items = []; let waitingVisit = 0, atLab = 0, unpaid = 0;
    for (const b of data.bookings) {
      if (['cancelled', 'blocked', 'completed', 'no_show', 'not_converted'].includes(b.status) || (b.status === 'expired' && !isReq(b))) continue;
      const { all, cur } = flow(b), sent = sentMap(b), reps = reportsOf(b);
      const idx = cur ? all.indexOf(cur) : -1;
      const base = { b, step: idx, all, cur };
      if (b.resched_req) {
        const m = minsSince(b.resched_at);
        items.push({ ...base, stage: 'resched', since: m, late: m > LATE_MIN.resched, note: `“${b.resched_req}” · now booked ${fmtD(b.date)}, ${whenOf(b)}`, action: `<button type="button" class="btn sm" data-act="open" data-id="${b.id}">Handle request</button>` });
        continue;
      }
      if (isReq(b) && !hasPaidProof(b)) {
        // website request (or an online payment left unfinished): call the patient within 30 min; then it waits for payment after the link is sent
        const sentLink = sentMap(b).paylink, m = minsSince(sentLink || b.request_at || b.created_at);
        items.push({ ...base, stage: 'request', since: m, late: !sentLink && m > LATE_MIN.request,
          note: /^📞/.test(b.notes || '') && !sentLink && needsAddr(b) ? `📞 Asked us to call back ${when(b.request_at)} · call +91 ${b.phone} to agree the day & time` : triedOnline(b) && !sentLink ? `Tried to pay ₹${b.amount} online ${when(b.created_at)} but didn't finish · call +91 ${b.phone}` : needsAddr(b) ? `Requested ${when(b.request_at)} · PIN ${b.pincode}${b.city ? ' · ' + b.city : ''} · call +91 ${b.phone}` : prefOf(b) ? `Wants ${prefOf(b)[0].toLowerCase()} (${prefOf(b)[1]}) · set the exact time` : sentLink ? `Payment link sent ${when(sentLink)} · waiting for payment` : 'Details complete · send the payment link',
          action: cur ? cur.act : '' });
        continue;
      }
      if (['pending', 'expired'].includes(b.status) && !hasPaidProof(b)) { unpaid++; continue; }
      if (idx === 0) {
        const paidNow = PAID_LIKE.includes(b.status);
        const m = minsSince(paidNow ? (['declined', 'cancelled'].includes(b.centre_status) && b.centre_status_at ? b.centre_status_at : b.paid_at) : b.paid_at || b.updated_at || b.created_at);
        const late = m > LATE_MIN.assign;
        items.push({ ...base, stage: 'pay', since: m, late, note: b.centre_status === 'declined' ? 'The centre declined – assign another' : b.centre_status === 'cancelled' ? 'Job cancelled at the centre – assign again' : b.status === 'payment_submitted' || ['pending', 'expired'].includes(b.status) ? 'UPI screenshot received · check the money arrived, then Confirm payment' : `${b.pay_method === 'instamojo' ? 'Paid online' + (b.utr ? ' · ' + b.utr : '') : 'Paid'} · choose a collection centre`, action: cur.act });
      } else if (idx === 1) {
        const m = minsSince(sent.center || b.paid_at);
        items.push({ ...base, stage: 'centre', since: m, late: m > LATE_MIN.centre, note: `${centreOf(b) ? centreOf(b).name : 'Centre'} · ${sent.center ? 'job sent ' + when(sent.center) : 'job not sent yet'}`, action: cur.act });
      } else if (b.status === 'confirmed' && b.vial_reported) {
        const m = minsSince(b.vial_reported_at), late = Date.now() > collectDeadline(b);
        items.push({ ...base, stage: 'collect', since: m, late, note: late ? `Collection not yet confirmed for this patient · the centre sent a vial no.` : `The centre sent a vial no. · check and confirm`, action: all[2].act });
      } else if (idx === 2 || (!cur && b.status === 'confirmed' && all[1].done)) {
        const end = visitEnd(b);
        if (b.date > ist()) { waitingVisit++; continue; }
        const m = (Date.now() - end) / 60000, late = Date.now() > collectDeadline(b);
        items.push({ ...base, stage: 'collect', since: m, late, note: late ? `Collection not yet confirmed for this patient (visit was ${b.date === ist() ? 'today' : fmtD(b.date)} at ${fmtT(slotMin(b.slot))})` : m > 0 ? `Visit was at ${fmtT(slotMin(b.slot))} · confirm the vial by 7 PM` : `Visit at ${fmtT(slotMin(b.slot))}${b.collector_info ? ' · ' + b.collector_info : ''}`, action: all[2].act, upcoming: m <= 0 });
      } else if (idx === 3) {
        if (!reps.length) {
          const m = minsSince(b.collected_at);
          items.push({ ...base, stage: 'send', since: m, late: !b.rev_n && m > LATE_MIN.report_wait, note: b.rev_n ? `${b.rev_n} report${b.rev_n === 1 ? '' : 's'} from the centre waiting for your approval (top of this page)` : `At lab${b.vial_no ? ' · vial ' + b.vial_no : ''} · waiting for the report`, action: cur.act, quiet: m <= LATE_MIN.report_wait });
        } else {
          const m = minsSince(reps[reps.length - 1].created_at);
          items.push({ ...base, stage: 'send', since: m, late: m > LATE_MIN.report_send, note: `${reps.length} report${reps.length === 1 ? '' : 's'} uploaded · check and send`, action: cur.act });
        }
      } else if (!cur && b.status === 'confirmed') waitingVisit++;
    }
    items.sort((x, y) => y.since - x.since);
    return { items, waitingVisit, atLab, unpaid };
  }
  function renderOps() {
    const { items, waitingVisit, atLab, unpaid } = opsItems();
    const late = items.filter((x) => x.late);
    $('#opsN').hidden = !late.length; $('#opsN').textContent = late.length;
    if (tab !== 'ops' || !data) return;
    $('#opsDate').textContent = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
    const today = data.bookings.filter((b) => b.date === ist() && ['confirmed', ...AFTER_COLLECT].includes(b.status)).length;
    const nRev = REVQ.files.filter((f) => f.review === 'pending').length;
    $('#opsSum').innerHTML = `<span><b>${items.length}</b> need you</span>${nRev ? `<span><b>${nRev}</b> report${nRev === 1 ? '' : 's'} to approve</span>` : ''}<span><b>${today}</b> visit${today === 1 ? '' : 's'} today</span>`;
    renderReview();
    $('#opsAttn').innerHTML = `<span class="ops-attn-n">${late.length}</span><span class="ops-attn-t"><b>${late.length ? 'Need your attention now' : 'Nothing is late'}</b><span>${late.length ? 'Bookings waiting longer than usual at any step – oldest first.' : 'Every booking is moving on time.'}</span></span><span class="ops-attn-c">${opsView === 'late' ? 'Showing below' : 'Show them'}</span>`;
    $('#opsAttn').classList.toggle('none', !late.length); $('#opsAttn').setAttribute('aria-pressed', String(opsView === 'late'));
    $('#opsTiles').innerHTML = OPS.map((o) => {
      const mine = items.filter((x) => x.stage === o.key), nl = mine.filter((x) => x.late).length, sel = opsView === o.key;
      return `<button type="button" role="tab" aria-selected="${sel}" class="ops-tile${sel ? ' on' : ''}${o.key === 'resched' ? ' rq-t' : ''}${nl ? ' has-late' : ''}" data-act="ops-view" data-v="${o.key}">
<span class="ops-n">${mine.length}${nl ? `<em>${nl} late</em>` : ''}</span><span class="ops-tag">${o.tag}</span><b>${o.title}</b><small>${o.who}</small></button>`;
    }).join('');
    $('#opsAuto').textContent = `Running by itself: ${waitingVisit} visit${waitingVisit === 1 ? '' : 's'} booked for the coming days${unpaid ? `, ${unpaid} booking${unpaid === 1 ? '' : 's'} waiting for payment` : ''}. The job to the centre, the patient's confirmation, the visit reminder and "sample received" go out automatically from 98180 28755.`;
    let list, title, sub;
    if (opsView === 'all') { list = items.slice().sort((x, y) => OPS.findIndex((o) => o.key === x.stage) - OPS.findIndex((o) => o.key === y.stage)); title = 'All open bookings'; sub = 'Everything that needs you now or soon, in step order'; }
    else if (opsView === 'late') { list = late; title = 'Need your attention now'; sub = late.length ? `${late.length} booking${late.length === 1 ? '' : 's'} waiting longer than usual – oldest first` : 'Nothing is late right now.'; }
    else { const o = OPS.find((x) => x.key === opsView); list = items.filter((x) => x.stage === opsView); title = o.title; sub = `${list.length} booking${list.length === 1 ? '' : 's'} · ${o.who}`; }
    $('#opsListH').textContent = title; $('#opsListSub').textContent = sub;
    $('#opsAllBtn').setAttribute('aria-pressed', String(opsView === 'all'));
    const bars = (x) => [0, 1, 2, 3].map((i) => `<i class="${x.all[i].done ? 'd' : i === x.step ? (x.late ? 'l' : 'c') : ''}" title="${esc(x.all[i].label)}"></i>`).join('');
    $('#opsBody').innerHTML = list.length ? list.map((x) => { const b = x.b, o = OPS.find((k) => k.key === x.stage); return `<tr class="${x.late ? 'late' : ''}">
<td><button type="button" class="lnk" data-act="open" data-id="${b.id}">${esc(b.name)}</button><small>${esc(b.id)}${testsOf(b).length ? ' · ' + esc(testNames(b)) : ''}</small></td>
<td style="white-space:nowrap">${fmtD(b.date)}<small>${esc(whenOf(b))}</small></td>
<td><b>${esc(o.title)}</b><small>${esc(x.note)}</small></td>
<td class="age">${x.upcoming ? 'due' : ago(x.since)}</td>
<td><span class="ops-bar" role="img" aria-label="${x.step >= 0 ? 'Step ' + (x.step + 1) + ' of 4' : ''}">${bars(x)}</span></td>
<td class="ops-act"><div class="nx">${x.action || ''}<button type="button" class="stp-ic" data-act="steps" data-id="${b.id}" aria-label="All steps">${STEPS_SVG}</button></div></td></tr>`; }).join('')
      : `<tr><td colspan="6" class="meta">${opsView === 'late' ? 'Nothing is late 🎉' : 'Nothing here right now.'}</td></tr>`;
  }
  setInterval(() => { if (tab === 'ops' && !document.hidden) renderOps(); }, 60000);

  // ================= REPORTS TO APPROVE (from collection centres, checked by the AI) =================
  let REVQ = { files: [], targets: [] };
  const revPicked = new Set(), revSeen = new Set(), revSend = new Map(); // report id → 'smart' | 'pdf'
  const sendChoice = (f) => (f.smart === 'ready' ? revSend.get(f.id) || 'smart' : 'pdf');
  const SM_T = { ready: '✨ Smart report ready', building: '✨ Smart report being made…', failed: "✨ Smart report couldn't be made", none: '✨ Smart report not made yet', off: '' };
  // a clean match: AI says ✅, the patient is chosen and is the one the AI found – only these can be approved together
  const revClean = (f) => f.review === 'pending' && f.match && f.match.status === 'ok' && f.booking_id && f.centre_ok !== 'unknown' && !(f.match.best && f.match.best !== f.booking_id) && !f.match.interim && f.status !== 'confirmed';
  async function loadReview() {
    REVQ = await api('/api/admin/review');
    for (const f of REVQ.files) if (!revSeen.has(f.id)) { revSeen.add(f.id); if (revClean(f)) revPicked.add(f.id); }
    for (const id of [...revPicked]) if (!REVQ.files.some((f) => f.id === id && revClean(f))) revPicked.delete(id);
    renderReview();
    clearTimeout(loadReview._t);
    if (REVQ.files.some((f) => f.smart === 'building')) loadReview._t = setTimeout(() => loadReview().catch(() => {}), 20000);
  }
  const REV_IC = { ok: ['✅', 'ok'], check: ['⚠️', 'check'], nomatch: ['❌', 'bad'], mixed: ['❌', 'bad'], unreadable: ['❌', 'bad'], off: ['❔', 'check'] };
  const REV_T = { ok: 'Matches', check: 'Check this', nomatch: 'No matching patient', mixed: 'Mixed report – more than one patient', unreadable: "Couldn't be read", off: 'AI check off – check by hand' };
  function revRow(f) {
    const m = f.match || { status: 'off', reasons: [] }, [ic, cls] = REV_IC[m.status] || REV_IC.off;
    const tgt = (id) => REVQ.targets.find((t) => t.id === id);
    const best = m.best && m.best !== f.booking_id ? tgt(m.best) : null;
    const says = m.says ? `${m.says.name}${m.says.age != null ? ` · ${m.says.age}y` : ''}${m.says.gender && m.says.gender !== 'unknown' ? ` · ${m.says.gender}` : ''}` : '';
    const who = f.booking_id ? `${esc(f.patient || f.booking_id)}${f.age != null ? ` · ${f.age}y` : ''} · ${esc(f.booking_id)}` : '<i>No patient chosen</i>';
    const centreSaid = { yes: 'Centre confirmed this patient', picked: 'Centre picked this patient', unknown: 'Centre: not in their list' }[f.centre_ok] || '';
    const vialNotOk = f.booking_id && f.status === 'confirmed';
    const held = f.review === 'held';
    const opts = [...REVQ.targets].sort((x, y) => (y.centre_id === Number(f.centre_id)) - (x.centre_id === Number(f.centre_id)))
      .map((t) => `<option value="${esc(t.id)}"${t.id === f.booking_id ? ' selected' : ''}>${esc(t.name)} · ${fmtD(t.date)} · ${esc(t.id)}${t.vial_no ? ' · vial ' + esc(t.vial_no) : ''}</option>`).join('');
    return `<li class="rv rv-${cls}${held ? ' rv-held' : ''}">
<label class="rv-ck">${!held ? `<input type="checkbox" data-rv="${f.id}" ${revPicked.has(f.id) ? 'checked' : ''} ${revClean(f) ? '' : 'disabled title="Check this one on its own"'} aria-label="Tick to approve">` : ''}</label>
<div class="rv-m">
<div class="rv-h"><span class="rv-ic" aria-hidden="true">${ic}</span><b>${who}</b>${m.interim ? `<span class="pill st-pending">Interim${m.pending_tests ? ` · ${m.pending_tests} test${m.pending_tests === 1 ? '' : 's'} still processing` : ''}</span>` : ''}${held ? '<span class="pill st-cancelled">Waiting for the final report</span>' : ''}<span class="rv-st">${esc(REV_T[m.status] || '')}</span></div>
${says ? `<div class="rv-l">Report says: <b>${esc(says)}</b>${m.lab ? ` · ${esc(m.lab)}` : ''}${m.pages ? ` · ${m.pages} page${m.pages === 1 ? '' : 's'}` : ''}</div>` : ''}
${(m.reasons || []).length ? `<div class="rv-l">${(m.reasons || []).map(esc).join(' · ')}</div>` : ''}
${best ? `<div class="rv-l rv-warn">The AI thinks it fits <b>${esc(best.name)} (${esc(best.id)})</b> better. <button type="button" class="lnk-b" data-act="rv-move" data-rid="${f.id}" data-to="${esc(best.id)}">Move it there</button></div>` : ''}
${vialNotOk ? `<div class="rv-l rv-warn">⚠ The vial isn't confirmed at the lab yet – do Step 3 first. <button type="button" class="lnk-b" data-act="collect" data-id="${esc(f.booking_id)}">Confirm vial</button></div>` : ''}
<small class="meta">📄 ${esc(f.name)} · ${kb(f.size)} · from ${esc(f.centre || 'centre')}${f.sender ? ' (' + esc(f.sender) + ')' : ''} · ${f.src === 'portal' ? 'centre portal' : 'WhatsApp'} · ${when(f.created_at)}${centreSaid ? ' · ' + centreSaid : ''}${held && f.review_note ? ' · ' + esc(f.review_note) : ''}</small>
${f.booking_id && SM_T[f.smart] ? `<div class="rv-l">${SM_T[f.smart]}${f.smart === 'ready' ? ` · <button type="button" class="lnk-b" style="display:inline;width:auto" data-act="sm-view" data-id="${esc(f.booking_id)}">Preview</button>` : ''}${f.smart === 'failed' || f.smart === 'none' ? ` · <button type="button" class="lnk-b" style="display:inline;width:auto" data-act="sm-build" data-id="${esc(f.booking_id)}">${f.smart === 'failed' ? 'Try again' : 'Make it now'}</button>${f.smart_error ? ` <span class="meta">(${esc(f.smart_error)})</span>` : ''}` : ''}</div>` : ''}
<div class="rv-a">
<button type="button" class="btn ghost sm" data-act="rp-view" data-rid="${f.id}">View PDF</button>
${f.booking_id && f.smart !== 'off' ? `<select class="inp rv-send" data-rv-send="${f.id}" aria-label="What to send"><option value="smart"${sendChoice(f) === 'smart' ? ' selected' : ''}${f.smart === 'ready' ? '' : ' disabled'}>Send smart report + lab PDF</option><option value="pdf"${sendChoice(f) === 'pdf' ? ' selected' : ''}>Send lab PDF only</option></select>` : ''}
${f.booking_id ? `<button type="button" class="btn purple sm" data-act="rv-ok" data-rid="${f.id}">${m.interim ? 'Send interim now' : 'Approve &amp; send'}</button>` : ''}
${m.interim && !held ? `<button type="button" class="btn ghost sm" data-act="rv-hold" data-rid="${f.id}">Wait for final</button>` : ''}
<select class="inp rv-sel" data-rv-move="${f.id}" aria-label="Move to another patient"><option value="">${f.booking_id ? 'Reassign…' : 'Choose the patient…'}</option>${opts}</select>
<button type="button" class="btn warn sm" data-act="rv-no" data-rid="${f.id}">Reject</button>
</div></div></li>`;
  }
  function renderReview() {
    const card = $('#revCard'); if (!card) return;
    const files = REVQ.files || [];
    card.hidden = !files.length;
    if (!files.length) return;
    const pend = files.filter((f) => f.review === 'pending'), held = files.filter((f) => f.review === 'held');
    $('#revH').textContent = `Reports to approve (${pend.length})`;
    $('#rvAll').textContent = revPicked.size ? `Approve ticked ✅ (${revPicked.size})` : 'Tick ✅ rows to approve together';
    $('#rvAll').disabled = !revPicked.size;
    $('#revList').innerHTML = `<ul class="rv-l0">${pend.map(revRow).join('')}</ul>${held.length ? `<h3 class="rv-sub">Interim – waiting for the final report (${held.length})</h3><ul class="rv-l0">${held.map(revRow).join('')}</ul>` : ''}`;
  }
  $('#revList').addEventListener('change', async (e) => {
    const ck = e.target.closest('[data-rv]');
    if (ck) { const id = Number(ck.dataset.rv); ck.checked ? revPicked.add(id) : revPicked.delete(id); renderReview(); return; }
    const sd = e.target.closest('[data-rv-send]');
    if (sd) { revSend.set(Number(sd.dataset.rvSend), sd.value); return; }
    const sel = e.target.closest('[data-rv-move]');
    if (sel && sel.value) revAct(Number(sel.dataset.rvMove), 'reassign', { booking_id: sel.value });
  });
  async function revAct(rid, action, extra = {}) {
    try { await post(`/api/admin/review/${rid}`, { action, ...extra }); await refreshAll(); toast({ reassign: 'Moved – check it again before approving', hold: 'Kept back – waiting for the final report', reject: 'Rejected – the centre was told' }[action] || 'Done'); }
    catch (e) { toast(e.message); await loadReview().catch(() => {}); }
  }
  // approve one report: anything that isn't a clean match needs a short reason (kept in History)
  async function revApprove(rid, bulk) {
    const f = REVQ.files.find((x) => x.id === rid); if (!f) return null;
    let note = '';
    if (!bulk && !revClean(f)) {
      const m = f.match || {};
      if (m.interim && m.status === 'ok' && f.centre_ok !== 'unknown' && !(m.best && m.best !== f.booking_id)) {
        if (!confirm(`Send this INTERIM report to ${f.patient} now?${m.pending_tests ? `\n${m.pending_tests} test(s) are still processing.` : ''}`)) return null;
      } else {
        note = prompt(`This report isn't a clean match:\n• ${(m.reasons || ['AI check not available']).join('\n• ')}\n\nYou've opened the PDF and it's ${f.patient}'s report? Write why (kept in History):`, '');
        if (note == null) return null;
        if (note.trim().length < 3) { toast('Please write a short reason'); return null; }
      }
    }
    const canSend = isOp() || (WA && WA.auto);
    const r = await post(`/api/admin/review/${rid}`, { action: 'approve', note, send: bulk && !canSend ? false : undefined, smart: sendChoice(f) === 'smart' });
    if (r.send && r.send.manual && !bulk) { // manual sending: WhatsApp opens with the text, attach the PDF there
      const b = findB(r.booking_id);
      openWhatsApp(r.phone, r.text);
      if (b) await post(`/api/admin/bookings/${r.booking_id}/sent`, { kind: 'report', reportIds: [rid] });
      if (sendChoice(f) === 'smart') toast('Tip: tell the patient their smart report is on drsarwantests.com/reports/');
    }
    return r;
  }
  async function revApproveOne(rid) {
    try {
      const r = await revApprove(rid, false); if (!r) return;
      revPicked.delete(rid); await refreshAll();
      toast(r.send && r.send.sent ? 'Approved ✓ The patient was told on WhatsApp' : r.send && r.send.queued ? "Approved ✓ Couldn't send on WhatsApp – passed to the admin" : r.send && r.send.manual ? 'Approved ✓ Attach the PDF in WhatsApp and send' : 'Approved ✓');
    } catch (e) { toast(e.message); await loadReview().catch(() => {}); }
  }
  async function revApproveAll() {
    const ids = [...revPicked].filter((id) => REVQ.files.some((f) => f.id === id && revClean(f)));
    if (!ids.length) return;
    if (!confirm(`Approve ${ids.length} report${ids.length === 1 ? '' : 's'} and send ${ids.length === 1 ? 'it' : 'them'} to the patient${ids.length === 1 ? '' : 's'}?`)) return;
    let ok = 0, held = 0; const errs = [];
    for (const id of ids) {
      try { const r = await revApprove(id, true); if (r) { ok++; if (r.send && r.send.held) held++; revPicked.delete(id); } }
      catch (e) { const f = REVQ.files.find((x) => x.id === id); errs.push(`${f ? f.patient : id}: ${e.message}`); }
    }
    await refreshAll();
    toast(`${ok} approved ✓${held ? ` · WhatsApp is on manual – send ${held === 1 ? 'it' : 'them'} from each booking's Reports` : ''}${errs.length ? ` · ${errs.length} not approved: ${errs[0]}` : ''}`);
  }

  // ================= INBOX =================
  const IB = { chats: [], filter: 'all', q: '', phone: null, chat: null, lastId: 0, file: null, imgs: {} };
  const ROLE_N = { patient: 'Patient', centre: 'Centre', team: 'Team' };
  const BY_N = { auto: 'Automatic message', bot: 'Bot', team: 'Team', hand: 'Sent by hand from your own WhatsApp' };
  const initials = (c) => (c.role === 'centre' ? 'C' : c.role === 'team' ? 'T' : (String(c.name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || '#')).toUpperCase();
  const ibTime = (iso) => {
    const d = new Date(iso), today = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }), dd = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
    return dd === today ? d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  };
  async function loadChats() {
    const r = await api('/api/admin/wa/chats');
    IB.chats = r.chats;
    const n = r.chats.filter((c) => c.unread > 0).length;
    $('#inboxN').hidden = !n; $('#inboxN').textContent = n;
    if (tab === 'inbox') renderChatList();
  }
  function renderChatList() {
    const q = IB.q.toLowerCase().replace(/\s+/g, '');
    const list = IB.chats.filter((c) => (IB.filter === 'all' || (IB.filter === 'unread' ? c.unread > 0 : IB.filter === 'notsent' ? c.notsent > 0 : c.role === IB.filter))
      && (!q || (c.name + c.wa_name + c.phone + c.bookings.map((b) => b.id).join('')).toLowerCase().replace(/\s+/g, '').includes(q)));
    $('#ibItems').innerHTML = list.length ? list.map((c) => {
      const l = c.last || {};
      const pre = l.dir === 'out' ? (l.by_who === 'team' ? 'You: ' : '↪ ') : '';
      return `<button type="button" class="ib-it${c.unread ? ' unread' : ''}" data-ph="${c.phone}" ${c.phone === IB.phone ? 'aria-current="true"' : ''}>
<span class="ib-av ${c.role}">${esc(initials(c))}</span>
<span style="min-width:0"><b>${esc(c.name || '+91 ' + c.phone)}</b><small>${l.status === 'failed' ? '⚠ Not sent · ' : ''}${esc(pre + String(l.body || '').split('\n')[0])}</small></span>
<span class="ib-r">${l.at ? ibTime(l.at) : ''}${c.unread ? `<span class="ib-badge">${c.unread}</span>` : c.role !== 'patient' ? `<span>${ROLE_N[c.role]}</span>` : ''}</span></button>`;
    }).join('') : `<p class="meta" style="padding:16px">${IB.chats.length ? 'No chats match.' : 'No WhatsApp messages yet. They appear here as soon as someone writes to +91 98180 28755 or we send them a message.'}</p>`;
  }
  $('#ibItems').onclick = (e) => { const b = e.target.closest('[data-ph]'); if (b) openChat(b.dataset.ph); };
  $('#ibSearch').oninput = (e) => { IB.q = e.target.value; renderChatList(); };
  $('#ibFilt').onclick = (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    IB.filter = b.dataset.f; $$('#ibFilt [data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderChatList();
  };
  $('#ibNew').onsubmit = (e) => {
    e.preventDefault();
    const ph = $('#ibNewPh').value.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(ph)) return toast('Enter a 10-digit mobile number');
    $('#ibNewPh').value = ''; openChat(ph);
  };
  async function openChat(phone, keep) {
    const r = await api(`/api/admin/wa/chats/${phone}`);
    const changed = IB.phone !== phone;
    IB.phone = phone; IB.chat = r;
    const c = IB.chats.find((x) => x.phone === phone); if (c) c.unread = 0;
    $('#ib').classList.add('open');
    if (changed || !keep) { IB.file = null; renderChat(); } else renderChatBody();
    renderChatList();
    const n = IB.chats.filter((x) => x.unread > 0).length; $('#inboxN').hidden = !n; $('#inboxN').textContent = n;
  }
  function renderChat() {
    const w = IB.chat.who;
    const bk = w.bookings.map((b) => { const st = stOf(b) || {}; return `<button type="button" data-bk="${b.id}" style="background:${st.bg || '#eef1f4'};color:${st.fg || '#3b4a68'}" title="${esc(st.label || b.status)} · ${esc(b.date || '')}">${esc(b.id)}</button>`; }).join('');
    $('#ibChat').innerHTML = `<div class="ib-head"><button type="button" class="ibtn ib-back" data-ib="back" aria-label="Back to chats">‹</button>
<span class="ib-av ${w.role}">${esc(initials(w))}</span>
<div class="ib-who"><b>${esc(w.name || '+91 ' + w.phone)}</b><small>+91 ${esc(w.phone)} · ${ROLE_N[w.role]}${w.wa_name && w.wa_name !== w.name ? ` · WhatsApp name: ${esc(w.wa_name)}` : ''}${w.opted_out ? ' · replied STOP (no reminders)' : ''}</small></div>
<div class="ib-bk">${bk}</div></div>
<div class="ib-msgs" id="ibMsgs"></div>
<div id="ibNote"></div>
<div class="ib-fchip" id="ibFile" hidden></div>
<form class="ib-comp" id="ibComp">
<label class="ibtn ib-attach" title="Attach a PDF or photo" aria-label="Attach a PDF or photo">📎<input type="file" id="ibFileIn" accept="application/pdf,image/jpeg,image/png"></label>
<textarea id="ibText" rows="1" placeholder="Type a message" aria-label="Message"></textarea>
<button class="btn" type="submit" id="ibSend">Send</button></form>`;
    renderChatBody(true);
    const ta = $('#ibText');
    ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ibComp').requestSubmit(); } };
    $('#ibFileIn').onchange = (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      if (!/^(application\/pdf|image\/(jpeg|png))$/.test(f.type)) return toast('You can send a PDF or a JPG/PNG photo');
      if (f.size > 10 * 1024 * 1024) return toast('Files can be up to 10 MB');
      IB.file = f; showFileChip();
    };
    $('#ibComp').onsubmit = sendChat;
    $('#ibMsgs').onclick = async (e) => {
      const sk = e.target.closest('[data-ib-skip]');
      if (sk) {
        try { await post(`/api/admin/wa/outbox/${sk.dataset.ibSkip}`, { action: 'dismiss' }); await openChat(IB.chat.who.phone, true); loadChats().catch(() => {}); refreshAll().catch(() => {}); toast('Marked not needed'); }
        catch (err) { toast(err.message); }
        return;
      }
      const hb = e.target.closest('[data-ib-hand]'); if (!hb) return;
      const m = IB.chat.messages.find((x) => x.wa_id === 'fail-' + hb.dataset.ibHand); if (!m) return;
      openWhatsApp(IB.chat.who.phone, String(m.body || '').split('\n⚠ Not sent: ')[0]);
      try { await post(`/api/admin/wa/outbox/${hb.dataset.ibHand}`, { action: 'done' }); await openChat(IB.chat.who.phone, true); loadChats().catch(() => {}); refreshAll().catch(() => {}); toast('Opened in WhatsApp – marked as sent'); }
      catch (err) { toast(err.message); }
    };
    if (window.matchMedia('(min-width: 821px)').matches) ta.focus();
  }
  function showFileChip() {
    const el = $('#ibFile'); el.hidden = !IB.file;
    if (IB.file) { el.innerHTML = `${IB.file.type === 'application/pdf' ? '📄' : '📷'} ${esc(IB.file.name)} <button type="button" class="ibtn xs" data-ib="nofile" aria-label="Remove file">✕</button>`; }
  }
  function renderChatBody(scroll) {
    const box = $('#ibMsgs'); if (!box) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const msgs = IB.chat.messages;
    let day = '';
    box.innerHTML = msgs.length ? msgs.map((m) => {
      const d = new Date(m.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
      const sep = d !== day ? `<div class="ib-day">${d}</div>` : ''; day = d;
      const t = new Date(m.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
      const tick = m.dir === 'out' ? (m.status === 'hand' ? ' ✋' : m.status === 'read' ? '<span class="tick read">✓✓</span>' : m.status === 'delivered' ? '<span class="tick">✓✓</span>' : m.status === 'failed' ? ' ⚠' : '<span class="tick">✓</span>') : '';
      // an automatic message that couldn't be sent: "Not sent" + why, and (admin) Send by hand
      const notSent = /^fail-\d+$/.test(m.wa_id || '');
      if (notSent) {
        const [text, why] = String(m.body || '').split('\n⚠ Not sent: ');
        const st = m.status === 'resent' ? '<b class="m-ok">Sent by hand later ✓</b>' : m.status === 'dismissed' ? '<b>Marked not needed</b>' : `<b>⚠ Not sent</b>${why ? ` – ${esc(why)}` : ''}`;
        const btn = m.status === 'failed' && !isOp() ? `<button type="button" class="btn ghost sm ib-hand" data-ib-hand="${esc(m.wa_id.slice(5))}">Send by hand</button><button type="button" class="lnk-b ib-hand" data-ib-skip="${esc(m.wa_id.slice(5))}">Not needed</button>` : '';
        return `${sep}<div class="ib-m out auto${m.status === 'failed' ? ' failed' : ' notsent'}"><span class="ib-by">Automatic message · not delivered by the API</span>${esc(text)}<span class="ib-ns">${st}${btn}</span><span class="ib-t">${t}</span></div>`;
      }
      const isImg = m.media_id && (m.media_type === 'image' || /^image\//.test(m.media_type || '') || m.type === 'image' || m.type === 'sticker');
      const media = m.media_id ? (isImg ? `<img data-img="${m.id}" alt="Photo">` : `<button type="button" class="ib-file" data-file="${m.id}">${m.type === 'audio' ? '🎤' : m.type === 'video' ? '🎬' : '📄'} Open ${esc(m.media_name || m.type)}</button>`) : '';
      const hideBody = m.media_id && /^(📷 Photo|📄 Document|🎤 Voice message|🎬 Video|Sticker)$/.test(m.body || '') || (m.media_name && m.body === `📄 ${m.media_name}`);
      return `${sep}<div class="ib-m ${m.dir} ${m.by_who || ''}${m.status === 'failed' ? ' failed' : ''}">${m.dir === 'out' ? `<span class="ib-by">${BY_N[m.by_who] || 'Sent'}</span>` : ''}${media}${hideBody ? '' : esc(m.body || '')}<span class="ib-t">${t}${tick}</span></div>`;
    }).join('') : '<p class="meta" style="margin:auto;text-align:center">No messages with this number yet.</p>';
    box.querySelectorAll('img[data-img]').forEach(loadImg);
    if (scroll || atEnd) box.scrollTop = box.scrollHeight;
    IB.lastId = msgs.length ? msgs[msgs.length - 1].id : 0;
    // notes: 24-hour window and bot pause
    const w = IB.chat.who, notes = [];
    if (w.human_until) notes.push(`<div class="ib-note paused">🤫 The bot is quiet in this chat until ${new Date(w.human_until).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })} because you're replying. They can still type <b>menu</b>. <button type="button" class="btn ghost sm" data-ib="bot-on">Let the bot answer again</button></div>`);
    if (!IB.chat.ready) notes.push('<div class="ib-note">The WhatsApp API isn\'t set up yet (Admin → WhatsApp), so you can read but not send.</div>');
    else if (!w.open) notes.push(`<div class="ib-note">${w.last_in_at ? `Last message from them: ${when(w.last_in_at)}. ` : 'They haven\'t written to us yet. '}WhatsApp only allows a free message within 24 hours of their last message, so you can't type here right now. Use the message buttons on their booking (approved templates), or <a href="https://wa.me/91${w.phone}" target="_blank" rel="noopener">open in your own WhatsApp</a>.</div>`);
    $('#ibNote').innerHTML = notes.join('');
    const can = IB.chat.ready && w.open;
    $('#ibText').disabled = !can; $('#ibSend').disabled = !can; $('#ibFileIn').disabled = !can;
    $('#ibText').placeholder = can ? 'Type a message' : 'Replies are possible once they message us';
  }
  async function mediaBlob(id) {
    if (IB.imgs[id]) return IB.imgs[id];
    const r = await fetch(`/api/admin/wa/media/${id}`, { headers: { 'x-session': KEY } });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Could not open the file'); }
    return (IB.imgs[id] = URL.createObjectURL(await r.blob()));
  }
  function loadImg(img) { mediaBlob(img.dataset.img).then((u) => (img.src = u)).catch(() => img.replaceWith(Object.assign(document.createElement('small'), { className: 'meta', textContent: 'Photo no longer available' }))); }
  async function sendChat(e) {
    e.preventDefault();
    const text = $('#ibText').value.trim();
    if (!text && !IB.file) return;
    $('#ibSend').disabled = true;
    try {
      let r;
      if (IB.file) {
        const fd = new FormData(); fd.append('text', text); fd.append('file', IB.file);
        r = await fetch(`/api/admin/wa/chats/${IB.phone}`, { method: 'POST', headers: { 'x-session': KEY }, body: fd });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not send');
      } else await post(`/api/admin/wa/chats/${IB.phone}`, { text });
      $('#ibText').value = ''; $('#ibText').style.height = ''; IB.file = null; showFileChip();
      await openChat(IB.phone, true); $('#ibMsgs').scrollTop = $('#ibMsgs').scrollHeight;
      loadChats().catch(() => {});
    } catch (err) { toast(err.message); } finally { $('#ibSend').disabled = !(IB.chat && IB.chat.ready && IB.chat.who.open); }
  }
  $('#ibChat').onclick = async (e) => {
    const a = e.target.closest('[data-ib]'), f = e.target.closest('[data-file]'), im = e.target.closest('img[data-img]'), bk = e.target.closest('[data-bk]');
    try {
      if (a && a.dataset.ib === 'back') { $('#ib').classList.remove('open'); IB.phone = null; renderChatList(); }
      else if (a && a.dataset.ib === 'nofile') { IB.file = null; showFileChip(); }
      else if (a && a.dataset.ib === 'bot-on') { await post(`/api/admin/wa/chats/${IB.phone}/bot`, { pause: false }); await openChat(IB.phone, true); toast('The bot will answer this chat again'); }
      else if (f || im) { const w = window.open('', '_blank'); try { const u = await mediaBlob((f || im).dataset.file || (f || im).dataset.img); if (w) w.location = u; else location.href = u; } catch (err) { if (w) w.close(); throw err; } }
      else if (bk) { if (findB(bk.dataset.bk)) openDetail(bk.dataset.bk); else toast(`${bk.dataset.bk} is older than the bookings list – search it in Bookings`); }
    } catch (err) { toast(err.message); }
  };
  setInterval(() => {
    if (!KEY || document.hidden || tab !== 'inbox') return;
    loadChats().then(() => {
      const c = IB.phone && IB.chats.find((x) => x.phone === IB.phone);
      if (c && c.last && c.last.id !== IB.lastId) openChat(IB.phone, true).catch(() => {});
    }).catch(() => {});
  }, 12000);

  // ================= WHATSAPP =================
  // live = background refresh: update status and message lists only, never the fields someone may be typing in
  async function loadWa(live) {
    WA = await api('/api/admin/wa');
    renderWaBanner();
    if (tab === 'wa') renderWa(live === true);
  }
  function renderWaBanner() {
    const el = $('#waBanner'); if (!el || !WA) return;
    const n = WA.failed.length;
    el.classList.toggle('down', WA.down);
    el.hidden = !n && !WA.down;
    el.innerHTML = `<span>${WA.down ? `⚠ <b>WhatsApp API paused</b> – ${esc(WA.settings.wa_down_reason || '')}. Messages are waiting to be sent by hand. ` : ''}${n ? `✋ <b>${n} WhatsApp message${n === 1 ? '' : 's'}</b> couldn't be sent automatically.` : ''}</span><button type="button" class="btn sm" data-act="wa-open">Open in Inbox</button>`;
  }
  const META_ST = { APPROVED: ['Approved ✓', 'st-confirmed'], PENDING: ['Waiting for WhatsApp', 'st-pending'], IN_APPEAL: ['In appeal', 'st-pending'], REJECTED: ['Rejected', 'st-no_show'], PAUSED: ['Paused', 'st-no_show'], DISABLED: ['Disabled', 'st-no_show'] };
  const ROLE_T = { patient: 'Patient', centre: 'Collection centre', team: 'Our team' };
  const OUT_ST = { sent: ['Sent', 'st-collected'], delivered: ['Delivered', 'st-confirmed'], read: ['Read ✓✓', 'st-confirmed'], failed: ['Failed', 'st-no_show'], manual: ['Sent by hand', 'st-completed'], dismissed: ['Not needed', 'st-cancelled'] };
  function renderWa(live) {
    if (!WA) return;
    const S = WA.settings;
    if (!live && !waDirty) {
      $('#waMode').value = S.wa_mode; $('#waPhoneId').value = S.wa_phone_id || ''; $('#waWaba').value = S.wa_waba_id || '';
      $('#waTeam').value = S.team_numbers || ''; $('#waAutoRep').checked = S.auto_reports === '1';
      $('#waAiModel').value = S.ai_model || ''; $('#waAiModel').placeholder = WA.ai_model_default || 'claude-sonnet-5-5';
    }
    $('#waAiKey').innerHTML = WA.secrets.AI_KEY ? `<b style="color:#17694a">✓ ${esc(WA.secrets.AI_KEY)} (Claude)</b>` : '<b style="color:#a33a1f">✗ ANTHROPIC_API_KEY – reports are checked by hand</b>';
    const st = WA.down ? ['API paused', 'st-no_show'] : WA.auto ? ['Automatic – on', 'st-confirmed'] : WA.ready ? ['Ready · manual mode', 'st-pending'] : ['Manual (API not set up)', 'st-cancelled'];
    $('#waState').className = 'pill ' + st[1]; $('#waState').textContent = st[0];
    $('#waResume').hidden = !WA.down;
    const sec = (k) => (WA.secrets[k] ? `<b style="color:#17694a">✓ ${k}</b>` : `<b style="color:#a33a1f">✗ ${k}</b>`);
    $('#waSetup').innerHTML = `Cloudflare secrets: ${sec('WA_TOKEN')} · ${sec('WA_APP_SECRET')} · ${sec('WA_VERIFY_TOKEN')}<br>
Webhook URL for Meta → WhatsApp → Configuration: <code>${esc(WA.webhook)}</code> (verify token = your WA_VERIFY_TOKEN; subscribe to <b>messages</b>)${WA.down ? `<br><b style="color:#a33a1f">Paused: ${esc(S.wa_down_reason)}</b>` : ''}`;
    if (!live) renderWaEdit();
    $('#waRecent').innerHTML = WA.recent.length ? WA.recent.map((o) => `<tr><td>${when(o.created_at)}</td><td>${o.booking_id ? esc(o.booking_id) : ''}${o.patient ? `<small>${esc(o.patient)}</small>` : ''}</td><td>${esc(MSG[o.kind] || o.kind)}</td>
<td>${esc(ROLE_T[o.to_role] || '')}<small>${o.to_phone ? '+91 ' + esc(o.to_phone) : ''}</small></td><td><span class="pill ${(OUT_ST[o.status] || ['', ''])[1]}" style="margin:0">${(OUT_ST[o.status] || [o.status])[0]}</span>${o.error && o.status === 'failed' ? `<small>${esc(o.error)}</small>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="5" class="meta">No messages sent through the API yet.</td></tr>';
  }
  // message texts + menus (editable) – drawn only when the tab opens or after a save
  function renderWaEdit() {
    $('#waVars').innerHTML = WA.vars.map(([k, d]) => `<code>{{${k}}}</code> ${esc(d)}`).join(' · ');
    $('#waTexts').innerHTML = WA.templates.map((t) => {
      const ms = t.meta === false ? ['Only inside an open chat', 'st-cancelled'] : META_ST[t.wa_status] || ['Not sent for approval', 'st-cancelled'];
      const waiting = t.nx_name && t.nx_body === t.body && ['PENDING', 'IN_APPEAL'].includes(t.nx_status);
      const changed = t.wa_body && t.wa_body !== t.body && t.meta !== false && !waiting;
      return `<div class="wa-t" data-key="${t.key}"><div class="wa-t-h"><div><b>${esc(t.label)}</b> <span class="meta">→ ${ROLE_T[t.to]}${t.buttons.length ? ' · buttons: ' + t.buttons.map((x) => esc(x.text)).join(', ') : ''}</span></div>
<span><span class="pill ${ms[1]}" style="margin:0">${ms[0]}</span>${t.wa_name && t.meta !== false ? ` <code class="meta">${t.wa_name}</code>` : ''}</span></div>
${t.wa_reason ? `<p class="err" style="margin:6px 0 0">WhatsApp: ${esc(t.wa_reason)}</p>` : ''}${waiting ? `<p class="meta" style="margin:6px 0 0;color:#2a4a8a">New wording sent to WhatsApp as <code>${esc(t.nx_name)}</code> – waiting for approval. The approved version keeps going out until then; the new one takes over by itself.</p>` : ''}${t.nx_status === 'REJECTED' && t.nx_body === t.body ? `<p class="err" style="margin:6px 0 0">WhatsApp turned down the new wording (${esc(t.nx_name)})${t.nx_reason ? ': ' + esc(t.nx_reason) : ''}. Change the text and it's sent again automatically.</p>` : ''}${changed ? '<p class="meta" style="margin:6px 0 0;color:#8a5a00">Edited since it was sent for approval – it goes to WhatsApp for approval automatically within 30 minutes; the approved version is used until then.</p>' : ''}
<textarea class="inp" data-body="${t.key}" spellcheck="true">${esc(t.body)}</textarea>
<div class="acts"><button type="button" class="btn sm" data-act="wa-tsave" data-key="${t.key}">Save text</button>${t.custom ? `<button type="button" class="btn ghost sm" data-act="wa-treset" data-key="${t.key}">Back to default</button>` : ''}
${t.meta !== false ? `<button type="button" class="btn ghost sm" data-act="wa-submit" data-key="${t.key}">${t.wa_id ? 'Send again for approval' : 'Send for approval'}</button>` : ''}<span class="meta" data-tmsg="${t.key}"></span></div></div>`;
    }).join('');
    // menus
    $('#waMenus').innerHTML = Object.keys(WA.actions).map((role) => {
      const items = WA.menus.filter((m) => m.role === role);
      Object.keys(WA.actions[role]).forEach((a) => { if (!items.some((m) => m.action === a)) items.push({ role, action: a, title: WA.actions[role][a], description: '', active: 0 }); });
      return `<div class="wa-menu" data-role="${role}"><b>${ROLE_T[role]} menu</b>${items.map((m) => `<div class="wa-mi" data-action="${m.action}">
<input type="checkbox" ${m.active ? 'checked' : ''} aria-label="Show this option" style="margin-top:9px">
<div style="display:flex;flex-direction:column;gap:4px"><input class="inp mt" maxlength="24" value="${esc(m.title)}" aria-label="Title"><input class="inp md" maxlength="72" value="${esc(m.description || '')}" placeholder="Short description" aria-label="Description"><small class="meta">Does: ${esc(WA.actions[role][m.action])}</small></div>
<div class="mv"><button type="button" class="ibtn" data-act="wa-mup" aria-label="Move up">↑</button><button type="button" class="ibtn" data-act="wa-mdown" aria-label="Move down">↓</button></div></div>`).join('')}
<div style="margin-top:10px;display:flex;gap:8px;align-items:center"><button type="button" class="btn sm" data-act="wa-msave" data-role="${role}">Save ${ROLE_T[role].toLowerCase()} menu</button><span class="meta" data-mmsg="${role}"></span></div></div>`;
    }).join('');
  }
  // once something is changed in the settings form, nothing overwrites it until it's saved
  $('#waForm').addEventListener('input', () => { waDirty = true; $('#waErr').textContent = 'Not saved yet – press Save.'; });
  $('#waForm').addEventListener('change', () => { waDirty = true; $('#waErr').textContent = 'Not saved yet – press Save.'; });
  $('#waForm').onsubmit = async (e) => {
    e.preventDefault(); $('#waErr').textContent = '';
    const fd = Object.fromEntries(new FormData($('#waForm')).entries());
    fd.auto_reports = $('#waAutoRep').checked;
    $('#waSave').disabled = true;
    try { await post('/api/admin/wa/settings', fd); waDirty = false; await loadWa(); toast(fd.wa_mode === 'auto' ? 'Saved – sending is now Automatic' : 'WhatsApp settings saved'); }
    catch (err) { $('#waErr').textContent = err.message; } finally { $('#waSave').disabled = false; }
  };
  async function waAct(a, el) {
    const key = el.dataset.key, msgEl = key ? $(`[data-tmsg="${key}"]`) : null;
    try {
      if (a === 'wa-test') { const r = await post('/api/admin/wa/test', {}); toast(`Connected ✓ ${r.phone.display_phone_number || ''} · ${r.phone.verified_name || ''} · quality ${r.phone.quality_rating || '—'}`); await loadWa(); }
      else if (a === 'wa-resume') { await post('/api/admin/wa/settings', { resume: true }); await loadWa(); toast('API resumed'); }
      else if (a === 'wa-aitest') {
        toast('Claude is reading the newest report… (up to a minute)');
        const r = await post('/api/admin/wa/ai-test', {});
        if (!r.ok) { alert(`AI check failed (${r.model}):\n${r.error}`); return; }
        const p = r.read.people[0];
        alert(`AI check works ✓ (${r.model}, ${r.seconds}s)\n\nReport: ${r.file}\nPatient on the report: ${p ? `${p.name}${p.age != null ? ', ' + p.age + 'y' : ''}${p.gender && p.gender !== 'unknown' ? ', ' + p.gender : ''} (on ${p.pages} of ${r.read.pages} pages)` : 'not found'}${r.read.people.length > 1 ? `\n⚠ ${r.read.people.length} different patients in this PDF` : ''}\nBooking: ${r.booking_name || '-'}${r.read.name_fit ? ` → name ${r.read.name_fit}` : ''}\nIDs: ${r.read.ids.map((x) => `${x.label} ${x.value}`).join(' · ') || 'none'}${r.read.vial_found != null ? `\nVial ${r.booking_vial} ${r.read.vial_found ? 'found ✓' : 'not found'}` : ''}\nStatus: ${r.read.status}${r.read.pending_tests ? ` (${r.read.pending_tests} pending)` : ''} · ${r.read.tests} tests · lab: ${r.read.lab || '-'}`);
      }
      else if (a === 'wa-sync') { const r = await post('/api/admin/wa/sync', {}); await loadWa(); toast(`Approvals checked (${r.found} found on WhatsApp)`); }
      else if (a === 'wa-tsave') { await post(`/api/admin/wa/templates/${key}`, { body: $(`[data-body="${key}"]`).value }); await loadWa(); toast('Text saved'); }
      else if (a === 'wa-treset') { if (!confirm('Go back to the default text?')) return; await api(`/api/admin/wa/templates/${key}`, { method: 'DELETE' }); await loadWa(); toast('Default text restored'); }
      else if (a === 'wa-submit') {
        const body = $(`[data-body="${key}"]`).value, t = WA.templates.find((x) => x.key === key);
        if (body !== t.body) await post(`/api/admin/wa/templates/${key}`, { body });
        if (msgEl) msgEl.textContent = 'Sending…';
        const r = await post(`/api/admin/wa/templates/${key}/submit`, {}); await loadWa(); toast(`Sent for approval – status: ${r.status}`);
      } else if (a === 'wa-mup' || a === 'wa-mdown') {
        const row = el.closest('.wa-mi'), sib = a === 'wa-mup' ? row.previousElementSibling : row.nextElementSibling;
        if (sib && sib.classList.contains('wa-mi')) (a === 'wa-mup' ? sib.before(row) : sib.after(row));
      } else if (a === 'wa-msave') {
        const role = el.dataset.role, box = $(`.wa-menu[data-role="${role}"]`);
        const items = $$('.wa-mi', box).map((r) => ({ action: r.dataset.action, title: $('.mt', r).value.trim(), description: $('.md', r).value.trim(), active: $('input[type=checkbox]', r).checked }));
        await post('/api/admin/wa/menu', { role, items }); await loadWa(); toast('Menu saved');
      } else if (a === 'wa-hand' || a === 'wa-dismiss') {
        const f = WA.failed.find((x) => x.id === Number(el.dataset.oid)); if (!f) return;
        if (a === 'wa-hand') openWhatsApp(f.to_phone, f.text);
        await post(`/api/admin/wa/outbox/${f.id}`, { action: a === 'wa-hand' ? 'done' : 'dismiss' });
        await Promise.all([loadWa(true), load()]); toast(a === 'wa-hand' ? 'Opened in WhatsApp – marked as sent' : 'Removed');
      } else if (a === 'wa-open') { IB.filter = 'notsent'; $$('#ibFilt [data-f]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.f === 'notsent')); showTab('inbox'); }
    } catch (err) { if (msgEl) msgEl.textContent = ''; toast(err.message); }
  }

  // ---------- hover / focus tooltip for anything with data-tip (fixed position, so tables don't clip it) ----------
  const tipEl = $('#tip');
  function showTip(el) {
    tipEl.innerHTML = (el.dataset.tipTitle ? `<b>${esc(el.dataset.tipTitle)}</b>` : '') + esc(el.dataset.tip).split('\n').map((l) => `<div>${l}</div>`).join('');
    const nl = String(el.dataset.tip || '').split('\n').length; // long lists (e.g. a package's tests) spread over columns
    tipEl.classList.toggle('cols', nl > 12); tipEl.classList.toggle('c3', nl > 30);
    tipEl.hidden = false;
    const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const top = r.bottom + 8 + h > window.innerHeight ? Math.max(8, r.top - h - 8) : r.bottom + 8;
    tipEl.style.left = left + 'px'; tipEl.style.top = top + 'px';
  }
  const hideTip = () => { tipEl.hidden = true; };
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el); });
  document.addEventListener('mouseout', (e) => { const el = e.target.closest('[data-tip]'); if (el && !el.contains(e.relatedTarget)) hideTip(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) showTip(el); else hideTip(); });
  document.addEventListener('scroll', hideTip, true);

  // ---------- one click handler for every action (list, calendar, panels, dialogs) ----------
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) { $('#' + c.dataset.close).close(); return; }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) { const row = e.target.closest('tr[data-row]'); if (row && !e.target.closest('a,button,select,input')) openDetail(row.dataset.row); return; }
    if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
    const a = el.dataset.act, id = el.dataset.id;
    if (a === 'status') setStatus(id, el.dataset.st);
    else if (a === 'details') openDetails(id);
    else if (a === 'markpaid') { const b = findB(id); if (b && confirm(`${b.status === 'payment_submitted' ? 'Confirm the payment for' : 'Mark as paid:'} ${b.name}, ${money(b.amount)}?\n\nOnly do this after you have checked that the money has reached our account. The booking is then confirmed and you choose the collection centre.`)) setStatus(id, 'confirmed'); }
    else if (a === 'shot') viewShot(id);
    else if (a === 'wa') sendWa(id, el.dataset.kind);
    else if (a === 'collect') openVial(id, false);
    else if (a === 'vial-edit') { if (isOp()) toast('Only an admin can change a confirmed vial number'); else openVial(id, true); }
    else if (a === 'reports') openReports(id);
    else if (a === 'steps') openSteps(id);
    else if (a === 'step') runStep(id, el.dataset.key);
    else if (a === 'step-mark') markStep(id, el.dataset.kind, false);
    else if (a === 'step-unmark') markStep(id, el.dataset.kind, true);
    else if (a === 'rp-view') viewReportFile(Number(el.dataset.rid));
    else if (a === 'rv-ok') revApproveOne(Number(el.dataset.rid));
    else if (a === 'sm-view') previewSmart(id);
    else if (a === 'sm-build') smartAct(id, 'build');
    else if (a === 'sm-hide') { if (confirm('Hide the smart report from the patient? They keep the lab PDF.')) smartAct(id, 'unrelease'); }
    else if (a === 'rv-all') revApproveAll();
    else if (a === 'rv-hold') revAct(Number(el.dataset.rid), 'hold');
    else if (a === 'rv-move') revAct(Number(el.dataset.rid), 'reassign', { booking_id: el.dataset.to });
    else if (a === 'rv-no') { const note = prompt('Why is this report rejected? The centre gets this message on WhatsApp, e.g. "Wrong patient – this is Sunita Devi\'s report".', ''); if (note != null) { if (note.trim().length < 3) toast('Please write a short reason'); else revAct(Number(el.dataset.rid), 'reject', { note }); } }
    else if (a === 'rp-del') deleteReportFile(Number(el.dataset.rid));
    else if (a === 'tests-edit') { const b = findB(id); if (b) openForm('tests', b); }
    else if (a.startsWith('wa-')) waAct(a, el);
    else if (a === 'pkg-add') openPkg(null);
    else if (a === 'assign-open') openAssign(id);
    else if (a === 'lt-add') openLabTest(null);
    else if (a === 'lt-edit') openLabTest(Number(el.dataset.tid));
    else if (a === 'del-booking') {
      const b = findB(id);
      if (!confirm(`Delete ${id}${b ? ' (' + b.name + ')' : ''} permanently?\n\nThe booking, its payments, receipt, messages and reports are removed for good. This can't be undone. For a real booking, use Cancel instead.`)) return;
      api(`/api/admin/bookings/${id}`, { method: 'DELETE' }).then(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); toast('Booking deleted'); return refreshAll(); })
        .catch((err) => toast(err.message));
    }
    else if (a === 'centre-add') openCentre(null);
    else if (a === 'centre-edit') openCentre(Number(el.dataset.cid));
    else if (a === 'centre-num-add') addNumRow({}, true);
    else if (a === 'centre-num-del') { el.closest('.num-row').remove(); }
    else if (a === 'users-role') { userRole = el.dataset.role; renderUsersHead(); loadUsers().catch((x) => toast(x.message)); }
    else if (a === 'user-add') openUser(null);
    else if (a === 'user-edit') openUser(Number(el.dataset.uid));
    else if (a === 'user-genpw') { $('#uPw').value = genPw(); }
    else if (a === 'pkg-edit') openPkg(Number(el.dataset.pid));
    else if (a === 'pay-check') payCheck(Number(el.dataset.pid), el);
    else if (a === 'pay-del') payDel(Number(el.dataset.pid));
    else if (a === 'move') { const b = findB(id); if (b) openForm('move', b); }
    else if (a === 'add') openForm('add', { date: el.dataset.date || (tab === 'calendar' ? cal.anchor : ist()), slot: el.dataset.slot });
    else if (a === 'block') block(el.dataset.date, el.dataset.slot, true);
    else if (a === 'unblock') block(el.dataset.date, el.dataset.slot, false);
    else if (a === 'slotlist') { tip.hidden = true; openSlotList(el.dataset.date, el.dataset.slot); }
    else if (a === 'sel') { cal.sel = id; if (window.innerWidth < 1180) openDetail(id); else renderCal(); }
    else if (a === 'open') openDetail(id);
    else if (a === 'ops-view') { opsView = el.dataset.v === opsView && el.dataset.v !== 'late' ? 'late' : el.dataset.v; renderOps(); }
    else if (a === 'chat') { const b = findB(id); if (b) { $$('dialog[open]').forEach((d) => d.close()); showTab('inbox'); openChat(b.phone).catch((x) => toast(x.message)); } }
    else if (a === 'resched-dismiss') { post(`/api/admin/bookings/${id}/resched`, { action: 'dismiss' }).then(refreshAll).then(() => toast('Request dismissed')).catch((x) => toast(x.message)); }
    else if (a === 'cancel-centre') cancelAtCentre(id);
    else if (a === 'nav') {
      const dir = Number(el.dataset.dir);
      cal.anchor = cal.view === 'day' ? addDays(cal.anchor, dir) : cal.view === 'week' ? addDays(cal.anchor, 7 * dir) : addMonths(cal.anchor, dir);
      cal.mm = monthStart(cal.anchor); loadCal().catch((x) => toast(x.message));
    }
    else if (a === 'today') { cal.anchor = ist(); cal.mm = monthStart(cal.anchor); loadCal().catch((x) => toast(x.message)); }
    else if (a === 'view') { cal.view = el.dataset.view; pref.set('view', cal.view); if (cal.view === 'month') cal.anchor = monthStart(cal.anchor); loadCal().catch((x) => toast(x.message)); }
    else if (a === 'mm') { cal.mm = addMonths(cal.mm, Number(el.dataset.dir)); loadCal().catch((x) => toast(x.message)); }
    else if (a === 'goday') { cal.view = 'day'; cal.anchor = el.dataset.date; cal.mm = monthStart(cal.anchor); loadCal().catch((x) => toast(x.message)); }
    else if (a === 'run-open') { detailId = null; $('#detailBody').innerHTML = runSheetHTML(cal.anchor); $('#detailDlg').showModal(); }
    else if (a === 'run-wa') openMsg({ title: 'Run sheet', sub: 'Pick the phlebotomist in WhatsApp', text: runText(cal.anchor) });
    else if (a === 'run-map') runMap(cal.anchor);
    else if (a === 'run-print') runPrint(cal.anchor);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.dbk[data-act]')) { e.preventDefault(); e.target.click(); }
  });
  $('#shotDlg').addEventListener('click', (e) => { if (e.target.id === 'shotDlg') $('#shotDlg').close(); });

  $('#csv').onclick = async () => {
    try {
      const r = await fetch('/api/admin/export.csv', { headers: { 'x-session': KEY } }); if (!r.ok) throw new Error('Export failed');
      const u = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = u; a.download = `bookings_${ist()}.csv`; a.click(); URL.revokeObjectURL(u);
    } catch (e) { toast(e.message); }
  };
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (tab === 'calendar' && window.innerWidth < 960 && cal.view === 'week') loadCal().catch(() => {}); }, 250); });
  setInterval(() => { if (KEY && !document.hidden && !$$('dialog[open]').length) refreshAll().catch(() => {}); }, 60000);

  // a visible close (×) on every pop-up
  $$('dialog.dlg').forEach((d) => {
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'x'; x.dataset.close = d.id; x.setAttribute('aria-label', 'Close'); x.innerHTML = '&times;';
    d.prepend(x);
  });

  window.DSLAdmin = { api, post, toast, esc, money, showTab, reloadPkgs: () => loadPkgs().catch(() => {}), pkgs: () => PKGS };
  if (KEY && ME) { applyRole(); refreshAll().then(() => { $('#app').hidden = false; showTab(/^#(page\/\d+|home)$/.test(location.hash) ? 'page' : tab); }).catch(() => logout()); }
  else if (KEY) logout();
  else $('#login').hidden = false;
})();
