#!/bin/bash
cd "$(dirname "$0")"

if [ ! -d "venv" ]; then
    echo "📦 Erstelle virtuelle Umgebung..."
    python3 -m venv venv
fi

source venv/bin/activate

echo "📥 Installiere Pakete (nur beim ersten Mal dauert das etwas)..."
pip install -r requirements.txt -q

echo "🚀 Starte VocabLearner..."
echo "➡️  Öffne im Browser: http://localhost:8000"

sleep 1 && open http://localhost:8000 &

uvicorn backend.main:app --reload --port 8000
