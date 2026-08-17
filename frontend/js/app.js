/* ── API helpers ──────────────────────────────────────────────────────── */
const API = {
  async get(path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  async post(path, body) {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  async put(path, body) {
    const r = await fetch(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  },
  async del(path) {
    const r = await fetch(path, { method: "DELETE" });
    if (!r.ok) throw new Error(await r.text());
    return r.json();
  }
};

const LANG = { de: "Deutsch", en: "Englisch", es: "Spanisch" };

/* ── Language Mode ────────────────────────────────────────────────────── */
let currentLang = "en"; // "en" oder "es"

/* ── Toast ────────────────────────────────────────────────────────────── */
function toast(msg, type = "") {
  const el = document.createElement("div");
  el.className = "toast" + (type ? " " + type : "");
  el.textContent = msg;
  document.getElementById("toast-container").appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

/* ── Navigation ───────────────────────────────────────────────────────── */
function navigate(page, lang) {
  if (lang) currentLang = lang;

  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));

  const navItem = document.querySelector(`.nav-item[data-page="${page}"][data-lang="${lang || ''}"]`)
    || document.querySelector(`.nav-item[data-page="${page}"]`);
  if (navItem) navItem.classList.add("active");

  const el = document.getElementById(`page-${page}`);
  if (el) el.classList.add("active");

  if (page === "dashboard") loadDashboard();
  else if (page === "lang") loadLangPage();
}

function loadLangPage() {
  document.getElementById("lang-page-title").textContent =
    currentLang === "en" ? "🇬🇧 Englisch" : "🇪🇸 Spanisch";
  const activeTab = document.querySelector(".lang-tab.active");
  const tabName = activeTab ? activeTab.dataset.tab : "lists";
  loadTabContent(tabName);
}

function switchTab(tabName, btn) {
  document.querySelectorAll(".lang-tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".tab-content").forEach(t => {
    t.classList.remove("active");
    t.classList.remove("hidden");
  });
  if (btn) btn.classList.add("active");
  const tabEl = document.getElementById("tab-" + tabName);
  if (tabEl) tabEl.classList.add("active");
  loadTabContent(tabName);
}

function loadTabContent(tabName) {
  if (tabName === "lists") loadLists();
  else if (tabName === "pdf") loadPDFPage();
  else if (tabName === "quiz") loadQuizSetup();
}

document.querySelectorAll(".nav-item").forEach(item => {
  item.addEventListener("click", e => {
    e.preventDefault();
    navigate(item.dataset.page, item.dataset.lang);
  });
});

/* ── Dashboard ────────────────────────────────────────────────────────── */
async function loadDashboard() {
  try {
    const [stats, streakData] = await Promise.all([
      API.get("/api/stats"),
      API.get("/api/streak")
    ]);
    // Englisch
    document.getElementById("stat-en-total").textContent   = stats.en.total;
    document.getElementById("stat-en-learned").textContent = stats.en.learned;
    document.getElementById("stat-en-lists").textContent   = stats.en.lists;
    document.getElementById("stat-en-docs").textContent    = stats.en.documents;
    // Spanisch
    document.getElementById("stat-es-total").textContent   = stats.es.total;
    document.getElementById("stat-es-learned").textContent = stats.es.learned;
    document.getElementById("stat-es-lists").textContent   = stats.es.lists;
    document.getElementById("stat-es-docs").textContent    = stats.es.documents;
    // Streak
    const pct = Math.min(100, Math.round((streakData.today / streakData.goal) * 100));
    document.getElementById("streak-count").textContent = streakData.streak;
    document.getElementById("streak-today-text").textContent = `${streakData.today} / ${streakData.goal}`;
    document.getElementById("streak-progress-fill").style.width = pct + "%";
    document.getElementById("streak-widget").classList.toggle("streak-done", streakData.today >= streakData.goal);

    // Fällige Wiederholungen
    for (const lang of ["en", "es"]) {
      const due = (stats[lang] && stats[lang].due) || 0;
      document.getElementById(`stat-${lang}-due`).textContent  = due;
      document.getElementById(`stat-${lang}-due2`).textContent = due;
      document.getElementById(`stat-${lang}-due-wrap`).classList.toggle("hidden", due === 0);
      document.getElementById(`review-${lang}-wrap`).classList.toggle("hidden", due === 0);
    }
  } catch (e) { console.error(e); }
  loadLearned("", null);
}

async function startReviewSession(lang) {
  try {
    const items = await API.get(`/api/review/due?lang=${lang}`);
    if (!items.length) { toast("Keine Vokabeln heute fällig! 🎉", "success"); return; }

    currentLang = lang;
    currentQuizListId = -1;
    quizMode = "mix";
    quizDirection = "forward";
    quizItems = items;
    quizIndex = 0; quizCorrect = 0; quizWrong = 0; quizSessionResults = [];

    try {
      const sd = await API.get("/api/streak");
      dailyAnswersToday = sd.today || 0;
      dailyGoalCelebrated = dailyAnswersToday >= DAILY_GOAL;
    } catch(e) {}
    updateDailyProgress();

    // Zur Sprachseite navigieren
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    const navItem = document.querySelector(`.nav-item[data-page="lang"][data-lang="${lang}"]`);
    if (navItem) navItem.classList.add("active");
    document.getElementById("page-lang").classList.add("active");
    document.getElementById("lang-page-title").textContent = lang === "en" ? "🇬🇧 Englisch" : "🇪🇸 Spanisch";

    // Quiz-Tab aktivieren, direkt ins Laufen springen
    document.querySelectorAll(".lang-tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active"));
    const quizTab = document.querySelector('.lang-tab[data-tab="quiz"]');
    if (quizTab) quizTab.classList.add("active");
    document.getElementById("tab-quiz").classList.add("active");
    document.getElementById("quiz-setup").classList.add("hidden");
    document.getElementById("quiz-running").classList.remove("hidden");
    document.getElementById("quiz-results").classList.add("hidden");

    updateScoreDisplay();
    showCard();
  } catch (e) { toast("Fehler: " + e.message, "error"); }
}

