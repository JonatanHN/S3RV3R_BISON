#!/data/data/com.termux/files/usr/bin/bash
# Bison Panel — instalador para Termux (Android)
# © 2026 JonatanHN · https://github.com/JonatanHN/S3RV3R_BISON · Licencia Apache-2.0
#
# Uso:   bash install.sh            (instala o actualiza; tus datos en ~/.config/bison se conservan)
# Variables opcionales: PORT=8086  HOST=127.0.0.1 (usa 0.0.0.0 para abrirlo en la red local)
#                       BISON_DIR=~/srv/bison-panel  BISON_SVC=bison-panel  BISON_LAN="192.168.0.0/16 10.0.0.0/8"
set -euo pipefail

PORT="${PORT:-8086}"
HOST="${HOST:-127.0.0.1}"
SVC="${BISON_SVC:-bison-panel}"
DIR="${BISON_DIR:-$HOME/srv/bison-panel}"
LAN="${BISON_LAN:-192.168.0.0/16 10.0.0.0/8}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

c() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m ✓\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m ✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ] || die "Este instalador es para Termux (no se encontró \$PREFIX)."
[ -f "$SRC/panel/server.js" ] || die "Ejecútalo desde la carpeta del repositorio (falta panel/server.js)."
case "$PORT" in ''|*[!0-9]*) die "PORT debe ser un número";; esac

# Solo se instala lo que falta: si ya tienes Node (nodejs o nodejs-lts) no se toca.
NEED=()
command -v node >/dev/null 2>&1 || NEED+=(nodejs-lts)
command -v sv >/dev/null 2>&1 && [ -f "$PREFIX/share/termux-services/svlogger" ] || NEED+=(termux-services)
command -v curl >/dev/null 2>&1 || NEED+=(curl)
if [ ${#NEED[@]} -gt 0 ]; then c "Instalando paquetes de Termux: ${NEED[*]}…"; pkg install -y "${NEED[@]}" >/dev/null; fi
ok "Node $(node -v)"

if ! npm ls -g pm2 >/dev/null 2>&1; then c "Instalando PM2…"; npm install -g pm2 --no-audit --no-fund >/dev/null; fi
ok "PM2 instalado"

c "Copiando el panel a $DIR…"
mkdir -p "$DIR"
cp -f "$SRC"/panel/*.js "$SRC"/panel/*.html "$SRC"/panel/*.svg "$SRC"/panel/package.json "$DIR"/
( cd "$DIR" && npm install --omit=dev --no-audit --no-fund >/dev/null )
ok "Dependencias instaladas"

mkdir -p "$HOME/bin" "$HOME/.config/bison"
install -m 755 "$SRC/bin/bison-notify" "$HOME/bin/bison-notify"
install -m 755 "$SRC/bin/bison-tunnel" "$HOME/bin/bison-tunnel"
mkdir -p "$HOME/srv/sites"
# En algunos Android node se lanza a través de linker64 y PM2 necesita la ruta real del ejecutable.
printf 'if (process.execPath.endsWith("linker64")) process.execPath = "%s/bin/node";\n' "$PREFIX" > "$HOME/.bison-execpath.js"

c "Creando el servicio runit '$SVC'…"
SV="$PREFIX/var/service/$SVC"
mkdir -p "$SV/log"
cat > "$SV/run" <<RUN
#!$PREFIX/bin/sh
exec 2>&1
export HOME="$HOME" PORT="$PORT" HOST="$HOST" BISON_SVC="$SVC" BISON_LAN="$LAN" NODE_OPTIONS="--require $HOME/.bison-execpath.js"
exec node "$DIR/server.js"
RUN
chmod 755 "$SV/run"
ln -sf "$PREFIX/share/termux-services/svlogger" "$SV/log/run"
rm -f "$SV/down"

# Arranca el supervisor de servicios si todavía no corre (termux-services lo inicia solo en sesiones nuevas).
export SVDIR="$PREFIX/var/service" LOGDIR="$PREFIX/var/log"
if ! pgrep -f "runsvdir $SVDIR" >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  . "$PREFIX/etc/profile.d/start-services.sh" || true
  sleep 3
fi
sv restart "$SVC" >/dev/null 2>&1 || sv up "$SVC" >/dev/null 2>&1 || true

c "Esperando a que el panel arranque…"
for _ in $(seq 1 30); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/login" && break
  sleep 1
done
curl -s -o /dev/null "http://127.0.0.1:$PORT/login" || die "El panel no responde. Mira el log: tail -n 50 $LOGDIR/sv/$SVC/current"
ok "Panel en marcha"

IP="$(node -e 'for(const[i,a]of Object.entries(require("os").networkInterfaces()))for(const x of a||[])if(!x.internal&&x.family==="IPv4"){console.log(x.address);process.exit(0)}' 2>/dev/null || true)"
echo
echo "  ┌──────────────────────────────────────────────────────────"
echo "  │  Bison Panel instalado"
echo "  │  En este teléfono:   http://127.0.0.1:$PORT"
if [ "$HOST" = "0.0.0.0" ] && [ -n "$IP" ]; then
echo "  │  En tu red local:    http://$IP:$PORT"
fi
if [ -s "$HOME/.config/bison/setup-code" ]; then
echo "  │"
echo "  │  Código de registro: $(cat "$HOME/.config/bison/setup-code")"
echo "  │  Úsalo para crear tu cuenta de administrador."
else
echo "  │  Ya tienes cuenta: inicia sesión con tu usuario."
fi
echo "  │"
echo "  │  Log:       tail -f $LOGDIR/sv/$SVC/current"
echo "  │  Reiniciar: sv restart $SVC"
echo "  └──────────────────────────────────────────────────────────"
