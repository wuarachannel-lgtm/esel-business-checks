// La web de quien pregunta frente al estudio de webs de contratistas
// (estudio/, datos en /datos/webs-contratistas-2026-12.json).
//
// Las reglas son las de estudio/senales.py escritas en JavaScript, y
// prueba_cotejo.mjs pasa por aquí los mismos controles. La diferencia es de
// fondo: el estudio abrió cada web en un navegador y esto lee solo el HTML que
// envía el servidor. Por eso lo que aquí no se puede saber vuelve como null,
// nunca como un «no».
export const OFICIO = {
  roofing: /roof|shingle|gutter|techo/i,
  plumbing: /plumb|drain|sewer|water heater|rooter|leak|plomer/i,
  hvac: /hvac|heating|cooling|air condition|\ba\.?\/?c\b|furnace|heat pump|comfort|aire acondicionado|mechanical/i,
  landscaping: /landscap|lawn|garden|yard|irrigation|sprinkler|outdoor|tree|turf|hardscap|jardiner/i,
  remodeling: /remodel|renovat|kitchen|bath|construction|build|contractor|addition|cabinet|remodelaci/i,
  flooring: /floor|carpet|tile|hardwood|laminate|vinyl|epoxy|\bpiso/i,
};
const ESTADOS = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas",
  "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey",
  "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas",
  "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"];
const SIGLAS = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
const DUDOSAS = new Set(["OK", "IN", "OR", "ME", "HI", "OH", "PA", "MA", "DE", "LA", "AL", "CO", "ID"]);
const LUGAR = new RegExp(`\\b(?:${ESTADOS.join("|")})\\b|[A-Za-z.]{3,},?\\s(?:${SIGLAS.filter((s) => !DUDOSAS.has(s)).join("|")})\\b|[A-Za-z.]{3,},\\s?(?:${SIGLAS.join("|")})\\b(?!\\?)`);
const CIUDAD_CP = new RegExp(`((?:[A-Z][a-zA-Z.'-]+\\s){0,2}[A-Z][a-zA-Z.'-]+),?\\s+(?:${SIGLAS.join("|")}|${ESTADOS.join("|")}),?\\s+\\d{5}\\b`, "g");

