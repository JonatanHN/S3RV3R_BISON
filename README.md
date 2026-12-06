<div align="center">

<img src="docs/img/logo.svg" width="96" alt="Bison">

# Bison Panel

**Convierte un teléfono Android en un servidor casero y adminístralo desde el navegador.**

Apps PM2 · servicios runit · nginx · Cloudflare Tunnel y Access · todo desde Termux.

[![Licencia](https://img.shields.io/badge/licencia-Apache%202.0-2f81f7)](LICENSE)
![Plataforma](https://img.shields.io/badge/plataforma-Android%20%2B%20Termux-3fb950)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2020-6d4aed)
![Versión](https://img.shields.io/badge/versi%C3%B3n-1.0.0-8b949e)

<img src="docs/img/servicios.png" alt="Vista de servicios de Bison Panel" width="100%">

</div>

---

## Índice

- [Qué hace](#qué-hace)
- [Capturas](#capturas)
- [Requisitos](#requisitos)
- [Instalación en 3 pasos](#instalación-en-3-pasos)
- [Primer acceso](#primer-acceso)
- [Abrirlo desde tu red local](#abrirlo-desde-tu-red-local)
- [Publicarlo en Internet (Cloudflare Tunnel)](#publicarlo-en-internet-cloudflare-tunnel)
- [Extras opcionales](#extras-opcionales)
- [Configuración](#configuración)
- [Actualizar y desinstalar](#actualizar-y-desinstalar)
- [Seguridad](#seguridad)
- [Solución de problemas](#solución-de-problemas)
- [Créditos y licencia](#créditos-y-licencia)

## Qué hace

| | |
|---|---|
| 🧭 **Servicios** | Todo lo que corre en el servidor en una sola vista: servicios runit, apps PM2, sitios nginx y hosts del túnel. Estado, tiempo activo, puertos que escuchan, dominios y acciones (iniciar, detener, reiniciar). |
| 🌐 **Túnel o red local** | Cada servicio muestra sus enlaces públicos (Cloudflare) o, con un clic, sus direcciones en tu Wi‑Fi (`http://192.168.x.x:puerto`). Solo aparecen los puertos que de verdad responden. |
| 📦 **Apps PM2** | Registra apps Node, Python o Bash eligiendo la carpeta y el archivo; el panel detecta el intérprete y les pasa `PORT`. Logs en vivo, reinicios y CPU/RAM. |
| 🔗 **Dominios** | Publica un sitio estático, PHP, una app o un puerto con un subdominio. El panel escribe la configuración de nginx y la ruta del túnel. |
| 🛡️ **Cloudflare Access** | Protege un dominio entero o solo una ruta (`/admin`) con inicio de sesión por correo. |
| 🪟 **Visor** | Abre ttyd, File Browser, code-server, Glances o Adminer dentro del panel, en pestañas y con la misma sesión. |
| 🔐 **Seguridad** | Registro inicial con código de un solo uso, captcha, OTP obligatorio, dispositivos de confianza, bloqueo por intentos y registro de accesos con país. |
| 📱 **El teléfono a la vista** | Clima del lugar, IP local y pública, batería y temperatura en la barra superior. |

## Capturas

| Servicios en la red local | Apps PM2 |
|---|---|
| <img src="docs/img/servicios-local.png" alt="Servicios con enlaces locales"> | <img src="docs/img/apps.png" alt="Apps PM2"> |
| **Dominios y túneles** | **Cloudflare Access** |
| <img src="docs/img/dominios.png" alt="Dominios"> | <img src="docs/img/access.png" alt="Cloudflare Access"> |
| **Puertos en escucha** | **Sesión y dispositivos** |
| <img src="docs/img/puertos.png" alt="Puertos"> | <img src="docs/img/seguridad.png" alt="Seguridad"> |
| **Registro inicial** | **Inicio de sesión** |
| <img src="docs/img/registro.png" alt="Registro inicial"> | <img src="docs/img/login.png" alt="Login"> |

<div align="center"><img src="docs/img/movil.png" alt="Bison Panel en el móvil" width="720"></div>

> Las capturas usan datos de ejemplo (`example.com`, IPs de documentación).

## Requisitos

- Un teléfono Android con [**Termux**](https://f-droid.org/packages/com.termux/) instalado desde F‑Droid (la versión de Google Play está abandonada).
- Conexión a Internet durante la instalación.
- Opcional: [**Termux:API**](https://f-droid.org/packages/com.termux.api/) para ver batería y temperatura, y una cuenta de **Cloudflare** con un dominio si quieres publicarlo en Internet.

El instalador se encarga del resto: Node.js (si no lo tienes), `termux-services`, PM2 y las dependencias del panel.

## Instalación en 3 pasos

Abre Termux y ejecuta:

```bash
pkg install -y git
git clone https://github.com/JonatanHN/S3RV3R_BISON.git
cd S3RV3R_BISON && bash install.sh
```

Al terminar verás algo así:

```
  ┌──────────────────────────────────────────────────────────
  │  Bison Panel instalado
  │  En este teléfono:   http://127.0.0.1:8086
  │
  │  Código de registro: K7QX-M2PA
  │  Úsalo para crear tu cuenta de administrador.
  └──────────────────────────────────────────────────────────
```

El panel queda como servicio de runit: arranca solo cada vez que abres Termux y se reinicia si falla.

> 💡 Para que siga corriendo con la pantalla apagada, activa **Acquire wakelock** en la notificación de Termux y quita a Termux de la optimización de batería de Android.

## Primer acceso

1. Abre `http://127.0.0.1:8086` en el navegador del teléfono.
2. Escribe el **código de registro** que mostró el instalador y elige tu usuario y contraseña (mínimo 10 caracteres). El código solo sirve una vez.
3. Inicia sesión. El panel te mostrará un QR para activar el **OTP** con Google Authenticator, Aegis, 2FAS o similar.

¿Perdiste el código? Está en Termux:

```bash
cat ~/.config/bison/setup-code
```

## Abrirlo desde tu red local

Por seguridad el panel solo escucha en el propio teléfono. Para abrirlo desde tu PC en la misma Wi‑Fi, reinstala indicando la interfaz:

```bash
HOST=0.0.0.0 bash install.sh
```

El instalador te dirá la dirección (`http://192.168.x.x:8086`). En **Servicios**, el selector **Túnel / Local** cambia los enlaces de cada servicio entre su dominio público y su dirección en tu red.

## Publicarlo en Internet (Cloudflare Tunnel)

Sin abrir puertos en tu router y con HTTPS:

```bash
pkg install -y cloudflared
cloudflared tunnel login          # abre el enlace y elige tu dominio
bison-tunnel setup                # crea el túnel y su servicio
bison-tunnel add panel.tudominio.com 8086
```

Desde ese momento puedes publicar más dominios desde la sección **Dominios y túneles** del panel.

**Recomendado:** protege el panel con **Cloudflare Access**. En la sección *Cloudflare Access* pega un API token de Cloudflare con el permiso **Account › Access: Apps and Policies › Edit** y los correos que podrán entrar.

## Extras opcionales

<details>
<summary><b>Sitios web con nginx y PHP</b></summary>

```bash
pkg install -y nginx php-fpm
```

Añade esta línea dentro del bloque `http { … }` de `$PREFIX/etc/nginx/nginx.conf`:

```nginx
include /data/data/com.termux/files/home/srv/sites/*.conf;
```

Crea el servicio con `sv-enable nginx`. El panel escribirá un `.conf` por cada sitio en `~/srv/sites/`. Los sitios solo aceptan conexiones de tu red local y del túnel (variable `BISON_LAN`).
</details>

<details>
<summary><b>Batería y temperatura (Termux:API)</b></summary>

```bash
pkg install -y termux-api
```

Instala también la app **Termux:API** desde F‑Droid y ábrela una vez.
</details>

<details>
<summary><b>Avisos por Telegram</b></summary>

Crea un bot con [@BotFather](https://t.me/BotFather) y guarda su token y tu chat id:

```bash
cat > ~/.config/bison/telegram.env <<'CFG'
TG_TOKEN=123456:tu-token
TG_CHAT=123456789
CFG
chmod 600 ~/.config/bison/telegram.env
```

Recibirás un aviso en cada inicio de sesión, cuando se bloquea una IP por intentos fallidos, al cambiar la contraseña o el OTP y al proteger o desproteger un dominio con Access.
</details>

<details>
<summary><b>Visor integrado</b></summary>

El visor abre estas herramientas dentro del panel si corren como servicios runit en estos puertos:

| Servicio runit | Puerto |
|---|---|
| `filebrowser` | 18081 |
| `ttyd` | 18082 |
| `glances` | 18083 |
| `adminer` | 18084 |
| `code-server` | 18085 |

Las credenciales de cada herramienta se pueden guardar en *Perfil y cuenta* para entrar con un clic.
</details>

## Configuración

Variables que acepta `install.sh` (se guardan en el servicio):

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `PORT` | `8086` | Puerto del panel. |
| `HOST` | `127.0.0.1` | Interfaz donde escucha. `0.0.0.0` lo abre en tu red local. |
| `BISON_DIR` | `~/srv/bison-panel` | Carpeta donde se instala. |
| `BISON_SVC` | `bison-panel` | Nombre del servicio runit. |
| `BISON_LAN` | `192.168.0.0/16 10.0.0.0/8` | Redes que pueden abrir los sitios nginx. |
| `PANEL_USER` / `PANEL_PASS` | — | Alternativa al registro: fija la cuenta por variables. |

Archivos del panel (se conservan al actualizar):

| Ruta | Contenido |
|---|---|
| `~/.config/bison/panel-auth.json` | Usuario y contraseña (cifrada con scrypt). |
| `~/.config/bison/` | OTP, dispositivos de confianza, perfil, credenciales del visor y registro de accesos. |
| `~/.cloudflared/hosts.list` | Hosts publicados en el túnel. |
| `~/srv/sites/` | Configuración de nginx de cada sitio. |

Comandos útiles:

```bash
sv restart bison-panel                                    # reiniciar
tail -f $PREFIX/var/log/sv/bison-panel/current            # ver el log
```

## Actualizar y desinstalar

```bash
cd S3RV3R_BISON && git pull && bash install.sh            # actualizar (conserva tu cuenta)
bash uninstall.sh                                         # desinstalar (conserva ~/.config/bison)
bash uninstall.sh --purge                                 # desinstalar y borrar la configuración
```

## Seguridad

- Sin cuenta configurada, el panel **no** deja entrar a nadie: pide el código de registro, que solo se ve en Termux.
- Contraseña con scrypt, captcha, **OTP obligatorio**, sesiones que caducan por inactividad y bloqueo de IP tras varios intentos.
- Los tokens guardados se muestran enmascarados y verlos completos exige un código OTP nuevo.
- No se pueden detener desde el panel los servicios de los que depende tu acceso (`bison-panel`, `nginx`, `cloudflared`, `sshd`).
- Si lo publicas en Internet, añade Cloudflare Access delante.

## Solución de problemas

| Problema | Solución |
|---|---|
| El instalador dice que el panel no responde | Mira el log: `tail -n 50 $PREFIX/var/log/sv/bison-panel/current`. |
| `sv: fatal: unable to change to directory` | Cierra y abre Termux para que arranque `termux-services`, y vuelve a ejecutar `bash install.sh`. |
| El panel se detiene con la pantalla apagada | Activa el wakelock de Termux y quítalo de la optimización de batería. |
| Batería y temperatura sin datos | Instala `termux-api` y abre una vez la app Termux:API. |
| Olvidé la contraseña | `rm ~/.config/bison/panel-auth.json && sv restart bison-panel` y repite el registro inicial (el código nuevo aparece en el log). |

## Créditos y licencia

Creado por **[JonatanHN](https://github.com/JonatanHN)**.

Publicado bajo la [Licencia Apache 2.0](LICENSE). Puedes usarlo, modificarlo y redistribuirlo; si lo haces, conserva el aviso de [NOTICE](NOTICE) con los créditos del autor.
