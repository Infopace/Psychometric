// Update 2026-05-25: Privacy Notice opens in the same tab; form draft saved on its click so details are preserved on 'Back to the assessment'.
// app.js — Negotiation Style Assessment
// Build: 2026-05-20a — session token, PII escaped in results+PDF, multipart
//   upload (replaces base64), phone hardening, validation summary, form draft,
//   trim spaces, date+time in PDF, CSP-safe (inline oninput migrated),
//   honest upload-failure surfacing. Scoring lives in api/score.php.
//
// All application logic for the Negotiation Style Assessment.
// Questions are loaded from api/questions.php on startup.
// Scoring is handled by api/score.php.
// PDF saving is handled by api/save_pdf.php.

// ---------- CONFIG ----------
const TOTAL_SECONDS = 10 * 60;
let API_TOKEN = '';
const FORM_DRAFT_KEY = 'negotiation.formdraft.v1';
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');}
function markInvalid(id){var el=document.getElementById(id);if(el)el.classList.add('input-invalid');}
function clearInvalid(id){var el=document.getElementById(id);if(el)el.classList.remove('input-invalid');}
function checkIndianMobile(v){
  if(!v) return {ok:false,msg:'Please enter your phone number.'};
  if(!/^[6-9][0-9]{9}$/.test(v)) return {ok:false,msg:'Please enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.'};
  if(/^(\d)\1{9}$/.test(v)) return {ok:false,msg:'Please enter a real mobile number — this does not look genuine.'};
  if('0123456789'.indexOf(v)!==-1 || '9876543210'.indexOf(v)!==-1) return {ok:false,msg:'Please enter a real mobile number — this does not look genuine.'};
  return {ok:true};
}
function isReasonableEmail(s){ if(!s||s.length>254)return false; return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }

// ---------- STATE ----------
let situations = [];       // populated from api/questions.php
let currentIndex = 0;
const answers    = {};
let secondsLeft  = TOTAL_SECONDS;
let negStartedAt = null;   // wall-clock anchor (count-up)
let negElapsed   = 0;
let negExpired   = false;
let timerInterval = null;
let isScoringInProgress = false;
let isPDFGenerating     = false;

// ---------- DOM refs ----------
const userFormSection  = document.getElementById('userFormSection');
const userDetailsForm  = document.getElementById('userDetailsForm');
const pageAssessment   = document.getElementById("pageAssessment");
const pageResults      = document.getElementById("pageResults");
const questionChip     = document.getElementById("questionChip");
const situationTitle   = document.getElementById("situationTitle");
const questionText     = document.getElementById("questionText");
const optionsContainer = document.getElementById("optionsContainer");
const slideError       = document.getElementById("slideError");
const questionCardInner= document.getElementById("questionCardInner");
const dotsRow          = document.getElementById("dotsRow");
const prevBtn          = document.getElementById("prevBtn");
const nextBtn          = document.getElementById("nextBtn");
const clearBtn         = document.getElementById("clearBtn");
const progressFill     = document.getElementById("progressFill");
const progressLabel    = document.getElementById("progressLabel");
const progressPercent  = document.getElementById("progressPercent");
const timerText        = document.getElementById("timerText");
const timerPill        = document.getElementById("timerPill");
const resultsPanel     = document.getElementById("resultsPanel");
const topStyleTag      = document.getElementById("topStyleTag");
const styleDescEl      = document.getElementById("styleDescription");
const answeredHint     = document.getElementById("answeredHint");
const summaryBlock     = document.getElementById("summaryBlock");
const tipsBlock        = document.getElementById("tipsBlock");
const hbarB  = document.getElementById("hbarB");
const hbarC  = document.getElementById("hbarC");
const hbarA  = document.getElementById("hbarA");
const hbarN  = document.getElementById("hbarN");
const scoreTextB = document.getElementById("scoreTextB");
const scoreTextC = document.getElementById("scoreTextC");
const scoreTextA = document.getElementById("scoreTextA");
const scoreTextN = document.getElementById("scoreTextN");
const pillB  = document.getElementById("pillB");
const pillC  = document.getElementById("pillC");
const pillA  = document.getElementById("pillA");
const pillN  = document.getElementById("pillN");
const retakeBtn    = document.getElementById("retakeBtn");
const retakeBtnTop = document.getElementById("retakeBtnTop");

