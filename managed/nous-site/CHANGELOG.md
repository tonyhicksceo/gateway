# NIBVOK Redesign — Version Log

## Versioning rule
Every fix or iteration = new file with incremented version (v1 → v2 → v3…). Old versions are kept, never overwritten.

## Current versions

### Footer redesign (sitewide release: homepage-v12, agents-v2, industries-*-v2)
- Reference: live nibvok.com footer. New design: top hairline + "NIBVOK collective — the brain is not the boundary" kicker; brand column (logo, tagline, gold NIBVOK-CERTIFIED · 40/44 chip); Product (Downloads, Certification, GitHub, Pricing); Resources (Whitepaper, 48 Rules doctrine, Security, Contact); Legal (Privacy, Terms, Refund policy, Disclaimer, Content license) — all wired to real nibvok.com URLs; bottom bar © 2026 + "every decision recorded · SHA-256 · fail-closed"
- GitHub link points to https://github.com/nibvok — UNVERIFIED (live footer's href is client-side "#"); confirm the real repo URL
- All cross-links bumped: nav/dropdown/roster links now target agents-v2.html and industries-*-v2.html; no stale v1 references

### agents-v1.html — "Hire AI employees. Not another liability." (full duplicate of nibvok.com/agents/)
- Hero + dark #ops-board chat card (Lisa/Tally thread + gateway trace + delivered-with-certificate), stats (1000s / 42 / 100% / 0)
- Live Rule Book card + collective quote; roster: Lex/Tally/Ryder/Crystal/James cards (bullets, toolsets, ruleset links → local industry pages) + custom-hire band
- How it works (Connect/Delegate/Certified delivery); gold-framed Certificate of Governed Work (real sha256); NIBVOK difference (dark); the math table; a real week (6 certified items); 7-question FAQ with REAL answers (extracted by expanding the live Radix accordions); final CTA
- Links: roster rulesets → industries-*-v1.html, sign in → signin-v2.html, industry browse → industries-healthcare-v1.html#industries, contact/certification → nibvok.com

### homepage-v11.html (current release)
- Everything in v10, plus AI Industries dropdown wired: Healthcare/Finance/Legal → industries-*-v1.html, "All 13 industry rulesets →" → industries-healthcare-v1.html#industries (full 13-grid)
- Resources dropdown: Whitepaper + Certification → real nibvok.com URLs
- Still "#" (no local pages yet): AI Security, SiteDefender, Gumball Audit (Security Governance dropdown), Vuln Disclosure, FAQ, Articles (Resources dropdown)

### homepage-v10.html (v9 skipped per user request)
- Everything in v8, plus Trained AI Agents wired to the agents page: trigger → agents-v1.html, dropdown Lex/Tally/Ryder/Crystal → agents-v1.html#lex…#crystal, "All agents — the roster →" → agents-v1.html#roster