async function loadLearned(lang, btn) {
  if (btn) {
    document.querySelectorAll(".learned-header .filter-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
  }
  try {
    const items = await API.get(`/api/learned${lang ? "?lang=" + lang : ""}`);
    const tbody = document.getElementById("learned-tbody");
    const empty = document.getElementById("learned-empty");
    if (!items.length) {
      tbody.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    tbody.innerHTML = items.map(i => `
      <tr>
        <td><strong>${esc(i.word)}</strong></td>
        <td>${esc(i.translation)}</td>
        <td><span style="font-size:.78rem;color:var(--gray-400)">${esc(i.list_name)}</span></td>
        <td><span style="color:var(--success);font-weight:600">${i.correct_count}</span></td>
      </tr>`).join("");
  } catch (e) { console.error(e); }
}

/* ── Lists ────────────────────────────────────────────────────────────── */
async function loadLists() {
  const grid = document.getElementById("lists-grid");
  grid.innerHTML = '<div class="empty-state">Lade...</div>';
  try {
    const lists = await API.get(`/api/lists?lang=${currentLang}`);
    if (!lists.length) { grid.innerHTML = '<div class="empty-state">Noch keine Listen vorhanden. Erstelle eine neue Liste!</div>'; return; }
    grid.innerHTML = lists.map(l => {
      const pct = l.total > 0 ? Math.round((l.learned_count / l.total) * 100) : 0;
      return `
        <div class="list-card" onclick="openListDetail(${l.id})">
          <div class="list-card-name">${esc(l.name)}</div>
          <div class="list-card-lang">${LANG[l.lang_from] || l.lang_from} → ${LANG[l.lang_to] || l.lang_to}</div>
          <div class="list-card-stats">${l.learned_count} / ${l.total} gelernt</div>
          <div class="list-card-progress"><div class="list-card-progress-fill" style="width:${pct}%"></div></div>
          <button class="list-card-delete icon-btn" onclick="deleteList(event, ${l.id})">🗑</button>
        </div>`;
    }).join("");
  } catch (e) { grid.innerHTML = '<div class="empty-state">Fehler beim Laden.</div>'; }
}

function openCreateList() {
  document.getElementById("new-list-from").value = currentLang;
  document.getElementById("new-list-to").value = "de";
  document.getElementById("modal-create-list").classList.remove("hidden");
  document.getElementById("new-list-name").focus();
}

async function createList() {
  const name = document.getElementById("new-list-name").value.trim();
  const lang_from = document.getElementById("new-list-from").value;
  const lang_to = document.getElementById("new-list-to").value;
  if (!name) { toast("Bitte einen Namen eingeben.", "error"); return; }
  if (lang_from === lang_to) { toast("Ausgangs- und Zielsprache müssen verschieden sein.", "error"); return; }
  try {
    await API.post("/api/lists", { name, lang_from, lang_to });
    closeModal("modal-create-list");
    document.getElementById("new-list-name").value = "";
    toast("Liste erstellt!", "success");
    loadLists();
  } catch (e) { toast("Fehler: " + e.message, "error"); }
}

async function deleteList(e, id) {
  e.stopPropagation();
  if (!confirm("Liste wirklich löschen? Alle Vokabeln gehen verloren.")) return;
  try {
    await API.del(`/api/lists/${id}`);
    toast("Liste gelöscht.", "success");
    loadLists();
  } catch (e) { toast("Fehler beim Löschen.", "error"); }
}

function closeModal(id) { document.getElementById(id).classList.add("hidden"); }

function openListDetail(listId) {
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
  const langNav = document.querySelector(`.nav-item[data-page="lang"][data-lang="${currentLang}"]`);
  if (langNav) langNav.classList.add("active");
  document.getElementById("page-list-detail").classList.add("active");
  loadListDetail(listId);
}

function goToQuizForCurrentList() {
  const listId = currentListId;
  // Switch tab state first so loadLangPage picks up "quiz" as active
  const quizBtn = document.querySelector('.lang-tab[data-tab="quiz"]');
  document.querySelectorAll(".lang-tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active", "hidden"));
  if (quizBtn) quizBtn.classList.add("active");
  document.getElementById("tab-quiz").classList.add("active");
  navigate("lang", currentLang);
  // preselect the list once dropdown is populated
  setTimeout(() => {
    const sel = document.getElementById("quiz-list-select");
    if (sel && listId) { sel.value = listId; updateQuizInfo(); }
  }, 200);
}

/* ── List Detail ──────────────────────────────────────────────────────── */
let currentListId = null;
let currentListData = null;
let allItems = [];
let currentFilter = "all";

async function loadListDetail(listId) {
  currentListId = listId;
  currentFilter = "all";
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.toggle("active", b.dataset.filter === "all"));

  try {
    const lists = await API.get("/api/lists");
    currentListData = lists.find(l => l.id == listId);
    if (!currentListData) return;

    document.getElementById("detail-list-name").textContent = currentListData.name;
    document.getElementById("detail-list-lang").textContent =
      `${LANG[currentListData.lang_from] || currentListData.lang_from} → ${LANG[currentListData.lang_to] || currentListData.lang_to}`;
    document.getElementById("add-word-label").textContent = LANG[currentListData.lang_from] || currentListData.lang_from;
    document.getElementById("add-translation-label").textContent = LANG[currentListData.lang_to] || currentListData.lang_to;
    document.getElementById("col-word").textContent = LANG[currentListData.lang_from] || "Wort";
    document.getElementById("col-translation").textContent = LANG[currentListData.lang_to] || "Übersetzung";

    await refreshItems();
  } catch (e) { toast("Fehler beim Laden.", "error"); }
}

async function refreshItems() {
  try {
    allItems = await API.get(`/api/lists/${currentListId}/items`);
    renderItems();
  } catch (e) { toast("Fehler.", "error"); }
}

function setFilter(filter, btn) {
  currentFilter = filter;
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  renderItems();
}