// ---------- LOAD QUESTIONS FROM BACKEND ----------
async function loadQuestions() {
    try {
        const res  = await fetch('api/questions.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin', body: JSON.stringify({ bootstrap: true })
        });
        const data = await res.json();
        if (data.status !== 'success') throw new Error('Failed to load questions.');
        API_TOKEN  = data.token || '';
        situations = data.situations;
        buildDots();
        renderQuestion();
        try { negMaybeResume(); } catch(_e) {}
    } catch (err) {
        document.body.innerHTML = `<div style="color:#f87171;text-align:center;padding:60px;font-family:sans-serif;">
            <h2>Unable to load assessment</h2>
            <p style="margin-top:10px;color:#94a3b8;">${err.message}</p>
        </div>`;
    }
}

// ---------- USER FORM ----------
userDetailsForm.addEventListener('submit', function(e) {
    e.preventDefault();
    const phoneInput = document.getElementById('u_phone');
    const phoneError = document.getElementById('phoneError');
    phoneError.style.display = 'none';

    const failures = [];
    const name = document.getElementById('u_name').value.trim();
    if (name.length < 2) { markInvalid('u_name'); failures.push('Please enter your full name.'); }
    else if (!/^[A-Za-z][A-Za-z\s.'\-]{1,}$/.test(name)) { markInvalid('u_name'); failures.push('Name should contain only letters, spaces, hyphens and apostrophes.'); }

    const phoneValue = phoneInput.value.trim();
    const phoneChk = checkIndianMobile(phoneValue);
    if (!phoneChk.ok) {
        phoneError.textContent = phoneChk.msg;
        phoneError.style.display = 'block';
        markInvalid('u_phone');
        const pw = document.getElementById('phone-wrap'); if (pw) pw.classList.add('input-invalid');
        failures.push(phoneChk.msg);
    }

    const email = document.getElementById('u_email').value.trim();
    if (!isReasonableEmail(email)) { markInvalid('u_email'); failures.push('Please enter a valid email address.'); }
    const company = document.getElementById('u_company').value.trim();
    if (company.length < 2) { markInvalid('u_company'); failures.push('Please enter your company or organization.'); }
    else if (/[<>{}\\|/*]/.test(company)) { markInvalid('u_company'); failures.push('Company name contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(company)) { markInvalid('u_company'); failures.push('Company / organisation must include letters, not only numbers.'); }
    const desig = document.getElementById('u_designation').value.trim();
    if (desig.length < 2) { markInvalid('u_designation'); failures.push('Please enter your designation or role.'); }
    else if (/[<>{}\\|/*]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation contains invalid characters.'); }
    else if (!/[A-Za-z]/.test(desig)) { markInvalid('u_designation'); failures.push('Designation must include letters, not only numbers.'); }
    const address = document.getElementById('u_address').value.trim();
    if (address.length < 5) { markInvalid('u_address'); failures.push('Please enter your full address (at least 5 characters).'); }
    else if (/[<>{}\\|*]/.test(address)) { markInvalid('u_address'); failures.push('Address contains invalid characters.'); }

    const consentCheck = document.getElementById('u_consent');
    if (!consentCheck.checked) { markInvalid('u_consent'); failures.push('Please consent to proceed.'); }

    if (failures.length) { showFormSummary(failures); return; }
    clearFormSummary();
    clearFormDraft();

    userFormSection.classList.add('page-hidden');
    pageAssessment.classList.remove('page-hidden');
    pageAssessment.classList.add('page-visible');
    negStartedAt = Date.now(); negElapsed = 0; negExpired = false;
    startTimer();
    try { negPersist(); } catch(_e) {}
    window.scrollTo({top:0,behavior:'smooth'});
});

// ---------- PDF ----------
async function generateAndSavePDF() {
    if (isPDFGenerating) return;
    isPDFGenerating = true;
    try {
        const rawName     = document.getElementById('u_name').value;
        const cleanName   = rawName.replace(/[^a-zA-Z0-9]/g, "_");
        const today       = new Date().toISOString().split('T')[0];
        const customFilename = `Negotiation_Assessment_${cleanName}_${today}.pdf`;
        const element1 = document.getElementById('pdfPage1');
        const element2 = document.getElementById('pdfPage2');
        const opt = { scale:2, useCORS:true, backgroundColor:null, windowWidth:1280, logging:false };
        const pageWidth = 210, pageHeight = 297, margin = 10;
        const contentWidth = pageWidth - (margin * 2);
        const addToPDF = (canvas, doc, isFirst) => {
            const imgData   = canvas.toDataURL('image/jpeg', 1.0);
            const imgProps  = doc.getImageProperties(imgData);
            const imgHeight = (imgProps.height * contentWidth) / imgProps.width;
            if (!isFirst) doc.addPage();
            doc.setFillColor(15,23,42);
            doc.rect(0,0,pageWidth,pageHeight,'F');
            doc.setDrawColor(255,255,255);
            doc.setLineWidth(1.5);
            doc.rect(0,0,pageWidth,pageHeight,'S');
            doc.addImage(imgData,'JPEG',margin,margin,contentWidth,imgHeight);
        };
        const canvas1 = await html2canvas(element1, opt);
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF('p','mm','a4');
        addToPDF(canvas1, doc, true);
        const canvas2 = await html2canvas(element2, opt);
        addToPDF(canvas2, doc, false);
        const pdfBlob = doc.output('blob');
        const downloadLink = document.createElement('a');
        downloadLink.href = URL.createObjectURL(pdfBlob);
        downloadLink.download = customFilename;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);
        URL.revokeObjectURL(downloadLink.href);

        // Upload to server as multipart (token-gated; replaces base64 JSON).
        const ud = window.userData || {};
        const meta = {
            name: ud.name || rawName, phone: ud.phone || '', email: ud.email || '',
            company: ud.company || '', designation: ud.designation || '', address: ud.address || '',
            scores: window.lastScores || null, topStyle: window.lastTopStyle || '',
            submitted_at: new Date().toISOString()
        };
        const fd = new FormData();
        fd.append('token', API_TOKEN);
        fd.append('pdf', pdfBlob, customFilename);
        fd.append('meta', JSON.stringify(meta));
        const ctrl = new AbortController();
        const upTimeout = setTimeout(() => ctrl.abort(), 60000);
        try {
            const response = await fetch('api/save_pdf.php', { method:'POST', credentials:'same-origin', body: fd, signal: ctrl.signal });
            clearTimeout(upTimeout);
            if (!response.ok) {
                let msg = 'Upload returned ' + response.status;
                try { const e = await response.json(); if (e && e.error) msg = e.error; } catch(_) {}
                throw new Error(msg);
            }
            await response.json();
            showSubmitStatus('Your report has been downloaded and saved to our server.', 'success');
        } catch (upErr) {
            clearTimeout(upTimeout);
            // Local download already succeeded; be honest the server copy failed.
            showSubmitStatus('Your report was downloaded to your device, but the server copy could not be saved: ' + (upErr.message || 'network error') + '.', 'error', { retry: true });
        }
    } catch (error) {
        console.error('Error generating PDF:', error);
        showSubmitStatus('PDF generation failed: ' + (error.message || 'unknown') + '. Please use the Download button to try again.', 'error');
    } finally {
        isPDFGenerating = false;
    }
}

// ---------- TIMER ----------
function formatTime(sec) {
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
function startTimer(resume) {
    if (!resume || !negStartedAt) negStartedAt = Date.now() - (negElapsed * 1000);
    timerText.style.color = "#f9fafb";
    timerPill.classList.remove("warning");
    if (timerInterval) clearInterval(timerInterval);
    const paint = () => {
        negElapsed = Math.max(0, Math.floor((Date.now() - negStartedAt) / 1000));
        secondsLeft = Math.max(0, TOTAL_SECONDS - negElapsed);  // kept for snapshots
        if (negElapsed >= TOTAL_SECONDS) {
            timerText.textContent = formatTime(TOTAL_SECONDS);
            handleTimeUp();
            return;
        }
        timerText.textContent = formatTime(negElapsed);
        if (negElapsed >= TOTAL_SECONDS - 60) { timerText.style.color = "#fecaca"; timerPill.classList.add("warning"); }
    };
    paint();
    timerInterval = setInterval(paint, 1000);
}

function handleTimeUp() {
    if (negExpired) return;
    negExpired = true;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    negSuppress = true;
    try { negClearSession(); } catch(_e) {}
    const host = pageAssessment;
    if (host) {
        host.innerHTML =
          '<div style="max-width:560px;margin:clamp(28px,8vh,60px) auto;text-align:center;padding:clamp(24px,5vw,40px) clamp(18px,4vw,28px);">' +
            '<div style="font-size:48px;line-height:1;margin-bottom:18px;">\u23F1\uFE0F</div>' +
            '<h2 style="margin:0 0 12px;color:#fca5a5;font-weight:700;">Time\u2019s up</h2>' +
            '<p style="margin:0 0 8px;color:#e5e7eb;font-size:16px;line-height:1.6;">The 10-minute time limit for this assessment has been reached, so it has been closed.</p>' +
            '<p style="margin:0;color:#9ca3af;font-size:14px;line-height:1.6;">Your responses were not scored. Tap \u201cStart over\u201d below to take the assessment again.</p>' +
          '<button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;min-height:48px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;border-radius:10px;cursor:pointer;width:100%;max-width:280px;">Start over</button>' +
          '</div>';
      var _rb = document.getElementById('timeUpRestartBtn');
      if (_rb) _rb.addEventListener('click', function(){ location.reload(); });
        host.classList.remove("page-hidden"); host.classList.add("page-visible");
    }
    window.scrollTo({ top:0, behavior:'smooth' });
}

// ---------- PAGE SWITCHING ----------
function showAssessmentPage() {
    pageAssessment.classList.remove("page-hidden"); pageAssessment.classList.add("page-visible");
    pageResults.classList.remove("page-visible");   pageResults.classList.add("page-hidden");
    window.scrollTo({ top:0, behavior:"smooth" });
}
function showResultsPage() {
    pageAssessment.classList.remove("page-visible"); pageAssessment.classList.add("page-hidden");
    pageResults.classList.remove("page-hidden");     pageResults.classList.add("page-visible");
    window.scrollTo({ top:0, behavior:"smooth" });
}

// ---------- DOTS ----------
function buildDots() {
    dotsRow.innerHTML = "";
    situations.forEach((s, index) => {
        const dot = document.createElement("div");
        dot.className = "dot"; dot.dataset.index = index; dot.dataset.label = s.id;
        dot.addEventListener("click", () => { currentIndex = index; slideError.classList.add("hidden"); renderQuestion(); });
        dotsRow.appendChild(dot);
    });
    updateDots();
}
function updateDots() {
    dotsRow.querySelectorAll(".dot").forEach(dot => {
        const idx = Number(dot.dataset.index);
        const hasAnswer = !!answers[situations[idx].id];
        dot.classList.remove("current","answered","pending");
        if (idx === currentIndex) dot.classList.add("current");
        else if (hasAnswer)       dot.classList.add("answered");
        else                      dot.classList.add("pending");
    });
}

// ---------- QUESTION RENDERING ----------
function triggerQuestionAnimation() {
    questionCardInner.classList.remove("question-animate");
    void questionCardInner.offsetWidth;
    questionCardInner.classList.add("question-animate");
}
function renderQuestion() {
    const s = situations[currentIndex];
    questionChip.textContent   = `Situation ${s.id}`;
    situationTitle.textContent = s.title;
    questionText.textContent   = s.text;
    optionsContainer.innerHTML = "";
    const currentAnswer = answers[s.id];
    ["A","B","C","D"].forEach(letter => {
        const label = document.createElement("label");
        label.className = "option-pill";
        const input = document.createElement("input");
        input.type = "radio"; input.name = "qCurrent"; input.value = letter;
        if (currentAnswer === letter) { input.checked = true; label.classList.add("selected"); }
        input.addEventListener("change", () => {
            answers[s.id] = letter;
            try { negPersist(); } catch(_e) {}
            slideError.classList.add("hidden");
            optionsContainer.querySelectorAll(".option-pill").forEach(p => p.classList.remove("selected"));
            label.classList.add("selected");
            updateProgress(); updateDots();
        });
        const spanLabel = document.createElement("div"); spanLabel.className = "option-label"; spanLabel.textContent = letter + ".";
        const spanText  = document.createElement("div"); spanText.className  = "option-text";  spanText.textContent  = s.options[letter];
        label.appendChild(input); label.appendChild(spanLabel); label.appendChild(spanText);
        optionsContainer.appendChild(label);
    });
    prevBtn.disabled = currentIndex === 0;
    nextBtn.textContent = currentIndex === situations.length - 1 ? "Finish & Score" : "Next →";
    updateProgress(); updateDots(); triggerQuestionAnimation();
}
function updateProgress() {
    const answeredCount = Object.keys(answers).length;
    const total = situations.length;
    const pct   = Math.round((answeredCount / total) * 100);
    progressLabel.textContent   = `Question ${currentIndex+1} of ${total}`;
    progressPercent.textContent = `${String(pct).padStart(2,'0')}%`;
    progressFill.style.width    = pct + "%";
}

// ---------- CONFETTI ----------
function launchConfetti() {
    if (typeof confetti !== "function") return;
    const duration = 1600, end = Date.now() + duration;
    (function frame() {
        confetti({ particleCount:40, spread:60,  origin:{y:0.2}, scalar:0.9 });
        confetti({ particleCount:25, spread:100, origin:{x:0,y:0.4}, angle:60,  scalar:0.8 });
        confetti({ particleCount:25, spread:100, origin:{x:1,y:0.4}, angle:120, scalar:0.8 });
        if (Date.now() < end) requestAnimationFrame(frame);
    })();
}

// ---------- SCORE TEST — sends answers to api/score.php ----------
async function scoreTest() {
    if (isScoringInProgress) return;
    isScoringInProgress = true;

    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    timerText.style.color = "#4ade80";
    timerPill.classList.remove("warning");

    const loadingEl = document.createElement('div');
    loadingEl.className = 'score-loading';
    loadingEl.innerHTML = '<div class="score-loader"></div><div class="score-loading-text">Analysing your responses…</div>';
    document.body.appendChild(loadingEl);

    const answersPayload = {};
    situations.forEach(s => { answersPayload[s.id] = answers[s.id] || null; });

    let sd;
    try {
        const response = await fetch('api/score.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ token: API_TOKEN, answers: answersPayload })
        });
        sd = await response.json();
        if (sd.status !== 'success') throw new Error(sd.message || 'Server error');
    } catch (err) {
        loadingEl.remove();
        isScoringInProgress = false;
        alert('Scoring error: ' + err.message + '\nPlease check your connection and try again.');
        return;
    }

    loadingEl.remove();
    try { negClearSession(); } catch(_e) {}

    // ── Render bars & pills ──────────────────────────────
    const total = sd.totalQuestions;
    hbarB.style.width = (sd.scores.B / total * 100) + "%";
    hbarC.style.width = (sd.scores.C / total * 100) + "%";
    hbarA.style.width = (sd.scores.A / total * 100) + "%";
    hbarN.style.width = (sd.scores.N / total * 100) + "%";
    scoreTextB.textContent = `${sd.scores.B} / ${total}`;
    scoreTextC.textContent = `${sd.scores.C} / ${total}`;
    scoreTextA.textContent = `${sd.scores.A} / ${total}`;
    scoreTextN.textContent = `${sd.scores.N} / ${total}`;
    pillB.textContent = `Balanced (B): ${sd.scores.B}`;
    pillC.textContent = `Comforting (C): ${sd.scores.C}`;
    pillA.textContent = `Assertive (A): ${sd.scores.A}`;
    pillN.textContent = `Negotiator / Collaborative (N): ${sd.scores.N}`;

    // ── Style tag, description, hint ────────────────────
    topStyleTag.textContent    = sd.topStyleLabel;
    styleDescEl.textContent    = sd.styleDescription;
    answeredHint.textContent   = sd.answeredHint;

    // ── User details box ─────────────────────────────────
    const nowStr = new Date().toLocaleString('en-IN', { day:'2-digit', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });
    const uName  = document.getElementById('u_name').value;
    const uPhone = '+91 ' + document.getElementById('u_phone').value;
    const uEmail = document.getElementById('u_email').value;
    const uComp  = document.getElementById('u_company').value    || 'N/A';
    const uDesig = document.getElementById('u_designation').value || 'N/A';
    const uAddr  = document.getElementById('u_address').value    || 'N/A';
    document.getElementById('reportUserDetails').innerHTML = `
        <div class="detail-item"><div class="detail-label">Name:</div><div class="detail-value">${esc(uName)}</div></div>
        <div class="detail-item"><div class="detail-label">Email:</div><div class="detail-value">${esc(uEmail)}</div></div>
        <div class="detail-item"><div class="detail-label">Phone:</div><div class="detail-value">${esc(uPhone)}</div></div>
        <div class="detail-item"><div class="detail-label">Company:</div><div class="detail-value">${esc(uComp)}</div></div>
        <div class="detail-item"><div class="detail-label">Designation:</div><div class="detail-value">${esc(uDesig)}</div></div>
        <div class="detail-item"><div class="detail-label">Address:</div><div class="detail-value">${esc(uAddr)}</div></div>
        <div class="detail-item"><div class="detail-label">Generated:</div><div class="detail-value">${esc(nowStr)}</div></div>
    `;

    window.userData = { name:uName, phone:uPhone, email:uEmail, company:uComp, designation:uDesig, address:uAddr };
    window.lastScores = sd.scores; window.lastTopStyle = sd.topStyleLabel;

    // ── Summary & Tips (HTML from server) ───────────────
    summaryBlock.innerHTML = sd.summaryHtml;
    summaryBlock.classList.remove("hidden");
    tipsBlock.innerHTML = sd.tipsHtml;
    tipsBlock.classList.remove("hidden");

    // ── Selected Actions Table ───────────────────────────
    const selBody = document.querySelector("#selectedActionsTable tbody");
    if (selBody) {
        selBody.innerHTML = "";
        sd.selectedActions.forEach(row => {
            const tr = document.createElement("tr");
            tr.innerHTML = `<td>${row.id}</td><td>${row.chosen}</td>`;
            selBody.appendChild(tr);
        });
    }

    // ── Style Analysis Table ─────────────────────────────
    const styleBody = document.querySelector("#styleAnalysisTable tbody");
    if (styleBody) {
        styleBody.innerHTML = "";
        sd.styleAnalysisRows.forEach(row => {
            const tr = document.createElement("tr");
            tr.innerHTML = `<td>${row.id}</td>`;
            row.columns.forEach((letter) => {
                if (row.chosen === letter) {
                    tr.innerHTML += `<td><span class="circle">${letter}</span></td>`;
                } else {
                    tr.innerHTML += `<td>${letter}</td>`;
                }
            });
            styleBody.appendChild(tr);
        });
        document.getElementById("ring1").textContent = sd.ringCounts[0];
        document.getElementById("ring2").textContent = sd.ringCounts[1];
        document.getElementById("ring3").textContent = sd.ringCounts[2];
        document.getElementById("ring4").textContent = sd.ringCounts[3];
        document.getElementById("dominantStyleText").textContent = sd.dominantStyleText;
    }

    // ── Show results page ────────────────────────────────
    showResultsPage();
    resultsPanel.classList.remove("hidden","show");
    void resultsPanel.offsetWidth;
    resultsPanel.classList.add("show");
    launchConfetti();

    // ── Auto-download PDF (once) ─────────────────────────
    setTimeout(() => { generateAndSavePDF(); }, 1000);
}

// ---------- NAV BUTTONS ----------
prevBtn.addEventListener("click", () => {
    slideError.classList.add("hidden");
    if (currentIndex > 0) { currentIndex--; renderQuestion(); }
});
nextBtn.addEventListener("click", () => {
    const s = situations[currentIndex];
    if (!answers[s.id]) {
        slideError.textContent = "Please select an option before continuing.";
        slideError.classList.remove("hidden");
        return;
    }
    slideError.classList.add("hidden");
    if (currentIndex === situations.length - 1) { scoreTest(); }
    else { currentIndex++; renderQuestion(); }
});
clearBtn.addEventListener("click", () => { const s = situations[currentIndex]; delete answers[s.id]; renderQuestion(); });

// ---------- RETAKE ----------
function retakeAll() {
    for (const key in answers) delete answers[key];
    currentIndex = 0;
    isScoringInProgress = false;
    isPDFGenerating     = false;
    resultsPanel.classList.add("hidden"); resultsPanel.classList.remove("show");
    summaryBlock.classList.add("hidden"); summaryBlock.innerHTML = "";
    tipsBlock.classList.add("hidden");   tipsBlock.innerHTML = "";
    topStyleTag.textContent = ""; styleDescEl.textContent = ""; answeredHint.textContent = "";
    hbarB.style.width="0%"; hbarC.style.width="0%"; hbarA.style.width="0%"; hbarN.style.width="0%";
    pillB.textContent="Balanced (B): 0"; pillC.textContent="Comforting (C): 0";
    pillA.textContent="Assertive (A): 0"; pillN.textContent="Negotiator / Collaborative (N): 0";
    const selBody   = document.querySelector("#selectedActionsTable tbody"); if (selBody) selBody.innerHTML = "";
    const styleBody = document.querySelector("#styleAnalysisTable tbody");  if (styleBody) styleBody.innerHTML = "";
    document.getElementById("ring1").textContent="0"; document.getElementById("ring2").textContent="0";
    document.getElementById("ring3").textContent="0"; document.getElementById("ring4").textContent="0";
    document.getElementById("dominantStyleText").textContent="";
    document.getElementById('reportUserDetails').innerHTML="";
    var ss = document.getElementById('submitStatus'); if (ss) { ss.style.display='none'; ss.textContent=''; }
    // Reset timer state and stop the running timer — it will restart when the
    // user submits the details form and begins the assessment again.
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    negStartedAt = null; negElapsed = 0; negExpired = false;
    secondsLeft = TOTAL_SECONDS;
    timerText.textContent = formatTime(0);
    timerText.style.color = "#f9fafb";
    timerPill.classList.remove("warning");

    // Clear stored session + any form draft so the user starts the flow fresh
    // from the User Details page.
    try { negClearSession(); } catch(_e) {}
    try { localStorage.removeItem('negotiation.formdraft.v1'); } catch(_e) {}

    // Reset the user-details form fields so the user re-enters their info.
    ['u_name','u_phone','u_email','u_company','u_designation','u_address'].forEach(function(id){
        var el = document.getElementById(id); if (el) el.value = '';
    });
    var consent = document.getElementById('u_consent'); if (consent) consent.checked = false;

    // Re-render the assessment DOM so a fresh start really IS fresh: the first
    // question shows with no selection, and the progress dots reset. Without
    // this, the assessment page keeps the previous run's rendered question +
    // selected radio, and clicking Start again shows the stale screen.
    try { buildDots(); renderQuestion(); } catch(_e) {}

    // Redirect to the User Details page (the full restart flow).
    // userFormSection is shown by removing page-hidden only — the form-submit
    // handler hides it later with classList.add('page-hidden') without
    // managing page-visible, so we mirror that convention here. Adding
    // page-visible here would leave both classes on the element after
    // form-submit and the user-details screen would stay visible under the
    // assessment (the stacked-screens bug).
    pageResults.classList.remove("page-visible"); pageResults.classList.add("page-hidden");
    pageAssessment.classList.remove("page-visible"); pageAssessment.classList.add("page-hidden");
    userFormSection.classList.remove("page-hidden");
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
retakeBtn.addEventListener("click", retakeAll);
retakeBtnTop.addEventListener("click", retakeAll);

// ---------- INIT ----------
pageAssessment.classList.remove("page-visible");
pageAssessment.classList.add("page-hidden");
loadQuestions();  // fetch questions from backend, then build dots & render

/* =====================================================================
   ADDED: validation summary, form draft, honest submit-status, and
   CSP-safe wiring for the phone field (replaces the inline oninput).
   Appended; does not change any logic above.
   ===================================================================== */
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
function clearFormSummary() { var b = document.getElementById('formSummary'); if (b) b.style.display = 'none'; }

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
    b.addEventListener('click', function () { generateAndSavePDF(); });
    el.appendChild(document.createElement('br')); el.appendChild(b);
  }
  el.style.display = 'block';
}

// ── Form draft (survives privacy-notice round trip) ──────────────────────
function _ngv(id) { var el = document.getElementById(id); return el ? el.value : ''; }
function saveFormDraft() {
  try {
    localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify({
      v: 1, u_name:_ngv('u_name'), u_phone:_ngv('u_phone'), u_email:_ngv('u_email'),
      u_company:_ngv('u_company'), u_designation:_ngv('u_designation'), u_address:_ngv('u_address'),
      savedAt: Date.now()
    }));
  } catch (e) {}
}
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

// ── Wire phone (replaces inline oninput) + field trim/draft ──────────────
(function wireForm() {
  restoreFormDraft();
  // Privacy notice opens in the SAME tab; snapshot the form first so the
  // fields are restored when the user clicks 'Back to the assessment'.
  (function(){
    var _pl = document.getElementById('privacyLink');
    if (_pl) _pl.addEventListener('click', function(){ try { saveFormDraft(); } catch(_e) {} });
  })();
  var phone = document.getElementById('u_phone');
  if (phone) {
    phone.addEventListener('input', function () {
      var cleaned = phone.value.replace(/[^0-9]/g, '').slice(0, 10);
      if (cleaned !== phone.value) phone.value = cleaned;
      var pe = document.getElementById('phoneError'); if (pe) pe.style.display = 'none';
      clearInvalid('u_phone');
      var pw = document.getElementById('phone-wrap'); if (pw) pw.classList.remove('input-invalid');
      saveFormDraft();
    });
  }
  ['u_name','u_email','u_company','u_designation','u_address'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', function () { clearInvalid(id); saveFormDraft(); });
    el.addEventListener('blur', function () {
      var t = el.value.replace(/^\s+/, '').replace(/\s+$/, '');
      if (t !== el.value) { el.value = t; saveFormDraft(); }
    });
  });
  var consent = document.getElementById('u_consent');
  if (consent) consent.addEventListener('change', function () { clearInvalid('u_consent'); });
})();

/* ===== ADDED: in-progress persistence + navigation-gated resume =====
   Resume window = the assessment's own 10-minute timer. If that time has
   elapsed while away, resume is refused (you can no longer take the test). */
var NEG_STORAGE_KEY = 'negotiation.session.v1';
var negSuppress = false;
function _ngvNeg(id){ var el=document.getElementById(id); return el?el.value:''; }
function negPersist() {
  if (negSuppress) return;
  if (pageAssessment.classList.contains('page-hidden')) return;
  try {
    localStorage.setItem(NEG_STORAGE_KEY, JSON.stringify({
      v: 1, currentIndex: currentIndex, answers: answers, secondsLeft: secondsLeft, startedAt: negStartedAt,
      user: { name:_ngvNeg('u_name'), phone:_ngvNeg('u_phone'), email:_ngvNeg('u_email'),
              company:_ngvNeg('u_company'), designation:_ngvNeg('u_designation'), address:_ngvNeg('u_address') },
      savedAt: Date.now()
    }));
  } catch (e) {}
}
function negClearSession() { try { localStorage.removeItem(NEG_STORAGE_KEY); } catch (e) {} }
function negGetNavType() {
  try { var en = performance.getEntriesByType('navigation'); if (en && en.length) return en[0].type; } catch (e) {}
  try { var t = (performance.navigation || {}).type; if (t === 1) return 'reload'; if (t === 2) return 'back_forward'; } catch (e) {}
  return 'navigate';
}
function negMaybeResume() {
  var snap;
  try { var raw = localStorage.getItem(NEG_STORAGE_KEY); if (!raw) return; snap = JSON.parse(raw); }
  catch (e) { return; }
  if (!snap || snap.v !== 1) { negClearSession(); return; }
  var nav = negGetNavType();
  if (nav !== 'reload' && nav !== 'back_forward') { negClearSession(); return; }
  if (!snap.user || !snap.user.name) { negClearSession(); return; }
  // Reconstruct the wall-clock anchor (count-up). If the limit already passed
  // while away, negDoResume will lock immediately with no score.
  if (typeof snap.startedAt === 'number') {
    snap.__startedAt = snap.startedAt;
  } else if (typeof snap.secondsLeft === 'number') {
    var usedSecs = TOTAL_SECONDS - snap.secondsLeft;
    var awayLegacy = Math.floor((Date.now() - (snap.savedAt || Date.now())) / 1000);
    snap.__startedAt = Date.now() - (usedSecs + awayLegacy) * 1000;
  } else {
    snap.__startedAt = Date.now();
  }

  var card = document.getElementById('resumeCard');
  if (!card) { negDoResume(snap); return; }
  card.hidden = false;
  var rb = document.getElementById('resumeBtn'), db = document.getElementById('discardBtn');
  if (rb) rb.addEventListener('click', function () { negDoResume(snap); card.hidden = true; });
  if (db) db.addEventListener('click', function () { negClearSession(); card.hidden = true; });
}
function negDoResume(snap) {
  var u = snap.user || {};
  var setV = function (id, v) { var el = document.getElementById(id); if (el && typeof v === 'string') el.value = v; };
  setV('u_name', u.name); setV('u_phone', (u.phone || '').replace(/^\+91\s*/, ''));
  setV('u_email', u.email); setV('u_company', u.company);
  setV('u_designation', u.designation); setV('u_address', u.address);
  var cc = document.getElementById('u_consent'); if (cc) cc.checked = true;
  if (snap.answers && typeof snap.answers === 'object') {
    Object.keys(snap.answers).forEach(function (k) { answers[k] = snap.answers[k]; });
  }
  currentIndex = (typeof snap.currentIndex === 'number' && snap.currentIndex >= 0 && snap.currentIndex < situations.length) ? snap.currentIndex : 0;
  negStartedAt = (typeof snap.__startedAt === 'number') ? snap.__startedAt : Date.now();
  negElapsed = Math.max(0, Math.floor((Date.now() - negStartedAt) / 1000));
  negExpired = false;
  userFormSection.classList.add('page-hidden');
  pageAssessment.classList.remove('page-hidden');
  pageAssessment.classList.add('page-visible');
  buildDots();
  renderQuestion();
  if (negElapsed >= TOTAL_SECONDS) { handleTimeUp(); return; }
  startTimer(true);
  window.scrollTo({ top:0, behavior:'smooth' });
}
setInterval(function () { if (!pageAssessment.classList.contains('page-hidden') && !negSuppress) negPersist(); }, 5000);
window.addEventListener('beforeunload', function () { try { negPersist(); } catch (e) {} });
