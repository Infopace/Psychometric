// ============================================================
// DATA — Fallback questions (23 questions)
// ============================================================
let questions = [
    "I obtain support of other colleagues/company people in getting the colleague to act on my request.",
    "I use logical arguments and factual evidence to convince the colleague.",
    "I appeal to the colleague's sense of loyalty or friendship.",
    "I offer to exchange favors or provide incentives.",
    "I use my authority or position to demand compliance.",
    "I involve higher management to support my request.",
    "I build a coalition of supporters before making my request.",
    "I appeal to the colleague's values and beliefs.",
    "I use flattery or praise to influence the colleague.",
    "I make promises of future benefits or rewards.",
    "I remind the colleague of past favors or obligations.",
    "I use pressure or persistence to get what I want.",
    "I present my request as part of a larger organizational goal.",
    "I seek advice or input from the colleague to build consensus.",
    "I use silence or withdrawal to create pressure.",
    "I make the request seem urgent or time-sensitive.",
    "I use my personal relationship to influence the colleague.",
    "I present alternatives that make my preferred option look better.",
    "I use data and statistics to support my position.",
    "I appeal to the colleague's professional pride or expertise.",
    "I use indirect influence through third parties.",
    "I frame the request as a mutual benefit opportunity.",
    "I persist despite initial resistance or refusal."
];

let groups = {
    "Friendliness": [1, 4, 7, 10, 13, 16, 19, 22],
    "HigherAuthority": [2, 5, 8, 11, 14, 17, 20, 23],
    "Bargaining": [3, 6, 9, 12, 15, 18, 21]
};
let groupOrder = ["Friendliness", "HigherAuthority", "Bargaining"];
let customTicks = {
    "Friendliness": [
        { val: 3, label: "3-5" }, { val: 6, label: "6-8" },
        { val: 9, label: "9-12" }, { val: 13, label: "13-15" },
        { val: 16, label: "16-18" }, { val: 19, label: "19-21" },
        { val: 22, label: "22-24" }
    ],
    "HigherAuthority": [
        { val: 3, label: "3-5" }, { val: 6, label: "6-8" },
        { val: 9, label: "9-12" }, { val: 13, label: "13-15" },
        { val: 16, label: "16-18" }, { val: 19, label: "19-21" },
        { val: 22, label: "22-24" }
    ],
    "Bargaining": [
        { val: 3, label: "3-5" }, { val: 6, label: "6-8" },
        { val: 9, label: "9-12" }, { val: 13, label: "13-15" },
        { val: 16, label: "16-18" }, { val: 19, label: "19-21" },
        { val: 22, label: "22-24" }
    ]
};

let API_TOKEN = '';
const FORM_DRAFT_KEY = 'influence.formdraft.v1';

// ── STATE ──
let currentQuestion = 0;
let answersI = {};
let answersII = {};
let totalQuestions = questions.length;

