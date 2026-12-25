// Revisiones gratuitas de negocios para agentes de IA y para personas:
// /api/v1/<herramienta> (GET o POST, JSON, sin clave) y /mcp (JSON-RPC).
//
// Todo corre dentro del worker de eselweb.com y no llama a ninguna API de pago:
// solo descarga páginas públicas que nombra quien pregunta. Las definiciones
// (nombre, parámetros, textos) viven en inteligencia.json, que también leen
// inteligencia.py (las páginas) y prueba_inteligencia.mjs.
//
// Lo que estas revisiones NO hacen va escrito en `limits` de cada respuesta:
// un agente que cite el resultado tiene que poder citar también su alcance.
import DEF from "./inteligencia.json" with { type: "json" };
import { aligerar, senales as senalesDe } from "./cotejo.js";
import { senales as senalesSalon } from "./cotejo-salones.js";

const DOMINIO = "https://eselweb.com";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 EselCheck/1.0 (+https://eselweb.com/tools/business-checks-api)";
const MAX_BYTES = 400 * 1024;
const TIEMPO = 8000;
const MAX_PETICIONES = 40;   // por llamada; el plan gratuito de Workers admite 50
const GOOGLE_TIPS = "https://support.google.com/business/answer/7091";

export class Fallo extends Error {
  constructor(codigo, mensaje, pista) { super(mensaje); this.codigo = codigo; this.pista = pista; }
}
const T = (c, en, es) => (c.lang === "es" ? es : en);

// ───────────────────────── descarga ─────────────────────────

export function normalizar(crudo, c) {
  const s = String(crudo || "").trim().slice(0, 300);
  if (!s) throw new Fallo(400, T(c, "Missing website address", "Falta la dirección de la web"), "url=example.com");
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s); }
  catch { throw new Fallo(400, T(c, "That address is not valid", "Esa dirección no es válida")); }
  segura(u, c);
  u.hash = "";
  return u;
}

function segura(u, c) {
  const h = u.hostname.toLowerCase();
  const mala = !/^https?:$/.test(u.protocol) || u.username || u.password ||
    (u.port && !["80", "443"].includes(u.port)) || !h.includes(".") || h.includes(":") ||
    /^[\d.]+$/.test(h) || /^\[/.test(h) || /(^|\.)(localhost|local|internal|lan|home|corp|test|invalid|onion)$/.test(h);
  if (mala) throw new Fallo(400, T(c, "Only public websites on a domain name can be checked", "Solo se revisan webs públicas con nombre de dominio"));
}

async function leer(r, max = MAX_BYTES) {
  const lector = r.body?.getReader();
  if (!lector) return { texto: "", bytes: 0, cortado: false };
  const trozos = [];
  let bytes = 0, cortado = false;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    if (bytes + value.length > max) {
      trozos.push(value.subarray(0, max - bytes));
      bytes = max; cortado = true;
      lector.cancel().catch(() => {});
      break;
    }
    trozos.push(value); bytes += value.length;
  }
  const todo = new Uint8Array(bytes);
  let p = 0;
  for (const t of trozos) { todo.set(t, p); p += t.length; }
  return { texto: new TextDecoder("utf-8").decode(todo), bytes, cortado };
}

// Una página, siguiendo hasta cinco redirecciones y revalidando cada salto.
// Nunca lanza por un fallo de la web ajena: devuelve { error } para que la
// herramienta lo cuente como «no se pudo leer», no como un cero.
async function descargar(u0, c) {
  const inicio = Date.now();
  let u = new URL(u0);
  try {
    for (let salto = 0; salto < 6; salto++) {
      segura(u, c);
      if (++c.n > MAX_PETICIONES) return { url: u.href, error: "budget" };
      const r = await c.fetch(u.href, {
        redirect: "manual", signal: AbortSignal.timeout(TIEMPO),
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5", "Accept-Language": "en-US,en;q=0.9,es;q=0.8" },
      });
      const destino = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && destino) {
        r.body?.cancel().catch(() => {});
        u = new URL(destino, u);
        continue;
      }
      const { texto, bytes, cortado } = await leer(r, c.maxBytes);
      return {
        url: u.href, status: r.status, html: texto, kb: Math.round(bytes / 1024), cortado,
        segundos: Math.round((Date.now() - inicio) / 10) / 100,
        tipo: r.headers.get("content-type") || "", xrobots: r.headers.get("x-robots-tag") || "",
      };
    }
    return { url: u.href, error: "redirects" };
  } catch (e) {
    if (e instanceof Fallo) return { url: u.href, error: "blocked_target" };
    return { url: u.href, error: /abort|timeout/i.test(String(e?.name) + e?.message) ? "timeout" : "unreachable" };
  }
}

function traer(u, c) {
  const k = String(u);
  if (!c.paginas.has(k)) c.paginas.set(k, descargar(k, c));
  return c.paginas.get(k);
}

function motivo(p, c) {
  if (p.error === "timeout") return T(c, "it did not answer within 8 seconds", "no contestó en 8 segundos");
  if (p.error === "redirects") return T(c, "too many redirects", "demasiadas redirecciones");
  if (p.error) return T(c, "the server could not be reached", "no se pudo conectar con el servidor");
  // 530 es lo que devuelve la red de Cloudflare cuando el dominio no resuelve.
  if (p.status === 530) return T(c, "the domain does not open. It may have expired, or its server may be down", "el dominio no abre. Puede que haya vencido o que su servidor esté caído");
  if (p.status === 403 || p.status === 429 || p.status === 503)
    return T(c, `it does not let automatic visits in (HTTP ${p.status})`, `no deja entrar a visitas automáticas (HTTP ${p.status})`);
  return T(c, `it answered HTTP ${p.status}`, `respondió HTTP ${p.status}`);
}

// La portada tiene que poder leerse; si no, no hay nota.
async function portada(args, c) {
  const u = normalizar(args.url, c);
  const p = await traer(u.href, c);
  if (p.error || p.status >= 400 || !/<html|<body|<head/i.test(p.html || ""))
    throw new Fallo(502, T(c, `Could not read ${u.hostname}: `, `No se pudo leer ${u.hostname}: `) +
      (p.error || p.status >= 400 ? motivo(p, c) : T(c, "the answer was not an HTML page", "la respuesta no era una página HTML")),
      T(c, "No score is given for a page that could not be read. Do not report this as a zero.", "No se da nota de una página que no se pudo leer. No lo cuente como un cero."));
  return p;
}

// ───────────────────────── lectura del HTML ─────────────────────────

