/* =====================================================================
   app.js — Psychometric Personality Assessment
   Questions are loaded from api/questions.php on startup.
   Scoring is handled by api/score.php.
   PDF saving is handled by api/save_pdf.php.
   ===================================================================== */

// Update 2026-05-25: session token, PII escaped in results+PDF, multipart upload
//   (replaces base64), phone hardening, validation summary, form draft + same-tab
//   privacy navigation, trim, date+time in PDF, CSP-safe (inline handlers migrated),
//   honest upload-failure surfacing. Scoring/questions live in api/*.php.

let API_TOKEN = '';
const FORM_DRAFT_KEY = 'personality.formdraft.v1';
const PER_STORAGE_KEY = 'personality.session.v1';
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

// ── BANDS & PART_II_MAP kept ONLY for live score preview during the test.
// Authoritative final scores come from api/score.php.
const BANDS = {
    A: [
        {score: 19, value: 100}, {score: 17, value: 80},
        {score: 16, value: 70},  {score: 15, value: 60},
        {score: 12, value: 40},  {score: 10, value: 20},
        {score: 7,  value: 10},  {score: 5,  value: 5},
        {score: 3,  value: 0}
    ],
    B: [
        {score: 19, value: 100}, {score: 17, value: 70},
        {score: 15, value: 50},  {score: 13, value: 30},
        {score: 10, value: 10},  {score: 5,  value: 0}
    ],
    C: [
        {score: 14, value: 100}, {score: 12, value: 70},
        {score: 11, value: 60},  {score: 10, value: 50},
        {score: 8,  value: 30},  {score: 6,  value: 10},
        {score: 3,  value: 0}
    ]
};

const PART_II_MAP = {
    A: [1, 5, 9, 10, 12, 13, 15, 17, 18, 21, 22, 24, 28, 32, 36, 39, 42, 46, 47, 49, 53, 56, 58, 60, 63, 65, 66, 67, 69, 71],
    B: [3, 4, 7, 11, 20, 23, 26, 29, 30, 33, 34, 35, 38, 40, 41, 43, 48, 57, 59, 64, 70, 72, 73],
    C: [2, 6, 8, 14, 16, 19, 25, 27, 31, 37, 44, 45, 50, 51, 52, 54, 55, 61, 62, 68]
};

const CATEGORY_DETAILS = {
    D: { name: "Dominant", badgeClass: "badge-dominant", icon: "fa-crown" },
    R: { name: "Reserved", badgeClass: "badge-reserved", icon: "fa-brain" },
    S: { name: "Social",   badgeClass: "badge-social",   icon: "fa-users" }
};

const COMPANY_CONFIGS = {
    default:     { description: "Generic interpretation without strict cutoffs." },
    salesCorp:   { description: "Customer-facing sales role; prefers high Dominant and Social, moderate Reserved." },
    researchInc: { description: "Analytical role; prefers higher Reserved, balanced Dominant and Social." }
};

const ROLE_PROFILES = {
    none:    { description: "Role-based prediction is skipped." },
    tech:    { description: "Prefers strong Reserved (focus, analysis) with balanced Dominant and Social." },
    ba:      { description: "Prefers higher Dominant (driving decisions) with solid Social for stakeholder interaction." },
    digital: { description: "Prefers high Social and moderate Dominant for campaigns and collaboration." }
};

// ── STATE ────────────────────────────────────────────────────────────
let QUESTIONS = [];    // populated from api/questions.php
let currentIndex = 0;
let answers = [];
let timerInterval = null;
let startTime = null;
const PER_LIMIT_SECS = 12 * 60;  // 12-minute hard limit (matches intro "12 minutes")
let perTimeExpired = false;
let streak = 0;
let lastAnswerTime = null;
let highestAnsweredIndex = -1;
let isFirstAnswer = true;

let globalUserName        = "";
let globalUserPhone       = "";
let globalUserEmail       = "";
let globalUserCompany     = "";
let globalUserDesignation = "";
let globalUserAddress     = "";

// ── ELEMENTS ─────────────────────────────────────────────────────────
const screenIntro          = document.getElementById("screenIntro");
const screenUserForm       = document.getElementById("screenUserForm");
const screenTest           = document.getElementById("screenTest");
const screenResultPartII   = document.getElementById("screenResultPartII");
const screenResultPartIII  = document.getElementById("screenResultPartIII");
const loadingScreen        = document.getElementById("loadingScreen");
const scoreIndicator       = document.getElementById("scoreIndicator");
const streakCounter        = document.getElementById("streakCounter");

const userDetailsForm      = document.getElementById("userDetailsForm");
const phoneError           = document.getElementById("phoneError");
const companySelect        = document.getElementById("companySelect");
const companyDescription   = document.getElementById("companyDescription");
const startBtn             = document.getElementById("startBtn");
const roleSelect           = document.getElementById("roleSelect");
const roleDescription      = document.getElementById("roleDescription");

const timerText            = document.getElementById("timerText");
const currentIndexText     = document.getElementById("currentIndexText");
const totalQuestionsText   = document.getElementById("totalQuestionsText");
const timelineFill         = document.getElementById("timelineFill");
const questionIndicator    = document.getElementById("questionIndicator");
const categoryBadgeWrapper = document.getElementById("categoryBadgeWrapper");
const questionText         = document.getElementById("questionText");
const btnAgree             = document.getElementById("btnAgree");
const btnDisagree          = document.getElementById("btnDisagree");
const prevBtn              = document.getElementById("prevBtn");
const nextBtn              = document.getElementById("nextBtn");

const interpretationText      = document.getElementById("interpretationText");
const companyEvalText         = document.getElementById("companyEvalText");
const companyImprovementList  = document.getElementById("companyImprovementList");
const solutionsContainer      = document.getElementById("solutionsContainer");
const finalTimeTextPartII     = document.getElementById("finalTimeTextPartII");
const retakeBtn               = document.getElementById("retakeBtn");
const roleFitSummary          = document.getElementById("roleFitSummary");
const roleFitSuggestions      = document.getElementById("roleFitSuggestions");
const tablePartII             = document.getElementById("tablePartII");
const typologyBody            = document.getElementById("typologyBody");
const dynamicExplanation      = document.getElementById("dynamicExplanation");

