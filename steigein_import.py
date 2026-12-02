"""Wandelt den privaten SteigEin-Export (steigein/quelle/fragen.json) in das Fragenformat der App um.

Ergebnis: steigein/fragen_data.js  (window.STEIGEIN_QUESTIONS = [...])
Die Bilder liegen in steigein/bilder/. Der ganze Ordner steigein/ ist per .gitignore
ausgeschlossen und wird nicht veroeffentlicht (urheberrechtlich geschuetzte Inhalte, nur privat).

Haupt- und Nebenfragen: SteigEin fasst je zwei Fragen zu einem Paar zusammen (713 Paare).
Die Punkte bestimmen den Typ: schwer = 5 + 3, mittel = 3 + 2, leicht = 1 + 1 Punkt(e).
Meist hat die Nebenfrage die naechste Nummer; sonst wird ueber gleiches Bild und aehnlichen Text zugeordnet.
Die Nebenfrage bekommt "parent" = ID der Hauptfrage (die App zeigt Paare zusammen und wertet sie gemeinsam).

Aufruf: python steigein_import.py
"""
import difflib, hashlib, json, os

BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "steigein")
SRC = os.path.join(BASE, "quelle", "fragen.json")
DEST = os.path.join(BASE, "fragen_data.js")
PAIR_TYPES = {(5, 3), (3, 2), (1, 1)}

data = json.load(open(SRC, encoding="utf-8"))
fragen = {q["nummer"]: q for q in data["fragen"]}


def image_hash(q):
    if not q.get("bild"):
        return None
    with open(os.path.join(BASE, q["bild"]), "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


hashes = {n: image_hash(q) for n, q in fragen.items()}
points = {n: q["punkte"] for n, q in fragen.items()}
_pruefung = os.path.join(BASE, "quelle", "pruefung.json")
real_module = {int(k): v for k, v in json.load(open(_pruefung, encoding="utf-8"))["modul"].items()} \
    if os.path.exists(_pruefung) else {}


def same_module(a, b):
    return not (a in real_module and b in real_module and real_module[a] != real_module[b])


def confirmed_pairs():
    """Paare, die die Original-App beim Ueben direkt hintereinander gezeigt hat (aus fortschritt_export.py)."""
    path = os.path.join(BASE, "quelle", "fortschritt.json")
    if not os.path.exists(path):
        return []
    seen = {}
    for seq in json.load(open(path, encoding="utf-8")).get("sequenzen", []):
        nums = seq["nummern"]
        if len(nums) % 2:
            continue  # unvollstaendig gelesen, Paargrenzen unsicher
        for h, n in zip(nums[0::2], nums[1::2]):
            if h in fragen and n in fragen and (points[h], points[n]) in PAIR_TYPES:
                seen[(h, n)] = seen.get((h, n), 0) + 1
    pairs, used = [], set()
    for (h, n), _ in sorted(seen.items(), key=lambda item: -item[1]):
        if h not in used and n not in used:
            used.update((h, n))
            pairs.append((h, n))
    return pairs


def find_pairs():
    # 0) In der Original-App beobachtete Paare haben Vorrang
    pairs = confirmed_pairs()
    used = {n for pair in pairs for n in pair}
    print(f"{len(pairs)} Paare aus der Original-App bestaetigt")
    # 1) Nebenfrage mit der naechsten Nummer, in der Reihenfolge schwer, mittel, leicht
    for haupt_pts, neben_pts in [(5, 3), (3, 2), (1, 1)]:
        for n in sorted(fragen):
            if n in used or n + 1 in used:
                continue
            if points[n] == haupt_pts and points.get(n + 1) == neben_pts and same_module(n, n + 1):
                used.update((n, n + 1))
                pairs.append((n, n + 1))
    # 2) Rest: gleiches Bild und aehnlicher Text, passender Punktetyp
    left = [n for n in fragen if n not in used]
    text = lambda n: (fragen[n]["frage"] + " " + " ".join(a["text"] for a in fragen[n]["antworten"])).lower()
    candidates = []
    for h in left:
        for n in left:
            if h == n or (points[h], points[n]) not in PAIR_TYPES or (points[h] == points[n] and h > n) \
                    or not same_module(h, n):
                continue
            similarity = difflib.SequenceMatcher(None, text(h), text(n)).ratio()
            same_image = hashes[h] is not None and hashes[h] == hashes[n]
            candidates.append((similarity + (1.0 if same_image else 0.0) - min(abs(h - n), 2000) / 20000, h, n))
    for _, h, n in sorted(candidates, reverse=True):
        if h not in used and n not in used:
            used.update((h, n))
            pairs.append((h, n))
    return pairs


pairs = find_pairs()
parent_of = {neben: haupt for haupt, neben in pairs}
singles = len(fragen) - 2 * len(pairs)

# Modul (GW/B) wie in der Original-App (quelle/pruefung.json aus modul_bilder_export.py + pruefe_fragen.py).
# Liegt eine Frage im anderen Modul als vermutet, wird das Thema innerhalb des richtigen Moduls neu bestimmt.
import re, sys
sys.path.insert(0, os.path.join(BASE, "quelle"))
from themen_zuordnen import REGELN
DEFAULT_TOPIC = {"GW": "GW - Allgemeines", "B": "B - Fahrregeln"}
B_FROM_GW = {"GW - Verantwortung des Lenkers": "B - Verantwortung des Lenkers",
             "GW - Fahrgeschwindigkeit": "B - Fahrdynamische Grundlagen",
             "GW - Hintereinanderfahren": "B - Fahrdynamische Grundlagen"}
GW_FROM_B = {"B - Verantwortung des Lenkers": "GW - Verantwortung des Lenkers",
             "B - Fahrdynamische Grundlagen": "GW - Fahrgeschwindigkeit"}


def topic_for(nr):
    q = fragen[nr]
    topic = q.get("thema") or "B - Allgemein"
    members = [nr] + [n for n, h in parent_of.items() if h == nr]
    module = next((real_module[m] for m in members if m in real_module), None)
    if not module or topic.startswith(module + " - "):
        return topic
    text = (q["frage"] + " " + " ".join(a["text"] for a in q["antworten"])).lower()
    for pattern, candidate in REGELN:
        if candidate.startswith(module + " - ") and re.search(pattern, text):
            return candidate
    return (B_FROM_GW if module == "B" else GW_FROM_B).get(topic, DEFAULT_TOPIC[module])

out = []
for nr in sorted(fragen):
    q = fragen[nr]
    haupt = parent_of.get(nr)
    # Nebenfrage gehoert zum selben Thema/Modul wie ihre Hauptfrage
    category = topic_for(haupt or nr)
    item = {
        "id": f"SE{nr}",
        "number": str(nr),
        "points": q["punkte"],
        "category": category,
        "question": q["frage"],
        "explanation": "",
        "image": ("steigein/" + q["bild"]) if q.get("bild") else None,
        "options": {str(i + 1): a["text"] for i, a in enumerate(q["antworten"])},
        "correctAnswers": [str(i + 1) for i, a in enumerate(q["antworten"]) if a["richtig"]],
        "source": "steigein",
    }
    if haupt:
        item["parent"] = f"SE{haupt}"
    out.append(item)

with open(DEST, "w", encoding="utf-8") as f:
    f.write("// Privater SteigEin-Export, nicht veroeffentlichen (siehe steigein_import.py)\n")
    f.write("window.STEIGEIN_QUESTIONS = ")
    json.dump(out, f, ensure_ascii=True)
    f.write(";\n")
print(f"{len(out)} Fragen, {len(pairs)} Paare, {singles} Einzelfragen -> {DEST}")
