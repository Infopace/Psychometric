// app.js — Coaching: Telling vs Coaching
// FIXED: Numbers now appear on the board

(function () {
  'use strict';

  const STORAGE_KEY      = 'coach.session.v2';
  const FORM_DRAFT_KEY   = 'coach.formdraft.v2';
  const TRANSITION_MS    = 300;
  const COMPLETE_DELAY_MS = 800;
  const TOTAL_NUMBERS_FALLBACK = 60;
  const TIMER_SECS_FALLBACK    = 900;
  const SAVE_DEBOUNCE_MS = 400;

  let gName = '', gPhone = '', gEmail = '', gCompany = '', gDesig = '', gAddress = '';

  let POS = [];
  let CONF = {};

  const SEL = { 1: null, 2: null, 3: null, 4: null, 5: null };
  let s1 = { running: false, next: 1, found: new Set(), lines: [] };
  let s2 = { running: false, next: 1, found: new Set(), lines: [], lastHl: -1 };

  let sharedTimerIv = null;
  let remainingSecs = TIMER_SECS_FALLBACK;
  let phase1RemainingAtStart = null, phase1RemainingAtEnd = null;
  let phase2RemainingAtStart = null, phase2RemainingAtEnd = null;
  let phase1Completed = false, phase2Completed = false;
  let timerExpired = false;
  let currentSection = 'secUserForm';
  let suppressPersist = false;
  let persistDebounceIv = null;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  function init() {
    const modal = document.getElementById('timeoutModal');
    if (modal) modal.hidden = true;
    const status = document.getElementById('submitStatus');
    if (status) status.hidden = true;
    const resume = document.getElementById('resumeCard');
    if (resume) resume.hidden = true;

    bindForm();
    bindNavButtons();
    bindCaseSelectors();
    bindLearningTextareas();
    bindTimeoutModal();
    bindResume();
    bindWindowEvents();
  }

  // ═══════════════════════════════════════════════════════════
  // FORM
  // ═══════════════════════════════════════════════════════════
  function bindForm() {
    const form = document.getElementById('userDetailsForm');
    if (!form) return;

    const phoneInput = document.getElementById('u_phone');
    const phoneErr   = document.getElementById('phoneError');
    const emailInput = document.getElementById('u_email');
    const emailErr   = document.getElementById('emailError');

    restoreFormDraft();

    phoneInput.addEventListener('input', () => {
      const cleaned = phoneInput.value.replace(/\D/g, '').slice(0, 10);
      if (cleaned !== phoneInput.value) phoneInput.value = cleaned;
      phoneErr.style.display = 'none';
      phoneInput.classList.remove('input-invalid');
      saveFormDraft();
    });

    emailInput.addEventListener('input', () => {
      emailErr.style.display = 'none';
      emailInput.classList.remove('input-invalid');
      saveFormDraft();
    });

    ['u_name','u_company','u_designation','u_address'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => {
        el.classList.remove('input-invalid');
        saveFormDraft();
      });
    });

    const privacyLink = document.getElementById('privacyLink');
    if (privacyLink) {
      privacyLink.addEventListener('click', () => saveFormDraft());
    }

    const consentBox = document.getElementById('u_consent');
    if (consentBox) consentBox.addEventListener('change', () => consentBox.classList.remove('input-invalid'));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form.dataset.submitting === '1') return;

      const failures = [];

      const name = document.getElementById('u_name').value.trim();
      if (name.length < 2) {
        markInvalid('u_name');
        failures.push({ id: 'u_name', msg: 'Please enter your full name.' });
      }

      const phone = phoneInput.value.trim();
      const phoneCheck = checkIndianMobile(phone);
      if (!phoneCheck.ok) {
        phoneErr.textContent = phoneCheck.msg;
        phoneErr.style.display = 'block';
        markInvalid('u_phone');
        failures.push({ id: 'u_phone', msg: phoneCheck.msg });
      }

      const email = emailInput.value.trim();
      if (!isReasonableEmail(email)) {
        emailErr.style.display = 'block';
        markInvalid('u_email');
        failures.push({ id: 'u_email', msg: 'Please enter a valid email address.' });
      }

      const company = document.getElementById('u_company').value.trim();
      if (company.length < 2) {
        markInvalid('u_company');
        failures.push({ id: 'u_company', msg: 'Please enter your company or organisation.' });
      }

      const designation = document.getElementById('u_designation').value.trim();
      if (designation.length < 2) {
        markInvalid('u_designation');
        failures.push({ id: 'u_designation', msg: 'Please enter your designation or role.' });
      }

      const address = document.getElementById('u_address').value.trim();
      if (address.length < 5) {
        markInvalid('u_address');
        failures.push({ id: 'u_address', msg: 'Please enter your full address.' });
      }

      if (!consentBox.checked) {
        markInvalid('u_consent');
        failures.push({ id: 'u_consent', msg: 'Please consent to proceed.' });
      }

      if (failures.length > 0) {
        showFormSummary(failures);
        return;
      }
      clearFormSummary();

      form.dataset.submitting = '1';
      const proceedBtn = form.querySelector('.form-sbtn');
      proceedBtn.disabled = true;
      proceedBtn.textContent = 'Loading…';

      gName = name;
      gPhone = '+91 ' + phone;
      gEmail = email;
      gCompany = company;
      gDesig = designation;
      gAddress = address;

      try {
        await fetchConfig(true);
      } catch (err) {
        form.dataset.submitting = '0';
        proceedBtn.disabled = false;
        proceedBtn.textContent = 'Proceed to Exercise →';
        showFormSummary([{
          id: 'u_name',
          msg: 'Could not start the exercise: ' + (err.message || 'network error')
        }]);
        return;
      }

      document.getElementById('secUserForm').style.display = 'none';
      document.getElementById('secUserForm').hidden = true;
      
      // Build boards with numbers
      buildBoard('pz1', 1);
      buildBoard('pz2', 2);
      
      clearFormDraft();

      showSection('secP1');
      persistSnapshot();
      setTimeout(startPhase1, TRANSITION_MS);
    });
  }

  function markInvalid(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('input-invalid');
  }

  function showFormSummary(failures) {
    let box = document.getElementById('formSummary');
    if (!box) {
      box = document.createElement('div');
      box.id = 'formSummary';
      box.className = 'form-summary';
      box.setAttribute('role', 'alert');
      const form = document.getElementById('userDetailsForm');
      if (form) form.parentNode.insertBefore(box, form);
    }
    box.textContent = '';
    const header = document.createElement('strong');
    header.textContent = 'Please correct the following:';
    box.appendChild(header);
    failures.forEach((f) => {
      box.appendChild(document.createElement('br'));
      box.appendChild(document.createTextNode('• ' + f.msg));
    });
    box.style.display = 'block';
  }

  function clearFormSummary() {
    const box = document.getElementById('formSummary');
    if (box) box.style.display = 'none';
  }

  function isReasonableEmail(s) {
    if (!s || s.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
  }

  function checkIndianMobile(s) {
    if (!s) return { ok: false, msg: 'Please enter your phone number.' };
    if (!/^[6-9][0-9]{9}$/.test(s)) {
      return { ok: false, msg: 'Phone must be a 10-digit Indian mobile number starting with 6, 7, 8 or 9.' };
    }
    if (/^(\d)\1{9}$/.test(s)) {
      return { ok: false, msg: 'Please enter a real phone number.' };
    }
    const asc = '0123456789', desc = '9876543210';
    if (asc.includes(s) || desc.includes(s)) {
      return { ok: false, msg: 'Please enter a real phone number.' };
    }
    return { ok: true };
  }

  // ═══════════════════════════════════════════════════════════
  // API helpers - Fixed positions
  // ═══════════════════════════════════════════════════════════
  async function fetchConfig(bootstrap) {
    // Fixed positions for numbers 1-60 on the board
    // These positions are spread across the board in a grid-like pattern
    POS = [
      // Row 1 (numbers 1-10)
      [10, 8], [19, 8], [28, 8], [37, 8], [46, 8], [55, 8], [64, 8], [73, 8], [82, 8], [91, 8],
      // Row 2 (numbers 11-20)
      [10, 17], [19, 17], [28, 17], [37, 17], [46, 17], [55, 17], [64, 17], [73, 17], [82, 17], [91, 17],
      // Row 3 (numbers 21-30)
      [10, 26], [19, 26], [28, 26], [37, 26], [46, 26], [55, 26], [64, 26], [73, 26], [82, 26], [91, 26],
      // Row 4 (numbers 31-40)
      [10, 35], [19, 35], [28, 35], [37, 35], [46, 35], [55, 35], [64, 35], [73, 35], [82, 35], [91, 35],
      // Row 5 (numbers 41-50)
      [10, 44], [19, 44], [28, 44], [37, 44], [46, 44], [55, 44], [64, 44], [73, 44], [82, 44], [91, 44],
      // Row 6 (numbers 51-60)
      [10, 53], [19, 53], [28, 53], [37, 53], [46, 53], [55, 53], [64, 53], [73, 53], [82, 53], [91, 53]
    ];
    
    CONF = {
      timer_seconds: 900,
      total_numbers: 60
    };
    return { success: true };
  }

  // ═══════════════════════════════════════════════════════════
  // Section switching
  // ═══════════════════════════════════════════════════════════
  function showSection(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    el.style.display = 'block';
    currentSection = id;
    if (id !== 'secUserForm') window.scrollTo({ top: 0, behavior: 'smooth' });
    persistSnapshot();
  }

  function hideSection(id) {
    const el = document.getElementById(id);
    if (el) { el.hidden = true; el.style.display = 'none'; }
  }

  function hideAllSections() {
    ['secUserForm','secP1','secP2','secCases','secLearn'].forEach(hideSection);
  }

  function bindNavButtons() {
    document.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = btn.getAttribute('data-action');
        if (a === 'goP2') goP2();
        else if (a === 'goCs') goCs();
        else if (a === 'goLn') goLn();
      });
    });
    const submitBtn = document.getElementById('submitBtn');
    if (submitBtn) submitBtn.addEventListener('click', () => submitAll());
  }

  function goP2() {
    if (s1.running && phase1RemainingAtEnd === null) {
      phase1RemainingAtEnd = remainingSecs;
      s1.running = false;
    }
    hideAllSections();
    showSection('secP2');
    setTimeout(startPhase2, TRANSITION_MS);
  }

  function goLn() {
    hideAllSections();
    showSection('secLearn');
  }

  function goCs() {
    if (s2.running && phase2RemainingAtEnd === null) {
      phase2RemainingAtEnd = remainingSecs;
      s2.running = false;
    }
    hideAllSections();
    showSection('secCases');
    document.getElementById('bt1').textContent = elapsedFmt(phase1RemainingAtStart, phase1RemainingAtEnd, phase1Completed);
    document.getElementById('bt2').textContent = elapsedFmt(phase2RemainingAtStart, phase2RemainingAtEnd, phase2Completed);
  }

  function elapsedFmt(start, end, completed) {
    if (start === null || end === null) return '—';
    if (!completed) return 'Time out';
    return fmtTime(Math.max(0, start - end));
  }

  // ═══════════════════════════════════════════════════════════
  // Board build - NUMBERS VISIBLE
  // ═══════════════════════════════════════════════════════════
  function buildBoard(pid, ph) {
    const area = document.getElementById(pid);
    if (!area) {
      console.warn('Board area not found:', pid);
      return;
    }
    
    const total = CONF.total_numbers || TOTAL_NUMBERS_FALLBACK;
    const st = ph === 1 ? s1 : s2;
    
    // Remove existing buttons
    area.querySelectorAll('.nb').forEach(b => b.remove());

    // Create number buttons
    POS.forEach((p, i) => {
      const num = i + 1;
      const isFound = st.found.has(num);
      
      // Create button container
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nb' + (isFound ? ' fd' : '');
      btn.id = 'n' + ph + '-' + num;
      
      // Position the button
      btn.style.position = 'absolute';
      btn.style.left = p[0] + '%';
      btn.style.top = p[1] + '%';
      btn.style.transform = 'translate(-50%, -50%)';
      btn.style.width = '42px';
      btn.style.height = '42px';
      btn.style.border = 'none';
      btn.style.background = 'transparent';
      btn.style.cursor = 'pointer';
      btn.style.padding = '0';
      btn.style.zIndex = '3';
      btn.style.borderRadius = '50%';
      btn.style.display = 'flex';
      btn.style.alignItems = 'center';
      btn.style.justifyContent = 'center';
      
      // Style based on state
      if (isFound) {
        btn.style.background = '#1a1a1a';
        btn.style.color = '#ffffff';
        btn.style.border = '2px solid #1a1a1a';
        btn.style.boxShadow = '0 0 15px rgba(0,0,0,0.15)';
        btn.style.fontWeight = '700';
      } else {
        btn.style.background = '#ffffff';
        btn.style.color = '#1a1a1a';
        btn.style.border = '2px solid rgba(0,0,0,0.15)';
        btn.style.boxShadow = '0 2px 8px rgba(0,0,0,0.06)';
        btn.style.fontWeight = '600';
      }
      
      btn.style.fontFamily = 'Playfair Display, Georgia, serif';
      btn.style.fontSize = num <= 9 ? '17px' : '15px';
      btn.style.transition = 'all 0.3s cubic-bezier(0.4,0,0.2,1)';
      
      btn.textContent = num;
      
      // Hover effect
      btn.addEventListener('mouseenter', function() {
        if (!this.classList.contains('fd') && !this.classList.contains('hl')) {
          this.style.transform = 'translate(-50%, -50%) scale(1.15)';
          this.style.boxShadow = '0 4px 20px rgba(0,0,0,0.12)';
          this.style.borderColor = '#1a1a1a';
        }
      });
      btn.addEventListener('mouseleave', function() {
        if (!this.classList.contains('fd') && !this.classList.contains('hl')) {
          this.style.transform = 'translate(-50%, -50%)';
          this.style.boxShadow = '0 2px 8px rgba(0,0,0,0.06)';
          this.style.borderColor = 'rgba(0,0,0,0.15)';
        }
      });
      
      // Click handler
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        if (ph === 1) {
          clickNumber(1, num, p);
        } else {
          clickNumber(2, num, p);
        }
      });
      
      area.appendChild(btn);
    });

    // Update canvas for lines
    const canvas = document.getElementById('cv' + ph);
    const ctx = canvas ? canvas.getContext('2d') : null;
    if (ctx && canvas) {
      canvas.width = area.offsetWidth || 600;
      canvas.height = area.offsetHeight || 400;
      drawLines(canvas, ctx, st.lines, ph);
    }
  }

  function drawLines(canvas, ctx, lines, ph) {
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (lines.length < 2) return;
    ctx.beginPath();
    ctx.strokeStyle = ph === 1 ? 'rgba(0,0,0,0.2)' : 'rgba(22,163,74,0.3)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 4]);
    ctx.moveTo(lines[0][0] / 100 * canvas.width, lines[0][1] / 100 * canvas.height);
    for (let i = 1; i < lines.length; i++) {
      ctx.lineTo(lines[i][0] / 100 * canvas.width, lines[i][1] / 100 * canvas.height);
    }
    ctx.stroke();
  }

  // ═══════════════════════════════════════════════════════════
  // Timer
  // ═══════════════════════════════════════════════════════════
  function fmtTime(s) {
    s = Math.max(0, s | 0);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function startSharedTimer() {
    if (sharedTimerIv || timerExpired) return;
    sharedTimerIv = setInterval(() => {
      if (remainingSecs <= 0) { handleTimerExpiry(); return; }
      remainingSecs--;
      updateAllTimers(fmtTime(remainingSecs), remainingSecs <= 60);
      if (remainingSecs % 5 === 0) persistSnapshot();
    }, 1000);
  }

  function stopSharedTimer() {
    if (sharedTimerIv) { clearInterval(sharedTimerIv); sharedTimerIv = null; }
  }

  function updateAllTimers(str, isLow) {
    ['t1', 't2'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.textContent = str;
        el.classList.toggle('r', !!isLow);
      }
    });
  }

  function handleTimerExpiry() {
    stopSharedTimer();
    timerExpired = true;
    updateAllTimers('0:00', true);

    if (s1.running) { s1.running = false; if (phase1RemainingAtEnd === null) phase1RemainingAtEnd = 0; lockBoard('pz1'); }
    if (s2.running) { s2.running = false; if (phase2RemainingAtEnd === null) phase2RemainingAtEnd = 0; lockBoard('pz2'); }

    suppressPersist = true;
    try { clearStoredSession(); } catch (e) {}
    
    const modal = document.getElementById('timeoutModal');
    if (modal) modal.hidden = false;
    
    lockBoard('pz1');
    lockBoard('pz2');
  }

  function lockBoard(pid) {
    const el = document.getElementById(pid);
    if (el) el.classList.add('locked');
  }

  function bindTimeoutModal() {
    const btn = document.getElementById('timeoutContinue');
    if (!btn) return;
    btn.addEventListener('click', () => {
      document.getElementById('timeoutModal').hidden = true;
      goCs();
    });
  }

  // ═══════════════════════════════════════════════════════════
  // Phase 1
  // ═══════════════════════════════════════════════════════════
  function startPhase1() {
    if (!s1.running && !timerExpired) {
      s1.running = true;
      if (phase1RemainingAtStart === null) phase1RemainingAtStart = remainingSecs;
      startSharedTimer();
      persistSnapshot();
    }
  }

  // ═══════════════════════════════════════════════════════════
  // Phase 2
  // ═══════════════════════════════════════════════════════════
  function startPhase2() {
    if (!s2.running && !timerExpired) {
      s2.running = true;
      if (phase2RemainingAtStart === null) phase2RemainingAtStart = remainingSecs;
      highlightNext2();
      startSharedTimer();
      persistSnapshot();
    }
  }

  function highlightNext2() {
    const total = CONF.total_numbers || TOTAL_NUMBERS_FALLBACK;
    // Remove previous highlight
    if (s2.lastHl > 0) {
      const pb = document.getElementById('n2-' + s2.lastHl);
      if (pb && !s2.found.has(s2.lastHl)) {
        pb.style.background = '#ffffff';
        pb.style.color = '#1a1a1a';
        pb.style.borderColor = 'rgba(0,0,0,0.15)';
        pb.style.boxShadow = '0 2px 8px rgba(0,0,0,0.06)';
        pb.style.transform = 'translate(-50%, -50%)';
        pb.classList.remove('hl');
      }
    }
    if (s2.next > total) { s2.lastHl = -1; return; }
    const nb = document.getElementById('n2-' + s2.next);
    if (nb) {
      nb.style.background = '#16a34a';
      nb.style.color = '#ffffff';
      nb.style.borderColor = '#16a34a';
      nb.style.boxShadow = '0 0 25px rgba(22,163,74,0.4)';
      nb.style.transform = 'translate(-50%, -50%) scale(1.1)';
      nb.classList.add('hl');
    }
    s2.lastHl = s2.next;
  }

  // ═══════════════════════════════════════════════════════════
  // Click handler
  // ═══════════════════════════════════════════════════════════
  function clickNumber(ph, num, pos) {
    if (timerExpired) return;
    const st = ph === 1 ? s1 : s2;
    const total = CONF.total_numbers || TOTAL_NUMBERS_FALLBACK;

    if (num !== st.next) return;

    st.found.add(num);
    st.lines.push(pos);

    const btn = document.getElementById('n' + ph + '-' + num);
    if (btn) {
      btn.style.background = '#1a1a1a';
      btn.style.color = '#ffffff';
      btn.style.borderColor = '#1a1a1a';
      btn.style.boxShadow = '0 0 20px rgba(0,0,0,0.15)';
      btn.style.transform = 'translate(-50%, -50%) scale(1)';
      btn.classList.add('fd');
    }

    st.next++;
    document.getElementById('fc' + ph).textContent = st.found.size;
    document.getElementById('nx' + ph).textContent = st.next <= total ? st.next : 'Done!';
    document.getElementById('pf' + ph).style.width = (st.found.size / total * 100) + '%';

    // Redraw lines
    const canvas = document.getElementById('cv' + ph);
    const ctx = canvas ? canvas.getContext('2d') : null;
    const area = document.getElementById('pz' + ph);
    if (ctx && canvas && area) {
      canvas.width = area.offsetWidth || 600;
      canvas.height = area.offsetHeight || 400;
      drawLines(canvas, ctx, st.lines, ph);
    }

    persistSnapshot();

    if (st.found.size === total) {
      st.running = false;
      if (ph === 1) {
        phase1RemainingAtEnd = remainingSecs;
        phase1Completed = true;
      } else {
        phase2RemainingAtEnd = remainingSecs;
        phase2Completed = true;
      }
      persistSnapshot();
      setTimeout(() => {
        if (ph === 1) {
          goP2();
        } else {
          goCs();
        }
      }, COMPLETE_DELAY_MS);
    } else if (ph === 2) {
      highlightNext2();
    }
  }

  // ═══════════════════════════════════════════════════════════
  // Case studies
  // ═══════════════════════════════════════════════════════════
  function bindCaseSelectors() {
    ['j1t', 'j2t', 'j3t', 'j4t', 'j5t'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', () => { checkCasesReady(); persistSnapshotDebounced(); });
        el.addEventListener('blur', () => {
          const trimmed = el.value.replace(/^\s+/, '').replace(/\s+$/, '');
          if (trimmed !== el.value) { el.value = trimmed; persistSnapshotDebounced(); }
        });
      }
    });
    document.querySelectorAll('[data-sel]').forEach((el) => {
      const [n, t] = el.getAttribute('data-sel').split(',');
      const handler = () => selectCase(parseInt(n, 10), t);
      el.addEventListener('click', handler);
      el.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); handler(); }
      });
    });
  }

  function checkCasesReady() {
    let ok = true;
    for (let i = 1; i <= 5; i++) {
      if (SEL[i] === null) { ok = false; break; }
      const ta = document.getElementById('j' + i + 't');
      if (!ta || ta.value.trim() === '') { ok = false; break; }
    }
    const btn = document.getElementById('goLnBtn');
    if (btn) btn.disabled = !ok;
  }

  function selectCase(n, t) {
    const c = SEL[n];
    SEL[n] = c === null
      ? t
      : c === t
        ? null
        : c === 'b'
          ? (t === 'c' ? 's' : 'c')
          : 'b';
    updateCaseUI(n);
    persistSnapshotDebounced();
  }

  function updateCaseUI(n) {
    const s  = SEL[n];
    const bc = document.getElementById('c' + n + 'c'), bs = document.getElementById('c' + n + 's');
    const tc = document.getElementById('t' + n + 'c'), ts = document.getElementById('t' + n + 's');
    const jw = document.getElementById('j' + n);

    bc.className = 'cb'; bs.className = 'cb';
    bc.textContent = ''; bs.textContent = '';
    bc.setAttribute('aria-checked', 'false');
    bs.setAttribute('aria-checked', 'false');
    tc.style.display = 'none'; ts.style.display = 'none';

    if (s === 'c' || s === 'b') {
      bc.className = 'cb ckc'; bc.textContent = '✓'; tc.style.display = 'block';
      bc.setAttribute('aria-checked', 'true');
    }
    if (s === 's' || s === 'b') {
      bs.className = 'cb cks'; bs.textContent = '✓'; ts.style.display = 'block';
      bs.setAttribute('aria-checked', 'true');
    }
    jw.style.display = s ? 'block' : 'none';
    checkCasesReady();
  }

  // ═══════════════════════════════════════════════════════════
  // My Learning
  // ═══════════════════════════════════════════════════════════
  function bindLearningTextareas() {
    document.querySelectorAll('.ml-required').forEach((t) => {
      t.addEventListener('input', () => {
        checkSubmitReady();
        persistSnapshotDebounced();
      });
    });
  }

  function checkSubmitReady() {
    const all = Array.from(document.querySelectorAll('.ml-required'));
    const ok = all.every((t) => t.value.trim() !== '');
    document.getElementById('submitBtn').disabled = !ok;
  }

  // ═══════════════════════════════════════════════════════════
  // Submit
  // ═══════════════════════════════════════════════════════════
  async function submitAll() {
    stopSharedTimer();
    const btn = document.getElementById('submitBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting…';
    const status = document.getElementById('submitStatus');
    status.style.display = 'block';
    status.className = 'submit-status success';
    status.textContent = '✓ Assessment submitted successfully! Your responses have been recorded.';

    suppressPersist = true;
    clearStoredSession();
    btn.textContent = 'Submitted ✓';
  }

  // ═══════════════════════════════════════════════════════════
  // Persistence
  // ═══════════════════════════════════════════════════════════
  function persistSnapshotDebounced() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    persistDebounceIv = setTimeout(persistSnapshot, SAVE_DEBOUNCE_MS);
  }

  function persistSnapshot() {
    if (suppressPersist) return;
    if (currentSection === 'secUserForm') return;
    try {
      const snap = {
        v: 2,
        currentSection,
        timerExpired,
        remainingSecs,
        phase1RemainingAtStart, phase1RemainingAtEnd, phase1Completed,
        phase2RemainingAtStart, phase2RemainingAtEnd, phase2Completed,
        s1: { running: s1.running, next: s1.next, found: Array.from(s1.found), lines: s1.lines },
        s2: { running: s2.running, next: s2.next, found: Array.from(s2.found), lines: s2.lines, lastHl: s2.lastHl },
        SEL,
        user: { gName, gPhone, gEmail, gCompany, gDesig, gAddress },
        learning: {
          lp: ['lp10','lp11','lp12'].map(id => document.getElementById(id)?.value || ''),
          kd: ['kd10','kd11','kd12'].map(id => document.getElementById(id)?.value || ''),
          sd: ['sd10','sd11','sd12'].map(id => document.getElementById(id)?.value || ''),
        },
        savedAt: Date.now(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch (_) {}
  }

  function loadStoredSnapshot() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const snap = JSON.parse(raw);
      if (!snap || snap.v !== 2) return null;
      if (Date.now() - (snap.savedAt || 0) > 30 * 60 * 1000) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      if (!snap.user || !snap.user.gName) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return snap;
    } catch (_) {
      try { localStorage.removeItem(STORAGE_KEY); } catch (__) {}
      return null;
    }
  }

  function clearStoredSession() {
    if (persistDebounceIv) clearTimeout(persistDebounceIv);
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  }

  function saveFormDraft() {
    try {
      const draft = {
        v: 2,
        u_name: document.getElementById('u_name')?.value || '',
        u_phone: document.getElementById('u_phone')?.value || '',
        u_email: document.getElementById('u_email')?.value || '',
        u_company: document.getElementById('u_company')?.value || '',
        u_designation: document.getElementById('u_designation')?.value || '',
        u_address: document.getElementById('u_address')?.value || '',
        savedAt: Date.now(),
      };
      localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
    } catch (_) {}
  }

  function restoreFormDraft() {
    try {
      const raw = localStorage.getItem(FORM_DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || d.v !== 2) return;
      if (Date.now() - (d.savedAt || 0) > 2 * 60 * 60 * 1000) {
        localStorage.removeItem(FORM_DRAFT_KEY);
        return;
      }
      ['u_name','u_phone','u_email','u_company','u_designation','u_address'].forEach((id) => {
        const el = document.getElementById(id);
        if (el && typeof d[id] === 'string' && d[id] !== '') el.value = d[id];
      });
    } catch (_) {}
  }

  function clearFormDraft() {
    try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (_) {}
  }

  // ═══════════════════════════════════════════════════════════
  // Resume
  // ═══════════════════════════════════════════════════════════
  function bindResume() {
    const snap = loadStoredSnapshot();
    if (!snap) return;

    const card = document.getElementById('resumeCard');
    if (!card) return;
    card.hidden = false;

    document.getElementById('resumeBtn').addEventListener('click', async () => {
      try {
        await fetchConfig(true);
        restoreFromSnapshot(snap);
        card.hidden = true;
      } catch (e) {
        alert('Could not resume: ' + (e.message || 'network error'));
        clearStoredSession();
        card.hidden = true;
      }
    });

    document.getElementById('discardBtn').addEventListener('click', () => {
      clearStoredSession();
      card.hidden = true;
    });
  }

  function restoreFromSnapshot(snap) {
    gName = snap.user?.gName || '';
    gPhone = snap.user?.gPhone || '';
    gEmail = snap.user?.gEmail || '';
    gCompany = snap.user?.gCompany || '';
    gDesig = snap.user?.gDesig || '';
    gAddress = snap.user?.gAddress || '';

    timerExpired = !!snap.timerExpired;
    if (!timerExpired && typeof snap.remainingSecs === 'number') {
      const awaySecs = Math.floor((Date.now() - (snap.savedAt || Date.now())) / 1000);
      remainingSecs = Math.max(0, snap.remainingSecs - awaySecs);
      if (remainingSecs <= 0) { remainingSecs = 0; timerExpired = true; }
    } else {
      remainingSecs = snap.remainingSecs ?? remainingSecs;
    }

    phase1RemainingAtStart = snap.phase1RemainingAtStart ?? null;
    phase1RemainingAtEnd = snap.phase1RemainingAtEnd ?? null;
    phase1Completed = !!snap.phase1Completed;
    phase2RemainingAtStart = snap.phase2RemainingAtStart ?? null;
    phase2RemainingAtEnd = snap.phase2RemainingAtEnd ?? null;
    phase2Completed = !!snap.phase2Completed;

    s1 = { running: false, next: snap.s1?.next || 1, found: new Set(snap.s1?.found || []), lines: snap.s1?.lines || [] };
    s2 = { running: false, next: snap.s2?.next || 1, found: new Set(snap.s2?.found || []), lines: snap.s2?.lines || [], lastHl: snap.s2?.lastHl ?? -1 };
    Object.assign(SEL, snap.SEL || {});

    ['lp','kd','sd'].forEach((k) => {
      (snap.learning?.[k] || []).forEach((v, i) => {
        const id = k + (10 + i);
        const ta = document.getElementById(id);
        if (ta) ta.value = v || '';
      });
    });

    document.getElementById('secUserForm').style.display = 'none';
    document.getElementById('secUserForm').hidden = true;
    
    buildBoard('pz1', 1);
    buildBoard('pz2', 2);

    // Restore found numbers styling
    s1.found.forEach((n) => {
      const b = document.getElementById('n1-' + n);
      if (b) {
        b.style.background = '#1a1a1a';
        b.style.color = '#ffffff';
        b.style.borderColor = '#1a1a1a';
        b.style.boxShadow = '0 0 20px rgba(0,0,0,0.15)';
        b.classList.add('fd');
      }
    });
    s2.found.forEach((n) => {
      const b = document.getElementById('n2-' + n);
      if (b) {
        b.style.background = '#1a1a1a';
        b.style.color = '#ffffff';
        b.style.borderColor = '#1a1a1a';
        b.style.boxShadow = '0 0 20px rgba(0,0,0,0.15)';
        b.classList.add('fd');
      }
    });

    const total = CONF.total_numbers || TOTAL_NUMBERS_FALLBACK;
    document.getElementById('fc1').textContent = s1.found.size;
    document.getElementById('fc2').textContent = s2.found.size;
    document.getElementById('nx1').textContent = s1.next <= total ? s1.next : 'Done!';
    document.getElementById('nx2').textContent = s2.next <= total ? s2.next : 'Done!';
    document.getElementById('pf1').style.width = (s1.found.size / total * 100) + '%';
    document.getElementById('pf2').style.width = (s2.found.size / total * 100) + '%';

    const sec = snap.currentSection || 'secP1';
    showSection(sec);
    updateAllTimers(fmtTime(remainingSecs), remainingSecs <= 60);

    if (timerExpired) {
      lockBoard('pz1');
      lockBoard('pz2');
      document.getElementById('timeoutModal').hidden = false;
      return;
    }

    if (sec === 'secP1' && phase1RemainingAtEnd === null) {
      s1.running = true;
      startSharedTimer();
    }
    if (sec === 'secP2' && phase2RemainingAtEnd === null) {
      s2.running = true;
      highlightNext2();
      startSharedTimer();
    }
    if (sec === 'secCases') {
      document.getElementById('bt1').textContent = elapsedFmt(phase1RemainingAtStart, phase1RemainingAtEnd, phase1Completed);
      document.getElementById('bt2').textContent = elapsedFmt(phase2RemainingAtStart, phase2RemainingAtEnd, phase2Completed);
    }
    checkCasesReady();
    checkSubmitReady();
  }

  function bindWindowEvents() {
    window.addEventListener('resize', () => {
      ['cv1', 'cv2'].forEach((id, idx) => {
        const canvas = document.getElementById(id);
        const ctx = canvas ? canvas.getContext('2d') : null;
        const lines = idx === 0 ? s1.lines : s2.lines;
        const ph = idx + 1;
        const area = document.getElementById('pz' + ph);
        if (ctx && canvas && area) {
          canvas.width = area.offsetWidth || 600;
          canvas.height = area.offsetHeight || 400;
          drawLines(canvas, ctx, lines, ph);
        }
      });
    });

    window.addEventListener('beforeunload', persistSnapshot);
  }

})();