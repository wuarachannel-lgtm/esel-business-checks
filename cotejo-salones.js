// La web de un salón frente al estudio de webs de salones (salones.py, datos
// en /datos/webs-salones-2026-12.json).
//
// Son las reglas de venta/salones/estudio/senales.py escritas en JavaScript, y
// prueba_cotejo_salones.mjs pasa por las dos los mismos controles. El estudio
// abrió cada web en un navegador; aquí solo se lee el HTML que envía el
// servidor. Lo que así no se puede saber vuelve como null, nunca como un «no».
const WHATSAPP = /wa\.me\/|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com|whatsapp:|wa\.link\/|walink/i;
const MARCO = /form|jotform|typeform|wufoo|cognito|leadconnector|msgsndr|widget\/(?:survey|booking)|calendly|honeybook|tripleseat|perfectvenue|planningpod|eventective|dubsado|17hats|acuityscheduling|squareup\.com\/appointments|setmore|venuepilot|iveyaweb|aislepl/i;
const NO_MARCO = /marketing\/leadForm|google\.com\/(?:maps|recaptcha)|recaptcha|youtube|vimeo|facebook\.com\/plugins|platform\.twitter|googletagmanager/i;
const RESERVA = /\b(?:messages?|phone|date|event|guests?|inquir\w*|comments?|mensaje|tel[eé]fono|fecha|evento|invitados|how can we help|tell us)\b/i;
const BOLETIN = /subscri|newsletter|mailing list|sign up|updates|suscr/i;
const CAMPO_LARGO = /<textarea(?![^>]*recaptcha)|type=["'](?:tel|date)["']|placeholder=["'][^"']*(?:message|phone|date|guest|mensaje|fecha)/i;
export const FECHA = /\b(?:check (?:our |date )?availability|availability|available dates?|book(?:ing)?s?(?! ?(?:s\b|club))(?: (?:now|online|today|a|an|your|the|us|with us|tour|event|date))?|reserve|reservations?|reservar?|reservaci[oó]n(?:es)?|(?:schedule|request|plan|set up|take) (?:a |an |your |my )?(?:private |venue |site |free )?(?:tour|visit|viewing|walk[- ]?through|showing|consultation|appointment)|tour (?:request|the venue|our venue)|(?:request|get|free) (?:a |an |your |my )?(?:free |custom )?(?:quote|estimate|proposal|pricing|information|info|date)|request (?:a |your )?(?:booking|event|reservation)|inquir[ey]|enquir[ey]|check (?:a |your |my )?date|(?:plan|start planning|book) your (?:event|party|wedding|celebration)|save (?:the|your) date|cotiza(?:r|ci[oó]n)?|presupuesto|agenda(?:r)? (?:una |tu |su )?(?:cita|visita|recorrido)|start planning|separ[ae] (?:tu|su) fecha|disponibilidad|apart[ae] (?:tu|su) fecha)\b/i;
const N = String.raw`(\d{1,2},?\d{3}|\d{2,3})`;
const CASI = String.raw`(?:up to |approximately |approx\.? |about |around |nearly |almost |roughly |over |more than |a |de |unas )?`;
const GENTE = "(?:guests?|people|personas|persons?|attendees|invitados)";
const CAPACIDAD = new RegExp(
  String.raw`(?:up ?to|as many as|accommodat\w+|capacity (?:of|for|up to|is)?|capacity:?|seats?(?: up)?(?: to)?|seating (?:for|capacity)?:?|holds?|fits?|host(?:s|ing)? (?:up to )?|for up to|maximum of|max\.?(?: of)?|hasta|capacidad (?:de|para)?:?)\s*${CASI}${N}(?:\s?[\-–]\s?\d{2,4})?\+?\s*(?:seated |standing |of your |of our )?${GENTE}` +
  String.raw`|\b\d{1,2},?\d{0,3}\s?(?:[\-–]|to|a)\s?${N}\+?\s*${GENTE}|${N}\+?[\s\-]*(?:${GENTE})\s+(?:capacity|maximum|max\b|seated|standing|comfortably)` +
  String.raw`|(?:capacity|capacidad|seating|occupancy)\s*(?:of|for|de|para|up to|is|:|-|/+)?\s*${CASI}${N}\+?(?!\s?(?:sq|square|ft|feet|years|a[ñn]os|\$))` +
  String.raw`|(?<!\d)(?!19\d\d\b|20[0-2][1-9]\b)${N}\+?[\s\-]+(?:max(?:imum)?[\s\-]+)?(?:capacity|capacidad|occupancy)\b|\bseats\s+${N}\s?(?:[\-–]|to)\s?${N}\b` +
  String.raw`|(?:up to|accommodat\w+|seats?|hasta)\s+${N}\+?\s*(?:seated|standing)\b|${N}\+?[\s\-](?:guest|person|seat|people)[\s\-](?:capacity|ballroom|hall|venue|room|space)` +
  String.raw`|${N}\+?\s*seated\s+capacity|\b\d{1,3}\s*${GENTE}\s*(?:to|a|[\-–])\s*${N}\b(?!\s?(?:sq|\$|years))|${N}[\-–](?:guest|person)\b` +
  String.raw`|(?:banquet|seated|reception|ceremony|theat(?:er|re)|classroom|cocktail)(?: \w+)?:\s*${N}\s*${GENTE}|${N}\s*${GENTE}:\s*\$` +
  String.raw`|(?:groups|parties|events|weddings|receptions|gatherings)\s+(?:of|for|from)\s+(?:up to\s+)?${N}(?:\s?(?:[\-–]|to)\s?${N})?\+?\s*${GENTE}`, "gi");
const DINERO = /\$\s?\d[\d,]*(?:\.\d\d?)?(?:\s?(?:k|million)\b)?|\b\d[\d,]*\s?(?:d[oó]lares|dollars)\b/gi;
const SI_PRECIO = /packages?|paquetes?|rent(?:al|s)?\b|renta|alquiler|hall fee|venue fee|per (?:hour|hr|guest|person|plate|day|night|event)|\/ ?(?:hr|hour|person|guest|pp|day)\b|\bpp\b|hourly|hours?\b|horas?\b|por persona|por hora|start(?:s|ing)? (?:at|from)|\bfrom \$|\bdesde\b|pric|precio|\brates?\b|week(?:day|end)s?\b|monday|friday|saturday|sunday|s[aá]bado|domingo|viernes|deposit|dep[oó]sito/i;
const NO_PRECIO = /\boff\b|\bsav(?:e|es|ed|ing|ings)\b|discount|descuento|gift ?card|giveaway|donat|raffle|\brefer|reward|insurance|liabilit|coverage|financ|month|\/ ?mo\b|cart\b|subtotal|shipping|award|grant|income|salary|scholarship|raised|fine of|penalty|parking|cover charge|ticket|admission|per car|deposit|dep[oó]sito|\bdown\b|add to (?:order|cart)/i;
export const GALERIA = /\bgaller(?:y|ies)\b|\bgaler[ií]as?\b|\bphotos?\b(?! ?booth)|\bfotos?\b|\bportfolio\b/i;
const ESTADO = "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";
const SIGLA = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const CALLE = /(?<![\d:,.$\-])\b\d{1,6}[A-Z]?\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+|[NS][EW]\s+)?((?:[A-Z0-9][\w'.]*\s+){0,4}?)(?:St|Street|Ave|Av|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Hwy|Highway|Pkwy|Parkway|Ct|Court|Pl|Place|Plaza|Cir|Circle|Trail|Trl|Pike|Fwy|Freeway|Loop|Square|Sq|Terrace|Turnpike|Route|Expy|Expressway|Broadway|Calle|Avenida)\b(?!\s*(?:feet|foot|ft|footage))\.?/gi;
const CRUCE = /\b\d{1,6}\s+(?:North|South|East|West|N|S|E|W)\.?\s+\d{1,5}\s+(?:North|South|East|West|N|S|E|W)\b/i;
const CP = new RegExp(String.raw`\b(?:${ESTADO}|${SIGLA}),?\s+\d{5}\b`, "i");
const BILINGUE = /\b(?:nuestr[oa]s?|usted(?:es)?|para (?:su|tu)|ofrecemos|cont[aá]ct[ea]nos|reservaciones|con nosotros|(?:su|tu) evento|capacidad)\b/gi;
const PAL_ES = /(?<![\p{L}\d_])(?:el|los|las|una|para|con|nuestro|nuestra|nuestros|tu|su|del|que|es|más|salón|fiestas|bodas|eventos|reserva)(?![\p{L}\d_])/giu;
const PAL_EN = /\b(?:the|and|for|with|our|your|you|we|of|is|are|event|events|venue|wedding)\b/gi;
const TRADUCTOR = /gtranslate|google_translate_element|goog-te-combo|weglot/i;

const junto = (s) => s.replace(/\s+/g, " ").trim();

export function capacidades(t) {
  const r = [];
  for (const m of t.matchAll(CAPACIDAD)) {
    const n = m.slice(1).filter(Boolean).map((x) => Number(x.replace(/,/g, "")));
    if (n.length && Math.max(...n) >= 10 && Math.max(...n) <= 5000) r.push(junto(m[0]));
  }
  return r;
}
export function precios(t0) {
  const t = t0.replace(/\s+/g, " "), r = [];
  for (const m of t.matchAll(DINERO)) {
    if (/^\$\s?0*(?:\.0+)?$/.test(m[0])) continue;
    const fin = m.index + m[0].length;
    const antes = t.slice(Math.max(0, m.index - 45), m.index).split(/[.!?]\s+(?=[A-Z])/).pop(), despues = t.slice(fin, fin + 30).split(/[.!?]\s+(?=[A-Z])/)[0];
    if (SI_PRECIO.test(t.slice(Math.max(0, m.index - 90), fin + 60)) && !NO_PRECIO.test(antes + m[0] + despues)) r.push(junto(t.slice(Math.max(0, m.index - 40), fin + 35)));
  }
  return r;
}
export function direccion(t) {
  // El tipo de calle vale en minúsculas o mayúsculas; las palabras del nombre empiezan por mayúscula o número.
  for (const m of t.matchAll(CALLE)) if ((m[1] || "").split(/\s+/).every((p) => !p || /^[A-Z0-9]/.test(p))) return junto(m[0]);
  const m = t.match(CRUCE) || t.match(CP);
  return m ? junto(m[0]) : null;
}
const cuenta = (t, re) => (t.match(re) || []).length;

// `ligero` es el HTML pasado por aligerar() (cotejo.js) y `crudo`, tal cual: el
// botón de WhatsApp y las fotos de carga diferida a veces solo están ahí. `an`,
// lo que devuelve analizar() de inteligencia.js. `cortado`: no se leyó hasta el final.
export function senales(ligero, an, cortado, crudo = ligero) {
  const cuerpo = ligero.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " "), t = an.texto;
  const forms = [...cuerpo.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0]).filter((f) => {
    const campos = [...f.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)].filter((c) => !/type=["']?(?:hidden|submit|button|image|reset|checkbox|radio)/i.test(c[0]));
    if (campos.length < 2 || campos.some((c) => /type=["']?password/i.test(c[0])) || (campos.length <= 2 && /type=["']?search|name=["']?[sq]["'\s>]/i.test(f))) return false;
    const dice = junto(f.replace(/<[^>]+>/g, " ")) + " " + [...f.matchAll(/(?:placeholder|aria-label|name)=["']([^"']*)/gi)].map((m) => m[1].replace(/[_\-[\]]/g, " ")).join(" ");
    return RESERVA.test(dice) || (CAMPO_LARGO.test(f) && !BOLETIN.test(dice));
  });
  const marcos = [...cuerpo.matchAll(/<iframe\b[^>]+src=["']([^"']+)/gi)].map((m) => m[1]).filter((u) => MARCO.test(u) && !NO_MARCO.test(u));
  const ruta = (h) => { try { const u = new URL(h, "https://x.x"); return /^https?:$/.test(u.protocol) ? u.pathname.replace(/[-_/]/g, " ") : ""; } catch { return ""; } };
  const botones = [...cuerpo.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)].map((m) => junto(m[1].replace(/<[^>]+>/g, " ")));
  const boton = an.enlaces.map((e) => (FECHA.test(e.texto) ? e.texto : FECHA.test(ruta(e.href)) ? e.texto || junto(ruta(e.href)) : "")).concat(botones.filter((b) => b.length < 60 && FECHA.test(b))).find(Boolean) || null;
  const cap = capacidades(t), pre = precios(t);
  const enlazaFotos = an.enlaces.some((e) => GALERIA.test(e.texto) || GALERIA.test(ruta(e.href))) || [...cuerpo.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].some((m) => GALERIA.test(m[1].replace(/<[^>]+>/g, " ")));
  // El estudio contó ocho fotos grandes en pantalla. Aquí, ocho imágenes distintas que no sean logotipos ni iconos.
  const fotos = enlazaFotos || new Set([...crudo.matchAll(/<img\b[^>]*?\s(?:data-(?:[a-z]+-)*)?src(?:lazy)?=["']([^"']+)["'][^>]*>|background(?:-image)?:\s*url\((?:&quot;|["'])?([^"')&]+)/gi)]
    .map((m) => (m[1] || m[2]).split("?")[0]).filter((u) => !/^data:|\.svg|logo|icon|badge|sprite|pixel|avatar/i.test(u))).size >= 8;
  const dir = direccion(t);
  const enEs = cuenta(t, PAL_ES) > cuenta(t, PAL_EN) * 1.2;
  const cambia = an.enlaces.find((e) => /^\s*(?:en )?espa[nñ]ol\s*$|^\s*(?:es|spanish)\s*$/i.test(e.texto) || (/\/es(?:\/|$)|espanol/i.test(e.href) && !/\/(?:blog|tag)\//.test(e.href)));
  const espanol = enEs || an.hreflang.some((h) => h.startsWith("es")) || !!cambia || TRADUCTOR.test(ligero) || cuenta(t, BILINGUE) >= 3;
  const wa = an.enlaces.find((e) => WHATSAPP.test(e.href));
  const si = (v) => (v ? true : cortado ? null : false);
  return {
    valores: {
      photos: si(fotos), address: si(dir), date_request: si(forms.length > 0 || marcos.length > 0 || boton), call_link: si(an.tels.length > 0),
      capacity: si(cap.length > 0), price: si(pre.length > 0), spanish: si(espanol), whatsapp: si(!!wa || WHATSAPP.test(crudo)),
    },
    // Con varias salas se enseña la mayor.
    prueba: { capacity: cap.map((x) => [Math.max(...x.replace(/(\d),(\d)/g, "$1$2").match(/\d+/g).map(Number)), x]).sort((x, y) => y[0] - x[0])[0]?.[1], price: pre[0], address: dir, call_link: an.tels[0], date_request: boton || (forms.length || marcos.length ? "form" : null), spanish: cambia?.texto },
  };
}