function renderItems() {
  let items = allItems;
  if (currentFilter === "unlearned") items = allItems.filter(i => !i.learned);
  else if (currentFilter === "learned") items = allItems.filter(i => i.learned);
  else if (currentFilter === "starred") items = allItems.filter(i => i.starred);

  document.getElementById("filter-count").textContent = `${items.length} Vokabel${items.length !== 1 ? "n" : ""}`;

  const tbody = document.getElementById("items-tbody");
  const empty = document.getElementById("items-empty");

  if (!items.length) {
    tbody.innerHTML = "";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");
  tbody.innerHTML = items.map(item => {
    const sentenceHtml = item.example_sentence
      ? `<tr class="example-row"><td colspan="5">
          <span class="example-sentence">${esc(item.example_sentence).replace(/\[\[(.+?)\]\]/g, '<strong>$1</strong>')}</span>
          ${item.example_sentence_de ? `<span class="example-de"> — ${esc(item.example_sentence_de)}</span>` : ""}
         </td></tr>`
      : "";
    return `
    <tr id="row-${item.id}" class="${item.learned ? 'learned-row' : ''}">
      <td>${esc(item.word)}</td>
      <td>${esc(item.translation)}</td>
      <td><button class="icon-btn ${item.starred ? 'active-star' : ''}" onclick="toggleStar(${item.id}, ${item.starred})" title="Markieren">★</button></td>
      <td><button class="icon-btn ${item.learned ? 'active-check' : ''}" onclick="toggleLearned(${item.id}, ${item.learned})" title="${item.learned ? 'Als ungelernt markieren' : 'Als gelernt markieren'}">✓</button></td>
      <td>
        <button class="icon-btn example-btn${item.example_sentence ? ' has-example' : ''}" onclick="generateExample(${item.id})" title="${item.example_sentence ? 'Beispielsatz neu generieren' : 'Beispielsatz generieren'}">💬</button>
        <button class="icon-btn" onclick="deleteItem(${item.id})" title="Löschen">🗑</button>
      </td>
    </tr>${sentenceHtml}`;
  }).join("");
}

async function addItem() {
  const word = document.getElementById("new-word").value.trim();
  const translation = document.getElementById("new-translation").value.trim();
  if (!word || !translation) { toast("Bitte Wort und Übersetzung eingeben.", "error"); return; }
  try {
    const result = await API.post("/api/items", { list_id: currentListId, word, translation });
    if (result.duplicate) { toast("Diese Vokabel ist bereits in der Liste.", "error"); return; }
    document.getElementById("new-word").value = "";
    document.getElementById("new-translation").value = "";
    document.getElementById("new-word").focus();
    toast("Vokabel hinzugefügt!", "success");
    await refreshItems();
  } catch (e) { toast("Fehler: " + e.message, "error"); }
}

async function toggleLearned(id, current) {
  try {
    await API.put(`/api/items/${id}`, { learned: current ? 0 : 1 });
    await refreshItems();
  } catch (e) { toast("Fehler.", "error"); }
}

async function toggleStar(id, current) {
  try {
    await API.put(`/api/items/${id}`, { starred: current ? 0 : 1 });
    await refreshItems();
  } catch (e) { toast("Fehler.", "error"); }
}

async function deleteItem(id) {
  if (!confirm("Vokabel löschen?")) return;
  try {
    await API.del(`/api/items/${id}`);
    toast("Gelöscht.", "success");
    await refreshItems();
  } catch (e) { toast("Fehler.", "error"); }
}

async function generateExample(id) {
  const btn = document.querySelector(`#row-${id} .example-btn`);
  if (btn) { btn.textContent = "⏳"; btn.disabled = true; }
  try {
    await API.post(`/api/items/${id}/example`, {});
    toast("Beispielsatz generiert!", "success");
    await refreshItems();
  } catch (e) {
    toast("Fehler beim Generieren: " + e.message, "error");
    if (btn) { btn.textContent = "💬"; btn.disabled = false; }
  }
}

/* ── PDF Upload ───────────────────────────────────────────────────────── */
let currentDocText = "";

async function loadPDFPage() {
  resetPDFPage();
  loadDocuments();
  loadListsForExtract();
  setupDropZone();
}

function resetPDFPage() {
  document.getElementById("pdf-step-upload").classList.remove("hidden");
  document.getElementById("pdf-step-result").classList.add("hidden");
  document.getElementById("upload-progress").classList.add("hidden");
  const dc = document.querySelector(".drop-content");
  if (dc) dc.style.display = "";
  document.getElementById("pdf-file-input").value = "";
  currentDocText = "";
}

async function loadDocuments() {
  const container = document.getElementById("pdf-documents");
  try {
    const docs = await API.get(`/api/documents?lang=${currentLang}`);
    if (!docs.length) {
      container.innerHTML = '<div class="empty-state">Noch keine PDFs hochgeladen.</div>';
      return;
    }
    container.innerHTML = "";
    docs.forEach(d => {
      const card = document.createElement("div");
      card.className = "pdf-doc-card";
      card.innerHTML = `
        <span class="doc-icon">📄</span>
        <div class="doc-info">
          <div class="doc-name">${esc(d.filename)}</div>
          <div class="doc-meta">${d.chars ? Math.round(d.chars / 1000) + " KB Text" : "Kein Text"} · ${new Date(d.uploaded_at).toLocaleDateString("de-DE")}</div>
        </div>`;

      const reExtractBtn = document.createElement("button");
      reExtractBtn.className = "btn btn-ghost";
      reExtractBtn.style.cssText = "font-size:.8rem;flex-shrink:0";
      reExtractBtn.textContent = "🤖 Nochmal extrahieren";
      reExtractBtn.addEventListener("click", e => { e.stopPropagation(); reExtractDoc(d.id, d.filename); });

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "icon-btn";
      deleteBtn.title = "Löschen";
      deleteBtn.textContent = "🗑";
      deleteBtn.addEventListener("click", e => deleteDoc(e, d.id));

      card.addEventListener("click", () => reExtractDoc(d.id, d.filename));
      card.appendChild(reExtractBtn);
      card.appendChild(deleteBtn);
      container.appendChild(card);
    });
  } catch (e) { container.innerHTML = ""; }
}

async function loadListsForExtract() {
  try {
    const lists = await API.get("/api/lists");
    const opts = lists.length
      ? lists.map(l => `<option value="${l.id}">${esc(l.name)} (${LANG[l.lang_from]}→${LANG[l.lang_to]})</option>`).join("")
      : '<option value="">Zuerst eine Liste anlegen</option>';
    document.getElementById("extract-target-list").innerHTML = opts;
  } catch (e) {}
}

function setupDropZone() {
  const zone = document.getElementById("drop-zone");
  if (zone._dropSetup) return;
  zone._dropSetup = true;
  zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("drag-over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
  zone.addEventListener("drop", e => {
    e.preventDefault();
    zone.classList.remove("drag-over");
    const file = e.dataTransfer.files[0];
    if (file) uploadAndExtract(file);
  });
}

async function uploadAndExtract(file) {
  if (!file || !file.name.endsWith(".pdf")) { toast("Bitte eine .pdf Datei wählen.", "error"); return; }
  const progress = document.getElementById("upload-progress");
  const dropContent = document.querySelector(".drop-content");
  const statusText = document.getElementById("upload-status-text");
  dropContent.style.display = "none";
  progress.classList.remove("hidden");
  try {
    statusText.textContent = "PDF wird eingelesen...";
    const formData = new FormData();
    formData.append("file", file);
    const r = await fetch(`/api/upload-pdf?lang=${currentLang}`, { method: "POST", body: formData });
    if (!r.ok) throw new Error("Upload fehlgeschlagen: " + await r.text());
    const doc = await r.json();
    currentDocText = doc.text || "";
    if (!currentDocText.trim()) throw new Error("Kein Text im PDF gefunden. Möglicherweise ist es ein Scan ohne Texterkennung.");
    statusText.textContent = "Claude analysiert Vokabeln...";
    await runExtraction(currentDocText, doc.filename);
    loadDocuments();
  } catch (e) {
    progress.classList.add("hidden");
    dropContent.style.display = "";
    showExtractionError(e.message);
  }
}

async function reExtractDoc(id, filename) {
  document.getElementById("pdf-step-result").classList.add("hidden");
  document.getElementById("pdf-step-upload").classList.remove("hidden");
  const progress = document.getElementById("upload-progress");
  const dropContent = document.querySelector(".drop-content");
  const statusText = document.getElementById("upload-status-text");
  dropContent.style.display = "none";
  progress.classList.remove("hidden");
  statusText.textContent = "Claude analysiert Vokabeln...";
  try {
    const doc = await API.get(`/api/documents/${id}`);
    currentDocText = doc.extracted_text || "";
    if (!currentDocText.trim()) throw new Error("Kein Text im Dokument vorhanden.");
    await runExtraction(currentDocText, filename || doc.filename);
  } catch (e) {
    progress.classList.add("hidden");
    dropContent.style.display = "";
    showExtractionError(e.message);
  }
}

async function runExtraction(text, filename) {
  const progress = document.getElementById("upload-progress");
  const dropContent = document.querySelector(".drop-content");
  try {
    const result = await API.post("/api/extract-vocab", { text, lang_from: currentLang, lang_to: "de" });
    const vocab = result.vocab || [];
    progress.classList.add("hidden");
    if (!vocab.length) {
      dropContent.style.display = "";
      toast("Keine Vokabeln erkannt. Prüfe ob das PDF Text enthält.", "error");
      return;
    }
    document.getElementById("pdf-step-upload").classList.add("hidden");
    document.getElementById("pdf-step-result").classList.remove("hidden");
    const isVocabList = result.type === "vocab_list";
    document.getElementById("result-type-badge").textContent = isVocabList ? "📋 Vokabelliste" : "📖 Fließtext";
    document.getElementById("result-filename").textContent = filename || "";
    document.getElementById("result-summary").textContent = isVocabList
      ? `${vocab.length} Vokabelpaare direkt erkannt`
      : `${vocab.length} schwierige Vokabeln aus dem Text extrahiert`;
    document.getElementById("extract-list").innerHTML = vocab.map(v => `
      <label class="extract-item">
        <input type="checkbox" checked data-word="${esc(v.word)}" data-translation="${esc(v.translation)}" />
        <span class="ei-word">${esc(v.word)}</span>
        <span class="ei-arrow">→</span>
        <span class="ei-trans">${esc(v.translation)}</span>
      </label>`).join("");
    await loadListsForExtract();
    document.getElementById("pdf-step-result").scrollIntoView({ behavior: "smooth" });
    toast(`${vocab.length} Vokabeln gefunden!`, "success");
  } catch (e) {
    progress.classList.add("hidden");
    dropContent.style.display = "";
    showExtractionError(e.message);
  }
}

function showExtractionError(msg) {
  let friendly = msg;
  if (msg.includes("credit") || msg.includes("billing") || msg.includes("quota")) {
    friendly = "Kein API-Guthaben. Bitte auf console.anthropic.com Guthaben aufladen.";
  } else if (msg.includes("authentication") || msg.includes("401") || msg.includes("API-Key")) {
    friendly = "API-Key ungültig. Bitte .env Datei prüfen.";
  }
  toast("⚠️ " + friendly, "error");
}

function selectAllExtracted(checked) {
  document.querySelectorAll("#extract-list input[type=checkbox]").forEach(cb => cb.checked = checked);
}

async function addSelectedExtracted() {
  const listId = document.getElementById("extract-target-list").value;
  if (!listId) { toast("Bitte eine Liste wählen.", "error"); return; }
  const checkboxes = document.querySelectorAll("#extract-list input[type=checkbox]:checked");
  if (!checkboxes.length) { toast("Keine Vokabeln ausgewählt.", "error"); return; }
  let added = 0, duplicates = 0;
  for (const cb of checkboxes) {
    try {
      const result = await API.post("/api/items", { list_id: parseInt(listId), word: cb.dataset.word, translation: cb.dataset.translation });
      result.duplicate ? duplicates++ : added++;
    } catch (e) {}
  }
  const msg = duplicates > 0
    ? `${added} Vokabeln hinzugefügt, ${duplicates} bereits vorhanden.`
    : `${added} Vokabeln zur Liste hinzugefügt!`;
  toast(msg, "success");
  resetPDFPage();
  loadDocuments();
}

async function deleteDoc(e, id) {
  e.stopPropagation();
  if (!confirm("Dokument löschen?")) return;
  try {
    await API.del(`/api/documents/${id}`);
    toast("Dokument gelöscht.", "success");
    loadDocuments();
  } catch (e) { toast("Fehler.", "error"); }
}

/* ── Quiz ─────────────────────────────────────────────────────────────── */
let quizItems = [];
let quizIndex = 0;
let quizCorrect = 0;
let quizWrong = 0;
let quizMode = "flashcard";
let quizDirection = "forward";
let cardFlipped = false;
let quizSessionResults = [];
let currentCardMode = "flashcard";
let currentQuizListId = null;
let dailyAnswersToday = 0;
let dailyGoalCelebrated = false;
const DAILY_GOAL = 50;

function updateDailyProgress() {
  const el = document.getElementById("daily-count-display");
  if (el) el.textContent = dailyAnswersToday;
  const chip = document.getElementById("daily-chip");
  if (chip) chip.classList.toggle("daily-chip-done", dailyAnswersToday >= DAILY_GOAL);
}

function launchConfetti() {
  const canvas = document.getElementById("confetti-canvas");
  if (!canvas) return;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  canvas.style.display = "block";
  const ctx = canvas.getContext("2d");
  const colors = ["#6366f1","#22c55e","#f59e0b","#ef4444","#8b5cf6","#06b6d4","#f97316","#ec4899"];
  const pieces = Array.from({length: 160}, () => ({
    x: Math.random() * canvas.width,
    y: -10 - Math.random() * canvas.height * 0.4,
    w: 7 + Math.random() * 9,
    h: 4 + Math.random() * 6,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI * 2,
    vx: (Math.random() - 0.5) * 5,
    vy: 1.5 + Math.random() * 4,
    vr: (Math.random() - 0.5) * 0.2,
    alpha: 1,
  }));
  let start = null;
  function draw(ts) {
    if (!start) start = ts;
    const elapsed = ts - start;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let any = false;
    for (const p of pieces) {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.vy += 0.07;
      if (elapsed > 2200) p.alpha = Math.max(0, p.alpha - 0.02);
      if (p.alpha > 0.01 && p.y < canvas.height + 20) {
        any = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
    }
    if (any) requestAnimationFrame(draw);
    else { canvas.style.display = "none"; ctx.clearRect(0, 0, canvas.width, canvas.height); }
  }
  requestAnimationFrame(draw);
}

function localStorageOk() {
  try { localStorage.setItem("__ls_test", "1"); localStorage.removeItem("__ls_test"); return true; }
  catch { return false; }
}

function saveQuizSession() {
  if (!currentQuizListId || currentQuizListId < 0) return;
  if (!localStorageOk()) return;
  const remaining = quizItems.slice(quizIndex).map(i => i.id);
  if (!remaining.length) { clearQuizSession(currentQuizListId); return; }
  const sel = document.getElementById("quiz-list-select");
  const listName = sel.options[sel.selectedIndex]?.text || "";
  localStorage.setItem(`quiz_resume_${currentQuizListId}`, JSON.stringify({
    remainingIds: remaining,
    listName,
    mode: quizMode,
    direction: quizDirection,
    includeLearned: document.getElementById("quiz-include-learned").checked
  }));
}

function getAllSavedSessions() {
  const sessions = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("quiz_resume_")) {
      const listId = key.replace("quiz_resume_", "");
      const session = loadQuizSession(listId);
      if (session && session.remainingIds && session.remainingIds.length > 0) {
        sessions.push({ listId, session });
      }
    }
  }
  return sessions;
}

function renderOpenSessions() {
  const container = document.getElementById("quiz-open-sessions");
  if (!container) return;

  const dbg = document.getElementById("quiz-debug");
  if (dbg) {
    const lsOk = localStorageOk();
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("quiz_resume_")) keys.push(k);
    }
    dbg.style.display = "block";
    dbg.textContent = `localStorage: ${lsOk ? "✓ verfügbar" : "✗ GESPERRT"} | gespeicherte Sitzungen: ${keys.length > 0 ? keys.join(", ") : "keine"}`;
  }

  const sessions = getAllSavedSessions();
  if (!sessions.length) { container.innerHTML = ""; return; }
  container.innerHTML = `
    <div class="open-sessions-banner">
      <div class="open-sessions-title">📌 Offene Lerneinheiten</div>
      ${sessions.map(({ listId, session }) => `
        <div class="session-item">
          <div class="session-info">
            <span class="session-name">${esc(session.listName || "Liste #" + listId)}</span>
            <span class="session-remaining">${session.remainingIds.length} Vokabeln noch offen</span>
          </div>
          <div class="session-actions">
            <button class="btn btn-primary" onclick="resumeSession('${listId}')">Weitermachen →</button>
            <button class="btn btn-ghost" onclick="discardSession('${listId}')">✕</button>
          </div>
        </div>`).join("")}
    </div>`;
}