// ── TOAST ──
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const iconClass = type === 'success' ? 'fa-regular fa-circle-check' : 'fa-regular fa-circle-exclamation';
    toast.innerHTML = `<i class="${iconClass} toast-icon"></i><span class="toast-message">${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(20px)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ── ESCAPE ──
function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

// ── BUILD QUESTION ──
function buildQuestion(index) {
    const q = questions[index];
    document.getElementById('questionText').textContent = q;

    // Column I
    const col1 = document.getElementById('column1Answers');
    col1.innerHTML = '';
    [5, 4, 3, 2, 1].forEach(v => {
        const labels = ['Almost Always', 'Frequently', 'Occasionally', 'Seldom', 'Never'];
        const label = labels[5 - v];
        const checked = answersI[index] == v ? 'checked' : '';
        col1.innerHTML += `
            <label class="answer-option">
                <input type="radio" name="column1" value="${v}" ${checked}>
                <span class="radio"></span>
                <span class="answer-text"><b>${v}</b> - ${label}</span>
            </label>
        `;
    });

    // Column II
    const col2 = document.getElementById('column2Answers');
    col2.innerHTML = '';
    [5, 4, 3, 2, 1].forEach(v => {
        const labels = ['Almost Always', 'Frequently', 'Occasionally', 'Seldom', 'Never'];
        const label = labels[5 - v];
        const checked = answersII[index] == v ? 'checked' : '';
        col2.innerHTML += `
            <label class="answer-option">
                <input type="radio" name="column2" value="${v}" ${checked}>
                <span class="radio"></span>
                <span class="answer-text"><b>${v}</b> - ${label}</span>
            </label>
        `;
    });

    // Radio click handlers
    document.querySelectorAll('#column1Answers .answer-option').forEach(opt => {
        opt.addEventListener('click', function() {
            const radio = this.querySelector('input');
            radio.checked = true;
            answersI[currentQuestion] = parseInt(radio.value);
            updateProgress();
            saveAnswers();
        });
    });

    document.querySelectorAll('#column2Answers .answer-option').forEach(opt => {
        opt.addEventListener('click', function() {
            const radio = this.querySelector('input');
            radio.checked = true;
            answersII[currentQuestion] = parseInt(radio.value);
            updateProgress();
            saveAnswers();
        });
    });

    // Update progress display
    document.getElementById('progress-count').textContent = `${index + 1} / ${totalQuestions}`;
    updateProgress();

    // Update button states
    document.getElementById('previousBtn').style.visibility = index === 0 ? 'hidden' : 'visible';
    const continueBtn = document.getElementById('continueBtn');
    if (index === totalQuestions - 1) {
        continueBtn.innerHTML = 'Submit Results <i class="fa-regular fa-arrow-right" style="margin-left:6px;"></i>';
    } else {
        continueBtn.innerHTML = 'Continue <i class="fa-regular fa-arrow-right" style="margin-left:6px;"></i>';
    }
}

// ── UPDATE PROGRESS ──
function updateProgress() {
    let answered = 0;
    for (let i = 0; i < totalQuestions; i++) {
        if (answersI[i] && answersII[i]) answered++;
    }
    const percent = (answered / totalQuestions) * 100;
    document.getElementById('timeline-fill').style.width = `${percent}%`;
}

// ── SAVE ANSWERS ──
function saveAnswers() {
    try {
        localStorage.setItem('influence_answers_v1', JSON.stringify({
            answersI: answersI,
            answersII: answersII,
            currentQuestion: currentQuestion
        }));
    } catch (e) {}
}

// ── LOAD ANSWERS ──
function loadAnswers() {
    try {
        const raw = localStorage.getItem('influence_answers_v1');
        if (raw) {
            const data = JSON.parse(raw);
            answersI = data.answersI || {};
            answersII = data.answersII || {};
            currentQuestion = data.currentQuestion || 0;
            if (currentQuestion >= totalQuestions) currentQuestion = 0;
            return true;
        }
    } catch (e) {}
    return false;
}

// ── CLEAR ANSWERS ──
function clearAnswers() {
    answersI = {};
    answersII = {};
    currentQuestion = 0;
    try { localStorage.removeItem('influence_answers_v1'); } catch (e) {}
    buildQuestion(0);
    updateProgress();
}

// ── NAVIGATION ──
function goToPage(pageNum) {
    document.querySelectorAll('.page-section').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(`page-${pageNum}`);
    if (target) target.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── READ COLUMN ──
function readColumn(prefix) {
    const arr = new Array(totalQuestions).fill(null);
    const source = prefix === 'I' ? answersI : answersII;
    for (let i = 0; i < totalQuestions; i++) {
        arr[i] = source[i] || null;
    }
    return arr;
}

// ── BUILD SCORING HTML ──
function buildScoringHTML(prefix, title) {
    const vals = readColumn(prefix);
    let html = `<div class="scoring-container"><div class="profile-title" style="font-size:18px;">${title}</div><div class="scoring-grid">`;
    const maxQuestions = Math.max(...groupOrder.map(g => groups[g] ? groups[g].length : 0));
    for (const g of groupOrder) {
        const qlist = groups[g] || [];
        const reversedQlist = qlist.slice().sort((a, b) => b - a);
        const displayName = (g === "HigherAuthority") ? "Higher Authority" : g;
        html += `<div class="group-column"><div class="group-title">${displayName}</div>`;
        reversedQlist.forEach(qnum => {
            const v = vals[qnum - 1];
            html += `<div class="q-row"><div class="badge">${qnum}</div><div class="connector"></div><div class="value-box">${v === null ? '' : v}</div></div>`;
        });
        const emptyRowsNeeded = maxQuestions - qlist.length;
        for (let i = 0; i < emptyRowsNeeded; i++) html += `<div class="empty-row"></div>`;
        html += `</div>`;
    }
    html += `</div><div class="totals">`;
    for (const g of groupOrder) {
        const qlist = groups[g] || [];
        let tot = 0;
        qlist.forEach(q => { const v = vals[q - 1]; if (typeof v === 'number') tot += v; });
        const label = (g === "HigherAuthority") ? "Higher Authority" : g;
        html += `<div class="total-col"><div class="total-num">${tot === 0 ? '' : tot}</div><div class="total-label">${label}</div></div>`;
    }
    html += `</div></div>`;
    return html;
}

// ── GET SLOT HEIGHT ──
function getSlotHeight(groupKey, score) {
    const slots = customTicks[groupKey];
    if (!slots || slots.length === 0) return 0;
    const referenceTicks = customTicks["Friendliness"] || [];
    const totalSlots = referenceTicks.length;
    const valueIndices = [];
    const valueMap = {};
    slots.forEach((item, index) => {
        if (item.val !== null) { valueIndices.push(index);
            valueMap[index] = item.val; }
    });
    if (valueIndices.length === 0) return 0;
    const minValue = Math.min(...Object.values(valueMap));
    const maxValue = Math.max(...Object.values(valueMap));
    if (score <= minValue) return 0;
    if (score >= maxValue) return 100;

    for (let i = 0; i < valueIndices.length; i++) {
        const idx = valueIndices[i];
        const item = slots[idx];
        if (item.label && item.label.includes('-')) {
            const parts = item.label.split('-');
            const rangeLow = parseInt(parts[0], 10);
            const rangeHigh = parseInt(parts[1], 10);
            if (!isNaN(rangeLow) && !isNaN(rangeHigh)) {
                if (score >= rangeLow && score <= rangeHigh) {
                    return (1 - (idx / (totalSlots - 1))) * 100;
                }
            }
        }
    }

    let lowerIdx = -1;
    let upperIdx = -1;
    for (let i = 0; i < valueIndices.length; i++) {
        const idx = valueIndices[i];
        const val = valueMap[idx];
        if (val === score) { return (1 - (idx / (totalSlots - 1))) * 100; }
        if (val > score) { upperIdx = idx; } else if (val < score) { lowerIdx = idx; break; }
    }
    if (upperIdx === -1 || lowerIdx === -1) return 0;
    const upperVal = valueMap[upperIdx];
    const lowerVal = valueMap[lowerIdx];
    const ratio = (score - lowerVal) / (upperVal - lowerVal);
    const slotIndex = upperIdx + (ratio * (lowerIdx - upperIdx));
    return (1 - (slotIndex / (totalSlots - 1))) * 100;
}

// ── BUILD PROFILE HTML ──
function buildProfileHTML() {
    const Ivals = readColumn('I');
    const IIvals = readColumn('II');

    function totals(vals) {
        const out = {};
        for (const g of groupOrder) {
            const qlist = groups[g] || [];
            let sum = 0;
            qlist.forEach(q => { const v = vals[q - 1]; if (typeof v === 'number') sum += v; });
            out[g] = { sum, count: qlist.length, max: qlist.length * 5 };
        }
        return out;
    }
    const tI = totals(Ivals),
        tII = totals(IIvals);

    function verticalColumnHTML(meta, label, groupKey) {
        const score = meta.sum;
        const pct = getSlotHeight(groupKey, score);
        const referenceTicks = customTicks["Friendliness"] || [];
        const groupTicks = customTicks[groupKey] || [];
        let ticksHTML = '';
        const totalSlots = referenceTicks.length || 1;
        referenceTicks.forEach((refData, refIndex) => {
            const heightPct = 100 - ((refIndex / (totalSlots - 1)) * 100);
            const groupData = groupTicks[refIndex];
            if (groupData && groupData.isSpace) ticksHTML += `<div class="tick-item" style="bottom: ${heightPct}%;"></div>`;
            else if (groupData) ticksHTML += `<div class="tick-item" style="bottom: ${heightPct}%; position:absolute; width:100%; left:0;"><div class="tick-val">${groupData.label}</div></div>`;
            else ticksHTML += `<div class="tick-item" style="bottom: ${heightPct}%;"></div>`;
        });
        let leftLabelsHTML = '';
        if (groupKey === "Friendliness") {
            const getPct = (idx) => 100 - ((idx / (totalSlots - 1)) * 100);
            leftLabelsHTML += `<div style="position:absolute; bottom:${getPct(3)}%; right: 60px; width: 60px; text-align:right; font-weight:700; font-size:11px; color:#334155;">High</div>`;
            leftLabelsHTML += `<div style="position:absolute; bottom:${getPct(12.5)}%; right: 50px; width: 60px; text-align:right; font-weight:700; font-size:11px; color:#334155;">Average</div>`;
            leftLabelsHTML += `<div style="position:absolute; bottom:${getPct(22)}%; right: 60px; width: 60px; text-align:right; font-weight:700; font-size:11px; color:#334155;">Low</div>`;
        }
        let col = `<div class="v-col">`;
        col += `<div class="v-label">${label}</div>`;
        col += `<div class="thermo-wrapper">`;
        col += `<div class="glass-tube"></div>`;
        col += `<div class="liquid-bulb" data-target="${pct}" style="bottom: 0%;"></div>`;
        col += `<div class="ticks-ruler">${ticksHTML}</div>`;
        if (groupKey === "Friendliness") col += `<div style="position:absolute; left:0; right:0; top:0; bottom:0; pointer-events:none;">${leftLabelsHTML}</div>`;
        col += `</div></div>`;
        return col;
    }

    let html = `<div class="profile-container"><div class="profile-title">INFLUENCING YOUR COLLEAGUES — PROFILE SHEET</div>`;
    html += `<div class="profile-desc">Your Column I and Column II scores describe how you typically attempt to influence colleagues.</div>`;
    html += `<div style="margin-top:10px; font-weight:700; text-align:center; color:#334155; font-size:14px; text-transform:uppercase; letter-spacing:1px;">Column I — First attempt</div>`;
    html += `<div class="vertical-grid" style="margin-top:30px;">`;
    for (const g of groupOrder) {
        const label = (g === "HigherAuthority") ? "Higher Authority" : g;
        html += verticalColumnHTML(tI[g], label, g);
    }
    html += `</div>`;
    html += `<div style="margin-top:60px; font-weight:700; text-align:center; color:#334155; font-size:14px; text-transform:uppercase; letter-spacing:1px;">Column II — When colleagues resist</div>`;
    html += `<div class="vertical-grid" style="margin-top:30px;">`;
    for (const g of groupOrder) {
        const label = (g === "HigherAuthority") ? "Higher Authority" : g;
        html += verticalColumnHTML(tII[g], label, g);
    }
    html += `</div></div>`;
    return html;
}

// ── GENERATE SCORING ──
function generateScoring() {
    // Check all answered
    let allAnswered = true;
    let answeredCount = 0;
    for (let i = 0; i < totalQuestions; i++) {
        if (answersI[i] && answersII[i]) answeredCount++;
        else allAnswered = false;
    }

    if (!allAnswered) {
        showToast(`You must answer all ${totalQuestions} questions.\nCompleted: ${answeredCount}/${totalQuestions}`, 'error');
        return;
    }

    const detailsBox = document.getElementById('reportUserDetails');
    const data = window.userData || {};
    const today = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
    if (detailsBox) {
        detailsBox.innerHTML = `
            <div style="grid-column: span 2; text-align:center; font-weight:700; color:#080808; font-size:16px; margin-bottom:8px; border-bottom:1px solid #e7eaed; padding-bottom:8px;">Candidate Information</div>
            <div><strong>Name:</strong> ${esc(data.name || '')}</div><div><strong>Email:</strong> ${esc(data.email || '')}</div>
            <div><strong>Phone:</strong> ${esc(data.phone || '')}</div><div><strong>Date:</strong> ${esc(today)}</div>
            <div><strong>Company:</strong> ${esc(data.company || '')}</div><div><strong>Designation:</strong> ${esc(data.designation || '')}</div>
        `;
    }

    const btn = document.getElementById('continueBtn');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Generating...';

    const loading = document.createElement('div');
    loading.className = 'loading';
    loading.innerHTML = '<div class="loader"></div><div class="loading-text">Generating your results...</div>';
    document.body.appendChild(loading);

    setTimeout(() => {
        loading.remove();

        const scoringContent = document.getElementById('scoring-content-area');
        if (scoringContent) {
            scoringContent.innerHTML = '';
            scoringContent.insertAdjacentHTML('beforeend', buildScoringHTML('I', 'INFLUENCING YOUR COLLEAGUES — COLUMN I SCORING KEY (FIRST ATTEMPT)'));
            scoringContent.insertAdjacentHTML('beforeend', buildScoringHTML('II', 'INFLUENCING YOUR COLLEAGUES — COLUMN II SCORING KEY (WHEN RESIST)'));
        }

        const profileContent = document.getElementById('profile-content-area');
        if (profileContent) profileContent.innerHTML = buildProfileHTML();

        // Fallback feedback
        const feedbackContent = document.getElementById('feedback-content-area');
        if (feedbackContent) {
            feedbackContent.innerHTML = `
                <div class="feedback-container">
                    <div class="feedback-title">YOUR INFLUENCING STYLE: PERSONALIZED FEEDBACK</div>
                    <div class="feedback-section">
                        <div class="feedback-section-title">1. Your Primary Influencing Approach</div>
                        <div class="feedback-text">Based on your responses, your influencing style reflects a balanced approach to persuasion.</div>
                    </div>
                    <div class="feedback-section">
                        <div class="feedback-section-title">2. How You Handle Resistance</div>
                        <div class="feedback-text">When facing resistance, you adapt your approach to find common ground and build consensus.</div>
                    </div>
                    <div class="feedback-section">
                        <div class="feedback-section-title">3. Development Opportunities</div>
                        <div class="feedback-text">Consider developing tactics you use less frequently to expand your influencing toolkit.</div>
                    </div>
                    <div class="feedback-section">
                        <div class="feedback-section-title">4. Influencing Flexibility</div>
                        <div class="feedback-text">Your ability to adapt across different influencing styles is a strength that serves you well.</div>
                    </div>
                </div>
            `;
        }

        goToPage(2);
        btn.disabled = false;
        btn.innerHTML = originalText;

        showToast("Results generated successfully!", 'success');
    }, 1500);
}

// ── PDF DOWNLOAD ──
function downloadPDF() {
    try {
        const data = window.userData || {};
        const name = data.name || 'User';
        const cleanName = name.replace(/[^a-zA-Z0-9]/g, "_");
        const today = new Date().toISOString().split('T')[0];
        const filename = `Influencing_${cleanName}_${today}.pdf`;

        if (typeof window.jspdf !== 'undefined') {
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF('p', 'mm', 'a4');
            doc.setFontSize(18);
            doc.text('Influencing Assessment Report', 20, 30);
            doc.setFontSize(12);
            doc.text(`Name: ${data.name || 'N/A'}`, 20, 50);
            doc.text(`Email: ${data.email || 'N/A'}`, 20, 60);
            doc.text(`Date: ${new Date().toLocaleDateString()}`, 20, 70);
            doc.text('Thank you for completing the assessment.', 20, 90);
            doc.save(filename);
            showToast('PDF downloaded successfully!', 'success');
        } else {
            showToast('PDF library not loaded. Please check your internet connection.', 'error');
        }
    } catch (err) {
        showToast('Error generating PDF: ' + err.message, 'error');
    }
}

// ── TIMER ──
const INFL_LIMIT_SECS = 300;
let inflStartedAt = null;
let inflElapsed = 0;
let inflTimeExpired = false;
let timerInterval;
const timerDisplay = document.getElementById('headerTimer');

function startTimer() {
    if (timerInterval) clearInterval(timerInterval);
    if (!inflStartedAt) inflStartedAt = Date.now() - (inflElapsed * 1000);
    const paint = () => {
        inflElapsed = Math.max(0, Math.floor((Date.now() - inflStartedAt) / 1000));
        if (inflElapsed >= INFL_LIMIT_SECS) { updateTimerDisplay();
            handleTimeUp(); return; }
        updateTimerDisplay();
    };
    paint();
    timerInterval = setInterval(paint, 1000);
}

function updateTimerDisplay() {
    if (!timerDisplay) return;
    const shown = Math.min(inflElapsed, INFL_LIMIT_SECS);
    const minutes = Math.floor(shown / 60);
    const seconds = shown % 60;
    timerDisplay.innerText = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    if (inflElapsed >= INFL_LIMIT_SECS - 60) timerDisplay.style.color = "#ff4444";
    else timerDisplay.style.color = "#607586";
}

function handleTimeUp() {
    if (inflTimeExpired) return;
    inflTimeExpired = true;
    if (timerInterval) { clearInterval(timerInterval);
        timerInterval = null; }
    const host = document.getElementById('influencingToolSection') || document.body;
    if (host) {
        host.innerHTML = `
            <div style="max-width:560px;margin:40px auto;text-align:center;padding:40px 28px;">
                <div style="font-size:48px;line-height:1;margin-bottom:18px;">⏰</div>
                <h2 style="margin:0 0 12px;color:#b91c1c;font-weight:700;">Time's up</h2>
                <p style="margin:0 0 8px;color:#374151;font-size:16px;line-height:1.6;">The 5-minute time limit for this assessment has been reached.</p>
                <p style="margin:0;color:#6b7280;font-size:14px;line-height:1.6;">Click below to start over.</p>
                <button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;cursor:pointer;width:100%;max-width:280px;">Start over</button>
            </div>`;
        const rb = document.getElementById('timeUpRestartBtn');
        if (rb) rb.addEventListener('click', function() { location.reload(); });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── VALIDATION ──
function checkIndianMobile(s) {
    if (!s) return { ok: false, msg: 'Please enter your phone number.' };
    if (!/^[6-9][0-9]{9}$/.test(s)) return { ok: false, msg: 'Please enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.' };
    if (/^(\d)\1{9}$/.test(s)) return { ok: false, msg: 'Please enter a real mobile number.' };
    return { ok: true };
}

function isReasonableEmail(s) {
    if (!s || s.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

function markInvalid(id) { const el = document.getElementById(id); if (el) el.classList.add('input-invalid'); }

function clearInvalid(id) { const el = document.getElementById(id); if (el) el.classList.remove('input-invalid'); }

function showFormSummary(msgs) {
    const box = document.getElementById('formSummary');
    if (!box) return;
    box.textContent = '';
    const h = document.createElement('strong');
    h.textContent = 'Please correct the following:';
    box.appendChild(h);
    msgs.forEach(m => {
        box.appendChild(document.createElement('br'));
        box.appendChild(document.createTextNode('• ' + m));
    });
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function clearFormSummary() { const b = document.getElementById('formSummary'); if (b) b.style.display = 'none'; }

function _gv(id) { const el = document.getElementById(id); return el ? el.value : ''; }

function saveFormDraft() {
    try {
        localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify({
            v: 1,
            u_name: _gv('u_name'),
            u_phone: _gv('u_phone'),
            u_email: _gv('u_email'),
            u_company: _gv('u_company'),
            u_designation: _gv('u_designation'),
            u_address: _gv('u_address'),
            savedAt: Date.now()
        }));
    } catch (e) {}
}

function restoreFormDraft() {
    try {
        const raw = localStorage.getItem(FORM_DRAFT_KEY);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (!d || d.v !== 1) return;
        if (Date.now() - (d.savedAt || 0) > 2 * 60 * 60 * 1000) { localStorage.removeItem(FORM_DRAFT_KEY); return; }
        ['u_name', 'u_phone', 'u_email', 'u_company', 'u_designation', 'u_address'].forEach(id => {
            const el = document.getElementById(id);
            if (el && typeof d[id] === 'string' && d[id] !== '') el.value = d[id];
        });
    } catch (e) {}
}

function clearFormDraft() { try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {} }

// ── RESUME ──
function checkResume() {
    const card = document.getElementById('resumeCard');
    try {
        const raw = localStorage.getItem('influence_answers_v1');
        if (raw) {
            const data = JSON.parse(raw);
            if (data.answersI && Object.keys(data.answersI).length > 0) {
                card.style.display = '';
                document.getElementById('resumeBtn').addEventListener('click', function() {
                    loadAnswers();
                    card.style.display = 'none';
                    document.getElementById('userFormSection').classList.add('hidden');
                    document.getElementById('influencingToolSection').classList.remove('hidden');
                    buildQuestion(currentQuestion);
                    startTimer();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                });
                document.getElementById('discardBtn').addEventListener('click', function() {
                    try { localStorage.removeItem('influence_answers_v1'); } catch (e) {}
                    card.style.display = 'none';
                });
            }
        }
    } catch (e) {}
}

// ── INIT ──
document.addEventListener('DOMContentLoaded', function() {
    restoreFormDraft();
    checkResume();

    // User form submit
    const userForm = document.getElementById('userDetailsForm');
    userForm.addEventListener('submit', function(e) {
        e.preventDefault();

        const phoneInput = document.getElementById('u_phone');
        const phoneError = document.getElementById('phoneError');
        if (phoneError) phoneError.style.display = 'none';

        const failures = [];
        const name = document.getElementById('u_name').value.trim();
        if (name.length < 2) { markInvalid('u_name');
            failures.push('Please enter your full name.'); } else if (!/^[A-Za-z][A-Za-z\s.'\-]{1,}$/.test(name)) {
            markInvalid('u_name');
            failures.push('Name should contain only letters, spaces, hyphens and apostrophes.');
        }

        const phoneValue = phoneInput ? phoneInput.value.trim() : '';
        const phoneChk = checkIndianMobile(phoneValue);
        if (!phoneChk.ok) {
            if (phoneError) { phoneError.textContent = phoneChk.msg;
                phoneError.style.display = 'block'; }
            markInvalid('u_phone');
            if (phoneInput) { const pw = phoneInput.closest('.phone-input-wrapper'); if (pw) pw.classList.add('input-invalid'); }
            failures.push(phoneChk.msg);
        }

        const email = document.getElementById('u_email').value.trim();
        if (!isReasonableEmail(email)) { markInvalid('u_email');
            failures.push('Please enter a valid email address.'); }
        const company = document.getElementById('u_company').value.trim();
        if (company.length < 2) { markInvalid('u_company');
            failures.push('Please enter your company or organization.'); } else if (/[<>{}\\|/*]/.test(company)) {
            markInvalid('u_company');
            failures.push('Company name contains invalid characters.');
        } else if (!/[A-Za-z]/.test(company)) { markInvalid('u_company');
            failures.push('Company must include letters, not only numbers.'); }
        const desig = document.getElementById('u_designation').value.trim();
        if (desig.length < 2) { markInvalid('u_designation');
            failures.push('Please enter your designation or role.'); } else if (/[<>{}\\|/*]/.test(desig)) {
            markInvalid('u_designation');
            failures.push('Designation contains invalid characters.');
        } else if (!/[A-Za-z]/.test(desig)) { markInvalid('u_designation');
            failures.push('Designation must include letters, not only numbers.'); }
        const address = document.getElementById('u_address').value.trim();
        if (address.length < 5) { markInvalid('u_address');
            failures.push('Please enter your full address (at least 5 characters).'); } else if (/[<>{}\\|*]/.test(address)) {
            markInvalid('u_address');
            failures.push('Address contains invalid characters.');
        }

        const consentCheck = document.getElementById('u_consent');
        if (!consentCheck || !consentCheck.checked) { markInvalid('u_consent');
            failures.push('Please consent to proceed.'); }

        if (failures.length) { showFormSummary(failures); return; }
        clearFormSummary();
        clearFormDraft();

        window.userData = {
            name: name,
            phone: '+91 ' + phoneValue,
            email: email,
            company: company,
            designation: desig,
            address: address
        };

        document.getElementById('userFormSection').classList.add('hidden');
        document.getElementById('influencingToolSection').classList.remove('hidden');

        // Load saved answers or start fresh
        const hasSaved = loadAnswers();
        buildQuestion(currentQuestion);
        startTimer();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Navigation buttons
    document.getElementById('previousBtn').addEventListener('click', function() {
        if (currentQuestion > 0) {
            currentQuestion--;
            buildQuestion(currentQuestion);
            saveAnswers();
        }
    });

    document.getElementById('continueBtn').addEventListener('click', function() {
        // Check if both columns are answered for current question
        const col1 = document.querySelector('input[name="column1"]:checked');
        const col2 = document.querySelector('input[name="column2"]:checked');

        if (!col1 || !col2) {
            showToast('Please select an answer from both columns.', 'error');
            return;
        }

        // Save current answers
        answersI[currentQuestion] = parseInt(col1.value);
        answersII[currentQuestion] = parseInt(col2.value);
        saveAnswers();

        if (currentQuestion === totalQuestions - 1) {
            // Submit
            generateScoring();
        } else {
            currentQuestion++;
            buildQuestion(currentQuestion);
            saveAnswers();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });

    // Privacy link
    const pl = document.getElementById('privacyLink');
    if (pl) pl.addEventListener('click', function() { try { saveFormDraft(); } catch (_e) {} });

    // Phone input
    const phone = document.getElementById('u_phone');
    if (phone) {
        phone.addEventListener('input', function() {
            var cleaned = phone.value.replace(/[^0-9]/g, '').slice(0, 10);
            if (cleaned !== phone.value) phone.value = cleaned;
            var pe = document.getElementById('phoneError');
            if (pe) pe.style.display = 'none';
            clearInvalid('u_phone');
            var pw = phone.closest('.phone-input-wrapper');
            if (pw) pw.classList.remove('input-invalid');
            saveFormDraft();
        });
    }

    // Other fields
    ['u_name', 'u_email', 'u_company', 'u_designation', 'u_address'].forEach(function(id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', function() { clearInvalid(id);
            saveFormDraft(); });
        el.addEventListener('blur', function() {
            var t = el.value.replace(/^\s+/, '').replace(/\s+$/, '');
            if (t !== el.value) { el.value = t;
                saveFormDraft(); }
        });
    });

    var consent = document.getElementById('u_consent');
    if (consent) consent.addEventListener('change', function() { clearInvalid('u_consent'); });

    // Data-goto buttons
    document.querySelectorAll('[data-goto]').forEach(function(b) {
        b.addEventListener('click', function() { goToPage(parseInt(b.getAttribute('data-goto'), 10)); });
    });

    // Retake
    var retakeBtn = document.getElementById('retakeAssessmentBtn');
    if (retakeBtn) {
        retakeBtn.addEventListener('click', function() {
            clearAnswers();
            document.getElementById('scoring-content-area').innerHTML = '';
            document.getElementById('profile-content-area').innerHTML = '';
            document.getElementById('feedback-content-area').innerHTML = '';
            document.getElementById('submitStatus').style.display = 'none';
            goToPage(1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    // PDF download button on scoring page
    // Add download button to page 2
    const page2Nav = document.querySelector('#page-2 .navigation-buttons');
    if (page2Nav) {
        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'continue-btn';
        downloadBtn.type = 'button';
        downloadBtn.style.background = '#667eea';
        downloadBtn.innerHTML = '<i class="fa-regular fa-file-pdf" style="margin-right:6px;"></i> Download PDF';
        downloadBtn.addEventListener('click', downloadPDF);
        page2Nav.appendChild(downloadBtn);
    }
});