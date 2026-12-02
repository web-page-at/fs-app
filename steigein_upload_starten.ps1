# Laedt die SteigEin-Daten in den privaten Supabase-Speicher hoch.
# Den service_role Key vorher kopieren (Supabase > Project Settings > API Keys). Er wird aus der
# Zwischenablage gelesen, nur fuer diesen Lauf gesetzt und nirgends gespeichert.
$key = (Get-Clipboard -Raw).Trim()
if ($key -notmatch '^(eyJ|sb_secret_)') {
    Write-Host "In der Zwischenablage ist kein service_role Key. Bitte kopieren und Skript neu starten." -ForegroundColor Red
    exit 1
}
$env:SUPABASE_SERVICE_ROLE_KEY = $key
try {
    python "$PSScriptRoot\steigein_upload.py" @args
} finally {
    Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
    Set-Clipboard -Value " "
}
Write-Host "Fertig. Zwischenablage geleert."