async function resumeSession(listId) {
  const sel = document.getElementById("quiz-list-select");
  sel.value = listId;
  await updateQuizInfo();
  startQuiz(true);
}

function discardSession(listId) {
  clearQuizSession(listId);
  renderOpenSessions();
  updateQuizInfo();
}

function loadQuizSession(listId) {
  try { return JSON.parse(localStorage.getItem(`quiz_resume_${listId}`)); } catch { return null; }
}

function clearQuizSession(listId) {
  if (listId) localStorage.removeItem(`quiz_resume_${listId}`);
}

async function loadQuizSetup(preselectedListId) {
  document.getElementById("quiz-setup").classList.remove("hidden");
  document.getElementById("quiz-running").classList.add("hidden");
  document.getElementById("quiz-results").classList.add("hidden");
  renderOpenSessions();
  try {
    const lists = await API.get(`/api/lists?lang=${currentLang}`);
    const sel = document.getElementById("quiz-list-select");
    sel.innerHTML = '<option value="">– Liste wählen –</option>' +
      lists.map(l => `<option value="${l.id}">${esc(l.name)} (${LANG[l.lang_from]}→${LANG[l.lang_to]})</option>`).join("");
    if (preselectedListId) sel.value = preselectedListId;
    else if (currentQuizListId && currentQuizListId > 0) sel.value = currentQuizListId;
    updateQuizInfo();
    sel.addEventListener("change", updateQuizInfo);
  } catch (e) {}
}

