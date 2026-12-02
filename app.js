// App State (Daten werden pro angemeldetem Nutzer gespeichert, siehe auth.js)
let allQuestions = [];
let currentQuestions = [];
let currentIndex = 0;
let errorLog = JSON.parse(localStorage.getItem(FSAuth.key('fahrschule_errors'))) || [];
let examHistory = JSON.parse(localStorage.getItem(FSAuth.key('fahrschule_exam_history'))) || [];
let favoriteIds = JSON.parse(localStorage.getItem(FSAuth.key('fahrschule_favorites')) || '[]');
let learnedIds = JSON.parse(localStorage.getItem(FSAuth.key('fahrschule_learned')) || '[]');
// Lernkartei (Leitner): Box 0 = neu, 1–5 = Boxen. Gespeichert als Liste [id, box] (synchronisierbar)
let questionBoxes = new Map(JSON.parse(localStorage.getItem(FSAuth.key('fahrschule_boxes')) || '[]'));
const BOX_COUNT = 5;
// Anhänger-Fragen (E/BE) vorübergehend ausgeblendet; per Schalter im Lernbereich einblendbar
const TRAILER_SETTING_KEY = 'fahrschule_show_trailer';
let showTrailerQuestions = localStorage.getItem(TRAILER_SETTING_KEY) === '1';
let databaseQuestions = [];
let learnView = 'topics'; // 'topics' | 'boxes'
let currentMode = null; // 'learn', 'exam', 'errors', 'exam_review'
let examMistakePoints = 0;
let timerInterval = null;
let examTimeLeft = 30 * 60; // 30 Minuten
let sessionAnswers = []; // Speichert Zustand jeder Frage: { selected: [], evaluated: false, isCorrect: false }
let lastFinishedExam = null;
// Prüfungssimulation nach Modulen (GW, B): [{ name, start, end }] als Indexbereiche in currentQuestions
const EXAM_MODULES = ['GW', 'B'];
const EXAM_QUESTIONS_PER_MODULE = 40;
const EXAM_PASS_RATIO = 0.8;
let examModules = [];
let examTimeSpent = 0;

// Kategorie-Zuordnung aus den Themen-IDs (CTOnline BMVIT)
const categoryMap = {
    '162739226': 'BE - Vorschriften',
    '162739227': 'BE - Fahrzeugtechnik',
    '162739228': 'BE - Ankuppeln, Abkuppeln',
    '162739229': 'BE - Gefahrenlehre, Gefahrenvermeidung',
    '162739230': 'E - Vorschriften',
    '162739231': 'E - Bremsanlagen',
    '162739232': 'E - Ladetätigkeiten, Ladungssicherung',
    '162739233': 'E - Ankuppeln, Abkuppeln',
    '162739234': 'E - Gefahrenlehre, Gefahrenvermeidung'
};

// Reihenfolge der Abschnitte für die Anzeige: zuerst Grundwissen + Klasse B (SteigEin), dann Anhänger
const categoryOrder = [
    'GW - Allgemeines',
    'GW - Verkehrszeichen',
    'GW - Fahrordnung',
    'GW - Kreuzungen',
    'GW - Eisenbahnkreuzungen',
    'GW - Abstellen',
    'GW - Fahrgeschwindigkeit',
    'GW - Fahren unter schwierigen Bedingungen',
    'GW - Hintereinanderfahren',
    'GW - Überholen',
    'GW - Vorbeifahren',
    'GW - Verkehrsunfall',
    'GW - Fahrtüchtigkeit und Alkohol',
    'GW - Verantwortung des Lenkers',
    'B - Verantwortung des Lenkers',
    'B - Fahrregeln',
    'B - Fahrzeugkunde',
    'B - Fahrdynamische Grundlagen',
    'BE - Gefahrenlehre, Gefahrenvermeidung',
    'E - Vorschriften',
    'E - Bremsanlagen',
    'E - Ladetätigkeiten, Ladungssicherung',
    'E - Ankuppeln, Abkuppeln',
    'E - Gefahrenlehre, Gefahrenvermeidung',
    'BE - Vorschriften',
    'BE - Fahrzeugtechnik',
    'BE - Ankuppeln, Abkuppeln'
];

// DOM Elements
const screens = {
    home: document.getElementById('screen-home'),
    categories: document.getElementById('screen-categories'),
    question: document.getElementById('screen-question'),
    result: document.getElementById('screen-result'),
    results: document.getElementById('screen-results')
};

const qProgress = document.getElementById('question-progress');
const qCategory = document.getElementById('question-category');
const qPoints = document.getElementById('question-points');
const qText = document.getElementById('question-text');
const imageContainer = document.getElementById('question-image-container');
const optionsContainer = document.getElementById('options-container');
const btnPrev = document.getElementById('btn-prev');
const btnCheck = document.getElementById('btn-check');
const btnNext = document.getElementById('btn-next');
const feedbackContainer = document.getElementById('feedback-container');
const feedbackMessage = document.getElementById('feedback-message');
const feedbackIcon = document.getElementById('feedback-icon');
const examTimerContainer = document.getElementById('exam-timer-container');
const examTimer = document.getElementById('exam-timer');
const quickErrorBadge = document.getElementById('quick-error-badge');
const quickErrorCount = document.getElementById('quick-error-count');

