#!/bin/bash
# Accende Sestante se è spento, aspetta che risponda e lo apre nel browser.
porta=$(systemctl --user show sestante -p Environment --value | grep -oP '(^| )PORT=\K\d+')
indirizzo="http://localhost:${porta:-4173}"

avvisa() {
  notify-send -i sestante "Sestante" "$1" 2>/dev/null || echo "Sestante: $1" >&2
}

# Dopo cinque avvii falliti systemd rifiuterebbe anche questo.
systemctl --user reset-failed sestante 2>/dev/null
if ! systemctl --user start sestante; then
  avvisa "Non riesco ad avviarlo. Dettagli: journalctl --user -u sestante"
  exit 1
fi
for _ in $(seq 100); do
  if systemctl --user is-active -q sestante && curl -fs -m 2 "$indirizzo/api/service" | grep -q '"onDemand":true'; then
    exec xdg-open "$indirizzo"
  fi
  sleep 0.2
done
avvisa "Il servizio non risponde. La porta può essere occupata: journalctl --user -u sestante"
exit 1