async function updateQuizInfo() {
  const listId = document.getElementById("quiz-list-select").value;
  const includeLearned = document.getElementById("quiz-include-learned").checked;
  const info = document.getElementById("quiz-setup-info");
  if (!listId) { info.textContent = ""; return; }
  try {
    const items = await API.get(`/api/quiz/${listId}?include_learned=${includeLearned}`);
    info.textContent = `${items.length} Vokabel${items.length !== 1 ? "n" : ""} verfügbar`;
  } catch (e) { info.textContent = ""; }
}

document.getElementById("quiz-include-learned").addEventListener("change", updateQuizInfo);

async function startQuiz(resume = false) {
  const listId = document.getElementById("quiz-list-select").value;
  if (!listId) { toast("Bitte eine Liste wählen.", "error"); return; }

  currentQuizListId = parseInt(listId);
  const modeEl = document.querySelector('input[name="quiz-mode"]:checked');
  quizMode = modeEl ? modeEl.value : "flashcard";
  quizDirection = document.getElementById("quiz-direction").value;
  const includeLearned = document.getElementById("quiz-include-learned").checked;

  try {
    let allItems = await API.get(`/api/quiz/${listId}?include_learned=${includeLearned}`);
    if (!allItems.length) { toast("Keine Vokabeln für das Quiz verfügbar.", "error"); return; }

    // Lückentext-Modus: nur Vokabeln mit Beispielsatz und [[...]]-Marker verwenden
    if (quizMode === "cloze") {
      const withSentence = allItems.filter(i => i.example_sentence && i.example_sentence.includes('[['));
      if (!withSentence.length) {
        toast("Für den Lückentext-Modus brauchst du erst Beispielsätze. Klick in der Liste auf 💬 bei einigen Vokabeln.", "error");
        return;
      }
      allItems = withSentence;
    }

    const session = resume ? loadQuizSession(listId) : null;
    if (session && session.remainingIds && session.remainingIds.length > 0) {
      quizMode = session.mode || quizMode;
      quizDirection = session.direction || quizDirection;
      const modeRadio = document.querySelector(`input[name="quiz-mode"][value="${quizMode}"]`);
      if (modeRadio) modeRadio.checked = true;
      document.getElementById("quiz-direction").value = quizDirection;
      const itemMap = Object.fromEntries(allItems.map(i => [i.id, i]));
      quizItems = session.remainingIds.map(id => itemMap[id]).filter(Boolean);
      if (!quizItems.length) { toast("Alle Vokabeln dieser Sitzung bereits bearbeitet.", "error"); clearQuizSession(currentQuizListId); return; }
    } else {
      quizItems = allItems;
      clearQuizSession(currentQuizListId);
    }

    quizIndex = 0; quizCorrect = 0; quizWrong = 0; quizSessionResults = [];

    try {
      const sd = await API.get("/api/streak");
      dailyAnswersToday = sd.today || 0;
      dailyGoalCelebrated = dailyAnswersToday >= DAILY_GOAL;
    } catch(e) {}
    updateDailyProgress();

    if (!localStorageOk()) {
      toast("⚠️ Browser-Speicher gesperrt – Sitzung kann nicht gespeichert werden. Safari-Einstellungen prüfen.", "error");
    } else {
      saveQuizSession();
    }

    document.getElementById("quiz-setup").classList.add("hidden");
    document.getElementById("quiz-running").classList.remove("hidden");
    document.getElementById("quiz-results").classList.add("hidden");

    updateScoreDisplay();
    showCard();
  } catch (e) { toast("Fehler: " + e.message, "error"); }
}

