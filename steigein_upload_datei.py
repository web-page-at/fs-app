"""Upload mit Schluessel aus einer Datei (z.B. vom Handy in OneDrive abgelegt).
Sucht im Ordner FS App nach schluessel*.txt / schluessel*.docx, liest den Schluessel,
startet steigein_upload.py und loescht die Datei danach. Der Schluessel wird nie ausgegeben.
"""
import glob, os, re, subprocess, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PAT = re.compile(r"(sb_secret_[A-Za-z0-9_\-]+|eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)")
files = [f for f in glob.glob(os.path.join(HERE, "*")) if os.path.basename(f).lower().startswith("schl")]
key = None
for f in files:
    try:
        if f.lower().endswith(".docx"):
            text = zipfile.ZipFile(f).read("word/document.xml").decode("utf-8", "ignore")
            text = re.sub(r"<[^>]+>", "", text)
        else:
            text = open(f, encoding="utf-8", errors="ignore").read()
    except Exception:
        continue
    m = PAT.search(text)
    if m:
        key = m.group(1)
        break
if not key:
    print(f"Kein Schluessel gefunden ({len(files)} passende Dateien).")
    sys.exit(1)
env = dict(os.environ, SUPABASE_SERVICE_ROLE_KEY=key)
code = subprocess.call([sys.executable, os.path.join(HERE, "steigein_upload.py")] + sys.argv[1:], env=env)
for f in files:
    os.remove(f)
print(f"Upload beendet (Code {code}), Schluessel-Datei geloescht.")
