#!/bin/bash
# Installa Sestante come servizio dell'utente, spento finché non lo si apre dal collegamento. Non serve sudo.
# Uso: bash deploy/a-richiesta/installa.sh [porta]
set -euo pipefail
cartella=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
porta=${1:-4173}
[[ $porta =~ ^[0-9]+$ ]] || { echo "Porta non valida: $porta" >&2; exit 1; }
node=$(command -v node) || { echo "Node non trovato." >&2; exit 1; }
[[ -f $cartella/dist/index.html ]] || { echo "Manca la build: npm ci && npm run build" >&2; exit 1; }
mkdir -p "$cartella/data"

unita=~/.config/systemd/user
icone=~/.local/share/icons/hicolor/scalable/apps
menu=~/.local/share/applications
mkdir -p "$unita" "$icone" "$menu"
if [[ -f $unita/sestante.service ]]; then cp "$unita/sestante.service" "$unita/sestante.service.prima"; fi
sed -e "s|@CARTELLA@|$cartella|g" -e "s|@PORTA@|$porta|g" -e "s|@NODE@|$node|g" "$cartella/deploy/a-richiesta/sestante.service" > "$unita/sestante.service"
systemctl --user daemon-reload

install -m 644 "$cartella/public/favicon.svg" "$icone/sestante.svg"
cat > "$menu/sestante.desktop" <<FINE
[Desktop Entry]
Version=1.0
Type=Application
Name=Sestante
Comment=Accende Sestante e lo apre nel browser
Exec=/bin/bash "$cartella/deploy/a-richiesta/apri.sh"
Icon=$icone/sestante.svg
Terminal=false
Categories=Science;Education;
FINE
scrivania=$(xdg-user-dir DESKTOP 2>/dev/null || true)
if [[ -n $scrivania && -d $scrivania && $scrivania != "$HOME" ]]; then
  install -m 755 "$menu/sestante.desktop" "$scrivania/Sestante.desktop"
  # Xfce chiede conferma al primo avvio, se non trova questa impronta.
  gio set "$scrivania/Sestante.desktop" metadata::xfce-exe-checksum "$(sha256sum "$scrivania/Sestante.desktop" | cut -d' ' -f1)" 2>/dev/null || true
fi
echo "Fatto: apri Sestante dal collegamento sulla scrivania o dal menu. Si spegne dalla pagina."