function getEffectiveMode(item) {
  if (quizMode !== "mix") return quizMode;
  const currentItem = item || quizItems[quizIndex];
  const modes = ["flashcard", "multiple_choice", "typein"];
  if (currentItem && currentItem.example_sentence && currentItem.example_sentence.includes('[[')) {
    modes.push("cloze");
  }
  return modes[Math.floor(Math.random() * modes.length)];
}

function getDirection(item) {
  let dir = quizDirection;
  if (dir === "random") dir = Math.random() > 0.5 ? "forward" : "backward";
  return dir === "forward"
    ? { question: item.word, answer: item.translation, qLang: item.lang_from, aLang: item.lang_to, answerField: "translation" }
    : { question: item.translation, answer: item.word, qLang: item.lang_to, aLang: item.lang_from, answerField: "word" };
}

function showCard() {
  saveQuizSession();
  if (quizIndex >= quizItems.length) { showResults(); return; }

  const item = quizItems[quizIndex];
  let effectiveMode = getEffectiveMode(item);
  // Lückentext nur wenn Beispielsatz vorhanden, sonst auf Karteikarte zurückfallen
  if (effectiveMode === "cloze" && !item.example_sentence) effectiveMode = "flashcard";
  currentCardMode = effectiveMode;
  const { question, answer, qLang, aLang, answerField } = getDirection(item);

  const total = quizItems.length;
  const pct = (quizIndex / total) * 100;
  document.getElementById("quiz-progress-fill").style.width = pct + "%";
  document.getElementById("quiz-progress-label").textContent = `${quizIndex + 1} / ${total}`;

  document.querySelectorAll(".quiz-mode").forEach(m => m.classList.remove("active"));

  if (effectiveMode === "flashcard") {
    showFlashcard(item, question, answer, qLang, aLang);
  } else if (effectiveMode === "multiple_choice") {
    showMultipleChoice(item, question, answer, qLang, answerField);
  } else if (effectiveMode === "cloze") {
    showCloze(item);
  } else {
    showTypein(item, question, answer, qLang, aLang);
  }
}

