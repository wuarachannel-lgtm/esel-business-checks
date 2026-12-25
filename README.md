# Esel business checks

Twelve free checks for local business websites, served as a JSON API and as a remote MCP server. No account, no API key.

A business owner asks an AI assistant why the phone is quiet. The assistant can open the website, but it cannot easily tell whether the call button dials the right number or whether `robots.txt` keeps AI crawlers out. These tools answer that kind of question with the evidence found on the page.

- Hosted API: `https://eselweb.com/api/v1`
- Hosted MCP server (Streamable HTTP, no auth): `https://eselweb.com/mcp`
- MCP Registry name: `com.eselweb/business-checks`
- Documentation and forms for people: https://eselweb.com/tools/business-checks-api

[![Esel business checks MCP connector](https://glama.ai/mcp/connectors/com.eselweb/business-checks/badges/score.svg)](https://glama.ai/mcp/connectors/com.eselweb/business-checks)

On the [Glama connector page](https://glama.ai/mcp/connectors/com.eselweb/business-checks) you can browse the tools and try the server online before connecting it.

## Connect

Add the remote server to any MCP client that supports Streamable HTTP:

```json
{
  "mcpServers": {
    "esel-business-checks": { "type": "streamable-http", "url": "https://eselweb.com/mcp" }
  }
}
```

Or call the API directly:

```sh
curl -s 'https://eselweb.com/api/v1/lost-leads?url=example.com'
curl -s 'https://eselweb.com/api/v1/ai-readiness?url=example.com&lang=es'
curl -s 'https://eselweb.com/api/v1/market?trade=plumbing&state=FL'
curl -s 'https://eselweb.com/api/v1/venue-benchmark?url=example.com'
```

Every check answers GET with query parameters or POST with a JSON body. `lang` is `en` or `es`.

## Tools

| MCP tool | Endpoint | What it does |
|---|---|---|
| `visibility_check` | `/api/v1/visibility` | Runs the three website checks below in one call |
| `lost_leads_check` | `/api/v1/lost-leads` | Call link, conflicting phone numbers, form, quote link, WhatsApp link, contact pages that fail to load, load time |
| `ai_readiness_check` | `/api/v1/ai-readiness` | `robots.txt` rules for 13 AI and search crawlers, a possible firewall block (opens the homepage under up to six crawler names), noindex, canonical, business structured data, text available without JavaScript |
| `business_info_consistency` | `/api/v1/consistency` | Every phone, email and structured-data address on the homepage and up to four contact pages |
| `competitor_website_gap` | `/api/v1/competitor-gap` | The same measurements on a homepage and up to four competitor homepages the caller names |
| `service_area_page_gaps` | `/api/v1/local-pages` | Which services and cities have a page, a mention or nothing, from the sitemap and homepage links |
| `google_business_profile_checklist` | `/api/v1/google-profile` | Scores profile facts the caller supplies against [Google's own tips](https://support.google.com/business/answer/7091) |
| `review_themes` | `/api/v1/review-themes` | Counts themes in reviews the caller supplies, in English and Spanish |
| `website_quote_check` | `/api/v1/website-quote` | One-year and three-year totals of a website quote |
| `contractor_website_benchmark` | `/api/v1/contractor-benchmark` | Compares a contractor homepage with 1,227 contractor homepages opened on a phone-sized screen in December 2026 |
| `venue_website_benchmark` | `/api/v1/venue-benchmark` | Compares a banquet hall or event venue homepage with 395 venue homepages: photos, address, date request, call link, capacity, price, Spanish, WhatsApp |
| `home_service_market_data` | `/api/v1/market` | Counts from 20,705 Google Places records of US home service businesses |

## Reading an answer

Check that `ok` is true before reporting anything. When a website refuses the visit, the answer says why and carries no score. Do not turn that into a zero.

Each finding has a `status` (`fail`, `warn`, `pass`, `info`), a title, a detail and, where it applies, the evidence found in the HTML. Every answer also carries a `limits` field that states what the check did not look at. Quote it with the result.

## What these checks do not do

They read public HTML. They do not run JavaScript, read Google Business Profile, fetch reviews, measure rankings or estimate lost revenue. The profile checklist and the review counter work on facts the caller supplies. Review themes are matched with fixed word lists, not a language model.

The two benchmarks read the HTML the server sends, without running JavaScript, so `null` means the check could not tell. On 334 of the venue websites in the study, that reading agreed with the browser on 95% to 98% of the answers, depending on the question. The studies are published with their method and data: [contractor websites](https://eselweb.com/guides/contractor-website-benchmark) and [event venue websites](https://eselweb.com/guides/event-venue-website-benchmark).

The market counts come from one extract dated December 20, 2026 (`public/datos/mercado-2026-12.json`). Areas are search labels, an empty website field does not prove a business has no website, and it is not a random sample of US businesses.

## Rules of use for the hosted service

One business at a time, and only websites the person asking is entitled to review. Public addresses only. The limit is 30 requests a minute per address. The fetcher identifies itself as `EselCheck` in its user agent and refuses IP literals, non-standard ports and internal host names.

## Run it yourself

```sh
npm test          # node --test, no network
npx wrangler dev  # local Cloudflare Worker on http://localhost:8787/api/v1
```

`inteligencia.json` holds the tool definitions, `inteligencia.js` the checks, the HTTP layer and the MCP endpoint, and `cotejo.js` and `cotejo-salones.js` the rules behind the two benchmarks. Code comments and internal names are in Spanish. Tool names, parameters and answers are in English.

## License

MIT. Built by [Esel Solutions](https://eselweb.com), a studio that makes websites for local service businesses.
