from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional
import sqlite3
import os
import random
import json
from datetime import date, timedelta
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.getenv("DATA_DIR", os.path.join(BASE_DIR, "data"))
DB_PATH = os.path.join(DATA_DIR, "vocablearner.db")
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")

load_dotenv(os.path.join(BASE_DIR, ".env"))

LANG_NAMES = {"de": "Deutsch", "en": "Englisch", "es": "Spanisch"}


def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = get_db()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS vocabulary_lists (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            lang_from TEXT NOT NULL,
            lang_to TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS vocabulary_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            list_id INTEGER NOT NULL REFERENCES vocabulary_lists(id) ON DELETE CASCADE,
            word TEXT NOT NULL,
            translation TEXT NOT NULL,
            learned INTEGER DEFAULT 0,
            starred INTEGER DEFAULT 0,
            correct_count INTEGER DEFAULT 0,
            incorrect_count INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            extracted_text TEXT,
            lang TEXT DEFAULT 'en',
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS daily_stats (
            date TEXT PRIMARY KEY,
            answers_count INTEGER DEFAULT 0
        );
    """)
    # Migrations
    for stmt in [
        "ALTER TABLE documents ADD COLUMN lang TEXT DEFAULT 'en'",
        "ALTER TABLE vocabulary_items ADD COLUMN correct_flashcard INTEGER DEFAULT 0",
        "ALTER TABLE vocabulary_items ADD COLUMN correct_mc INTEGER DEFAULT 0",
        "ALTER TABLE vocabulary_items ADD COLUMN correct_typein INTEGER DEFAULT 0",
        "ALTER TABLE vocabulary_items ADD COLUMN review_interval INTEGER DEFAULT 0",
        "ALTER TABLE vocabulary_items ADD COLUMN ease_factor REAL DEFAULT 2.5",
        "ALTER TABLE vocabulary_items ADD COLUMN next_review TEXT DEFAULT NULL",
        "ALTER TABLE vocabulary_items ADD COLUMN example_sentence TEXT DEFAULT NULL",
        "ALTER TABLE vocabulary_items ADD COLUMN example_sentence_de TEXT DEFAULT NULL",
        "ALTER TABLE vocabulary_items ADD COLUMN correct_cloze INTEGER DEFAULT 0",
    ]:
        try:
            conn.execute(stmt)
            conn.commit()
        except Exception:
            pass
    conn.close()


app = FastAPI(title="VocabLearner")
init_db()


# ── Models ──────────────────────────────────────────────────────────────────

class ListCreate(BaseModel):
    name: str
    lang_from: str
    lang_to: str

class ItemCreate(BaseModel):
    list_id: int
    word: str
    translation: str

class ItemUpdate(BaseModel):
    learned: Optional[int] = None
    starred: Optional[int] = None
    word: Optional[str] = None
    translation: Optional[str] = None

class AnswerRecord(BaseModel):
    item_id: int
    correct: bool
    mode: Optional[str] = ""


# ── Lists ────────────────────────────────────────────────────────────────────

@app.get("/api/lists")
def get_lists(lang: str = ""):
    conn = get_db()
    if lang:
        rows = conn.execute("""
            SELECT l.*,
                   COUNT(i.id) as total,
                   COALESCE(SUM(i.learned), 0) as learned_count
            FROM vocabulary_lists l
            LEFT JOIN vocabulary_items i ON l.id = i.list_id
            WHERE l.lang_from = ? OR l.lang_to = ?
            GROUP BY l.id
            ORDER BY l.created_at DESC
        """, (lang, lang)).fetchall()
    else:
        rows = conn.execute("""
            SELECT l.*,
                   COUNT(i.id) as total,
                   COALESCE(SUM(i.learned), 0) as learned_count
            FROM vocabulary_lists l
            LEFT JOIN vocabulary_items i ON l.id = i.list_id
            GROUP BY l.id
            ORDER BY l.created_at DESC
        """).fetchall()
    conn.close()
    result = []
    for r in rows:
        d = dict(r)
        d["lang_from_name"] = LANG_NAMES.get(d["lang_from"], d["lang_from"])
        d["lang_to_name"] = LANG_NAMES.get(d["lang_to"], d["lang_to"])
        result.append(d)
    return result


@app.post("/api/lists")
def create_list(data: ListCreate):
    conn = get_db()
    cur = conn.execute(
        "INSERT INTO vocabulary_lists (name, lang_from, lang_to) VALUES (?, ?, ?)",
        (data.name.strip(), data.lang_from, data.lang_to)
    )
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return {"id": new_id, "name": data.name, "lang_from": data.lang_from, "lang_to": data.lang_to, "total": 0, "learned_count": 0}


@app.delete("/api/lists/{list_id}")
def delete_list(list_id: int):
    conn = get_db()
    conn.execute("DELETE FROM vocabulary_lists WHERE id = ?", (list_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


# ── Items ────────────────────────────────────────────────────────────────────

@app.get("/api/lists/{list_id}/items")
def get_items(list_id: int):
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM vocabulary_items WHERE list_id = ? ORDER BY created_at DESC",
        (list_id,)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/api/items")
def add_item(data: ItemCreate):
    if not data.word.strip() or not data.translation.strip():
        raise HTTPException(status_code=400, detail="Wort und Übersetzung dürfen nicht leer sein.")
    conn = get_db()
    existing = conn.execute(
        "SELECT id FROM vocabulary_items WHERE list_id = ? AND LOWER(word) = LOWER(?)",
        (data.list_id, data.word.strip())
    ).fetchone()
    if existing:
        conn.close()
        return {"duplicate": True, "id": existing["id"]}
    cur = conn.execute(
        "INSERT INTO vocabulary_items (list_id, word, translation) VALUES (?, ?, ?)",
        (data.list_id, data.word.strip(), data.translation.strip())
    )
    conn.commit()
    new_id = cur.lastrowid
    conn.close()
    return {"id": new_id, "list_id": data.list_id, "word": data.word, "translation": data.translation, "learned": 0, "starred": 0, "correct_count": 0, "incorrect_count": 0, "duplicate": False}


@app.put("/api/items/{item_id}")
def update_item(item_id: int, data: ItemUpdate):
    fields = {k: v for k, v in data.model_dump().items() if v is not None}
    if not fields:
        return {"ok": True}
    set_clause = ", ".join(f"{k} = ?" for k in fields)
    conn = get_db()
    conn.execute(
        f"UPDATE vocabulary_items SET {set_clause} WHERE id = ?",
        (*fields.values(), item_id)
    )
    conn.commit()
    conn.close()
    return {"ok": True}


@app.delete("/api/items/{item_id}")
def delete_item(item_id: int):
    conn = get_db()
    conn.execute("DELETE FROM vocabulary_items WHERE id = ?", (item_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


@app.post("/api/quiz/answer")
def record_answer(data: AnswerRecord):
    mode_col = {"flashcard": "correct_flashcard", "multiple_choice": "correct_mc", "typein": "correct_typein", "cloze": "correct_cloze"}.get(data.mode or "")
    conn = get_db()
    newly_learned = False

    if data.correct:
        conn.execute("UPDATE vocabulary_items SET correct_count = correct_count + 1 WHERE id = ?", (data.item_id,))
        if mode_col:
            conn.execute(f"UPDATE vocabulary_items SET {mode_col} = 1 WHERE id = ?", (data.item_id,))
    else:
        conn.execute("UPDATE vocabulary_items SET incorrect_count = incorrect_count + 1 WHERE id = ?", (data.item_id,))

    row = conn.execute(
        "SELECT correct_flashcard, correct_mc, correct_typein, correct_cloze, learned, review_interval, ease_factor, correct_count FROM vocabulary_items WHERE id = ?",
        (data.item_id,)
    ).fetchone()

    if row:
        if data.correct and not row["learned"]:
            modes_correct = (row["correct_flashcard"] or 0) + (row["correct_mc"] or 0) + (row["correct_typein"] or 0) + (row["correct_cloze"] or 0)
            if modes_correct >= 2:
                conn.execute("UPDATE vocabulary_items SET learned = 1 WHERE id = ?", (data.item_id,))
                newly_learned = True

        if data.correct or (row["correct_count"] or 0) > 0:
            interval = row["review_interval"] or 0
            ease = row["ease_factor"] or 2.5
            if data.correct:
                new_interval = 1 if interval <= 0 else (3 if interval == 1 else round(interval * ease))
                new_ease = ease
            else:
                new_interval = 1
                new_ease = max(1.3, round(ease - 0.2, 2))
            next_review = (date.today() + timedelta(days=new_interval)).isoformat()
            conn.execute(
                "UPDATE vocabulary_items SET review_interval = ?, ease_factor = ?, next_review = ? WHERE id = ?",
                (new_interval, new_ease, next_review, data.item_id)
            )

    conn.execute("""
        INSERT INTO daily_stats (date, answers_count) VALUES (?, 1)
        ON CONFLICT(date) DO UPDATE SET answers_count = answers_count + 1
    """, (date.today().isoformat(),))

    day_row = conn.execute(
        "SELECT answers_count FROM daily_stats WHERE date = ?", (date.today().isoformat(),)
    ).fetchone()
    day_count = day_row["answers_count"] if day_row else 0

    conn.commit()
    conn.close()
    return {"ok": True, "learned": newly_learned, "daily_goal_reached": day_count >= DAILY_GOAL}


# ── Example Sentences ────────────────────────────────────────────────────────

@app.post("/api/items/{item_id}/example")
def generate_example(item_id: int):
    api_key = os.getenv("ANTHROPIC_API_KEY", "")
    if not api_key:
        raise HTTPException(status_code=400, detail="Kein API-Key konfiguriert.")

    conn = get_db()
    row = conn.execute(
        """SELECT i.word, i.translation, l.lang_to
           FROM vocabulary_items i
           JOIN vocabulary_lists l ON i.list_id = l.id
           WHERE i.id = ?""", (item_id,)
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404)

    word, translation, lang_to = row["word"], row["translation"], row["lang_to"]
    conn.close()

    try:
        import anthropic
        client = anthropic.Anthropic(api_key=api_key)

        if lang_to == "en":
            lang_label = "englischen"
        elif lang_to == "es":
            lang_label = "spanischen"
        else:
            lang_label = LANG_NAMES.get(lang_to, lang_to) + "en"
        lang_name = LANG_NAMES.get(lang_to, lang_to)

        prompt = f"""Erstelle einen kurzen Beispielsatz für dieses Vokabelpaar:
Wort: {word}
Bedeutung: {translation}

Regeln:
- Schreibe einen natürlichen {lang_label} Satz (5–12 Wörter)
- Verwende das Wort exakt so wie es oben steht (keine Konjugation, keine Abwandlung)
- Markiere das Wort im Satz mit [[doppelten eckigen Klammern]]
- Zweite Zeile: deutsche Übersetzung des ganzen Satzes
- Nur diese zwei Zeilen, kein weiterer Text

Format:
SATZ: <{lang_name.lower()}er satz mit [[{word}]]>
DE: <deutsche übersetzung>"""

        message = client.messages.create(
            model="claude-haiku-4-5-20251001",
            max_tokens=150,
            messages=[{"role": "user", "content": prompt}]
        )

        raw = message.content[0].text.strip()
        sentence, sentence_de = "", ""
        for line in raw.splitlines():
            line = line.strip()
            if line.startswith("SATZ:"):
                sentence = line[5:].strip()
            elif line.startswith("DE:"):
                sentence_de = line[3:].strip()

        if not sentence or "[[" not in sentence:
            raise HTTPException(status_code=500, detail="Beispielsatz konnte nicht generiert werden.")

        conn = get_db()
        conn.execute(
            "UPDATE vocabulary_items SET example_sentence = ?, example_sentence_de = ? WHERE id = ?",
            (sentence, sentence_de, item_id)
        )
        conn.commit()
        conn.close()

        return {"example_sentence": sentence, "example_sentence_de": sentence_de}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Quiz ─────────────────────────────────────────────────────────────────────

@app.get("/api/quiz/{list_id}")
def get_quiz_items(list_id: int, include_learned: bool = False):
    conn = get_db()
    query = """SELECT i.*, l.lang_from, l.lang_to
               FROM vocabulary_items i
               JOIN vocabulary_lists l ON i.list_id = l.id
               WHERE i.list_id = ?"""
    params = [list_id]
    if not include_learned:
        query += " AND i.learned = 0"
    rows = conn.execute(query, params).fetchall()
    items = [dict(r) for r in rows]
    random.shuffle(items)

    # For each item fetch 3 wrong distractors for multiple choice
    all_translations = conn.execute(
        "SELECT id, translation FROM vocabulary_items WHERE list_id = ?", (list_id,)
    ).fetchall()
    conn.close()

    trans_pool = [dict(r) for r in all_translations]

    for item in items:
        wrong = [t["translation"] for t in trans_pool if t["id"] != item["id"]]
        random.shuffle(wrong)
        options = wrong[:3] + [item["translation"]]
        random.shuffle(options)
        item["mc_options"] = options

    return items


# ── PDF Upload ────────────────────────────────────────────────────────────────

@app.post("/api/upload-pdf")
async def upload_pdf(file: UploadFile = File(...), lang: str = "en"):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Nur PDF-Dateien erlaubt.")
    try:
        import pdfplumber
        content = await file.read()
        tmp = f"/tmp/vl_{file.filename}"
        with open(tmp, "wb") as f:
            f.write(content)

        text = ""
        with pdfplumber.open(tmp) as pdf:
            for page in pdf.pages:
                page_text = page.extract_text()
                if page_text:
                    text += page_text + "\n"
        os.remove(tmp)

        conn = get_db()
        cur = conn.execute(
            "INSERT INTO documents (filename, extracted_text, lang) VALUES (?, ?, ?)",
            (file.filename, text, lang)
        )
        conn.commit()
        doc_id = cur.lastrowid
        conn.close()

        return {"id": doc_id, "filename": file.filename, "text": text, "lang": lang}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/documents")
def get_documents(lang: str = ""):
    conn = get_db()
    if lang:
        rows = conn.execute(
            "SELECT id, filename, lang, uploaded_at, LENGTH(extracted_text) as chars FROM documents WHERE lang = ? ORDER BY uploaded_at DESC",
            (lang,)
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT id, filename, lang, uploaded_at, LENGTH(extracted_text) as chars FROM documents ORDER BY uploaded_at DESC"
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.get("/api/learned")
def get_learned(lang: str = ""):
    conn = get_db()
    if lang:
        rows = conn.execute("""
            SELECT i.word, i.translation, i.correct_count, i.incorrect_count,
                   l.name as list_name, l.lang_from, l.lang_to
            FROM vocabulary_items i
            JOIN vocabulary_lists l ON i.list_id = l.id
            WHERE i.learned = 1 AND (l.lang_from = ? OR l.lang_to = ?)
            ORDER BY l.name, i.word
        """, (lang, lang)).fetchall()
    else:
        rows = conn.execute("""
            SELECT i.word, i.translation, i.correct_count, i.incorrect_count,
                   l.name as list_name, l.lang_from, l.lang_to
            FROM vocabulary_items i
            JOIN vocabulary_lists l ON i.list_id = l.id
            WHERE i.learned = 1
            ORDER BY l.name, i.word
        """).fetchall()
    conn.close()
    result = []
    for r in rows:
        d = dict(r)
        d["lang_from_name"] = LANG_NAMES.get(d["lang_from"], d["lang_from"])
        d["lang_to_name"] = LANG_NAMES.get(d["lang_to"], d["lang_to"])
        result.append(d)
    return result


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404)
    return dict(row)


@app.delete("/api/documents/{doc_id}")
def delete_document(doc_id: int):
    conn = get_db()
    conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


# ── AI Extraction ─────────────────────────────────────────────────────────────

class ExtractRequest(BaseModel):
    text: str
    lang_from: str  # language of the text (en or es)
    lang_to: str    # translation target, usually de

@app.post("/api/extract-vocab")
def extract_vocab(data: ExtractRequest):
    api_key = os.getenv("ANTHROPIC_API_KEY", "")
    if not api_key or api_key == "HIER_DEINEN_NEUEN_KEY_EINTRAGEN":
        raise HTTPException(status_code=400, detail="Kein API-Key konfiguriert.")

    try:
        import anthropic
        client = anthropic.Anthropic(api_key=api_key)

        lang_names = {"de": "Deutsch", "en": "Englisch", "es": "Spanisch"}
        lang_from_name = lang_names.get(data.lang_from, data.lang_from)
        lang_to_name = lang_names.get(data.lang_to, data.lang_to)

        # For vocab lists we need more tokens; for text 6000 chars is enough
        text_snippet = data.text[:12000]

        prompt = f"""Du bist ein Sprachlernassistent für einen deutschen Muttersprachler, der {lang_from_name} lernt.

SCHRITT 1 – Erkenne den Texttyp und schreibe in die erste Zeile entweder:
TYPE:vocab_list
oder:
TYPE:text

SCHRITT 2 – Extrahiere Vokabeln:

Bei TYPE:vocab_list (Text enthält bereits Wort-Übersetzungs-Paare):
→ Übernehme ALLE Paare vollständig, ohne Auslassungen.
→ Linke Spalte = {lang_from_name}-Wort, rechte Spalte = {lang_to_name}-Übersetzung.

Bei TYPE:text (Fließtext, Sätze, Absätze):
→ Extrahiere Vokabeln auf B1–C1 Niveau (mittelschwer bis fortgeschritten).
→ Keine Grundvokabeln. Substantive mit Artikel, Verben im Infinitiv.
→ 15–40 Vokabeln je nach Textlänge.
→ Übersetze ins {lang_to_name}.

FORMAT – Schreibe jedes Paar auf eine eigene Zeile, genau so:
{lang_from_name}-Wort:::{lang_to_name}-Übersetzung

Beispiel:
TYPE:vocab_list
abandon:::aufgeben
accomplish:::erreichen
acquire:::erwerben

Keine zusätzlichen Erklärungen, keine Nummerierung, kein Markdown.

Text:
{text_snippet}"""

        message = client.messages.create(
            model="claude-haiku-4-5-20251001",
            max_tokens=8192,
            messages=[{"role": "user", "content": prompt}]
        )

        raw = message.content[0].text.strip()

        # Parse the simple line-based format
        lines = raw.splitlines()
        detected_type = "text"
        vocab = []

        for line in lines:
            line = line.strip()
            if line.startswith("TYPE:"):
                detected_type = "vocab_list" if "vocab_list" in line else "text"
            elif ":::" in line:
                parts = line.split(":::", 1)
                word = parts[0].strip()
                translation = parts[1].strip() if len(parts) > 1 else ""
                if word and translation:
                    vocab.append({"word": word, "translation": translation})

        return {"type": detected_type, "vocab": vocab}

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Streak ────────────────────────────────────────────────────────────────────

DAILY_GOAL = 50

@app.get("/api/streak")
def get_streak():
    today = date.today()
    conn = get_db()

    row = conn.execute(
        "SELECT answers_count FROM daily_stats WHERE date = ?", (today.isoformat(),)
    ).fetchone()
    today_count = row["answers_count"] if row else 0

    streak = 0
    check = today if today_count >= DAILY_GOAL else today - timedelta(days=1)
    while True:
        r = conn.execute(
            "SELECT answers_count FROM daily_stats WHERE date = ?", (check.isoformat(),)
        ).fetchone()
        if r and r["answers_count"] >= DAILY_GOAL:
            streak += 1
            check -= timedelta(days=1)
        else:
            break

    conn.close()
    return {"streak": streak, "today": today_count, "goal": DAILY_GOAL}


# ── Review ────────────────────────────────────────────────────────────────────

@app.get("/api/review/due")
def get_due_items(lang: str = ""):
    today = date.today().isoformat()
    conn = get_db()
    query = """
        SELECT i.*, l.lang_from, l.lang_to, l.name as list_name
        FROM vocabulary_items i
        JOIN vocabulary_lists l ON i.list_id = l.id
        WHERE i.next_review IS NOT NULL AND i.next_review <= ?
    """
    params = [today]
    if lang:
        query += " AND (l.lang_from = ? OR l.lang_to = ?)"
        params.extend([lang, lang])
    rows = conn.execute(query, params).fetchall()
    items = [dict(r) for r in rows]
    random.shuffle(items)
    conn.close()
    return items


# ── Stats ─────────────────────────────────────────────────────────────────────

@app.get("/api/stats")
def get_stats():
    conn = get_db()
    today = date.today().isoformat()

    def lang_stats(lang: str = ""):
        if lang:
            total = conn.execute("""
                SELECT COUNT(*) FROM vocabulary_items i
                JOIN vocabulary_lists l ON i.list_id = l.id
                WHERE l.lang_from = ? OR l.lang_to = ?
            """, (lang, lang)).fetchone()[0]
            learned = conn.execute("""
                SELECT COUNT(*) FROM vocabulary_items i
                JOIN vocabulary_lists l ON i.list_id = l.id
                WHERE i.learned = 1 AND (l.lang_from = ? OR l.lang_to = ?)
            """, (lang, lang)).fetchone()[0]
            lists = conn.execute(
                "SELECT COUNT(*) FROM vocabulary_lists WHERE lang_from = ? OR lang_to = ?",
                (lang, lang)
            ).fetchone()[0]
            docs = conn.execute(
                "SELECT COUNT(*) FROM documents WHERE lang = ?", (lang,)
            ).fetchone()[0]
            due = conn.execute("""
                SELECT COUNT(*) FROM vocabulary_items i
                JOIN vocabulary_lists l ON i.list_id = l.id
                WHERE i.next_review IS NOT NULL AND i.next_review <= ?
                AND (l.lang_from = ? OR l.lang_to = ?)
            """, (today, lang, lang)).fetchone()[0]
        else:
            total   = conn.execute("SELECT COUNT(*) FROM vocabulary_items").fetchone()[0]
            learned = conn.execute("SELECT COUNT(*) FROM vocabulary_items WHERE learned = 1").fetchone()[0]
            lists   = conn.execute("SELECT COUNT(*) FROM vocabulary_lists").fetchone()[0]
            docs    = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
            due     = conn.execute(
                "SELECT COUNT(*) FROM vocabulary_items WHERE next_review IS NOT NULL AND next_review <= ?",
                (today,)
            ).fetchone()[0]
        return {"total": total, "learned": learned, "lists": lists, "documents": docs, "due": due}

    result = {
        "all": lang_stats(),
        "en":  lang_stats("en"),
        "es":  lang_stats("es"),
    }
    conn.close()
    return result


# ── Frontend ──────────────────────────────────────────────────────────────────

app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