/* Flashcard */
function showFlashcard(item, question, answer, qLang, aLang) {
  document.getElementById("mode-flashcard").classList.add("active");
  cardFlipped = false;
  const fc = document.getElementById("flashcard");
  fc.classList.remove("flipped");
  document.getElementById("fc-lang-front").textContent = LANG[qLang] || qLang || "";
  document.getElementById("fc-word").textContent = question;
  document.getElementById("fc-lang-back").textContent = LANG[aLang] || aLang || "";
  document.getElementById("fc-answer").textContent = answer;
  document.getElementById("fc-buttons").classList.add("hidden");
  // Beispielsatz-Button — immer sichtbar
  const exBtn = document.getElementById("fc-example-btn");
  const exBox = document.getElementById("fc-example-box");
  exBox.style.display = "none";
  exBox.innerHTML = "";
  exBtn.style.display = "inline-flex";
  exBtn.disabled = false;
  exBtn.dataset.itemId = item.id;
  if (item.example_sentence) {
    exBtn.textContent = "💬 Beispielsatz";
    exBtn.dataset.sentence = item.example_sentence;
    exBtn.dataset.sentenceDe = item.example_sentence_de || "";
  } else {
    exBtn.textContent = "💬 Beispielsatz erstellen";
    exBtn.dataset.sentence = "";
    exBtn.dataset.sentenceDe = "";
  }
}

function flipCard() {
  if (cardFlipped) return;
  cardFlipped = true;
  document.getElementById("flashcard").classList.add("flipped");
  setTimeout(() => document.getElementById("fc-buttons").classList.remove("hidden"), 350);
}

async function toggleFlashcardExample() {
  const btn = document.getElementById("fc-example-btn");
  const box = document.getElementById("fc-example-box");
  // Box ist sichtbar → ausblenden
  if (box.style.display === "block") {
    box.style.display = "none";
    btn.textContent = btn.dataset.sentence ? "💬 Beispielsatz" : "💬 Beispielsatz erstellen";
    return;
  }
  // Kein Satz vorhanden → erst generieren
  if (!btn.dataset.sentence) {
    const itemId = parseInt(btn.dataset.itemId);
    btn.disabled = true;
    btn.textContent = "⏳ Wird generiert...";
    try {
      const result = await API.post(`/api/items/${itemId}/example`, {});
      btn.dataset.sentence = result.example_sentence || "";
      btn.dataset.sentenceDe = result.example_sentence_de || "";
      // auch im aktuellen quizItems-Array merken, falls die Karte nochmal kommt
      const item = quizItems.find(i => i.id === itemId);
      if (item) {
        item.example_sentence = result.example_sentence;
        item.example_sentence_de = result.example_sentence_de;
      }
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "💬 Beispielsatz erstellen";
      toast("Fehler beim Generieren: " + e.message, "error");
      return;
    }
    btn.disabled = false;
  }
  // Satz anzeigen
  const sentence = btn.dataset.sentence;
  const sentenceDe = btn.dataset.sentenceDe;
  const formatted = esc(sentence).replace(/\[\[(.+?)\]\]/g, '<strong>$1</strong>');
  box.innerHTML = `<span class="example-sentence">${formatted}</span>${sentenceDe ? `<span class="example-de"> — ${esc(sentenceDe)}</span>` : ""}`;
  box.style.display = "block";
  btn.textContent = "💬 Verstecken";
}

function fcAnswer(correct) {
  const item = quizItems[quizIndex];
  quizSessionResults.push({ id: item.id, word: item.word, translation: item.translation, correct });
  recordAnswer(item.id, correct, currentCardMode);
  dailyAnswersToday++; updateDailyProgress();
  if (correct) quizCorrect++; else quizWrong++;
  updateScoreDisplay();
  quizIndex++;
  showCard();
}

/* Multiple Choice */
function showMultipleChoice(item, question, answer, qLang, answerField) {
  document.getElementById("mode-multiple-choice").classList.add("active");
  document.getElementById("mc-lang").textContent = LANG[qLang] || qLang || "";
  document.getElementById("mc-word").textContent = question;

  const field = answerField || "translation";
  let options;
  if (field === "translation" && item.mc_options && item.mc_options.length > 0) {
    // Backend mc_options contains translations (German) — only valid for forward direction
    options = item.mc_options.slice();
  } else {
    // Backward direction or no mc_options: build distractors from quiz pool using correct field
    const distractors = quizItems
      .filter(i => i.id !== item.id)
      .map(i => i[field])
      .filter(v => v && v !== answer);
    const shuffled = distractors.sort(() => Math.random() - 0.5);
    options = [...shuffled.slice(0, 3), answer].sort(() => Math.random() - 0.5);
  }

  const container = document.getElementById("mc-options");
  container.innerHTML = "";
  options.forEach(opt => {
    const btn = document.createElement("button");
    btn.className = "mc-btn";
    btn.textContent = opt;
    btn.dataset.opt = opt;
    btn.dataset.answer = answer;
    btn.addEventListener("click", function() { mcAnswer(this); });
    container.appendChild(btn);
  });
}

function mcAnswer(btn) {
  const chosen = btn.dataset.opt;
  const correct = btn.dataset.answer;
  document.querySelectorAll(".mc-btn").forEach(b => {
    b.disabled = true;
    if (b.dataset.opt === correct) b.classList.add("correct");
    if (b === btn && chosen !== correct) b.classList.add("wrong");
  });
  const isCorrect = chosen === correct;
  const item = quizItems[quizIndex];
  quizSessionResults.push({ id: item.id, word: item.word, translation: item.translation, correct: isCorrect });
  recordAnswer(item.id, isCorrect, currentCardMode);
  dailyAnswersToday++; updateDailyProgress();
  if (isCorrect) quizCorrect++; else quizWrong++;
  updateScoreDisplay();
  setTimeout(() => { quizIndex++; showCard(); }, 1000);
}

/* Type-in */
function showTypein(item, question, answer, qLang, aLang) {
  document.getElementById("mode-typein").classList.add("active");
  document.getElementById("ti-lang").textContent = (LANG[qLang] || qLang || "") + " → " + (LANG[aLang] || aLang || "");
  document.getElementById("ti-word").textContent = question;
  const input = document.getElementById("ti-input");
  input.value = "";
  input.disabled = false;
  document.getElementById("ti-feedback").classList.add("hidden");
  document.getElementById("ti-next-btn").classList.add("hidden");
  setTimeout(() => input.focus(), 50);
  input._answer = answer;
  input._itemId = item.id;
}

