// Update 2026-05-25: Privacy Notice opens in the same tab; form draft saved on its click so details are preserved on 'Back to the assessment'.
/* =====================================================================
   app.js — My Selling Style Assessment
   Build: 2026-05-20b — privacy page self-contained (readable on dark theme),
          single retake button (removed duplicate take-again from banner).
   Prior (20260520a): session token, PII escaping in PDF, validation summary,
          state persistence + form draft, retry on upload, date+time in PDF,
          trim spaces, CSP-safe (no inline JS).
   Questions/scoreKey/styles live in api/*.php and never appear here.
   ===================================================================== */

(function () {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────────────
  var STORAGE_KEY    = 'selling.session.v1';
  var FORM_DRAFT_KEY = 'selling.formdraft.v1';
  var SAVE_DEBOUNCE_MS = 400;

  // ── Data (from api/questions.php) ──────────────────────────────────────
  var questions = [];
  var styles    = {};
  var API_TOKEN = '';

  // ── State ──────────────────────────────────────────────────────────────
  var curQ = 0, answers = [], secs = 0, timerRef = null, startedAt = null;
  var TIME_LIMIT_SECS = 10 * 60;  // 10-minute hard limit (matches intro "10 Minutes")
  var timeExpired = false;
  var currentScreen = 'user-form-section';
  var suppressPersist = false, persistDebounceIv = null;
  var lastBuiltBlob = null, lastBuiltName = null, lastBuiltMeta = null;
  var dataLoaded = false;

  var userDetails = { name:'', phone:'', email:'', company:'', designation:'', address:'' };

  // ── HTML escape (for any value placed into innerHTML / PDF HTML) ─────────
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  /* ═══════════ BACKGROUND ANIMATION (unchanged) ═══════════ */
  (function initBackground(){
    var canvas = document.getElementById('canvas-bg');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var W, H, gridOffset = 0;
    function resize(){ W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
    resize(); window.addEventListener('resize', resize);
    function draw(){
      ctx.clearRect(0,0,W,H);
      var skyGrad = ctx.createLinearGradient(0,0,0,H);
      skyGrad.addColorStop(0,'#000'); skyGrad.addColorStop(0.5,'#050510'); skyGrad.addColorStop(1,'#0a0010');
      ctx.fillStyle = skyGrad; ctx.fillRect(0,0,W,H);
      ctx.strokeStyle = 'rgba(212,175,55,0.15)'; ctx.lineWidth = 1;
      var horizon = H*0.4, gridSpacing = 80, centerX = W/2;
      gridOffset += 0.5; if(gridOffset >= gridSpacing) gridOffset = 0;
      for(var i=-20;i<=20;i++){
        var bottomX = centerX+(i*gridSpacing*3), topX = centerX+(i*gridSpacing*0.5);
        ctx.beginPath(); ctx.moveTo(topX,horizon); ctx.lineTo(bottomX,H); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(212,175,55,0.1)';
      var y = horizon, spacing = 5;
      while(y < H){ y += spacing; spacing *= 1.1; ctx.beginPath(); ctx.moveTo(0,y+gridOffset); ctx.lineTo(W,y+gridOffset); ctx.stroke(); }
      var glowGrad = ctx.createRadialGradient(centerX,horizon,0,centerX,horizon,W/2);
      glowGrad.addColorStop(0,'rgba(212,175,55,0.1)'); glowGrad.addColorStop(1,'transparent');
      ctx.fillStyle = glowGrad; ctx.fillRect(0,0,W,H);
      requestAnimationFrame(draw);
    }
    draw();
  })();

  /* ═══════════ INIT ═══════════ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else { init(); }

  function init() {
    var ss = document.getElementById('submitStatus'); if (ss) ss.hidden = true;
    var rc = document.getElementById('resumeCard');   if (rc) rc.hidden = true;

    bindForm();
    bindNav();
    loadAssessmentData().then(function () {
      bindResume();
    });
  }

  /* ═══════════ LOAD DATA ═══════════ */
  function loadAssessmentData() {
    return fetch('api/questions.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ bootstrap: true }),
    }).then(function (res) {
      return res.text().then(function (rawText) {
        var data;
        try { data = JSON.parse(rawText); }
        catch (e) {
          showFatal('Server returned a non-JSON response. PHP may not be running, or the API path is wrong.');
          throw e;
        }
        if (data.status !== 'success') throw new Error(data.message || 'Server error loading questions.');
        questions = data.questions;
        styles    = data.styles;
        API_TOKEN = data.token;
        if (!answers.length) answers = new Array(questions.length).fill(null);
        dataLoaded = true;
      });
    }).catch(function (err) {
      if (!dataLoaded) showFatal(err.message || 'Unable to load assessment.');
    });
  }

  function showFatal(msg) {
    var d = document.createElement('div');
    d.style.cssText = 'font-family:sans-serif;background:#111;color:#fff;border-radius:16px;max-width:600px;margin:40px auto;padding:40px;';
    var h = document.createElement('h2'); h.style.color = '#ef4444'; h.textContent = '⚠️ Unable to load assessment';
    var p = document.createElement('p'); p.style.cssText = 'color:#aaa;margin-top:12px;'; p.textContent = msg;
    d.appendChild(h); d.appendChild(p);
    document.body.innerHTML = '';
    document.body.appendChild(d);
  }

  /* ═══════════ FORM ═══════════ */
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
    var emailInput = document.getElementById('u_email');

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

      var rawPhone = phoneInput.value;
      var digits = rawPhone.replace(/\D/g, '');
      var mobile = (digits.indexOf('91') === 0 && digits.length === 12) ? digits.slice(2) : digits;
      var phoneChk = checkIndianMobile(mobile);
      if (!phoneChk.ok) {
        if (phoneErr) { phoneErr.textContent = phoneChk.msg; phoneErr.style.display = 'block'; }
        markInvalid('u_phone'); var pw = document.getElementById('phone-wrap'); if (pw) pw.classList.add('input-invalid');
        failures.push(phoneChk.msg);
      }

      var email = emailInput.value.trim();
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

      if (!dataLoaded) {
        showFormSummary(['The assessment is still loading. Please wait a moment and try again.']);
        return;
      }

      userDetails.name        = name;
      userDetails.phone       = '+91 ' + mobile;
      userDetails.email       = email;
      userDetails.company     = company;
      userDetails.designation = desig;
      userDetails.address     = address;

      document.getElementById('name-input').value = name;
      clearFormDraft();

      document.getElementById('user-form-section').style.display = 'none';
      document.getElementById('intro').style.display = 'flex';
      currentScreen = 'intro';
      persistSnapshot();
      window.scrollTo(0, 0);
    });
  }

  function isReasonableEmail(s) {
    if (!s || s.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  // Hardened Indian mobile validation: rejects all-same-digit and strict
  // ascending/descending sequences in addition to the [6-9][0-9]{9} format.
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

  /* ═══════════ NAV BUTTONS (replaces inline onclick) ═══════════ */
  function bindNav() {
    var begin = document.getElementById('btnBegin');
    if (begin) begin.addEventListener('click', beginAssessment);
    var prev = document.getElementById('btn-prev');
    if (prev) prev.addEventListener('click', prevQ);
    var next = document.getElementById('btn-next');
    if (next) next.addEventListener('click', nextQ);
    var retake = document.getElementById('btnRetake');
    if (retake) retake.addEventListener('click', takeAgain);
  }

  /* ═══════════ ASSESSMENT ═══════════ */
  function beginAssessment() {
    document.getElementById('intro').style.display = 'none';
    document.getElementById('assessment').style.display = 'block';
    document.getElementById('progress-info').style.display = 'block';
    currentScreen = 'assessment';
    startedAt = Date.now();   // anchor: deadline is startedAt + TIME_LIMIT_SECS
    secs = 0;
    timeExpired = false;
    renderQ();
    startTimer();
    persistSnapshot();
  }

  function startTimer() {
    if (timerRef) clearInterval(timerRef);
    if (!startedAt) startedAt = Date.now() - (secs * 1000);
    // Count UP from 0:00, anchored to startedAt so the elapsed time reflects
    // real wall-clock time since the test began — a hard refresh, time on the
    // resume card, or a closed tab never pauses it. At TIME_LIMIT_SECS the test
    // locks (time's up).
    var paint = function () {
      secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      if (secs >= TIME_LIMIT_SECS) {
        var el0 = document.getElementById('timer-val');
        if (el0) {
          var lm = Math.floor(TIME_LIMIT_SECS/60), ls = TIME_LIMIT_SECS % 60;
          el0.textContent = lm + ':' + (ls < 10 ? '0' + ls : ls);
          el0.style.color = '#c0392b';
        }
        handleTimeUp();
        return;
      }
      var m = Math.floor(secs/60), s = secs % 60;
      var el = document.getElementById('timer-val');
      if (el) {
        el.textContent = m + ':' + (s < 10 ? '0' + s : s);
        // Visual urgency in the final minute.
        if (secs >= TIME_LIMIT_SECS - 60) el.style.color = '#c0392b';
      }
    };
    paint();
    timerRef = setInterval(paint, 1000);
  }

  // Time limit reached (live, or detected on resume): lock the test and show a
  // "time's up" state. The assessment is NOT scored.
  function handleTimeUp() {
    if (timeExpired) return;
    timeExpired = true;
    if (timerRef) { clearInterval(timerRef); timerRef = null; }
    suppressPersist = true;
    clearStoredSession();
    showTimeUp();
  }

  function showTimeUp() {
    // Hide the question UI and present a clear, non-scored "time's up" message.
    var assess = document.getElementById('assessment');
    var prog   = document.getElementById('progress-info');
    if (prog) prog.style.display = 'none';
    if (assess) {
      assess.innerHTML =
        '<div class="timeup-wrap" style="max-width:560px;margin:clamp(28px,8vh,60px) auto;text-align:center;padding:clamp(24px,5vw,40px) clamp(18px,4vw,28px);">' +
          '<div style="font-size:48px;line-height:1;margin-bottom:18px;">⏱️</div>' +
          '<h2 style="margin:0 0 12px;color:#c0392b;font-weight:700;">Time\u2019s up</h2>' +
          '<p style="margin:0 0 8px;color:#374151;font-size:16px;line-height:1.6;">' +
            'The 10-minute time limit for this assessment has been reached, so it has been closed.' +
          '</p>' +
          '<p style="margin:0;color:#6b7280;font-size:14px;line-height:1.6;">' +
            'Your responses were not scored. Tap \u201cStart over\u201d below to take the assessment again.' +
          '</p>' +
          '<button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;min-height:48px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;border-radius:10px;cursor:pointer;width:100%;max-width:280px;">Start over</button>' +
        '</div>';
      var _rb = document.getElementById('timeUpRestartBtn');
      if (_rb) _rb.addEventListener('click', function(){ location.reload(); });
      assess.style.display = 'block';
    }
    window.scrollTo(0, 0);
  }

  function renderQ() {
    var q = questions[curQ];
    if (!q) return;
    var wrap = document.getElementById('q-wrap');
    wrap.style.animation = 'none'; void wrap.offsetWidth; wrap.style.animation = 'slideIn 0.5s ease forwards';
    document.getElementById('q-num-big').textContent = String(curQ+1).padStart(2,'0');
    document.getElementById('prog-cur').textContent  = curQ+1;
    document.getElementById('scenario-text').textContent = q.text;

    var list = document.getElementById('options-list');
    list.textContent = '';
    q.opts.forEach(function (opt) {
      var card = document.createElement('div');
      card.className = 'option-card' + (answers[curQ] === opt.l ? ' selected' : '');
      // Build via DOM (no innerHTML). Server data is trusted but this is cheap insurance.
      var letterCol = document.createElement('div');
      letterCol.className = 'opt-letter-col';
      letterCol.textContent = opt.l;
      var optText = document.createElement('div');
      optText.className = 'opt-text';
      optText.textContent = opt.t;
      card.appendChild(letterCol);
      card.appendChild(optText);
      card.addEventListener('click', function () { selectOpt(opt.l); });
      list.appendChild(card);
    });

    document.getElementById('btn-prev').disabled = curQ === 0;
    var btnNext = document.getElementById('btn-next');
    if (curQ === questions.length - 1) {
      btnNext.className = 'btn-nav finish';
      setNavLabel(btnNext, 'View Results');
    } else {
      btnNext.className = 'btn-nav next';
      setNavLabel(btnNext, 'Next');
    }
    document.getElementById('progress-bar').style.width = ((curQ/questions.length)*100) + '%';
  }

  function setNavLabel(btn, label) {
    btn.textContent = label + ' ';
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width','14'); svg.setAttribute('height','14');
    svg.setAttribute('viewBox','0 0 14 14'); svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor'); svg.setAttribute('stroke-width','2');
    svg.setAttribute('stroke-linecap','round');
    var path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d','M5 2l5 5-5 5');
    svg.appendChild(path);
    btn.appendChild(svg);
  }

  function selectOpt(letter) {
    answers[curQ] = letter;
    document.querySelectorAll('.option-card').forEach(function (c) {
      var col = c.querySelector('.opt-letter-col');
      c.classList.toggle('selected', col && col.textContent === letter);
    });
    document.getElementById('progress-bar').style.width = (((curQ+1)/questions.length)*100) + '%';
    persistSnapshotDebounced();
  }

  function prevQ() { if (curQ > 0) { curQ--; renderQ(); } }

  function nextQ() {
    if (!answers[curQ]) {
      var list = document.getElementById('options-list');
      list.style.outline = '2px solid rgba(192,57,43,0.6)';
      setTimeout(function () { list.style.outline = ''; }, 800);
      return;
    }
    if (curQ < questions.length - 1) { curQ++; renderQ(); persistSnapshot(); }
    else showResults();
  }

  /* ═══════════ RESULTS ═══════════ */
  function showResults() {
    clearInterval(timerRef);

    var payload = { token: API_TOKEN, answers: answers };
    fetch('api/score.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    }).then(function (res) {
      return res.text().then(function (rawText) {
        var scoreData;
        try { scoreData = JSON.parse(rawText); }
        catch (e) { throw new Error('Score server returned a non-JSON response.'); }
        if (scoreData.status !== 'success') throw new Error(scoreData.message || 'Scoring error');
        renderResults(scoreData);
      });
    }).catch(function (err) {
      alert('Scoring error: ' + (err.message || 'unknown'));
    });
  }

  function renderResults(scoreData) {
    var scores = scoreData.scores;
    var sorted = scoreData.sorted;
    var topKey = scoreData.topKey;
    var info   = scoreData.topInfo;
    styles = scoreData.styles;

    document.getElementById('assessment').style.display = 'none';
    document.getElementById('progress-info').style.display = 'none';
    document.getElementById('results').style.display = 'block';
    currentScreen = 'results';

    var name = document.getElementById('name-input').value.trim();
    document.getElementById('res-name').textContent       = name ? (name + "'s Profile") : 'Your Sales Profile';
    document.getElementById('res-style-name').textContent = info.name;
    document.getElementById('res-watermark').textContent  = topKey;
    document.getElementById('pp-code').textContent        = topKey + ' — ' + info.short;
    document.getElementById('pp-name').textContent        = info.name;
    document.getElementById('pp-desc').textContent        = info.desc;

    var traitsWrap = document.getElementById('pp-traits');
    traitsWrap.textContent = '';
    info.traits.forEach(function (t) {
      var span = document.createElement('span'); span.className = 'trait-tag'; span.textContent = t;
      traitsWrap.appendChild(span);
    });

    var rowsEl = document.getElementById('score-rows');
    rowsEl.textContent = '';
    sorted.forEach(function (pair, idx) {
      var key = pair[0], val = pair[1], s = styles[key];
      var row = document.createElement('div');
      row.className = 'score-row' + (idx === 0 ? ' is-top' : '');
      var d1 = document.createElement('div');
      var lbl = document.createElement('span'); lbl.className = 'sr-label'; lbl.textContent = s.name;
      var code = document.createElement('span'); code.className = 'sr-code'; code.textContent = key;
      d1.appendChild(lbl); d1.appendChild(code);
      var track = document.createElement('div'); track.className = 'sr-track';
      var fill = document.createElement('div');
      fill.className = 'sr-fill fill-' + s.cls;
      fill.setAttribute('data-w', String((val/questions.length)*100));
      fill.style.width = '0';
      track.appendChild(fill);
      var num = document.createElement('div'); num.className = 'sr-num' + (idx===0?' top':''); num.textContent = val;
      row.appendChild(d1); row.appendChild(track); row.appendChild(num);
      rowsEl.appendChild(row);
    });
    setTimeout(function () {
      document.querySelectorAll('.sr-fill').forEach(function (el) { el.style.width = el.dataset.w + '%'; });
    }, 150);

    var cardsEl = document.getElementById('style-cards');
    cardsEl.textContent = '';
    Object.keys(styles).forEach(function (key) {
      var s = styles[key];
      var card = document.createElement('div');
      card.className = 'style-card ' + s.cls + (key === topKey ? ' is-primary' : '');
      var badge = document.createElement('div'); badge.className = 'sc-badge'; badge.textContent = key;
      var nm = document.createElement('div'); nm.className = 'sc-name'; nm.textContent = s.name;
      var dsc = document.createElement('div'); dsc.className = 'sc-desc'; dsc.textContent = s.desc;
      var scr = document.createElement('div'); scr.className = 'sc-score'; scr.textContent = scores[key];
      card.appendChild(badge); card.appendChild(nm); card.appendChild(dsc); card.appendChild(scr);
      cardsEl.appendChild(card);
    });

    document.getElementById('tips-title').textContent = 'Growth Areas for ' + info.name;
    var tipsList = document.getElementById('tips-list');
    tipsList.textContent = '';
    info.tips.forEach(function (tip, i) {
      var li = document.createElement('li'); li.className = 'tip-item';
      var n = document.createElement('span'); n.className = 'tip-num'; n.textContent = (i+1);
      var sp = document.createElement('span'); sp.textContent = tip;
      li.appendChild(n); li.appendChild(sp);
      tipsList.appendChild(li);
    });

    // Session done — stop persisting so a later refresh doesn't resurrect resume.
    suppressPersist = true;
    clearStoredSession();

    window.scrollTo({ top: 0, behavior: 'smooth' });

    setTimeout(function () {
      drawChart(scores);
      setTimeout(function () { generatePDF(sorted, info, scores, topKey); }, 800);
    }, 250);
  }

  /* ═══════════ CHART (unchanged drawing logic) ═══════════ */
  function drawChart(scores) {
    var canvas = document.getElementById('chartCanvas');
    var W = 880, H = 400;
    canvas.width = W; canvas.height = H;
    canvas.style.width = '100%'; canvas.style.height = '400px';
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0,0,W,H);
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0,0,W,H);

    var sorted = Object.keys(scores).map(function (k) { return [k, scores[k]]; }).sort(function (a,b) { return b[1]-a[1]; });
    var pad = { top:60, right:40, bottom:70, left:55 };
    var cW = W - pad.left - pad.right, cH = H - pad.top - pad.bottom;
    var barW = 100, gap = (cW - sorted.length*barW) / (sorted.length+1);

    for (var i=0;i<=12;i+=2) {
      var y = pad.top + cH - (i/12)*cH;
      ctx.strokeStyle = 'rgba(212,175,55,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.left,y); ctx.lineTo(W-pad.right,y); ctx.stroke();
      ctx.fillStyle = '#D4AF37'; ctx.font = 'bold 11px Arial'; ctx.textAlign = 'right';
      ctx.fillText(i, pad.left-8, y+4);
    }
    ctx.strokeStyle = '#D4AF37'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pad.left, pad.top); ctx.lineTo(pad.left, H-pad.bottom); ctx.lineTo(W-pad.right, H-pad.bottom); ctx.stroke();

    var barColors = { am:['#C0392B','#FF6B6B'], ad:['#2E6DA4','#74B9FF'], adv:['#1A8A7A','#55EFC4'], sa:['#7B5EA7','#A29BFE'] };

    sorted.forEach(function (pair, i) {
      var key = pair[0], val = pair[1], s = styles[key];
      var x = pad.left + gap + i*(barW+gap);
      var bH = (val/12)*cH;
      var y = pad.top + cH - bH;
      var cc = barColors[s.cls];
      var grad = ctx.createLinearGradient(x,y,x,H-pad.bottom);
      grad.addColorStop(0,cc[1]); grad.addColorStop(1,cc[0]);
      ctx.fillStyle = grad; ctx.fillRect(x,y,barW,bH);
      ctx.strokeStyle = cc[1]; ctx.lineWidth = 1.5; ctx.strokeRect(x,y,barW,bH);
      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 20px Arial'; ctx.textAlign = 'center';
      ctx.fillText(val, x+barW/2, y-12);
      ctx.fillStyle = '#D4AF37'; ctx.font = 'bold 13px Arial';
      ctx.fillText(s.short, x+barW/2, H-pad.bottom+22);
    });
    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 13px Arial'; ctx.textAlign = 'center';
    ctx.fillText('CAPACITY SCORE', W/2, 22);
  }

  /* ═══════════ PDF (layout unchanged; PII now escaped) ═══════════ */
  function generatePDF(sorted, info, scores, topKey) {
    var ud = userDetails;
    var GOLD = '#D4AF37', WHITE = '#FFFFFF';
    var fillMap = {
      am:'linear-gradient(90deg,#C0392B,#FF6B6B)', ad:'linear-gradient(90deg,#2E6DA4,#74B9FF)',
      adv:'linear-gradient(90deg,#1A8A7A,#55EFC4)', sa:'linear-gradient(90deg,#7B5EA7,#A29BFE)'
    };
    var liveCanvas = document.getElementById('chartCanvas');
    var chartImg = liveCanvas ? liveCanvas.toDataURL('image/png') : '';
    var PX_W = 794, PX_H = 1123;

    var CSS = '<style>'
      + '*{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact;}'
      + 'body,html{background:#050505;}'
      + '.pdf-pg{width:'+PX_W+'px;height:'+PX_H+'px;overflow:hidden;background:#050505;color:#fff;font-family:"Segoe UI",Arial,sans-serif;position:relative;}'
      + '.bn{background:#0c0c0c;border-bottom:2px solid #D4AF37;padding:16px 32px 14px;}'
      + '.bn-ttl{text-align:center;font-size:13px;font-weight:900;color:#D4AF37;letter-spacing:3px;text-transform:uppercase;margin-bottom:10px;}'
      + '.bn-hr{height:1px;background:linear-gradient(90deg,transparent,#D4AF37,transparent);margin-bottom:10px;}'
      + '.bn-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;}'
      + '.bn-cell{background:#161616;border:1px solid rgba(212,175,55,0.45);border-radius:2px;padding:7px 9px;}'
      + '.bn-lbl{font-size:8px;font-weight:700;color:#D4AF37;letter-spacing:2px;text-transform:uppercase;margin-bottom:4px;}'
      + '.bn-val{font-size:13px;color:#fff;font-weight:500;line-height:1.2;word-break:break-all;}'
      + '.hero{text-align:center;padding:18px 32px 12px;}'
      + '.badge{display:inline-block;background:linear-gradient(45deg,#D4AF37,#F5D87E);color:#000;font-weight:800;font-size:9px;letter-spacing:3px;text-transform:uppercase;padding:6px 16px;margin-bottom:8px;}'
      + '.h-name{font-size:13px;font-style:italic;color:#fff;margin-bottom:6px;}'
      + '.h-sub{font-size:9px;color:#AAAAAA;letter-spacing:3px;text-transform:uppercase;display:block;margin-bottom:5px;}'
      + '.h-style{font-size:36px;font-weight:700;font-style:italic;color:#D4AF37;line-height:1.1;}'
      + '.pri{margin:0 32px 14px;padding:18px 24px;background:#080808;border:1.5px solid rgba(255,255,255,0.28);position:relative;}'
      + '.pri::before{content:"";position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,transparent,#D4AF37,transparent);}'
      + '.pri-code{font-size:10px;letter-spacing:3px;text-transform:uppercase;color:#D4AF37;margin-bottom:5px;font-weight:700;}'
      + '.pri-name{font-size:26px;font-weight:600;color:#fff;line-height:1;margin-bottom:8px;}'
      + '.pri-desc{font-size:12px;line-height:1.65;color:#ccc;margin-bottom:10px;}'
      + '.pri-traits{display:flex;flex-wrap:wrap;gap:6px;}'
      + '.trait{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#D4AF37;padding:5px 11px;border:1px solid rgba(212,175,55,0.4);background:rgba(212,175,55,0.06);font-weight:700;}'
      + '.st{font-size:17px;font-weight:300;color:#fff;margin:0 32px 10px;display:flex;align-items:center;gap:14px;}'
      + '.st::after{content:"";flex:1;height:1px;background:rgba(255,255,255,0.18);}'
      + '.sr-wrap{padding:0 32px;margin-bottom:12px;}'
      + '.sr{display:grid;grid-template-columns:160px 1fr 38px;align-items:center;gap:12px;padding:9px 14px;margin-bottom:6px;}'
      + '.sr-lbl{font-size:12px;font-weight:600;}'
      + '.sr-key{font-size:9px;color:#AAAAAA;margin-top:2px;letter-spacing:2px;}'
      + '.sr-track{height:6px;background:rgba(255,255,255,0.1);border-radius:3px;overflow:hidden;}'
      + '.sr-fill{height:100%;border-radius:3px;}'
      + '.sr-num{font-size:22px;font-weight:700;text-align:right;}'
      + '.p2{padding:24px 32px 20px;}'
      + '.chart-img{width:100%;display:block;border:1px solid rgba(255,255,255,0.1);margin-bottom:12px;}'
      + '.orn{text-align:center;padding:6px 0;color:#D4AF37;font-size:18px;letter-spacing:6px;margin-bottom:10px;}'
      + '.cards{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;}'
      + '.card{border:1.5px solid rgba(255,255,255,0.18);background:rgba(22,22,22,0.98);padding:12px 12px 30px;position:relative;overflow:hidden;}'
      + '.card.top{border-color:#D4AF37;background:rgba(212,175,55,0.06);}'
      + '.card::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;}'
      + '.card-key{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#D4AF37;font-weight:700;margin-bottom:4px;}'
      + '.card-name{font-size:14px;font-weight:600;color:#fff;margin-bottom:5px;line-height:1.2;}'
      + '.card-desc{font-size:11px;color:#AAAAAA;line-height:1.5;}'
      + '.card-score{position:absolute;bottom:6px;right:10px;font-size:28px;font-weight:700;color:rgba(255,255,255,0.2);}'
      + '.card.top .card-score{color:#D4AF37;}'
      + '.tips-box{padding:14px 18px;border:1.5px solid rgba(255,255,255,0.18);background:rgba(22,22,22,0.98);position:relative;margin-bottom:12px;}'
      + '.tips-box::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:linear-gradient(180deg,#D4AF37,transparent);}'
      + '.tip-ttl{font-size:15px;font-weight:300;color:#fff;margin-bottom:9px;}'
      + '.tip{display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.07);}'
      + '.tip-n{font-size:14px;font-weight:700;color:#D4AF37;flex-shrink:0;width:16px;}'
      + '.tip-t{font-size:12px;color:#fff;line-height:1.55;}'
      + '.footer{text-align:center;font-size:9px;color:rgba(255,255,255,0.25);padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);}'
      + '</style>';

    var scoreRowsHTML = sorted.map(function (pair, idx) {
      var key = pair[0], val = pair[1], s = styles[key];
      var pct = Math.round((val/12)*100), isTop = idx === 0;
      var borderC = isTop ? GOLD : 'rgba(255,255,255,0.18)';
      var bgC = isTop ? 'rgba(212,175,55,0.07)' : 'rgba(22,22,22,0.95)';
      var textC = isTop ? GOLD : WHITE;
      return '<div class="sr" style="border:1.5px solid '+borderC+';background:'+bgC+';">'
        + '<div><div class="sr-lbl" style="color:'+textC+';">'+esc(s.name)+'</div><div class="sr-key">'+esc(key)+'</div></div>'
        + '<div class="sr-track"><div class="sr-fill" style="width:'+pct+'%;background:'+fillMap[s.cls]+';"></div></div>'
        + '<div class="sr-num" style="color:'+textC+';">'+esc(val)+'</div></div>';
    }).join('');

    var traitsHTML = info.traits.map(function (t) { return '<span class="trait">'+esc(t)+'</span>'; }).join('');
    var nowStr = new Date().toLocaleString('en-IN', { day:'2-digit', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });

    var pg1HTML = ''
      + '<div class="bn"><div class="bn-ttl">MY SELLING STYLE — ASSESSMENT REPORT</div><div class="bn-hr"></div>'
      + '<div class="bn-grid">'
      + '<div class="bn-cell"><div class="bn-lbl">Name</div><div class="bn-val">'+esc(ud.name)+'</div></div>'
      + '<div class="bn-cell"><div class="bn-lbl">Email</div><div class="bn-val">'+esc(ud.email)+'</div></div>'
      + '<div class="bn-cell"><div class="bn-lbl">Phone</div><div class="bn-val">'+esc(ud.phone)+'</div></div>'
      + '<div class="bn-cell"><div class="bn-lbl">Company</div><div class="bn-val">'+esc(ud.company)+'</div></div>'
      + '<div class="bn-cell"><div class="bn-lbl">Role</div><div class="bn-val">'+esc(ud.designation)+'</div></div>'
      + '<div class="bn-cell"><div class="bn-lbl">Address</div><div class="bn-val">'+esc(ud.address||'—')+'</div></div>'
      + '</div></div>'
      + '<div class="hero"><div class="badge">Assessment Complete</div>'
      + '<div class="h-name">'+esc(ud.name)+'\u2019s Profile</div>'
      + '<span class="h-sub">Your Dominant Style</span><div class="h-style">'+esc(info.name)+'</div></div>'
      + '<div class="pri"><div class="pri-code">'+esc(topKey)+' — '+esc(info.short)+'</div>'
      + '<div class="pri-name">'+esc(info.name)+'</div><div class="pri-desc">'+esc(info.desc)+'</div>'
      + '<div class="pri-traits">'+traitsHTML+'</div></div>'
      + '<div class="st">Score Breakdown</div><div class="sr-wrap">'+scoreRowsHTML+'</div>';

    var styleCardsHTML = Object.keys(styles).map(function (key) {
      var s = styles[key], isP = key === topKey, tb = fillMap[s.cls];
      return '<div class="card'+(isP?' top':'')+'">'
        + '<div style="position:absolute;top:0;left:0;right:0;height:3px;background:'+tb+';"></div>'
        + '<div class="card-key">'+esc(key)+'</div>'
        + '<div class="card-name" style="color:'+(isP?GOLD:WHITE)+';">'+esc(s.name)+'</div>'
        + '<div class="card-desc">'+esc(s.desc)+'</div>'
        + '<div class="card-score">'+esc(scores[key])+'</div></div>';
    }).join('');

    var tipsHTML = info.tips.map(function (tip, i) {
      return '<div class="tip"><span class="tip-n">'+(i+1)+'</span><span class="tip-t">'+esc(tip)+'</span></div>';
    }).join('');

    var pg2HTML = '<div class="p2"><div class="st" style="margin:0 0 10px;">Performance Analysis</div>'
      + (chartImg ? '<img class="chart-img" src="'+chartImg+'">' : '')
      + '<div class="orn">\u2726</div><div class="st" style="margin:0 0 10px;">All Four Styles</div>'
      + '<div class="cards">'+styleCardsHTML+'</div>'
      + '<div class="tips-box"><div class="tip-ttl">Growth Areas for '+esc(info.name)+'</div>'+tipsHTML+'</div>'
      + '<div class="footer">Generated on '+esc(nowStr)+'</div></div>';

    var container = document.createElement('div');
    container.style.cssText = 'position:fixed;left:-'+(PX_W+40)+'px;top:0;z-index:9999;';
    var styleTag = document.createElement('style');
    styleTag.textContent = CSS.replace(/<\/?style>/g,'').trim();

    var pg1Div = document.createElement('div');
    pg1Div.className = 'pdf-pg';
    pg1Div.style.cssText = 'width:'+PX_W+'px;height:'+PX_H+'px;overflow:hidden;background:#050505;color:#fff;font-family:"Segoe UI",Arial,sans-serif;position:relative;';
    pg1Div.innerHTML = pg1HTML;  // safe: all dynamic values esc()'d above

    var pg2Div = document.createElement('div');
    pg2Div.className = 'pdf-pg';
    pg2Div.style.cssText = 'width:'+PX_W+'px;height:'+PX_H+'px;overflow:hidden;background:#050505;color:#fff;font-family:"Segoe UI",Arial,sans-serif;position:relative;margin-top:20px;';
    pg2Div.innerHTML = pg2HTML;

    container.appendChild(styleTag); container.appendChild(pg1Div); container.appendChild(pg2Div);
    document.body.appendChild(container);

    var pdfReady = new Promise(function (resolve) { setTimeout(resolve, 700); });
    pdfReady.then(function () {
      var opts = function () { return {
        scale: 2, backgroundColor: '#050505', logging: false, useCORS: true, allowTaint: true,
        width: PX_W, height: PX_H, x: 0, y: 0, scrollX: 0, scrollY: 0, windowWidth: PX_W + 40
      }; };
      return html2canvas(pg1Div, opts()).then(function (c1) {
        return html2canvas(pg2Div, opts()).then(function (c2) {
          var jsPDFCtor = window.jspdf.jsPDF;
          var doc = new jsPDFCtor({ orientation:'portrait', unit:'mm', format:'a4' });
          var PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight();
          doc.addImage(c1.toDataURL('image/jpeg', 0.97), 'JPEG', 0, 0, PW, PH);
          doc.addPage();
          doc.addImage(c2.toDataURL('image/jpeg', 0.97), 'JPEG', 0, 0, PW, PH);

          var safeName = ud.name.replace(/[^a-zA-Z0-9]/g,'_');
          var fname = 'Selling_Style_' + safeName + '_' + Date.now() + '.pdf';
          var blob = doc.output('blob');

          // Download locally
          var dlUrl = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = dlUrl; a.download = fname; a.style.display = 'none';
          document.body.appendChild(a); a.click();
          setTimeout(function () { URL.revokeObjectURL(dlUrl); document.body.removeChild(a); }, 2000);

          lastBuiltBlob = blob; lastBuiltName = fname;
          lastBuiltMeta = {
            name: ud.name, phone: ud.phone, email: ud.email,
            company: ud.company, designation: ud.designation, address: ud.address,
            top_style: topKey, scores: scores, submitted_at: new Date().toISOString()
          };

          return uploadPdf(blob, fname, lastBuiltMeta).then(function () {
            showSubmitStatus('✓ Your report has been downloaded and saved to our server.', 'success');
          }).catch(function (uploadErr) {
            showSubmitStatus('Your report was downloaded to your device, but the server copy could not be saved: '
              + (uploadErr.message || 'network error') + '. Please click Retry.', 'error', { retry: true });
          });
        });
      });
    }).catch(function (err) {
      showSubmitStatus('PDF generation failed: ' + (err.message || 'unknown') + '. Your answers are safe — click Retry.', 'error', { retry: true });
    }).then(function () {
      if (container.parentNode) container.parentNode.removeChild(container);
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
            throw new Error(e.message || ('Upload returned ' + res.status));
          });
        }
        return res.json();
      }, function (err) { clearTimeout(timeout); throw err; });
  }

  function retryUpload() {
    if (!lastBuiltBlob) return;
    var el = document.getElementById('submitStatus');
    var btn = el ? el.querySelector('.btn-inline:not(.secondary)') : null;
    if (btn) { btn.disabled = true; btn.textContent = 'Retrying…'; }
    uploadPdf(lastBuiltBlob, lastBuiltName, lastBuiltMeta).then(function () {
      showSubmitStatus('Server upload succeeded on retry. You are all set.', 'success');
    }).catch(function (e) {
      showSubmitStatus('Retry failed: ' + (e.message || 'network error') + '. Your local copy is safe.', 'error', { retry: true });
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
      b2.type = 'button'; b2.className = 'btn-inline secondary'; b2.textContent = 'Take assessment again';
      b2.addEventListener('click', takeAgain);
      if (!opts.retry) el.appendChild(document.createElement('br'));
      el.appendChild(b2);
    }
    el.hidden = false;
  }

  /* ═══════════ TAKE AGAIN / RESET ═══════════ */
  function takeAgain() {
    suppressPersist = true;
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {}
    window.location.href = window.location.pathname;
  }

  /* ═══════════ STATE PERSISTENCE ═══════════ */
  function persistSnapshotDebounced() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    persistDebounceIv = setTimeout(persistSnapshot, SAVE_DEBOUNCE_MS);
  }
  function persistSnapshot() {
    if (suppressPersist) return;
    if (currentScreen === 'user-form-section') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1, currentScreen: currentScreen, curQ: curQ, secs: secs,
        startedAt: startedAt,
        answers: answers, user: userDetails, savedAt: Date.now()
      }));
    } catch (e) {}
  }
  function clearStoredSession() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }

  // ── Form draft (survives privacy-page round trip) ───────────────────────
  function saveFormDraft() {
    if (suppressPersist) return;
    try {
      localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify({
        v: 1,
        u_name:        gv('u_name'), u_phone: gv('u_phone'), u_email: gv('u_email'),
        u_company:     gv('u_company'), u_designation: gv('u_designation'), u_address: gv('u_address'),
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
      if (Date.now() - (snap.savedAt || 0) > 30*60*1000) { localStorage.removeItem(STORAGE_KEY); return null; }
      if (!snap.user || !snap.user.name) { localStorage.removeItem(STORAGE_KEY); return null; }
      if (snap.currentScreen !== 'assessment' && snap.currentScreen !== 'intro') { localStorage.removeItem(STORAGE_KEY); return null; }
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
      restoreFromSnapshot(snap);
      card.hidden = true;
    });
    document.getElementById('discardBtn').addEventListener('click', function () {
      clearStoredSession();
      card.hidden = true;
    });
  }
  function restoreFromSnapshot(snap) {
    userDetails = snap.user || userDetails;
    answers = Array.isArray(snap.answers) ? snap.answers : new Array(questions.length).fill(null);
    curQ = snap.curQ || 0;
    // Restore the wall-clock anchor so the elapsed timer keeps counting real
    // time since the test began — a refresh never pauses or rewinds it. Fall
    // back to reconstructing the anchor from saved secs for older snapshots.
    if (typeof snap.startedAt === 'number') {
      startedAt = snap.startedAt;
    } else {
      startedAt = Date.now() - ((snap.secs || 0) * 1000);
    }
    secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    document.getElementById('name-input').value = userDetails.name || '';

    document.getElementById('user-form-section').style.display = 'none';
    if (snap.currentScreen === 'intro') {
      document.getElementById('intro').style.display = 'flex';
      currentScreen = 'intro';
    } else {
      document.getElementById('intro').style.display = 'none';
      document.getElementById('assessment').style.display = 'block';
      document.getElementById('progress-info').style.display = 'block';
      currentScreen = 'assessment';
      timeExpired = false;
      renderQ();
      // If the 10-minute limit already passed while away, do NOT resume into
      // the test — lock it and show "time's up" (no score).
      var elapsedOnResume = Math.floor((Date.now() - startedAt) / 1000);
      if (elapsedOnResume >= TIME_LIMIT_SECS) {
        handleTimeUp();
        window.scrollTo(0, 0);
        return;
      }
      startTimer();
    }
    window.scrollTo(0, 0);
  }

})();
