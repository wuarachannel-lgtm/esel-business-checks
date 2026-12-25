// node --test eselweb/prueba_inteligencia.mjs. El doble de fetch no sale a la red.
// Cada revisión se prueba con una web buena y con la misma web rota a mano:
// si las dos dieran lo mismo, la revisión estaría muda.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { analizar, ejecutar, contexto, atender, leerRobots, telefono, normalizar, Fallo, demasiadas } from './inteligencia.js';

const DATOS = JSON.parse(await readFile(new URL('fuentes-datos/mercado-2026-12.json', import.meta.url)));
const DEF = JSON.parse(await readFile(new URL('inteligencia.json', import.meta.url)));
const LD = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Plumber', name: 'Rivera Plumbing', telephone: '+1 305-555-0142', url: 'https://buena.example/',
  address: { '@type': 'PostalAddress', streetAddress: '1 Main St', addressLocality: 'Miami', addressRegion: 'FL', postalCode: '33101' }, openingHours: 'Mo-Fr 08:00-17:00', areaServed: 'Miami' });
const relleno = 'We repair water heaters and clear drains for homes in Miami and Hialeah every week. '.repeat(15);
const BUENA = `<!doctype html><html lang="en"><head><title>Rivera Plumbing | Miami plumber</title><meta name="description" content="Plumber in Miami">
<meta name="viewport" content="width=device-width"><link rel="canonical" href="https://buena.example/"><link rel="alternate" hreflang="es" href="https://buena.example/es">
<script type="application/ld+json">${LD}</script></head><body><h1>Plumber in Miami</h1><p>${relleno}</p>
<a href="tel:+13055550142">(305) 555-0142</a> <a href="mailto:hola@buena.example">Email</a> <a href="https://wa.me/13055550142">WhatsApp</a>
<a href="/contact">Request a quote</a> <a href="/services/water-heater-repair">Water heater repair</a> <a href="/areas/hialeah">Hialeah</a>
<form><input type="email" name="email"><textarea name="message"></textarea></form></body></html>`;
const MALA = `<html><head><title>Home</title><meta name="robots" content="noindex"></head><body><div id="root"></div>
<p>Call 305-555-0142 or <a href="tel:3055550199">(305) 555-0188</a></p><a href="https://wa.me/abc">WhatsApp</a><a href="/contact-us">Contact</a><p>Drain cleaning.</p></body></html>`;
const SITIOS = {
  'https://buena.example/': BUENA,
  'https://buena.example/contact': BUENA,
  'https://buena.example/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://buena.example/sitemap.xml\n',
  'https://buena.example/sitemap.xml': '<urlset><url><loc>https://buena.example/</loc></url><url><loc>https://buena.example/services/water-heater-repair</loc></url></urlset>',
  'https://cortafuegos.example/': BUENA, 'https://reto.example/': BUENA, 'https://cansado.example/': BUENA,
  'https://mala.example/': MALA,
  'https://mala.example/robots.txt': 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: OAI-SearchBot\nUser-agent: PerplexityBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\n',
};
const pedidas = [];
let cansancio = 0;
const doble = async (u, o) => {
  pedidas.push(u);
  const quien = o?.headers?.['User-Agent'] || '';
  if (u === 'https://cortafuegos.example/' && /PerplexityBot|ClaudeBot|Claude-/.test(quien)) return new Response('no', { status: 403 });
  if (u === 'https://reto.example/' && /OAI-SearchBot/.test(quien)) return new Response('<html>', { headers: { 'cf-mitigated': 'challenge' } });
  if (u === 'https://cansado.example/' && ++cansancio > 1) return new Response('slow down', { status: 429 });
  if (u.startsWith('https://muro.example')) return new Response('denied', { status: 403 });
  if (u === 'https://salta.example/') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  return u in SITIOS ? new Response(SITIOS[u], { headers: { 'content-type': 'text/html' } }) : new Response('no', { status: 404 });
};
const env = { ASSETS: { fetch: async () => Response.json(DATOS) } };
const correr = (nombre, args, lang) => ejecutar(nombre, args, contexto(env, lang, doble));
const ids = (r, estado) => r.findings.filter((h) => h.status === estado).map((h) => h.id);

test('contacto: la web buena no falla en nada y la rota falla en lo que se le rompió', async () => {
  const b = await correr('lost_leads_check', { url: 'buena.example' });
  assert.deepEqual(ids(b, 'fail'), []);
  assert.equal(b.score, 100);
  const m = await correr('lost_leads_check', { url: 'mala.example' });
  for (const id of ['viewport', 'call_link_mismatch', 'whatsapp', 'contact_page']) assert.ok(ids(m, 'fail').includes(id), id);
  assert.ok(ids(m, 'warn').includes('phone_conflict') && ids(m, 'warn').includes('form'));
  assert.ok(m.score < 50);
});