function checkTypein() {
  const input = document.getElementById("ti-input");
  const userVal = input.value.trim().toLowerCase();
  const correct = (input._answer || "").toLowerCase();
  const isCorrect = userVal === correct;
  const item = quizItems[quizIndex];

  input.disabled = true;
  const feedback = document.getElementById("ti-feedback");
  feedback.classList.remove("hidden", "correct", "wrong");
  feedback.classList.add(isCorrect ? "correct" : "wrong");
  feedback.textContent = isCorrect ? "✓ Richtig!" : `✗ Falsch. Richtig wäre: ${input._answer}`;

  quizSessionResults.push({ id: item.id, word: item.word, translation: item.translation, correct: isCorrect });
  recordAnswer(input._itemId, isCorrect, currentCardMode);
  dailyAnswersToday++; updateDailyProgress();
  if (isCorrect) quizCorrect++; else quizWrong++;
  updateScoreDisplay();
  document.getElementById("ti-next-btn").classList.remove("hidden");
}

function nextCard() { quizIndex++; showCard(); }

/* Cloze */
function showCloze(item) {
  // Guard: if no valid [[...]] marker, fall back to flashcard
  const matchResult = item.example_sentence && item.example_sentence.match(/\[\[(.+?)\]\]/);
  if (!matchResult) {
    currentCardMode = "flashcard";
    const { question, answer, qLang, aLang } = getDirection(item);
    showFlashcard(item, question, answer, qLang, aLang);
    return;
  }

  document.getElementById("mode-cloze").classList.add("active");
  const sentenceHtml = item.example_sentence
    .replace(/\[\[.+?\]\]/g, '<span class="cloze-blank">___</span>');
  document.getElementById("cloze-sentence").innerHTML = sentenceHtml;
  document.getElementById("cloze-translation").textContent = item.example_sentence_de || "";
  const input = document.getElementById("cloze-input");
  input.value = "";
  input.disabled = false;
  document.getElementById("cloze-feedback").classList.add("hidden");
  document.getElementById("cloze-next-btn").classList.add("hidden");
  input._answer = matchResult[1];
  input._itemId = item.id;
  setTimeout(() => input.focus(), 50);
}

function checkCloze() {
  const input = document.getElementById("cloze-input");
  const userVal = input.value.trim().toLowerCase();
  const correct = (input._answer || "").toLowerCase();
  const isCorrect = userVal === correct;
  const item = quizItems[quizIndex];

  input.disabled = true;
  const feedback = document.getElementById("cloze-feedback");
  feedback.classList.remove("hidden", "correct", "wrong");
  feedback.classList.add(isCorrect ? "correct" : "wrong");
  feedback.textContent = isCorrect ? "✓ Richtig!" : `✗ Falsch. Richtig wäre: ${input._answer}`;

  quizSessionResults.push({ id: item.id, word: item.word, translation: item.translation, correct: isCorrect });
  recordAnswer(input._itemId, isCorrect, "cloze");
  dailyAnswersToday++; updateDailyProgress();
  if (isCorrect) quizCorrect++; else quizWrong++;
  updateScoreDisplay();
  document.getElementById("cloze-next-btn").classList.remove("hidden");
}

/* Shared */
function updateScoreDisplay() {
  document.getElementById("score-correct").textContent = quizCorrect + " ✓";
  document.getElementById("score-wrong").textContent = quizWrong + " ✗";
}

async function recordAnswer(itemId, correct, mode) {
  try {
    const result = await API.post("/api/quiz/answer", { item_id: itemId, correct, mode: mode || "" });
    if (result.learned) {
      const item = quizItems.find(i => i.id === itemId);
      if (item) {
        toast(`⭐ "${item.word}" gelernt!`, "success");
        const sr = quizSessionResults.slice().reverse().find(r => r.id === itemId);
        if (sr) sr.newlyLearned = true;
      }
    }
    if (result.daily_goal_reached && !dailyGoalCelebrated) {
      dailyGoalCelebrated = true;
      launchConfetti();
      toast("🎉 Tagesziel erreicht! 50 Vokabeln heute geschafft!", "success");
    }
  } catch (e) {}
}

function showResults() {
  document.getElementById("quiz-running").classList.add("hidden");
  document.getElementById("quiz-results").classList.remove("hidden");
  const total = quizCorrect + quizWrong;
  const pct = total > 0 ? Math.round((quizCorrect / total) * 100) : 0;
  document.getElementById("res-correct").textContent = quizCorrect;
  document.getElementById("res-wrong").textContent = quizWrong;
  document.getElementById("res-pct").textContent = pct + "%";
  document.getElementById("results-icon").textContent = pct >= 80 ? "🎉" : pct >= 50 ? "👍" : "💪";
  document.getElementById("results-title").textContent = pct >= 80 ? "Ausgezeichnet!" : pct >= 50 ? "Gut gemacht!" : "Weiter üben!";

  const remaining = quizItems.length - quizIndex;
  if (remaining === 0) clearQuizSession(currentQuizListId);
  document.getElementById("results-subtitle").textContent = remaining > 0
    ? `${total} von ${quizItems.length} Vokabeln bearbeitet`
    : `Alle ${quizItems.length} Vokabeln bearbeitet`;

  const listEl = document.getElementById("results-word-list");
  listEl.innerHTML = quizSessionResults.map(r => `
    <div class="result-word-row ${r.correct ? "correct" : "wrong"}">
      <span class="result-mark">${r.correct ? "✓" : "✗"}</span>
      <span class="result-word">${esc(r.word)}</span>
      <span class="result-arrow">→</span>
      <span class="result-trans">${esc(r.translation)}</span>
      ${r.newlyLearned ? '<span class="result-learned-badge">⭐ Gelernt</span>' : ""}
    </div>`).join("");
}

function endQuiz() {
  if (quizSessionResults.length > 0) {
    showResults();
  } else {
    backToSetup();
  }
}

function backToSetup() {
  document.getElementById("quiz-running").classList.add("hidden");
  document.getElementById("quiz-results").classList.add("hidden");
  document.getElementById("quiz-setup").classList.remove("hidden");
  renderOpenSessions();
  updateQuizInfo();
}

/* ── Utilities ────────────────────────────────────────────────────────── */
function esc(str) {
  return String(str || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

/* ── Init ─────────────────────────────────────────────────────────────── */
loadDashboard();