// Icons
const iconCheck = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>`;
const iconX = `<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>`;

// Fragen werden 1:1 aus questions.js (Original-Export) geladen und geparst
async function fetchAndParseQuestions() {
    // Private SteigEin-Fragen (Grundwissen + Klasse B), nur vorhanden, wenn steigein/ lokal existiert
    const steigein = Array.isArray(window.STEIGEIN_QUESTIONS) ? window.STEIGEIN_QUESTIONS : [];
    const valid = q => q.question && q.options && q.correctAnswers;
    try {
        if (Array.isArray(window.QUESTIONS_DATABASE) && window.QUESTIONS_DATABASE.length) {
            return steigein.concat(window.QUESTIONS_DATABASE).filter(valid);
        }
        const res = await fetch('questions.json');
        if (!res.ok) throw new Error('HTTP Fehler beim Laden der questions.json');
        const questions = await res.json();
        return steigein.concat(Array.isArray(questions) ? questions : []).filter(valid);
    } catch (e) {
        console.error('Fehler beim Laden der Fragen:', e);
        return steigein.filter(valid);
    }
}

function isTrailerQuestion(q) {
    return /^(BE|E) - /.test(q.category || '');
}

// Sichtbare Fragen je nach Schalter für Anhänger-Fragen
function applyQuestionFilter() {
    // Ohne private SteigEin-Daten (z. B. veröffentlichte Seite) gäbe es sonst keine Fragen: dann immer alle zeigen
    const hasSteigein = databaseQuestions.some(q => q.source === 'steigein');
    allQuestions = databaseQuestions.filter(q => !hasSteigein || showTrailerQuestions || !isTrailerQuestion(q));
    questionById = new Map(allQuestions.map(q => [String(q.id), q]));
    membersByRoot = new Map();
    allQuestions.forEach(q => {
        const root = rootOf(q);
        if (!membersByRoot.has(root)) membersByRoot.set(root, []);
        membersByRoot.get(root).push(q);
    });
    const toggle = document.getElementById('toggle-trailer-questions');
    if (toggle) toggle.closest('label').classList.toggle('hidden', !hasSteigein);
}

// ---------- Haupt- und Nebenfragen ----------
// Eine Nebenfrage verweist mit "parent" auf ihre Hauptfrage. Wie in SteigEin zählt ein Paar als eine Frage
// (Lernkartei, Statistik); richtig ist das Paar nur, wenn Haupt- und Nebenfrage richtig sind.
let questionById = new Map();
let membersByRoot = new Map();

function rootOf(q) {
    let current = q;
    for (let i = 0; i < 5 && current.parent && questionById.has(String(current.parent)); i++) {
        current = questionById.get(String(current.parent));
    }
    return current;
}

function rootQuestions(questions = allQuestions) {
    return questions.filter(q => rootOf(q) === q);
}

function groupMembers(root) {
    return membersByRoot.get(root) || [root];
}

// Modul einer Frage (Grundwissen oder Klasse B), wie in der SteigEin-App
function getModule(q) {
    const match = /^(GW|B) - /.exec(q.category || '');
    return match ? match[1] : null;
}

// Schwierigkeit aus den Punkten: 1 = leicht, 2–3 = mittel, 5 = schwer
function getDifficulty(q) {
    const points = Number(q.points) || 0;
    return points >= 5 ? 'schwer' : points >= 2 ? 'mittel' : 'leicht';
}

// ---------- Lernkartei (Leitner-Boxen) ----------
// Wie im Original liegen alle Fragen am Anfang in Box 1.
function getBox(id) {
    return questionBoxes.get(String(id)) || 1;
}

// Fortschritt wie SteigEin: Box 1 = 0 %, Box 5 = 100 %
function getBoxProgress(questions) {
    if (!questions.length) return 0;
    const sum = questions.reduce((total, q) => total + (getBox(q.id) - 1), 0);
    return Math.round(sum / (questions.length * (BOX_COUNT - 1)) * 100);
}

const BOX_FILTER_KEY = 'fahrschule_box_filter';
let boxFilter = Object.assign(
    { GW: true, B: true, leicht: true, mittel: true, schwer: true, onlyWrong: false },
    JSON.parse(localStorage.getItem(BOX_FILTER_KEY) || '{}')
);

// Lernkartei zählt Paare: es werden nur Hauptfragen (bzw. Einzelfragen) gefiltert
function boxFilteredQuestions() {
    return rootQuestions().filter(q => {
        const module = getModule(q);
        if (module && !boxFilter[module]) return false;
        if (!boxFilter[getDifficulty(q)]) return false;
        if (boxFilter.onlyWrong && !groupMembers(q).some(member => errorLog.includes(member.id))) return false;
        return true;
    });
}

function saveBoxes() {
    localStorage.setItem(FSAuth.key('fahrschule_boxes'), JSON.stringify(Array.from(questionBoxes.entries())));
}

// Richtig: eine Box weiter (max. 5). Falsch: zurück in Box 1. Die Box gehört immer zur Hauptfrage des Paares.
// Das Paar rückt erst vor, wenn die letzte Frage des Paares beantwortet ist und alle Fragen des Paares richtig waren.
function updateBox(q, isCorrect) {
    const root = rootOf(q);
    const id = String(root.id);
    if (!isCorrect) {
        questionBoxes.set(id, 1);
        saveBoxes();
        return;
    }
    const members = groupMembers(root);
    const sessionMembers = members.map(member => currentQuestions.findIndex(item => item.id === member.id));
    const isLastOfGroup = sessionMembers.every(index => index < 0 || index <= currentIndex);
    if (!isLastOfGroup) return;
    const groupCorrect = sessionMembers.every(index => index < 0 || sessionAnswers[index]?.isCorrect);
    questionBoxes.set(id, groupCorrect ? Math.min(BOX_COUNT, getBox(id) + 1) : 1);
    saveBoxes();
}

// Antwortmöglichkeiten als [{ key, text }] (unterstützt auch ältere gespeicherte Objekt-Formate)
function getOptionList(q) {
    if (Array.isArray(q.options)) return q.options;
    return Object.entries(q.options || {}).map(([key, text]) => ({ key, text }));
}

// Initialisierung der App
async function initApp() {
    databaseQuestions = await fetchAndParseQuestions();
    applyQuestionFilter();
    updateErrorBadge();
    updateFavoriteBadge();
    updateReadiness();

    if (allQuestions.length === 0) {
        alert("Keine Fragen gefunden! Bitte starte die App über die start.bat bzw. einen lokalen Server (Python).");
    }

    // Navigation setup
    // Während einer Übung/Prüfung führt jeder Weg ins Hauptmenü über den Zwischenstand
    const goHome = () => screens.question.classList.contains('hidden') ? showScreen('home') : showInterimResult();
    document.getElementById('nav-home-icon').addEventListener('click', goHome);
    document.getElementById('nav-home').addEventListener('click', goHome);
    document.getElementById('nav-brand').addEventListener('click', goHome);
    
    // Hauptnavigation
    document.getElementById('nav-learn').addEventListener('click', () => { learnView = 'topics'; showCategoriesScreen(); });
    document.getElementById('nav-exam').addEventListener('click', () => startSession('exam'));
    document.getElementById('nav-results').addEventListener('click', showResultsScreen);
    
    // Hauptmenü
    document.getElementById('btn-start-learn').addEventListener('click', () => { learnView = 'topics'; showCategoriesScreen(); });
    document.getElementById('btn-start-boxes').addEventListener('click', () => { learnView = 'boxes'; showCategoriesScreen(); });
    document.getElementById('form-show-question').addEventListener('submit', (event) => {
        event.preventDefault();
        showQuestionByNumber(document.getElementById('input-question-number').value);
    });
    document.getElementById('btn-start-exam').addEventListener('click', () => startSession('exam'));
    document.getElementById('btn-start-results').addEventListener('click', showResultsScreen);
    document.getElementById('btn-start-errors').addEventListener('click', () => startSession('errors'));
    quickErrorBadge.addEventListener('click', () => startSession('errors'));
    document.getElementById('btn-start-favorites').addEventListener('click', () => startSession('favorites'));
    document.getElementById('quick-favorite-badge').addEventListener('click', () => startSession('favorites'));

    // Kategorie-Screen Buttons
    document.getElementById('btn-learn-all').addEventListener('click', () => startSession('learn', allQuestions));
    document.getElementById('btn-learn-selected').addEventListener('click', startSelectedCategories);
    document.getElementById('tab-learn-topics').addEventListener('click', () => { learnView = 'topics'; showCategoriesScreen(); });
    document.getElementById('tab-learn-boxes').addEventListener('click', () => { learnView = 'boxes'; showCategoriesScreen(); });
    const trailerToggle = document.getElementById('toggle-trailer-questions');
    trailerToggle.checked = showTrailerQuestions;
    trailerToggle.addEventListener('change', () => {
        showTrailerQuestions = trailerToggle.checked;
        localStorage.setItem(TRAILER_SETTING_KEY, showTrailerQuestions ? '1' : '0');
        applyQuestionFilter();
        updateReadiness();
        updateErrorBadge();
        showCategoriesScreen();
    });

    // Frage-Screen Buttons
    btnPrev.addEventListener('click', prevQuestion);
    document.getElementById('question-info-button').addEventListener('click', (event) => {
        const button = event.currentTarget;
        const info = document.getElementById('question-info-text');
        const expanded = button.getAttribute('aria-expanded') === 'true';
        button.setAttribute('aria-expanded', String(!expanded));
        button.title = expanded ? 'Infotext anzeigen' : 'Infotext ausblenden';
        button.setAttribute('aria-label', button.title);
        info.classList.toggle('hidden', expanded);
    });
    document.getElementById('btn-favorite').addEventListener('click', toggleFavorite);
    document.getElementById('btn-session-back').addEventListener('click', showInterimResult);
    imageContainer.addEventListener('click', openImageLightbox);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeImageLightbox(); });
    btnCheck.addEventListener('click', checkAnswer);
    btnNext.addEventListener('click', nextQuestion);
    
    // Zwischenergebnis Buttons
    document.getElementById('btn-view-all-results').addEventListener('click', showResultsScreen);
    document.getElementById('btn-exam-repeat-mistakes').addEventListener('click', repeatLastExamMistakes);
    
    // Ergebnis-Screen Buttons
    document.getElementById('btn-clear-results-history').addEventListener('click', clearExamHistory);
}

function showScreen(screenName) {
    Object.values(screens).forEach(s => s.classList.add('hidden'));
    if (screens[screenName]) {
        screens[screenName].classList.remove('hidden');
    }
    stopTimer();
    updateErrorBadge();
    if (screenName === 'home') updateReadiness();
}

// "Frage anzeigen": einzelne Frage über die amtliche Nummer öffnen (mit ihrem Paar)
function showQuestionByNumber(value) {
    const number = String(value || '').trim();
    const q = allQuestions.find(item => String(item.number) === number);
    if (!q) {
        alert(`Die Frage ${number || '?'} gibt es in deinen Modulen nicht.`);
        return;
    }
    startSession('learn', groupMembers(rootOf(q)));
}

function updateErrorBadge() {
    const homeErrors = document.getElementById('home-error-count');
    if (homeErrors) homeErrors.textContent = rootQuestions().filter(root => groupMembers(root).some(q => errorLog.includes(q.id))).length;
    if (quickErrorCount) {
        quickErrorCount.textContent = errorLog.length;
        if (errorLog.length > 0) {
            quickErrorBadge.classList.remove('hidden');
        } else {
            quickErrorBadge.classList.add('hidden');
        }
    }
}

function updateFavoriteBadge() {
    const count = document.getElementById('quick-favorite-count');
    if (count) count.textContent = favoriteIds.length;
    const home = document.getElementById('home-favorite-count');
    if (home) home.textContent = rootQuestions().filter(root => groupMembers(root).some(q => favoriteIds.includes(q.id))).length;
}

function updateReadiness() {
    // Wie SteigEin: ein Paar aus Haupt- und Nebenfrage zählt als eine Frage
    const roots = rootQuestions();
    const total = roots.length;
    const mastered = roots.filter(root => groupMembers(root).every(q => learnedIds.includes(q.id))).length;
    const percent = total ? Math.round(mastered / total * 100) : 0;
    document.getElementById('readiness-percent').textContent = `${percent} %`;
    document.getElementById('readiness-ring').setAttribute('stroke-dasharray', `${percent} 100`);
    document.getElementById('home-user').textContent = FSAuth.user || 'Willkommen';
    const modules = EXAM_MODULES.filter(name => allQuestions.some(q => getModule(q) === name));
    document.getElementById('home-modules').textContent = modules.length ? modules.slice().reverse().join(', ') : '–';
    document.getElementById('home-box-progress').textContent = `${getBoxProgress(roots)} %`;
    // Lernstatus wie in der SteigEin-Übersicht
    const wrong = roots.filter(root => groupMembers(root).some(q => errorLog.includes(q.id))).length;
    const passedExams = examHistory.filter(exam => exam.passed).length;
    const stats = [
        ['Fragen gesamt', total],
        ['Richtig beantwortet', mastered],
        ['Falsch beantwortet', wrong],
        ['Lernkartei-Fortschritt', `${getBoxProgress(roots)} %`],
        ['Prüfungssimulationen', examHistory.length],
        ['Davon bestanden', passedExams]
    ];
    document.getElementById('readiness-detail').innerHTML = `<span class="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1">${
        stats.map(([label, value]) => `<span class="flex justify-between gap-2"><span>${label}</span><b class="text-slate-700">${value}</b></span>`).join('')
    }</span>`;
}

function toggleFavorite() {
    const id = currentQuestions[currentIndex].id;
    favoriteIds = favoriteIds.includes(id) ? favoriteIds.filter(item => item !== id) : [...favoriteIds, id];
    localStorage.setItem(FSAuth.key('fahrschule_favorites'), JSON.stringify(favoriteIds));
    updateFavoriteBadge();
    renderFavoriteButton();
}

function renderFavoriteButton() {
    const saved = favoriteIds.includes(currentQuestions[currentIndex]?.id);
    document.getElementById('favorite-icon').textContent = saved ? '★' : '☆';
    document.getElementById('favorite-label').textContent = saved ? 'Markierung entfernen' : 'Als schwierig markieren';
    document.getElementById('btn-favorite').setAttribute('aria-pressed', String(saved));
}

function openImageLightbox(event) {
    if (event.target.tagName !== 'IMG') return;
    let modal = document.getElementById('image-lightbox');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'image-lightbox';
        modal.className = 'fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4';
        modal.innerHTML = '<button type="button" class="absolute top-4 right-4 text-white text-4xl leading-none" aria-label="Schließen">&times;</button><img class="max-w-full max-h-full object-contain" alt="Vergrößertes Fragenbild">';
        modal.addEventListener('click', closeImageLightbox);
        document.body.appendChild(modal);
    }
    modal.querySelector('img').src = event.target.src;
    modal.classList.remove('hidden');
}

function closeImageLightbox() {
    const modal = document.getElementById('image-lightbox');
    if (modal) modal.classList.add('hidden');
}

// ----------------------------------------------------
// ABSCHNITTE / KATEGORIEN ANZEIGEN & WÄHLEN
// ----------------------------------------------------
function showCategoriesScreen() {
    showScreen('categories');
    const container = document.getElementById('categories-container');
    container.innerHTML = '';

    document.getElementById('total-questions-count').textContent = allQuestions.length;

    // Umschalten zwischen "Nach Thema" und "Nach Box"
    const isBoxes = learnView === 'boxes';
    const activeTab = 'bg-red-600 text-white shadow';
    const inactiveTab = 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50';
    document.getElementById('tab-learn-topics').className = `px-4 py-2 rounded-xl text-sm font-bold transition ${isBoxes ? inactiveTab : activeTab}`;
    document.getElementById('tab-learn-boxes').className = `px-4 py-2 rounded-xl text-sm font-bold transition ${isBoxes ? activeTab : inactiveTab}`;
    document.getElementById('boxes-container').classList.toggle('hidden', !isBoxes);
    container.classList.toggle('hidden', isBoxes);
    document.getElementById('btn-learn-selected').classList.toggle('hidden', isBoxes);
    if (isBoxes) {
        renderBoxes();
        return;
    }

    // Zähle Fragen & Fehler pro Kategorie
    const catStats = {};
    categoryOrder.forEach(cat => {
        catStats[cat] = { total: 0, errors: 0, learned: 0 };
    });

    allQuestions.forEach(q => {
        if (!catStats[q.category]) {
            catStats[q.category] = { total: 0, errors: 0, learned: 0 };
        }
        catStats[q.category].total++;
        if (errorLog.includes(q.id)) {
            catStats[q.category].errors++;
        }
        if (learnedIds.includes(q.id)) catStats[q.category].learned++;
    });

    // Erstelle Liste
    const visibleCategories = categoryOrder.concat(Object.keys(catStats).filter(cat => !categoryOrder.includes(cat)))
        .filter(cat => catStats[cat] && catStats[cat].total > 0);
    // Wie im Original: Themen unter "Grundwissen" und "B-Modul" gruppiert
    const groupName = cat => /^GW - /.test(cat) ? 'Grundwissen' : /^B - /.test(cat) ? 'B-Modul' : /^(BE|E) - /.test(cat) ? 'Anhänger (E/BE)' : 'Weitere Fragen';
    let lastGroup = null;
    visibleCategories.forEach((catName, idx) => {
        if (groupName(catName) !== lastGroup) {
            lastGroup = groupName(catName);
            const header = document.createElement('div');
            header.className = 'px-4 sm:px-5 py-2 bg-slate-100 text-xs font-bold uppercase tracking-wider text-slate-500';
            header.textContent = lastGroup;
            container.appendChild(header);
        }
        const stats = catStats[catName] || { total: 0, errors: 0, learned: 0 };
        const learnedPercent = stats.total ? Math.round(stats.learned / stats.total * 100) : 0;
        const row = document.createElement('div');
        row.className = 'p-4 sm:p-5 flex items-center justify-between hover:bg-slate-50 transition cursor-pointer group';
        
        // Farbe für Statuskreis (Grün wenn 0 Fehler, Gelb wenn einige, Rot wenn viele)
        let circleColor = 'text-emerald-500';
        if (stats.errors > 0) {
            circleColor = stats.errors > 5 ? 'text-amber-500' : 'text-emerald-500';
        }

        row.innerHTML = `
            <div class="flex items-center space-x-4 flex-1">
                <input type="checkbox" class="category-checkbox w-5 h-5 text-red-600 rounded border-slate-300 focus:ring-red-500 cursor-pointer" data-category="${catName}">
                <div class="flex-1">
                    <span class="font-semibold text-slate-800 text-base sm:text-lg group-hover:text-red-600 transition">${catName.replace(/^(GW|B|BE|E) - /, '')}</span>
                    <div class="flex items-center space-x-3 mt-1 text-xs text-slate-400">
                        <span>${stats.total} Fragen</span>
                        <span>${learnedPercent}% gelernt</span>
                        ${stats.errors > 0 ? `<span class="text-red-500 font-bold bg-red-50 px-2 py-0.5 rounded-full">${stats.errors} Fehler offen</span>` : ''}
                    </div>
                    <div class="mt-2 h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${learnedPercent}%"></div></div>
                </div>
            </div>
            <div class="flex items-center space-x-4">
                <span class="font-bold text-slate-600 text-sm hidden sm:inline">${stats.total}</span>
                <svg class="w-6 h-6 ${circleColor}" fill="currentColor" viewBox="0 0 20 20">
                    <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="4"></circle>
                    <circle cx="10" cy="10" r="4" fill="currentColor"></circle>
                </svg>
                <button class="btn-start-single-cat bg-slate-100 hover:bg-red-600 hover:text-white text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold transition" data-category="${catName}">
                    Start
                </button>
            </div>
        `;

        // Klick auf Start-Button dieses Abschnitts
        row.querySelector('.btn-start-single-cat').addEventListener('click', (e) => {
            e.stopPropagation();
            startSingleCategory(catName);
        });

        // Klick auf die Zeile schaltet Checkbox um
        row.addEventListener('click', (e) => {
            if (e.target.tagName !== 'INPUT' && !e.target.classList.contains('btn-start-single-cat')) {
                const cb = row.querySelector('.category-checkbox');
                cb.checked = !cb.checked;
                updateSelectedCategoriesCount();
            }
        });

        row.querySelector('.category-checkbox').addEventListener('change', updateSelectedCategoriesCount);

        container.appendChild(row);
    });

    updateSelectedCategoriesCount();
}

function renderBoxes() {
    const container = document.getElementById('boxes-container');
    container.innerHTML = '';
    const filtered = boxFilteredQuestions();
    const boxes = Array.from({ length: BOX_COUNT + 1 }, () => []);
    filtered.forEach(q => boxes[getBox(q.id)].push(q));
    const hints = [
        '',
        'Neu oder zuletzt falsch',
        'Einmal richtig',
        'Zweimal in Folge richtig',
        'Dreimal in Folge richtig',
        'Viermal in Folge richtig – sicher gelernt'
    ];
    const colors = ['', 'bg-red-500', 'bg-orange-500', 'bg-amber-400', 'bg-lime-500', 'bg-emerald-500'];
    const total = filtered.length;

    // Wie im Original: Box 5 oben, Box 1 unten
    for (let box = BOX_COUNT; box >= 1; box--) {
        const questions = boxes[box];
        const percent = total ? Math.round(questions.length / total * 100) : 0;
        const row = document.createElement('div');
        row.className = 'p-4 sm:p-5 flex items-center justify-between gap-4';
        row.innerHTML = `
            <div class="flex items-center gap-4 flex-1">
                <div class="w-10 h-10 rounded-xl ${colors[box]} text-white font-extrabold flex items-center justify-center flex-shrink-0">${box}</div>
                <div class="flex-1">
                    <div class="flex items-baseline justify-between gap-2">
                        <span class="font-semibold text-slate-800 text-base sm:text-lg">Box ${box}</span>
                        <span class="text-sm font-bold text-slate-600">${questions.length} von ${total}</span>
                    </div>
                    <div class="text-xs text-slate-400 mt-1">${hints[box]}</div>
                    <div class="mt-2 h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${colors[box]} rounded-full" style="width:${percent}%"></div></div>
                </div>
            </div>
            <button class="bg-slate-100 hover:bg-red-600 hover:text-white text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed" ${questions.length ? '' : 'disabled'}>Start</button>
        `;
        row.querySelector('button').addEventListener('click', () => startSession('learn', questions));
        container.appendChild(row);
    }

    // Filter wie im Original: Modul, Schwierigkeit, zuletzt falsch beantwortet
    const hasModules = allQuestions.some(getModule);
    const filters = [
        ...(hasModules ? [['B', 'B'], ['GW', 'GW']] : []),
        ['leicht', 'Leicht'], ['mittel', 'Mittel'], ['schwer', 'Schwer'],
        ['onlyWrong', 'Zuletzt falsch beantwortete Fragen']
    ];
    const filterRow = document.createElement('div');
    filterRow.className = 'p-4 sm:p-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700 bg-slate-50';
    filterRow.innerHTML = filters.map(([key, label]) => `
        <label class="inline-flex items-center gap-2 cursor-pointer">
            <input type="checkbox" class="box-filter w-4 h-4 text-red-600 rounded border-slate-300" data-filter="${key}" ${boxFilter[key] ? 'checked' : ''}>
            <span>${label}</span>
        </label>`).join('') +
        `<span class="w-full text-xs text-slate-500">Lernkartei-Fortschritt: <b>${getBoxProgress(filtered)} %</b></span>`;
    filterRow.querySelectorAll('.box-filter').forEach(input => input.addEventListener('change', () => {
        boxFilter[input.dataset.filter] = input.checked;
        localStorage.setItem(BOX_FILTER_KEY, JSON.stringify(boxFilter));
        renderBoxes();
    }));
    container.appendChild(filterRow);
}

function updateSelectedCategoriesCount() {
    const checked = Array.from(document.querySelectorAll('.category-checkbox:checked')).map(cb => cb.dataset.category);
    const count = allQuestions.filter(q => checked.includes(q.category)).length;
    document.getElementById('selected-questions-count').textContent = count;
}

function startSingleCategory(catName) {
    const questions = allQuestions.filter(q => q.category === catName);
    if (questions.length === 0) {
        alert("Keine Fragen in diesem Abschnitt gefunden.");
        return;
    }
    startSession('learn', questions);
}

function startSelectedCategories() {
    const checked = Array.from(document.querySelectorAll('.category-checkbox:checked')).map(cb => cb.dataset.category);
    if (checked.length === 0) {
        alert("Bitte wähle mindestens einen Abschnitt aus oder klicke auf 'Alle Fragen'.");
        return;
    }
    const questions = allQuestions.filter(q => checked.includes(q.category));
    startSession('learn', questions);
}

// Baut Fragegruppen aus der parent-Verknüpfung in questions.js.
// Haupt- und Nebenfragen werden nach ihrer Fragennummer direkt nacheinander gezeigt.
function getQuestionGroups(questions) {
    const byId = new Map(questions.map(q => [String(q.id), q]));
    const roots = new Map(questions.map(q => [String(q.id), String(q.id)]));
    const findRoot = id => {
        let root = roots.get(id) || id;
        while (roots.get(root) && roots.get(root) !== root) root = roots.get(root);
        let current = id;
        while (roots.get(current) && roots.get(current) !== root) {
            const next = roots.get(current);
            roots.set(current, root);
            current = next;
        }
        return root;
    };

    for (const q of questions) {
        const parentId = String(q.parent || '');
        const id = String(q.id);
        if (!parentId || !byId.has(parentId)) continue;
        const childRoot = findRoot(id);
        const parentRoot = findRoot(parentId);
        if (childRoot !== parentRoot) roots.set(childRoot, parentRoot);
    }

    const groups = new Map();
    for (const q of questions) {
        const root = findRoot(String(q.id));
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(q);
    }
    // Hauptfrage zuerst, dann Nebenfragen nach Nummer
    return Array.from(groups.values()).map(group => group.sort((a, b) =>
        (byId.has(String(a.parent || '')) ? 1 : 0) - (byId.has(String(b.parent || '')) ? 1 : 0) ||
        Number(a.number) - Number(b.number)
    ));
}

function shuffleItems(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

function questionsFromGroups(selectedQuestions, maxQuestions = Infinity) {
    const selectedIds = new Set(selectedQuestions.map(q => String(q.id)));
    const groups = shuffleItems(getQuestionGroups(allQuestions).filter(group =>
        group.some(q => selectedIds.has(String(q.id)))
    ));
    const result = [];
    for (const group of groups) {
        if (group.length <= maxQuestions - result.length) result.push(...group);
        if (result.length >= maxQuestions) break;
    }
    return result;
}

// ----------------------------------------------------
// SESSION STARTEN (LERNEN, PRÜFUNG, FEHLER)
// ----------------------------------------------------
function startSession(mode, customQuestions = null) {
    currentMode = mode;
    currentIndex = 0;
    examMistakePoints = 0;
    sessionAnswers = [];

    if (customQuestions) {
        currentQuestions = questionsFromGroups(customQuestions);
    } else if (mode === 'learn') {
        currentQuestions = questionsFromGroups(allQuestions);
    } else if (mode === 'exam') {
        examModules = [];
        examTimeSpent = 0;
        const moduleNames = EXAM_MODULES.filter(name => allQuestions.some(q => getModule(q) === name));
        if (moduleNames.length) {
            // Wie SteigEin: Grundwissen und Klasse B getrennt, je 40 Fragen und 30 Minuten
            currentQuestions = [];
            moduleNames.forEach(name => {
                const questions = questionsFromGroups(allQuestions.filter(q => getModule(q) === name), EXAM_QUESTIONS_PER_MODULE);
                examModules.push({ name, start: currentQuestions.length, end: currentQuestions.length + questions.length });
                currentQuestions.push(...questions);
            });
        } else {
            // Prüfungsfragen werden gruppenweise ausgewählt; parent-Kinder bleiben zusammen.
            currentQuestions = questionsFromGroups(allQuestions, Math.min(40, allQuestions.length));
        }
    } else if (mode === 'errors') {
        currentQuestions = questionsFromGroups(allQuestions.filter(q => errorLog.includes(q.id)));
        if (currentQuestions.length === 0) {
            alert("Dein Fehlerspeicher ist leer! Klasse, du hast aktuell keine offenen Fehler.");
            return;
        }
    } else if (mode === 'favorites') {
        currentQuestions = questionsFromGroups(allQuestions.filter(q => favoriteIds.includes(q.id)));
        if (currentQuestions.length === 0) {
            alert('Du hast noch keine Fragen als schwierig markiert. Markiere sie in einer Übung mit dem Stern.');
            return;
        }
    }

    // Initialisiere sessionAnswers Array
    sessionAnswers = currentQuestions.map(() => ({
        selected: [],
        evaluated: false,
        isCorrect: false
    }));

    showScreen('question');
    renderQuestion();
    if (mode === 'exam') startTimer();
}

// ----------------------------------------------------
// TIMER (FÜR PRÜFUNGSMODUS)
// ----------------------------------------------------
function startTimer() {
    examTimeLeft = 30 * 60;
    updateTimerDisplay();
    examTimerContainer.classList.remove('hidden');
    
    timerInterval = setInterval(() => {
        examTimeLeft--;
        examTimeSpent++;
        updateTimerDisplay();
        if (examTimeLeft <= 0) {
            const module = currentExamModule();
            const isLastModule = !module || module === examModules[examModules.length - 1];
            if (!isLastModule) {
                // Zeit für dieses Modul abgelaufen: offene Fragen bleiben unbeantwortet, weiter mit dem nächsten Modul
                alert(`Die Zeit für das Modul ${module.name} (30 Minuten) ist abgelaufen. Weiter mit dem nächsten Modul.`);
                currentIndex = module.end;
                examTimeLeft = 30 * 60;
                updateTimerDisplay();
                renderQuestion();
                return;
            }
            stopTimer();
            alert("Die Prüfungszeit von 30 Minuten ist abgelaufen!");
            finishSession();
        }
    }, 1000);
}

function currentExamModule(index = currentIndex) {
    return examModules.find(m => index >= m.start && index < m.end) || null;
}

function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    examTimerContainer.classList.add('hidden');
}

function updateTimerDisplay() {
    const m = Math.floor(examTimeLeft / 60).toString().padStart(2, '0');
    const s = (examTimeLeft % 60).toString().padStart(2, '0');
    examTimer.textContent = `${m}:${s}`;
}

// ----------------------------------------------------
// FRAGE RENDERN & ZURÜCK-BUTTON FUNKTION
// ----------------------------------------------------
function renderQuestion() {
    const q = currentQuestions[currentIndex];
    const isExam = currentMode === 'exam';
    const state = sessionAnswers[currentIndex] || { selected: [], evaluated: false, isCorrect: false };

    // Info-Leiste
    const examModule = isExam ? currentExamModule() : null;
    // Kopfzeile wie im Original: "3/40: Frage 1746, 1 Punkt(e)"
    const headline = (index, count) => `${index}/${count}: Frage ${q.number || '–'}, ${q.points} Punkt(e)`;
    qProgress.textContent = headline(currentIndex + 1, currentQuestions.length);
    qCategory.textContent = q.category || 'Abschnitt';
    qPoints.classList.add('hidden');
    renderQuestionSquares();
    qText.textContent = q.question;
    const infoButton = document.getElementById('question-info-button');
    const infoText = document.getElementById('question-info-text');
    infoText.textContent = q.explanation || '';
    infoText.classList.add('hidden');
    infoButton.classList.toggle('hidden', isExam || !q.explanation);
    infoButton.setAttribute('aria-expanded', 'false');
    infoButton.title = 'Infotext anzeigen';
    infoButton.setAttribute('aria-label', 'Infotext anzeigen');
    
    // Der Zurück-Button ist in der Prüfung grundsätzlich entfernt.
    btnPrev.classList.toggle('hidden', isExam);
    if (currentIndex > 0) {
        btnPrev.disabled = false;
        btnPrev.classList.remove('opacity-40', 'cursor-not-allowed');
    } else {
        btnPrev.disabled = true;
        btnPrev.classList.add('opacity-40', 'cursor-not-allowed');
    }

    // Bild rendern
    if (q.image) {
        imageContainer.innerHTML = `<img src="${q.image}" alt="Fragenbild – zum Vergrößern anklicken" class="max-h-80 object-contain rounded-lg shadow-sm mx-auto border border-slate-200 cursor-zoom-in" onerror="if(this.src.includes('Fragen/')){this.src=this.src.replace('Fragen/','fragen/');}else if(this.src.includes('fragen/')){this.src=this.src.replace('fragen/','Fragen/');}else{this.parentElement.classList.add('hidden');}">`;
        imageContainer.classList.remove('hidden');
    } else {
        imageContainer.innerHTML = '';
        imageContainer.classList.add('hidden');
    }
    renderFavoriteButton();
    const examProgress = document.getElementById('exam-progress-container');
    examProgress.classList.toggle('hidden', !isExam);
    if (isExam) {
        const percent = Math.round((currentIndex + 1) / currentQuestions.length * 100);
        document.getElementById('exam-progress-bar').style.width = `${percent}%`;
        document.getElementById('exam-progress-label').textContent = `${currentIndex + 1} / ${currentQuestions.length}`;
        const groups = getQuestionGroups(currentQuestions);
        let groupOffset = 0;
        let groupIndex = 0;
        let memberIndex = 0;
        let currentGroup = [];
        for (let index = 0; index < groups.length; index++) {
            const group = groups[index];
            if (currentIndex < groupOffset + group.length) {
                groupIndex = index;
                memberIndex = currentIndex - groupOffset;
                currentGroup = group;
                break;
            }
            groupOffset += group.length;
        }
        const role = currentGroup.length > 1 ? (memberIndex === 0 ? 'Hauptfrage' : 'Nebenfrage') : 'Einzelfrage';
        qProgress.textContent = `${headline(currentIndex + 1, currentQuestions.length)} · ${role}`;
        if (examModule) {
            // Fortschritt je Modul (GW / B), wie im Original
            const position = currentIndex - examModule.start + 1;
            const count = examModule.end - examModule.start;
            document.getElementById('exam-progress-bar').style.width = `${Math.round(position / count * 100)}%`;
            document.getElementById('exam-progress-label').textContent = `Modul ${examModule.name}: ${position} / ${count}`;
            qProgress.textContent = `Modul ${examModule.name} · ${headline(position, count)} · ${role}`;
        }
    }
    
    optionsContainer.innerHTML = '';
    feedbackContainer.classList.add('hidden');

    // Antwort-Optionen generieren
    getOptionList(q).forEach(({ key, text }) => {
        const isSelected = state.selected.includes(key);
        const btn = document.createElement('div');
        btn.className = `option-btn p-4 border rounded-xl cursor-pointer bg-slate-50 flex items-start space-x-4 text-slate-700 hover:shadow-sm ${isSelected ? 'selected' : ''}`;
        btn.dataset.key = key;
        
        // Custom Checkbox
        const checkbox = document.createElement('div');
        checkbox.className = `w-6 h-6 border-2 rounded flex-shrink-0 flex items-center justify-center transition-colors mt-0.5 ${isSelected ? 'border-blue-500 bg-blue-500' : 'border-slate-300 bg-white'}`;
        if (isSelected) {
            checkbox.innerHTML = `<svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"></path></svg>`;
        }
        
        const labelText = document.createElement('span');
        labelText.className = 'leading-snug text-base sm:text-lg';
        labelText.textContent = text;
        
        btn.appendChild(checkbox);
        btn.appendChild(labelText);
        
        // Klick-Event zur Auswahl
        btn.addEventListener('click', () => {
            // Im Lernmodus gesperrt wenn bereits aufgelöst
            if (!isExam && state.evaluated) return;

            btn.classList.toggle('selected');
            const nowSelected = btn.classList.contains('selected');
            
            if (nowSelected) {
                checkbox.className = 'w-6 h-6 border-2 border-blue-500 bg-blue-500 rounded flex-shrink-0 flex items-center justify-center transition-colors mt-0.5';
                checkbox.innerHTML = `<svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"></path></svg>`;
                if (!state.selected.includes(key)) state.selected.push(key);
            } else {
                checkbox.className = 'w-6 h-6 border-2 border-slate-300 bg-white rounded flex-shrink-0 flex items-center justify-center transition-colors mt-0.5';
                checkbox.innerHTML = '';
                state.selected = state.selected.filter(k => k !== key);
            }
        });
        
        optionsContainer.appendChild(btn);
    });

    // Buttons & Feedback Wiederherstellen
    if (state.evaluated && !isExam) {
        // Wenn Frage bereits im Lernmodus aufgelöst wurde
        showFeedback(state.isCorrect, q, state.selected, false);
        if (state.autoMarked) {
            feedbackMessage.textContent = 'Automatisch falsch, weil die Hauptfrage falsch beantwortet wurde.';
        }
        btnCheck.classList.add('hidden');
        btnNext.classList.remove('hidden');
    } else {
        btnCheck.textContent = isExam ? 'Antwort einloggen' : 'Auflösen';
        btnCheck.classList.remove('hidden');
        btnNext.classList.add('hidden');
    }

}