test('contacto: un enlace tel: con espacios codificados marca bien y no se acusa', () => {
  const lee = (h) => analizar(`<html><body>${h}</body></html>`, 'https://x.example/');
  const bien = lee('<a href="tel:%20(305)%20555-0142">(305) 555-0142</a>');
  assert.deepEqual([bien.tels, bien.telDistinto], [['(305) 555-0142'], []]);
  assert.equal(lee('<a href="tel:%20(305)%20555-0199">(305) 555-0142</a>').telDistinto.length, 1);
});

test('IA: lee robots.txt por rastreador y distingue buscar de entrenar', async () => {
  const b = await correr('ai_readiness_check', { url: 'https://buena.example/' });
  assert.deepEqual(ids(b, 'fail'), []);
  assert.ok(b.data.crawlers.every((r) => r.access === 'allowed'));
  const m = await correr('ai_readiness_check', { url: 'mala.example' });
  for (const id of ['robots', 'noindex', 'text_without_js', 'structured_data']) assert.ok(ids(m, 'fail').includes(id), id);
  const acceso = Object.fromEntries(m.data.crawlers.map((r) => [r.crawler, r.access]));
  assert.equal(acceso['OAI-SearchBot'], 'blocked');
  assert.equal(acceso.PerplexityBot, 'blocked');
  assert.equal(acceso.GPTBot, 'blocked');
  assert.equal(acceso.ClaudeBot, 'allowed');   // solo le toca «Disallow: /admin»
  const r = leerRobots('User-agent: *\nDisallow: /\nAllow: /\n\nUser-agent: Bingbot\nDisallow:\n');
  assert.equal(r('GPTBot').access, 'allowed');
  assert.equal(r('Bingbot').access, 'allowed');
  assert.equal(leerRobots('User-agent: *\nDisallow: /')('ChatGPT-User').access, 'blocked');
});

test('IA: distingue la web que abre a los rastreadores de la que los rechaza por su nombre', async () => {
  const visita = (r) => Object.fromEntries(r.data.crawlers.map((x) => [x.crawler, x.visit]));
  const b = await correr('ai_readiness_check', { url: 'https://buena.example/' });
  assert.ok(ids(b, 'pass').includes('firewall'));
  assert.equal(Object.values(visita(b)).filter((v) => v === 'opened').length, 6);
  assert.equal(visita(b).Googlebot, undefined);
  const m = await correr('ai_readiness_check', { url: 'https://cortafuegos.example/' }, 'es');
  const aviso = m.findings.find((h) => h.id === 'firewall');
  assert.equal(aviso.status, 'warn');
  assert.match(aviso.title, /^Posible bloqueo del cortafuegos a 3 rastreadores/);
  assert.deepEqual(aviso.evidence, ['Claude-SearchBot (HTTP 403)', 'Claude-User (HTTP 403)', 'PerplexityBot (HTTP 403)']);
  assert.equal(aviso.points_lost, undefined);
  assert.equal(visita(m)['OAI-SearchBot'], 'opened');
  // Un reto de Cloudflare contesta 200 y aun así no deja leer.
  assert.equal(visita(await correr('ai_readiness_check', { url: 'https://reto.example/' }))['OAI-SearchBot'], 'refused');
  // Si la visita normal también deja de entrar, no se acusa a nadie.
  const k = await correr('ai_readiness_check', { url: 'https://cansado.example/' });
  assert.ok(!k.findings.some((h) => h.id === 'firewall'));
  assert.equal(visita(k)['OAI-SearchBot'], 'unknown');
  // robots.txt ya le cierra: no se le visita. Y la revisión de visibilidad no hace estas visitas.
  assert.equal(visita(await correr('ai_readiness_check', { url: 'mala.example' }))['OAI-SearchBot'], undefined);
  const v = await correr('visibility_check', { url: 'https://cortafuegos.example/' });
  assert.ok(!v.findings.some((h) => h.id === 'firewall'));
});

test('eselweb.com se lee de sus archivos: pedírsela por la red devuelve 522', async () => {
  const vistas = [];
  const casa = { ASSETS: { fetch: async (r) => { vistas.push(r.url); return new Response(new URL(r.url).pathname === '/' ? BUENA : 'no', { status: new URL(r.url).pathname === '/' ? 200 : 404, headers: { 'content-type': 'text/html' } }); } } };
  const red = async () => new Response('error 522', { status: 522 });
  for (const url of ['eselweb.com', 'http://www.eselweb.com/']) {
    const r = await ejecutar('ai_readiness_check', { url }, contexto(casa, 'es', red));
    assert.equal(r.url, 'https://eselweb.com/');
    assert.ok(ids(r, 'pass').includes('firewall'));
  }
  assert.ok(vistas.includes('https://eselweb.com/robots.txt'));
  // Otra web sigue saliendo a la red, y un nombre parecido no cuela.
  for (const url of ['otra.example', 'eselweb.com.example.org'])
    await assert.rejects(ejecutar('ai_readiness_check', { url }, contexto(casa, 'es', red)), /HTTP 522/);
});

