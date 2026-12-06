# Cambios

## 1.0.0 — 2026-12-06
Primera versión pública.

- Servicios runit, apps PM2, sitios nginx y hosts del túnel en una sola vista, con enlaces por túnel o por red local.
- Apps PM2: registrar, iniciar, detener, reiniciar, ver logs y publicar en el túnel.
- Dominios: sitios estáticos, PHP, apps Node/Python o proxy a un puerto, con su configuración de nginx y su ruta en Cloudflare Tunnel.
- Cloudflare Access: proteger un dominio completo o solo una ruta.
- Visor: abre ttyd, File Browser, code-server, Glances y Adminer dentro del panel con la misma sesión.
- Seguridad: registro inicial con código de un solo uso, captcha, OTP obligatorio, dispositivos de confianza, bloqueo por intentos y registro de accesos.
- Barra superior con clima, IP local y pública, batería y temperatura del teléfono (Termux:API).
