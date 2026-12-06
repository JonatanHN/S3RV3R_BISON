/*!
 * Bison Panel — panel web para administrar un servidor Termux/Android (PM2, runit, nginx, Cloudflare Tunnel).
 * Copyright 2026 JonatanHN — https://github.com/JonatanHN
 * Repositorio: https://github.com/JonatanHN/S3RV3R_BISON
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software distributed under the License
 * is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.
 */
// Variables de entorno: PORT (8086), HOST (127.0.0.1), PANEL_USER, PANEL_PASS (opcional: si falta, se pide el registro inicial),
// BISON_SVC (nombre del servicio runit del panel, bison-panel), BISON_LAN (redes permitidas en los sitios nginx, "192.168.0.0/16 10.0.0.0/8")
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const HOMEDIR = process.env.HOME || "/data/data/com.termux/files/home";
const PFX = process.env.PREFIX || "/data/data/com.termux/files/usr";
const TENV = { ...process.env, HOME: HOMEDIR, PATH: `${HOMEDIR}/bin:${PFX}/bin:` + (process.env.PATH || ""), SVDIR: `${PFX}/var/service` };
const run = (cmd, args, t = 60000) => new Promise((ok) => execFile(cmd, args, { env: TENV, timeout: t }, (e, so, se) => ok({ ok: !e, out: ((so || "") + (se || "")).trim() })));
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
let tinfo = { t: 0, data: null };

// ---- Sitios por dominio: static | php | app (PM2) | proxy (puerto existente) ----
const SITES_FILE = HOMEDIR + "/.config/bison/sites.json";
const SITES_DIR = HOMEDIR + "/srv/sites";
const PATH_RE = /^[A-Za-z0-9._\/-]+$/, FILE_RE = /^[A-Za-z0-9._-]+$/;
const loadSites = () => { try { return JSON.parse(fs.readFileSync(SITES_FILE, "utf8")); } catch { return {}; } };
const saveSites = (s) => { fs.mkdirSync(path.dirname(SITES_FILE), { recursive: true }); fs.writeFileSync(SITES_FILE, JSON.stringify(s, null, 2), { mode: 0o600 }); };
const safeRoot = (r) => { // ruta relativa a HOME (o absoluta dentro de HOME), sin "..", solo caracteres seguros
  if (!r) return null; r = String(r).trim().replace(/^~\/?/, "");
  const abs = path.resolve(HOMEDIR, r);
  if (!PATH_RE.test(abs) || !(abs === HOMEDIR || abs.startsWith(HOMEDIR + "/"))) return null;
  return abs;
};
const confFile = (host) => `${SITES_DIR}/auto-${host}.conf`;
const freePort = (sites) => { const used = new Set(Object.values(sites).map((s) => +s.port)); for (let p = 8100; p < 8200; p++) if (!used.has(p)) return p; return null; };
const nginxConf = (host, s) => {
  const head = `# Generado por el panel Bison para ${host} (${s.type}). No editar a mano.\nserver { listen ${s.port}; server_name _; root ${s.root};\n  ${LAN_ALLOW} allow 127.0.0.1; deny all;\n  client_max_body_size 512m; add_header X-Content-Type-Options nosniff; add_header X-Frame-Options SAMEORIGIN;\n  location ~ /\\.(?!well-known/) { deny all; }\n`;
  if (s.type === "static")
    return head + `  index ${s.index} index.html;\n  location / { try_files $uri $uri/ ${s.spa ? "/" + s.index : "=404"}; }\n}\n`;
  return head + `  index ${s.index} index.php index.html;\n  location / { try_files $uri $uri/ /${s.index}?$query_string; }\n` +
    `  location ~ \\.php(/|$) { fastcgi_split_path_info ^(.+?\\.php)(/.*)$; try_files $fastcgi_script_name =404; include fastcgi_params;\n` +
    `    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name; fastcgi_param PATH_INFO $fastcgi_path_info; fastcgi_param HTTPS $http_x_forwarded_proto if_not_empty;\n` +
    `    fastcgi_read_timeout 600; fastcgi_pass 127.0.0.1:9000; }\n}\n`;
};
const reloadNginx = async () => {
  const t = await run(PFX + "/bin/nginx", ["-t"], 20000);
  if (!t.ok) return t;
  return run(PFX + "/bin/sv", ["hup", "nginx"], 10000);
};
const LAN_ALLOW = (process.env.BISON_LAN || "192.168.0.0/16 10.0.0.0/8").split(/[\s,]+/).filter((c) => /^[\d.:a-f]+(\/\d+)?$/i.test(c)).map((c) => `allow ${c};`).join(" ");
const appName = (host) => "site-" + host.replace(/[^a-z0-9]+/gi, "-");
const pm2 = require(path.join(process.env.PREFIX || "/data/data/com.termux/files/usr", "lib/node_modules/pm2"));

const PORT = +process.env.PORT || 8086;
const USER = process.env.PANEL_USER || "admin";
const SELF = process.env.BISON_SVC || "bison-panel"; // servicio runit del propio panel
const VERSION = "1.0.0";
const PASS = process.env.PANEL_PASS || "";
const AUTH_FILE = HOMEDIR + "/.config/bison/panel-auth.json", PROFILE_FILE = HOMEDIR + "/.config/bison/panel-profile.json", CREDS_FILE = HOMEDIR + "/.config/bison/view-creds.json";
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJ = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o), { mode: 0o600 }); };
const loadAuth = () => readJ(AUTH_FILE, {});
const curUser = () => loadAuth().user || USER;
const hashPass = (p) => { const salt = require("crypto").randomBytes(16); return "scrypt$" + salt.toString("hex") + "$" + require("crypto").scryptSync(String(p), salt, 64).toString("hex"); };
const passOk = (p) => { const a = loadAuth(); if (a.hash) { const [, salt, h] = a.hash.split("$"); const x = require("crypto").scryptSync(String(p || ""), Buffer.from(salt, "hex"), 64); return require("crypto").timingSafeEqual(x, Buffer.from(h, "hex")); } return !!PASS && safeEq(p || "", PASS); };
const loginOk = (u, p) => { const okU = safeEq(u || "", curUser()); const okP = passOk(p); return okU && okP; };
const HTML = fs.readFileSync(path.join(__dirname, "index.html"), "utf8").replace("__HOME__", HOMEDIR).replace("__SELF__", SELF).replace(/__VERSION__/g, VERSION);

const call = (fn, ...a) => new Promise((ok, ko) => pm2[fn](...a, (e, r) => (e ? ko(e) : ok(r))));
const tail = (file, n = 200) => {
  try {
    const st = fs.statSync(file), len = Math.min(st.size, 64 * 1024), fd = fs.openSync(file, "r");
    const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, st.size - len); fs.closeSync(fd);
    return b.toString("utf8").split("\n").slice(-n).join("\n");
  } catch { return ""; }
};
const json = (res, code, obj, hdr = {}) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", ...hdr }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((ok) => { let d = ""; req.on("data", (c) => { d += c; if (d.length > 65536) req.destroy(); }); req.on("end", () => { try { ok(req._b = JSON.parse(d || "{}")); } catch { ok({}); } }); });

// ---- Login: contraseña + TOTP (RFC 6238) con sesiones por cookie ----
const crypto = require("crypto");
const OTP_FILE = HOMEDIR + "/.config/bison/panel-otp.json";
const LOGIN_HTML = fs.readFileSync(path.join(__dirname, "login.html"));
const SETUP_HTML = fs.readFileSync(path.join(__dirname, "setup.html"));
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32enc = (buf) => { let bits = "", out = ""; for (const b of buf) bits += b.toString(2).padStart(8, "0"); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; };
const b32dec = (s) => { let bits = ""; for (const c of s.replace(/=+$/, "").toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, "0"); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const hotp = (key, counter) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter)); const h = crypto.createHmac("sha1", key).update(c).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); };
const totpCheck = (secret, code, lastStep) => { // ventana ±1 (30 s) y sin reutilizar códigos
  if (!/^\d{6}$/.test(String(code || ""))) return null;
  const key = b32dec(secret), step = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) { const s = step + d; if (s > (lastStep || 0) && crypto.timingSafeEqual(Buffer.from(hotp(key, s)), Buffer.from(String(code)))) return s; }
  return null;
};
const loadOtp = () => { try { return JSON.parse(fs.readFileSync(OTP_FILE, "utf8")); } catch { return null; } };
const otpOn = () => { const o = loadOtp(); return !!(o && o.secret && !o.disabled); };
const saveOtp = (o) => { fs.mkdirSync(path.dirname(OTP_FILE), { recursive: true }); fs.writeFileSync(OTP_FILE, JSON.stringify(o), { mode: 0o600 }); };
const safeEq = (a, b) => { const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const OTPSET = new Map(), SESS = new Map(), PENDING = new Map(), PRE = new Map(), FAILS = new Map(), CAPT = new Map();
const SESSION_MS = 12 * 3600e3, LOCK_MAX = 5, LOCK_MS = 15 * 60e3, CAPT_MS = 5 * 60e3, CAPT_MAX = 2000;
// Por el túnel nginx ve 127.0.0.1: en ese caso la IP real viene de Cloudflare (CF-Connecting-IP)
const clientIp = (req) => { const r = String(req.headers["x-real-ip"] || req.socket.remoteAddress || "?"); return r === "127.0.0.1" && req.headers["cf-connecting-ip"] ? String(req.headers["cf-connecting-ip"]).slice(0, 64) : r; };
const newCaptcha = () => {
  if (CAPT.size >= CAPT_MAX) CAPT.delete(CAPT.keys().next().value);
  const c = require(path.join(__dirname, "node_modules/svg-captcha")).create({ size: 5, noise: 3, color: true, background: "#dfe4ec", ignoreChars: "0oO1iIlL", width: 160, height: 56, fontSize: 52 });
  const id = crypto.randomBytes(16).toString("hex"); CAPT.set(id, { text: c.text.toLowerCase(), exp: Date.now() + CAPT_MS });
  return { id, svg: c.data };
};
const captchaOk = (id, val) => { const c = id && CAPT.get(String(id)); if (c) CAPT.delete(String(id)); return !!c && c.exp > Date.now() && safeEq(c.text, String(val || "").trim().toLowerCase()); };
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)]; }));

// Batería y temperatura vía Termux:API (lectura en segundo plano, cacheada)
let DEV = { ok: false, err: "pendiente", ts: 0 }, devBusy = false;
function devRefresh() {
  if (devBusy || Date.now() - DEV.ts < 45000) return;
  devBusy = true;
  execFile(PFX + "/bin/termux-battery-status", [], { env: TENV, timeout: 12000 }, (e, out) => {
    devBusy = false;
    try {
      if (e) throw new Error(e.killed ? "Termux:API no responde" : "termux-battery-status falló");
      const b = JSON.parse(out);
      DEV = { ok: true, pct: b.percentage, status: b.status, plugged: b.plugged, temp: b.temperature, health: b.health, current: b.current, ts: Date.now() };
    } catch (x) { DEV = { ...DEV, ok: false, err: x instanceof SyntaxError ? "respuesta inválida de Termux:API" : x.message, ts: Date.now(), stale: DEV.pct != null }; }
  });
}
devRefresh();