### Industry pages v1 (13 pages) — generated from generate_industries.py
industries-{healthcare,finance,government,legal,education,ecommerce,airlines,construction,hr,logistics,private,real-estate,transportation}-v1.html
- All 13 live nibvok.com/industries/* pages rebuilt on the v5+ design system (cream/ink/cobalt, sans UI + serif prose, single-line nav)
- Shared skeleton: hero + dark gateway-trace terminal card + stats row, D1 breach chain (3 steps + 3-way damage), NIBVOK overlay (dark), D2 delivery lanes + AUTO-DENY fallback, four exposures mapped to clauses, side-by-side table, financial case (incident vs governed bill), 5 references each, compliance mapping, CTA band, All-13-industries grid, footer
- Per-industry real content preserved verbatim (rules, figures, citations, price: construction/transportation show $3,588/yr, others $299/mo)
- Nav: "AI Industries" dropdown links Healthcare/Finance/Legal locally; every page cross-links all 13 industries in footer + grid
- Regenerate/extend: python3 generate_industries.py (edit the PAGES data dicts)

### homepage-v8.html (current release) — cross-page wiring
- Sign In → signin-v2.html

### signin-v2.html (current release)
- Brand → homepage-v8.html; form submit + "Enter the demo workspace" → console-v3.html

### console-v3.html (current release)
- Brand → homepage-v8.html; "Sign out" → signin-v2.html
- Collective + Quick links → real nibvok.com URLs (catalog, downloads, whitepaper, certification, support)
- Workspace nav (Account & plan, Prior projects, Plugins, Purchase history) and roster agents remain # placeholders — no backing pages exist yet

### homepage-v7.html — Stripe checkout wiring
Everything in v6, plus Stripe checkout wiring (Nous → OpenClaw API → Stripe):
- `buyNow()` JS: POSTs `{price_key}` to https://nibvok.com/api/create-checkout, redirects to returned `d.url`; graceful alert + button restore while the endpoint 404s
- Wired with real price_keys: AI Security Proxy (starter_49), 48 Rules, 7 AI Agents, AI Collective, AI Living Book, Confessions
- Marked "Pending" (no Stripe price IDs yet): Audit Trail, Court System, R42, Audit Toolkit, Zero to Getting Paid; the $19.99 book bundle also has NO price_key yet — needs one

### homepage-v6.html
Everything in v5, plus the corrected nav architecture:
- Top-level nav is now: Security Governance ▾ · Trained AI Agents ▾ · AI Industries ▾ · Resources ▾ · About · Sign In → · Deploy free
- Each category has its own compact 300px professional dropdown (item titles + descriptions):
  - Security Governance: AI Security, SiteDefender, Gumball Audit, Pricing (→ nibvok.com/pricing.html)
  - Trained AI Agents: Lex, Tally, Ryder, Crystal + "All agents — the roster →"
  - AI Industries: Healthcare — HIPAA, Finance — SOX · GLBA, Legal — ABA rules + "All 13 industry rulesets →"
  - Resources: Whitepaper, Certification (40/44), Vuln Disclosure, FAQ, Articles — "89 products" removed per user
- Removed former top-level Certification / Pricing / Catalog links (now in dropdowns)

### homepage-v5.html
Everything in v4, plus:
- Mega menu restyled professional: emoji removed, bold item titles + muted one-line descriptions, accent-ink column headers with hairline rules, cobalt accent line on panel open (header border becomes the rule — no doubled line), extra right padding on last column
- Nav link spacing widened (gap 18px → 34px)

### homepage-v4.html
Everything in v3, plus: all free CTAs ("Deploy free" nav button, hero "Deploy the gateway →", "Get started free" pricing card) point to https://nibvok.com/pricing.html

### homepage-v3.html
Everything in v2, plus:
- Typewriter/monospace replaced with clean sans-serif (Helvetica Neue stack) across all UI labels, buttons, prices, diagram text
- Fonts enlarged throughout (body 18px, nav 14px, buttons 14px, catalog 16px, mega links 16px, etc.)
- Nav tightened into a single clean line (narrower gaps, nowrap)
- Hero "Deploy the gateway →" now links to https://nibvok.com/pricing.html

### homepage-v2.html (mobile release)
Everything in v1, plus mobile support:
- ☰ Menu hamburger under 900px: slide-down nav with the full mega menu (2-col on tablets, 1-col stacked on phones ≤760px)
- Catalog table on phones: drops the # and Type columns so Product/Price/Buy fit 390px without horizontal scroll
- Header wraps on small phones
- v1 (`nibvok-homepage-redesign.html`) kept for desktop-only reference

### console-v2.html (mobile release)
Everything in v1, plus: ☰ Roster drawer button on phones (≤760px) — sidebar slides in as an overlay, closes on link tap; chat-first layout otherwise.
v1 kept for reference.

### signin-v1.html (no changes needed — already mobile-clean)
- Member Gate: dark editorial card, email/password (autocomplete-ready), Sign in + Enter the demo workspace → console, ledger footer

### console-v1.html
- 3-pane governed workspace: roster sidebar, governed chat with expandable gateway live-trace drawers + SHA-256 certified footers, workspace panel (plan $3,588/yr, ALLOW/CONFIRM/DENY stats, boundary rules, quick links)

## Inter-page links (keep files in the same folder)
homepage → signin-v1.html → console-v1.html; console brand/homepage links back.

## Live-site bugs found during analysis
- deny-chalkboard.jpg 404s on the homepage
- Member Gate sign-in + "Enter the demo workspace" buttons are inert (console markup is in the DOM but never unhidden)