// ── PARTICLES ────────────────────────────────────────────────────────
particlesJS('particles-js', {
    particles: {
        number: { value: 50, density: { enable: true, value_area: 800 } },
        color: { value: '#ffffff' },
        shape: { type: 'circle' },
        opacity: { value: 0.5, random: false },
        size: { value: 3, random: true },
        line_linked: { enable: true, distance: 150, color: '#ffffff', opacity: 0.4, width: 1 },
        move: { enable: true, speed: 2, direction: 'none', random: false, straight: false, out_mode: 'out', bounce: false }
    },
    interactivity: {
        detect_on: 'canvas',
        events: { onhover: { enable: true, mode: 'grab' }, onclick: { enable: true, mode: 'push' }, resize: true },
        modes: { grab: { distance: 140, line_linked: { opacity: 1 } }, push: { particles_nb: 4 } }
    },
    retina_detect: true
});

// ── LOAD QUESTIONS FROM BACKEND ───────────────────────────────────────
async function loadQuestions() {
    try {
        const res  = await fetch('api/questions.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin', body: JSON.stringify({ bootstrap: true })
        });
        const data = await res.json();
        if (data.status !== 'success') throw new Error('Failed to load questions.');
        API_TOKEN = data.token || '';
        QUESTIONS = data.questions;
        answers   = new Array(QUESTIONS.length).fill(null);
        totalQuestionsText.textContent = QUESTIONS.length.toString();
    } catch (err) {
        document.body.innerHTML = `<div style="color:#ef4444;text-align:center;padding:60px;font-family:sans-serif;background:#fff;border-radius:24px;max-width:600px;margin:auto;">
            <h2>Unable to load assessment</h2>
            <p style="margin-top:10px;color:#64748b;">${err.message}</p>
        </div>`;
    }
}

// ── HELPERS ───────────────────────────────────────────────────────────
function renderCompanyDescription() {
    const cfg = COMPANY_CONFIGS[companySelect.value];
    companyDescription.textContent = cfg ? cfg.description : "";
}
companySelect.addEventListener("change", renderCompanyDescription);
renderCompanyDescription();

function renderRoleDescription() {
    const roleCfg = ROLE_PROFILES[roleSelect.value];
    roleDescription.textContent = roleCfg ? roleCfg.description : "";
}
roleSelect.addEventListener("change", renderRoleDescription);
renderRoleDescription();

function formatTime(seconds) {
    const m = String(Math.floor(seconds / 60)).padStart(2, "0");
    const s = String(seconds % 60).padStart(2, "0");
    return `${m}:${s}`;
}

function startTimer() {
    startTime = Date.now();
    perTimeExpired = false;
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
        if (elapsedSec >= PER_LIMIT_SECS) { timerText.textContent = formatTime(PER_LIMIT_SECS); handleTimeUp(); return; }
        timerText.textContent = formatTime(elapsedSec);
    }, 1000);
}

function handleTimeUp() {
    if (perTimeExpired) return;
    perTimeExpired = true;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    perSuppress = true;
    try { perClearSession(); } catch(_e){}
    var host = document.getElementById('screenTest');
    if (host) {
        host.innerHTML =
          '<div style="max-width:560px;margin:clamp(28px,8vh,60px) auto;text-align:center;padding:clamp(24px,5vw,40px) clamp(18px,4vw,28px);">' +
            '<div style="font-size:48px;line-height:1;margin-bottom:18px;">\u23F1\uFE0F</div>' +
            '<h2 style="margin:0 0 12px;color:#b91c1c;font-weight:700;">Time\u2019s up</h2>' +
            '<p style="margin:0 0 8px;color:#374151;font-size:16px;line-height:1.6;">The 12-minute time limit for this assessment has been reached, so it has been closed.</p>' +
            '<p style="margin:0;color:#6b7280;font-size:14px;line-height:1.6;">Your responses were not scored. Tap \u201cStart over\u201d below to take the assessment again.</p>' +
          '<button type="button" id="timeUpRestartBtn" style="margin-top:22px;padding:14px 28px;min-height:48px;font-size:16px;font-weight:700;color:#fff;background:#b91c1c;border:none;border-radius:10px;cursor:pointer;width:100%;max-width:280px;">Start over</button>' +
          '</div>';
      var _rb = document.getElementById('timeUpRestartBtn');
      if (_rb) _rb.addEventListener('click', function(){ location.reload(); });
        host.classList.remove('hidden');
    }
    window.scrollTo({ top:0, behavior:'smooth' });
}

function stopTimer() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

function showLoadingScreen() {
    loadingScreen.classList.remove("hidden");
    setTimeout(() => { loadingScreen.classList.add("hidden"); }, 2000);
}

function createConfetti() {
    const colors = ["#f44336","#e91e63","#9c27b9","#673ab7","#3f51b5","#2196f3","#03a9f4","#00bcd4","#009688","#4caf50","#8bc34a","#cddc39","#ffeb3b","#ffc107","#ff9800","#ff5722"];
    for (let i = 0; i < 100; i++) {
        setTimeout(() => {
            const confetti = document.createElement("div");
            confetti.className = "confetti";
            confetti.style.left = Math.random() * 100 + "%";
            confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
            confetti.style.animationDuration = (Math.random() * 3 + 2) + "s";
            document.body.appendChild(confetti);
            setTimeout(() => confetti.remove(), 5000);
        }, i * 30);
    }
}

function showAchievement(title, description) {
    const achievement = document.createElement("div");
    achievement.className = "achievement";
    achievement.innerHTML = `<i class="fas fa-trophy"></i><div><strong>${title}</strong><div style="font-size: 0.9rem;">${description}</div></div>`;
    document.body.appendChild(achievement);
    setTimeout(() => achievement.remove(), 3000);
}

function showMilestone(title, description) {
    const milestone = document.createElement("div");
    milestone.className = "milestone";
    milestone.innerHTML = `<h3>${title}</h3><p>${description}</p>`;
    document.body.appendChild(milestone);
    setTimeout(() => milestone.remove(), 2000);
}

function updateStreak() {
    const currentTime = Date.now();
    if (currentIndex > highestAnsweredIndex) {
        highestAnsweredIndex = currentIndex;
        if (isFirstAnswer) { streak = 1; isFirstAnswer = false; }
        else {
            const timeDiff = currentTime - lastAnswerTime;
            if (timeDiff < 5000) {
                streak++;
                if (streak >= 3) showAchievement(`${streak} Question Streak!`, "You're on fire!");
            } else { streak = 1; }
        }
        lastAnswerTime = currentTime;
        document.getElementById('streakText').textContent = `${streak} Streak`;
    }
}