// "Zurück" während Üben oder Prüfung: Zwischenstand bis hierher anzeigen, dann weitermachen oder beenden
function showInterimResult() {
    const isExam = currentMode === 'exam';
    const answered = sessionAnswers.filter(state => state.evaluated);
    const correct = answered.filter(state => state.isCorrect).length;
    const percent = answered.length ? Math.round(correct / answered.length * 100) : 0;
    let detail = '';
    if (isExam && examModules.length) {
        detail = examModules.map(m => {
            let points = 0, max = 0;
            for (let i = m.start; i < m.end; i++) {
                const pts = Number(currentQuestions[i].points) || 0;
                max += pts;
                if (sessionAnswers[i].evaluated && sessionAnswers[i].isCorrect) points += pts;
            }
            return `<li>Modul ${m.name}: ${points} von ${max} Punkten (${max ? Math.round(points / max * 100) : 0} %, nötig 80 %)</li>`;
        }).join('');
        detail = `<ul class="mt-3 text-sm text-slate-600 space-y-1">${detail}</ul>`;
    }
    let modal = document.getElementById('interim-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'interim-modal';
        modal.className = 'fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4';
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-xl max-w-md w-full p-6" role="dialog" aria-modal="true" aria-labelledby="interim-title">
            <h2 id="interim-title" class="text-xl font-extrabold text-slate-800 mb-1">Zwischenstand</h2>
            <p class="text-slate-500 text-sm mb-4">${isExam ? 'Prüfungssimulation' : 'Übung'} bis zu dieser Frage</p>
            <div class="grid grid-cols-3 gap-2 text-center">
                <div class="bg-slate-50 rounded-xl p-3"><div class="text-2xl font-extrabold">${answered.length}<span class="text-sm text-slate-400">/${currentQuestions.length}</span></div><div class="text-xs text-slate-500">beantwortet</div></div>
                <div class="bg-emerald-50 rounded-xl p-3"><div class="text-2xl font-extrabold text-emerald-700">${correct}</div><div class="text-xs text-slate-500">richtig</div></div>
                <div class="bg-red-50 rounded-xl p-3"><div class="text-2xl font-extrabold text-red-600">${percent} %</div><div class="text-xs text-slate-500">richtig bisher</div></div>
            </div>
            ${detail}
            <div class="flex gap-3 mt-6">
                <button id="interim-continue" type="button" class="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 rounded-xl font-bold">Weitermachen</button>
                <button id="interim-quit" type="button" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">Zum Hauptmenü</button>
            </div>
            ${isExam ? '<p class="mt-3 text-xs text-slate-400">Zurück zum Hauptmenü beendet die Prüfung ohne Wertung.</p>' : ''}
        </div>`;
    modal.classList.remove('hidden');
    document.getElementById('interim-continue').onclick = () => modal.classList.add('hidden');
    document.getElementById('interim-quit').onclick = () => { modal.classList.add('hidden'); showScreen('home'); };
}

// Kästchenleiste unter der Frage: grau = offen, grün/rot = richtig/falsch (Prüfung: dunkel = beantwortet).
// Beim Üben kann man per Klick zu einer Frage springen.
function renderQuestionSquares() {
    const bar = document.getElementById('question-squares');
    if (!bar) return;
    const isExam = currentMode === 'exam';
    const module = isExam ? currentExamModule() : null;
    const from = module ? module.start : 0;
    const to = module ? module.end : currentQuestions.length;
    bar.innerHTML = '';
    for (let i = from; i < to; i++) {
        const state = sessionAnswers[i] || {};
        const square = document.createElement(isExam ? 'span' : 'button');
        let status = '';
        if (isExam) status = state.evaluated ? 'answered' : '';
        else if (state.evaluated) status = state.isCorrect ? 'correct' : 'wrong';
        square.className = `q-square ${status} ${i === currentIndex ? 'current' : ''} ${isExam ? '' : 'jump'}`;
        square.title = `Frage ${i - from + 1}`;
        if (!isExam) {
            square.type = 'button';
            square.addEventListener('click', () => { currentIndex = i; renderQuestion(); });
        }
        bar.appendChild(square);
    }
}

// Vorherige Frage ansehen
function prevQuestion() {
    if (currentIndex > 0) {
        currentIndex--;
        renderQuestion();
    }
}

// Antwort prüfen / einloggen
function checkAnswer() {
    const q = currentQuestions[currentIndex];
    const state = sessionAnswers[currentIndex];
    const selectedOptions = state.selected;
    
    const isCorrect = 
        selectedOptions.length === q.correctAnswers.length && 
        selectedOptions.every(val => q.correctAnswers.includes(val));

    if (currentMode === 'exam' && state.evaluated && !state.isCorrect) examMistakePoints -= q.points;
    state.evaluated = true;
    state.isCorrect = isCorrect;

    // Fehler-Management
    if (!isCorrect) {
        if (!errorLog.includes(q.id)) {
            errorLog.push(q.id);
            saveErrors();
        }
        if (currentMode === 'exam') {
            examMistakePoints += q.points;
        }
    } else {
        if (currentMode !== 'exam' && errorLog.includes(q.id)) {
            errorLog = errorLog.filter(id => id !== q.id);
            saveErrors();
        }
    }

    if (currentMode !== 'exam') {
        updateBox(q, isCorrect);
        if (isCorrect && !learnedIds.includes(q.id)) learnedIds.push(q.id);
        if (!isCorrect) learnedIds = learnedIds.filter(id => id !== q.id);
        localStorage.setItem(FSAuth.key('fahrschule_learned'), JSON.stringify(learnedIds));
        updateReadiness();
    }

    if (currentMode === 'exam' && !isCorrect) markDependentQuestionsWrong(q);

    if (currentMode === 'exam') {
        nextQuestion();
    } else {
        showFeedback(isCorrect, q, selectedOptions, true);
        renderQuestionSquares();
    }
}

function markDependentQuestionsWrong(parentQuestion) {
    let errorsChanged = false;

    currentQuestions.forEach((question, index) => {
        if (index <= currentIndex || String(question.parent || '') !== String(parentQuestion.id)) return;
        const state = sessionAnswers[index];
        if (!state || state.evaluated) return;

        state.selected = [];
        state.evaluated = true;
        state.isCorrect = false;
        state.autoMarked = true;

        if (!errorLog.includes(question.id)) {
            errorLog.push(question.id);
            errorsChanged = true;
        }
        if (currentMode === 'exam') {
            examMistakePoints += question.points;
        }
    });

    if (errorsChanged) saveErrors();
}

function showFeedback(isCorrect, q, selectedOptions, isNewCheck = true) {
    btnCheck.classList.add('hidden');
    btnNext.classList.remove('hidden');
    
    feedbackContainer.classList.remove('hidden', 'bg-green-50', 'border-green-200', 'text-green-800', 'bg-red-50', 'border-red-200', 'text-red-800');
    
    // Markiere richtige und falsche Optionen farblich
    Array.from(optionsContainer.children).forEach(btn => {
        const key = btn.dataset.key;
        if (q.correctAnswers.includes(key)) {
            btn.classList.add('correct');
        } else if (selectedOptions.includes(key)) {
            btn.classList.add('incorrect');
        }
    });

    if (isCorrect) {
        feedbackContainer.classList.add('bg-green-50', 'border-green-200', 'text-green-900');
        feedbackIcon.innerHTML = iconCheck;
        feedbackMessage.textContent = 'Richtig beantwortet!';
        feedbackIcon.className = 'text-green-600';
    } else {
        feedbackContainer.classList.add('bg-red-50', 'border-red-200', 'text-red-900');
        feedbackIcon.innerHTML = iconX;
        feedbackMessage.textContent = 'Leider falsch!';
        feedbackIcon.className = 'text-red-600';
    }
}

function nextQuestion() {
    let nextIndex = currentIndex + 1;
    if (currentMode === 'exam') {
        while (nextIndex < currentQuestions.length && sessionAnswers[nextIndex]?.autoMarked) nextIndex++;
    }

    if (currentMode === 'exam' && nextIndex >= currentQuestions.length) {
        const unanswered = sessionAnswers.filter(answer => !answer.evaluated && !answer.selected.length).length;
        if (unanswered && !confirm(`Es sind ${unanswered} Fragen unbeantwortet. Prüfung trotzdem beenden?`)) {
            renderQuestion();
            return;
        }
        finishSession();
        return;
    }
    // Neues Prüfungsmodul: wieder 30 Minuten
    if (currentMode === 'exam' && currentExamModule(nextIndex) && currentExamModule(nextIndex) !== currentExamModule()) {
        examTimeLeft = 30 * 60;
        updateTimerDisplay();
    }
    currentIndex = nextIndex;
    if (currentIndex >= currentQuestions.length) {
        finishSession();
    } else {
        renderQuestion();
    }
}

// ----------------------------------------------------
// SESSION ABSCHLIESSEN (PRÜFUNGSERGEBNIS SPEICHERN)
// ----------------------------------------------------
function finishSession() {
    stopTimer();
    
    if (currentMode === 'exam') {
        sessionAnswers.forEach((answer, index) => {
            if (!answer.evaluated) examMistakePoints += currentQuestions[index].points;
        });
        const correctCount = sessionAnswers.filter(a => a.isCorrect).length;
        const percentage = currentQuestions.length
            ? Math.round((correctCount / currentQuestions.length) * 100)
            : 0;
        // Wertung je Modul wie bei der Theorieprüfung: mindestens 80 % der möglichen Punkte
        const modules = examModules.map(m => {
            const indexes = Array.from({ length: m.end - m.start }, (_, i) => m.start + i);
            const maxPoints = indexes.reduce((sum, i) => sum + (Number(currentQuestions[i].points) || 0), 0);
            const points = indexes.reduce((sum, i) => sum + (sessionAnswers[i].isCorrect ? (Number(currentQuestions[i].points) || 0) : 0), 0);
            return {
                name: m.name,
                points,
                maxPoints,
                correct: indexes.filter(i => sessionAnswers[i].isCorrect).length,
                total: indexes.length,
                passed: maxPoints > 0 && points >= Math.ceil(maxPoints * EXAM_PASS_RATIO)
            };
        });
        const passed = modules.length ? modules.every(m => m.passed) : percentage >= 80;
        const wrongCount = currentQuestions.length - correctCount;

        // Erstelle detaillierten Prüfungs-Datensatz
        const examRecord = {
            id: Date.now().toString(),
            date: new Date().toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
            passed: passed,
            mistakePoints: examMistakePoints,
            totalQuestions: currentQuestions.length,
            correctCount: correctCount,
            percentage: percentage,
            wrongCount: wrongCount,
            timeSpentSeconds: examTimeSpent,
            modules,
            questions: currentQuestions.map((q, idx) => ({
                id: q.id,
                number: q.number,
                question: q.question,
                category: q.category,
                points: q.points,
                image: q.image,
                options: q.options,
                correctAnswers: q.correctAnswers,
                explanation: q.explanation,
                selected: sessionAnswers[idx] ? sessionAnswers[idx].selected : [],
                isCorrect: sessionAnswers[idx] ? sessionAnswers[idx].isCorrect : false,
                autoMarked: sessionAnswers[idx] ? Boolean(sessionAnswers[idx].autoMarked) : false
            }))
        };

        lastFinishedExam = examRecord;
        examHistory.unshift(examRecord);
        localStorage.setItem(FSAuth.key('fahrschule_exam_history'), JSON.stringify(examHistory));

        // Zeige Zwischenergebnis
        showScreen('result');
        const title = document.getElementById('result-title');
        const iconCont = document.getElementById('result-icon-container');
        
        if (passed) {
            title.textContent = "Prüfung bestanden!";
            title.className = "text-4xl font-extrabold mb-4 text-green-600";
            iconCont.className = "w-24 h-24 mx-auto rounded-full flex items-center justify-center mb-6 bg-green-100 text-green-600";
            iconCont.innerHTML = `<svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"></path></svg>`;
        } else {
            title.textContent = "Prüfung nicht bestanden!";
            title.className = "text-4xl font-extrabold mb-4 text-red-600";
            iconCont.className = "w-24 h-24 mx-auto rounded-full flex items-center justify-center mb-6 bg-red-100 text-red-600";
            iconCont.innerHTML = `<svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M6 18L18 6M6 6l12 12"></path></svg>`;
        }
        
        if (modules.length) {
            document.getElementById('result-text').textContent = modules
                .map(m => `${m.name}: ${m.points} von ${m.maxPoints} Punkten (${Math.round(m.points / m.maxPoints * 100)} %) ${m.passed ? '✓' : '✗'}`)
                .join('  ·  ');
            document.getElementById('result-subtext').textContent = passed
                ? 'Bestanden: In jedem Modul hast du mindestens 80 % der Punkte erreicht.'
                : `Zum Bestehen brauchst du in jedem Modul mindestens 80 % der Punkte. Nicht bestanden: ${modules.filter(m => !m.passed).map(m => m.name).join(', ')}.`;
        } else {
            document.getElementById('result-text').textContent = `${percentage} % richtig (${correctCount} von ${currentQuestions.length} Fragen). Fehlerpunkte: ${examMistakePoints}.`;
            document.getElementById('result-subtext').textContent = passed
                ? 'Bestanden: Du hast die erforderlichen 80 % erreicht.'
                : 'Zum Bestehen brauchst du mindestens 80 % richtige Antworten. Wiederhole deine Fehler gezielt.';
        }
    } else {
        alert("Übungseinheit beendet! Sehr gut gemacht.");
        showScreen('home');
    }
}

