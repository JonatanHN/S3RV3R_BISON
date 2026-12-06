#!/data/data/com.termux/files/usr/bin/bash
# Bison Panel — desinstalador. Conserva ~/.config/bison (cuenta, OTP, registro) salvo que pases --purge.
# © 2026 JonatanHN · Apache-2.0
set -eu
SVC="${BISON_SVC:-bison-panel}"; DIR="${BISON_DIR:-$HOME/srv/bison-panel}"
export SVDIR="$PREFIX/var/service"
sv down "$SVC" 2>/dev/null || true
rm -rf "$SVDIR/$SVC" "$DIR" "$HOME/.bison-execpath.js"
if [ "${1:-}" = "--purge" ]; then rm -rf "$HOME/.config/bison"; echo "Configuración borrada."; fi
echo "Bison Panel desinstalado."
