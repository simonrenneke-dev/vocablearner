import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

key = os.getenv("ANTHROPIC_API_KEY", "")
print(f"Key geladen: {key[:20]}..." if key else "FEHLER: Kein Key gefunden!")

try:
    import anthropic
    client = anthropic.Anthropic(api_key=key)
    msg = client.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=10,
        messages=[{"role": "user", "content": "Hallo"}]
    )
    print("API funktioniert! Antwort:", msg.content[0].text)
except Exception as e:
    print("FEHLER:", e)