// Live score preview (local JS only, not authoritative)
function calculateBandScoreLocal(rawScore, bands) {
    if (rawScore >= bands[0].score) return bands[0].value;
    if (rawScore <= bands[bands.length - 1].score) return bands[bands.length - 1].value;
    for (let i = 0; i < bands.length - 1; i++) {
        const high = bands[i], low = bands[i + 1];
        if (rawScore <= high.score && rawScore >= low.score) {
            const rangeScore = high.score - low.score;
            const rangeVal   = high.value  - low.value;
            const position   = high.score  - rawScore;
            return high.value - (position * (rangeVal / rangeScore));
        }
    }
    return 0;
}

function updateLiveScores() {
    const totals = { A: 0, B: 0, C: 0 };
    ['A','B','C'].forEach(cat => {
        PART_II_MAP[cat].forEach(id => { totals[cat] += answers[id - 1] || 0; });
    });
    const pct = {
        A: calculateBandScoreLocal(totals.A, BANDS.A),
        B: calculateBandScoreLocal(totals.B, BANDS.B),
        C: calculateBandScoreLocal(totals.C, BANDS.C),
    };
    document.getElementById('scoreD').textContent = `${Math.round(pct.A)}%`;
    document.getElementById('scoreR').textContent = `${Math.round(pct.B)}%`;
    document.getElementById('scoreS').textContent = `${Math.round(pct.C)}%`;
    document.getElementById('scoreBarD').style.width = `${pct.A}%`;
    document.getElementById('scoreBarR').style.width = `${pct.B}%`;
    document.getElementById('scoreBarS').style.width = `${pct.C}%`;
}

function animateCard(card) {
    card.classList.add('animate__animated', 'animate__pulse');
    setTimeout(() => card.classList.remove('animate__animated', 'animate__pulse'), 1000);
}

// ── QUESTION RENDERING ────────────────────────────────────────────────
function renderQuestion() {
    const q   = QUESTIONS[currentIndex];
    const cat = CATEGORY_DETAILS[q.category];
    currentIndexText.textContent = (currentIndex + 1).toString();
    updateQuestionIndicators();
    categoryBadgeWrapper.innerHTML = `<span class="badge badge-category ${cat.badgeClass}"><i class="fa-solid ${cat.icon} me-1"></i>${cat.name}</span>`;
    questionText.textContent = q.text;
    const ans = answers[currentIndex];
    btnAgree.classList.remove("selected");
    btnDisagree.classList.remove("selected");
    if (ans === 1) btnAgree.classList.add("selected");
    if (ans === 0) btnDisagree.classList.add("selected");
    const progress = ((currentIndex) / QUESTIONS.length) * 100;
    timelineFill.style.width = `${progress}%`;
    prevBtn.disabled = currentIndex === 0;
    nextBtn.innerHTML = currentIndex === QUESTIONS.length - 1
        ? `Finish<i class="fa-solid fa-check ms-1"></i>`
        : `Next<i class="fa-solid fa-arrow-right-long ms-1"></i>`;
    const questionCard = document.querySelector(".question-card");
    questionCard.classList.remove("animate__animated", "animate__fadeIn");
    void questionCard.offsetWidth;
    questionCard.classList.add("animate__animated", "animate__fadeIn");
    if (currentIndex === 24) showMilestone("One-Third Complete!", "You've answered 25 questions!");
    else if (currentIndex === 49) showMilestone("Two-Thirds Done!", "Just 24 more questions to go!");
}

function updateQuestionIndicators() {
    questionIndicator.innerHTML = "";
    for (let i = 0; i < QUESTIONS.length; i++) {
        const dot = document.createElement("div");
        dot.className = "question-dot";
        dot.title = `Question ${i + 1}`;
        if (i === currentIndex) dot.classList.add("active");
        else if (answers[i] !== null) dot.classList.add("answered");
        dot.addEventListener('click', () => {
            if (answers[i] !== null || i <= currentIndex) { currentIndex = i; renderQuestion(); }
        });
        questionIndicator.appendChild(dot);
    }
}

// ── ANSWER HANDLERS ───────────────────────────────────────────────────
btnAgree.addEventListener("click", () => {
    answers[currentIndex] = 1;
    try { perPersist(); } catch(_e){}
    btnAgree.classList.add("selected");
    btnDisagree.classList.remove("selected");
    updateQuestionIndicators();
    updateLiveScores();
    updateStreak();
    createAnswerParticles(true);
    setTimeout(() => goNext(), 500);
});

btnDisagree.addEventListener("click", () => {
    answers[currentIndex] = 0;
    try { perPersist(); } catch(_e){}
    btnDisagree.classList.add("selected");
    btnAgree.classList.remove("selected");
    updateQuestionIndicators();
    updateLiveScores();
    updateStreak();
    createAnswerParticles(false);
    setTimeout(() => goNext(), 500);
});

function createAnswerParticles(isAgree) {
    const color  = isAgree ? '#16a34a' : '#991b1b';
    const button = isAgree ? btnAgree : btnDisagree;
    const rect   = button.getBoundingClientRect();
    for (let i = 0; i < 10; i++) {
        const particle = document.createElement('div');
        particle.style.cssText = `position:fixed;left:${rect.left+rect.width/2}px;top:${rect.top+rect.height/2}px;width:8px;height:8px;background:${color};border-radius:50%;pointer-events:none;z-index:9999`;
        const angle    = (Math.PI * 2 * i) / 10;
        const velocity = 5 + Math.random() * 5;
        const lifetime = 1000;
        document.body.appendChild(particle);
        const startT = Date.now();
        (function animP() {
            const progress = (Date.now() - startT) / lifetime;
            if (progress >= 1) { particle.remove(); return; }
            const dist = velocity * progress * 50;
            particle.style.left    = (rect.left+rect.width/2  + Math.cos(angle)*dist) + 'px';
            particle.style.top     = (rect.top+rect.height/2  + Math.sin(angle)*dist) + 'px';
            particle.style.opacity = 1 - progress;
            requestAnimationFrame(animP);
        })();
    }
}

prevBtn.addEventListener("click", () => { if (currentIndex > 0) { currentIndex--; renderQuestion(); } });
nextBtn.addEventListener("click", () => { goNext(); });