function repeatLastExamMistakes() {
    if (!lastFinishedExam) return;
    const wrongQuestions = lastFinishedExam.questions.filter(q => !q.isCorrect);
    if (wrongQuestions.length === 0) {
        alert("Du hattest in dieser Prüfung 0 Fehler! Es gibt nichts zu wiederholen. Super Leistung!");
        return;
    }
    startSession('learn', wrongQuestions);
}

// ----------------------------------------------------
// ERGEBNIS-SCREEN (PRÜFUNGSHISTORIE & FEHLER WIEDERHOLEN)
// ----------------------------------------------------
function showResultsScreen() {
    showScreen('results');
    renderResultsHistory();
}

function renderResultsHistory() {
    const list = document.getElementById('results-history-list');
    list.innerHTML = '';

    if (!examHistory || examHistory.length === 0) {
        list.innerHTML = `
            <div class="bg-white rounded-2xl p-12 text-center border border-slate-200">
                <div class="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto mb-4">
                    <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg>
                </div>
                <h3 class="text-xl font-bold text-slate-700 mb-2">Noch keine Prüfungen absolviert</h3>
                <p class="text-slate-500 text-sm mb-6">Starte deinen ersten Probelauf, um deine Prüfungsergebnisse hier zu analysieren.</p>
                <button onclick="startSession('exam')" class="bg-red-600 text-white px-6 py-2.5 rounded-xl font-bold shadow hover:bg-red-700 transition">
                    Jetzt Prüfung starten
                </button>
            </div>
        `;
        return;
    }

    examHistory.forEach((exam, index) => {
        const card = document.createElement('div');
        card.className = 'bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden';
        
        const isPassed = exam.passed;
        const percentage = Number.isFinite(exam.percentage)
            ? exam.percentage
            : (exam.totalQuestions ? Math.round((exam.correctCount / exam.totalQuestions) * 100) : 0);
        const badgeColor = isPassed ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200';
        const badgeText = isPassed ? 'BESTANDEN' : 'NICHT BESTANDEN';
        
        const mins = Math.floor((exam.timeSpentSeconds || 0) / 60);
        const secs = (exam.timeSpentSeconds || 0) % 60;
        const timeFormatted = `${mins}m ${secs}s`;

        card.innerHTML = `
            <div class="p-5 sm:p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white border-b border-slate-100">
                <div>
                    <div class="flex items-center space-x-3 mb-1">
                        <span class="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badgeColor}">
                            ${badgeText}
                        </span>
                        <span class="text-xs text-slate-400 font-semibold">${exam.date}</span>
                    </div>
                    <div class="flex flex-wrap items-center gap-3 mt-2 text-sm text-slate-600 font-medium">
                        <span class="font-bold text-slate-900">${exam.mistakePoints} Fehlerpunkte</span>
                        <span class="text-slate-300">•</span>
                        <span>${exam.correctCount} / ${exam.totalQuestions} richtig</span>
                        <span class="text-slate-300">•</span>
                        <span>${percentage} %</span>
                        <span class="text-slate-300">•</span>
                        <span>Dauer: ${timeFormatted}</span>
                    </div>
                    ${Array.isArray(exam.modules) && exam.modules.length ? `<div class="flex flex-wrap gap-2 mt-2 text-xs font-semibold">${exam.modules.map(m =>
                        `<span class="px-2 py-0.5 rounded-full border ${m.passed ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}">${m.name}: ${m.points}/${m.maxPoints} Punkte</span>`).join('')}</div>` : ''}
                </div>

                <div class="flex items-center space-x-3 w-full sm:w-auto">
                    ${exam.wrongCount > 0 ? `
                        <button class="btn-repeat-exam-mistakes flex-1 sm:flex-none bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 px-4 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1.5" data-exam-id="${exam.id}">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
                            <span>Fehler wiederholen (${exam.wrongCount})</span>
                        </button>
                    ` : ''}
                    <button class="btn-toggle-exam-details flex-1 sm:flex-none bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-1" data-exam-id="${exam.id}">
                        <span>Details anzeigen</span>
                        <svg class="w-4 h-4 transform transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
                    </button>
                </div>
            </div>

            <!-- Aufklappbare Detail-Liste aller Fragen -->
            <div id="details-${exam.id}" class="hidden p-5 sm:p-6 bg-slate-50 space-y-4">
                <h4 class="font-bold text-slate-700 text-sm uppercase tracking-wider mb-3">Fragen dieser Prüfung (${exam.totalQuestions})</h4>
                <div class="space-y-3">
                    ${exam.questions.map((q, qIdx) => {
                        const isCorrect = q.isCorrect;
                        const statusClass = isCorrect ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50/50';
                        const statusIcon = isCorrect ? 'text-emerald-600' : 'text-red-600';
                        
                        return `
                            <div class="p-4 rounded-xl border ${statusClass} bg-white text-sm">
                                <div class="flex items-start justify-between gap-3 mb-2">
                                    <span class="font-bold text-slate-800">Frage ${qIdx + 1}: ${q.question}</span>
                                    <span class="text-xs font-bold ${statusIcon} whitespace-nowrap">${q.autoMarked ? 'Automatisch falsch (Hauptfrage)' : isCorrect ? 'Richtig' : `Falsch (${q.points} P.)`}</span>
                                </div>
                                ${q.image ? `<img src="${q.image}" class="max-h-40 rounded mb-3 mx-auto" onerror="this.remove()">` : ''}
                                <div class="space-y-1 text-xs text-slate-600 mt-2">
                                    ${getOptionList(q).map(({ key: k, text: t }, optIdx) => {
                                        const wasSelected = q.selected && q.selected.includes(k);
                                        const isTrue = q.correctAnswers && q.correctAnswers.includes(k);
                                        let optStyle = 'text-slate-600';
                                        if (isTrue) optStyle = 'font-bold text-emerald-700';
                                        if (wasSelected && !isTrue) optStyle = 'font-bold text-red-600 line-through';
                                        return `<div class="${optStyle}">${wasSelected ? '☑' : '☐'} ${optIdx + 1}) ${t} ${isTrue ? '✓ (Richtig)' : ''}</div>`;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        // Event-Listener: Fehler dieser Prüfung wiederholen
        const repeatBtn = card.querySelector('.btn-repeat-exam-mistakes');
        if (repeatBtn) {
            repeatBtn.addEventListener('click', () => {
                const wrongQuestions = exam.questions.filter(q => !q.isCorrect);
                if (wrongQuestions.length > 0) {
                    startSession('learn', wrongQuestions);
                }
            });
        }

        // Event-Listener: Details auf-/zuklappen
        const toggleBtn = card.querySelector('.btn-toggle-exam-details');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                const detailsDiv = card.querySelector(`#details-${exam.id}`);
                const isHidden = detailsDiv.classList.contains('hidden');
                detailsDiv.classList.toggle('hidden');
                toggleBtn.querySelector('span').textContent = isHidden ? 'Details ausblenden' : 'Details anzeigen';
                toggleBtn.querySelector('svg').classList.toggle('rotate-180', isHidden);
            });
        }

        list.appendChild(card);
    });
}

function clearExamHistory() {
    if (confirm("Möchtest du deinen gesamten Prüfungsverlauf wirklich löschen?")) {
        examHistory = [];
        localStorage.removeItem(FSAuth.key('fahrschule_exam_history'));
        renderResultsHistory();
    }
}

function saveErrors() {
    localStorage.setItem(FSAuth.key('fahrschule_errors'), JSON.stringify(errorLog));
    updateErrorBadge();
}

// Start
initApp();
