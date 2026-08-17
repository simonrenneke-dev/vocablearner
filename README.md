# VocabLearner

A vocabulary learning web app with spaced-repetition-style practice, built for English and Spanish. Upload documents to extract vocabulary automatically, or add words manually.

## Features

- **Multiple lists** — organize vocabulary by topic or language pair
- **Practice mode** — flashcard-style quizzes with correct/incorrect tracking
- **Document import** — upload a file and extract vocabulary automatically
- **Star words** — mark words to focus on
- **Progress tracking** — see how many words you've learned per list
- Supports **DE → EN** and **DE → ES** (easily extendable)

## Tech Stack

| Component | Tool |
|---|---|
| Backend | [FastAPI](https://fastapi.tiangolo.com) |
| Database | SQLite (WAL mode) |
| Frontend | Vanilla JS, HTML, CSS |
| Hosting | [Railway](https://railway.app) |

## Local Setup

**1. Clone and install**

```bash
git clone https://github.com/simonrenneke-dev/vocablearner.git
cd vocablearner
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
```

**2. Run**

```bash
uvicorn backend.main:app --reload
```

Then open [http://localhost:8000](http://localhost:8000).

## Deployment

The app is configured for Railway via `Procfile` and `railway.toml`. Connect the repo in Railway and deploy directly — no additional configuration needed.

## License

MIT