// Red (IP local/pública) y clima de la ubicación del servidor (geolocalización por IP + Open-Meteo)
let NET = { ts: 0 }, WX = { ts: 0 }, netBusy = false;
const getJ = async (u, t = 8000) => { const r = await fetch(u, { signal: AbortSignal.timeout(t) }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };
function localIps() {
  const out = [];
  for (const [ifc, arr] of Object.entries(require("os").networkInterfaces())) for (const a of arr || []) if (!a.internal && a.family === "IPv4") out.push({ ifc, ip: a.address });
  return out;
}
async function netRefresh() {
  if (netBusy) return; netBusy = true;
  try {
    if (Date.now() - NET.ts > 10 * 60000 || !NET.pub) {
      let pub = null, geo = null;
      try { pub = (await getJ("https://api.ipify.org?format=json")).ip; } catch {}
      try { const g = await getJ("http://ip-api.com/json/" + (pub || "") + "?fields=status,query,city,regionName,country,lat,lon,timezone,isp"); if (g.status === "success") { geo = g; pub = pub || g.query; } } catch {}
      NET = { pub, geo: geo || NET.geo || null, ts: Date.now() };
    }
    const g = NET.geo;
    if (g && Date.now() - WX.ts > 15 * 60000) {
      try {
        const w = await getJ(`https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m&timezone=auto`);
        const c = w.current || {};
        WX = { ok: true, temp: c.temperature_2m, feels: c.apparent_temperature, hum: c.relative_humidity_2m, code: c.weather_code, day: c.is_day, wind: c.wind_speed_10m, ts: Date.now() };
      } catch (e) { WX = { ...WX, ok: false, err: e.message, ts: Date.now() - 12 * 60000 }; }
    }
  } finally { netBusy = false; }
}
netRefresh();
const notify = (msg) => execFile(HOMEDIR + "/bin/bison-notify", [msg], { env: TENV }, () => {});
const locked = (ip) => { const f = FAILS.get(ip); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0; };
const rnd = (n = 32) => crypto.randomBytes(n).toString("hex");
// ---- Registro inicial: si no hay PANEL_PASS ni cuenta guardada, el primer acceso crea la cuenta con un código de un solo uso ----
// El código solo se muestra en el log del servicio y en ~/.config/bison/setup-code (permisos 600), así nadie de fuera puede adelantarse.
const SETUP_FILE = HOMEDIR + "/.config/bison/setup-code";
let SETUP_CODE = null;
const needsSetup = () => !PASS && !loadAuth().hash;
function ensureSetupCode() {
  if (!needsSetup()) { SETUP_CODE = null; try { fs.unlinkSync(SETUP_FILE); } catch {} return; }
  if (SETUP_CODE) return;
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let c = ""; for (const b of crypto.randomBytes(8)) c += A[b % A.length];
  SETUP_CODE = c.slice(0, 4) + "-" + c.slice(4);
  fs.mkdirSync(path.dirname(SETUP_FILE), { recursive: true }); fs.writeFileSync(SETUP_FILE, SETUP_CODE + "\n", { mode: 0o600 });
  console.log(`\n  Registro inicial pendiente. Abre el panel y usa este código: ${SETUP_CODE}\n  (también está en ${SETUP_FILE})\n`);
}
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

// ---- Registro de accesos: JSONL, rota a 2 MB (se guarda el anterior como .1) ----
const ALOG = HOMEDIR + "/.config/bison/panel-access.jsonl";
const shortUa = (ua) => {
  ua = String(ua || "");
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /^(curl|Wget|python|node|Go-http)/i.test(ua) ? ua.split(/[\/ ]/)[0] : ua ? "Otro" : "Desconocido";
  const o = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return o ? `${b} · ${o}` : b;
};
function alog(req, ev, detail) {
  try { if (fs.statSync(ALOG).size > 2e6) fs.renameSync(ALOG, ALOG + ".1"); } catch {}
  const e = { t: new Date().toISOString(), ip: clientIp(req), cc: String(req.headers["cf-ipcountry"] || "").slice(0, 2), ua: shortUa(req.headers["user-agent"]), host: String(req.headers.host || "").slice(0, 80), ev, d: String(detail || "").slice(0, 200) };
  try { fs.mkdirSync(path.dirname(ALOG), { recursive: true }); fs.appendFileSync(ALOG, JSON.stringify(e) + "\n", { mode: 0o600 }); } catch {}
}
function readLog(limit) {
  const lines = [];
  for (const f of [ALOG, ALOG + ".1"]) { try { lines.push(...fs.readFileSync(f, "utf8").split("\n").filter(Boolean).reverse()); } catch {} if (lines.length >= limit) break; }
  return lines.slice(0, limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
const stepUp = (req, b, what) => { // verificación extra para acciones sensibles
  const m = locked(clientIp(req)); if (m) return { code: 429, error: `Demasiados intentos. Espera ${m} min.` };
  const otp = loadOtp();
  if (otp && otp.secret && !otp.disabled) { const st = totpCheck(otp.secret, b.code, otp.last); if (!st) { fail(req, "código OTP (" + what + ")"); return { code: 403, error: "Código OTP incorrecto o ya usado", otp: true }; } otp.last = st; saveOtp(otp); return null; }
  if (!passOk(b.pass)) { fail(req, "contraseña (" + what + ")"); return { code: 403, error: "Contraseña incorrecta", pass: true }; }
  return null;
};
const fail = (req, why) => {
  const ip = clientIp(req), f = FAILS.get(ip) || { n: 0, until: 0, ts: 0 };
  if (Date.now() - f.ts > LOCK_MS) f.n = 0; f.ts = Date.now(); f.n++;
  alog(req, why === "captcha" ? "captcha_fail" : "login_fail", why);
  if (f.n >= LOCK_MAX) { f.until = Date.now() + LOCK_MS; f.n = 0; alog(req, "locked", "15 min por " + why); notify(`🔒 Panel Bison: IP ${ip} bloqueada 15 min (${why})`); }
  FAILS.set(ip, f);
};

// ---- Sesiones: token que rota cada hora; sin dispositivo de confianza caduca a los 15 min sin actividad ----
const IDLE_MS = +process.env.PANEL_IDLE_MS || 15 * 60e3, ROTATE_MS = +process.env.PANEL_ROTATE_MS || 60 * 60e3, ABS_MS = 12 * 3600e3, GRACE_MS = +process.env.PANEL_GRACE_MS || 2 * 60e3;
const isHttps = (req) => /"https"/.test(String(req.headers["cf-visitor"] || "")) || req.headers["x-forwarded-proto"] === "https";
const ck = (req, name, val, maxAge) => `${name}=${val}; Path=/;${maxAge != null ? ` Max-Age=${maxAge};` : ""} HttpOnly; SameSite=Strict${isHttps(req) ? "; Secure" : ""}`;
const addCookie = (res, c) => { const p = res.getHeader("Set-Cookie"); res.setHeader("Set-Cookie", p ? [].concat(p, c) : [c]); };
function newSession(req, res, deviceId) {
  const t = rnd(), now = Date.now(), s = { sid: rnd(6), created: now, rotated: now, lastActive: now, device: deviceId || null, ip: clientIp(req), ua: shortUa(req.headers["user-agent"]) };
  SESS.set(t, s); addCookie(res, ck(req, "bsid", t)); // cookie de sesión: se borra al cerrar el navegador
  return s;
}
const killSessions = (pred) => { for (const [k, v] of SESS) if (!v.alias && pred(v)) SESS.delete(k); };

// ---- Dispositivos de confianza: token propio (id.secreto) que rota cada vez que abre sesión ----
const DEV_FILE = HOMEDIR + "/.config/bison/panel-devices.json", DEV_MAX = 10, DEV_TTL = 90 * 864e5;
let DEVICES = (() => { try { return JSON.parse(fs.readFileSync(DEV_FILE, "utf8")); } catch { return []; } })();
const saveDevices = () => { fs.mkdirSync(path.dirname(DEV_FILE), { recursive: true }); fs.writeFileSync(DEV_FILE, JSON.stringify(DEVICES), { mode: 0o600 }); };
const clearDev = (req, res) => addCookie(res, ck(req, "bdev", "", 0));
function trustDevice(req, res, name) {
  if (DEVICES.length >= DEV_MAX) return null;
  const id = rnd(8), secret = rnd(), now = Date.now();
  const d = { id, name: String(name || `${shortUa(req.headers["user-agent"])} (${clientIp(req)})`).slice(0, 60), hash: sha(secret), prev: null, prevExp: 0, created: now, lastSeen: now, lastIp: clientIp(req), ua: shortUa(req.headers["user-agent"]) };
  DEVICES.push(d); saveDevices(); addCookie(res, ck(req, "bdev", `${id}.${secret}`, DEV_TTL / 1000));
  alog(req, "device_trusted", d.name); notify(`📱 Panel Bison: dispositivo de confianza añadido: ${d.name}`);
  return d;
}
function deviceFromCookie(req, res) {
  const raw = cookies(req).bdev; if (!raw) return null;
  const m = /^([a-f0-9]{16})\.([a-f0-9]{64})$/.exec(raw); if (!m) { clearDev(req, res); return null; }
  const d = DEVICES.find((x) => x.id === m[1]), now = Date.now();
  if (!d) { clearDev(req, res); return null; }
  if (now - d.lastSeen > DEV_TTL) { DEVICES = DEVICES.filter((x) => x !== d); saveDevices(); clearDev(req, res); alog(req, "device_expired", d.name); return null; }
  const h = sha(m[2]);
  if (safeEq(h, d.hash)) {
    const ns = rnd(); Object.assign(d, { prev: d.hash, prevExp: now + GRACE_MS, hash: sha(ns), lastSeen: now, lastIp: clientIp(req), ua: shortUa(req.headers["user-agent"]) });
    saveDevices(); addCookie(res, ck(req, "bdev", `${d.id}.${ns}`, DEV_TTL / 1000)); return d;
  }
  if (d.prev && d.prevExp > now && safeEq(h, d.prev)) return d; // otra petición simultánea con el token recién rotado
  // Token viejo reutilizado: alguien copió la cookie. Se revoca el dispositivo completo.
  DEVICES = DEVICES.filter((x) => x !== d); saveDevices(); killSessions((s) => s.device === d.id); clearDev(req, res);
  alog(req, "device_reuse", d.name); notify(`🚨 Panel Bison: token reutilizado en ${d.name} desde ${clientIp(req)}. Dispositivo revocado.`);
  return null;
}
function authenticate(req, res, passive) {
  const now = Date.now(); let t = cookies(req).bsid, s = t && SESS.get(t);
  if (s && s.alias) { if (s.exp < now) { SESS.delete(t); s = null; } else { t = s.alias; s = SESS.get(t); } }
  if (s) {
    const hi = req.headers["x-idle"] ?? (req._passive || passive ? "86400" : undefined); // el panel informa segundos sin teclado/ratón; los sondeos en segundo plano no cuentan como actividad
    s.lastActive = hi === undefined ? now : Math.max(s.lastActive, now - Math.min(Math.max(parseInt(hi, 10) || 0, 0), 86400) * 1000);
    let dead = null;
    if (s.device) { if (!DEVICES.some((d) => d.id === s.device)) dead = "dispositivo revocado"; }
    else if (now - s.lastActive > IDLE_MS) dead = "15 min sin actividad";
    else if (now - s.created > ABS_MS) dead = "12 h de sesión";
    if (dead) { SESS.delete(t); alog(req, "session_end", dead); s = null; }
    else {
      if (passive) return s;
      if (now - s.rotated > ROTATE_MS) { const nt = rnd(); SESS.set(nt, s); SESS.set(t, { alias: nt, exp: now + GRACE_MS }); s.rotated = now; addCookie(res, ck(req, "bsid", nt)); }
      return s;
    }
  }
  if (passive) return null;
  const d = deviceFromCookie(req, res);
  if (d) { alog(req, "device_login", d.name); return newSession(req, res, d.id); }
  return null;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of SESS) if (v.alias ? v.exp < now : (!v.device && (now - v.lastActive > IDLE_MS || now - v.created > ABS_MS))) SESS.delete(k);
  for (const [k, v] of PENDING) if (v.exp < now) PENDING.delete(k);
  for (const [k, v] of PRE) if (v.exp < now) PRE.delete(k);
  for (const [k, v] of CAPT) if (v.exp < now) CAPT.delete(k);
  const n = DEVICES.length; DEVICES = DEVICES.filter((d) => now - d.lastSeen <= DEV_TTL); if (DEVICES.length !== n) saveDevices();
}, 60e3).unref();

async function authRoutes(req, res, u) {
  const ip = clientIp(req);
  if (needsSetup()) {
    ensureSetupCode();
    if (u.pathname === "/login" || u.pathname === "/setup") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" }); res.end(SETUP_HTML); return true; }
    if (u.pathname === "/auth/setup" && req.method === "POST") {
      const m = locked(ip); if (m) { json(res, 429, { error: `Demasiados intentos. Espera ${m} min.` }); return true; }
      const { code, user, pass } = await body(req), norm = (x) => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!SETUP_CODE || !safeEq(norm(code), norm(SETUP_CODE))) { fail(req, "código de registro"); json(res, 401, { error: "Código de registro incorrecto" }); return true; }
      if (!/^[A-Za-z0-9._-]{3,32}$/.test(String(user || ""))) { json(res, 400, { error: "Usuario: 3 a 32 caracteres (letras, números, punto, guion)" }); return true; }
      if (String(pass || "").length < 10) { json(res, 400, { error: "La contraseña debe tener al menos 10 caracteres" }); return true; }
      writeJ(AUTH_FILE, { ...loadAuth(), user: String(user), hash: hashPass(pass), changed: new Date().toISOString() });
      ensureSetupCode(); alog(req, "setup", "cuenta inicial creada: " + user);
      json(res, 200, { ok: true }); return true;
    }
  } else if (u.pathname === "/setup") { res.writeHead(302, { Location: "/login" }); res.end(); return true; }
  if (u.pathname === "/login") {
    if (authenticate(req, res)) { res.writeHead(302, { Location: "/" }); res.end(); return true; } // dispositivo de confianza: entra directo
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" }); res.end(LOGIN_HTML); return true;
  }
  if (u.pathname === "/auth/logout") { // cerrar sesión también quita la confianza de este dispositivo (si no, entraría solo otra vez)
    const t = cookies(req).bsid, s = t && SESS.get(t);
    if (s && s.device) { const d = DEVICES.find((x) => x.id === s.device); DEVICES = DEVICES.filter((x) => x.id !== s.device); saveDevices(); killSessions((v) => v.device === s.device); if (d) alog(req, "device_revoked", d.name + " (al salir)"); }
    if (t) SESS.delete(t);
    alog(req, "logout", s && s.device ? "y dejó de confiar en el dispositivo" : "");
    addCookie(res, ck(req, "bsid", "", 0)); clearDev(req, res);
    res.writeHead(302, { Location: "/login" }); res.end(); return true;
  }
  if (u.pathname === "/auth/login" && req.method === "POST") {
    const m = locked(ip); if (m) { alog(req, "login_fail", "IP bloqueada"); json(res, 429, { error: `Demasiados intentos. Espera ${m} min.` }); return true; }
    const { user, pass, code, enroll, pre, captchaId, captcha, trust } = await body(req);
    let otp = loadOtp();
    if (pre || (enroll && PENDING.has(enroll))) {
      // Paso 2: el paso 1 (captcha + contraseña) ya se superó. Su token dura 5 min, es de un solo uso y solo vale desde la misma IP.
      const tk = String(pre || enroll), map = pre ? PRE : PENDING, p = map.get(tk);
      if (!p || p.exp < Date.now() || p.ip !== ip) { map.delete(tk); json(res, 401, { error: "El paso anterior caducó. Vuelve a escribir tu contraseña.", restart: true }); return true; }
      if (pre && p.nocode) { if (otp && !otp.disabled) { PRE.delete(tk); json(res, 401, { error: "El OTP se activó. Empieza de nuevo.", restart: true }); return true; } PRE.delete(tk); }
      else if (pre) {
        if (!otp) { PRE.delete(tk); json(res, 401, { error: "Configura primero el OTP.", restart: true }); return true; }
        const st = totpCheck(otp.secret, code, otp.last);
        if (!st) {
          fail(req, "código OTP");
          if (++p.tries >= 3) { PRE.delete(tk); json(res, 401, { error: "Demasiados códigos incorrectos. Empieza de nuevo.", restart: true }); return true; }
          json(res, 401, { error: "Código incorrecto o ya usado" }); return true;
        }
        otp.last = st; saveOtp(otp); PRE.delete(tk);
      } else {
        const st = totpCheck(p.secret, code, 0);
        if (!st) { fail(req, "código OTP"); json(res, 401, { error: "Código incorrecto, revisa la hora del teléfono" }); return true; }
        otp = { secret: p.secret, last: st, created: new Date().toISOString() }; saveOtp(otp); PENDING.delete(tk);
        alog(req, "otp_enrolled"); notify("🔐 Panel Bison: OTP activado");
      }
    } else {
      // Paso 1: captcha + usuario + contraseña
      if (!captchaOk(captchaId, captcha)) { fail(req, "captcha"); json(res, 401, { error: "Captcha incorrecto o vencido" }); return true; }
      if (!loginOk(user, pass)) { fail(req, "contraseña"); json(res, 401, { error: "Usuario o contraseña incorrectos" }); return true; }
      if (!otp) { // primer acceso: enrolar TOTP
        const secret = b32enc(crypto.randomBytes(20)), tok = rnd(16);
        PENDING.set(tok, { secret, ip, exp: Date.now() + 10 * 60e3 });
        const uri = `otpauth://totp/Bison:${encodeURIComponent(curUser())}?secret=${secret}&issuer=Bison%20Panel&algorithm=SHA1&digits=6&period=30`;
        const qr = await require(path.join(__dirname, "node_modules/qrcode")).toString(uri, { type: "svg", margin: 1, color: { dark: "#0f1115", light: "#ffffff" } });
        json(res, 200, { step: "enroll", enroll: tok, qr, secret }); return true;
      }
      if (otp.disabled) { const t = rnd(16); PRE.set(t, { ip, exp: Date.now() + 5 * 60e3, tries: 0, nocode: true }); json(res, 200, { step: "otp", pre: t, nocode: true }); return true; }
      if (!code) { const t = rnd(16); PRE.set(t, { ip, exp: Date.now() + 5 * 60e3, tries: 0 }); json(res, 200, { step: "otp", pre: t }); return true; }
      const st = totpCheck(otp.secret, code, otp.last); // compatibilidad: contraseña y código en una sola petición
      if (!st) { fail(req, "código OTP"); json(res, 401, { error: "Código OTP incorrecto o ya usado" }); return true; }
      otp.last = st; saveOtp(otp);
    }
    FAILS.delete(ip);
    let dev = null, trustError = null;
    if (trust) { dev = trustDevice(req, res); if (!dev) { trustError = `Ya hay ${DEV_MAX} dispositivos de confianza. Revoca uno en Seguridad.`; alog(req, "trust_limit"); } }
    newSession(req, res, dev && dev.id);
    alog(req, "login_ok", dev ? "dispositivo de confianza" : "sesión temporal");
    notify(`✅ Panel Bison: inicio de sesión desde ${ip} (${shortUa(req.headers["user-agent"])})`);
    json(res, 200, { ok: true, trustError }); return true;
  }
  if (u.pathname === "/auth/captcha") {
    if (locked(ip)) { json(res, 429, { error: "Bloqueado temporalmente" }); return true; }
    json(res, 200, newCaptcha(), { "Cache-Control": "no-store" }); return true;
  }
  if (u.pathname === "/auth/status") { json(res, 200, { enrolled: !!loadOtp(), otp: !(loadOtp() || {}).disabled, devices: DEVICES.length, max: DEV_MAX }); return true; }
  return false;
}

