"""Lädt die privaten SteigEin-Fragen und -Bilder in den privaten Supabase-Speicher (Bucket "steigein").

Danach sehen alle freigegebenen Konten die Fragen auf jedem Gerät (siehe supabase_steigein.sql).
Vorher: python steigein_import.py  (erzeugt steigein/fragen_data.js)

Aufruf (Service-Role-Key aus Supabase > Project Settings > API, nie ins Repo schreiben):
    $env:SUPABASE_SERVICE_ROLE_KEY = "<key>"
    python steigein_upload.py
"""
import json, os, re, sys, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

SUPABASE_URL = "https://kzavvlwaoimczmopmcua.supabase.co"
BUCKET = "steigein"
BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "steigein")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
if not KEY:
    sys.exit("Bitte zuerst SUPABASE_SERVICE_ROLE_KEY setzen (siehe Kopf dieser Datei).")


def upload(path, data, content_type):
    req = urllib.request.Request(
        f"{SUPABASE_URL}/storage/v1/object/{BUCKET}/{path}", data=data, method="POST",
        headers={"Authorization": f"Bearer {KEY}", "apikey": KEY,
                 "Content-Type": content_type, "x-upsert": "true", "Cache-Control": "max-age=604800"})
    try:
        urllib.request.urlopen(req, timeout=120).read()
        return None
    except urllib.error.HTTPError as e:
        return f"{path}: {e.code} {e.read()[:200]!r}"


# Fragen im App-Format aus fragen_data.js (window.STEIGEIN_QUESTIONS = [...];)
js = open(os.path.join(BASE, "fragen_data.js"), encoding="utf-8").read()
questions = json.loads(re.search(r"=\s*(\[.*\])\s*;", js, re.S).group(1))
error = upload("fragen.json", json.dumps(questions, ensure_ascii=False).encode("utf-8"), "application/json")
if error:
    sys.exit("Fehler beim Hochladen der Fragen: " + error)
print(f"{len(questions)} Fragen hochgeladen")
if "--nur-fragen" in sys.argv:
    print("Fertig. (Bilder uebersprungen)")
    sys.exit(0)

images = sorted(f for f in os.listdir(os.path.join(BASE, "bilder")) if f.lower().endswith(".jpg"))
def send(name):
    with open(os.path.join(BASE, "bilder", name), "rb") as f:
        return upload(f"bilder/{name}", f.read(), "image/jpeg")

errors = []
with ThreadPoolExecutor(max_workers=6) as pool:
    for i, err in enumerate(pool.map(send, images), 1):
        if err:
            errors.append(err)
        if i % 100 == 0 or i == len(images):
            print(f"{i}/{len(images)} Bilder")
print("Fertig." if not errors else f"{len(errors)} Fehler, z. B.: {errors[:3]}")