function goNext() {
    if (answers[currentIndex] === null) {
        const notification = document.createElement("div");
        notification.className = "alert alert-warning alert-dismissible fade show position-fixed top-0 start-50 translate-middle-x mt-3";
        notification.style.zIndex = "1000";
        notification.innerHTML = `<i class="fa-solid fa-exclamation-triangle me-2"></i>Please choose Agree or Disagree before continuing.<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>`;
        document.body.appendChild(notification);
        setTimeout(() => notification.remove(), 3000);
        return;
    }
    if (currentIndex < QUESTIONS.length - 1) { currentIndex++; renderQuestion(); }
    else { finishAssessment(); }
}

// ── FINISH & RESULTS — all scoring via api/score.php ─────────────────
let isFinishing = false;
async function finishAssessment() {
    if (isFinishing) return;
    isFinishing = true;
    // Stop the periodic in-progress saver while we score; we will save a
    // COMPLETED snapshot (screen:'results') once scoring succeeds so a refresh
    // resumes to the results page rather than the test.
    perSuppress = true;

    if (answers.some(a => a === null)) {
        if (!confirm("You have unanswered questions. Do you still want to finish?")) {
            isFinishing = false;
            perSuppress = false;   // user cancelled — allow saving again
            return;
        }
    }

    stopTimer();
    const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
    finalTimeTextPartII.textContent = formatTime(elapsedSec);

    scoreIndicator.classList.add("hidden");
    streakCounter.classList.add("hidden");
    showLoadingScreen();

    // Build answers payload
    const answersPayload = {};
    for (let i = 1; i <= QUESTIONS.length; i++) {
        answersPayload[`q${i}`] = answers[i - 1] !== null ? answers[i - 1] : 0;
    }

    // Send to api/score.php
    let scoreData;
    try {
        const response = await fetch('api/score.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                token:   API_TOKEN,
                answers: answersPayload,
                company: companySelect.value,
                role:    roleSelect.value
            })
        });
        scoreData = await response.json();

        if (scoreData.status !== 'success') {
            console.error('Scoring error from server:', scoreData.message);
            showToast('Error calculating scores. Please try again.', 'error');
            loadingScreen.classList.add("hidden");
            isFinishing = false;
            perSuppress = false;   // let the user retry
            return;
        }
    } catch (err) {
        console.error('Failed to contact api/score.php:', err);
        showToast('Network error. Please check your connection.', 'error');
        loadingScreen.classList.add("hidden");
        isFinishing = false;
        perSuppress = false;   // let the user retry
        return;
    }

    const totals      = scoreData.totals;
    const percentages = scoreData.percentages;
    window.__lastTotals = totals; window.__lastPct = percentages;
    window.__lastScoreData = scoreData;   // kept so Part II can be re-saved on back-nav
    // Save a COMPLETED snapshot (screen:'results') so a hard refresh on the
    // results page offers resume, and resuming restores the results page
    // (no re-score, no re-download).
    try {
      perSuppress = false;
      localStorage.setItem(PER_STORAGE_KEY, JSON.stringify({
        v: 1, screen: 'results',
        scoreData: scoreData,
        answers: answers,
        user: { name: globalUserName, phone: globalUserPhone, email: globalUserEmail,
                company: globalUserCompany, designation: globalUserDesignation, address: globalUserAddress },
        fields: {
          u_name:(document.getElementById('u_name')||{}).value||'',
          u_phone:(document.getElementById('u_phone')||{}).value||'',
          u_email:(document.getElementById('u_email')||{}).value||'',
          u_company:(document.getElementById('u_company')||{}).value||'',
          u_designation:(document.getElementById('u_designation')||{}).value||'',
          u_address:(document.getElementById('u_address')||{}).value||''
        },
        savedAt: Date.now()
      }));
    } catch (e) {}

    setTimeout(() => {
        renderResultsFromData(scoreData, { downloadPdf: true });
    }, 2000);
}