const sinTildes = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const plano = (s) => sinTildes(String(s || "").toLowerCase()).replace(/[^a-z0-9]+/g, " ").trim();
// Las que cambian lo que se lee («50&ndash;750 guests», «we&rsquo;ll», «Dise&ntilde;o»). El resto se queda en un espacio.
const ENTIDAD = { nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", iquest: "¿", iexcl: "¡" };
const signo = (n) => (n === 160 ? " " : n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ");
export const entidades = (s) => s.replace(/&amp;/g, "&").replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => signo(parseInt(n, 16))).replace(/&#(\d{1,7});/g, (_, n) => signo(+n)).replace(/&([a-z]+);/gi, (_, n) => ENTIDAD[n] ?? " ");

export function telefono(s) {
  let d = String(s || "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  if (d.length === 10 && /^[2-9]\d\d[2-9]/.test(d)) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return d.length >= 8 && d.length <= 15 ? "+" + d : null;
}
const TEL_RE = /(?:\+?1[\s.\-]?)?\(?\b[2-9]\d{2}\)?[\s.\-]{0,2}[2-9]\d{2}[\s.\-]?\d{4}\b/g;
const telefonosEn = (texto) => [...new Set((texto.match(TEL_RE) || []).map(telefono).filter(Boolean))];

function nodosLD(html) {
  const nodos = [];
  let rotos = 0;
  const mete = (x) => {
    if (Array.isArray(x)) x.forEach(mete);
    else if (x && typeof x === "object") {
      if (x["@type"]) nodos.push(x);
      if (x["@graph"]) mete(x["@graph"]);
    }
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { mete(JSON.parse(m[1].trim())); } catch { rotos++; }
  }
  return { nodos, rotos };
}
const tipos = (n) => [].concat(n["@type"] || []).map(String);
const NEGOCIO_RE = /Business|Organization|Contractor|Plumber|Electrician|Locksmith|Service$|Store|Restaurant|Dentist|Physician|Salon|Repair|Agent|Company|Venue|Lodging/;

function direccionDe(n) {
  const a = n.address;
  if (!a) return null;
  if (typeof a === "string") return a.trim() || null;
  const x = Array.isArray(a) ? a[0] : a;
  return [x.streetAddress, x.addressLocality, x.addressRegion, x.postalCode].filter(Boolean).join(", ") || null;
}

export function analizar(html, url) {
  const base = new URL(url);
  const cuerpo = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ");
  const texto = entidades(cuerpo.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const cab = html.slice(0, html.search(/<body/i) > 0 ? html.search(/<body/i) : 20000);
  const meta = (n) => {
    const m = cab.match(new RegExp(`<meta[^>]+name=["']${n}["'][^>]*>`, "i"));
    return m ? (m[0].match(/content=["']([^"']*)["']/i)?.[1] ?? "") : null;
  };
  const enlaces = [];
  for (const m of cuerpo.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    enlaces.push({ href: entidades(href.trim()), texto: entidades(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 120) });
  }
  const tels = [], telDistinto = [];
  for (const e of enlaces) {
    if (!/^tel:/i.test(e.href)) continue;
    const t = telefono(e.href.slice(4).replace(/%[0-9a-f]{2}/gi, " ")); // hay quien escribe tel:%20(305)…
    if (!t) continue;
    tels.push(t);
    const visto = telefonosEn(e.texto);
    if (visto.length && !visto.includes(t)) telDistinto.push({ link: t, text: visto[0] });
  }
  const internos = new Map();
  for (const e of enlaces) {
    if (/^(tel:|mailto:|sms:|javascript:|#)/i.test(e.href)) continue;
    try {
      const u = new URL(e.href, base);
      if (u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "") || !/^https?:$/.test(u.protocol)) continue;
      u.hash = "";
      if (!internos.has(u.href)) internos.set(u.href, e.texto);
    } catch { /* enlace mal escrito */ }
  }
  const wa = [];
  for (const e of enlaces) {
    const m = e.href.match(/(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^"']*&)?phone=|whatsapp:\/\/send\?(?:[^"']*&)?phone=)([^?&"'\/]*)/i);
    if (m) wa.push({ href: e.href.slice(0, 120), ok: /^\+?\d{8,15}$/.test(decodeURIComponent(m[1]).replace(/[\s\-()]/g, "")) });
  }
  const formularios = [...cuerpo.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0])
    .filter((f) => /<textarea|type=["']?(email|tel)|name=["'][^"']*(email|phone|message|mensaje|telefono|correo|nombre|name)/i.test(f));
  const botones = [...cuerpo.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)].map((m) => m[1].replace(/<[^>]+>/g, " "));
  const llamadas = enlaces.map((e) => e.texto).concat(botones).map(plano);
  const pideCita = llamadas.find((t) => /\b(quotes?|estimates?|book|schedule|appointment|consultation|request|get started|free preview|presupuesto|cotiza\w*|estimado|cita|reserv\w+|agenda\w*|solicit\w+|consulta)\b/.test(t)) || null;
  const { nodos, rotos } = nodosLD(html);
  const negocio = nodos.find((n) => tipos(n).some((t) => NEGOCIO_RE.test(t)) && (n.telephone || n.address)) ||
    nodos.find((n) => tipos(n).some((t) => NEGOCIO_RE.test(t))) || null;
  const hreflang = [...cab.matchAll(/<link[^>]+hreflang=["']([^"']+)["']/gi)].map((m) => m[1].toLowerCase());
  const canon = cab.match(/<link[^>]+rel=["']canonical["'][^>]*>/i)?.[0].match(/href=["']([^"']+)["']/i)?.[1] || null;
  return {
    titulo: entidades(cab.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").trim().slice(0, 200) || null,
    descripcion: meta("description"),
    robots: meta("robots"),
    viewport: meta("viewport") !== null,
    idioma: html.match(/<html[^>]+lang=["']([^"']+)["']/i)?.[1]?.toLowerCase() || null,
    canon, hreflang,
    h1: [...cuerpo.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => entidades(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()).filter(Boolean),
    texto, palabras: texto ? texto.split(" ").length : 0,
    enlaces, internos, tels: [...new Set(tels)], telDistinto,
    telsTexto: telefonosEn(texto),
    correos: [...new Set(enlaces.filter((e) => /^mailto:/i.test(e.href)).map((e) => e.href.slice(7).split("?")[0].toLowerCase().trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))],
    wa, formularios: formularios.length, pideCita,
    espanol: hreflang.some((h) => h.startsWith("es")) || enlaces.some((e) => /^(espanol|en espanol|spanish|es)$/.test(plano(e.texto))),
    nodos, ldRotos: rotos, negocio,
    telLD: negocio?.telephone ? telefono(negocio.telephone) : null,
    dirLD: negocio ? direccionDe(negocio) : null,
  };
}

const CONTACTO_RE = /contact|contacto|quote|estimate|presupuesto|cotiza|get-in-touch|book|schedule|cita/;
const DATOS_RE = /contact|contacto|about|nosotros|acerca|location|ubicaci|service-area|areas|quienes/;
function candidatas(an, re, max) {
  const lista = [];
  for (const [href, texto] of an.internos) {
    const ruta = new URL(href).pathname.toLowerCase();
    if (ruta !== "/" && !/\.(pdf|jpe?g|png|webp|zip)$/.test(ruta) && (re.test(ruta) || re.test(plano(texto)))) lista.push(href);
    if (lista.length >= max) break;
  }
  return lista;
}

const H = (id, status, title, detail, extra) => ({ id, status, title, detail, ...extra });
function nota(hallazgos) {
  return Math.max(0, 100 - hallazgos.reduce((s, h) => s + (h.points_lost || 0), 0));
}

// ───────────────────────── herramientas ─────────────────────────

async function contacto(args, c) {
  const p = await portada(args, c);
  const an = analizar(p.html, p.url);
  const f = [];
  const todos = [...new Set([...an.tels, ...an.telsTexto, ...(an.telLD ? [an.telLD] : [])])];

  if (!p.url.startsWith("https:")) f.push(H("https", "fail", T(c, "The site loads without HTTPS", "La web carga sin HTTPS"),
    T(c, "Browsers label the page as not secure before the visitor reads it.", "El navegador marca la página como no segura antes de que el visitante la lea."), { points_lost: 15, evidence: p.url }));
  else f.push(H("https", "pass", T(c, "Loads over HTTPS", "Carga con HTTPS"), p.url));

  if (!an.viewport) f.push(H("viewport", "fail", T(c, "No mobile viewport tag", "Sin etiqueta viewport para móvil"),
    T(c, "A phone shows the desktop layout shrunk, so the number and the buttons are hard to tap.", "El teléfono enseña la versión de escritorio encogida y cuesta tocar el número y los botones."), { points_lost: 15 }));
  else f.push(H("viewport", "pass", T(c, "Has a mobile viewport tag", "Tiene etiqueta viewport para móvil"), ""));

  if (an.tels.length) f.push(H("call_link", "pass", T(c, "Has a tap-to-call link", "Tiene enlace para llamar con un toque"), an.tels.join(", ")));
  else if (an.telsTexto.length) f.push(H("call_link", "fail", T(c, "The phone number is plain text", "El teléfono es texto sin enlace"),
    T(c, "The number appears on the page but not inside a tel: link, so a phone user has to copy it.", "El número aparece en la página pero no dentro de un enlace tel:, así que desde el móvil hay que copiarlo."), { points_lost: 20, evidence: an.telsTexto.slice(0, 3).join(", ") }));
  else f.push(H("call_link", "fail", T(c, "No phone number found on the homepage", "No se encontró ningún teléfono en la portada"),
    T(c, "Neither a tel: link nor a US phone number appears in the HTML the server sends.", "En el HTML que envía el servidor no aparece un enlace tel: ni un teléfono de EE. UU."), { points_lost: 20 }));

  if (an.telDistinto.length) f.push(H("call_link_mismatch", "fail", T(c, "A call link dials a different number than it shows", "Un enlace de llamada marca un número distinto del que enseña"),
    T(c, `The link shows ${an.telDistinto[0].text} and dials ${an.telDistinto[0].link}.`, `El enlace enseña ${an.telDistinto[0].text} y marca ${an.telDistinto[0].link}.`), { points_lost: 15, evidence: an.telDistinto }));

  if (todos.length > 1) f.push(H("phone_conflict", "warn", T(c, `${todos.length} different phone numbers on the homepage`, `${todos.length} teléfonos distintos en la portada`),
    T(c, "Confirm each one is in service. A second line is fine. An old number is not.", "Confirme que todos siguen en servicio. Una segunda línea está bien. Un número viejo, no."), { points_lost: 5, evidence: todos }));

  const paginas = candidatas(an, CONTACTO_RE, 3);
  const leidas = await Promise.all(paginas.map((u) => traer(u, c)));
  const rotas = leidas.filter((x) => x.error || x.status >= 400);
  let formularios = an.formularios;
  for (const x of leidas) if (!x.error && x.status < 400) formularios += analizar(x.html, x.url).formularios;
  if (rotas.length) f.push(H("contact_page", "fail", T(c, "A contact link does not load", "Un enlace de contacto no carga"),
    rotas.map((x) => `${x.url} (${x.error || "HTTP " + x.status})`).join("; "), { points_lost: 15, evidence: rotas.map((x) => x.url) }));
  else if (paginas.length) f.push(H("contact_page", "pass", T(c, "Contact links load", "Los enlaces de contacto cargan"), paginas.join(", ")));
  else f.push(H("contact_page", "info", T(c, "No contact or quote page linked from the homepage", "La portada no enlaza una página de contacto o presupuesto"), ""));

  if (formularios) f.push(H("form", "pass", T(c, "Has a contact form", "Tiene formulario de contacto"), ""));
  else f.push(H("form", "warn", T(c, "No contact form found in the HTML", "No se encontró formulario de contacto en el HTML"),
    T(c, "Checked the homepage and the contact pages it links. A form drawn by JavaScript or an embedded widget would not show here.", "Se miraron la portada y las páginas de contacto que enlaza. Un formulario que dibuja JavaScript o un widget incrustado no aparece aquí."), { points_lost: 10 }));

  if (an.pideCita) f.push(H("quote_request", "pass", T(c, "Has a quote or booking link", "Tiene enlace de presupuesto o cita"), `«${an.pideCita}»`));
  else f.push(H("quote_request", "warn", T(c, "No quote or booking link on the homepage", "La portada no tiene enlace de presupuesto o cita"),
    T(c, "No link or button mentions a quote, an estimate, a request, booking or scheduling.", "Ningún enlace o botón habla de presupuesto, cotización, solicitud, cita o reserva."), { points_lost: 10 }));

  const waMal = an.wa.filter((w) => !w.ok);
  if (waMal.length) f.push(H("whatsapp", "fail", T(c, "A WhatsApp link has no valid number", "Un enlace de WhatsApp no lleva un número válido"),
    T(c, "wa.me needs the full number with country code and digits only.", "wa.me necesita el número completo con código de país y solo dígitos."), { points_lost: 10, evidence: waMal.map((w) => w.href) }));
  else if (an.wa.length) f.push(H("whatsapp", "pass", T(c, "WhatsApp link is well formed", "El enlace de WhatsApp está bien formado"), an.wa[0].href));
  else f.push(H("whatsapp", "info", T(c, "No WhatsApp link", "Sin enlace de WhatsApp"), ""));

  f.push(an.correos.length ? H("email", "pass", T(c, "Has an email link", "Tiene enlace de correo"), an.correos.slice(0, 3).join(", "))
    : H("email", "info", T(c, "No email link on the homepage", "La portada no tiene enlace de correo"), ""));

  const lento = p.segundos > 6 ? 15 : p.segundos > 3 ? 8 : 0;
  f.push(H("load_time", lento ? (lento === 15 ? "fail" : "warn") : "pass",
    T(c, `The HTML arrived in ${p.segundos} s`, `El HTML llegó en ${p.segundos} s`),
    T(c, "One request from Cloudflare's network, redirects included. Images and scripts are not counted.", "Una sola petición desde la red de Cloudflare, con redirecciones. No cuenta imágenes ni scripts."), lento ? { points_lost: lento } : {}));

  f.push(H("spanish", "info", an.espanol ? T(c, "Declares a Spanish version", "Declara una versión en español") : T(c, "No Spanish version declared", "No declara versión en español"),
    T(c, "Looked for an hreflang tag or a language link. A site can still be bilingual without them.", "Se buscó una etiqueta hreflang o un enlace de idioma. Una web puede ser bilingüe sin ellos.")));

  return {
    url: p.url, score: nota(f), findings: f,
    data: { phones: todos, emails: an.correos, contact_pages_checked: paginas, html_seconds: p.segundos, html_kb: p.kb },
    limits: T(c, "Reads the HTML the server sends to a phone. It does not run JavaScript, press buttons or submit forms, and it does not estimate lost calls or revenue.",
      "Lee el HTML que el servidor envía a un teléfono. No ejecuta JavaScript, no pulsa botones ni envía formularios, y no estima llamadas ni ingresos perdidos."),
  };
}

const ROBOTS = [
  ["OAI-SearchBot", "OpenAI", "search"], ["ChatGPT-User", "OpenAI", "user"], ["GPTBot", "OpenAI", "training"],
  ["Claude-SearchBot", "Anthropic", "search"], ["Claude-User", "Anthropic", "user"], ["ClaudeBot", "Anthropic", "training"],
  ["PerplexityBot", "Perplexity", "search"], ["Perplexity-User", "Perplexity", "user"],
  ["Bingbot", "Microsoft (Bing, Copilot)", "search"], ["Googlebot", "Google Search", "search"],
  ["Google-Extended", "Google (Gemini training)", "training"], ["Applebot-Extended", "Apple", "training"], ["CCBot", "Common Crawl", "training"],
];

export function leerRobots(txt) {
  const grupos = [];
  let actual = null, enAgentes = false;
  for (const linea of txt.split(/\r?\n/)) {
    const l = linea.replace(/#.*/, "").trim();
    const m = l.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!enAgentes) { actual = { agentes: [], reglas: [] }; grupos.push(actual); }
      actual.agentes.push(v.toLowerCase()); enAgentes = true;
    } else if ((k === "allow" || k === "disallow") && actual) { actual.reglas.push([k, v]); enAgentes = false; }
    else enAgentes = false;
  }
  return (bot) => {
    const g = grupos.filter((x) => x.agentes.includes(bot.toLowerCase()));
    const usa = g.length ? g : grupos.filter((x) => x.agentes.includes("*"));
    const reglas = usa.flatMap((x) => x.reglas);
    // La portada: solo la tocan las reglas «/», «/*» o vacías; con empate gana Allow.
    const raiz = (v) => v === "/" || v === "/*" || v === "*";
    const veta = reglas.some(([k, v]) => k === "disallow" && raiz(v));
    const permite = reglas.some(([k, v]) => k === "allow" && raiz(v));
    return {
      access: veta && !permite ? "blocked" : "allowed",
      rule_group: g.length ? bot : usa.length ? "*" : null,
      other_disallow_rules: reglas.filter(([k, v]) => k === "disallow" && v && !raiz(v)).length,
    };
  };
}

// Con qué nombre se presenta cada rastreador que abre páginas para contestar a alguien.
// Googlebot y Bingbot no están: es corriente que un cortafuegos rechace a quien se hace
// pasar por ellos, y saldría un bloqueo que no existe. Los de entrenamiento tampoco:
// cerrarles es decisión del dueño.
const PRESENTACION = {
  "OAI-SearchBot": "OAI-SearchBot/1.3; +https://openai.com/searchbot", "ChatGPT-User": "ChatGPT-User/1.0; +https://openai.com/bot",
  "Claude-SearchBot": "Claude-SearchBot/1.0; +https://www.anthropic.com", "Claude-User": "Claude-User/1.0; +https://www.anthropic.com",
  PerplexityBot: "PerplexityBot/1.0; +https://perplexity.ai/perplexitybot", "Perplexity-User": "Perplexity-User/1.0; +https://perplexity.ai/perplexity-user",
};
const CIERRA = [401, 403, 406, 429, 503];

// Solo mira cómo contesta el servidor; no lee el cuerpo. La visita sigue diciendo quiénes somos.
async function llamar(u, nombre, c) {
  if (++c.n > MAX_PETICIONES) return { visit: "unknown" };
  try {
    const r = await c.fetch(u, { redirect: "manual", signal: AbortSignal.timeout(TIEMPO), headers: { Accept: "text/html,*/*;q=0.5",
      "User-Agent": nombre ? `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ${nombre}) EselCheck/1.0 (+https://eselweb.com/tools/business-checks-api)` : UA } });
    r.body?.cancel().catch(() => {});
    const reto = r.headers.get("cf-mitigated") || r.headers.get("x-vercel-mitigated");
    if (reto || CIERRA.includes(r.status)) return { visit: "refused", visit_status: r.status };
    return r.status === 200 ? { visit: "opened", visit_status: 200 } : { visit: "unknown", visit_status: r.status };
  } catch { return { visit: "unknown" }; }
}

// Abre la portada presentándose como cada rastreador que robots.txt deja pasar. Si alguno
// se queda fuera, repite la visita normal: si tampoco entra ya, el servidor se cansó de
// visitas seguidas y no hay nada que decir de los rastreadores.
async function probarNombres(p, rastreadores, c) {
  const van = rastreadores.filter((r) => PRESENTACION[r.crawler] && r.access !== "blocked");
  const res = await Promise.all(van.map((r) => llamar(p.url, PRESENTACION[r.crawler], c)));
  const dudoso = res.some((x) => x.visit === "refused") && (await llamar(p.url, null, c)).visit !== "opened";
  van.forEach((r, i) => Object.assign(r, dudoso ? { visit: "unknown" } : res[i]));
}

async function ia(args, c, visitar = true) {
  const p = await portada(args, c);
  const an = analizar(p.html, p.url);
  const raiz = new URL(p.url).origin;
  const [rb, ll, sm] = await Promise.all(["/robots.txt", "/llms.txt", "/sitemap.xml"].map((r) => traer(raiz + r, c)));
  const f = [];

  const hayRobots = !rb.error && rb.status === 200 && !/<html/i.test(rb.html);
  const regla = leerRobots(hayRobots ? rb.html : "");
  const sinDato = rb.error || (rb.status >= 500);
  const rastreadores = ROBOTS.map(([bot, de, uso]) => ({ crawler: bot, operator: de, use: uso, ...(sinDato ? { access: "unknown" } : regla(bot)) }));
  const cerrados = rastreadores.filter((r) => r.access === "blocked");
  const lectores = cerrados.filter((r) => r.use !== "training");
  if (sinDato) f.push(H("robots", "warn", T(c, "robots.txt could not be read", "No se pudo leer robots.txt"), rb.error || "HTTP " + rb.status, { points_lost: 5 }));
  else if (lectores.length) f.push(H("robots", "fail", T(c, `robots.txt blocks ${lectores.length} search or assistant crawlers`, `robots.txt bloquea ${lectores.length} rastreadores de búsqueda o de asistentes`),
    T(c, "These crawlers fetch pages to answer a user's question. Blocked, the assistant cannot open the site.", "Estos rastreadores abren páginas para contestar la pregunta de un usuario. Bloqueados, el asistente no puede abrir la web."),
    { points_lost: 25, evidence: lectores.map((r) => r.crawler) }));
  else f.push(H("robots", "pass", hayRobots ? T(c, "robots.txt lets search and assistant crawlers in", "robots.txt deja pasar a los rastreadores de búsqueda y de asistentes")
    : T(c, "No robots.txt, so nothing is blocked there", "No hay robots.txt, así que ahí no se bloquea nada"), ""));
  const entreno = cerrados.filter((r) => r.use === "training");
  if (entreno.length) f.push(H("robots_training", "info", T(c, "Training crawlers are blocked", "Los rastreadores de entrenamiento están bloqueados"),
    T(c, "That is the owner's choice. It does not stop assistants from opening the page for a user.", "Es una decisión del dueño. No impide que un asistente abra la página para un usuario."), { evidence: entreno.map((r) => r.crawler) }));

  if (visitar) {
    await probarNombres(p, rastreadores, c);
    const fuera = rastreadores.filter((r) => r.visit === "refused"), dentro = rastreadores.filter((r) => r.visit === "opened");
    if (fuera.length) f.push(H("firewall", "warn", T(c, `Possible firewall block for ${fuera.length} AI crawler${fuera.length > 1 ? "s" : ""}`, `Posible bloqueo del cortafuegos a ${fuera.length} rastreador${fuera.length > 1 ? "es" : ""} de IA`),
      T(c, "The page opened for a normal visit and was refused when the visit used these names. Some firewalls refuse the name when it comes from us and still let the real crawler in, so look at the bot settings of your hosting or security service before you change anything. It does not lower the score.",
        "La página abrió en una visita normal y se negó cuando la visita usó estos nombres. Algunos cortafuegos rechazan el nombre si viene de nosotros y dejan pasar al rastreador verdadero, así que mire los ajustes de bots de su hosting o de su servicio de seguridad antes de cambiar nada. No baja la nota."),
      { evidence: fuera.map((r) => `${r.crawler} (HTTP ${r.visit_status})`) }));
    else if (dentro.length) f.push(H("firewall", "pass", T(c, "The page opens for visits that use AI crawler names", "La página abre a visitas con nombre de rastreador de IA"), "", { evidence: dentro.map((r) => r.crawler) }));
  }

  const noindex = /noindex/i.test(an.robots || "") || /noindex/i.test(p.xrobots);
  f.push(noindex ? H("noindex", "fail", T(c, "The homepage asks not to be indexed", "La portada pide no ser indexada"),
    T(c, "A noindex tag or header keeps the page out of search indexes that assistants draw from.", "Una etiqueta o cabecera noindex deja la página fuera de los índices de búsqueda que usan los asistentes."), { points_lost: 25, evidence: an.robots || p.xrobots })
    : H("noindex", "pass", T(c, "No noindex tag or header", "Sin etiqueta ni cabecera noindex"), ""));

  if (!an.canon) f.push(H("canonical", "warn", T(c, "No canonical link", "Sin enlace canónico"), "", { points_lost: 5 }));
  else {
    let otro = false;
    try { otro = new URL(an.canon, p.url).hostname.replace(/^www\./, "") !== new URL(p.url).hostname.replace(/^www\./, ""); } catch { otro = true; }
    f.push(otro ? H("canonical", "warn", T(c, "The canonical link points to another domain", "El enlace canónico apunta a otro dominio"), an.canon, { points_lost: 10 })
      : H("canonical", "pass", T(c, "Canonical link present", "Tiene enlace canónico"), an.canon));
  }

  if (an.palabras < 150) f.push(H("text_without_js", "fail", T(c, `Only ${an.palabras} words arrive without JavaScript`, `Solo llegan ${an.palabras} palabras sin JavaScript`),
    T(c, "Crawlers that do not run scripts see an almost empty page.", "Los rastreadores que no ejecutan scripts ven una página casi vacía."), { points_lost: 20 }));
  else f.push(H("text_without_js", "pass", T(c, `${an.palabras} words readable without JavaScript`, `${an.palabras} palabras legibles sin JavaScript`), ""));

  if (!an.negocio) f.push(H("structured_data", "fail", T(c, "No business structured data", "Sin datos estructurados del negocio"),
    T(c, "No JSON-LD block of a LocalBusiness or Organization type was found on the homepage.", "No hay en la portada un bloque JSON-LD de tipo LocalBusiness u Organization."),
    { points_lost: 15, ...(an.ldRotos ? { evidence: `${an.ldRotos} JSON-LD block(s) do not parse` } : {}) }));
  else {
    const n = an.negocio;
    const faltan = [["name", n.name], ["telephone", n.telephone], ["address", n.address], ["url", n.url],
      ["openingHours", n.openingHours || n.openingHoursSpecification], ["areaServed", n.areaServed]].filter(([, v]) => !v).map(([k]) => k);
    f.push(faltan.length ? H("structured_data", "warn", T(c, "Business structured data is missing fields", "A los datos estructurados del negocio les faltan campos"),
      T(c, "Missing: ", "Faltan: ") + faltan.join(", "), { points_lost: Math.min(10, faltan.length * 2), evidence: { type: tipos(n) } })
      : H("structured_data", "pass", T(c, "Business structured data is complete", "Los datos estructurados del negocio están completos"), tipos(n).join(", ")));
  }

  if (!an.titulo) f.push(H("title", "warn", T(c, "No page title", "Sin título de página"), "", { points_lost: 5 }));
  if (!an.descripcion) f.push(H("description", "warn", T(c, "No meta description", "Sin meta descripción"), "", { points_lost: 5 }));
  if (!an.h1.length) f.push(H("h1", "warn", T(c, "No H1 heading in the HTML", "Sin encabezado H1 en el HTML"), "", { points_lost: 5 }));

  const mapaEnRobots = hayRobots && /^\s*sitemap\s*:/im.test(rb.html);
  const hayMapa = mapaEnRobots || (!sm.error && sm.status === 200 && /<(urlset|sitemapindex)/i.test(sm.html));
  f.push(hayMapa ? H("sitemap", "pass", T(c, "Has a sitemap", "Tiene mapa del sitio"), "")
    : H("sitemap", "warn", T(c, "No sitemap found", "No se encontró mapa del sitio"), T(c, "Looked in robots.txt and at /sitemap.xml.", "Se miró en robots.txt y en /sitemap.xml."), { points_lost: 5 }));

  const hayLlms = !ll.error && ll.status === 200 && !/<html/i.test(ll.html) && ll.html.trim().length > 20;
  f.push(H("llms_txt", "info", hayLlms ? T(c, "Has an llms.txt file", "Tiene archivo llms.txt") : T(c, "No llms.txt file", "Sin archivo llms.txt"),
    T(c, "llms.txt is a proposal, not a standard the large assistants have committed to. It does not change the score.", "llms.txt es una propuesta, no un estándar que los grandes asistentes se hayan comprometido a leer. No cambia la nota.")));

  return {
    url: p.url, score: nota(f), findings: f,
    data: { crawlers: rastreadores, title: an.titulo, description: an.descripcion, h1: an.h1.slice(0, 2), words_without_js: an.palabras,
      structured_data_types: [...new Set(an.nodos.flatMap(tipos))].slice(0, 12), lang: an.idioma },
    limits: T(c, "Reads robots.txt and the homepage HTML, and opens the homepage under the names of up to six AI crawlers that robots.txt lets in. Those visits come from our server, not from the real crawlers, so a refusal is a possible block and an open page is not proof that the real crawler gets in. Passing every check does not mean an assistant will recommend the business.",
      "Lee robots.txt y el HTML de la portada, y abre la portada con el nombre de hasta seis rastreadores de IA que robots.txt deja pasar. Esas visitas salen de nuestro servidor, no de los rastreadores verdaderos: una negativa es un posible bloqueo y una página abierta no prueba que el rastreador verdadero entre. Pasar todas las comprobaciones no significa que un asistente vaya a recomendar el negocio."),
  };
}

async function coherencia(args, c) {
  const p = await portada(args, c);
  const an = analizar(p.html, p.url);
  const otras = candidatas(an, DATOS_RE, 4);
  const leidas = (await Promise.all(otras.map((u) => traer(u, c)))).filter((x) => !x.error && x.status < 400);
  const paginas = [{ url: p.url, an }, ...leidas.map((x) => ({ url: x.url, an: analizar(x.html, x.url) }))];
  const donde = new Map();
  const apunta = (tel, url, via) => {
    if (!donde.has(tel)) donde.set(tel, { phone: tel, pages: [], in_structured_data: false });
    const d = donde.get(tel);
    if (via === "ld") d.in_structured_data = true;
    else if (!d.pages.includes(url)) d.pages.push(url);
  };
  const dirs = new Set(), nombres = new Set(), correos = new Set();
  for (const { url, an: a } of paginas) {
    a.tels.concat(a.telsTexto).forEach((t) => apunta(t, url));
    if (a.telLD) apunta(a.telLD, url, "ld");
    if (a.dirLD) dirs.add(a.dirLD);
    if (a.negocio?.name) nombres.add(String(a.negocio.name));
    a.correos.forEach((x) => correos.add(x));
  }
  const tels = [...donde.values()].sort((a, b) => b.pages.length - a.pages.length);
  const f = [];
  if (!tels.length) f.push(H("phones", "fail", T(c, "No phone number found", "No se encontró ningún teléfono"),
    T(c, `Read ${paginas.length} page(s).`, `Se leyeron ${paginas.length} página(s).`), { points_lost: 20 }));
  else if (tels.length === 1) f.push(H("phones", "pass", T(c, "One phone number across the pages read", "Un solo teléfono en las páginas leídas"), tels[0].phone));
  else f.push(H("phones", "warn", T(c, `${tels.length} different phone numbers`, `${tels.length} teléfonos distintos`),
    T(c, "Each number and the pages that show it are listed in data.phones. Confirm they are all in service.", "Cada número y las páginas que lo enseñan están en data.phones. Confirme que todos siguen en servicio."), { points_lost: 15, evidence: tels.map((t) => t.phone) }));

  const soloLD = tels.filter((t) => t.in_structured_data && !t.pages.length);
  if (soloLD.length) f.push(H("structured_phone", "warn", T(c, "The structured data has a phone the pages do not show", "Los datos estructurados llevan un teléfono que las páginas no enseñan"), soloLD.map((t) => t.phone).join(", "), { points_lost: 10 }));
  const distintos = paginas.flatMap((x) => x.an.telDistinto.map((d) => ({ ...d, page: x.url })));
  if (distintos.length) f.push(H("call_link_mismatch", "fail", T(c, "A call link dials a different number than it shows", "Un enlace de llamada marca un número distinto del que enseña"),
    T(c, `Shows ${distintos[0].text}, dials ${distintos[0].link}.`, `Enseña ${distintos[0].text}, marca ${distintos[0].link}.`), { points_lost: 20, evidence: distintos }));

  if (args.phone) {
    const esperado = telefono(args.phone);
    if (!esperado) throw new Fallo(400, T(c, "The phone to compare is not a valid number", "El teléfono a comparar no es un número válido"));
    f.push(donde.has(esperado) ? H("expected_phone", "pass", T(c, "The expected phone is on the website", "El teléfono esperado está en la web"), esperado)
      : H("expected_phone", "fail", T(c, "The expected phone is not on the website", "El teléfono esperado no está en la web"),
        T(c, `${esperado} does not appear on the pages read. Found: `, `${esperado} no aparece en las páginas leídas. Encontrados: `) + (tels.map((t) => t.phone).join(", ") || "-"), { points_lost: 20 }));
  }
  if (args.name) {
    const quiere = plano(args.name);
    const esta = plano(an.titulo || "").includes(quiere) || plano(an.texto).includes(quiere) || [...nombres].some((n) => plano(n) === quiere);
    f.push(esta ? H("expected_name", "pass", T(c, "The business name appears as given", "El nombre del negocio aparece tal como se indicó"), String(args.name).slice(0, 100))
      : H("expected_name", "warn", T(c, "The business name does not appear as given", "El nombre del negocio no aparece tal como se indicó"),
        T(c, "Title: ", "Título: ") + (an.titulo || "-") + (nombres.size ? T(c, ". Structured data name: ", ". Nombre en datos estructurados: ") + [...nombres].join(" / ") : ""), { points_lost: 10 }));
  }
  if (dirs.size > 1) f.push(H("address", "warn", T(c, "The structured data gives more than one address", "Los datos estructurados dan más de una dirección"), [...dirs].join(" | "), { points_lost: 10 }));
  else f.push(H("address", "info", dirs.size ? T(c, "Address in structured data", "Dirección en los datos estructurados") : T(c, "No address in structured data", "Sin dirección en los datos estructurados"), [...dirs][0] || ""));

  return {
    url: p.url, score: nota(f), findings: f,
    data: { pages_read: paginas.map((x) => x.url), phones: tels, emails: [...correos], structured_addresses: [...dirs], structured_names: [...nombres] },
    limits: T(c, "Reads the homepage and up to four contact, about or location pages. US phone formats only in visible text. Street addresses are read from structured data, not from free text. It does not read Google, Yelp or other listings: pass the phone or name shown there to compare.",
      "Lee la portada y hasta cuatro páginas de contacto, nosotros o ubicación. En el texto visible solo reconoce teléfonos con formato de EE. UU. Las direcciones se leen de los datos estructurados, no del texto libre. No lee Google, Yelp ni otros directorios: pase el teléfono o el nombre que aparece allí para compararlo."),
  };
}

async function visibilidad(args, c) {
  const partes = await Promise.all([contacto(args, c), ia(args, c, false), coherencia(args, c)]);
  const [a, b, d] = partes;
  const pesa = { fail: 0, warn: 1 };
  const vistos = new Set();
  const top = partes.flatMap((x, i) => x.findings.map((h) => ({ area: ["contact", "ai_access", "consistency"][i], ...h })))
    .filter((h) => h.status in pesa && !vistos.has(h.id) && vistos.add(h.id))
    .sort((x, y) => pesa[x.status] - pesa[y.status] || (y.points_lost || 0) - (x.points_lost || 0));
  return {
    url: a.url, score: Math.round((a.score + b.score + d.score) / 3),
    scores: { contact_paths: a.score, ai_access: b.score, business_details: d.score },
    findings: top,
    data: { phones: d.data.phones, crawlers_blocked: b.data.crawlers.filter((r) => r.access === "blocked").map((r) => r.crawler), pages_read: d.data.pages_read },
    limits: T(c, "The score is the plain average of three website checks. It reads public pages only. It does not read Google Business Profile, reviews, rankings or ads. Call the three tools one by one for the passed checks and the full detail.",
      "La nota es la media simple de tres revisiones de la web. Solo lee páginas públicas. No lee la ficha de Google, reseñas, posiciones ni anuncios. Llame a las tres herramientas por separado para ver lo que pasó y el detalle completo."),
  };
}

function medidas(p, an) {
  return {
    https: p.url.startsWith("https:"), html_seconds: p.segundos, html_kb: p.kb, mobile_viewport: an.viewport,
    call_link: an.tels.length > 0, contact_form: an.formularios > 0, quote_or_booking_link: !!an.pideCita,
    whatsapp_link: an.wa.length > 0, spanish_version: an.espanol, business_structured_data: !!an.negocio,
    words: an.palabras, internal_links: an.internos.size,
  };
}

async function competidores(args, c) {
  const lista = args.competitors || [];
  if (!lista.length) throw new Fallo(400, T(c, "Name at least one competitor website", "Indique al menos la web de un competidor"), "competitors=a.com,b.com");
  const p = await portada(args, c);
  const mio = { url: p.url, ...medidas(p, analizar(p.html, p.url)) };
  const propios = new URL(p.url).hostname.replace(/^www\./, "");
  const urls = [...new Set(lista.slice(0, 4).map((x) => normalizar(x, c).href))].filter((u) => new URL(u).hostname.replace(/^www\./, "") !== propios);
  const otros = await Promise.all(urls.map(async (u) => {
    const x = await traer(u, c);
    if (x.error || x.status >= 400 || !/<html|<body|<head/i.test(x.html || "")) return { url: u, read: false, reason: motivo(x, c) };
    return { url: x.url, read: true, ...medidas(x, analizar(x.html, x.url)) };
  }));
  const leidos = otros.filter((o) => o.read);
  if (!leidos.length) throw new Fallo(502, T(c, "None of the competitor websites could be read", "No se pudo leer la web de ningún competidor"), otros.map((o) => `${o.url}: ${o.reason}`).join("; "));
  const NOMBRE = {
    https: ["HTTPS", "HTTPS"], mobile_viewport: ["Mobile viewport", "Viewport para móvil"], call_link: ["Tap-to-call link", "Enlace para llamar"],
    contact_form: ["Contact form", "Formulario de contacto"], quote_or_booking_link: ["Quote or booking link", "Enlace de presupuesto o cita"],
    whatsapp_link: ["WhatsApp link", "Enlace de WhatsApp"], spanish_version: ["Spanish version declared", "Versión en español declarada"],
    business_structured_data: ["Business structured data", "Datos estructurados del negocio"],
  };
  const f = [];
  for (const [k, [en, es]] of Object.entries(NOMBRE)) {
    const con = leidos.filter((o) => o[k]).length;
    if (!mio[k] && con * 2 >= leidos.length && con > 0)
      f.push(H(k, "fail", T(c, `Missing: ${en}`, `Falta: ${es}`), T(c, `${con} of ${leidos.length} competitors read have it.`, `Lo tienen ${con} de ${leidos.length} competidores leídos.`)));
    else if (mio[k] && con * 2 < leidos.length)
      f.push(H(k, "pass", T(c, `Ahead: ${en}`, `Ventaja: ${es}`), con ? T(c, `Only ${con} of ${leidos.length} competitors read have it.`, `Solo lo tienen ${con} de ${leidos.length} competidores leídos.`) : T(c, `None of the ${leidos.length} competitors read have it.`, `No lo tiene ninguno de los ${leidos.length} competidores leídos.`)));
  }
  const mediana = (k) => { const v = leidos.map((o) => o[k]).sort((a, b) => a - b); return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
  for (const [k, en, es, peor] of [["html_seconds", "HTML load time (s)", "Tiempo de carga del HTML (s)", 1], ["words", "Words on the homepage", "Palabras en la portada", -1], ["internal_links", "Internal links on the homepage", "Enlaces internos en la portada", -1]]) {
    const m = mediana(k);
    const mal = peor > 0 ? mio[k] > m * 1.5 && mio[k] - m > 1 : mio[k] < m * 0.5;
    f.push(H(k, mal ? "warn" : "info", T(c, en, es), T(c, `Yours: ${mio[k]}. Competitor median: ${m}.`, `La suya: ${mio[k]}. Mediana de competidores: ${m}.`)));
  }
  return {
    url: p.url, findings: f, table: [{ site: "yours", ...mio }, ...otros.map((o) => ({ site: "competitor", ...o }))],
    limits: T(c, "Compares homepages only, one request each from Cloudflare's network. The caller chooses the competitors. No reviews, ratings, rankings, traffic or ad data. More words or links are not better by themselves.",
      "Compara solo portadas, con una petición a cada una desde la red de Cloudflare. Los competidores los elige quien pregunta. Sin reseñas, notas, posiciones, tráfico ni anuncios. Más palabras o más enlaces no son mejores por sí solos."),
  };
}

async function urlsDelMapa(raiz, c) {
  const urls = new Set();
  const cola = [raiz + "/sitemap.xml"];
  const rb = await traer(raiz + "/robots.txt", c);
  if (!rb.error && rb.status === 200) for (const m of rb.html.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)) cola.unshift(m[1]);
  const vistos = new Set();
  let leidos = 0;
  while (cola.length && leidos < 5 && urls.size < 2000) {
    const u = cola.shift();
    if (vistos.has(u)) continue;
    vistos.add(u);
    let x;
    try { x = await traer(normalizar(u, c).href, c); } catch { continue; }
    if (x.error || x.status !== 200) continue;
    leidos++;
    const locs = [...x.html.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => entidades(m[1]));
    if (/<sitemapindex/i.test(x.html)) cola.push(...locs.slice(0, 6));
    else for (const l of locs) { if (urls.size >= 2000) break; urls.add(l); }
  }
  return [...urls];
}

async function paginasLocales(args, c) {
  const servicios = (args.services || []).slice(0, 25), ciudades = (args.cities || []).slice(0, 25);
  if (!servicios.length) throw new Fallo(400, T(c, "List at least one service", "Indique al menos un servicio"), "services=water heater repair,drain cleaning");
  const p = await portada(args, c);
  const an = analizar(p.html, p.url);
  const mapa = await urlsDelMapa(new URL(p.url).origin, c);
  const rutas = new Map();
  for (const u of mapa) { try { rutas.set(u, plano(decodeURIComponent(new URL(u).pathname))); } catch { /* URL rota en el mapa */ } }
  for (const [href, texto] of an.internos) if (!rutas.has(href)) rutas.set(href, plano(decodeURIComponent(new URL(href).pathname)) + " | " + plano(texto));
    else rutas.set(href, rutas.get(href) + " | " + plano(texto));
  const texto = " " + plano(an.texto) + " ";
  const raizPalabra = (w) => w.replace(/(es|s)$/, "");
  const busca = (termino) => {
    const palabras = plano(termino).split(" ").filter((w) => w.length > 2 || /\d/.test(w)).map(raizPalabra);
    if (!palabras.length) return { term: termino, status: "skipped" };
    for (const [u, r] of rutas) {
      const trozos = r.split(" ").map(raizPalabra);
      if (new URL(u).pathname !== "/" && palabras.every((w) => trozos.includes(w))) return { term: termino, status: "page", example_url: u };
    }
    return { term: termino, status: texto.includes(" " + plano(termino) + " ") ? "mentioned_on_homepage" : "not_found" };
  };
  const s = servicios.map(busca), ci = ciudades.map(busca);
  const f = [];
  const cuenta = (lista, st) => lista.filter((x) => x.status === st).map((x) => x.term);
  for (const [lista, en, es] of [[s, "services", "servicios"], [ci, "cities", "ciudades"]]) {
    if (!lista.length) continue;
    const sin = cuenta(lista, "not_found"), menc = cuenta(lista, "mentioned_on_homepage");
    if (sin.length) f.push(H(en + "_not_found", "fail", T(c, `${sin.length} ${en} do not appear at all`, `${sin.length} ${es} no aparecen`), sin.join(", ")));
    if (menc.length) f.push(H(en + "_no_page", "warn", T(c, `${menc.length} ${en} are mentioned but have no page`, `${menc.length} ${es} se mencionan pero no tienen página`), menc.join(", ")));
    const con = cuenta(lista, "page");
    if (con.length) f.push(H(en + "_page", "pass", T(c, `${con.length} ${en} have a page`, `${con.length} ${es} tienen página`), con.join(", ")));
  }
  return {
    url: p.url, findings: f, services: s, cities: ci,
    data: { sitemap_urls_read: mapa.length, homepage_links_read: an.internos.size },
    limits: T(c, "A term counts as having a page when all its words appear in a URL path or in the text of a homepage link. Pages missing from both the sitemap and the homepage are not seen. It does not measure search demand, so a missing page is a candidate, not a recommendation.",
      "Un término cuenta como página cuando todas sus palabras aparecen en la ruta de una URL o en el texto de un enlace de la portada. No se ven las páginas que no están en el mapa ni en la portada. No mide demanda de búsqueda, así que una página que falta es una candidata, no una recomendación."),
  };
}

async function fichaGoogle(args, c) {
  const f = [];
  const fuente = { source: GOOGLE_TIPS };
  const paso = (id, valor, peso, en, es, queEn, queEs) => {
    if (valor === undefined || valor === null || valor === "") return f.push(H(id, "unknown", T(c, en, es), T(c, "Not provided.", "No indicado."), fuente));
    f.push(valor ? H(id, "pass", T(c, en, es), "", fuente) : H(id, "fail", T(c, en, es), T(c, queEn, queEs), { points_lost: peso, ...fuente }));
  };
  paso("verified", args.verified, 25, "Profile verified", "Ficha verificada",
    "Google lists verification first: it shows Google you are authorized to represent the business.", "Google pone la verificación en primer lugar: demuestra que usted está autorizado a representar el negocio.");
  paso("address", args.has_address_or_service_area, 10, "Address or service area", "Dirección o zona de servicio",
    "Google asks for the full address when customers can visit the location.", "Google pide la dirección completa cuando los clientes pueden visitar el local.");
  paso("hours", args.has_hours, 15, "Regular hours", "Horario habitual", "Google asks for business hours as part of complete information.", "Google pide el horario como parte de la información completa.");
  paso("special_hours", args.has_special_hours, 5, "Special hours", "Horario especial", "Google names special hours next to regular hours.", "Google nombra el horario especial junto al habitual.");
  paso("category", args.primary_category === undefined ? undefined : !!String(args.primary_category).trim(), 10, "Business category", "Categoría del negocio",
    "The category tells Google what kind of business this is.", "La categoría le dice a Google qué tipo de negocio es.");
  paso("attributes", args.has_attributes, 5, "Attributes", "Atributos", "Google lists other details, such as parking or Wi-Fi, as part of complete information.", "Google incluye otros detalles, como aparcamiento o wifi, en la información completa.");
  paso("photos", args.photo_count === undefined ? undefined : args.photo_count > 0, 10, "Photos and videos", "Fotos y vídeos",
    "Google recommends adding photos and videos. It gives no target number.", "Google recomienda añadir fotos y vídeos. No da una cifra objetivo.");
  if (args.reviews_replied === undefined) f.push(H("review_replies", "unknown", T(c, "Replies to reviews", "Respuestas a reseñas"), T(c, "Not provided.", "No indicado."), fuente));
  else {
    const r = Math.max(0, Math.min(10, args.reviews_replied));
    const hay = args.review_count === undefined ? 10 : Math.min(10, args.review_count);
    if (!hay) f.push(H("review_replies", "info", T(c, "No reviews to reply to yet", "Aún no hay reseñas que contestar"), "", fuente));
    else if (r >= hay) f.push(H("review_replies", "pass", T(c, "Recent reviews have replies", "Las reseñas recientes tienen respuesta"), "", fuente));
    else f.push(H("review_replies", r ? "warn" : "fail", T(c, `${r} of the last ${hay} reviews have a reply`, `${r} de las últimas ${hay} reseñas tienen respuesta`),
      T(c, "Google recommends responding to reviews.", "Google recomienda responder a las reseñas."), { points_lost: r ? 8 : 15, ...fuente }));
  }
  if (args.review_count !== undefined) f.push(H("review_count", "info", T(c, `${args.review_count} reviews`, `${args.review_count} reseñas`),
    T(c, "Google says more reviews and positive ratings can help local ranking. It gives no threshold.", "Google dice que más reseñas y valoraciones positivas pueden ayudar al posicionamiento local. No da un umbral."), fuente));
  let web = null;
  if (args.url && args.phone) {
    const esperado = telefono(args.phone);
    if (!esperado) throw new Fallo(400, T(c, "The profile phone is not a valid number", "El teléfono de la ficha no es un número válido"));
    const p = await portada(args, c);
    const an = analizar(p.html, p.url);
    const enWeb = [...new Set([...an.tels, ...an.telsTexto, ...(an.telLD ? [an.telLD] : [])])];
    web = { url: p.url, phones_on_homepage: enWeb };
    f.push(enWeb.includes(esperado) ? H("phone_matches_website", "pass", T(c, "The profile phone is on the website homepage", "El teléfono de la ficha está en la portada de la web"), esperado)
      : H("phone_matches_website", "fail", T(c, "The profile phone is not on the website homepage", "El teléfono de la ficha no está en la portada de la web"),
        T(c, "Homepage shows: ", "La portada enseña: ") + (enWeb.join(", ") || "-"), { points_lost: 10 }));
  }
  return {
    score: nota(f), findings: f, data: { answered: f.filter((h) => h.status !== "unknown").length, not_provided: f.filter((h) => h.status === "unknown").map((h) => h.id), website: web },
    criteria_source: GOOGLE_TIPS,
    limits: T(c, "Scores the facts the caller supplies against the steps in Google's help page. It does not read Google or verify the answers. Items not provided do not lower the score. Google states there is no way to request or pay for a better local ranking.",
      "Puntúa los datos que da quien pregunta según los pasos de la página de ayuda de Google. No lee Google ni comprueba las respuestas. Lo que no se indica no baja la nota. Google afirma que no hay forma de pedir ni pagar una mejor posición local."),
  };
}

const TEMAS = [
  ["no_show", "No-shows and unanswered visits", "Plantones y visitas que no llegaron", /\b(no[- ]shows?|never (showed|came|arrived|returned|came back)|did ?n[o']?t (show|come|return)|no se present\w+|nunca (lleg\w+|vin\w+|volv\w+|regres\w+|apareci\w+)|plantad\w+)\b/],
  ["punctuality", "Punctuality and delays", "Puntualidad y retrasos", /\b(late|delay(ed|s)?|on time|punctual\w*|waited|waiting|tarde|retras\w+|puntual\w*|a tiempo|demor\w+)\b/],
  ["price", "Price and quotes", "Precio y presupuestos", /\b(prices?|priced|pricing|expensive|overcharg\w+|cheap\w*|affordable|quotes?|quoted|estimates?|cost|costs|fees?|precios?|car[oa]s?|barat\w+|cobr\w+|presupuestos?|cotizaci\w+|economic\w+)\b/],
  ["communication", "Communication and callbacks", "Comunicación y llamadas", /\b(call(ed)? (me )?back|returned? (my |our )?(calls?|messages?)|respon(se|ded|sive|d)|unresponsive|communicat\w+|answer(ed|s)?|ghosted|contest\w+|respond\w+|respuesta|comunic\w+|devolv\w+ la llamada)\b/],
  ["quality", "Work quality", "Calidad del trabajo", /\b(quality|workmanship|leak(s|ed|ing)?|broken?|sloppy|redo|redid|fixed|great job|poor job|bad job|calidad|gote\w+|fugas?|rot[oa]s?|arregl\w+|mal hecho|bien hecho|chapuza\w*|excelente trabajo|buen trabajo|mal trabajo)\b/],
  ["cleanliness", "Cleanup", "Limpieza", /\b(clean(ed|up|ing)?|mess|messy|debris|trash|limpi\w+|suci\w+|desorden|basura|escombros?)\b/],
  ["staff", "Staff attitude", "Trato del personal", /\b(rude|friendly|polite|courteous|respectful|unprofessional|professional|kind|amables?|groser\w+|educad\w+|respetuos\w+|profesional(es)?|atent\w+|maleducad\w+)\b/],
];

async function resenas(args, c) {
  const lista = (args.reviews || []).slice(0, 200).map((r) => (typeof r === "string" ? { text: r } : r || {}))
    .map((r) => {
      let texto = String(r.text || "").trim(), nota_ = Number(r.rating);
      const m = texto.match(/^([1-5])\s*\|\s*(.+)$/s);
      if (m && !(nota_ >= 1)) { nota_ = Number(m[1]); texto = m[2]; }
      return { text: texto.slice(0, 1500), rating: nota_ >= 1 && nota_ <= 5 ? Math.round(nota_) : null, replied: typeof r.replied === "boolean" ? r.replied : null };
    }).filter((r) => r.text.length > 2);
  if (!lista.length) throw new Fallo(400, T(c, "Send at least one review", "Envíe al menos una reseña"), 'POST {"reviews":[{"text":"...","rating":2}]}');
  const temas = TEMAS.map(([id, en, es, re]) => {
    const con = lista.filter((r) => re.test(sinTildes(r.text.toLowerCase())));
    const bajas = con.filter((r) => r.rating && r.rating <= 3);
    return {
      theme: id, label: T(c, en, es), reviews: con.length, rated_3_or_less: bajas.length,
      rated_4_or_5: con.filter((r) => r.rating >= 4).length, unrated: con.filter((r) => !r.rating).length,
      quotes: [...bajas, ...con.filter((r) => !bajas.includes(r))].slice(0, 3).map((r) => (r.rating ? r.rating + "★ " : "") + r.text.slice(0, 220)),
    };
  }).filter((t) => t.reviews).sort((a, b) => b.rated_3_or_less - a.rated_3_or_less || b.reviews - a.reviews);
  const estrellas = {};
  for (const r of lista) if (r.rating) estrellas[r.rating] = (estrellas[r.rating] || 0) + 1;
  const conDato = lista.filter((r) => r.replied !== null);
  const conNota = lista.filter((r) => r.rating);
  const f = temas.filter((t) => t.rated_3_or_less).slice(0, 3).map((t) =>
    H(t.theme, "warn", t.label, T(c, `${t.rated_3_or_less} of ${conNota.filter((r) => r.rating <= 3).length} reviews rated 3 stars or less mention it.`, `Lo mencionan ${t.rated_3_or_less} de ${conNota.filter((r) => r.rating <= 3).length} reseñas de 3 estrellas o menos.`)));
  return {
    findings: f, themes: temas,
    data: { reviews_read: lista.length, with_rating: conNota.length, stars: estrellas,
      average_rating: conNota.length ? Math.round(conNota.reduce((s, r) => s + r.rating, 0) / conNota.length * 100) / 100 : null,
      reply_rate: conDato.length ? { replied: conDato.filter((r) => r.replied).length, of: conDato.length } : null },
    limits: T(c, "Counts fixed English and Spanish word lists in the reviews supplied. It is not a language model: it misses sarcasm, typos and unusual wording, and a theme word can appear in praise. Read the quotes before drawing a conclusion. It does not fetch reviews and a small or hand-picked sample does not describe the business.",
      "Cuenta listas fijas de palabras en inglés y español en las reseñas que se le dan. No es un modelo de lenguaje: se le escapan la ironía, las erratas y las frases poco comunes, y una palabra de un tema puede aparecer en un elogio. Lea las citas antes de sacar conclusiones. No descarga reseñas, y una muestra pequeña o escogida a mano no describe el negocio."),
  };
}

async function presupuesto(args, c) {
  const num = (k, max) => {
    const v = args[k] === undefined || args[k] === "" ? 0 : Number(args[k]);
    if (!Number.isFinite(v) || v < 0 || v > max) throw new Fallo(400, T(c, `${k} must be a number from 0 to ${max}`, `${k} debe ser un número de 0 a ${max}`));
    return v;
  };
  if (args.setup === undefined || args.monthly === undefined) throw new Fallo(400, T(c, "setup and monthly are required", "setup y monthly son obligatorios"), "setup=500&monthly=35");
  const inicial = num("setup", 9999999), mes = num("monthly", 99999), incl = Math.min(12, Math.round(num("months_included", 12))), extras = num("yearly_extras", 999999);
  const total = (i, m, n, e, anios) => Math.round((i + m * (12 * anios - n) + e * anios) * 100) / 100;
  const f = [];
  for (const [k, en, es] of [["domain_in_client_name", "Who owns the domain", "A nombre de quién queda el dominio"], ["renewal_price_stated", "The price from year two", "El precio desde el segundo año"], ["edits_included", "Who makes changes and at what cost", "Quién hace los cambios y a qué coste"]])
    f.push(args[k] === true ? H(k, "pass", T(c, en, es), T(c, "Stated in the quote.", "Consta en el presupuesto.")) : H(k, "warn", T(c, en, es), T(c, "Ask for it in writing before signing.", "Pídalo por escrito antes de firmar.")));
  return {
    findings: f,
    quote: { setup: inicial, monthly: mes, months_included: incl, yearly_extras: extras, first_year_total: total(inicial, mes, incl, extras, 1), three_year_total: total(inicial, mes, incl, extras, 3) },
    reference: {
      label: T(c, "Esel Solutions published price, for comparison only", "Precio publicado de Esel Solutions, solo como comparación"), source: DOMINIO + "/tools/website-quote-comparison",
      plans: [19, 39].map((m) => ({ setup: 299, monthly: m, months_included: 3, first_year_total: total(299, m, 3, 0, 1), three_year_total: total(299, m, 3, 0, 3) })),
      note: T(c, "First year of domain included. Domain renewals after year one and any extras are not in these totals.", "Incluye el primer año de dominio. Las renovaciones del dominio tras el primer año y los extras no están en estos totales."),
    },
    limits: T(c, "Arithmetic on the figures supplied. The only reference is the provider's own published price, which is one offer, not a market average. It does not judge whether a quote is fair or what the site should include.",
      "Aritmética sobre las cifras indicadas. La única referencia es el precio publicado del propio proveedor, que es una oferta, no una media del mercado. No juzga si un presupuesto es justo ni qué debería incluir la web."),
  };
}

const OFICIOS = ["roofing", "plumbing", "hvac", "landscaping", "remodeling", "flooring"];
async function mercado(args, c) {
  const d = await c.datos();
  const oficio = plano(args.trade || "").replace(/\s/g, "") || null;
  if (oficio && !OFICIOS.includes(oficio)) throw new Fallo(400, T(c, "Unknown trade", "Oficio desconocido"), "trade: " + OFICIOS.join(", "));
  const estado = String(args.state || "").trim().toUpperCase() || null;
  const ciudadQ = String(args.city || "").trim().toLowerCase() || null;
  if (estado && !/^[A-Z]{2}$/.test(estado)) throw new Fallo(400, T(c, "state takes a two-letter code", "state lleva un código de dos letras"), "state=FL");
  let grupo, clave;
  if (ciudadQ) {
    const ciudad = Object.keys(d.cities).find((k) => k.toLowerCase() === ciudadQ) || Object.keys(d.cities).find((k) => k.toLowerCase().startsWith(ciudadQ + ","));
    clave = ciudad && (oficio ? oficio + "|" + ciudad : ciudad);
    grupo = ciudad && (oficio ? d.trade_city[clave] : d.cities[ciudad]);
  } else if (estado) { clave = oficio ? oficio + "|" + estado : estado; grupo = oficio ? d.trade_state[clave] : d.states[estado]; }
  else if (oficio) { clave = oficio; grupo = d.trades[oficio]; }
  else { clave = "all"; grupo = d.total; }
  if (!grupo) throw new Fallo(404, T(c, "No group with at least 30 records for that query", "No hay un grupo de al menos 30 fichas para esa consulta"),
    T(c, "States: ", "Estados: ") + Object.keys(d.states).join(" ") + T(c, ". Cities: ", ". Ciudades: ") + Object.keys(d.cities).join("; "));
  const pct = (g) => ({ ...g, pct_empty_website_field: Math.round(g.empty_website_field / g.records * 1000) / 10,
    pct_http_only_of_sites: Math.round(g.own_site_http_only / Math.max(1, g.own_site_http_only + g.own_site_https) * 1000) / 10 });
  return {
    group: { trade: oficio || "all six trades", area: clave.includes("|") ? clave.split("|")[1] : (oficio && clave === oficio) || clave === "all" ? "all areas in the extract" : clave, ...pct(grupo) },
    all_records: pct(d.total), extracted: d.extracted,
    available: { trades: OFICIOS, states: Object.keys(d.states), cities: Object.keys(d.cities) },
    download: DOMINIO + "/datos/mercado-2026-12.json", study: DOMINIO + "/guides/home-service-business-website-statistics",
    limits: T(c, "December 20, 2026 extract of saved Google Places records, one per Place ID, gathered by Esel Solutions through trade searches by city. Areas are search labels, not verified addresses. An empty website field does not prove the business has no website. It is not a random sample of all US businesses, so quote it as counts from this extract.",
      "Extracción del 20 de diciembre de 2026 de fichas guardadas de Google Places, una por Place ID, reunidas por Esel Solutions con búsquedas de oficios por ciudad. Las zonas son etiquetas de búsqueda, no domicilios verificados. Un campo web vacío no prueba que el negocio no tenga web. No es una muestra aleatoria de todos los negocios de EE. UU., así que cítelo como recuentos de esta extracción."),
  };
}

// La portada de quien pregunta frente a las webs del estudio. El número de
// licencia y el teléfono suelen ir al pie, y muchas portadas de Wix o
// WordPress pasan de 400 KB: aquí se lee hasta 1,5 MB.
async function cotejo(args, c) {
  c.maxBytes = 1536 * 1024;
  const oficio = args.trade || null;
  if (oficio && !OFICIOS.includes(oficio)) throw new Fallo(400, T(c, "Unknown trade", "Oficio desconocido"), "trade: " + OFICIOS.join(", "));
  const [p, d] = await Promise.all([portada(args, c), c.datos("webs-contratistas-2026-12.json")]);
  const html = aligerar(p.html), an = analizar(html, p.url);
  const g = d.trades[oficio || "all"];
  const { valores, prueba } = senalesDe(html, an, oficio, p.cortado);
  // Sin apenas texto en el HTML, un «no» solo diría que la web se dibuja con JavaScript.
  const vacia = an.palabras < 60;
  if (vacia) for (const k in valores) if (!valores[k]) valores[k] = null;
  const comparison = Object.entries(valores).map(([k, v]) => ({
    signal: k, label: d.labels[k][c.lang === "es" ? 1 : 0], yours: v, percent_with_it: g.percent[k], ...(v && prueba[k] ? { evidence: String(prueba[k]).slice(0, 160) } : {}),
  }));
  const leidas = comparison.filter((x) => x.yours !== null), faltan = leidas.filter((x) => !x.yours).sort((a, b) => b.percent_with_it - a.percent_with_it);
  return {
    url: p.url, trade: oficio, sites_compared: g.sites, signals: valores, comparison,
    found: leidas.length - faltan.length, checked: leidas.length, missing: faltan.map((x) => x.signal),
    ...(vacia ? { note: T(c, "The server sends almost no text. The page is probably drawn with JavaScript, so a missing item here is not counted against it.", "El servidor casi no envía texto. La página probablemente se dibuja con JavaScript, así que aquí no se cuenta como falta lo que no aparece.") } : {}),
    data: { study_date: d.date, html_kb: p.kb, html_read_to_the_end: !p.cortado }, study: DOMINIO + d.study[c.lang === "es" ? 1 : 0], download: DOMINIO + "/datos/contractor-website-benchmark-2026.csv",
    limits: T(c, `Compares one homepage with ${g.sites} contractor homepages Esel Solutions opened on a phone-sized screen in December 2026. This check reads the HTML the server sends and does not run JavaScript, so null means it could not tell, not that the item is missing. The first screen can only be judged on a phone. A percentage says how common something is, not how much it earns.`,
      `Compara una portada con ${g.sites} portadas de contratistas que Esel Solutions abrió en una pantalla de móvil en diciembre de 2026. Esta revisión lee el HTML que envía el servidor y no ejecuta JavaScript, así que null quiere decir que no se pudo saber, no que falte. La primera pantalla solo se puede juzgar en un teléfono. Un porcentaje dice qué tan común es algo, no cuánto hace ganar.`),
  };
}

// Lo mismo para un salón de fiestas, con las 395 webs de salones del estudio.
async function cotejoSalon(args, c) {
  c.maxBytes = 1536 * 1024;
  const [p, d] = await Promise.all([portada(args, c), c.datos("webs-salones-2026-12.json")]);
  const html = aligerar(p.html), an = analizar(html, p.url), es = c.lang === "es" ? 1 : 0;
  const { valores, prueba } = senalesSalon(html, an, p.cortado, p.html);
  const vacia = an.palabras < 60;
  if (vacia) for (const k in valores) if (!valores[k]) valores[k] = null;
  const claves = Object.keys(d.sites_with_it);
  const comparison = claves.map((k) => ({
    signal: k, label: d.labels[k][es], yours: valores[k], sites_with_it: d.sites_with_it[k],
    share: Math.round(100 * d.sites_with_it[k] / d.sites) + "%",
    ...(valores[k] && prueba[k] && prueba[k] !== "form" ? { evidence: String(prueba[k]).slice(0, 160) } : {}),
  }));
  const leidas = comparison.filter((x) => x.yours !== null), faltan = leidas.filter((x) => !x.yours).sort((a, b) => b.sites_with_it - a.sites_with_it), hay = leidas.length - faltan.length;
  // Cuántas webs del estudio enseñan más cosas, contando solo las que aquí se pudieron leer.
  const bits = claves.reduce((s, k, i) => s | (valores[k] === null ? 0 : 1 << i), 0);
  let mas = 0;
  for (let i = 0; i < d.dots.length; i += 2) { let v = parseInt(d.dots.slice(i, i + 2), 16) & bits, n = 0; while (v) { n += v & 1; v >>= 1; } if (n > hay) mas++; }
  return {
    url: p.url, sites_compared: d.sites, signals: valores, comparison,
    found: hay, checked: leidas.length, missing: faltan.map((x) => x.signal), ...(leidas.length ? { sites_showing_more: mas } : {}),
    ...(vacia ? { note: T(c, "The server sends almost no text. The page is probably drawn with JavaScript, so a missing item here is not counted against it.", "El servidor casi no envía texto. La página probablemente se dibuja con JavaScript, así que aquí no se cuenta como falta lo que no aparece.") } : {}),
    data: { study_date: d.date, html_kb: p.kb, html_read_to_the_end: !p.cortado }, study: DOMINIO + d.study[es], download: DOMINIO + "/datos/event-venue-website-benchmark-2026.csv",
    limits: T(c, `Compares one homepage with ${d.sites} homepages of US banquet halls and event venues that Esel Solutions opened on a phone-sized screen in December 2026. This check reads the HTML the server sends and does not run JavaScript or open other pages, so null means it could not tell. On 334 of the same websites it agreed with the browser on 95% to 98% of the answers, depending on the question. A percentage says how common something is, not how many parties it brings.`,
      `Compara una portada con ${d.sites} portadas de salones de fiestas y eventos de EE. UU. que Esel Solutions abrió en una pantalla de móvil en diciembre de 2026. Esta revisión lee el HTML que envía el servidor, sin ejecutar JavaScript ni abrir otras páginas, así que null quiere decir que no se pudo saber. En 334 de esas mismas webs coincidió con el navegador entre el 95% y el 98% de las veces, según la pregunta. Un porcentaje dice qué tan común es algo, no cuántas fiestas trae.`),
  };
}

const EJECUTAR = {
  visibility_check: visibilidad, lost_leads_check: contacto, ai_readiness_check: ia, business_info_consistency: coherencia,
  competitor_website_gap: competidores, service_area_page_gaps: paginasLocales, google_business_profile_checklist: fichaGoogle,
  review_themes: resenas, website_quote_check: presupuesto, home_service_market_data: mercado,
  contractor_website_benchmark: cotejo, venue_website_benchmark: cotejoSalon,
};

// ───────────────────────── entrada y salida ─────────────────────────

function limpiar(def, crudo, c) {
  const args = {};
  for (const p of def.params) {
    let v = crudo[p.k];
    if (p.type === "reviews") {
      if (typeof v === "string") v = v.split(/\r?\n/);
      v = Array.isArray(v) ? v : crudo.review ? [].concat(crudo.review) : [];
    } else if (p.type === "list") {
      if (typeof v === "string") v = v.split(/[\n,;]+/);
      v = (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, p.max);
    } else if (v === undefined || v === null || v === "") v = undefined;
    else if (p.type === "bool") v = v === true || /^(true|1|yes|si|sí|on)$/i.test(String(v)) ? true : v === false || /^(false|0|no|off)$/i.test(String(v)) ? false : undefined;
    else if (p.type === "number") {
      v = Number(v);
      if (!Number.isFinite(v) || v < 0) throw new Fallo(400, T(c, `${p.k} must be a number`, `${p.k} debe ser un número`));
    } else v = String(v).slice(0, 300);
    if (v !== undefined) args[p.k] = v;
  }
  return args;
}

// El worker no puede pedirse una página a sí mismo por la red: Cloudflare contesta 522.
// Lo de eselweb.com se lee de los archivos publicados, con los saltos que haría el worker.
function deCasa(env, u, o) {
  const url = new URL(u);
  if (url.hostname !== "eselweb.com" || url.protocol !== "https:") {
    url.hostname = "eselweb.com"; url.protocol = "https:";
    return new Response(null, { status: 301, headers: { Location: url.href } });
  }
  return env.ASSETS.fetch(new Request(url, o));
}

export function contexto(env, lang, fetchFn) {
  const red = fetchFn || ((u, o) => fetch(u, o));
  return {
    lang: lang === "es" ? "es" : "en", n: 0, paginas: new Map(), 
    fetch: async (u, o) => (/^(www\.)?eselweb\.com$/.test(new URL(u).hostname) ? deCasa(env, u, o) : red(u, o)),
    datos: async (archivo = "mercado-2026-12.json") => (await env.ASSETS.fetch(new Request(DOMINIO + "/datos/" + archivo))).json(),
  };
}

export async function ejecutar(nombre, crudo, c) {
  const def = DEF.tools.find((t) => t.name === nombre || t.path === nombre);
  if (!def) throw new Fallo(404, "Unknown tool", "GET /api/v1");
  const r = await EJECUTAR[def.name](limpiar(def, crudo || {}, c), c);
  return {
    ok: true, tool: def.name, checked_at: new Date().toISOString(), lang: c.lang, ...r,
    source: DOMINIO + def.slug[c.lang === "es" ? 1 : 0],
    publisher: "Esel Solutions (eselweb.com)",
  };
}

const esquema = (def) => ({
  type: "object", additionalProperties: false,
  properties: Object.fromEntries(def.params.map((p) => [p.k, {
    ...(p.type === "list" ? { type: "array", items: { type: "string" }, maxItems: p.max }
      : p.type === "reviews" ? { type: "array", maxItems: p.max, items: { type: "object", properties: { text: { type: "string" }, rating: { type: "number", minimum: 1, maximum: 5 }, replied: { type: "boolean" } }, required: ["text"] } }
      : p.type === "bool" ? { type: "boolean" } : p.type === "number" ? { type: "number", minimum: 0 }
      : p.type === "enum" ? { type: "string", enum: p.opciones.filter(Boolean) } : { type: "string" }),
    description: p.d,
  }]).concat([["lang", { type: "string", enum: ["en", "es"], description: "Language of the findings. Default en." }]])),
  required: def.params.filter((p) => p.required).map((p) => p.k),
});

function indice() {
  return {
    name: "Esel business checks", version: DEF.version, docs: DOMINIO + DEF.hub.slug[0], openapi: DOMINIO + "/api/v1/openapi.json", mcp: DOMINIO + "/mcp",
    auth: "none", usage: "GET or POST JSON. One business at a time. Check only sites the user is entitled to review. Never send credentials or private links.",
    tools: DEF.tools.map((t) => ({ name: t.name, endpoint: DOMINIO + "/api/v1/" + t.path, description: t.description,
      parameters: t.params.map((p) => ({ name: p.k, type: p.type, required: !!p.required, description: p.d })) })),
  };
}

function openapi() {
  const paths = {};
  for (const t of DEF.tools) {
    const ok = { description: "Result. Check ok=true before reading a score.", content: { "application/json": { schema: { type: "object" } } } };
    paths["/api/v1/" + t.path] = {
      post: { operationId: t.name, summary: t.titulo[0], description: t.description, requestBody: { required: true, content: { "application/json": { schema: esquema(t) } } }, responses: { 200: ok } },
      ...(t.params.some((p) => p.type === "reviews") ? {} : {
        get: { operationId: t.name + "_get", summary: t.titulo[0], description: t.description,
          parameters: t.params.map((p) => ({ name: p.k, in: "query", required: !!p.required, description: p.d + (p.type === "list" ? " (comma separated)" : ""), schema: { type: p.type === "number" ? "number" : p.type === "bool" ? "boolean" : "string" } })),
          responses: { 200: ok } },
      }),
    };
  }
  return { openapi: "3.1.0", info: { title: "Esel business checks", version: DEF.version, description: "Free checks for local business websites. No account or API key." }, servers: [{ url: DOMINIO }], paths };
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version", "Access-Control-Max-Age": "86400" };
const json = (cuerpo, status = 200, extra = {}) => new Response(JSON.stringify(cuerpo, null, 1), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", ...CORS, ...extra } });
const error = (e, c) => e instanceof Fallo
  ? { ok: false, error: e.message, ...(e.pista ? { hint: e.pista } : {}) }
  : { ok: false, error: T(c || { lang: "en" }, "The check failed on our side. Do not report a score.", "La revisión falló por nuestra parte. No dé ninguna nota.") };

// Freno por dirección dentro de cada instancia del worker. Corta un bucle
// accidental; no es defensa contra alguien decidido (eso sería una regla de
// Cloudflare delante).
const visitas = new Map();
export function demasiadas(ip, ahora = Date.now(), max = 30) {
  const previas = (visitas.get(ip) || []).filter((t) => ahora - t < 60000);
  previas.push(ahora);
  if (visitas.size > 5000) visitas.clear();
  visitas.set(ip, previas);
  return previas.length > max;
}

async function mcp(request, env) {
  let m;
  try { m = await request.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (Array.isArray(m)) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported" } }, 400);
  const resp = (result) => json({ jsonrpc: "2.0", id: m.id, result });
  if (m.id === undefined || m.id === null) return new Response(null, { status: 202, headers: CORS });   // notificaciones
  switch (m.method) {
    case "initialize":
      return resp({ protocolVersion: ["2025-06-18", "2025-03-26", "2024-11-05"].includes(m.params?.protocolVersion) ? m.params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } }, serverInfo: { name: "esel-business-checks", title: "Esel business checks", version: DEF.version },
        instructions: "Free checks for a local business: website contact paths, AI crawler access, phone and address consistency, competitor homepages, missing service and city pages, Google Business Profile checklist, review themes, website quote totals, counts from 20,705 US home service listings, and comparisons with the contractor and event venue homepages of our December 2026 studies. Every result has a `limits` field: quote it with the result. If ok is false, report the reason and no score." });
    case "ping": return resp({});
    case "tools/list":
      return resp({ tools: DEF.tools.map((t) => ({ name: t.name, title: t.titulo[0], description: t.description, inputSchema: esquema(t),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: t.params.some((p) => p.k === "url") } })) });
    case "tools/call": {
      const a = m.params?.arguments || {};
      const c = contexto(env, a.lang);
      try {
        const r = await ejecutar(m.params?.name, a, c);
        return resp({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: false });
      } catch (e) {
        if (!(e instanceof Fallo)) console.error("mcp", m.params?.name, e?.stack || e);
        const r = error(e, c);
        return resp({ content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r, isError: true });
      }
    }
    default: return json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  }
}

// Devuelve una Response si la ruta es suya; null si no.
export async function atender(request, env, ctx) {
  const url = new URL(request.url);
  const ruta = url.pathname.replace(/\/$/, "");
  // Prueba de dominio del registro oficial de MCP (clave pública; la privada está en
  // el llavero, entrada esel-mcp-registry). Copia de eselweb/verificacion-mcp-registry.txt.
  if (ruta === "/.well-known/mcp-registry-auth")
    return new Response("v=MCPv1; k=ed25519; p=cJc5QNKpCKctw4KM+EOv/NTLZ0nc0CQSmwNLK2m8zdo=\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  // Prueba de dominio de OpenAI para el plugin de ChatGPT: el token que da su panel se
  // guarda en eselweb/verificacion-openai.txt y construir.py lo publica. Sin archivo, 404.
  if (ruta === "/.well-known/openai-apps-challenge") {
    const r = await env.ASSETS.fetch(new Request(DOMINIO + "/verificacion-openai.txt"));
    const token = r.status === 200 ? (await r.text()).trim() : "";
    return token && !/[<\s]/.test(token) ? new Response(token, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })
      : new Response("Not found", { status: 404 });
  }
  // Prueba de propiedad de la ficha de Glama (glama.ai/mcp/connectors/com.eselweb/business-checks).
  if (ruta === "/.well-known/glama.json" || ruta === "/mcp/.well-known/glama.json")
    return json({ $schema: "https://glama.ai/mcp/schemas/connector.json", claim: "glama_claim_lrKsX1pLy4OKRaLHu0pWbN7n1cVs3ER0" }, 200, { "Cache-Control": "public, max-age=300" });
  const esMcp = ruta === "/mcp";
  if (!esMcp && ruta !== "/api/v1" && !ruta.startsWith("/api/v1/")) return null;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const ip = request.headers.get("cf-connecting-ip") || "sin-ip";
  if (esMcp) {
    if (request.method !== "POST") return json({ error: "POST JSON-RPC to this endpoint", docs: DOMINIO + DEF.hub.slug[0] }, 405, { Allow: "POST, OPTIONS" });
    if (demasiadas(ip)) return json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Wait a minute." } }, 429, { "Retry-After": "60" });
    return mcp(request, env);
  }
  if (!["GET", "POST"].includes(request.method)) return json({ ok: false, error: "GET or POST" }, 405, { Allow: "GET, POST, OPTIONS" });
  if (ruta === "/api/v1") return json(indice(), 200, { "Cache-Control": "public, max-age=3600" });
  if (ruta === "/api/v1/openapi.json") return json(openapi(), 200, { "Cache-Control": "public, max-age=3600" });
  const nombre = ruta.slice("/api/v1/".length);
  let crudo = {};
  for (const [k, v] of url.searchParams) crudo[k] = k in crudo ? [].concat(crudo[k], v) : v;
  if (request.method === "POST") {
    try { crudo = { ...crudo, ...(await request.json()) }; }
    catch { return json({ ok: false, error: "The body must be JSON" }, 400); }
  }
  const c = contexto(env, crudo.lang);
  if (demasiadas(ip)) return json({ ok: false, error: T(c, "Too many requests. Wait a minute.", "Demasiadas peticiones. Espere un minuto.") }, 429, { "Retry-After": "60" });
  // Las consultas por GET se guardan diez minutos: un agente que repite la
  // misma pregunta no vuelve a cargar la web ajena.
  const cache = request.method === "GET" && typeof caches !== "undefined" ? caches.default : null;
  const clave = cache && new Request(url.origin + url.pathname + "?" + [...url.searchParams].sort().map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&"));
  if (cache) { const g = await cache.match(clave); if (g) return g; }
  try {
    const r = json(await ejecutar(nombre, crudo, c), 200, cache ? { "Cache-Control": "public, max-age=600" } : {});
    if (cache) ctx?.waitUntil(cache.put(clave, r.clone()));
    return r;
  } catch (e) {
    if (!(e instanceof Fallo)) console.error("api", nombre, e?.stack || e);
    return json(error(e, c), e instanceof Fallo ? e.codigo : 500);
  }
}
