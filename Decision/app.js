// Update 2026-05-25: Privacy Notice opens in the same tab; form draft saved on its click so details are preserved on 'Back to the assessment'.
// app.js — Decision Making exercise. UI logic + renderer only.
// Build: 2026-05-20b — My Learning rows numbered 1,2,3 (screen + PDF), was 4,5,6.
// Prior (20260520a): session token (replaces hardcoded secret), CSP-safe
//        delegated events (no inline onclick), state persistence + form draft,
//        validation summary, phone hardening, trim spaces, retry on upload,
//        audit metadata, take-again. All scenario content stays in api/pages.php.

(function () {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────────────
  var STORAGE_KEY    = 'decision.session.v1';
  var DEC_LIMIT_SECS = 10 * 60;   // 10-minute hard limit
  var decStartedAt = null, decTimeExpired = false, decTimerIv = null;
  var FORM_DRAFT_KEY = 'decision.formdraft.v1';
  var SAVE_DEBOUNCE_MS = 400;

  // ── State ──────────────────────────────────────────────────────────────
  var gName='', gPhone='', gEmail='', gCompany='', gDesig='', gAddress='';
  var PAGES = {};
  var hist = [];
  var cur  = null;
  var choiceLog = [];           // [{page, letter, reason}]
  var API_TOKEN = '';
  var currentScreen = 'secUserForm';
  var dataLoaded = false;
  var suppressPersist = false, persistDebounceIv = null;
  var lastBuiltBlob = null, lastBuiltName = null, lastBuiltMeta = null;

  // ── HTML escape for any value placed into innerHTML ─────────────────────
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  // ── Init ─────────────────────────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else { init(); }

  function init() {
    var ss = document.getElementById('submitStatus'); if (ss) ss.hidden = true;
    var rc = document.getElementById('resumeCard');   if (rc) rc.hidden = true;

    bindForm();
    bindStaticButtons();
    bindDelegation();
    bindLearningInputs();
    bindResume();
  }

  // ── Step 1: user details form ───────────────────────────────────────────
  function bindForm() {
    var form = document.getElementById('userDetailsForm');
    if (!form) return;

    restoreFormDraft();

    // Privacy notice opens in the SAME tab; snapshot the form first so the

    // fields are restored when the user clicks 'Back to the assessment'.

    (function(){

      var _pl = document.getElementById('privacyLink');

      if (_pl) _pl.addEventListener('click', function(){ try { saveFormDraft(); } catch(_e) {} });

    })();

    var phoneInput = document.getElementById('u_phone');
    var phoneErr   = document.getElementById('phoneError');

    phoneInput.addEventListener('input', function () {
      var cleaned = phoneInput.value.replace(/\D/g, '').slice(0, 10);
      if (cleaned !== phoneInput.value) phoneInput.value = cleaned;
      if (phoneErr) phoneErr.style.display = 'none';
      phoneInput.classList.remove('input-invalid');
      var pw = document.getElementById('phone-wrap'); if (pw) pw.classList.remove('input-invalid');
      saveFormDraft();
    });

    ['u_name','u_email','u_company','u_designation','u_address'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', function () { el.classList.remove('input-invalid'); saveFormDraft(); });
      el.addEventListener('blur', function () {
        var t = el.value.replace(/^\s+/, '').replace(/\s+$/, '');
        if (t !== el.value) { el.value = t; saveFormDraft(); }
      });
    });

    var consent = document.getElementById('u_consent');
    if (consent) consent.addEventListener('change', function () { consent.classList.remove('input-invalid'); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form.dataset.submitting === '1') return;

      var failures = [];
      var name = document.getElementById('u_name').value.trim();
      if (name.length < 2) { markInvalid('u_name'); failures.push('Please enter your full name.'); }
      else if (!/^[A-Za-z][A-Za-z\s.'\-]{1,}$/.test(name)) { markInvalid('u_name'); failures.push('Name should contain only letters, spaces, hyphens and apostrophes.'); }

      var phone = phoneInput.value.trim();
      var phoneChk = checkIndianMobile(phone);
      if (!phoneChk.ok) {
        if (phoneErr) { phoneErr.textContent = phoneChk.msg; phoneErr.style.display = 'block'; }
        markInvalid('u_phone'); var pw = document.getElementById('phone-wrap'); if (pw) pw.classList.add('input-invalid');
        failures.push(phoneChk.msg);
      }

      var email = document.getElementById('u_email').value.trim();
      if (!isReasonableEmail(email)) { markInvalid('u_email'); failures.push('Please enter a valid email address.'); }

      var company = document.getElementById('u_company').value.trim();
      if (company.length < 2) { markInvalid('u_company'); failures.push('Please enter your company or organisation.'); }
      else if (/[<>{}\\|/*]/.test(company)) { markInvalid('u_company'); failures.push('Company name contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(company)) { markInvalid('u_company'); failures.push('Company / organisation must include letters, not only numbers.'); }

      var desig = document.getElementById('u_designation').value.trim();
      if (desig.length < 2) { markInvalid('u_designation'); failures.push('Please enter your designation or role.'); }
      else if (/[<>{}\\|/*]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation must include letters, not only numbers.'); }

      var address = document.getElementById('u_address').value.trim();
      if (address.length < 5) { markInvalid('u_address'); failures.push('Please enter your full address (at least 5 characters).'); }
      else if (/[<>{}\\|*]/.test(address)) { markInvalid('u_address'); failures.push('Address contains invalid characters.'); }

      if (!consent.checked) { markInvalid('u_consent'); failures.push('Please consent to proceed.'); }

      if (failures.length) { showFormSummary(failures); return; }
      clearFormSummary();

      gName    = name;
      gPhone   = '+91 ' + phone;
      gEmail   = email;
      gCompany = company;
      gDesig   = desig;
      gAddress = address;

      clearFormDraft();
      document.getElementById('secUserForm').style.display = 'none';
      document.getElementById('introSection').style.display = 'block';
      currentScreen = 'introSection';
      persistSnapshot();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function isReasonableEmail(s) {
    if (!s || s.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  function checkIndianMobile(s) {
    if (!s) return { ok: false, msg: 'Please enter your phone number.' };
    if (!/^[6-9][0-9]{9}$/.test(s)) return { ok: false, msg: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.' };
    if (/^(\d)\1{9}$/.test(s)) return { ok: false, msg: 'Please enter a real phone number — this does not look genuine.' };
    var asc = '0123456789', desc = '9876543210';
    if (asc.indexOf(s) !== -1 || desc.indexOf(s) !== -1) return { ok: false, msg: 'Please enter a real phone number — this does not look genuine.' };
    return { ok: true };
  }

  function markInvalid(id) { var el = document.getElementById(id); if (el) el.classList.add('input-invalid'); }

  function showFormSummary(msgs) {
    var box = document.getElementById('formSummary');
    if (!box) return;
    box.textContent = '';
    var h = document.createElement('strong'); h.textContent = 'Please correct the following:';
    box.appendChild(h);
    msgs.forEach(function (m) {
      box.appendChild(document.createElement('br'));
      box.appendChild(document.createTextNode('• ' + m));
    });
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function clearFormSummary() { var box = document.getElementById('formSummary'); if (box) box.style.display = 'none'; }

  // ── Static buttons (replaces inline onclick) ────────────────────────────
  function bindStaticButtons() {
    var startBtn = document.getElementById('btnStartEx');
    if (startBtn) startBtn.addEventListener('click', startEx);
    var learnBack = document.getElementById('learnBackBtn');
    if (learnBack) learnBack.addEventListener('click', prevPage);
    var submitBtn = document.getElementById('submitPdfBtn');
    if (submitBtn) submitBtn.addEventListener('click', submitLearning);
  }

  // ── Step 2 → 3: fetch pages then start ──────────────────────────────────
  function startEx() {
    fetchPages().then(function () {
      document.getElementById('introSection').style.display = 'none';
      document.getElementById('tracker').style.display = 'block';
      decStartedAt = Date.now(); decTimeExpired = false;
      decStartTimer();
      goPage(1);
    }).catch(function (err) {
      alert('Could not load exercise. Please refresh and try again.\n\n' + (err.message || ''));
    });
  }

  function fetchPages() {
    var body = API_TOKEN ? { token: API_TOKEN } : { bootstrap: true };
    return fetch('api/pages.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (d) {
          throw new Error(d.error || ('Server returned ' + res.status));
        });
      }
      return res.json();
    }).then(function (data) {
      if (!data.success || typeof data.pages !== 'object') {
        throw new Error(data.error || 'Unexpected response from pages API');
      }
      PAGES = data.pages;
      API_TOKEN = data.token || API_TOKEN;
      dataLoaded = true;
    });
  }

  // ── Navigation ───────────────────────────────────────────────────────────
  function goIntro() {
    document.querySelectorAll('.page-section').forEach(function (p) { p.classList.remove('active'); });
    document.getElementById('tracker').style.display = 'none';
    document.getElementById('introSection').style.display = 'block';
    cur = null;
    currentScreen = 'introSection';
    updateTracker([]);
    document.getElementById('progressBar').style.width = '0%';
    persistSnapshot();
  }

  function goPage(n) {
    n = parseInt(n, 10);
    document.querySelectorAll('.page-section').forEach(function (p) { p.classList.remove('active'); });
    if (cur !== null && cur !== n) hist.push(cur);
    cur = n;
    currentScreen = 'page';
    renderPage(n);
    var mount = document.getElementById('page-mount');
    mount.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    updateTracker(hist.concat([n]));
    document.getElementById('progressBar').style.width = Math.min(100, Math.round(n / 23 * 100)) + '%';
    persistSnapshot();
  }

  function prevPage() {
    if (hist.length > 0) {
      var p = hist.pop();
      cur = null;
      goPage(p);
    } else {
      goIntro();
    }
  }

  function updateTracker(path) {
    var l = document.getElementById('pathList');
    if (!l) return;
    l.textContent = '';
    path.forEach(function (p, i) {
      var span = document.createElement('span');
      span.className = 'path-chip' + (i === path.length - 1 ? ' cur' : '');
      span.textContent = 'Pg ' + p;
      l.appendChild(span);
    });
  }

  // ── Delegated click handler (replaces all inline onclick) ───────────────
  // The rendered markup carries data-act + data-* attributes; this single
  // listener on the container dispatches them. Visual markup is unchanged.
  function bindDelegation() {
    var container = document.querySelector('.container');
    if (!container) return;
    container.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn || !container.contains(btn)) return;
      var act = btn.getAttribute('data-act');
      switch (act) {
        case 'goPage':   goPage(btn.getAttribute('data-goto')); break;
        case 'prevPage': prevPage(); break;
        case 'goIntro':  goIntro();  break;
        case 'logChoiceGoto':
          logChoice(parseInt(btn.getAttribute('data-page'), 10), btn.getAttribute('data-letter'), btn);
          goPage(btn.getAttribute('data-goto'));
          break;
        case 'ynAnswer': ynAnswer(parseInt(btn.getAttribute('data-page'), 10), btn.getAttribute('data-answer')); break;
        case 'showLearning': showLearning(); break;
      }
    });
  }

  // ── Page renderer ────────────────────────────────────────────────────────
  // Produces the SAME markup as the original, but with data-* attributes in
  // place of inline onclick (CSP-safe). Scenario strings come from `pd`.
  function renderPage(n) {
    var pd = PAGES[n];
    if (!pd) { console.error('Page not found:', n); return; }
    var mount = document.getElementById('page-mount');

    var backTarget = hist.length > 0 ? hist[hist.length - 1] : null;
    var backHTML = backTarget
      ? '<button class="back-link" data-act="prevPage">&#8592; Back</button>'
      : '<button class="back-link" data-act="goIntro">&#8592; Back to Introduction</button>';

    var colorClass = pd.color ? pd.color : (
      pd.type === 'terminal_good' ? 'good' :
      pd.type === 'terminal_warn' ? 'warn' : ''
    );

    var bodyHTML = '';
    switch (pd.type) {

      case 'situation':
        bodyHTML =
          '<div class="sit-title">The Situation</div>'
          + pd.body.map(function (t) { return '<p>' + t + '</p>'; }).join('')
          + '<p style="font-size:15px;color:var(--muted);font-style:italic;margin-top:20px;'
          + 'padding-top:16px;border-top:1px dashed var(--border);">'
          + 'If you have read this page then go to page ... ' + pd.goto + '</p>'
          + '<div style="text-align:center;margin-top:16px;">'
          + '<button class="goto-btn" style="padding:12px 32px;font-size:15px;" '
          + 'data-act="goPage" data-goto="' + pd.goto + '">Continue to Page ' + pd.goto + ' &#8594;</button></div>';
        break;

      case 'warning':
        bodyHTML =
          '<div class="warnbox"><h3>&#9758; ' + pd.body[0] + '</h3><p>' + pd.body[1] + '</p></div>'
          + '<div style="margin-top:24px;">'
          + '<button class="goto-btn" style="padding:12px 28px;" '
          + 'data-act="goPage" data-goto="' + pd.goto + '">Go back to Page ' + pd.goto + '</button></div>';
        break;

      case 'decision':
        bodyHTML =
          (pd.intro ? '<p>' + pd.intro.replace(/\n/g, '</p><p>') + '</p>' : '')
          + (pd.prompt ? '<p class="prompt">' + pd.prompt + '</p>' : '')
          + (pd.note ? '<p class="note">' + pd.note + '</p>' : '')
          + '<div class="choices-list">'
          + pd.choices.map(function (ch) {
              return '<div class="choice-item">'
                + '<div class="choice-header"><div class="choice-letter">' + ch.letter + '</div>'
                + '<div class="choice-text">' + ch.text + '</div></div>'
                + '<div class="choice-reason"><label>Your reason for this choice</label>'
                + '<textarea data-page="' + n + '" data-letter="' + ch.letter + '" '
                + 'placeholder="Why did you choose this action?"></textarea></div>'
                + '<div class="choice-goto"><span class="goto-lbl">Turn to Page ' + ch.goto + '</span>'
                + '<button class="goto-btn" disabled '
                + 'data-act="logChoiceGoto" data-page="' + n + '" data-letter="' + ch.letter + '" data-goto="' + ch.goto + '">'
                + 'Go to Page ' + ch.goto + '</button></div></div>';
            }).join('')
          + '</div>';
        break;

      case 'reflection':
        bodyHTML =
          (pd.intro ? '<p>' + pd.intro + '</p>' : '')
          + '<div class="choices-list">'
          + pd.choices.map(function (ch) {
              return '<div class="choice-item">'
                + '<div class="choice-header"><div class="choice-letter">' + ch.letter + '</div>'
                + '<div class="choice-text">' + ch.text + '</div></div>'
                + '<div class="choice-goto"><span class="goto-lbl">Turn to Page ' + ch.goto + '</span>'
                + '<button class="goto-btn" data-act="goPage" data-goto="' + ch.goto + '">Go to Page ' + ch.goto + '</button>'
                + '</div></div>';
            }).join('')
          + '</div>';
        break;

      case 'passthrough':
        bodyHTML =
          pd.intro.split('\n\n').map(function (t) { return '<p>' + t + '</p>'; }).join('')
          + '<div style="text-align:center;margin-top:24px;">'
          + '<button class="goto-btn" style="padding:12px 28px;font-size:14px;" '
          + 'data-act="goPage" data-goto="' + pd.goto + '">Continue to Page ' + pd.goto + ' &#8594;</button></div>';
        break;

      case 'terminal_good':
        bodyHTML =
          '<div class="good-msg"><h3>' + pd.title + '</h3>'
          + pd.body.map(function (t) { return '<p>' + t + '</p>'; }).join('') + '</div>'
          + '<p class="prompt" style="margin-top:20px;">Please write down 3 action points you will take to follow up:</p>'
          + '<div class="write-area"><label>Action Point 1</label><input type="text" placeholder="e.g. Schedule weekly check-in meeting..."></div>'
          + '<div class="write-area"><label>Action Point 2</label><input type="text" placeholder="e.g. Review performance metrics in 30 days..."></div>'
          + '<div class="write-area"><label>Action Point 3</label><input type="text" placeholder="e.g. Discuss promotion criteria clearly..."></div>'
          + '<p style="font-weight:700;color:var(--indigo);margin-top:20px;">Please put down your workbook!! (Take a small break if you have time)</p>'
          + '<button class="restart-btn" data-act="goPage" data-goto="' + pd.back_to + '">&#8592; Go back to Page ' + pd.back_to + '</button>';
        break;

      case 'terminal_warn':
        bodyHTML =
          '<p>' + pd.intro + '</p><p class="prompt">' + pd.prompt + '</p>'
          + '<p style="font-size:16px;color:#3D3D3D;line-height:1.8;">' + pd.body_no + '</p>'
          + '<p style="font-size:14px;color:#3D3D3D;line-height:1.7;margin-bottom:16px;">' + pd.body_yes + '</p>'
          + '<div class="yn-wrap">'
          + '<button class="yn-btn yes" data-act="ynAnswer" data-page="' + n + '" data-answer="yes">YES</button>'
          + '<button class="yn-btn no" data-act="ynAnswer" data-page="' + n + '" data-answer="no">NO</button></div>'
          + '<div id="yn-result-' + n + '"></div>';
        break;

      case 'yn':
        bodyHTML =
          (pd.intro ? pd.intro.split('\n\n').map(function (t) { return '<p>' + t + '</p>'; }).join('') : '')
          + (pd.has_text_input ? '<div class="write-area"><label>' + pd.text_input_label + '</label><textarea placeholder="Write your response here..."></textarea></div>' : '')
          + '<p class="prompt">' + pd.prompt + '</p>'
          + '<div class="yn-wrap">'
          + '<button class="yn-btn yes" data-act="ynAnswer" data-page="' + n + '" data-answer="yes">YES</button>'
          + '<button class="yn-btn no" data-act="ynAnswer" data-page="' + n + '" data-answer="no">NO</button></div>'
          + '<div id="yn-result-' + n + '"></div>';
        break;
    }

    mount.innerHTML =
      '<div class="nav-bar">' + backHTML + '</div>'
      + '<div class="page-card ' + colorClass + '">'
      + '<div class="page-card-header"><span class="page-num">&mdash; Page No ' + n + ' &mdash;</span>'
      + '<span class="page-badge">' + pd.badge + '</span></div>'
      + '<div class="page-body">' + bodyHTML + '</div></div>';
      var _rb = document.getElementById('timeUpRestartBtn');
      if (_rb) _rb.addEventListener('click', function(){ location.reload(); });

    // Bind textarea → enable goto button (decision pages)
    mount.querySelectorAll('.choice-reason textarea').forEach(function (ta) {
      var item = ta.closest('.choice-item');
      var btn = item ? item.querySelector('.goto-btn') : null;
      if (!btn) return;
      ta.addEventListener('input', function () { btn.disabled = ta.value.trim() === ''; });
    });
  }

  // ── Y/N answer handler ───────────────────────────────────────────────────
  function ynAnswer(pageNum, answer) {
    var pd  = PAGES[pageNum];
    var cfg = pd[answer];
    var el  = document.getElementById('yn-result-' + pageNum);
    if (!el || !cfg) return;

    var isGood = answer === 'yes' ? (pd.type === 'yn' && pageNum !== 18) : false;
    var html = '';

    if (cfg.type === 'note') {
      html = '<div class="good-msg" style="margin-top:16px;"><h3>' + (isGood ? '✓ Exercise Complete' : 'Note') + '</h3><p>' + cfg.text + '</p></div>';
    } else if (cfg.type === 'redirect') {
      html = '<p style="margin-top:14px;color:var(--indigo);font-weight:600;">' + cfg.text + '</p>';
    }

    if (cfg.cta) {
      if (cfg.cta.action === 'showLearning') {
        html += '<button class="restart-btn" data-act="showLearning">' + cfg.cta.label + '</button>';
      } else if (cfg.cta.goto) {
        html += '<button class="goto-btn" style="margin-top:12px;padding:10px 24px;" data-act="goPage" data-goto="' + cfg.cta.goto + '">' + cfg.cta.label + '</button>';
      }
    }

    if (pd.type === 'terminal_warn') {
      if (answer === 'no') {
        html = '<div class="good-msg" style="margin-top:16px;"><h3>Well done</h3><p>' + pd.body_no + '</p></div>'
          + '<button class="restart-btn" data-act="showLearning">Continue to My Learning &#8594;</button>';
      } else {
        html = '<p style="margin-top:16px;color:var(--indigo);font-weight:600;">' + pd.body_yes + '</p>'
          + '<button class="goto-btn" style="margin-top:12px;padding:10px 24px;" data-act="prevPage">&#8592; Go Back</button>';
      }
    }

    el.style.display = 'block';
    el.innerHTML = html;
  }

  // ── Record choice for the server submission ─────────────────────────────
  function logChoice(pageNum, letter, btn) {
    var item = btn.closest('.choice-item');
    var ta = item ? item.querySelector('textarea') : null;
    var reason = ta ? ta.value.trim() : '';
    var idx = -1;
    for (var i = 0; i < choiceLog.length; i++) {
      if (choiceLog[i].page === pageNum && choiceLog[i].letter === letter) { idx = i; break; }
    }
    if (idx >= 0) choiceLog[idx].reason = reason;
    else choiceLog.push({ page: pageNum, letter: letter, reason: reason });
    persistSnapshotDebounced();
  }

  // ── Learning section ─────────────────────────────────────────────────────
  function showLearning() {
    document.querySelectorAll('.page-section').forEach(function (p) { p.classList.remove('active'); });
    document.getElementById('learning-section').classList.add('active');
    currentScreen = 'learning';
    persistSnapshot();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bindLearningInputs() {
    document.querySelectorAll('.ml-req').forEach(function (t) {
      t.addEventListener('input', function () { checkSubmitReady(); persistSnapshotDebounced(); });
      t.addEventListener('blur', function () {
        var v = t.value.replace(/^\s+/, '').replace(/\s+$/, '');
        if (v !== t.value) { t.value = v; checkSubmitReady(); persistSnapshotDebounced(); }
      });
    });
    checkSubmitReady();
  }

  function checkSubmitReady() {
    var all = Array.prototype.slice.call(document.querySelectorAll('.ml-req'));
    var btn = document.getElementById('submitPdfBtn');
    if (btn) btn.disabled = !all.every(function (t) { return t.value.trim() !== ''; });
  }

  // ── PDF generation + submission ─────────────────────────────────────────
  function submitLearning() {
    var btn = document.getElementById('submitPdfBtn');
    if (!btn || btn.disabled) return;
    if (decTimerIv) { clearInterval(decTimerIv); decTimerIv = null; }
    decRemoveTimerEl();
    btn.disabled = true;
    clearSubmitStatus();
    try {
      ensureLibsLoaded().then(function () {
        buildAndSend(btn);
      }).catch(function (err) {
        btn.disabled = false;
        showSubmitStatus('PDF libraries failed to load: ' + (err.message || 'check your connection') + '. Please try again.', 'error');
      });
    } catch (err) {
      btn.disabled = false;
      showSubmitStatus('PDF Error: ' + (err.message || 'unknown'), 'error');
    }
  }

  function ensureLibsLoaded() {
    var ready = function () { return window.jspdf && window.jspdf.jsPDF; };
    if (ready()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      var iv = setInterval(function () {
        if (ready()) { clearInterval(iv); resolve(); }
        else if (Date.now() - start > 5000) { clearInterval(iv); reject(new Error('timeout')); }
      }, 100);
    });
  }

  function buildAndSend(btn) {
    var jsPDFCtor = window.jspdf.jsPDF;
    var doc = new jsPDFCtor({ orientation:'portrait', unit:'mm', format:'a4' });
    var margin = 14, pw = doc.internal.pageSize.getWidth();
    var y = margin;

    function chk(n) { if (y+n > doc.internal.pageSize.getHeight()-margin) { doc.addPage(); y = margin; } }
    function stepLabel(t) { doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(0); doc.text(t, margin, y); y += 5; }
    function stepDesc(t) {
      doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(80);
      var lines = doc.splitTextToSize(t, pw-margin*2);
      doc.text(lines, margin, y); y += lines.length*5+2;
    }
    function responseTable(title, rows) {
      doc.autoTable({ startY:y,
        head:[[{content:title, colSpan:2, styles:{fontStyle:'bold',fillColor:[230,225,218],textColor:0}}]],
        body:rows.map(function (r,i) { return [{content:String(i+1)+'.', styles:{halign:'center',cellWidth:14,fontStyle:'bold'}}, r||'']; }),
        margin:{left:margin,right:margin},
        styles:{fontSize:10,cellPadding:5,lineColor:[180,170,160],lineWidth:0.3},
        columnStyles:{0:{cellWidth:14},1:{cellWidth:pw-margin*2-14}}
      });
      y = doc.lastAutoTable.finalY+8;
    }

    // Header
    doc.setFillColor(26,26,46);
    doc.roundedRect(margin, y, pw-margin*2, 18, 3, 3, 'F');
    doc.setFont('helvetica','bold'); doc.setFontSize(14); doc.setTextColor(255,255,255);
    doc.text('Exercise on Decision Making', pw/2, y+11, {align:'center'});
    doc.setTextColor(0); y += 24;

    // User detail chips (native text — not an HTML injection vector)
    var chips = [
      {l:'Name',v:gName},{l:'Email',v:gEmail},{l:'Phone',v:gPhone},
      {l:'Company',v:gCompany},{l:'Role',v:gDesig},{l:'Address',v:gAddress}
    ];
    var cW=(pw-margin*2)/3-2, cH=16;
    var cX=margin, cY=y;
    chips.forEach(function (d, i) {
      doc.setFillColor(247,243,238); doc.rect(cX, cY, cW, cH, 'F');
      doc.setDrawColor(217,208,196); doc.rect(cX, cY, cW, cH, 'S');
      doc.setFont('helvetica','bold'); doc.setFontSize(7.5); doc.setTextColor(61,90,153);
      doc.text(d.l+':', cX+4, cY+6);
      doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.setTextColor(26,26,46);
      doc.text(doc.splitTextToSize(d.v||'-', cW-8)[0], cX+4, cY+13);
      cX += cW+3;
      if ((i+1) % 3 === 0) { cX = margin; cY += cH+4; }
    });
    y = cY + cH + 10;

    // Date & time of submission
    var nowStr = new Date().toLocaleString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });
    doc.setFont('helvetica','italic'); doc.setFontSize(8.5); doc.setTextColor(120);
    doc.text('Submitted: ' + nowStr, margin, y); y += 8;

    // Learning section
    doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(80);
    doc.text('Record your responses.', margin, y); y += 8;

    var lp = ['lp4','lp5','lp6'].map(function (id) { return (document.getElementById(id) && document.getElementById(id).value) || ''; });
    responseTable('Most Significant "learning points"', lp);

    chk(50); stepLabel('Step Two:');
    stepDesc('Identify what it is that you want to keep doing as a result of this Module. Record your responses.');
    var kd = ['kd4','kd5','kd6'].map(function (id) { return (document.getElementById(id) && document.getElementById(id).value) || ''; });
    responseTable('Most Significant "Keep Doing" Responses', kd);

    doc.addPage(); y = margin;
    stepLabel('Step Three:');
    stepDesc('Identify what it is that you want to stop doing as a result of this Module. Record your responses.');
    var sd = ['sd4','sd5','sd6'].map(function (id) { return (document.getElementById(id) && document.getElementById(id).value) || ''; });
    responseTable('Most Significant "Stop Doing" Responses', sd);

    // Download locally
    var pdfBlob = doc.output('blob');
    var safeName = gName.replace(/\s+/g,'-').replace(/[^A-Za-z0-9_\-]/g,'_');
    var fname = 'DM-' + (safeName || 'participant') + '-' + Date.now() + '.pdf';
    var dlUrl = URL.createObjectURL(pdfBlob);
    var a = document.createElement('a');
    a.href = dlUrl; a.download = fname; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(dlUrl); document.body.removeChild(a); }, 2000);

    lastBuiltBlob = pdfBlob; lastBuiltName = fname;
    lastBuiltMeta = {
      name: gName, phone: gPhone, email: gEmail, company: gCompany,
      designation: gDesig, address: gAddress,
      journey: hist.concat(cur === null ? [] : [cur]),
      choices: choiceLog,
      learning: { lp: lp, kd: kd, sd: sd },
      submitted_at: new Date().toISOString()
    };

    uploadPdf(pdfBlob, fname, lastBuiltMeta).then(function () {
      showSubmitStatus('✓ Your report has been downloaded and saved to our server.', 'success', { takeAgain: true });
      suppressPersist = true;
      clearStoredSession();
    }).catch(function (uploadErr) {
      showSubmitStatus('Your report was downloaded to your device, but the server copy could not be saved: '
        + (uploadErr.message || 'network error') + '. Please click Retry.', 'error', { retry: true, takeAgain: true });
      btn.disabled = false;
    });
  }

  function uploadPdf(blob, filename, meta) {
    var fd = new FormData();
    fd.append('token', API_TOKEN);
    fd.append('pdf', blob, filename);
    fd.append('meta', JSON.stringify(meta));
    var ctrl = new AbortController();
    var timeout = setTimeout(function () { ctrl.abort(); }, 60000);
    return fetch('api/save_pdf.php', { method:'POST', credentials:'same-origin', body: fd, signal: ctrl.signal })
      .then(function (res) {
        clearTimeout(timeout);
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (e) {
            throw new Error(e.error || ('Upload returned ' + res.status));
          });
        }
        return res.json();
      }, function (err) { clearTimeout(timeout); throw err; });
  }

  function retryUpload() {
    if (!lastBuiltBlob) return;
    var el = document.getElementById('submitStatus');
    var b = el ? el.querySelector('.btn-inline:not(.secondary)') : null;
    if (b) { b.disabled = true; b.textContent = 'Retrying…'; }
    uploadPdf(lastBuiltBlob, lastBuiltName, lastBuiltMeta).then(function () {
      showSubmitStatus('Server upload succeeded on retry. You are all set.', 'success', { takeAgain: true });
      suppressPersist = true;
      clearStoredSession();
    }).catch(function (e) {
      showSubmitStatus('Retry failed: ' + (e.message || 'network error') + '. Your local copy is safe.', 'error', { retry: true, takeAgain: true });
    });
  }

  function showSubmitStatus(msg, kind, opts) {
    opts = opts || {};
    var el = document.getElementById('submitStatus');
    if (!el) return;
    el.className = 'submit-status' + (kind === 'success' ? ' success' : '');
    el.textContent = '';
    String(msg).split('\n').forEach(function (line, i) {
      if (i > 0) el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(line));
    });
    if (opts.retry) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'btn-inline'; b.textContent = 'Retry upload';
      b.addEventListener('click', retryUpload);
      el.appendChild(document.createElement('br')); el.appendChild(b);
    }
    if (opts.takeAgain) {
      var b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn-inline secondary'; b2.textContent = 'Take exercise again';
      b2.addEventListener('click', takeAgain);
      if (!opts.retry) el.appendChild(document.createElement('br'));
      el.appendChild(b2);
    }
    el.hidden = false;
  }
  function clearSubmitStatus() { var el = document.getElementById('submitStatus'); if (el) { el.hidden = true; el.textContent = ''; } }

  function takeAgain() {
    suppressPersist = true;
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {}
    window.location.href = window.location.pathname;
  }

  // ── State persistence ────────────────────────────────────────────────────
  function persistSnapshotDebounced() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    persistDebounceIv = setTimeout(persistSnapshot, SAVE_DEBOUNCE_MS);
  }
  function persistSnapshot() {
    if (suppressPersist) return;
    if (currentScreen === 'secUserForm') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1, currentScreen: currentScreen, cur: cur, hist: hist,
        choiceLog: choiceLog,
        user: { gName:gName, gPhone:gPhone, gEmail:gEmail, gCompany:gCompany, gDesig:gDesig, gAddress:gAddress },
        learning: collectLearning(),
        startedAt: decStartedAt,
        savedAt: Date.now()
      }));
    } catch (e) {}
  }
  function collectLearning() {
    var out = {};
    ['lp4','lp5','lp6','kd4','kd5','kd6','sd4','sd5','sd6'].forEach(function (id) {
      var el = document.getElementById(id); out[id] = el ? el.value : '';
    });
    return out;
  }
  function clearStoredSession() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }

  // ── Form draft (survives privacy round-trip) ────────────────────────────
  function saveFormDraft() {
    if (suppressPersist) return;
    try {
      localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify({
        v: 1,
        u_name: gv('u_name'), u_phone: gv('u_phone'), u_email: gv('u_email'),
        u_company: gv('u_company'), u_designation: gv('u_designation'), u_address: gv('u_address'),
        savedAt: Date.now()
      }));
    } catch (e) {}
  }
  function gv(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function restoreFormDraft() {
    try {
      var raw = localStorage.getItem(FORM_DRAFT_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1) return;
      if (Date.now() - (d.savedAt || 0) > 2*60*60*1000) { localStorage.removeItem(FORM_DRAFT_KEY); return; }
      ['u_name','u_phone','u_email','u_company','u_designation','u_address'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el && typeof d[id] === 'string' && d[id] !== '') el.value = d[id];
      });
    } catch (e) {}
  }
  function clearFormDraft() { try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {} }

  // ── Navigation-gated resume ─────────────────────────────────────────────
  function getNavigationType() {
    try {
      var entries = performance.getEntriesByType('navigation');
      if (entries && entries.length) return entries[0].type;
    } catch (e) {}
    try {
      var t = (performance.navigation || {}).type;
      if (t === 1) return 'reload';
      if (t === 2) return 'back_forward';
    } catch (e) {}
    return 'navigate';
  }
  function loadStoredSnapshot() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var snap = JSON.parse(raw);
      if (!snap || snap.v !== 1) return null;
      var nav = getNavigationType();
      if (nav !== 'reload' && nav !== 'back_forward') { localStorage.removeItem(STORAGE_KEY); return null; }
      if (Date.now() - (snap.savedAt || 0) > 60*60*1000) { localStorage.removeItem(STORAGE_KEY); return null; }
      if (!snap.user || !snap.user.gName) { localStorage.removeItem(STORAGE_KEY); return null; }
      if (snap.currentScreen === 'secUserForm') { localStorage.removeItem(STORAGE_KEY); return null; }
      return snap;
    } catch (e) { try { localStorage.removeItem(STORAGE_KEY); } catch (e2) {} return null; }
  }
  function bindResume() {
    var snap = loadStoredSnapshot();
    if (!snap) return;
    var card = document.getElementById('resumeCard');
    if (!card) return;
    card.hidden = false;
    document.getElementById('resumeBtn').addEventListener('click', function () {
      fetchPages().then(function () {
        restoreFromSnapshot(snap);
        card.hidden = true;
      }).catch(function (err) {
        alert('Could not resume: ' + (err.message || 'network error') + '. Starting fresh.');
        clearStoredSession();
        card.hidden = true;
      });
    });
    document.getElementById('discardBtn').addEventListener('click', function () {
      clearStoredSession();
      card.hidden = true;
    });
  }
  function restoreFromSnapshot(snap) {
    var u = snap.user || {};
    gName=u.gName||''; gPhone=u.gPhone||''; gEmail=u.gEmail||'';
    gCompany=u.gCompany||''; gDesig=u.gDesig||''; gAddress=u.gAddress||'';
    hist = Array.isArray(snap.hist) ? snap.hist : [];
    cur = (typeof snap.cur === 'number') ? snap.cur : null;
    choiceLog = Array.isArray(snap.choiceLog) ? snap.choiceLog : [];

    document.getElementById('secUserForm').style.display = 'none';

    // Restore learning textareas if present
    if (snap.learning) {
      Object.keys(snap.learning).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && snap.learning[id]) el.value = snap.learning[id];
      });
    }

    if (snap.currentScreen === 'introSection') {
      document.getElementById('introSection').style.display = 'block';
      currentScreen = 'introSection';
    } else if (snap.currentScreen === 'learning') {
      decStartedAt = (typeof snap.startedAt === 'number') ? snap.startedAt : Date.now();
      decTimeExpired = false;
      if (Math.floor((Date.now() - decStartedAt)/1000) >= DEC_LIMIT_SECS) { decHandleTimeUp(); return; }
      decStartTimer();
      document.getElementById('tracker').style.display = 'block';
      updateTracker(hist.concat(cur === null ? [] : [cur]));
      showLearning();
      checkSubmitReady();
    } else if (snap.currentScreen === 'page' && cur !== null) {
      decStartedAt = (typeof snap.startedAt === 'number') ? snap.startedAt : Date.now();
      decTimeExpired = false;
      if (Math.floor((Date.now() - decStartedAt)/1000) >= DEC_LIMIT_SECS) { decHandleTimeUp(); return; }
      decStartTimer();
      document.getElementById('tracker').style.display = 'block';
      // cur is pushed by goPage; pop it first so hist stays correct
      var target = cur; cur = null;
      // Temporarily remove the last hist entry equal to target push behavior
      goPage(target);
    } else {
      document.getElementById('introSection').style.display = 'block';
      currentScreen = 'introSection';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Time limit (10 min): count UP, lock with no score at the limit ──────
  function decFmt(t){ var m=Math.floor(t/60), sx=t%60; return (m<10?'0'+m:m)+':'+(sx<10?'0'+sx:sx); }
  function decEnsureTimerEl() {
    var el = document.getElementById('decTimer');
    if (el) return el;
    var bar = document.createElement('div');
    bar.id = 'decTimerBar';
    bar.style.cssText = 'position:fixed;top:10px;right:12px;z-index:9999;';
    bar.innerHTML = '<span style="font-weight:700;font-variant-numeric:tabular-nums;background:#111827;color:#fff;padding:6px 12px;border-radius:999px;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.2);">\u23F1\uFE0F <span id="decTimer">00:00</span></span>';
    document.body.appendChild(bar);
    return document.getElementById('decTimer');
  }
  function decRemoveTimerEl(){ var b=document.getElementById('decTimerBar'); if(b&&b.parentNode) b.parentNode.removeChild(b); }
  function decStartTimer() {
    if (decTimerIv) clearInterval(decTimerIv);
    if (!decStartedAt) decStartedAt = Date.now();
    var paint = function () {
      var elapsed = Math.max(0, Math.floor((Date.now() - decStartedAt) / 1000));
      var el = decEnsureTimerEl();
      if (elapsed >= DEC_LIMIT_SECS) { if (el) el.textContent = decFmt(DEC_LIMIT_SECS); decHandleTimeUp(); return; }
      if (el) {
        el.textContent = decFmt(elapsed);
        // The styled badge is el's parent <span> (not el.parentNode.firstChild,
        // which is the "⏱️ " text node and has no .style — the bug that
        // caused "Cannot set properties of undefined (setting 'background')"
        // and a blank page after Begin Exercise).
        var badge = el.parentNode;
        if (badge && badge.style) {
          badge.style.background = (elapsed >= DEC_LIMIT_SECS - 60) ? '#b91c1c' : '#111827';
        }
      }
    };
    paint();
    decTimerIv = setInterval(paint, 1000);
  }
  function decHandleTimeUp() {
    if (decTimeExpired) return;
    decTimeExpired = true;
    if (decTimerIv) { clearInterval(decTimerIv); decTimerIv = null; }
    decRemoveTimerEl();
    suppressPersist = true;
    clearStoredSession();
    // Hide all active sections and show the time-up notice.
    ['introSection','tracker','secUserForm'].forEach(function(id){ var e=document.getElementById(id); if(e) e.style.display='none'; });
    document.querySelectorAll('.page-section').forEach(function(p){ p.classList.remove('active'); });
    var mount = document.getElementById('page-mount') || document.body;
    if (mount) {
      mount.classList.add('active');
      mount.innerHTML =
        '<div style="max-width:560px;margin:clamp(28px,8vh,60px) auto;text-align:center;padding:clamp(24px,5vw,40px) clamp(18px,4vw,28px);">' +
          '<div style="font-size:48px;line-height:1;margin-bottom:18px;">\u23F1\uFE0F</div>' +
          '<h2 style="margin:0 0 12px;color:#b91c1c;font-weight:700;">Time\u2019s up</h2>' +
          '<p style="margin:0 0 8px;color:#374151;font-size:16px;line-height:1.6;">The 10-minute time limit for this assessment has been reached, so it has been closed.</p>' +
          '<p style="margin:0;color:#6b7280;font-size:14px;line-height:1.6;">Your responses were not scored. Tap \u201cStart over\u201d below to take the assessment again.</p>' +
          '<button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;min-height:48px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;border-radius:10px;cursor:pointer;width:100%;max-width:280px;">Start over</button>' +
        '</div>';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

})();
