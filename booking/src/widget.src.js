(function () {
  var script = document.currentScript || document.querySelector('script[data-shop]');
  if (!script) return;
  var SHOP = script.getAttribute('data-shop');
  var BASE = new URL(script.src).origin;
  var API = BASE + '/api/' + SHOP;
  var cfg = null, lang = 'el', history = [], state = {}, busy = false;

  var T = {
    el: {
      greet: 'Γεια σας! 👋 Πώς μπορώ να βοηθήσω;', book: '📅 Κλείσε ραντεβού', hours: '🕒 Ωράριο', prices: '💶 Τιμές', where: '📍 Πού είμαστε',
      chooseSvc: 'Ποια υπηρεσία θέλετε;', chooseDay: 'Ποια μέρα σας βολεύει;', chooseTime: 'Διαθέσιμες ώρες:', noDays: 'Δεν υπάρχουν ελεύθερες ώρες τις επόμενες μέρες. Καλέστε μας στο ',
      askName: 'Το ονοματεπώνυμό σας;', askPhone: 'Ένα κινητό τηλέφωνο για επικοινωνία;', confirm: 'Επιβεβαίωση', cancel: 'Ακύρωση', back: '← Πίσω',
      summary: 'Να κλείσω:', done: '✅ Το ραντεβού σας κλείστηκε! Σας περιμένουμε.', taken: 'Αυτή η ώρα μόλις κλείστηκε. Διαλέξτε άλλη:',
      badPhone: 'Ο αριθμός δεν φαίνεται σωστός. Ξαναγράψτε τον:', badName: 'Γράψτε το όνομά σας:', limit: 'Έχετε ήδη αρκετά ραντεβού. Καλέστε μας για αλλαγές.',
      err: 'Κάτι πήγε στραβά. Δοκιμάστε ξανά.', placeholder: 'Γράψτε ένα μήνυμα…', closed: 'Κλειστά', title: 'Ραντεβού online', powered: 'Appointment Desk',
      days: ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'], dayNames: { mon: 'Δευτέρα', tue: 'Τρίτη', wed: 'Τετάρτη', thu: 'Πέμπτη', fri: 'Παρασκευή', sat: 'Σάββατο', sun: 'Κυριακή' },
      address: 'Διεύθυνση', phone: 'Τηλέφωνο', min: "'", off: 'Τα online ραντεβού δεν είναι διαθέσιμα αυτή τη στιγμή. Καλέστε μας: '
    },
    en: {
      greet: 'Hi there! 👋 How can I help?', book: '📅 Book an appointment', hours: '🕒 Opening hours', prices: '💶 Prices', where: '📍 Location',
      chooseSvc: 'Which service would you like?', chooseDay: 'Which day suits you?', chooseTime: 'Available times:', noDays: 'No free times in the coming days. Please call us at ',
      askName: 'Your full name?', askPhone: 'A mobile number we can reach you on?', confirm: 'Confirm', cancel: 'Cancel', back: '← Back',
      summary: 'Shall I book:', done: '✅ Your appointment is booked! See you soon.', taken: 'That time was just taken. Please pick another:',
      badPhone: 'That number doesn’t look right. Please type it again:', badName: 'Please type your name:', limit: 'You already have several bookings. Please call us to change them.',
      err: 'Something went wrong. Please try again.', placeholder: 'Type a message…', closed: 'Closed', title: 'Book online', powered: 'Appointment Desk',
      days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], dayNames: { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' },
      address: 'Address', phone: 'Phone', min: ' min', off: 'Online booking is not available right now. Please call us: '
    }
  };
  function t(k) { return T[lang][k]; }

  var host = document.createElement('div');
  host.style.cssText = 'position:fixed;z-index:2147483000;right:20px;bottom:20px;';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  function css(color) {
    return '' +
      '*{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
      '.fab{width:60px;height:60px;border-radius:50%;border:0;background:' + color + ';color:#fff;font-size:26px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;margin-left:auto}' +
      '.panel{display:none;flex-direction:column;width:360px;max-width:calc(100vw - 24px);height:540px;max-height:calc(100vh - 110px);background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);overflow:hidden;margin-bottom:12px}' +
      '.panel.open{display:flex}' +
      '.head{background:' + color + ';color:#fff;padding:14px 16px;display:flex;align-items:center;gap:10px}' +
      '.head b{font-size:15px;display:block}.head small{opacity:.85;font-size:12px}.x{margin-left:auto;background:none;border:0;color:#fff;font-size:22px;cursor:pointer}' +
      '.msgs{flex:1;overflow-y:auto;padding:14px;background:#f5f6f8;display:flex;flex-direction:column;gap:8px}' +
      '.m{max-width:85%;padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.4;white-space:pre-wrap;word-wrap:break-word}' +
      '.bot{background:#fff;color:#111;align-self:flex-start;border-bottom-left-radius:4px;box-shadow:0 1px 2px rgba(0,0,0,.06)}' +
      '.me{background:' + color + ';color:#fff;align-self:flex-end;border-bottom-right-radius:4px}' +
      '.chips{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start}' +
      '.chip{border:1px solid ' + color + ';color:' + color + ';background:#fff;border-radius:18px;padding:7px 12px;font-size:13px;cursor:pointer}' +
      '.chip:hover{background:' + color + ';color:#fff}' +
      '.chip.main{background:' + color + ';color:#fff}' +
      '.typing{font-size:13px;color:#888;align-self:flex-start}' +
      '.bar{display:flex;gap:6px;padding:10px;border-top:1px solid #e5e7eb;background:#fff}' +
      '.bar input{flex:1;border:1px solid #d1d5db;border-radius:20px;padding:10px 14px;font-size:14px;outline:none}' +
      '.bar button{border:0;background:' + color + ';color:#fff;border-radius:50%;width:40px;height:40px;cursor:pointer;font-size:16px}' +
      '.foot{text-align:center;font-size:11px;color:#9ca3af;padding:0 0 6px;background:#fff}';
  }

  var el = {};
  function build() {
    var style = document.createElement('style');
    style.textContent = css(cfg.color || '#1f6feb');
    root.appendChild(style);
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="panel" part="panel"><div class="head"><div><b></b><small></small></div><button class="x" aria-label="close">×</button></div>' +
      '<div class="msgs"></div><div class="bar"><input type="text"><button aria-label="send">➤</button></div><div class="foot"></div></div>' +
      '<button class="fab" aria-label="chat">💬</button>';
    root.appendChild(wrap);
    el.panel = wrap.querySelector('.panel');
    el.msgs = wrap.querySelector('.msgs');
    el.input = wrap.querySelector('input');
    wrap.querySelector('.head b').textContent = cfg.name;
    wrap.querySelector('.head small').textContent = t('title');
    wrap.querySelector('.foot').textContent = t('powered');
    el.input.placeholder = t('placeholder');
    var opened = false;
    wrap.querySelector('.fab').onclick = function () {
      el.panel.classList.toggle('open');
      if (!opened) { opened = true; start(); }
      if (el.panel.classList.contains('open')) el.input.focus();
    };
    if (script.getAttribute('data-open') === '1') setTimeout(function () { wrap.querySelector('.fab').click(); }, 300);
    wrap.querySelector('.x').onclick = function () { el.panel.classList.remove('open'); };
    wrap.querySelector('.bar button').onclick = send;
    el.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    document.body.appendChild(host);
  }

  function scroll() { el.msgs.scrollTop = el.msgs.scrollHeight; }
  function say(text, who) {
    var d = document.createElement('div');
    d.className = 'm ' + (who || 'bot');
    d.textContent = text;
    el.msgs.appendChild(d); scroll();
    return d;
  }
  function chips(list) {
    var c = document.createElement('div'); c.className = 'chips';
    list.forEach(function (it) {
      var b = document.createElement('button'); b.className = 'chip' + (it.main ? ' main' : '');
      b.textContent = it.label;
      b.onclick = function () {
        if (c.dataset.used) return; c.dataset.used = 1;
        Array.prototype.forEach.call(c.children, function (x) { if (x !== b) x.style.opacity = '.4'; });
        if (it.echo !== false) say(it.label, 'me');
        it.go();
      };
      c.appendChild(b);
    });
    el.msgs.appendChild(c); scroll();
  }
  function menu() {
    chips([
      { label: t('book'), main: true, go: startBooking },
      { label: t('hours'), go: function () { say(hoursText()); menu(); } },
      { label: t('prices'), go: function () { say(pricesText()); menu(); } },
      { label: t('where'), go: function () { say(whereText()); menu(); } }
    ]);
  }
  function start() { say(cfg.greeting || t('greet')); if (cfg.active === false) { say(t('off') + (cfg.phone || '')); return; } menu(); }

  function hoursText() {
    var order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    return order.map(function (d) {
      var r = (cfg.hours[d] || []).map(function (x) { return x[0] + '–' + x[1]; }).join(', ');
      return t('dayNames')[d] + ': ' + (r || t('closed'));
    }).join('\n');
  }
  function pricesText() {
    return cfg.services.map(function (s) { return '• ' + s.name + (s.price ? ' — ' + s.price : '') + ' (' + s.minutes + t('min') + ')'; }).join('\n');
  }
  function whereText() {
    var out = [];
    if (cfg.address) out.push(t('address') + ': ' + cfg.address);
    if (cfg.phone) out.push(t('phone') + ': ' + cfg.phone);
    return out.join('\n') || cfg.name;
  }
  function fmtDate(d) {
    var x = new Date(d + 'T12:00:00Z');
    return t('days')[x.getUTCDay()] + ' ' + x.getUTCDate() + '/' + (x.getUTCMonth() + 1);
  }

  function api(path, body) {
    return fetch(API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }

  function startBooking() {
    state = {};
    if (cfg.services.length === 1) { state.service = cfg.services[0]; return pickDay(); }
    say(t('chooseSvc'));
    chips(cfg.services.map(function (s) {
      return { label: s.name + (s.price ? ' · ' + s.price : ''), go: function () { state.service = s; pickDay(); } };
    }));
  }
  function pickDay() {
    api('/days?service=' + encodeURIComponent(state.service.id)).then(function (r) {
      if (!r.days || !r.days.length) { say(t('noDays') + (cfg.phone || '')); return menu(); }
      say(t('chooseDay'));
      chips(r.days.map(function (d) { return { label: fmtDate(d.date), go: function () { state.date = d.date; pickTime(); } }; })
        .concat([{ label: t('back'), echo: false, go: menu }]));
    }).catch(function () { say(t('err')); menu(); });
  }
  function pickTime(prefix) {
    api('/slots?date=' + state.date + '&service=' + encodeURIComponent(state.service.id)).then(function (r) {
      if (!r.slots || !r.slots.length) { say(t('noDays') + (cfg.phone || '')); return pickDay(); }
      say(prefix || t('chooseTime'));
      chips(r.slots.map(function (s) { return { label: s, go: function () { state.time = s; state.step = 'name'; say(t('askName')); el.input.focus(); } }; })
        .concat([{ label: t('back'), echo: false, go: pickDay }]));
    }).catch(function () { say(t('err')); menu(); });
  }
  function confirmStep() {
    say(t('summary') + '\n' + state.service.name + '\n' + fmtDate(state.date) + ' ' + state.time + '\n' + state.name + ' · ' + state.phone);
    chips([
      { label: t('confirm'), main: true, go: doBook },
      { label: t('cancel'), go: function () { state = {}; menu(); } }
    ]);
  }
  function doBook() {
    api('/book', { service: state.service.id, date: state.date, time: state.time, name: state.name, phone: state.phone }).then(function (r) {
      if (r.ok) { say(t('done') + '\n' + state.service.name + ' · ' + fmtDate(state.date) + ' ' + state.time); state = {}; return menu(); }
      if (r.error === 'taken') return pickTime(t('taken'));
      if (r.error === 'limit') { say(t('limit')); return menu(); }
      say(t('err')); menu();
    }).catch(function () { say(t('err')); menu(); });
  }

  function send() {
    var text = el.input.value.trim();
    if (!text || busy) return;
    el.input.value = '';
    say(text, 'me');
    if (state.step === 'name') {
      if (text.length < 2) return say(t('badName'));
      state.name = text; state.step = 'phone'; return say(t('askPhone'));
    }
    if (state.step === 'phone') {
      if (text.replace(/\D/g, '').length < 8) return say(t('badPhone'));
      state.phone = text; state.step = null; return confirmStep();
    }
    busy = true;
    var typing = document.createElement('div'); typing.className = 'typing'; typing.textContent = '…';
    el.msgs.appendChild(typing); scroll();
    api('/chat', { message: text, history: history }).then(function (r) {
      typing.remove(); busy = false;
      var reply = r.reply || t('err');
      history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
      history = history.slice(-6);
      say(reply);
      if (r.book) chips([{ label: t('book'), main: true, go: startBooking }]);
    }).catch(function () { typing.remove(); busy = false; say(t('err')); });
  }

  fetch(API + '/config').then(function (r) { return r.json(); }).then(function (c) {
    if (!c || !c.services) return;
    cfg = c;
    lang = c.lang === 'en' ? 'en' : 'el';
    var forced = script.getAttribute('data-lang');
    if (forced === 'en' || forced === 'el') lang = forced;
    if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
  }).catch(function () {});
})();