test('coherencia: un teléfono frente a tres, y el esperado que no está', async () => {
  const b = await correr('business_info_consistency', { url: 'buena.example', phone: '305 555 0142', name: 'Rivera Plumbing' });
  assert.equal(b.score, 100);
  assert.equal(b.data.phones.length, 1);
  const m = await correr('business_info_consistency', { url: 'mala.example', phone: '(786) 555-0100', name: 'Rivera Plumbing' });
  assert.equal(m.data.phones.length, 3);
  assert.ok(ids(m, 'fail').includes('expected_phone') && ids(m, 'fail').includes('call_link_mismatch'));
  assert.ok(ids(m, 'warn').includes('expected_name'));
});

test('competidores: señala lo que tiene el otro, cuenta el que no se deja leer y no se compara consigo', async () => {
  const r = await correr('competitor_website_gap', { url: 'mala.example', competitors: ['buena.example', 'muro.example', 'mala.example'] });
  assert.ok(ids(r, 'fail').includes('mobile_viewport') && ids(r, 'fail').includes('contact_form'));
  assert.equal(r.table.length, 3);
  assert.equal(r.table[2].read, false);
  const al_reves = await correr('competitor_website_gap', { url: 'buena.example', competitors: 'mala.example' });
  assert.deepEqual(ids(al_reves, 'fail'), []);
  await assert.rejects(correr('competitor_website_gap', { url: 'buena.example', competitors: ['muro.example'] }), Fallo);
});

test('páginas por servicio y ciudad: página, mención y ausencia', async () => {
  const r = await correr('service_area_page_gaps', { url: 'buena.example', services: 'Water heater repairs\ndrains\nroof repair', cities: ['Hialeah', 'Miami', 'Doral'] });
  assert.deepEqual(r.services.map((s) => s.status), ['page', 'mentioned_on_homepage', 'not_found']);
  assert.deepEqual(r.cities.map((s) => s.status), ['page', 'mentioned_on_homepage', 'not_found']);
});

test('ficha de Google: lo no indicado no resta y lo que falta sí', async () => {
  const vacia = await correr('google_business_profile_checklist', { verified: true, has_address_or_service_area: true, has_hours: true });
  assert.equal(vacia.score, 100);
  assert.ok(vacia.data.not_provided.includes('photos'));
  const floja = await correr('google_business_profile_checklist', { verified: 'false', has_address_or_service_area: true, has_hours: false, photo_count: 0, review_count: 23, reviews_replied: 0, phone: '786-555-0100', url: 'buena.example' });
  assert.equal(floja.score, 100 - 25 - 15 - 10 - 15 - 10);
  assert.ok(ids(floja, 'fail').includes('phone_matches_website'));
});

test('reseñas: cuenta temas, separa las de nota baja y admite el formato «2 | texto»', async () => {
  const r = await correr('review_themes', { reviews: ['1 | They arrived three hours late and never called back', { text: 'Llegaron tarde y dejaron todo sucio', rating: 2, replied: false },
    { text: 'Great job, very professional and on time', rating: 5, replied: true }, 'Muy caro para lo que hicieron'] }, 'es');
  const t = Object.fromEntries(r.themes.map((x) => [x.theme, x]));
  assert.equal(t.punctuality.reviews, 3);
  assert.equal(t.punctuality.rated_3_or_less, 2);
  assert.equal(t.price.unrated, 1);
  assert.equal(t.cleanliness.rated_3_or_less, 1);
  assert.deepEqual(r.data.reply_rate, { replied: 1, of: 2 });
  await assert.rejects(correr('review_themes', { reviews: [] }), Fallo);
});

test('presupuesto: los totales de Esel salen iguales que en la página publicada', async () => {
  const r = await correr('website_quote_check', { setup: 150, monthly: 35 });
  assert.equal(r.quote.first_year_total, 570);
  assert.deepEqual(r.reference.plans.map((p) => [p.first_year_total, p.three_year_total]), [[470, 926], [650, 1586]]);
  await assert.rejects(correr('website_quote_check', { setup: 150 }), Fallo);
});