// ---- Detección de puertos en escucha (Android no deja leer /proc/net/tcp: se sondea 127.0.0.1) ----
// ---- Cloudflare Access: protege dominios del túnel con login por correo (PIN de un solo uso) ----
const CF_FILE = HOMEDIR + "/.config/bison/cloudflare.json";
const loadCf = () => { try { return JSON.parse(fs.readFileSync(CF_FILE, "utf8")); } catch { return null; } };
const saveCf = (o) => { fs.mkdirSync(path.dirname(CF_FILE), { recursive: true }); fs.writeFileSync(CF_FILE, JSON.stringify(o), { mode: 0o600 }); };
const cfAccount = () => { // AccountTag de las credenciales del túnel
  try { const id = fs.readFileSync(HOMEDIR + "/.cloudflared/tunnel-id", "utf8").trim(); return JSON.parse(fs.readFileSync(`${HOMEDIR}/.cloudflared/${id}.json`, "utf8")).AccountTag; } catch { return null; }
};
async function cfApi(token, method, p, payload) {
  const r = await fetch("https://api.cloudflare.com/client/v4" + p, { method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(20000) });
  let d = {}; try { d = await r.json(); } catch {}
  if (!r.ok || d.success === false) { const e = (d.errors || []).map((x) => `${x.code}: ${x.message}`).join("; ") || "HTTP " + r.status; throw new Error(e); }
  return d.result;
}
// ---- Tokens guardados en el celular: se listan enmascarados y se muestran solo con un código OTP nuevo ----
const readFileT = (f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return ""; } };
const envVal = (f, k) => { const m = new RegExp(`^${k}=["']?([^"'\\n]*)`, "m").exec(readFileT(f)); return m ? m[1].trim() : ""; };
const SECRETS = [
  { id: "cloudflare", label: "Cloudflare API token (Access)", where: "~/.config/bison/cloudflare.json", read: () => (loadCf() || {}).token || "" },
  { id: "backup", label: "Clave de cifrado de backups", where: "~/.config/bison/backup.key", read: () => readFileT(HOMEDIR + "/.config/bison/backup.key") },
  { id: "tunnel", label: "Secreto del túnel de Cloudflare", where: "~/.cloudflared/<id>.json", read: () => { try { const id = readFileT(HOMEDIR + "/.cloudflared/tunnel-id"); return JSON.parse(readFileT(`${HOMEDIR}/.cloudflared/${id}.json`)).TunnelSecret || ""; } catch { return ""; } } },
  { id: "telegram", label: "Bot de Telegram (alertas)", where: "~/.config/bison/telegram.env", read: () => envVal(HOMEDIR + "/.config/bison/telegram.env", "TG_TOKEN") },
];
const listSecrets = () => SECRETS.map((x) => { const v = x.read(); return { id: x.id, label: x.label, where: x.where, set: !!v, hint: v ? "…" + v.slice(-4) : "", len: v.length, revealable: !x.note, note: x.note || "" }; });

