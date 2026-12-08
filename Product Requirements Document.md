# Smart Pantry and Grocery Tracker — Product Requirements Document

## 1. Project Overview & Objectives

A personal, multi-device web application designed to manage home grocery inventory using a First-In-First-Out (FIFO) method, store and parse recipes, and generate aisle-sorted shopping lists for local H-E-B and Walmart stores. The system uses a hybrid scraper/AI approach for recipe extraction (structured-data parsing first, LLM fallback second). Grocery price/aisle data is entered manually on a weekly cadence rather than scraped — see section 3A for why.

Beyond the original scope, the app also answers "what can I cook with what I already have," supports fast barcode- and receipt-based pantry logging, plans a week of meals with one aggregated shopping list, tracks spend from a purchase log, and is installable as a PWA for phone use. Expiry-date tracking and push notifications were built at one point and have since been removed — see sections 3E and 3G.

Single-user by design — no multi-tenant auth system is needed.

## 2. Tech Stack (100% Free Tier)

| Layer | Choice | Notes / Gotchas |
|---|---|---|
| Frontend & API Routes | Next.js (App Router, React) | — |
| Hosting | Vercel (Hobby tier) | Permanently free for non-commercial personal projects. Hobby plan includes Vercel Cron (max 1 trigger/day), used for the Supabase keep-alive ping (section 3A). |
| Database & Auth | Supabase (PostgreSQL, REST API) | **Gotcha:** free-tier projects auto-pause after ~7 days of inactivity. The daily keep-alive cron (section 3A) exists specifically to prevent this. |
| Grocery price/aisle data | **Manual weekly entry** via the in-app catalog (`/catalog`), not a scraper | Walmart and H-E-B both actively block automated/headless-browser access — confirmed by direct testing, not just theory (section 5). Walmart returns an Arkose/FunCaptcha "press and hold" challenge page before any content loads; H-E-B returns an Akamai bot-manager block page. Walmart's real product/pricing API exists but requires Seller/Solution-Provider partner approval with a reviewed business plan, not available to an individual. H-E-B has no public API at all. Commercial scraping-as-a-service wrappers (SerpApi, Zinc, etc.) just outsource the same scraping and cost money, breaking the free-tier constraint. Manual entry was chosen as the only option that is actually free, legal, and durable. |
| Recipe parsing | JSON-LD structured-data extraction (Node, `cheerio`) as **primary**, multi-provider LLM as **fallback**, Readability text extraction as **last resort** | `recipe-scrapers` (Python) was in the original design, but since the whole app is a single Next.js/TypeScript codebase, equivalent schema.org `Recipe` JSON-LD extraction is implemented directly in Node instead of standing up a separate Python service for just this. Functionally the same approach: most recipe sites embed structured data, so this succeeds with no API cost and no rate limits on the large majority of sites. |
| AI/Parsing fallback | Multi-provider: Groq, then Gemini, then OpenRouter, then NVIDIA NIM (`src/lib/recipes/extractLLM.ts`) | Each provider is only tried if its API key env var is set, so the fallback chain scales to however many free-tier accounts you set up — zero configured providers just skips straight to the Readability fallback rather than erroring. Mistral was dropped from the design (no accessible free tier for this project); OpenRouter and NVIDIA NIM are both OpenAI-compatible, so both go through the `openai` SDK with a custom `baseURL` rather than needing dedicated SDKs. All four providers confirmed working end-to-end with real keys: Groq `openai/gpt-oss-120b`, Gemini `gemini-flash-lite-latest`, OpenRouter `openrouter/free`, NVIDIA NIM `openai/gpt-oss-20b`. **NVIDIA NIM quirk:** access is granted per-model, not account-wide — a key only works for whichever model's page on build.nvidia.com you clicked "Get API Key" from (confirmed by testing: the same key that works for `gpt-oss-20b` still 404s on Nemotron models that appear in the account's own `/v1/models` listing). Getting a different NVIDIA model working requires a fresh key from that specific model's page. |
| Unit conversion | `convert-units` (npm) | Use an existing, tested conversion library instead of hand-writing `cupsToOunces()`-style helpers — smaller surface area for unit-math bugs. |
| Barcode lookup | A free barcode/UPC lookup API (e.g. Open Food Facts) | Used only for the pantry-logging feature (section 3F); no paid tier required. |
| Auth | None / single static session | Single-user app — full Supabase Auth (multi-user rows, RLS policies, signup flows) is unnecessary overhead. A single shared password gate (HTTP Basic Auth at the edge, or one Vercel environment-variable-backed login) is sufficient. |