test('mercado: las cifras publicadas y el grupo que no existe', async () => {
  const fl = await correr('home_service_market_data', { trade: 'plumbing', state: 'fl' });
  assert.equal(fl.group.records, 542);
  assert.equal(fl.group.empty_website_field, 55);
  assert.equal(fl.group.pct_empty_website_field, 10.1);
  const todo = await correr('home_service_market_data', {});
  assert.deepEqual([todo.group.records, todo.group.empty_website_field], [20705, 2741]);
  assert.equal((await correr('home_service_market_data', { city: 'tampa' })).group.area, 'Tampa, FL');
  await assert.rejects(correr('home_service_market_data', { state: 'ZZ' }), (e) => e.codigo === 404);
});

test('visibilidad: junta las tres y no repite páginas', async () => {
  pedidas.length = 0;
  const r = await correr('visibility_check', { url: 'mala.example' });
  assert.ok(r.score < 60 && r.findings.length >= 6);
  assert.equal(pedidas.filter((u) => u === 'https://mala.example/').length, 1);
});

test('una web que no se deja leer no recibe nota, y las direcciones internas se rechazan', async () => {
  await assert.rejects(correr('lost_leads_check', { url: 'muro.example' }), (e) => e.codigo === 502 && /403/.test(e.message));
  await assert.rejects(correr('lost_leads_check', { url: 'salta.example' }), (e) => e.codigo === 502);
  assert.ok(!pedidas.some((u) => u.includes('127.0.0.1')));
  const c = contexto(env, 'en', doble);
  for (const mala of ['http://127.0.0.1/', 'localhost', 'http://[::1]/', 'ftp://a.example', 'https://a.example:8443/', 'https://u:p@a.example/', 'intranet', 'x.internal', '169.254.169.254'])
    assert.throws(() => normalizar(mala, c), Fallo, mala);
  assert.equal(telefono('+1 (305) 555-0142'), '(305) 555-0142');
  assert.equal(telefono('12345'), null);
});

test('HTTP: índice, GET, errores con su código, CORS y el freno', async () => {
  const pide = (ruta, init) => atender(new Request('https://eselweb.com' + ruta, init), env, {});
  assert.equal(await pide('/tools/website-checkup'), null);
  assert.equal(await pide('/api/auditar'), null);
  assert.equal((await pide('/.well-known/openai-apps-challenge')).status, 404);   // el doble de ASSETS devuelve JSON, no un token
  const conToken = { ASSETS: { fetch: async () => new Response('abc123\n') } };
  assert.equal(await (await atender(new Request('https://eselweb.com/.well-known/openai-apps-challenge'), conToken, {})).text(), 'abc123');
  assert.match(await (await pide('/.well-known/mcp-registry-auth')).text(), /^v=MCPv1; k=ed25519; p=/);
  const idx = await (await pide('/api/v1')).json();
  assert.equal(idx.tools.length, DEF.tools.length);
  const q = await pide('/api/v1/website-quote?setup=150&monthly=35');
  assert.equal(q.headers.get('access-control-allow-origin'), '*');
  assert.equal((await q.json()).quote.first_year_total, 570);
  assert.equal((await pide('/api/v1/website-quote?setup=150')).status, 400);
  assert.equal((await pide('/api/v1/nada')).status, 404);
  assert.equal((await pide('/api/v1/market?state=ZZ')).status, 404);
  const api = await (await pide('/api/v1/openapi.json')).json();
  assert.equal(Object.keys(api.paths).length, DEF.tools.length);
  assert.ok(!demasiadas('prueba', 1000, 2) && !demasiadas('prueba', 1001, 2) && demasiadas('prueba', 1002, 2) && !demasiadas('prueba', 70000, 2));
});

test('MCP: inicializa, lista las doce y llama a una; el fallo vuelve como isError', async () => {
  const rpc = async (cuerpo) => (await atender(new Request('https://eselweb.com/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', ...cuerpo }) }), env, {}));
  const ini = await (await rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })).json();
  assert.equal(ini.result.protocolVersion, '2025-03-26');
  assert.equal((await rpc({ method: 'notifications/initialized' })).status, 202);
  const lista = await (await rpc({ id: 2, method: 'tools/list' })).json();
  assert.equal(lista.result.tools.length, 12);
  assert.ok(lista.result.tools.every((t) => t.inputSchema.type === 'object' && t.description.length > 80));
  const ok = await (await rpc({ id: 3, method: 'tools/call', params: { name: 'home_service_market_data', arguments: { trade: 'roofing' } } })).json();
  assert.equal(ok.result.isError, false);
  assert.equal(ok.result.structuredContent.group.records, DATOS.trades.roofing.records);
  const mal = await (await rpc({ id: 4, method: 'tools/call', params: { name: 'website_quote_check', arguments: {} } })).json();
  assert.equal(mal.result.isError, true);
  assert.equal((await (await rpc({ id: 5, method: 'nada' })).json()).error.code, -32601);
});