// Render the Part II / III results from score data. Used both on Finish
// (downloadPdf:true) and on resuming a COMPLETED session (downloadPdf:false,
// so the PDF is NOT auto-downloaded a second time).
function renderResultsFromData(scoreData, opts) {
    opts = opts || {};
    const totals      = scoreData.totals;
    const percentages = scoreData.percentages;
    window.__lastTotals = totals; window.__lastPct = percentages;
    const interp      = scoreData.interpretation;
    const companyEval = scoreData.companyEval;
    const roleEval    = scoreData.roleEval;
    const solutions   = scoreData.solutions;

    {
        screenTest.classList.add("hidden");
        screenIntro.classList.add("hidden");
        screenUserForm.classList.add("hidden");
        scoreIndicator.classList.add("hidden");
        streakCounter.classList.add("hidden");
        loadingScreen.classList.add("hidden");
        screenResultPartII.classList.remove("hidden");
        screenResultPartII.classList.add("fade-in");
        screenResultPartIII.classList.add("hidden");
        perCurrentScreen = 'results';

        // User details
        document.getElementById('reportUserDetails').innerHTML = `
          <div class="detail-item"><div class="detail-label">Name:</div><div class="detail-value">${esc(globalUserName)}</div></div>
          <div class="detail-item"><div class="detail-label">Email:</div><div class="detail-value">${esc(globalUserEmail)}</div></div>
          <div class="detail-item"><div class="detail-label">Phone:</div><div class="detail-value">${esc(globalUserPhone)}</div></div>
          <div class="detail-item"><div class="detail-label">Company:</div><div class="detail-value">${esc(globalUserCompany)}</div></div>
          <div class="detail-item"><div class="detail-label">Designation:</div><div class="detail-value">${esc(globalUserDesignation)}</div></div>
          <div class="detail-item"><div class="detail-label">Address:</div><div class="detail-value">${esc(globalUserAddress)}</div></div>
          <div class="detail-item"><div class="detail-label">Generated:</div><div class="detail-value">${esc(new Date().toLocaleString('en-IN',{day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}))}</div></div>
        `;

        // Part II Table
        const tbodyII = tablePartII.querySelector('tbody');
        tbodyII.innerHTML = '';
        const MAX_ROWS = 30;
        for (let i = 0; i < MAX_ROWS; i++) {
            const tr = document.createElement('tr');
            const getCellContent = (id) => {
                if (id === undefined) return "";
                const ans    = answers[id - 1];
                const idSpan = `<span class="q-id-badge">Q${id}</span>`;
                const ansSpan = ans === 1 ? `<span class="ans-yes">Agree</span>`
                              : ans === 0 ? `<span class="ans-no">Disagree</span>`
                              : `<span class="ans-empty">-</span>`;
                return `${idSpan}<br>${ansSpan}`;
            };
            ['A','B','C'].forEach(cat => {
                const td = document.createElement('td');
                td.innerHTML = getCellContent(PART_II_MAP[cat][i]);
                tr.appendChild(td);
            });
            tbodyII.appendChild(tr);
        }
        const trTotal = document.createElement('tr');
        trTotal.className = 'total-row';
        trTotal.innerHTML = `<td>Total A: ${totals.A}</td><td>Total B: ${totals.B}</td><td>Total C: ${totals.C}</td>`;
        tbodyII.appendChild(trTotal);

        // Part III Table
        typologyBody.innerHTML = '';
        const PERCENTAGE_STEPS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5, 0];

        function findClosestStep(value, steps) {
            return steps.reduce((prev, curr) => Math.abs(curr - value) < Math.abs(prev - value) ? curr : prev);
        }

        const closestA = findClosestStep(percentages.A, PERCENTAGE_STEPS);
        const closestB = findClosestStep(percentages.B, PERCENTAGE_STEPS);
        const closestC = findClosestStep(percentages.C, PERCENTAGE_STEPS);

        PERCENTAGE_STEPS.forEach(pct => {
            if (pct === 70) {
                const sepRow = document.createElement('tr');
                sepRow.className = 'separator-row';
                sepRow.innerHTML = `<td colspan="5">&nbsp;</td>`;
                typologyBody.appendChild(sepRow);
            }
            const tr = document.createElement('tr');
            const tdLeft = document.createElement('td');
            tdLeft.className = 'scale-col';
            tdLeft.textContent = pct;
            tr.appendChild(tdLeft);

            ['A','B','C'].forEach((cat, idx) => {
                const td      = document.createElement('td');
                const closest = [closestA, closestB, closestC][idx];
                if (pct === closest) {
                    td.textContent = totals[cat];
                    td.classList.add('user-score-cell');
                }
                tr.appendChild(td);
            });

            const tdRight = document.createElement('td');
            tdRight.className = 'scale-col';
            tdRight.textContent = pct;
            tr.appendChild(tdRight);
            typologyBody.appendChild(tr);
        });

        // Text sections from server
        dynamicExplanation.innerHTML = interp.dynamicExplanation;
        interpretationText.innerHTML = interp.text;

        companyEvalText.innerHTML = companyEval.summary;
        companyImprovementList.innerHTML = '';
        (companyEval.improvements.length ? companyEval.improvements : ["No specific improvement areas flagged by this company profile."])
            .forEach(item => {
                const li = document.createElement("li");
                li.innerHTML = item;
                companyImprovementList.appendChild(li);
            });

        roleFitSummary.innerHTML = roleEval.summary;
        roleFitSuggestions.innerHTML = '';
        (roleEval.suggestions.length ? roleEval.suggestions : ["No specific changes suggested for this role profile."])
            .forEach(item => {
                const li = document.createElement("li");
                li.innerHTML = item;
                roleFitSuggestions.appendChild(li);
            });

        solutionsContainer.innerHTML = '';
        solutions.forEach((sol, index) => {
            const div = document.createElement("div");
            div.className = "solution-card animate__animated animate__fadeInUp";
            div.style.animationDelay = `${index * 0.1}s`;
            div.innerHTML = `
                <h6><i class="fa-solid fa-lightbulb me-2"></i>${sol.title}</h6>
                <small class="d-block mb-2">${sol.tag}</small>
                <ul class="mb-0 small">${sol.body.map(b => `<li>${b}</li>`).join("")}</ul>
            `;
            solutionsContainer.appendChild(div);
        });

        // Only auto-download the PDF on the original Finish — never when resuming
        // an already-completed session (that would re-download a duplicate).
        if (opts.downloadPdf) {
            createConfetti();
            setTimeout(() => {
                generatePDFReport();
                showToast("Results generated! Downloading your report...", 'success');
            }, 1000);
        }
    }
}

// ── PDF GENERATION ────────────────────────────────────────────────────
let isPDFGenerating = false;
async function generatePDFReport() {
    if (isPDFGenerating) return;
    // Hard guard: never auto-generate a PDF while restoring a completed
    // session from a saved snapshot — that would be a duplicate download.
    if (window.__resumingCompleted) return;
    isPDFGenerating = true;

    const cleanName      = globalUserName.replace(/[^a-zA-Z0-9]/g, "_");
    const today          = new Date().toISOString().split('T')[0];
    const customFilename = `Personality_Assessment_${cleanName}_${today}.pdf`;

    const { jsPDF } = window.jspdf;
    const doc          = new jsPDF('p', 'mm', 'a4');
    const pageWidth    = doc.internal.pageSize.getWidth();
    const margin       = 10;
    const printableWidth = pageWidth - (margin * 2);

    const captureAndAdd = async (element, isFirstPage) => {
        return html2canvas(element, {
            scale: 3, useCORS: true, backgroundColor: "#ffffff",
            windowWidth: 1280, logging: false, windowHeight: element.scrollHeight + 500
        }).then(canvas => {
            const imgData   = canvas.toDataURL('image/jpeg', 1.0);
            const imgProps  = doc.getImageProperties(imgData);
            const imgHeight = (imgProps.height * printableWidth) / imgProps.width;
            if (!isFirstPage) doc.addPage();
            doc.addImage(imgData, 'JPEG', margin, margin, printableWidth, imgHeight);
        });
    };

    try {
        const page1Container = document.createElement('div');
        page1Container.style.cssText = "position:absolute;top:-9999px;left:-9999px;width:1000px;background:#fff;padding:10px;";
        const page2Container = document.createElement('div');
        page2Container.style.cssText = "position:absolute;top:-9999px;left:-9999px;width:1000px;background:#fff;padding:10px;";
        document.body.appendChild(page1Container);
        document.body.appendChild(page2Container);

        const source   = document.getElementById('contentToPrint');
        const children = Array.from(source.children);
        let foundSplit = false;

        children.forEach(child => {
            const isPage2Start = child.querySelector && child.querySelector('#interpretationText');
            if (isPage2Start) foundSplit = true;
            if (!foundSplit) page1Container.appendChild(child.cloneNode(true));
            else             page2Container.appendChild(child.cloneNode(true));
        });

        Array.from(page2Container.querySelectorAll('.animate__animated')).forEach(el => {
            el.classList.remove('animate__animated', 'animate__fadeInUp');
        });

        await captureAndAdd(page1Container, true);
        await captureAndAdd(page2Container, false);

        doc.save(customFilename);

        // Upload to server as multipart (token-gated; replaces base64 JSON).
        const pdfBlob = doc.output('blob');
        const meta = {
            name: globalUserName, phone: globalUserPhone, email: globalUserEmail,
            company: globalUserCompany, designation: globalUserDesignation, address: globalUserAddress,
            totals: window.__lastTotals || null, percentages: window.__lastPct || null,
            companyKey: companySelect.value, roleKey: roleSelect.value,
            submitted_at: new Date().toISOString()
        };
        const fd = new FormData();
        fd.append('token', API_TOKEN);
        fd.append('pdf', pdfBlob, customFilename);
        fd.append('meta', JSON.stringify(meta));
        const ctrl = new AbortController();
        const upTimeout = setTimeout(() => ctrl.abort(), 60000);
        fetch('api/save_pdf.php', { method: 'POST', credentials: 'same-origin', body: fd, signal: ctrl.signal })
        .then(r => {
            clearTimeout(upTimeout);
            if (!r.ok) return r.json().catch(() => ({})).then(e => { throw new Error(e.error || ('Upload returned ' + r.status)); });
            return r.json();
        })
        .then(() => showSubmitStatus("Your report has been downloaded and saved to our server.", 'success'))
        .catch((e) => showSubmitStatus("Your report was downloaded to your device, but the server copy could not be saved: " + (e.message || 'network error') + ". Please click Retry.", 'error', { retry: true }))
        .finally(() => {
            isPDFGenerating = false;
            if (page1Container.parentNode) document.body.removeChild(page1Container);
            if (page2Container.parentNode) document.body.removeChild(page2Container);
        });

    } catch (err) {
        console.error(err);
        isPDFGenerating = false;
        showToast("Error generating PDF. Please try again.", 'error');
    }
}