## 3. Core Features & Logic Flows

### A. Manual Grocery Data Entry & Supabase Keep-Alive

**History:** the original design called for a GitHub Actions + Playwright pipeline to scrape Walmart and H-E-B weekly. That was built, deployed, and run against the live sites — both blocked it outright before any page content loaded (Walmart: Arkose/FunCaptcha "press and hold" challenge; H-E-B: Akamai bot-manager block page, `errorCode: 15`). This is deliberate anti-automation, not a selector bug or an IP-reputation issue (confirmed by re-running the same scraper from a residential IP, not just GitHub's datacenter runners). Walmart's actual product/pricing API requires Seller/Solution-Provider approval unavailable to an individual; H-E-B has no public API. The scraper was removed rather than built out further to defeat bot-detection, since that would mean deliberately circumventing an access control the retailer intentionally put up.

**Current design:**

1. **Manual entry:** `/catalog` is the product catalog — click-to-edit price and aisle per item, alongside category and a spend summary. Saving calls `POST /api/products/resolve`, which upserts into `products` (keyed on `(name, store)`) and appends a row to `price_history`; the same request also logs a purchase into `inventory_batches` when a quantity and unit are supplied. Stores are Walmart, H-E-B, Costco and Trader Joe's. Takes a couple of minutes once a week for whatever was actually bought.
2. **Supabase keep-alive (still needed, now independent of any scrape):** without the GitHub Actions pipeline, nothing else was touching the database regularly, and Supabase free-tier projects auto-pause after ~7 days idle. `vercel.json` defines a Vercel Cron job hitting `/api/cron/keep-alive` daily, which does a trivial read. The route is exempted from the shared-password proxy gate (Vercel Cron requests carry no login cookie) and instead checks a `CRON_SECRET` bearer token that Vercel sends automatically for cron invocations, so the endpoint isn't left open to the public internet.

### B. Intelligent Recipe Extraction (Scraper-first, LLM Fallback)

Recipes are added from a meal plan (section 3K) — by picking a saved recipe, pasting a URL, or typing a dish name; the `/recipes` page itself is browse-only. The URL path, also exposed directly as `POST /api/recipes`, works like this:

1. **Database Check:** `POST /api/recipes` first queries `recipes` by `source_url`. If found, return the cached row immediately (`cached: true` in the response) — no re-fetch, no re-parsing.
2. **Primary Engine (Structured Data Parser):** If not cached, fetch the raw HTML and run it through `extractStructured()` (`src/lib/recipes/extractStructured.ts`), which walks every `<script type="application/ld+json">` block (including `@graph`/`mainEntity` wrappers some sites use) looking for a schema.org `Recipe` node. `recipeInstructions` is flattened from its several possible shapes (plain string, array of strings, array of `HowToStep`/`HowToSection` objects); `recipeIngredient` lines are run through a shared best-effort parser (`parseIngredientLine.ts`) that splits a free-text line like "2 cups whole milk" into `{name, amount, unit}` via leading-quantity and known-unit regexes. No external API call, no rate limit.
3. **Fallback Engine (multi-provider LLM):** If no structured data is found, `extractLLM()` sends the page's visible text (HTML stripped via `cheerio`, truncated to ~12k chars) to each *configured* provider in turn — Groq, then Gemini, then OpenRouter, then NVIDIA NIM, skipping any without an API key set — with the strict system prompt: *"Extract the recipe title, instructions, and ingredients. Return ONLY a valid JSON object with keys: title, instructions, ingredients (array of objects with name, amount, unit)."* A provider that errors, rate-limits, or returns unparseable JSON is caught and the next one is tried; markdown code-fence wrapping around the JSON (a common model quirk despite the prompt) is stripped before parsing.
4. **Second Fallback (Readability-style DOM parser):** If every configured LLM provider fails (or none are configured), `extractReadability()` parses the page with `@mozilla/readability` + `jsdom` for clean article text, then looks for "Ingredients"/"Instructions" section headings in the plain text to split ingredients from instructions. If those headings aren't found, the full article text is saved as `instructions` with empty `ingredients` — the user still gets something readable rather than nothing.
5. **Storage:** The successfully parsed recipe is saved to `recipes` (with `extraction_method` recording which engine produced it: `structured` / `readability`, or the LLM provider that answered — `groq` / `gemini` / `openrouter` / `nvidia`; `llm` is kept only for rows saved before provider-level tracking) and `recipe_ingredients`, regardless of which engine succeeded.

### C. Unit Conversion Engine

A utility module (built on `convert-units`) within the Next.js backend that maps recipe measurements to purchasing units.

- Converts volumetric recipe units (tablespoons, cups) to standard purchasing units (ounces, liters, grams).
- Example: Recipe requires 2 cups of milk → engine converts 2 cups → 16 fl oz → compares against a 1-gallon (128 fl oz) inventory item.
- Falls back to a small custom lookup table for units `convert-units` doesn't know natively: bare counts ("2 eggs," no unit) via a hand-rolled each/dozen measure (handled outside the library - the installed version supports this at runtime but the TypeScript type definitions don't declare it); a butter "stick" anchored separately to both volume (1 stick = 8 Tbs) and mass (1 stick ≈ 113g), since those are independent fixed culinary conventions, not one derived from the other via density; and non-convertible units (clove, slice, can, package, head, pinch) that are deliberately only combinable with themselves rather than guessed at.