const LIC_TEXTO = /\b(?:lic|licen[sc]e[sd]?|licencia)s?\b[\s.:#*()\-–|]*(?:(?:no|num(?:ber)?s?|nbr|numero|número)\b)?[\s.:#*()\-–|]*((?!19\d\d\b|20[0-3]\d\b)(?:[A-Z]{1,7}[\s#.\-]{0,3}){0,2}\d[\d\-.]{3,}\w*|[A-Z]-?\d{1,2}(?:\/[A-Z]-?\d{1,2})*[\s\-#]{1,3}\d{5,8})/gi;
const LIC_FORMATO = /\b(?:CCC|CFC|CAC|CGC|CBC|CRC|CMC|CPC|SCC|RC|RF|RG|RB|EC|ER)\s?[#\-]?\s?\d{6,8}\b|\bROC\s?[#:.\-]*\s?\d{5,6}\b|\bC\.?C\.?B\.?\s?[#:.\-]*\s?\d{4,6}\b|\bCSLB\s?(?:lic\w*)?\s?[#:.\-]*\s?\d{6,7}\b|\bTACL[AB]\w?\s?\d{4,8}[A-Z]?\b|\bM?HIC\.?\s?[#:.\-]*\s?\d{4,}\b|\b(?:R?MP|M-?PL?)[\s#:\-]{1,3}\d{4,6}\b|\bHI[CS]?[\s#:.\-]{1,3}\d{5,}\b|\b13VH\d{8}\b|\bPA\s?(?:HIC|lic\w*|reg\w*)?\s?[#:.\-]*\s?\d{6}\b|\b[A-Z]{4,7}[*]{0,4}\d{3}[A-Z0-9]{2}\b/g;
const DINERO = /\$\s?\d[\d,]*(?:\.\d\d?)?(?:\s?(?:k|m|mm|million|billion)\b)?/gi;
const SI_PRECIO = /per (?:sq|square|hour|visit|foot|week|yard)|\/ ?(?:sq|sf|hr|hour|visit|week)|install|replac|repair|\bcosts?\b|service (?:call|fee|visit)|diagnos|tune-?up|inspection|clean|\bstart(?:s|ing)?\b|\bfrom \$|kitchen|\bbath|\brange|typical|average|remodel|mow|visit|\bfees?\b|\brates?\b|minimum|drain|heater|floor|carpet|\btiles?\b|assessment|\bpric|sq\.? ?ft|shingle|\broof/i;
const NO_PRECIO = /\boff\b|\bsav(?:e|es|ed|ing|ings)\b|discount|rebate|cash|credit(?!ed)|gift|giveaway|donat|raffle|\brefer|reward|insurance|insured|liabilit|coverage|\bbond|deductible|month|\/ ?mth?\b|\/ ?mo\b|\bmo\b|\bapr\b|financ|\bdown\b|interest|\bloans?\b|worth|value|income|revenue|\bcart\b|subtotal|shipping|award|\bearn|grant|damage|bid limit|\b(?:over|exceed\w*) \$|less than|\$[\d,.]+ less|\bbeds?\b|statute|\blaw\b|budget|pay you/i;
const LIC_LEJOS = /\bROC\b[^.\n\d]{0,14}(?:[A-Z]{1,2}-?\d{1,3}\s)?\s?\d{5,6}\b|\bM-\d{5}\b|\bNVCL\s?#?\s?\d{5,7}\b|\b(?:SCL|CL):?\s?#\s?\d{5,7}\b|\blicense:?\s[A-Z]{1,2}-?\d{1,3}\s\d{6}\b/gi;
const LIC_ALMOHADILLA = /\blicen[sc]e[sd]?\b[^.\n#]{1,45}#\s?[A-Z]{0,6}[\s.\-]?\d{4,}|\b(?:contractors?|plumbing|hvac|roofing|electrical|mechanical|registration)\.?\s?(?:lic\w*|no|number|reg\w*)?\.?\s?#\s?[A-Z]{0,6}[\s.\-]?\d{5,}/gi;
const RESENAS = /\b(?:testimonials?|reviews|review us|what (?:our|my) (?:customers|clients) (?:say|are saying)|happy (?:customers|clients)|rese[ñn]as|stars? on google|google rating|rated \d(?:\.\d)? stars?|(?:a|an|this|google|yelp|facebook|customer|client|star|verified|full|your|our|leave|write|read|see|post|latest|recent)(?: \w+)? review)\b/i;
const FINANCIA = /\bfinanc(?:ing|iamiento)\b/i;
const MARCO_FORM = /<iframe\b[^>]+src=["'][^"']*(?:form|leadconnector|jotform|typeform|wufoo|cognito|podium|widget\/survey)[^"']*["']/gi;
const TIPO_LOCAL = new Set(["LocalBusiness", "HomeAndConstructionBusiness", "RoofingContractor", "Plumber", "HVACBusiness", "GeneralContractor", "Electrician", "HousePainter", "ProfessionalService", "LandscapingBusiness", "FlooringStore", "HomeGoodsStore", "Store"]);

export function licencias(t) {
  return [...t.matchAll(LIC_TEXTO)].map((m) => m[1].trim()).concat([...t.matchAll(LIC_FORMATO), ...t.matchAll(LIC_ALMOHADILLA), ...t.matchAll(LIC_LEJOS)].map((m) => m[0]));
}
export function precios(t) {
  const r = [];
  for (const m of t.matchAll(DINERO)) {
    const fin = m.index + m[0].length;
    const antes = t.slice(Math.max(0, m.index - 45), m.index).split(/[.!?]\s+(?=[A-Z])/).pop(), despues = t.slice(fin, fin + 30).split(/[.!?]\s+(?=[A-Z])/)[0];
    const cerca = antes + m[0] + despues, lejos = t.slice(Math.max(0, m.index - 70), fin + 60);
    if (SI_PRECIO.test(lejos) && !NO_PRECIO.test(cerca) && !/[a-z]$|^\D*0*\D*$/i.test(m[0].trim())) r.push(lejos.replace(/\s+/g, " ").trim());
  }
  return r;
}
// Las grandes que no se confunden con un apellido ni con otra palabra, y «… County».
const CIUDADES = /\b(?:Abilene|Akron|Albuquerque|Amarillo|Anaheim|Anchorage|Atlanta|Austin|Bakersfield|Baltimore|Baton Rouge|Birmingham|Boca Raton|Boise|Boston|Brownsville|Cape Coral|Charlotte|Chattanooga|Chesapeake|Chicago|Chula Vista|Cincinnati|Cleveland|Columbus|Corpus Christi|Dallas|Dayton|Denver|Des Moines|Detroit|Doral|Durham|El Paso|Escondido|Fayetteville|Fort Lauderdale|Fort Myers|Fort Wayne|Fort Worth|Fresno|Gainesville|Grand Rapids|Greensboro|Greenville|Hampton Roads|Hialeah|Honolulu|Houston|Huntington Beach|Huntsville|Indianapolis|Jacksonville|Jersey City|Kansas City|Kissimmee|Knoxville|Laredo|Las Cruces|Las Vegas|Little Rock|Long Beach|Los Angeles|Louisville|Lubbock|McAllen|Memphis|Miami|Milwaukee|Minneapolis|Miramar|Modesto|Nashville|New Orleans|Newport News|Oakland|Ocala|Oklahoma City|Omaha|Orlando|Palm Beach|Pasadena|Pembroke Pines|Philadelphia|Phoenix|Pittsburgh|Pompano Beach|Port St\.? Lucie|Raleigh|Sacramento|Salt Lake City|San Antonio|San Bernardino|San Diego|San Francisco|San Jose|Santa Ana|Santa Clarita|Santa Fe|Santa Rosa|Sarasota|Scottsdale|Seattle|Shreveport|Spokane|Stockton|St\.? Louis|St\.? Paul|St\.? Petersburg|Tacoma|Tallahassee|Tampa|Tempe|Tucson|Tulsa|Twin Cities|Virginia Beach|West Palm Beach|Wichita|Winston[- ]Salem|Yuma)\b|\b(?!the |our |your |every |any |each |this )[a-z.]{3,} county\b/i;
const ESTADO_ENTERO = new RegExp(`\\b(?:${ESTADOS.join("|")})\\b`, "i");
export function lugar(t, ciudades = []) {
  if (LUGAR.test(t) || CIUDADES.test(t) || ESTADO_ENTERO.test(t)) return true;
  const b = " " + t.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  return ciudades.some((c) => b.includes(" " + c.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " "));
}

// Quita el interior de scripts, estilos y dibujos y deja su etiqueta: de 1,5 MB
// de una portada de Wix quedan unos 200 KB, y el resto se calcula sobre eso.
export function aligerar(html) {
  return html.replace(/<(script|style|svg|noscript|template)\b([^>]*)>[\s\S]*?<\/\1>/gi, (todo, e, at) => (/ld\+json/i.test(at) ? todo : `<${e}${at}></${e}>`));
}

// `an` es lo que devuelve analizar() de inteligencia.js. `cortado`: el HTML no
// se leyó hasta el final, así que lo que no apareció puede estar más abajo.
export function senales(html, an, oficio, cortado) {
  const t = an.texto;
  const forms = [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0]).filter((f) => {
    const campos = [...f.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)].filter((c) => !/type=["']?(?:hidden|submit|button|image|reset)/i.test(c[0])).length;
    return campos >= 2 && !(campos <= 2 && /type=["']?search|name=["']?[sq]["'\s>]/i.test(f));
  });
  const marcos = [...html.matchAll(MARCO_FORM)].filter((m) => !/google\.com\/(?:maps|recaptcha)|youtube|vimeo/i.test(m[0]));
  const ciudades = [...new Set([an.negocio?.address?.addressLocality, ...[...t.matchAll(CIUDAD_CP)].flatMap((m) => {
    const p = m[1].split(/\s/);            // «Main St Tampa» también trae la calle: valen la última, las dos últimas y las tres
    return p.map((_, i) => p.slice(i).join(" "));
  })].filter((c) => typeof c === "string" && c.length > 3))];
  const lic = licencias(t), pre = precios(t);
  const nombra = an.h1.some((h) => (oficio ? OFICIO[oficio].test(h) : Object.values(OFICIO).some((r) => r.test(h))));
  const situa = an.h1.some((h) => lugar(h, ciudades));
  const si = (v) => (v ? true : cortado ? null : false);
  const tipos = new Set();
  (function r(x) { if (Array.isArray(x)) x.forEach(r); else if (x && typeof x === "object") { [].concat(x["@type"] || []).forEach((k) => tipos.add(String(k))); Object.values(x).forEach(r); } })(an.nodos);
  return {
    valores: {
      call_link: si(an.tels.length > 0), call_link_first_screen: null,
      headline_names_trade: si(nombra), headline_names_place: situa ? true : ciudades.length ? si(false) : null,
      license_number: si(lic.length > 0), price: si(pre.length > 0), form: si(forms.length > 0 || marcos.length > 0),
      reviews: si(RESENAS.test(t)), financing: si(FINANCIA.test(t)),
      spanish: si(an.espanol || an.hreflang.some((h) => h.startsWith("es")) || /gtranslate|google_translate_element|goog-te-combo|weglot/i.test(html) || an.enlaces.some((e) => /espa[nñ]ol|\/es(?:\/|$)/i.test(e.texto + " " + e.href) && !/^(?:tel|sms|mailto):|\/(?:tag|blog)\/|^\/?$|^https?:\/\/[^/]+\/?$/i.test(e.href))),
      business_data: si([...tipos].some((x) => TIPO_LOCAL.has(x))),
    },
    prueba: { license_number: lic[0], price: pre[0], headline_names_trade: an.h1[0], call_link: an.tels[0] },
  };
}
