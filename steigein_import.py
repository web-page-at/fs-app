"""Wandelt den privaten SteigEin-Export (steigein/quelle/fragen.json) in das Fragenformat der App um.

Ergebnis: steigein/fragen_data.js  (window.STEIGEIN_QUESTIONS = [...])
Die Bilder liegen in steigein/bilder/. Der ganze Ordner steigein/ ist per .gitignore
ausgeschlossen und wird nicht veroeffentlicht (urheberrechtlich geschuetzte Inhalte, nur privat).

Aufruf: python steigein_import.py
"""
import json, os

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "steigein")
SRC = os.path.join(BASE, "quelle", "fragen.json")
DEST = os.path.join(BASE, "fragen_data.js")

data = json.load(open(SRC, encoding="utf-8"))
out = []
for q in sorted(data["fragen"], key=lambda q: q["nummer"]):
    options = {str(i + 1): a["text"] for i, a in enumerate(q["antworten"])}
    out.append({
        "id": f"SE{q['nummer']}",
        "number": str(q["nummer"]),
        "points": q["punkte"],
        "category": q.get("thema") or "B - Allgemein",
        "question": q["frage"],
        "explanation": "",
        "image": ("steigein/" + q["bild"]) if q.get("bild") else None,
        "options": options,
        "correctAnswers": [str(i + 1) for i, a in enumerate(q["antworten"]) if a["richtig"]],
        "source": "steigein",
    })

with open(DEST, "w", encoding="utf-8") as f:
    f.write("// Privater SteigEin-Export, nicht veroeffentlichen (siehe steigein_import.py)\n")
    f.write("window.STEIGEIN_QUESTIONS = ")
    json.dump(out, f, ensure_ascii=True)
    f.write(";\n")
print(f"{len(out)} Fragen nach {DEST} geschrieben")