### D. Pantry Inventory (FIFO)

Inventory is tracked by batches (purchase dates) rather than a single flat quantity, so the oldest stock is always used first.

- When groceries are purchased, a new batch row is added with the current `purchase_date`.
- When a recipe is cooked, the system deducts the required quantities from the batch with the oldest `purchase_date` first.
- If the oldest batch hits 0, it rolls over to deduct from the next oldest batch.
- **Implementation note:** deduction across one or more batches must run as a single PostgreSQL transaction/stored procedure (`plpgsql` function), not as sequential app-layer read-then-write calls, to avoid race conditions if the app is used from two devices at the same time.
- **App-layer wiring (`POST /api/recipes/[id]/cook`):** for each recipe ingredient, the app resolves which `products` row(s) the ingredient name refers to (see "ingredient-to-product matching" below), converts the required quantity into that product's inventory unit via the Unit Conversion Engine, plans the oldest-first per-batch amounts, then calls `deduct_inventory_batches()` (migration `0010`, which replaced the unit-blind `deduct_inventory_fifo()`) - one RPC call per ingredient, not a single transaction spanning the whole recipe. One ingredient failing (no matching product, insufficient stock, unconvertible units) doesn't block the others; the route reports a per-ingredient status so the result is always "here's exactly what happened," never an opaque all-or-nothing error. Verified against live data: a two-batch product correctly drained the older batch first, left the newer batch untouched when the older one exactly covered the requirement, and a failed/insufficient deduction attempt left inventory completely unchanged (confirming the stored procedure's atomicity under a real failure, not just the happy path).
- **Ingredient-to-product matching:** recipe ingredients use free-text names ("butter, softened") while `products` rows are specific store listings ("Unsalted Butter"); there's no explicit FK between them. Matching strips trailing prep instructions after a comma/parenthesis ("butter, softened" → "butter") and requires **whole-word** containment via Postgres regex word boundaries (`\y...\y`), not plain substring `ILIKE`. Plain substring matching was tried first and rejected after live testing caught a real bug: `ILIKE '%salt%'` matched "Unsalted Butter" (the letters "salt" inside "un**salt**ed") and silently deducted the wrong product's inventory when cooking a recipe that needed salt.

### E. Expiry Tracking ("Use Soon") — removed

**This feature was built and has since been removed.** Each inventory batch used to carry its own optional `expiry_date` alongside `purchase_date`, and the pantry view listed batches sorted by it, flagging anything within N days (default 3) as "use soon."

The `expiry_date` column was dropped in migration `0015_remove_expiry_and_push.sql` (which also removed the push-notification backend), so `purchase_date` is now the only date on a batch and FIFO order is the only time-based ranking the app uses. There are no expiry alerts and no push notifications.

### F. Barcode-Based Pantry Logging

To make logging a purchase faster than manual form entry:

- The mobile-web UI exposes a camera-based barcode scanner (standard browser `BarcodeDetector` API where supported, with a JS fallback library otherwise).
- A scanned UPC is looked up against a free barcode database (e.g. Open Food Facts) to auto-fill product name/size; the user confirms quantity and purchase date before the batch is saved.
- If the UPC isn't found, the flow degrades gracefully to manual entry with the UPC pre-filled for next time.

### G. Price History — sparklines removed

Rather than overwriting `last_updated` on every manual price update, each save still appends a new row to `price_history`, so the history is preserved as a byproduct of the entry form in section 3A.

The dashboard sparkline and its `GET /api/products/[id]/price-history` endpoint were built and then removed, as was the "price dropped since last check" flag. Nothing currently reads or charts `price_history`; the rows accumulate for future use.

### H. "What Can I Cook Now"

Given the schema already distinguishes recipes/ingredients from pantry batches, a reverse-match view is low marginal cost:

- For each stored recipe, sum available `quantity_remaining` (converted to the recipe's unit) across all batches of each matching product.
- Recipes where every ingredient's required quantity is already met are surfaced in a "ready to cook" list; recipes missing only 1–2 ingredients are surfaced in an "almost there" list.

### I. Shopping List Generation

Implemented as `GET /api/recipes/[id]/shopping-list` for a single recipe; the meal-plan-wide version that sums across recipes is `GET /api/meal-plans/[id]/shopping-list` (section 3K). The per-recipe flow:

1. For each ingredient, find matching `products` (same whole-word matching as section 3D) and sum their `inventory_batches.quantity_remaining`, converting each batch's unit into the ingredient's required unit via the Unit Conversion Engine. A batch whose unit can't be converted is skipped (counted as 0 available) rather than guessed at - the math would rather under-count availability and show an extra line than silently over-count it.
2. Shortfall = required − available. If shortfall ≤ 0, the item is already covered and is omitted from the list. Verified against live data: a product with 6 total inventory units (3 cups-equivalent) correctly dropped off the list for a recipe needing 1 cup, while every genuinely unmatched ingredient still appeared.
3. For each shortfall item, the cheapest of its matching `products` (by current `price`) is chosen for store/aisle display - a product with no price recorded yet sorts last rather than being treated as free.
4. Remaining shortfall items are grouped by `store` (an "Unknown store" bucket catches ingredients with no matching product at all - still listed, just without aisle/price), then sorted by `aisle` within each store.

### J. Progressive Web App (Multi-Device Support)

Since the app is explicitly multi-device:

- A `manifest.json` and service worker are added so the app is installable to a phone home screen.
- Core read views (pantry list, shopping list) are cached for basic offline viewing; write actions (logging a purchase, cooking a recipe) require connectivity and queue/fail gracefully offline rather than silently losing data.

### K. Weekly Meal Planning

A persistent, dated "what am I cooking this week" plan that sits above individual recipes, so the shopping-list shortfall (section I) can be computed once across everything you're making that week instead of recipe-by-recipe.

1. **Plan creation:** a new `meal_plans` row is created with a `week_start_date`. Past plans are kept (not overwritten), so you can look back at what you cooked in previous weeks.
2. **Adding recipes to a plan:** two input paths, both landing in the existing `recipes`/`recipe_ingredients` tables (so everything downstream — cooking, FIFO deduction, ready-to-cook — works unmodified):
   - **Pick an existing saved recipe** (from `GET /api/recipes`) and attach it to the plan — no re-extraction, no duplicate row.
   - **Free text:** type a dish name (e.g. "chicken stir fry") or paste raw recipe text with no URL. A new extraction path (`extractFromText()`, `src/lib/recipes/extractFromText.ts`) sends it through the same multi-provider LLM chain as section 3B's `extractLLM()` (same providers/skip-if-unconfigured behavior), but with a prompt that doesn't assume a scraped page: given only a dish name, the model is asked to produce a *typical* ingredient list and instructions from its own knowledge rather than parsing supplied text. There's no structured-data or Readability fallback for this path (there's no page to parse) — if every configured provider fails or none are configured, the add fails with a clear error asking you to use the URL mode instead.
   - Either way, a `meal_plan_recipes` join row links the `recipe_id` to the `meal_plan_id`.
3. **Aggregated shortfall:** `GET /api/meal-plans/[id]/shopping-list` sums `required_quantity` for ingredients with the same `standardized_name` across every recipe attached to the plan (converting to a common unit first via the existing Unit Conversion Engine, same as section 3C) before subtracting pantry availability — so two recipes each needing onions compare one combined onion total against stock, not two separate (and double-counted) lines. Everything past that point (matching, availability summing, cheapest-store pick, store/aisle grouping) reuses sections 3D/3I's existing logic unmodified, just fed a pre-summed ingredient list instead of one recipe's raw ingredients.

### L. Shopping Trip (In-Store Price/Aisle Capture)

A dedicated page (`/shopping-trip`), separate from `/catalog` (the product catalog) and `/scan` (barcode and receipt logging), purpose-built for walking through the current week's missing-items list (section 3K) while physically in the store and resolving each line's price and aisle on the spot.

1. **Missing-items list:** the page loads the active meal plan's aggregated shortfall (section 3K) and shows it as a checklist, one row per ingredient still needed — grouped by dish by default, with a by-store/aisle view for walking the store.
2. **Resolving an item:** tapping a row opens an inline confirmation form for that item's price, aisle and quantity. It is prefilled from the catalog product already matched to the ingredient where one exists (price, aisle, store) and left blank otherwise; nothing saves without an explicit confirm.
3. **Save:** confirming calls `POST /api/products/resolve`, which in one request (a) upserts the item into `products` (price/aisle/category, same `(name, store)` conflict target and `price_history` append as section 3A) and (b) when a quantity and unit are supplied, creates an `inventory_batches` row via the same write path `/api/inventory` uses (section 3F) — since resolving an item mid-trip means you're buying it right then. The resolved item is checked off the trip's missing-items list client-side.
4. **Degraded path:** if the ingredient has no matching catalog product, the form simply opens blank for manual entry rather than blocking the trip.

An earlier design had this page scan the barcode and photograph the shelf price tag, sending the photo to a Gemini vision function (`src/lib/vision/extractPriceAisle.ts`) and saving through `POST /api/shopping-trip/resolve`. That path was built and then removed: Gemini vision is now used to read whole receipts (`src/lib/receipts/extractReceipt.ts`, the receipt tab on `/scan`), and the combined write lives on `POST /api/products/resolve`.

## 4. Database Schema (Supabase PostgreSQL)

### Table: `products` (updated via manual entry, section 3A)
- `id` (UUID, PK)
- `name` (String, e.g. "H-E-B Whole Milk")
- `store` (String, one of "Walmart", "HEB", "Costco", "Trader Joe's") — unique together with `name`, so manual-entry upserts have a conflict target
- `aisle` (String, e.g. "Dairy - A12")
- `price` (Decimal) — latest known price, kept for fast lookups
- `barcode` (String, nullable) — UPC, populated opportunistically from section 3F
- `last_updated` (Timestamp)
- `category` (String, nullable) — a built-in or user-defined category
- `canonical_ingredient` (String, nullable) — the canonical name used for ingredient↔product matching (migration `0009`)

### Table: `price_history` (appended on every price write; nothing charts it — see section 3G)
- `id` (UUID, PK)
- `product_id` (UUID, FK to `products`)
- `price` (Decimal)
- `recorded_at` (Timestamp)

### Table: `inventory_batches` (handles FIFO)
- `batch_id` (UUID, PK)
- `product_id` (UUID, FK to `products`)
- `quantity_remaining` (Decimal)
- `unit` (String, e.g. "oz", "count")
- `purchase_date` (Timestamp) — the only date on a batch, and the one FIFO order is based on

(`expiry_date` used to live here; it was dropped in migration `0015_remove_expiry_and_push.sql` — see section 3E.)

### Table: `recipes`
- `id` (UUID, PK)
- `title` (String)
- `source_url` (String, nullable)
- `instructions` (Text)
- `extraction_method` (String: "structured", "readability", or the LLM provider — "groq"/"gemini"/"openrouter"/"nvidia"; "llm" only on older rows) — records which engine in section 3B produced this row, useful for debugging parse quality over time

### Table: `recipe_ingredients`
- `id` (UUID, PK)
- `recipe_id` (UUID, FK to `recipes`)
- `standardized_name` (String)
- `required_quantity` (Decimal)
- `unit` (String)

### Table: `meal_plans` (new — supports section 3K)
- `id` (UUID, PK)
- `week_start_date` (Date) — kept persistently, not overwritten, so past plans remain browsable
- `created_at` (Timestamp)

### Table: `meal_plan_recipes` (new — supports section 3K)
- `id` (UUID, PK)
- `meal_plan_id` (UUID, FK to `meal_plans`)
- `recipe_id` (UUID, FK to `recipes`) — every plan entry is a real `recipes` row, whether picked from existing saved recipes or newly created via `extractFromText()`, so cooking/FIFO/ready-to-cook logic needs no changes

Tables added after this outline was first written, all present in the live schema: `custom_categories` (user categories, migration `0008`), `ingredient_aliases` (`0009`), `cook_log` and `purchase_log` (`0012`), and `receipt_item_aliases` (`0014`, learned receipt-line → product mappings). `push_subscriptions` was added in `0012` and dropped in `0015` along with expiry tracking.

No new table is needed for the shopping-trip capture flow (section 3L) — it reads/writes the existing `products`, `price_history`, and `inventory_batches` tables via the existing upsert/insert paths from sections 3A and 3F.

## 5. Known Risks & Gotchas (summary)

- **Supabase free-tier pause:** auto-pauses after ~7 days idle. Mitigated by the daily Vercel Cron keep-alive ping (section 3A).
- **Walmart/H-E-B actively block automated access — confirmed, not theoretical.** A full Playwright pipeline was built and run against both live sites: Walmart returned a press-and-hold Arkose/FunCaptcha challenge, H-E-B returned an Akamai bot-manager block page (`errorCode: 15`) — both before any real page content loaded, reproduced from a residential IP (not just GitHub's datacenter runners) to rule out IP-reputation as the cause. This was treated as a hard stop, not a "add stealth plugins and retry" problem: deliberately defeating a retailer's explicit anti-automation wall is a different thing from an incidentally-fragile selector, and isn't something to build further on. Resolution: manual weekly price/aisle entry via `/catalog` (section 3A) replaced the scraper entirely.
- **No free public API alternative exists either.** Walmart's real pricing/catalog API requires Seller/Solution-Provider partner approval with a reviewed business plan — not obtainable as an individual. H-E-B has no public API. Third-party "Walmart API" services (SerpApi, Zinc, etc.) are paid wrappers around the same scraping, which both costs money and doesn't avoid the underlying access-control question.
- **LLM model churn is real and fast-moving, confirmed firsthand.** While wiring up the recipe-extraction fallback (section 3B), the first model names tried for both Groq (`llama-3.3-70b-versatile`) and NVIDIA NIM (`meta/llama-3.3-70b-instruct`, `meta/llama-3.1-70b-instruct`, `meta/llama-3.1-8b-instruct`) had already been deprecated/retired. Don't trust a model name from memory or documentation — query the provider's live `/models` endpoint (all three OpenAI-compatible providers here expose one) before hardcoding a default.
- **Store/location specificity:** prices and aisle numbers are per-store, not national — manual entries should reflect your actual local store, not a brand-level average.
- **Free-text recipe extraction (section 3K) is knowledge-recall, not parsing.** Given only a dish name, the LLM is generating a *plausible* ingredient list from training data rather than reading an actual source, so accuracy depends entirely on how well-known the dish is and which provider answers — unlike the URL-based path (section 3B), there's no structured data or real page text to ground it. Review the extracted ingredients before relying on the shortfall list for ones you haven't cooked before.
- **Receipt OCR will misread lines sometimes** (faint print, store abbreviations, items sold by weight) — `/scan`'s receipt tab returns everything as an editable review table with a grocery/non-grocery guess and per-line exclude toggle, and nothing is written until "Save All" is pressed.

## 6. Implementation Phases (Prompting Guide for Claude)

Build the project in these phases:

**Phase 1: Supabase & Next.js Scaffold.**
Set up a Next.js (App Router) project integrated with Supabase. Generate SQL migrations for `products`, `price_history`, `inventory_batches`, `recipes`, and `recipe_ingredients`, including the FIFO deduction stored procedure. Add a single shared-password auth gate.

**Phase 2: Manual Data Entry & Keep-Alive.**
Build the manual price/aisle entry form (now the `/catalog` page) and its API route (upsert `products`, append `price_history`; the write path has since moved to `POST /api/products/resolve`). Add the `/api/cron/keep-alive` route, secure it with `CRON_SECRET`, exempt it from the shared-password proxy gate, and configure it in `vercel.json` as a daily Vercel Cron job. (Originally scoped as a GitHub Actions + Playwright scraper pipeline; replaced after confirming Walmart/H-E-B both block automated access — see section 5.)

**Phase 3: The Recipe Ingestion Engine.**
Build `/api/recipes` (`GET` lists saved recipes, `POST` accepts a URL) and the minimal `/recipes` list UI — recipe entry itself later moved to `/meal-plan` (Phase 8), and `/recipes` is now browse-only. Implement the structured-data-first flow using a Node JSON-LD parser (`cheerio`), with a multi-provider LLM fallback (Groq → Gemini → OpenRouter → NVIDIA NIM, in order, skipping unconfigured providers) and a final Readability-based (`@mozilla/readability` + `jsdom`) fallback. Record `extraction_method` on save.

**Phase 4: The Unit Conversion, FIFO & Shopping List Logic.**
Write the TypeScript utility built on `convert-units`, the ingredient-to-product matching used by both the cook and shopping-list flows, `POST /api/recipes/[id]/cook` (wires to a FIFO deduction stored procedure — the unit-blind `deduct_inventory_fifo()` from Phase 1 was later replaced by the per-batch `deduct_inventory_batches()` in migration `0010`), and `GET /api/recipes/[id]/shopping-list` (shortfall/grouping/store-preference logic from section 3I). All verified end-to-end against live Supabase data, not just unit-tested in isolation.

**Phase 5: Pantry Intelligence Features.**
Implemented: `GET /api/pantry` (every in-stock batch joined to its product, which `/pantry` groups by category) and `src/lib/recipes/readyToCook.ts` + `GET /api/recipes/ready-to-cook` (reverse-match, section 3H, reusing the Phase 4 matching/conversion logic, now surfaced on `/home`). This phase also built the expiry "use soon" view (section 3E) and price-history sparklines over `GET /api/products/[id]/price-history` (section 3G) — both have since been removed. Verified against live data: a 6-ingredient recipe moved from "almost there" (1 missing) to "ready to cook" (0 missing) as inventory was added ingredient-by-ingredient.

**Phase 6: Barcode Logging & PWA.**
Implemented: `/scan` (`BarcodeDetector` API, falling back to `@zxing/browser` for browsers without it - section 3F), `GET /api/barcode/[upc]` (own `products.barcode` first, then Open Food Facts), `POST /api/inventory` (the actual write path into `inventory_batches` this flow needed - previously there was none outside the FIFO stored procedure), and `public/manifest.json` + a hand-rolled `public/sw.js` (section 3J, cached app shell, `/api/*` always network-only). Verified against the live Open Food Facts API and live Supabase (found vs. not-found UPC lookups, a scanned batch correctly resolving from our own table on a second lookup rather than re-querying Open Food Facts, a manual price edit not clobbering a scanned barcode). The camera permission/scan UI itself needs manual verification in a real browser - not something a CLI agent can exercise.

**Phase 7: The Frontend UI.**
Implemented: a shared `NavBar` in the root layout, `/` redirecting to the dashboard, a client-side recipe search/filter on `/recipes`, per-store estimated subtotals on the shopping list, and a new `GET /api/recipes/[id]` so the recipe detail page shows the recipe itself (title, ingredients) instead of bare action buttons. The nav and dashboard have since grown into Home / Inventory / Meal Plan / Shopping Trip / Recipes / All Products plus a Scan quick-action and a mobile bottom dock, with `/` redirecting to `/home`; the "expires in Nd" use-soon text was removed along with expiry tracking. The "Ready to Cook" view itself was already built in Phase 5 and needed no new backend work here. Found a genuine build-breaking bug while wiring the nav bar into every page: `cacheComponents: true` blocked prerendering `/recipes/[id]` because `NavBar`'s `usePathname()` was read outside a `<Suspense>` boundary in the shared layout - the same class of issue as the Phase 4 `params`-via-`use()` fix, just surfacing through layout chrome instead of a page this time. Verified every route returns 200 (or a clean 404 for a nonexistent recipe ID) against the live dev server.

**Phase 8: Weekly Meal Planning & Shopping Trip.**
Add `meal_plans`/`meal_plan_recipes` migration. Build `extractFromText()` (free-text/dish-name ingredient extraction, same multi-provider LLM chain as section 3B, no structured/Readability fallback). Build `/api/meal-plans` (create/list plans, attach existing-or-new recipes) and `GET /api/meal-plans/[id]/shopping-list` (cross-recipe ingredient summing before the existing shortfall/matching/grouping logic from section 3I). Build the `/meal-plan` UI (create a dated weekly plan, add recipes by picking existing ones or typing free text). Build the `/shopping-trip` page (missing-items checklist from the active plan, groupable by dish or by store/aisle, with a per-row confirm-before-save form). The combined write is `POST /api/products/resolve` (products upsert + `price_history` append, plus an `inventory_batches` insert when a quantity/unit is given, per section 3L). Add "Meal Plan" and "Shopping Trip" to `NavBar`.

A first version of this phase also included barcode scan + shelf-tag photo capture on the shopping-trip page (`src/lib/vision/extractPriceAisle.ts` via Gemini vision, saved through `POST /api/shopping-trip/resolve`). Both were removed: Gemini vision is now used to read whole receipts (`src/lib/receipts/extractReceipt.ts`, the receipt tab on `/scan`), and the combined write lives on `POST /api/products/resolve`.