const tunnelHosts = () => { try { return fs.readFileSync(HOMEDIR + "/.cloudflared/hosts.list", "utf8").split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean); } catch { return []; } };
const EMAIL_RE = /^[^\s@<>"]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i, APATH_RE = /^\/[A-Za-z0-9._~\/-]{0,100}$/;
let accCache = { t: 0, apps: null, error: null };
async function accessApps(force) {
  const cf = loadCf(); if (!cf) return { apps: [], error: null };
  if (force || Date.now() - accCache.t > 30000) {
    try { const l = await cfApi(cf.token, "GET", `/accounts/${cf.account}/access/apps?per_page=200`); accCache = { t: Date.now(), apps: (l || []).map((a) => ({ id: a.id, domain: a.domain, name: a.name })), error: null }; }
    catch (e) { accCache = { t: Date.now(), apps: [], error: e.message }; }
  }
  return accCache;
}

const net = require("net");
let portCache = { t: 0, data: [] };
const probe = (port, ms = 250, host = "127.0.0.1") => new Promise((ok) => { const s = net.connect({ host, port }); const done = (v) => { s.destroy(); ok(v); }; s.setTimeout(ms, () => done(false)); s.once("connect", () => done(true)); s.once("error", () => done(false)); });
const httpTitle = (port) => new Promise((ok) => {
  const r = http.get({ host: "127.0.0.1", port, path: "/", timeout: 1500, headers: { "User-Agent": "bison-panel" } }, (res) => {
    let d = ""; res.setEncoding("utf8"); res.on("data", (c) => { d += c; if (d.length > 32768) res.destroy(); });
    const fin = () => { const m = d.match(/<title[^>]*>([^<]{1,80})/i); ok({ http: true, status: res.statusCode, title: m ? m[1].trim() : (res.headers.server || "") }); };
    res.on("end", fin); res.on("close", fin);
  });
  r.on("timeout", () => { r.destroy(); ok({ http: false }); }); r.on("error", () => ok({ http: false }));
});
let openPorts = [], scanning = null, scannedAt = 0;
const fullScan = () => scanning || (scanning = new Promise((ok) => {
  execFile(PFX + "/bin/nmap", ["-sT", "-Pn", "-n", "-T5", "--min-rate", "20000", "-p1024-65535", "127.0.0.1", "-oG", "-"], { env: TENV, timeout: 180000, maxBuffer: 4 << 20 }, (e, out) => {
    const l = [...String(out || "").matchAll(/(\d+)\/open/g)].map((m) => +m[1]);
    if (l.length) { openPorts = l; scannedAt = Date.now(); }
    scanning = null; portCache.t = 0; ok();
  });
}));
async function scanPorts(force) {
  if (force || Date.now() - scannedAt > 10 * 60e3) fullScan();
  if (Date.now() - portCache.t < 15e3 && portCache.data.length) return { scanning: !!scanning, at: scannedAt, ports: portCache.data };
  let open = openPorts;
  if (!open.length) { // primera vez: sondeo rápido de puertos conocidos mientras nmap termina
    const cand = new Set([3000, 3001, 3002, 3003, 3004, 3005, 3306, 5432, 6379, 7070, 7171, 8022, 9000, 23333, 30000]);
    for (let p = 8080; p <= 8199; p++) cand.add(p); for (let p = 18080; p <= 18099; p++) cand.add(p);
    open = []; await Promise.all([...cand].map(async (p) => { if (await probe(p, 400)) open.push(p); }));
  }
  open = [...open].sort((a, b) => a - b);
  // Etiquetas: PM2, servicios runit, nginx, sitios
  const label = {};
  try { for (const p of await call("list")) { const port = (p.pm2_env.env && p.pm2_env.env.PORT) || p.pm2_env.PORT; if (port) label[port] = { by: "PM2", name: p.name }; } } catch {}
  try {
    const sv = PFX + "/var/service";
    for (const n of fs.readdirSync(sv)) { let r = ""; try { r = fs.readFileSync(`${sv}/${n}/run`, "utf8"); } catch { continue; }
      for (const m of r.matchAll(/(?:--port[= ]|PORT=|-p |:)(\d{4,5})\b/g)) label[m[1]] = label[m[1]] || { by: "servicio", name: n }; }
  } catch {}
  try {
    let extra = []; try { extra = fs.readdirSync(SITES_DIR).filter((f) => f.endsWith(".conf")).map((f) => SITES_DIR + "/" + f); } catch {}
    const confs = [PFX + "/etc/nginx/nginx.conf", ...extra];
    for (const f of confs) for (const m of fs.readFileSync(f, "utf8").matchAll(/listen\s+(?:[\d.]+:)?(\d{4,5})/g)) label[m[1]] = label[m[1]] || { by: "nginx", name: path.basename(f) };
  } catch {}
  const pub = {}; try { for (const l of fs.readFileSync(HOMEDIR + "/.cloudflared/hosts.list", "utf8").split(/\r?\n/)) { const [h, p] = l.trim().split(/\s+/); if (p) (pub[p] = pub[p] || []).push(h); } } catch {}
  const data = await Promise.all(open.map(async (port) => ({ port, ...(label[port] || {}), ...(await httpTitle(port)), hosts: pub[port] || [] })));
  portCache = { t: Date.now(), data }; return { scanning: !!scanning, at: scannedAt, ports: data };
}

// ---- Servicios (runit) y visor embebido ----
const SVD = PFX + "/var/service";
const PORT_HINT = { filebrowser: [18081], "code-server": [18085], gitea: [18088], "mcs-web": [23333], "mcs-daemon": [24444], redis: [6379], mariadb: [3306], mysqld: [3306], postgres: [5432], sshd: [8022], nginx: [], "php-fpm": [] };
const SVC_INFO = { ttyd: "Terminal web", filebrowser: "Archivos", "code-server": "VS Code web", glances: "Monitor del sistema", adminer: "Bases de datos (web)", gitea: "Git", "uptime-kuma": "Monitor de disponibilidad", vaultwarden: "Contraseñas", "mcs-web": "MCSManager", "mcs-daemon": "MCSManager daemon", nginx: "Servidor web", "php-fpm": "PHP", mariadb: "MariaDB", mysqld: "MySQL", postgres: "PostgreSQL", redis: "Redis", cloudflared: "Túnel Cloudflare", sshd: "SSH", crond: "Tareas programadas", "telegram-bot": "Bot de Telegram", pm2panel: "Este panel" };
const SVC_CRIT = new Set([SELF, "nginx", "cloudflared", "sshd"]); // no se pueden detener desde el panel (perderías el acceso)
// Visor: apps servidas bajo /view/<id>/ en el mismo origen (con la sesión del panel). strip = quitar el prefijo antes de pasarlo.
const VIEWS = {
  ttyd: { port: 18082, strip: true, basic: () => { const cc = loadCreds().ttyd; if (cc && cc.pass) return Buffer.from(`${cc.user}:${cc.pass}`).toString("base64"); const m = /\s-c\s+(["']?)([^\s"']+)\1/.exec(readFileT(SVD + "/ttyd/run")); return m ? Buffer.from(m[2]).toString("base64") : null; } },
  filebrowser: { port: 18081, strip: false, sandbox: /^\/api\/(raw|preview)\b/ },
  "code-server": { port: 18085, strip: true },
  glances: { port: 18083, strip: true },
  adminer: { port: 18084, strip: true },
};
const runTxt = (n) => readFileT(`${SVD}/${n}/run`);
const svcPorts = (n) => { const set = new Set(PORT_HINT[n] || []); if (!PORT_HINT[n] || PORT_HINT[n].length) for (const m of runTxt(n).matchAll(/(?:--port[= ]|PORT=|-p |:)(\d{4,5})\b/g)) set.add(+m[1]); return [...set]; };
const nginxFronts = () => { // puerto interno -> puertos de nginx que lo publican
  const map = {}, sites = [];
  let files = [PFX + "/etc/nginx/nginx.conf"]; try { files = files.concat(fs.readdirSync(SITES_DIR).filter((f) => f.endsWith(".conf")).map((f) => SITES_DIR + "/" + f)); } catch {}
  for (const f of files) for (const blk of readFileT(f).split(/\bserver\s*\{/).slice(1)) {
    const l = /listen\s+(?:[\d.]+:)?(\d{4,5})/.exec(blk); if (!l) continue;
    const pp = /proxy_pass\s+http:\/\/127\.0\.0\.1:(\d{4,5})/.exec(blk), root = /\broot\s+([^;\s]+)/.exec(blk);
    if (pp) (map[pp[1]] = map[pp[1]] || []).push(+l[1]); else sites.push({ port: +l[1], root: root ? root[1].replace(HOMEDIR, "~") : "", php: /fastcgi_pass/.test(blk), file: path.basename(f) });
  }
  return { map, sites };
};
const hostsByPort = () => { const pub = {}; for (const l of readFileT(HOMEDIR + "/.cloudflared/hosts.list").split(/\r?\n/)) { const [h, p] = l.trim().split(/\s+/); if (p) (pub[p] = pub[p] || []).push(h); } return pub; };
let svcCache = { t: 0, data: null };
const credFor = (n) => { const all = loadCreds(), c = all[n] || (n === "mysqld" ? all.mariadb : null); return c ? { user: c.user || "", pass: !!c.pass } : null; };
const autoFor = (n) => !!AUTOLOGIN[n] && (n === "adminer" ? !!(loadCreds().mariadb || loadCreds().postgres || loadCreds().adminer) : !!(loadCreds()[n] || {}).pass);
async function services(force) {
  if (!force && svcCache.data && Date.now() - svcCache.t < 5000) return svcCache.data;
  let names = []; try { names = fs.readdirSync(SVD).filter((n) => fs.existsSync(`${SVD}/${n}/run`)).sort(); } catch {}
  const st = await run(PFX + "/bin/sv", ["status", ...names.map((n) => `${SVD}/${n}`)], 15000), stat = {};
  for (const line of st.out.split(/\n/)) { const m = /^(\w+): ([^:]+): (?:\(pid (\d+)\) )?(\d+)s(?:, (normally \w+))?/.exec(line); if (m) stat[path.basename(m[2])] = { state: m[1], pid: m[3] ? +m[3] : null, secs: +m[4], note: m[5] || "" }; }
  const { map: fronts, sites } = nginxFronts(), pub = hostsByPort(), acc = new Set(((await accessApps()).apps || []).map((a) => a.domain.split("/")[0]));
  const lanIp = (localIps().find((a) => /^wlan|^eth/.test(a.ifc)) || localIps()[0] || {}).ip || null;
  const lanOf = async (ports) => lanIp ? (await Promise.all([...new Set(ports)].map(async (p) => (await probe(p, 300, lanIp)) ? p : null))).filter(Boolean) : [];
  const hostsOf = (ports) => [...new Set(ports.flatMap((p) => pub[p] || []))].map((h) => ({ host: h, protected: acc.has(h) }));
  const svcs = await Promise.all(names.map(async (n) => {
    const ports = svcPorts(n), front = [...new Set(ports.flatMap((p) => fronts[p] || []))], s = stat[n] || { state: "?" };
    const listen = s.state === "run" ? (await Promise.all(ports.map(async (p) => (await probe(p, 300)) ? p : null))).filter(Boolean) : [];
    const lan = s.state === "run" ? await lanOf([...front, ...ports]) : [];
    return { name: n, info: SVC_INFO[n] || "", ...s, ports, listen, front, lan, hosts: hostsOf([...ports, ...front]), view: VIEWS[n] ? `/view/${n}/` : null, crit: SVC_CRIT.has(n), cred: credFor(n), auto: autoFor(n) };
  }));
  let apps = []; try { apps = (await call("list")).map((p) => { const port = +((p.pm2_env.env && p.pm2_env.env.PORT) || p.pm2_env.PORT) || null; const fr = port ? fronts[port] || [] : [];
    return { id: p.pm_id, name: p.name, state: p.pm2_env.status, secs: p.pm2_env.pm_uptime ? Math.round((Date.now() - p.pm2_env.pm_uptime) / 1000) : 0, port, front: fr, hosts: hostsOf(port ? [port, ...fr] : []), mem: p.monit ? p.monit.memory : 0, cpu: p.monit ? p.monit.cpu : 0 }; }); } catch {}
  await Promise.all(apps.map(async (a) => { a.lan = a.state === "online" && a.port ? await lanOf([...a.front, a.port]) : []; }));
  const used = new Set([...svcs.flatMap((x) => x.front), ...apps.flatMap((x) => x.front)]);
  const webs = sites.filter((w) => !used.has(w.port)).map((w) => ({ ...w, hosts: hostsOf([w.port]) }));
  await Promise.all(webs.map(async (w) => { w.lan = await lanOf([w.port]); }));
  const tunnelOnly = Object.keys(pub).filter((p) => !svcs.some((x) => x.ports.includes(+p) || x.front.includes(+p)) && !apps.some((a) => a.port === +p || a.front.includes(+p)) && !webs.some((w) => w.port === +p)).map((p) => ({ port: +p, hosts: hostsOf([p]) }));
  svcCache = { t: Date.now(), data: { services: svcs, apps, webs, other: tunnelOnly, lanIp } }; return svcCache.data;
}
// Credenciales de las apps (para entrar sin escribirlas). Se guardan con permisos 600 en el celular.
const CRED_ALIAS = { filebrowser: "filebrowser", ttyd: "ttyd", codeserver: "code-server", gitea: "gitea", mariadb: "mariadb", mysql: "mariadb", postgres: "postgres", postgresql: "postgres", redis: "redis", vaultwarden: "vaultwarden", vault: "vaultwarden", uptimekuma: "uptime-kuma", uptime: "uptime-kuma", glances: "glances", adminer: "adminer", mcsmanager: "mcs-web", mcs: "mcs-web" };
const CRED_USER = { mariadb: "root", postgres: "postgres", vaultwarden: "admin token" };
const loadCreds = () => readJ(CREDS_FILE, {});
const saveCreds = (c) => writeJ(CREDS_FILE, c);
const credKey = (k) => { const n = String(k).toLowerCase().replace(/[^a-z0-9]/g, ""); for (const suf of ["", "root", "admin", "token", "admintoken", "pass", "password", "login", "user"]) { if (suf && !n.endsWith(suf)) continue; const b = suf ? n.slice(0, -suf.length) : n; if (CRED_ALIAS[b]) return CRED_ALIAS[b]; } return null; };
function importCreds(text) {
  const cur = loadCreds(), added = [], ignored = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z][A-Za-z0-9_.-]{0,40})\s*[=:]\s*(.+?)\s*$/.exec(line); if (!m || /^#/.test(line)) continue;
    const svc = credKey(m[1]); if (!svc) { ignored.push(m[1]); continue; }
    let v = m[2].replace(/^(["'])(.*)\1$/, "$2"), user = CRED_USER[svc] || "", pass = v;
    const i = v.indexOf(":"); if (i > 0 && !["vaultwarden", "redis"].includes(svc)) { user = v.slice(0, i); pass = v.slice(i + 1); }
    cur[svc] = { user, pass, from: m[1], at: Date.now() }; added.push(svc);
  }
  saveCreds(cur); return { added: [...new Set(added)], ignored: [...new Set(ignored)].slice(0, 30) };
}
const credList = () => Object.entries(loadCreds()).map(([svc, c]) => ({ svc, user: c.user || "", hasPass: !!c.pass, from: c.from || "", at: c.at || 0, auto: !!AUTOLOGIN[svc] || (svc === "mariadb" && !!AUTOLOGIN.adminer) }));
// Entrar automáticamente en el visor: el panel inicia sesión en la app (en el celular) y entrega solo la cookie/sesión al navegador.
const upReq = (port, method, p, headers, payload) => new Promise((ok, ko) => { const r = http.request({ host: "127.0.0.1", port, method, path: p, headers: { "User-Agent": "bison-panel", ...headers }, timeout: 8000 }, (res) => { let d = ""; res.setEncoding("utf8"); res.on("data", (c) => d += c); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: d })); }); r.on("timeout", () => r.destroy(new Error("sin respuesta"))); r.on("error", ko); if (payload) r.write(payload); r.end(); });
const ckPairs = (sc) => [].concat(sc || []).map((c) => c.split(";")[0]);
const AUTOLOGIN = {
  filebrowser: async (c) => { const r = await upReq(18081, "POST", "/view/filebrowser/api/login", { "Content-Type": "application/json" }, JSON.stringify({ username: c.user, password: c.pass, recaptcha: "" }));
    if (r.status !== 200 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(r.body.trim())) throw new Error("Filebrowser rechazó el usuario o la contraseña");
    const t = r.body.trim(); return { html: `<script>try{localStorage.setItem("jwt",${JSON.stringify(t)})}catch(e){}document.cookie="auth=${t}; path=/view/filebrowser; SameSite=Strict";location.replace("/view/filebrowser/files/")</script>` }; },
  "code-server": async (c) => { const r = await upReq(18085, "POST", "/login", { "Content-Type": "application/x-www-form-urlencoded" }, "base=.&password=" + encodeURIComponent(c.pass));
    const sc = [].concat(r.headers["set-cookie"] || []).filter((x) => /code-server-session=/.test(x)); if (!sc.length) throw new Error("code-server rechazó la contraseña");
    return { cookies: sc, to: "/view/code-server/" }; },
  adminer: async (c, all) => { const db = all.mariadb || all.adminer || all.postgres; if (!db) throw new Error("Carga las credenciales de MariaDB"); const pg = !all.mariadb && !all.adminer && !!all.postgres;
    const g = await upReq(18084, "GET", "/", {}); let jar = ckPairs(g.headers["set-cookie"]);
    const form = new URLSearchParams({ "auth[driver]": pg ? "pgsql" : "server", "auth[server]": "127.0.0.1", "auth[username]": db.user || (pg ? "postgres" : "root"), "auth[password]": db.pass, "auth[db]": "" }).toString();
    const r = await upReq(18084, "POST", "/", { "Content-Type": "application/x-www-form-urlencoded", Cookie: jar.join("; ") }, form);
    if (r.status !== 302) throw new Error("Adminer rechazó el usuario o la contraseña");
    const sc = [].concat(g.headers["set-cookie"] || [], r.headers["set-cookie"] || []); const loc = String(r.headers.location || "/").replace(/^https?:\/\/[^/]+/, "");
    return { cookies: sc, to: "/view/adminer" + (loc.startsWith("/") ? loc : "/" + loc) }; },
};
async function viewAutoLogin(req, res, id) {
  const all = loadCreds(), c = all[id] || {}, fn = AUTOLOGIN[id];
  const page = (msg) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); res.end(`<body style="background:#0d1117;color:#c9d1d9;font:14px system-ui;padding:24px">${msg}<p><a style="color:#58a6ff" href="/view/${id}/">Abrir la pantalla de inicio de ${id}</a></p></body>`); };
  if (!fn || (id !== "adminer" && !c.pass)) { res.writeHead(302, { Location: `/view/${id}/` }); return res.end(); }
  try {
    const r = await fn(c, all); alog(req, "action", "visor · entrada automática · " + id);
    if (r.html) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); return res.end(r.html); }
    const pre = `/view/${id}`, sc = r.cookies.map((x) => /;\s*path=/i.test(x) ? x.replace(/;\s*path=[^;]*/i, `; Path=${pre}/`) : x + `; Path=${pre}/`).map((x) => x.replace(/;\s*domain=[^;]*/i, ""));
    const mine = res.getHeader("Set-Cookie"); res.setHeader("Set-Cookie", [].concat(mine || [], sc)); res.writeHead(302, { Location: r.to }); res.end();
  } catch (e) { page("No se pudo entrar automáticamente: " + String(e.message || e).replace(/[<>&]/g, "")); }
}
const PANEL_CK = new Set(["bsid", "bdev"]);
const stripPanelCookies = (c) => String(c || "").split(/;\s*/).filter((x) => x && !PANEL_CK.has(x.split("=")[0])).join("; ");
function viewHeaders(req, id, v) {
  const h = { ...req.headers, host: `127.0.0.1:${v.port}`, "x-forwarded-prefix": `/view/${id}`, "x-forwarded-host": req.headers.host || "", "x-forwarded-proto": isHttps(req) ? "https" : "http" };
  const c = stripPanelCookies(h.cookie); if (c) h.cookie = c; else delete h.cookie;
  delete h["x-idle"]; delete h.origin; delete h.referer;
  if (v.basic && !h.authorization) { const b = v.basic(); if (b) h.authorization = "Basic " + b; }
  return h;
}
function viewProxy(req, res, id, rest) {
  const v = VIEWS[id], pre = `/view/${id}`, target = v.strip ? rest : pre + rest;
  const pr = http.request({ host: "127.0.0.1", port: v.port, method: req.method, path: target, headers: viewHeaders(req, id, v) }, (r) => {
    const h = { ...r.headers }; delete h["x-frame-options"];
    // Que Cloudflare no reescriba scripts/HTML (Rocket Loader, minify, ofuscación de correos): rompe code-server y otras apps bajo su CSP
    h["cache-control"] = /no-transform/i.test(h["cache-control"] || "") ? h["cache-control"] : (h["cache-control"] ? h["cache-control"] + ", no-transform" : "no-transform");
    if (h["content-security-policy"]) h["content-security-policy"] = h["content-security-policy"].replace(/frame-ancestors[^;]*;?/i, "");
    if (v.strip && h.location) h.location = h.location.replace(new RegExp(`^https?://(127\\.0\\.0\\.1|localhost):${v.port}`), "").replace(/^\/(?!\/)/, pre + "/");
    let sc = [].concat(h["set-cookie"] || []); if (v.strip) sc = sc.map((c) => /;\s*path=/i.test(c) ? c.replace(/;\s*path=\/(?=;|$)/i, `; Path=${pre}/`) : c + `; Path=${pre}/`);
    const mine = res.getHeader("Set-Cookie"); sc = [].concat(mine || [], sc); delete h["set-cookie"]; if (sc.length) res.setHeader("Set-Cookie", sc);
    if (v.sandbox && v.sandbox.test(v.strip ? rest : rest)) h["content-security-policy"] = "sandbox allow-scripts allow-popups allow-forms allow-downloads";
    res.writeHead(r.statusCode, h); r.pipe(res);
  });
  pr.on("error", () => { if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/html; charset=utf-8" }); res.end(`<body style="background:#0d1117;color:#c9d1d9;font:14px system-ui;padding:24px">${id} no responde en el puerto ${v.port}. Revisa que el servicio esté activo.</body>`); });
  req.pipe(pr);
}
function viewUpgrade(req, sock, head) {
  const u = new URL(req.url, "http://x"), m = /^\/view\/([\w-]+)(\/.*)?$/.exec(u.pathname), v = m && VIEWS[m[1]];
  const o = req.headers.origin;
  if (!v || (o && new URL(o).host !== req.headers.host) || !authenticate(req, null, true)) { sock.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
  const target = (v.strip ? (m[2] || "/") : u.pathname) + u.search, h = viewHeaders(req, m[1], v);
  const up = net.connect(v.port, "127.0.0.1", () => {
    let s = `GET ${target} HTTP/1.1\r\n`; for (const [k, val] of Object.entries(h)) s += `${k}: ${val}\r\n`;
    up.write(s + "\r\n"); if (head && head.length) up.write(head); sock.pipe(up).pipe(sock);
  });
  const kill = () => { sock.destroy(); up.destroy(); }; up.on("error", kill); sock.on("error", kill);
}

pm2.connect((err) => {
  if (err) { console.error(err); process.exit(1); }
  http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    try {
      if (await authRoutes(req, res, u)) return;
      const vm = /^\/view\/([\w-]+)(\/.*)?$/.exec(u.pathname);
      if (vm) req._passive = true;
      const S = authenticate(req, res); req.sess = S;
      if (!S && vm) { res.writeHead(401, { "Content-Type": "text/html; charset=utf-8" }); return res.end('<body style="background:#0d1117;color:#c9d1d9;font:14px system-ui;padding:24px">Sesión del panel caducada. <a style="color:#58a6ff" href="/login" target="_top">Entrar</a></body>'); }
      if (!S) {
        if (u.pathname.startsWith("/api/")) return json(res, 401, { error: "sesión expirada", login: true });
        res.writeHead(302, { Location: "/login" }); return res.end();
      }
      if (req.method === "POST") { // anti-CSRF: el origen debe coincidir con el host
        const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) { alog(req, "action", "bloqueado: origen " + o); return json(res, 403, { error: "origen no permitido" }); }
        if (u.pathname.startsWith("/api/")) res.on("finish", () => { // auditoría de cambios (nunca registra tokens ni contraseñas)
          const b = req._b || {};
          alog(req, "action", [u.pathname.slice(5), b.action, b.name || b.host || (b.id != null ? "#" + b.id : ""), b.path, res.statusCode >= 400 ? "error " + res.statusCode : ""].filter(Boolean).join(" · "));
        });
      }
      if (vm) {
        if (req.method === "POST") { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) { res.writeHead(403); return res.end(); } }
        if (!VIEWS[vm[1]]) { res.writeHead(404); return res.end("visor no disponible"); }
        if (!vm[2]) { res.writeHead(302, { Location: `/view/${vm[1]}/` + u.search }); return res.end(); }
        if (vm[2] === "/__login") return viewAutoLogin(req, res, vm[1]);
        return viewProxy(req, res, vm[1], vm[2] + u.search);
      }
      if (u.pathname === "/api/net") { netRefresh(); const g = NET.geo; return json(res, 200, { local: localIps(), pub: NET.pub || null, place: g ? { city: g.city, region: g.regionName, country: g.country, tz: g.timezone, isp: g.isp } : null, wx: WX.ok || WX.temp != null ? WX : null }); }
      if (u.pathname === "/api/device") { devRefresh(); return json(res, 200, DEV); }
      if (u.pathname === "/api/services" && req.method === "GET") return json(res, 200, await services(u.searchParams.has("force")));
      if (u.pathname === "/api/services" && req.method === "POST") {
        const b = await body(req), name = String(b.name || ""), act = String(b.action || "");
        if (!["restart", "stop", "start"].includes(act)) return json(res, 400, { error: "acción inválida" });
        let names = []; try { names = fs.readdirSync(SVD); } catch {}
        if (!names.includes(name) || !fs.existsSync(`${SVD}/${name}/run`)) return json(res, 404, { error: "servicio desconocido" });
        if (act === "stop" && SVC_CRIT.has(name)) return json(res, 400, { error: "no se puede detener " + name + " desde el panel" });
        svcCache.t = 0;
        if (name === SELF) { json(res, 200, { ok: true, out: "reiniciando el panel…" }); setTimeout(() => run(PFX + "/bin/sv", [act, `${SVD}/${name}`]), 500); return; }
        const r = await run(PFX + "/bin/sv", [act === "restart" ? "restart" : act === "stop" ? "down" : "up", `${SVD}/${name}`], 30000);
        return json(res, r.ok ? 200 : 500, r.ok ? { ok: true, out: r.out } : { error: r.out || "falló" });
      }

      if (u.pathname === "/api/profile" && req.method === "GET") {
        const pr = readJ(PROFILE_FILE, {}), o = loadOtp() || {}, a = loadAuth();
        return json(res, 200, { user: curUser(), name: pr.name || "", avatar: pr.avatar || "", otp: { enabled: !!(o.secret && !o.disabled), created: o.created || null }, passChanged: a.changed || null, passFromEnv: !a.hash, trusted: !!S.device, creds: credList() });
      }
      if (u.pathname === "/api/profile" && req.method === "POST") {
        const b = await body(req), pr = readJ(PROFILE_FILE, {});
        if (b.name != null) pr.name = String(b.name).trim().slice(0, 60);
        if (b.avatar != null) { const av = String(b.avatar); if (av && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(av) || av.length > 400000)) return json(res, 400, { error: "imagen no válida (PNG, JPG o WebP, máx. 300 KB)" }); pr.avatar = av; }
        writeJ(PROFILE_FILE, pr); return json(res, 200, { ok: true });
      }
      if (u.pathname === "/api/account/password" && req.method === "POST") {
        const b = await body(req), nu = String(b.user || curUser()).trim(), np = String(b.next || "");
        if (!passOk(b.current)) { fail(req, "contraseña actual"); return json(res, 403, { error: "La contraseña actual no es correcta" }); }
        if (!/^[A-Za-z0-9._@-]{3,32}$/.test(nu)) return json(res, 400, { error: "Usuario: 3–32 letras, números o . _ @ -" });
        if (np && (np.length < 10 || !/[a-z]/i.test(np) || !/\d/.test(np))) return json(res, 400, { error: "La contraseña nueva necesita 10+ caracteres con letras y números" });
        if (otpOn()) { const bad = stepUp(req, b, "cambiar contraseña"); if (bad) return json(res, bad.code, bad); }
        const a = loadAuth(); a.user = nu; if (np) { a.hash = hashPass(np); a.changed = new Date().toISOString(); } else if (!a.hash) a.hash = hashPass(b.current);
        writeJ(AUTH_FILE, a);
        let closed = 0; if (b.logoutOthers) { const me = S; for (const [k, v] of SESS) if (!v.alias && v !== me) { SESS.delete(k); closed++; } const n = DEVICES.length; DEVICES = DEVICES.filter((d) => d.id === S.device); if (DEVICES.length !== n) { closed += n - DEVICES.length; saveDevices(); } }
        alog(req, "password_changed", (np ? "contraseña" : "") + (nu !== USER ? " · usuario " + nu : "") + (closed ? ` · ${closed} sesiones cerradas` : ""));
        notify(`🔑 Panel Bison: se cambió ${np ? "la contraseña" : "el usuario"} desde ${clientIp(req)}`);
        return json(res, 200, { ok: true, closed });
      }
      if (u.pathname === "/api/account/otp" && req.method === "POST") {
        const b = await body(req), act = String(b.action || "");
        if (act === "confirm") {
          const p = OTPSET.get(String(b.tok || "")); if (!p || p.exp < Date.now() || p.sess !== S) return json(res, 400, { error: "La configuración caducó, empieza de nuevo" });
          const st = totpCheck(p.secret, b.code, 0); if (!st) return json(res, 403, { error: "Código incorrecto, revisa la hora del teléfono" });
          OTPSET.delete(String(b.tok)); saveOtp({ secret: p.secret, last: st, created: new Date().toISOString() });
          alog(req, "otp_enrolled", p.regen ? "regenerado" : "activado"); notify(`🔐 Panel Bison: OTP ${p.regen ? "regenerado" : "activado"} desde ${clientIp(req)}`); return json(res, 200, { ok: true });
        }
        if (!passOk(b.pass)) { fail(req, "contraseña (OTP)"); return json(res, 403, { error: "Contraseña incorrecta" }); }
        if (otpOn()) { const o = loadOtp(), st = totpCheck(o.secret, b.code, o.last); if (!st) { fail(req, "código OTP (gestionar OTP)"); return json(res, 403, { error: "Código OTP actual incorrecto o ya usado" }); } o.last = st; saveOtp(o); }
        if (act === "disable") { saveOtp({ disabled: true, at: new Date().toISOString() }); alog(req, "otp_disabled"); notify(`⚠️ Panel Bison: OTP desactivado desde ${clientIp(req)}`); return json(res, 200, { ok: true }); }
        if (act === "setup") {
          const secret = b32enc(crypto.randomBytes(20)), tok = rnd(16);
          for (const [k, v] of OTPSET) if (v.exp < Date.now()) OTPSET.delete(k);
          OTPSET.set(tok, { secret, exp: Date.now() + 10 * 60e3, sess: S, regen: otpOn() });
          const uri = `otpauth://totp/Bison:${encodeURIComponent(curUser())}?secret=${secret}&issuer=Bison%20Panel&algorithm=SHA1&digits=6&period=30`;
          const qr = await require(path.join(__dirname, "node_modules/qrcode")).toString(uri, { type: "svg", margin: 1, color: { dark: "#0f1115", light: "#ffffff" } });
          return json(res, 200, { tok, qr, secret });
        }
        return json(res, 400, { error: "acción inválida" });
      }
      if (u.pathname === "/api/creds" && req.method === "GET") return json(res, 200, credList());
      if (u.pathname === "/api/creds" && req.method === "POST") {
        const b = await body(req), act = String(b.action || ""), all = loadCreds();
        if (act === "import") { if (String(b.text || "").length > 60000) return json(res, 400, { error: "archivo demasiado grande" }); const r = importCreds(b.text); svcCache.t = 0; alog(req, "action", "credenciales importadas: " + r.added.join(", ")); return json(res, 200, r); }
        const svc = String(b.svc || "").toLowerCase(); if (!/^[a-z0-9-]{2,30}$/.test(svc)) return json(res, 400, { error: "servicio inválido" });
        if (act === "set") { const c = all[svc] || {}; c.user = String(b.user || "").slice(0, 80); if (b.pass) c.pass = String(b.pass).slice(0, 300); c.at = Date.now(); c.from = c.from || "manual"; all[svc] = c; saveCreds(all); svcCache.t = 0; return json(res, 200, { ok: true }); }
        if (act === "rm") { delete all[svc]; saveCreds(all); svcCache.t = 0; return json(res, 200, { ok: true }); }
        if (act === "clear") { saveCreds({}); svcCache.t = 0; return json(res, 200, { ok: true }); }
        return json(res, 400, { error: "acción inválida" });
      }
      if (u.pathname === "/api/creds/reveal" && req.method === "POST") {
        const b = await body(req), svc = String(b.svc || ""), c = loadCreds()[svc]; if (!c || !c.pass) return json(res, 404, { error: "sin contraseña guardada" });
        if (!S.device) { const bad = stepUp(req, b, "copiar contraseña " + svc); if (bad) return json(res, bad.code, bad); } // dispositivo de confianza: directo
        alog(req, "token_reveal", "contraseña de " + svc); return json(res, 200, { value: c.pass, user: c.user || "" });
      }
      if (u.pathname === "/api/security") {
        const now = Date.now();
        return json(res, 200, {
          session: { trusted: !!S.device, device: S.device, idleLeft: S.device ? null : Math.max(0, IDLE_MS - (now - S.lastActive)), rotatesIn: Math.max(0, ROTATE_MS - (now - S.rotated)), created: S.created, ip: S.ip, ua: S.ua },
          devices: DEVICES.map((d) => ({ id: d.id, name: d.name, created: d.created, lastSeen: d.lastSeen, lastIp: d.lastIp, ua: d.ua, current: d.id === S.device })).sort((a, b) => b.lastSeen - a.lastSeen),
          max: DEV_MAX, sessions: [...SESS.values()].filter((v) => !v.alias).length,
        });
      }
      if (u.pathname === "/api/devices" && req.method === "POST") {
        const { action, id, name } = await body(req);
        if (action === "trust_this") {
          if (S.device) return json(res, 400, { error: "este dispositivo ya es de confianza" });
          const d = trustDevice(req, res); if (!d) return json(res, 400, { error: `Límite de ${DEV_MAX} dispositivos. Revoca uno primero.` });
          S.device = d.id; return json(res, 200, { ok: true });
        }
        if (action === "revoke_others") {
          const gone = DEVICES.filter((d) => d.id !== S.device); DEVICES = DEVICES.filter((d) => d.id === S.device); saveDevices();
          killSessions((v) => v !== S); alog(req, "device_revoked", `todos los demás (${gone.length})`); notify(`⚠️ Panel Bison: se revocaron ${gone.length} dispositivos y se cerraron las demás sesiones`);
          return json(res, 200, { ok: true });
        }
        const d = DEVICES.find((x) => x.id === id); if (!d) return json(res, 404, { error: "no existe" });
        if (action === "rename") { const n = String(name || "").trim().slice(0, 60); if (!n) return json(res, 400, { error: "nombre vacío" }); d.name = n; saveDevices(); return json(res, 200, { ok: true }); }
        if (action === "revoke") {
          DEVICES = DEVICES.filter((x) => x !== d); saveDevices(); killSessions((v) => v.device === d.id);
          if (d.id === S.device) clearDev(req, res);
          alog(req, "device_revoked", d.name); return json(res, 200, { ok: true });
        }
        return json(res, 400, { error: "accion" });
      }
      if (u.pathname === "/api/accesslog/clear" && req.method === "POST") {
        const { days } = await body(req), d = Math.max(0, Math.min(parseInt(days, 10) || 0, 3650));
        let kept = 0, removed = 0;
        if (!d) { for (const f of [ALOG, ALOG + ".1"]) { try { removed += fs.readFileSync(f, "utf8").split("\n").filter(Boolean).length; fs.unlinkSync(f); } catch {} } }
        else {
          const cut = Date.now() - d * 864e5, keep = [];
          for (const f of [ALOG + ".1", ALOG]) { try { for (const l of fs.readFileSync(f, "utf8").split("\n").filter(Boolean)) { let t = 0; try { t = Date.parse(JSON.parse(l).t); } catch {} if (t >= cut) keep.push(l); else removed++; } } catch {} }
          try { fs.unlinkSync(ALOG + ".1"); } catch {}
          fs.writeFileSync(ALOG, keep.length ? keep.join("\n") + "\n" : "", { mode: 0o600 }); kept = keep.length;
        }
        alog(req, "log_cleared", d ? `${removed} eventos de más de ${d} días` : `${removed} eventos (todo)`); // deja constancia del borrado
        return json(res, 200, { ok: true, removed, kept });
      }
      if (u.pathname === "/api/tokens") return json(res, 200, listSecrets());
      if (u.pathname === "/api/tokens/reveal" && req.method === "POST") {
        const { id, code } = await body(req), sct = SECRETS.find((x) => x.id === id);
        if (!sct) return json(res, 404, { error: "no existe" });
        if (sct.note) return json(res, 400, { error: sct.note });
        const m = locked(clientIp(req)); if (m) return json(res, 429, { error: `Demasiados intentos. Espera ${m} min.` });
        const bad = stepUp(req, req._b || {}, "ver token"); if (bad) return json(res, bad.code, bad);
        const v = sct.read(); if (!v) return json(res, 404, { error: "no está configurado" });
        alog(req, "token_reveal", sct.label); notify(`👁️ Panel Bison: se mostró «${sct.label}» desde ${clientIp(req)}`);
        return json(res, 200, { value: v });
      }
      if (u.pathname === "/api/accesslog") return json(res, 200, readLog(Math.min(parseInt(u.searchParams.get("limit"), 10) || 300, 2000)));
      if (u.pathname === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" }); return res.end(HTML); }
      if (u.pathname === "/api/ports") return json(res, 200, await scanPorts(u.searchParams.get("t") === "1"));
      if (u.pathname === "/api/list") {
        const l = await call("list");
        return json(res, 200, l.map((p) => ({
          id: p.pm_id, name: p.name, status: p.pm2_env.status, cpu: p.monit.cpu, mem: p.monit.memory,
          restarts: p.pm2_env.restart_time, uptime: p.pm2_env.pm_uptime, interp: p.pm2_env.exec_interpreter,
          script: p.pm2_env.pm_exec_path, port: (p.pm2_env.env && p.pm2_env.env.PORT) || (p.pm2_env.PORT) || "",
        })));
      }
      if (u.pathname === "/api/logs") {
        const l = await call("describe", u.searchParams.get("id"));
        const e = l[0] && l[0].pm2_env; if (!e) return json(res, 404, {});
        return json(res, 200, { out: tail(e.pm_out_log_path), err: tail(e.pm_err_log_path) });
      }
      if (u.pathname === "/api/action" && req.method === "POST") {
        const { action, id } = await body(req);
        if (action === "flush") { // vaciar logs de una app (o de todas con id "all")
          if (id !== "all" && !/^\d+$/.test(String(id))) return json(res, 400, { error: "app inválida" });
          await call("flush", id === "all" ? "all" : Number(id)); return json(res, 200, { ok: true });
        }
        if (!["restart", "stop", "start", "reload", "delete"].includes(action)) return json(res, 400, { error: "accion" });
        await call(action === "start" ? "restart" : action, id);
        if (action !== "delete") await call("dump").catch(() => {});
        return json(res, 200, { ok: true });
      }
      if (u.pathname === "/api/new" && req.method === "POST") {
        const { name, script, cwd, interpreter, port } = await body(req);
        if (!name || !script) return json(res, 400, { error: "faltan datos" });
        const opts = { name, script, cwd: cwd || path.dirname(script), max_memory_restart: "300M", env: port ? { PORT: String(port) } : {} };
        if (interpreter && interpreter !== "node") opts.interpreter = interpreter;
        await call("start", opts); await call("dump").catch(() => {});
        return json(res, 200, { ok: true });
      }
      if (u.pathname === "/api/tunnels") {
        const hosts = (() => { try { return fs.readFileSync(HOMEDIR + "/.cloudflared/hosts.list", "utf8"); } catch { return ""; } })()
          .split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((a) => a[0]).map(([host, port]) => ({ host, port }));
        if (Date.now() - tinfo.t > 30000) {
          const sv = await run(PFX + "/bin/sv", ["status", "cloudflared"], 10000);
          const inf = await run(PFX + "/bin/cloudflared", ["tunnel", "info", "-o", "json", "bison"], 20000);
          let conns = null; try { conns = (JSON.parse(inf.out).conns || []).reduce((n, c) => n + ((c.conns || []).length), 0); } catch {}
          tinfo = { t: Date.now(), data: { service: sv.out.split(":")[0] || "?", conns } };
        }
        return json(res, 200, { hosts, ...tinfo.data });
      }
      if (u.pathname === "/api/tunnel" && req.method === "POST") {
        const { action, host, port } = await body(req);
        const h = String(host || "").trim().toLowerCase();
        if (!HOST_RE.test(h)) return json(res, 400, { error: "dominio inválido" });
        let r;
        if (action === "add") {
          const p = parseInt(port, 10);
          if (!(p >= 1024 && p <= 65535)) return json(res, 400, { error: "puerto inválido" });
          r = await run(HOMEDIR + "/bin/bison-tunnel", ["add", h, String(p)], 90000);
        } else if (action === "rm") r = await run(HOMEDIR + "/bin/bison-tunnel", ["rm", h], 60000);
        else return json(res, 400, { error: "accion" });
        tinfo.t = 0;
        return json(res, r.ok ? 200 : 500, r.ok ? { ok: true, out: r.out } : { error: r.out.split(/\n/).slice(-3).join(" ") });
      }
      if (u.pathname === "/api/access") {
        const cf = loadCf();
        if (req.method === "GET") {
          const a = await accessApps(u.searchParams.get("f") === "1");
          return json(res, 200, { configured: !!cf, emails: cf ? cf.emails : [], tokenHint: cf ? "…" + cf.token.slice(-4) : "", account: cf ? cf.account : cfAccount(), hosts: tunnelHosts(), apps: a.apps || [], error: a.error });
        }
        if (req.method === "POST") {
          const { action, host, path: ap, token, emails } = await body(req);
          if (action === "config") {
            const em = String(emails || "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
            if (!em.length || em.length > 10 || !em.every((e) => EMAIL_RE.test(e))) return json(res, 400, { error: "correos inválidos" });
            const tk = String(token || "").trim() || (cf && cf.token);
            if (!tk || !/^[A-Za-z0-9_-]{30,120}$/.test(tk)) return json(res, 400, { error: "token inválido" });
            const account = cfAccount(); if (!account) return json(res, 500, { error: "no encuentro la cuenta del túnel" });
            try { await cfApi(tk, "GET", `/accounts/${account}/access/apps?per_page=1`); }
            catch (e) { return json(res, 400, { error: "Cloudflare rechazó el token: " + e.message }); }
            saveCf({ token: tk, emails: em, account }); accCache.t = 0;
            return json(res, 200, { ok: true });
          }
          if (action === "forget") { try { fs.unlinkSync(CF_FILE); } catch {} accCache.t = 0; return json(res, 200, { ok: true }); }
          if (!cf) return json(res, 400, { error: "configura primero el token" });
          const h = String(host || "").trim().toLowerCase(), p = String(ap || "").trim();
          if (!HOST_RE.test(h) || !tunnelHosts().includes(h)) return json(res, 400, { error: "ese dominio no está publicado en el túnel" });
          if (p && !APATH_RE.test(p)) return json(res, 400, { error: "ruta inválida (ej. /admin)" });
          const domain = h + p;
          try {
            if (action === "on") {
              const include = cf.emails.map((email) => ({ email: { email } }));
              const app = await cfApi(cf.token, "POST", `/accounts/${cf.account}/access/apps`, {
                name: "Bison · " + domain, domain, type: "self_hosted", session_duration: "24h", app_launcher_visible: false,
                policies: [{ name: "Solo dueño", decision: "allow", include }],
              });
              if (!app.policies || !app.policies.length) // API antigua: política aparte
                await cfApi(cf.token, "POST", `/accounts/${cf.account}/access/apps/${app.id}/policies`, { name: "Solo dueño", decision: "allow", include, precedence: 1 });
              notify(`🛡️ Panel Bison: Cloudflare Access activado en ${domain}`);
            } else if (action === "off") {
              const a = await accessApps(true);
              const ids = (a.apps || []).filter((x) => x.domain === domain).map((x) => x.id);
              if (!ids.length) return json(res, 404, { error: "no hay Access en " + domain });
              for (const id of ids) await cfApi(cf.token, "DELETE", `/accounts/${cf.account}/access/apps/${id}`);
              notify(`⚠️ Panel Bison: Cloudflare Access quitado de ${domain}`);
            } else return json(res, 400, { error: "accion" });
          } catch (e) { accCache.t = 0; return json(res, 502, { error: "Cloudflare: " + e.message }); }
          accCache.t = 0; return json(res, 200, { ok: true });
        }
      }
      if (u.pathname === "/api/dirs") { // navegador de carpetas dentro de HOME
        const abs = safeRoot(u.searchParams.get("path") || ".") || HOMEDIR;
        let ents = [];
        try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return json(res, 400, { error: "no se puede leer" }); }
        const show = (n) => !n.startsWith(".") || u.searchParams.get("hidden") === "1";
        const dirs = ents.filter((e) => e.isDirectory() && show(e.name) && e.name !== "node_modules").map((e) => e.name).sort((a, b) => a.localeCompare(b));
        const files = ents.filter((e) => e.isFile() && show(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
        return json(res, 200, { path: path.relative(HOMEDIR, abs), dirs, files: files.slice(0, 500) });
      }
      if (u.pathname === "/api/mkdir" && req.method === "POST") {
        const { parent, name } = await body(req);
        const p = safeRoot(parent || "."), n = String(name || "").trim();
        if (!p || !FILE_RE.test(n)) return json(res, 400, { error: "nombre inválido" });
        fs.mkdirSync(path.join(p, n), { recursive: true });
        return json(res, 200, { ok: true, path: path.relative(HOMEDIR, path.join(p, n)) });
      }
      if (u.pathname === "/api/sites") {
        const sites = loadSites();
        const hosts = (() => { try { return fs.readFileSync(HOMEDIR + "/.cloudflared/hosts.list", "utf8"); } catch { return ""; } })()
          .split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((a) => a[0]);
        const out = hosts.map(([host, port]) => ({ host, port, ...(sites[host] || { type: "proxy" }), root: sites[host] && sites[host].root ? path.relative(HOMEDIR, sites[host].root) : "" }));
        return json(res, 200, out);
      }
      if (u.pathname === "/api/site" && req.method === "POST") {
        const b = await body(req);
        const host = String(b.host || "").trim().toLowerCase();
        if (!HOST_RE.test(host)) return json(res, 400, { error: "dominio inválido" });
        const type = b.type;
        if (!["static", "php", "app", "proxy"].includes(type)) return json(res, 400, { error: "tipo inválido" });
        const sites = loadSites(), prev = sites[host] || {};
        const s = { type };
        if (b.root) { s.root = safeRoot(b.root); if (!s.root) return json(res, 400, { error: "carpeta inválida (debe estar dentro de tu home)" }); }
        if (type === "static" || type === "php") {
          if (!s.root) s.root = `${SITES_DIR}/${host}`;
          s.index = String(b.index || (type === "php" ? "index.php" : "index.html")).trim();
          if (!FILE_RE.test(s.index)) return json(res, 400, { error: "archivo inválido" });
          s.spa = !!b.spa;
          s.port = (prev.type === "static" || prev.type === "php") && prev.port ? prev.port : freePort(sites);
          if (!s.port) return json(res, 500, { error: "sin puertos libres" });
          fs.mkdirSync(s.root, { recursive: true });
          const idx = path.join(s.root, s.index);
          if (!fs.existsSync(idx)) fs.writeFileSync(idx, type === "php" ? `<?php echo "<h1>${host}</h1><p>PHP ".PHP_VERSION." en Bison</p>";\n` : `<!doctype html><meta charset=utf-8><title>${host}</title><h1>${host}</h1><p>Sitio en Bison. Sube tus archivos a esta carpeta.</p>\n`);
          fs.writeFileSync(confFile(host), nginxConf(host, s));
          const r = await reloadNginx();
          if (!r.ok) { fs.rmSync(confFile(host), { force: true }); await reloadNginx(); return json(res, 500, { error: "nginx: " + r.out.split(/\n/).slice(-2).join(" ") }); }
        } else {
          s.port = parseInt(b.port, 10);
          if (!(s.port >= 1024 && s.port <= 65535)) return json(res, 400, { error: "puerto inválido" });
          fs.rmSync(confFile(host), { force: true });
          if (prev.type === "static" || prev.type === "php") await reloadNginx();
          if (type === "app") {
            if (!s.root) return json(res, 400, { error: "falta carpeta de la app" });
            s.index = String(b.index || "").trim();
            if (!FILE_RE.test(s.index)) return json(res, 400, { error: "archivo de arranque inválido" });
            s.interpreter = ["node", "python", "bash"].includes(b.interpreter) ? b.interpreter : "node";
            const name = appName(host);
            await call("delete", name).catch(() => {});
            const opts = { name, script: path.join(s.root, s.index), cwd: s.root, max_memory_restart: "300M", env: { PORT: String(s.port), HOST: "127.0.0.1" } };
            if (s.interpreter !== "node") opts.interpreter = s.interpreter;
            await call("start", opts); await call("dump").catch(() => {});
            s.app = name;
          }
        }
        const t = await run(HOMEDIR + "/bin/bison-tunnel", ["add", host, String(s.port)], 90000);
        if (!t.ok) return json(res, 500, { error: "túnel: " + t.out.split(/\n/).slice(-2).join(" ") });
        sites[host] = s; saveSites(sites); tinfo.t = 0;
        return json(res, 200, { ok: true, port: s.port });
      }
      if (u.pathname === "/api/site/rm" && req.method === "POST") {
        const host = String((await body(req)).host || "").trim().toLowerCase();
        if (!HOST_RE.test(host)) return json(res, 400, { error: "dominio inválido" });
        const sites = loadSites(), s = sites[host];
        await run(HOMEDIR + "/bin/bison-tunnel", ["rm", host], 60000);
        if (s && (s.type === "static" || s.type === "php")) { fs.rmSync(confFile(host), { force: true }); await reloadNginx(); }
        if (s && s.app) { await call("delete", s.app).catch(() => {}); await call("dump").catch(() => {}); }
        delete sites[host]; saveSites(sites); tinfo.t = 0;
        return json(res, 200, { ok: true });
      }
      json(res, 404, { error: "no" });
    } catch (e) { json(res, 500, { error: String(e.message || e) }); }
  }).on("upgrade", viewUpgrade).listen(PORT, process.env.HOST || "127.0.0.1",() => { console.log(`Bison Panel v${VERSION} en ${process.env.HOST || "127.0.0.1"}:${PORT}`); ensureSetupCode(); });
});