// ── TOAST ─────────────────────────────────────────────────────────────
function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast     = document.createElement('div');
    toast.className = `toast ${type}`;
    const iconClass = type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation';
    toast.innerHTML = `<i class="fa-regular ${iconClass} toast-icon"></i><span class="toast-message">${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity   = '0';
        toast.style.transform = 'translateY(20px)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ── FLOW CONTROL ──────────────────────────────────────────────────────
var perCurrentScreen = 'intro';   // intro | userForm | test
function showUserFormScreen() {
    screenIntro.classList.add("hidden");
    screenUserForm.classList.remove("hidden");
    screenUserForm.classList.add("fade-in");
    perCurrentScreen = 'userForm';
}
startBtn.addEventListener("click", () => {
    showUserFormScreen();
    try { saveFormDraft(); } catch(_e) {}
    window.scrollTo({top:0,behavior:"smooth"});
});

userDetailsForm.addEventListener("submit", function(e) {
    e.preventDefault();
    const phoneInput = document.getElementById('u_phone');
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

    globalUserName        = name;
    globalUserPhone       = '+91 ' + phoneValue;
    globalUserEmail       = email;
    globalUserCompany     = company;
    globalUserDesignation = desig;
    globalUserAddress     = address;

    currentIndex = 0;
    answers = new Array(QUESTIONS.length).fill(null);
    timerText.textContent = "00:00";
    streak = 0;
    lastAnswerTime = null;
    highestAnsweredIndex = -1;
    isFirstAnswer = true;
    isFinishing   = false;

    screenUserForm.classList.add("hidden");
    screenTest.classList.remove("hidden");
    screenTest.classList.add("fade-in");
    perCurrentScreen = 'test';
    try { clearFormDraft(); } catch(_e) {}

    scoreIndicator.classList.remove("hidden");
    streakCounter.classList.remove("hidden");
    document.getElementById('streakText').textContent = '0 Streak';

    updateQuestionIndicators();
    updateLiveScores();
    startTimer();
    renderQuestion();
    try { perPersist(); } catch(_e){}
    window.scrollTo({top:0,behavior:"smooth"});
});

document.getElementById('u_phone').addEventListener('input', function() {
    phoneError.style.display = 'none';
});

document.getElementById("nextToPartIIIBtn").addEventListener("click", () => {
    // Reaching the final page (with Retake) means the user is done reviewing
    // results. Clear the saved session so a hard refresh here returns to the
    // intro page, NOT the resume card.
    try { perClearSession(); } catch(_e){}
    try { clearFormDraft(); } catch(_e){}
    perCurrentScreen = 'intro';
    screenResultPartII.classList.add("hidden");
    screenResultPartIII.classList.remove("hidden");
    screenResultPartIII.classList.add("fade-in");
    window.scrollTo({top:0,behavior:"smooth"});
});

document.getElementById("backToPartIIBtn").addEventListener("click", () => {
    // Returning to Part II — re-save the completed snapshot so a refresh here
    // resumes to the results page again (the final Part III page cleared it).
    try {
      if (window.__lastScoreData) {
        localStorage.setItem(PER_STORAGE_KEY, JSON.stringify({
          v: 1, screen: 'results',
          scoreData: window.__lastScoreData,
          answers: answers,
          user: { name: globalUserName, phone: globalUserPhone, email: globalUserEmail,
                  company: globalUserCompany, designation: globalUserDesignation, address: globalUserAddress },
          fields: {
            u_name:(document.getElementById('u_name')||{}).value||'',
            u_phone:(document.getElementById('u_phone')||{}).value||'',
            u_email:(document.getElementById('u_email')||{}).value||'',
            u_company:(document.getElementById('u_company')||{}).value||'',
            u_designation:(document.getElementById('u_designation')||{}).value||'',
            u_address:(document.getElementById('u_address')||{}).value||''
          },
          savedAt: Date.now()
        }));
        perCurrentScreen = 'results';
      }
    } catch (e) {}
    screenResultPartIII.classList.add("hidden");
    screenResultPartII.classList.remove("hidden");
    screenResultPartII.classList.add("fade-in");
    window.scrollTo({top:0,behavior:"smooth"});
});

retakeBtn.addEventListener("click", () => {
    try { perClearSession(); } catch(_e){}
    try { clearFormDraft(); } catch(_e){}
    // Clear the user-detail inputs AND the in-memory global user vars so the
    // user-details page appears truly empty on the next Start, not pre-filled
    // with the previous run's name/phone/email/company/role/address.
    ['u_name','u_phone','u_email','u_company','u_designation','u_address'].forEach(function(id){
        var el = document.getElementById(id); if (el) el.value = '';
    });
    var _consent = document.getElementById('u_consent'); if (_consent) _consent.checked = false;
    globalUserName = ''; globalUserPhone = ''; globalUserEmail = '';
    globalUserCompany = ''; globalUserDesignation = ''; globalUserAddress = '';
    perCurrentScreen = 'intro';
    screenResultPartIII.classList.add("hidden");
    screenResultPartII.classList.add("hidden");
    screenIntro.classList.remove("hidden");
    screenIntro.classList.add("fade-in");
    window.scrollTo({top:0,behavior:"smooth"});
});

// ── INIT ──────────────────────────────────────────────────────────────
// Decide the correct screen SYNCHRONOUSLY before the async question load so
// the intro never flashes on a hard refresh / privacy return. This only
// shows/hides screens; the heavier answer restore happens after questions load.
var __perResumeSnap = null;   // set by perPrePaint, consumed by perMaybeResume
function perPrePaint() {
  // 1) In-progress test snapshot → reveal user-form + resume card immediately.
  try {
    var raw = localStorage.getItem(PER_STORAGE_KEY);
    if (raw) {
      var snap = JSON.parse(raw);
      var nav = perGetNavType();
      // Completed (results) snapshots stay resumable for 2 hours; in-progress
      // tests use the 30-minute bound.
      var maxAge = (snap && snap.screen === 'results') ? 2*60*60*1000 : 30*60*1000;
      var fresh = snap && snap.v === 1 && (nav === 'reload' || nav === 'back_forward')
                  && (Date.now() - (snap.savedAt || 0) <= maxAge)
                  && snap.user && snap.user.name;
      if (fresh) {
        __perResumeSnap = snap;
        showUserFormScreen();                 // hides intro, shows details page
        var card = document.getElementById('resumeCard');
        if (card) {
          card.style.display = '';
          var rb = document.getElementById('resumeBtn'), db = document.getElementById('discardBtn');
          if (rb) rb.addEventListener('click', function () {
            if (__perResumeSnap) perDoResume(__perResumeSnap);
            card.style.display = 'none';
          });
          if (db) db.addEventListener('click', function () {
            perClearSession(); __perResumeSnap = null; card.style.display = 'none';
          });
        }
        return;
      }
      // stale/invalid snapshot → clear it
      if (!snap || snap.v !== 1 || (nav !== 'reload' && nav !== 'back_forward')) perClearSession();
    }
  } catch (e) {}
  // 2) No resume; if a form draft says the user was on the details page,
  //    reveal it now (prevents intro flash on privacy return too).
  try {
    var raw2 = localStorage.getItem(FORM_DRAFT_KEY);
    if (raw2) {
      var d = JSON.parse(raw2);
      if (d && d.v === 1 && d.screen === 'userForm'
          && Date.now() - (d.savedAt || 0) <= 2*60*60*1000) {
        showUserFormScreen();
      }
    }
  } catch (e) {}
}
perPrePaint();   // run BEFORE loadQuestions so the right screen paints first

loadQuestions().then(function(){ try { perMaybeResume(); } catch(_e){} });

/* =====================================================================
   ADDED: validation summary, form draft, honest submit-status, and
   CSP-safe wiring (replaces inline oninput + onclick="animateCard").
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
  if (!el) { showToast(msg, kind === 'success' ? 'success' : 'error'); return; }
  el.className = 'submit-status' + (kind === 'success' ? ' success' : '');
  el.textContent = '';
  String(msg).split('\n').forEach(function (line, i) {
    if (i > 0) el.appendChild(document.createElement('br'));
    el.appendChild(document.createTextNode(line));
  });
  if (opts.retry) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn-inline'; b.textContent = 'Retry upload';
    b.addEventListener('click', function () { window.__resumingCompleted = false; isPDFGenerating = false; generatePDFReport(); });
    el.appendChild(document.createElement('br')); el.appendChild(b);
  }
  el.style.display = 'block';
}

// ── Form draft (survives same-tab privacy navigation) ────────────────────
function _pgv(id) { var el = document.getElementById(id); return el ? el.value : ''; }
function saveFormDraft() {
  try {
    localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify({
      v: 1, screen: perCurrentScreen,
      u_name:_pgv('u_name'), u_phone:_pgv('u_phone'), u_email:_pgv('u_email'),
      u_company:_pgv('u_company'), u_designation:_pgv('u_designation'), u_address:_pgv('u_address'),
      savedAt: Date.now()
    }));
  } catch (e) {}
}
function restoreFormDraft() {
  try {
    var raw = localStorage.getItem(FORM_DRAFT_KEY);
    if (!raw) return false;
    var d = JSON.parse(raw);
    if (!d || d.v !== 1) return false;
    if (Date.now() - (d.savedAt || 0) > 2*60*60*1000) { localStorage.removeItem(FORM_DRAFT_KEY); return false; }
    ['u_name','u_phone','u_email','u_company','u_designation','u_address'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && typeof d[id] === 'string' && d[id] !== '') el.value = d[id];
    });
    // If the user had advanced to the details page (e.g. before opening the
    // privacy notice), return them there instead of the intro page.
    if (d.screen === 'userForm') { showUserFormScreen(); return true; }
    return false;
  } catch (e) { return false; }
}
function clearFormDraft() { try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {} }

// ── CSP-safe wiring ──────────────────────────────────────────────────────
(function wireUp() {
  restoreFormDraft();

  // Privacy notice opens in the SAME tab; snapshot the form first so the
  // fields are restored when the user clicks 'Back to the assessment'.
  var _pl = document.getElementById('privacyLink');
  if (_pl) _pl.addEventListener('click', function(){ try { saveFormDraft(); } catch(_e) {} });

  // Phone: digits-only + clear error (replaces inline oninput)
  var phone = document.getElementById('u_phone');
  if (phone) {
    phone.addEventListener('input', function () {
      var cleaned = phone.value.replace(/[^0-9]/g, '').slice(0, 10);
      if (cleaned !== phone.value) phone.value = cleaned;
      if (typeof phoneError !== 'undefined' && phoneError) phoneError.style.display = 'none';
      clearInvalid('u_phone');
      var pw = document.getElementById('phone-wrap'); if (pw) pw.classList.remove('input-invalid');
      saveFormDraft();
    });
  }
  // Other fields: clear-invalid + trim on blur + draft autosave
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

  // Personality cards: pulse on click (replaces inline onclick="animateCard(this)")
  document.querySelectorAll('[data-animate-card]').forEach(function (card) {
    card.addEventListener('click', function () { animateCard(card); });
  });
})();

/* ===== ADDED: in-progress persistence + navigation-gated resume =====
   Personality uses a count-UP elapsed timer (no hard cutoff). We cap the
   resume window at 30 minutes of inactivity as a safety bound. */
var perSuppress = false;
function perElapsed(){ return startTime ? Math.floor((Date.now() - startTime)/1000) : 0; }
function perPersist() {
  if (perSuppress) return;
  if (!screenTest || screenTest.classList.contains('hidden')) return;
  try {
    localStorage.setItem(PER_STORAGE_KEY, JSON.stringify({
      v: 1, currentIndex: currentIndex, answers: answers, elapsed: perElapsed(),
      startTime: startTime,
      company: (companySelect ? companySelect.value : 'default'),
      role: (roleSelect ? roleSelect.value : 'none'),
      user: { name: globalUserName, phone: globalUserPhone, email: globalUserEmail,
              company: globalUserCompany, designation: globalUserDesignation, address: globalUserAddress },
      fields: {
        u_name:(document.getElementById('u_name')||{}).value||'',
        u_phone:(document.getElementById('u_phone')||{}).value||'',
        u_email:(document.getElementById('u_email')||{}).value||'',
        u_company:(document.getElementById('u_company')||{}).value||'',
        u_designation:(document.getElementById('u_designation')||{}).value||'',
        u_address:(document.getElementById('u_address')||{}).value||''
      },
      savedAt: Date.now()
    }));
  } catch (e) {}
}
function perClearSession() { try { localStorage.removeItem(PER_STORAGE_KEY); } catch (e) {} }
function perGetNavType() {
  try { var en = performance.getEntriesByType('navigation'); if (en && en.length) return en[0].type; } catch (e) {}
  try { var t = (performance.navigation || {}).type; if (t === 1) return 'reload'; if (t === 2) return 'back_forward'; } catch (e) {}
  return 'navigate';
}
function perMaybeResume() {
  // Screen selection + card wiring already happened synchronously in
  // perPrePaint() (so the intro never flashes). Nothing to do here for the
  // normal case. Only handle the rare case where the resume card element is
  // absent from the DOM: then auto-resume directly once questions are loaded.
  if (__perResumeSnap && !document.getElementById('resumeCard')) {
    perDoResume(__perResumeSnap);
  }
}
function perDoResume(snap) {
  var u = snap.user || {}, f = snap.fields || {};
  globalUserName=u.name||''; globalUserPhone=u.phone||''; globalUserEmail=u.email||'';
  globalUserCompany=u.company||''; globalUserDesignation=u.designation||''; globalUserAddress=u.address||'';
  var setV = function (id, v) { var el = document.getElementById(id); if (el && typeof v === 'string') el.value = v; };
  setV('u_name', f.u_name); setV('u_phone', f.u_phone); setV('u_email', f.u_email);
  setV('u_company', f.u_company); setV('u_designation', f.u_designation); setV('u_address', f.u_address);
  var cc = document.getElementById('u_consent'); if (cc) cc.checked = true;
  if (companySelect && snap.company) companySelect.value = snap.company;
  if (roleSelect && snap.role) roleSelect.value = snap.role;
  if (Array.isArray(snap.answers)) answers = snap.answers.slice(0, QUESTIONS.length);
  while (answers.length < QUESTIONS.length) answers.push(null);

  // COMPLETED session → restore the results page directly from saved score
  // data. No re-scoring, and NO PDF auto-download (downloadPdf:false). Also
  // set a flag so even if any future code path tried to trigger a PDF here,
  // it would be blocked (belt-and-suspenders against duplicate downloads).
  if (snap.screen === 'results' && snap.scoreData) {
    isFinishing = true;   // assessment is already complete
    window.__resumingCompleted = true;
    renderResultsFromData(snap.scoreData, { downloadPdf: false });
    return;
  }

  currentIndex = (typeof snap.currentIndex === 'number' && snap.currentIndex >= 0 && snap.currentIndex < QUESTIONS.length) ? snap.currentIndex : 0;
  screenIntro.classList.add('hidden'); screenUserForm.classList.add('hidden');
  screenTest.classList.remove('hidden');
  perCurrentScreen = 'test';
  scoreIndicator.classList.remove('hidden'); streakCounter.classList.remove('hidden');
  // Prefer the absolute start anchor so the elapsed timer reflects real
  // wall-clock time since the test began (a refresh / time on the resume card
  // does not pause it). Fall back to saved elapsed for older snapshots.
  if (typeof snap.startTime === 'number') {
    startTime = snap.startTime;
  } else {
    var elapsed = (typeof snap.elapsed === 'number' && snap.elapsed >= 0) ? snap.elapsed : 0;
    startTime = Date.now() - elapsed * 1000;
  }
  if (timerInterval) clearInterval(timerInterval);
  perTimeExpired = false;
  // If the 12-minute limit already passed while away, lock with no score.
  if (Math.floor((Date.now() - startTime)/1000) >= PER_LIMIT_SECS) {
    updateQuestionIndicators(); updateLiveScores(); renderQuestion();
    handleTimeUp();
    return;
  }
  timerInterval = setInterval(function () {
    var elapsedSec = Math.floor((Date.now() - startTime)/1000);
    if (elapsedSec >= PER_LIMIT_SECS) { timerText.textContent = formatTime(PER_LIMIT_SECS); handleTimeUp(); return; }
    timerText.textContent = formatTime(elapsedSec);
  }, 1000);
  timerText.textContent = formatTime(Math.floor((Date.now() - startTime)/1000));
  updateQuestionIndicators(); updateLiveScores(); renderQuestion();
  window.scrollTo({ top:0, behavior:'smooth' });
}
setInterval(function () { if (screenTest && !screenTest.classList.contains('hidden') && !perSuppress) perPersist(); }, 5000);
window.addEventListener('beforeunload', function () { try { perPersist(); } catch (e) {} });
