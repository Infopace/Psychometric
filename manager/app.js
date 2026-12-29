// Update 2026-05-25: Privacy Notice opens in the same tab; form draft saved on its click so details are preserved on 'Back to the assessment'.
// app.js — Managerial Response Exercise. UI logic only.
// Build: 2026-05-20a — session token (replaces hardcoded secret), PII escaped
//        in PDF, CSP-safe (no inline handlers), state persistence + form draft,
//        validation summary, phone hardening, trim spaces, retry on upload,
//        date+time in PDF, learning numbered 1/2/3, audit metadata, take-again.
//        The 64 pairs + all scoring live in api/questions.php & api/score.php.

(function () {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────────────
  var STORAGE_KEY    = 'mre.session.v1';
  var FORM_DRAFT_KEY = 'mre.formdraft.v1';
  var SAVE_DEBOUNCE_MS = 400;
  var MRE_LIMIT_SECS = 30 * 60;   // 30-minute hard limit (intro states 30 minutes)
  var mreStartedAt = null;
  var mreTimeExpired = false;
  var mreTimerIv = null;

  // ── State ──────────────────────────────────────────────────────────────
  var gName='', gPhone='', gEmail='', gCompany='', gDesig='', gAddress='';
  var answered = 0;
  var PAIRS = [];
  var API_TOKEN = '';
  var currentScreen = 'step-details';
  var dataLoaded = false;
  var answers = {};                 // { 1: 1|2, ... }
  var lastScoreData = null;
  var suppressPersist = false, persistDebounceIv = null;
  var lastBuiltBlob = null, lastBuiltName = null, lastBuiltMeta = null;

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
    loadQuestions().then(function () { bindResume(); });
  }

  // ── Load questions (bootstrap token) ────────────────────────────────────
  function loadQuestions() {
    return fetch('api/questions.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ bootstrap: true }),
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (!data.success || !Array.isArray(data.pairs)) {
        throw new Error(data.error || 'Unexpected response from questions API');
      }
      PAIRS = data.pairs;
      API_TOKEN = data.token || '';
      dataLoaded = true;
    }).catch(function (err) {
      // Non-fatal at load; surfaced if the user tries to begin.
      console.error('questions load failed:', err);
    });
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
      if (company.length < 2) { markInvalid('u_company'); failures.push('Please enter your organization.'); }
      else if (/[<>{}\\|/*]/.test(company)) { markInvalid('u_company'); failures.push('Organization contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(company)) { markInvalid('u_company'); failures.push('Company / organisation must include letters, not only numbers.'); }

      var desig = document.getElementById('u_designation').value.trim();
      if (desig.length < 2) { markInvalid('u_designation'); failures.push('Please enter your designation.'); }
      else if (/[<>{}\\|/*]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation must include letters, not only numbers.'); }

      var address = document.getElementById('u_address').value.trim();
      if (address.length < 3) { markInvalid('u_address'); failures.push('Please enter your address.'); }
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
      document.getElementById('step-details').classList.add('hidden');
      document.getElementById('step-instructions').classList.remove('hidden');
      currentScreen = 'step-instructions';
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
    var begin = document.getElementById('btnBegin');
    if (begin) begin.addEventListener('click', startAssessment);
    var calc = document.getElementById('btnCalculate');
    if (calc) calc.addEventListener('click', checkAndScore);
    var fin = document.getElementById('finalBtn');
    if (fin) fin.addEventListener('click', submitAll);
  }

  // ── Step 2 → 3: begin ───────────────────────────────────────────────────
  function startAssessment() {
    var go = dataLoaded ? Promise.resolve() : loadQuestions();
    go.then(function () {
      if (!dataLoaded || !PAIRS.length) {
        alert('Could not load questions. Please refresh and try again.');
        return;
      }
      document.getElementById('step-instructions').classList.add('hidden');
      document.getElementById('step-assessment').classList.remove('hidden');
      currentScreen = 'step-assessment';
      buildPairs();
      mreStartedAt = Date.now(); mreTimeExpired = false;
      mreStartTimer();
      persistSnapshot();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // ── Render pairs (server data is trusted; still esc() as insurance) ──────
  // CSP-safe: radios carry data-pair instead of inline onchange.
  function buildPairs() {
    var container = document.getElementById('questions-container');
    var html = '';
    PAIRS.forEach(function (p, i) {
      var n = i + 1;
      html +=
        '<div class="question-card" id="pair' + n + '">'
        + '<div class="q-number"><span>#' + n + '</span> Select the statement that applies most to you</div>'
        + '<div class="options-grid">'
        + '<label class="mre-opt"><input type="radio" name="mre' + n + '" value="1" data-pair="' + n + '"><span>1. ' + esc(p[0]) + '</span></label>'
        + '<label class="mre-opt"><input type="radio" name="mre' + n + '" value="2" data-pair="' + n + '"><span>2. ' + esc(p[1]) + '</span></label>'
        + '</div></div>';
    });
    container.innerHTML = html;

    // Restore any previously chosen answers (resume)
    Object.keys(answers).forEach(function (k) {
      var v = answers[k];
      if (v === 1 || v === 2) {
        var el = document.querySelector('input[name="mre' + k + '"][value="' + v + '"]');
        if (el) { el.checked = true; var card = document.getElementById('pair' + k); if (card) card.classList.add('answered'); }
      }
    });
    recountAnswered();
  }

  // ── Delegated change handler for radios (replaces inline onchange) ──────
  function bindDelegation() {
    var container = document.getElementById('questions-container');
    if (!container) return;
    container.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.type === 'radio' && t.getAttribute('data-pair')) {
        onAnswer(parseInt(t.getAttribute('data-pair'), 10), parseInt(t.value, 10));
      }
    });
  }

  function onAnswer(n, val) {
    answers[n] = val;
    var pair = document.getElementById('pair' + n);
    if (pair && !pair.classList.contains('answered')) {
      pair.classList.add('answered');
    }
    recountAnswered();
    persistSnapshotDebounced();
  }

  function recountAnswered() {
    answered = 0;
    for (var i = 1; i <= 64; i++) { if (answers[i] === 1 || answers[i] === 2) answered++; }
    var ac = document.getElementById('answeredCount');
    if (ac) ac.textContent = answered;
    var pct = (answered / 64 * 100).toFixed(0);
    var pf = document.getElementById('progressFill'); if (pf) pf.style.width = pct + '%';
    var hb = document.getElementById('hdrBar');       if (hb) hb.style.width = pct + '%';
  }

  function getAnswers() {
    var out = {};
    for (var i = 1; i <= 64; i++) {
      var el = document.querySelector('input[name="mre' + i + '"]:checked');
      out[i] = el ? parseInt(el.value, 10) : null;
    }
    return out;
  }

  // ── Step 3 → 4: score ───────────────────────────────────────────────────
  function checkAndScore() {
    var ans = getAnswers();
    var missing = 0;
    for (var i = 1; i <= 64; i++) if (ans[i] === null) missing++;

    if (missing > 0) {
      document.getElementById('warnMsg').style.display = 'block';
      for (var j = 1; j <= 64; j++) {
        if (ans[j] === null) { document.getElementById('pair' + j).scrollIntoView({ behavior: 'smooth', block: 'center' }); break; }
      }
      return;
    }
    document.getElementById('warnMsg').style.display = 'none';

    fetchScore(ans).then(function (scoreData) {
      if (mreTimerIv) { clearInterval(mreTimerIv); mreTimerIv = null; }
      renderResults(scoreData);
      document.getElementById('step-assessment').classList.add('hidden');
      document.getElementById('step-results').classList.remove('hidden');
      currentScreen = 'step-results';
      persistSnapshot();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch(function (err) {
      alert('Scoring failed. Please try again.\n\n' + (err.message || ''));
    });
  }

  function fetchScore(answersObj) {
    return fetch('api/score.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token: API_TOKEN, answers: answersObj }),
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (!data.success) throw new Error(data.error || 'Unexpected response from score API');
      return data;
    });
  }

  // ── Render score grid + CF table from server HTML ───────────────────────
  // Server HTML is trusted (built from validated 1/2 ints + fixed style table).
  function renderResults(data) {
    document.getElementById('total1s').textContent = data.total1s;
    document.getElementById('total2s').textContent = data.total2s;
    document.getElementById('scoreGrid').innerHTML  = data.scoreGridHTML;
    document.getElementById('cfTableBody').innerHTML = data.cfTableHTML;
    lastScoreData = data;
  }

  // ── Learning gating + trim ──────────────────────────────────────────────
  function bindLearningInputs() {
    var ids = ['lp4','lp5','lp6','kd4','kd5','kd6','sd4','sd5','sd6'];
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', function () { checkLearning(); persistSnapshotDebounced(); });
      el.addEventListener('blur', function () {
        var v = el.value.replace(/^\s+/, '').replace(/\s+$/, '');
        if (v !== el.value) { el.value = v; checkLearning(); persistSnapshotDebounced(); }
      });
    });
    checkLearning();
  }

  function checkLearning() {
    var ids = ['lp4','lp5','lp6','kd4','kd5','kd6','sd4','sd5','sd6'];
    var allFilled = ids.every(function (id) {
      var el = document.getElementById(id);
      return el && el.value.trim() !== '';
    });
    var btn = document.getElementById('finalBtn');
    if (btn) btn.disabled = !allFilled;
  }

  // ── Final submission ────────────────────────────────────────────────────
  function submitAll() {
    var btn = document.getElementById('finalBtn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Generating PDF…';
    clearSubmitStatus();

    var overlay = document.getElementById('pdf-overlay');
    if (overlay) overlay.classList.add('active');

    ensureLibsLoaded().then(function () {
      return buildAndSend();
    }).then(function () {
      if (overlay) overlay.classList.remove('active');
    }).catch(function (err) {
      if (overlay) overlay.classList.remove('active');
      btn.textContent = 'Submit';
      btn.disabled = false;
      showSubmitStatus('PDF Error: ' + (err.message || 'unknown') + '. Your answers are safe — please try Submit again.', 'error');
    });
  }

  function ensureLibsLoaded() {
    var ready = function () { return window.jspdf && window.jspdf.jsPDF && typeof window.html2canvas === 'function'; };
    if (ready()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      var iv = setInterval(function () {
        if (ready()) { clearInterval(iv); resolve(); }
        else if (Date.now() - start > 5000) { clearInterval(iv); reject(new Error('PDF libraries failed to load. Check your connection.')); }
      }, 100);
    });
  }

  function buildAndSend() {
    var btn = document.getElementById('finalBtn');
    var lp = ['lp4','lp5','lp6'].map(function (id) { return document.getElementById(id) ? document.getElementById(id).value : ''; });
    var kd = ['kd4','kd5','kd6'].map(function (id) { return document.getElementById(id) ? document.getElementById(id).value : ''; });
    var sd = ['sd4','sd5','sd6'].map(function (id) { return document.getElementById(id) ? document.getElementById(id).value : ''; });

    var scoreData = lastScoreData;
    var scoreGridHTML = scoreData.scoreGridPDFHTML;
    var total1s = scoreData.total1s, total2s = scoreData.total2s;
    var dateStr = new Date().toLocaleString('en-IN', { day:'2-digit', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });

    // CRITICAL: every PII field + learning answer is esc()'d before being
    // written into the iframe document. Without this, a name like
    // <img src=x onerror=...> would execute during html2canvas rendering.
    var pdfHTML = '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>'
+ '* { box-sizing: border-box; margin: 0; padding: 0; }'
+ 'body { font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #1e293b; background: #ffffff; width: 860px; padding: 40px 48px; }'
+ '.pdf-hdr { border-bottom: 3px solid #8b5cf6; padding-bottom: 18px; margin-bottom: 24px; }'
+ '.pdf-hdr h1 { font-size: 20px; font-weight: 900; color: #0f172a; margin-bottom: 14px; text-align: center; }'
+ '.pdf-chips { display: flex; flex-wrap: wrap; gap: 10px; }'
+ '.pdf-chip { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 14px; font-size: 12px; min-width: 180px; }'
+ '.pdf-chip strong { display: block; font-size: 10px; color: #8b5cf6; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 2px; }'
+ '.pdf-chip span { color: #1e293b; font-weight: 600; }'
+ '.section-title { font-size: 14px; font-weight: 800; color: #0f172a; border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }'
+ '.section-title small { font-size: 10px; font-weight: 500; color: #64748b; letter-spacing: 1px; text-transform: uppercase; }'
+ '.score-grid { border-collapse: collapse; width: 100%; font-size: 11px; margin-bottom: 20px; }'
+ '.score-grid th { background: #1e293b; color: #fff; padding: 6px 4px; font-weight: 700; text-align: center; border: 1px solid #334155; font-size: 10px; }'
+ '.score-grid th.ones-hdr { background: #f43f5e; }'
+ '.score-grid td { padding: 0; text-align: center; border: 1px solid #e2e8f0; vertical-align: top; min-width: 40px; }'
+ '.score-grid tr:nth-child(even) td { background: #f8fafc; }'
+ '.score-grid td .q-num { font-size: 8px; font-weight: 600; color: #94a3b8; background: #f1f5f9; padding: 2px 0; display: block; border-bottom: 1px solid #e2e8f0; }'
+ '.score-grid td .q-ans { font-size: 15px; font-weight: 800; padding: 5px 0; display: block; }'
+ '.score-grid td.v1 .q-ans { color: #f43f5e; }'
+ '.score-grid td.v2 .q-ans { color: #06b6d4; }'
+ '.score-grid td.ones-cell { background: #fff0f3; border-left: 2px solid #f43f5e; }'
+ '.score-grid td.ones-cell .q-ans { color: #f43f5e; font-size: 17px; }'
+ '.score-grid tr.twos-row td { background: #ecfeff; }'
+ '.score-grid tr.twos-row td .q-num { background: #cffafe; color: #0e7490; }'
+ '.score-grid tr.twos-row td .q-ans { color: #06b6d4; }'
+ '.totals-row { display: flex; gap: 16px; margin-bottom: 24px; }'
+ '.total-box { flex: 1; padding: 14px 20px; text-align: center; border: 2px solid #1e293b; border-radius: 8px; }'
+ '.total-box-label { font-size: 10px; font-weight: 700; color: #64748b; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 6px; }'
+ '.total-box-val { font-size: 40px; font-weight: 900; line-height: 1; }'
+ '.total-box.ones .total-box-val { color: #f43f5e; }'
+ '.total-box.twos .total-box-val { color: #06b6d4; }'
+ '.cf-table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }'
+ '.cf-table th { background: #1e293b; color: #fff; padding: 9px 14px; font-size: 12px; font-weight: 700; text-align: center; border: 1px solid #334155; }'
+ '.cf-table td { padding: 9px 14px; border: 1px solid #e2e8f0; font-size: 13px; text-align: center; }'
+ '.cf-table tr:nth-child(odd) td { background: #f8fafc; }'
+ '.cf-table td:nth-child(2) { text-align: left; font-weight: 600; }'
+ '.learning-title { font-size: 16px; font-weight: 800; color: #0f172a; text-align: center; margin: 28px 0 16px; padding: 10px 0; border-top: 2px solid #1e293b; border-bottom: 2px solid #1e293b; }'
+ '.step-label { font-size: 13px; font-weight: 700; color: #0f172a; border-left: 4px solid #8b5cf6; padding-left: 10px; margin: 18px 0 6px; display: block; }'
+ '.ml-table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }'
+ '.ml-table th { background: #1e293b; color: #fff; padding: 9px 14px; text-align: left; font-size: 12px; font-weight: 700; border: 1px solid #334155; }'
+ '.ml-table td { border: 1px solid #e2e8f0; padding: 11px 14px; font-size: 13px; vertical-align: top; line-height: 1.6; color: #1e293b; }'
+ '.ml-table td.sn { width: 36px; text-align: center; font-weight: 800; font-size: 14px; color: #8b5cf6; background: #f5f3ff; border-right: 1px solid #e2e8f0; }'
+ '.footer { text-align: center; font-size: 10px; color: #94a3b8; margin-top: 28px; padding-top: 10px; border-top: 1px solid #e2e8f0; }'
+ '</style></head><body>'
+ '<div class="pdf-hdr"><h1>Managerial Response Exercise — Results</h1><div class="pdf-chips">'
+ '<div class="pdf-chip"><strong>Name</strong><span>' + esc(gName) + '</span></div>'
+ '<div class="pdf-chip"><strong>Email</strong><span>' + esc(gEmail) + '</span></div>'
+ '<div class="pdf-chip"><strong>Phone</strong><span>' + esc(gPhone) + '</span></div>'
+ '<div class="pdf-chip"><strong>Company</strong><span>' + esc(gCompany) + '</span></div>'
+ '<div class="pdf-chip"><strong>Designation</strong><span>' + esc(gDesig) + '</span></div>'
+ '<div class="pdf-chip"><strong>Address</strong><span>' + esc(gAddress) + '</span></div>'
+ '</div></div>'
+ '<div class="section-title">Individual Response Sheet <small>Your Choices — 1 or 2</small></div>'
+ '<table class="score-grid">' + scoreGridHTML + '</table>'
+ '<div class="totals-row">'
+ '<div class="total-box ones"><div class="total-box-label">Total 1\'s</div><div class="total-box-val">' + esc(total1s) + '</div></div>'
+ '<div class="total-box twos"><div class="total-box-label">Total 2\'s</div><div class="total-box-val">' + esc(total2s) + '</div></div>'
+ '</div>'
+ '<div class="section-title">MRE Correction Factor <small>Reference Table</small></div>'
+ '<table class="cf-table"><thead><tr><th style="width:50px;">#</th><th>Style</th><th style="width:140px;">Correction Factor</th></tr></thead><tbody>'
+ '<tr><td>1</td><td>DESERTER</td><td>+1</td></tr>'
+ '<tr><td>2</td><td>MISSIONARY</td><td>+2</td></tr>'
+ '<tr><td>3</td><td>AUTOCRAT</td><td>+1</td></tr>'
+ '<tr><td>4</td><td>COMPROMISER</td><td>+0</td></tr>'
+ '<tr><td>5</td><td>BEAUROCRAT</td><td>+3</td></tr>'
+ '<tr><td>6</td><td>DEVELOPER</td><td>-1</td></tr>'
+ '<tr><td>7</td><td>BEN. AUTOCRAT</td><td>0</td></tr>'
+ '<tr><td>8</td><td>EXECUTIVE</td><td>-4</td></tr>'
+ '</tbody></table>'
+ '<div class="learning-title">My Learning from the Module</div>'
+ '<span class="step-label">Step One: Most Significant Learning Points</span>'
+ '<table class="ml-table"><tr><th colspan="2">Most Significant "Learning Points"</th></tr>'
+ '<tr><td class="sn">1.</td><td>' + esc(lp[0]) + '</td></tr>'
+ '<tr><td class="sn">2.</td><td>' + esc(lp[1]) + '</td></tr>'
+ '<tr><td class="sn">3.</td><td>' + esc(lp[2]) + '</td></tr></table>'
+ '<span class="step-label">Step Two: Keep Doing</span>'
+ '<table class="ml-table"><tr><th colspan="2">Most Significant "Keep Doing" Responses</th></tr>'
+ '<tr><td class="sn">1.</td><td>' + esc(kd[0]) + '</td></tr>'
+ '<tr><td class="sn">2.</td><td>' + esc(kd[1]) + '</td></tr>'
+ '<tr><td class="sn">3.</td><td>' + esc(kd[2]) + '</td></tr></table>'
+ '<span class="step-label">Step Three: Stop Doing</span>'
+ '<table class="ml-table"><tr><th colspan="2">Most Significant "Stop Doing" Responses</th></tr>'
+ '<tr><td class="sn">1.</td><td>' + esc(sd[0]) + '</td></tr>'
+ '<tr><td class="sn">2.</td><td>' + esc(sd[1]) + '</td></tr>'
+ '<tr><td class="sn">3.</td><td>' + esc(sd[2]) + '</td></tr></table>'
+ '<div class="footer">Generated on ' + esc(dateStr) + '</div>'
+ '</body></html>';

    return new Promise(function (resolve, reject) {
      var iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;top:-99999px;left:-99999px;width:860px;height:1200px;border:none;visibility:hidden;';
      document.body.appendChild(iframe);

      iframe.onload = function () {
        (function () {
          try {
            var iDoc = iframe.contentDocument || iframe.contentWindow.document;
            setTimeout(function () {
              var h = Math.max(iDoc.body.scrollHeight, iDoc.documentElement.scrollHeight, 1200);
              iframe.style.height = h + 'px';
              setTimeout(function () {
                html2canvas(iDoc.body, {
                  scale: 2, useCORS: true, allowTaint: true, logging: false,
                  backgroundColor: '#ffffff', width: 860, height: h, windowWidth: 860, scrollX: 0, scrollY: 0,
                }).then(function (canvas) {
                  document.body.removeChild(iframe);
                  finishPdf(canvas, lp, kd, sd, scoreData).then(resolve, reject);
                }).catch(function (e) { if (iframe.parentNode) document.body.removeChild(iframe); reject(e); });
              }, 200);
            }, 700);
          } catch (e) { if (iframe.parentNode) document.body.removeChild(iframe); reject(e); }
        })();
      };
      iframe.onerror = function (e) { if (iframe.parentNode) document.body.removeChild(iframe); reject(e); };

      var iDoc = iframe.contentDocument || iframe.contentWindow.document;
      iDoc.open(); iDoc.write(pdfHTML); iDoc.close();
    });
  }

  function finishPdf(canvas, lp, kd, sd, scoreData) {
    var jsPDFCtor = window.jspdf.jsPDF;
    var doc = new jsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    var pageW = doc.internal.pageSize.getWidth();
    var pageH = doc.internal.pageSize.getHeight();
    var pxPerMM = canvas.width / pageW;

    var remaining = pageW * (canvas.height / canvas.width);
    var yOffset = 0;
    while (remaining > 0.5) {
      var sliceH = Math.min(pageH, remaining);
      var sy = Math.round(yOffset * pxPerMM);
      var sh = Math.round(sliceH * pxPerMM);
      var sc = document.createElement('canvas');
      sc.width = canvas.width; sc.height = Math.max(sh, 1);
      sc.getContext('2d').drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
      doc.addImage(sc.toDataURL('image/jpeg', 0.97), 'JPEG', 0, 0, pageW, sliceH);
      remaining -= sliceH; yOffset += sliceH;
      if (remaining > 0.5) doc.addPage();
    }

    var pdfBlob = doc.output('blob');
    var safeName = gName.replace(/\s+/g, '-').replace(/[^A-Za-z0-9_\-]/g, '_');
    var fname = 'MRE-Results-' + (safeName || 'participant') + '-' + Date.now() + '.pdf';

    var dlUrl = URL.createObjectURL(pdfBlob);
    var a = document.createElement('a');
    a.href = dlUrl; a.download = fname; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(dlUrl); document.body.removeChild(a); }, 2000);

    lastBuiltBlob = pdfBlob; lastBuiltName = fname;
    lastBuiltMeta = {
      name: gName, phone: gPhone, email: gEmail, company: gCompany,
      designation: gDesig, address: gAddress,
      total1s: scoreData.total1s, total2s: scoreData.total2s,
      learning: { lp: lp, kd: kd, sd: sd },
      submitted_at: new Date().toISOString()
    };

    var btn = document.getElementById('finalBtn');
    return uploadPdf(pdfBlob, fname, lastBuiltMeta).then(function () {
      showSubmitStatus('✓ Your report has been downloaded and saved to our server.', 'success', { takeAgain: true });
      suppressPersist = true;
      clearStoredSession();
      if (btn) { btn.textContent = '✓ Submitted'; btn.style.background = 'linear-gradient(135deg, #10b981, #059669)'; }
    }).catch(function (uploadErr) {
      showSubmitStatus('Your report was downloaded to your device, but the server copy could not be saved: '
        + (uploadErr.message || 'network error') + '. Please click Retry.', 'error', { retry: true, takeAgain: true });
      if (btn) { btn.textContent = 'Submit'; btn.disabled = false; }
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
      var rb = document.createElement('button');
      rb.type = 'button'; rb.className = 'btn-inline'; rb.textContent = 'Retry upload';
      rb.addEventListener('click', retryUpload);
      el.appendChild(document.createElement('br')); el.appendChild(rb);
    }
    if (opts.takeAgain) {
      var ta = document.createElement('button');
      ta.type = 'button'; ta.className = 'btn-inline secondary'; ta.textContent = 'Take exercise again';
      ta.addEventListener('click', takeAgain);
      if (!opts.retry) el.appendChild(document.createElement('br'));
      el.appendChild(ta);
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
    if (currentScreen === 'step-details') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1, currentScreen: currentScreen, answers: answers,
        user: { gName:gName, gPhone:gPhone, gEmail:gEmail, gCompany:gCompany, gDesig:gDesig, gAddress:gAddress },
        learning: collectLearning(),
        startedAt: mreStartedAt,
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
      if (snap.currentScreen === 'step-details') { localStorage.removeItem(STORAGE_KEY); return null; }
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
      var go = dataLoaded ? Promise.resolve() : loadQuestions();
      go.then(function () { restoreFromSnapshot(snap); card.hidden = true; });
    });
    document.getElementById('discardBtn').addEventListener('click', function () {
      clearStoredSession(); card.hidden = true;
    });
  }
  function restoreFromSnapshot(snap) {
    var u = snap.user || {};
    gName=u.gName||''; gPhone=u.gPhone||''; gEmail=u.gEmail||'';
    gCompany=u.gCompany||''; gDesig=u.gDesig||''; gAddress=u.gAddress||'';
    answers = (snap.answers && typeof snap.answers === 'object') ? snap.answers : {};

    document.getElementById('step-details').classList.add('hidden');

    if (snap.learning) {
      Object.keys(snap.learning).forEach(function (id) {
        var el = document.getElementById(id);
        if (el && snap.learning[id]) el.value = snap.learning[id];
      });
    }

    if (snap.currentScreen === 'step-instructions') {
      document.getElementById('step-instructions').classList.remove('hidden');
      currentScreen = 'step-instructions';
    } else if (snap.currentScreen === 'step-assessment') {
      document.getElementById('step-assessment').classList.remove('hidden');
      currentScreen = 'step-assessment';
      buildPairs();
      mreStartedAt = (typeof snap.startedAt === 'number') ? snap.startedAt : Date.now();
      mreTimeExpired = false;
      if (Math.floor((Date.now() - mreStartedAt) / 1000) >= MRE_LIMIT_SECS) { mreHandleTimeUp(); }
      else { mreStartTimer(); }
    } else if (snap.currentScreen === 'step-results') {
      // Re-score from stored answers to rebuild the results grid.
      var ansObj = {};
      for (var i = 1; i <= 64; i++) ansObj[i] = (answers[i] === 1 || answers[i] === 2) ? answers[i] : null;
      var complete = true;
      for (var k = 1; k <= 64; k++) if (ansObj[k] === null) { complete = false; break; }
      if (complete) {
        fetchScore(ansObj).then(function (data) {
          renderResults(data);
          document.getElementById('step-results').classList.remove('hidden');
          currentScreen = 'step-results';
          checkLearning();
        }).catch(function () {
          document.getElementById('step-instructions').classList.remove('hidden');
          currentScreen = 'step-instructions';
        });
      } else {
        document.getElementById('step-assessment').classList.remove('hidden');
        currentScreen = 'step-assessment';
        buildPairs();
      }
    } else {
      document.getElementById('step-instructions').classList.remove('hidden');
      currentScreen = 'step-instructions';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Time limit (30 min): count UP, lock with no score at the limit ──────
  function mreFmt(t){ var m=Math.floor(t/60), s=t%60; return (m<10?'0'+m:m)+':'+(s<10?'0'+s:s); }
  function mreEnsureTimerEl() {
    var el = document.getElementById('mreTimer');
    if (el) return el;
    var host = document.getElementById('step-assessment');
    if (!host) return null;
    var bar = document.createElement('div');
    bar.id = 'mreTimerBar';
    bar.style.cssText = 'position:sticky;top:0;z-index:50;display:flex;justify-content:flex-end;padding:8px 4px;';
    bar.innerHTML = '<span style="font-weight:700;font-variant-numeric:tabular-nums;background:#111827;color:#fff;padding:6px 12px;border-radius:999px;font-size:14px;">\u23F1\uFE0F <span id="mreTimer">00:00</span></span>';
    host.insertBefore(bar, host.firstChild);
    return document.getElementById('mreTimer');
  }
  function mreStartTimer() {
    if (mreTimerIv) clearInterval(mreTimerIv);
    if (!mreStartedAt) mreStartedAt = Date.now();
    var paint = function () {
      var elapsed = Math.max(0, Math.floor((Date.now() - mreStartedAt) / 1000));
      var el = mreEnsureTimerEl();
      if (elapsed >= MRE_LIMIT_SECS) { if (el) el.textContent = mreFmt(MRE_LIMIT_SECS); mreHandleTimeUp(); return; }
      if (el) { el.textContent = mreFmt(elapsed); el.parentNode.style.background = (elapsed >= MRE_LIMIT_SECS - 60) ? '#b91c1c' : '#111827'; }
    };
    paint();
    mreTimerIv = setInterval(paint, 1000);
  }
  function mreHandleTimeUp() {
    if (mreTimeExpired) return;
    mreTimeExpired = true;
    if (mreTimerIv) { clearInterval(mreTimerIv); mreTimerIv = null; }
    suppressPersist = true;
    clearStoredSession();
    var host = document.getElementById('step-assessment');
    if (host) {
      host.innerHTML =
        '<div style="max-width:560px;margin:clamp(28px,8vh,60px) auto;text-align:center;padding:clamp(24px,5vw,40px) clamp(18px,4vw,28px);">' +
          '<div style="font-size:48px;line-height:1;margin-bottom:18px;">\u23F1\uFE0F</div>' +
          '<h2 style="margin:0 0 12px;color:#b91c1c;font-weight:700;">Time\u2019s up</h2>' +
          '<p style="margin:0 0 8px;color:#374151;font-size:16px;line-height:1.6;">The 30-minute time limit for this assessment has been reached, so it has been closed.</p>' +
          '<p style="margin:0;color:#6b7280;font-size:14px;line-height:1.6;">Your responses were not scored. Tap \u201cStart over\u201d below to take the assessment again.</p>' +
          '<button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;min-height:48px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;border-radius:10px;cursor:pointer;width:100%;max-width:280px;">Start over</button>' +
        '</div>';
      var _rb = document.getElementById('timeUpRestartBtn');
      if (_rb) _rb.addEventListener('click', function(){ location.reload(); });
      host.classList.remove('hidden');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

})();
