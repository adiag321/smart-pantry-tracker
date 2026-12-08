# Smart Pantry and Grocery Tracker

A personal, multi-device web app that tracks home grocery inventory with FIFO
batch logic, parses recipes from URLs, and generates aisle-sorted shopping
lists for local H-E-B and Walmart stores. Full scope, schema, and rationale
live in [`Product Requirements Document.md`](./Product%20Requirements%20Document.md).
Day-to-day progress is tracked in [`TASKS.md`](./TASKS.md).

## Stack

Next.js (App Router, TypeScript) · Supabase (Postgres) · Tailwind CSS ·
Vercel Cron (daily Supabase keep-alive) · `convert-units` for unit
conversion · `cheerio`/`@mozilla/readability`/`jsdom` + Groq/Gemini/OpenRouter/NVIDIA NIM
for recipe extraction (last two via the `openai` SDK with a custom `baseURL`,
both being OpenAI-compatible) · `@zxing/browser` as a `BarcodeDetector`
fallback · Open Food Facts for UPC lookups · a hand-rolled service worker
+ manifest for PWA installability.

Single-user app: there's no Supabase Auth / multi-tenant login, just one
shared password gated by `src/proxy.ts`.

Grocery price/aisle data is entered manually via `/catalog`, not scraped —
Walmart and H-E-B both actively block automated access (confirmed by
testing, see PRD section 5), and neither has a free public API. A Playwright
scraper pipeline was built and tried first; it's gone now.

## Getting started

```bash
pnpm install
cp .env.example .env.local   # fill in Supabase keys + a password, see below
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). You'll be redirected to
`/login` until `APP_SHARED_PASSWORD` is set and entered.

**Note:** `dev`/`build` run with `--webpack`, not Turbopack. The project
folder lives inside OneDrive, so `node_modules`/`.next` are symlinked out to
`~/Library/pnpm/projects/smart-pantry-tracker/` to avoid OneDrive syncing the
whole dependency tree — and Turbopack refuses to resolve packages through a
symlinked `node_modules` outside the workspace root. Details in
[`TASKS.md`](./TASKS.md#environment-notes).

## Environment variables

See [`.env.example`](./.env.example). You'll need:

- A Supabase project (Project Settings → API) for `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
- Any value of your choosing for `APP_SHARED_PASSWORD`.
- Any random string for `CRON_SECRET` (set the same value in Vercel's
  project env vars once deployed — it's how `/api/cron/keep-alive`
  authenticates Vercel Cron's requests).
- Optionally, any combination of `GROQ_API_KEY` / `GEMINI_API_KEY` /
  `OPENROUTER_API_KEY` / `NVIDIA_API_KEY` for the recipe-extraction LLM
  fallback (section below) — all free-tier, all optional, each tried only
  if its key is set.

**Gotcha:** Supabase free-tier projects auto-pause after ~7 days with no
activity. The daily Vercel Cron job hitting `/api/cron/keep-alive` exists
specifically to prevent this — see PRD section 5.

## Database migrations

SQL migrations live in [`supabase/migrations`](./supabase/migrations) and are
applied in filename order. Run them against your Supabase project via either:

- The Supabase SQL Editor (dashboard → SQL Editor → paste each file, in
  order), or
- The [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase db push`
  (requires `supabase link` first).

Current migrations:

| File | Adds |
|---|---|
| `0001_init_schema.sql` | `products`, `price_history`, `inventory_batches`, `recipes`, `recipe_ingredients` |
| `0002_fifo_deduct.sql` | `deduct_inventory_fifo()` — atomic oldest-batch-first deduction |
| `0003_products_unique_constraint.sql` | Unique `(name, store)` constraint on `products`, needed by the manual-entry upsert |
| `0004_meal_plans.sql` | `meal_plans`, `meal_plan_recipes` |
| `0005_recipe_llm_provider.sql` | Widens `recipes.extraction_method` to record the provider (`groq`/`gemini`/`openrouter`/`nvidia`), keeping `llm` for older rows |
| `0006_product_categories.sql` | `products.category`, fixed to a 10-value cuisine-oriented list |
| `0007_flexible_categories.sql` | Drops that check constraint so categories can be user-defined |
| `0008_custom_categories.sql` | `custom_categories` table — user categories, server-side so they sync across devices |
| `0009_ingredient_aliases_and_canonical_matching.sql` | `ingredient_aliases` (seeded `oil`/`yogurt`/`milk`/`onion`) and `products.canonical_ingredient` |
| `0010_deduct_inventory_batches.sql` | `deduct_inventory_batches(jsonb)` — per-batch, unit-aware replacement for `deduct_inventory_fifo()` |
| `0011_unique_constraints.sql` | De-dupes existing rows, then adds one-plan-per-week, one-row-per-(plan, recipe), and a partial unique index on `recipes.source_url` |
| `0012_feature_additions.sql` | `recipes.is_favorite`/`tags`, `meal_plan_recipes.scale`, `products.min_quantity`/`min_quantity_unit`, `cook_log`, `purchase_log`, `push_subscriptions` |
| `0013_add_stores.sql` | Widens `products.store` to Walmart / HEB / Costco / Trader Joe's |
| `0014_receipt_item_aliases.sql` | `receipt_item_aliases` — learned `(raw_text, store)` → product mappings |
| `0015_remove_expiry_and_push.sql` | Drops `inventory_batches.expiry_date` and `push_subscriptions` — expiry tracking and push notifications removed |
| `0016_meal_plan_recipe_added_to_list.sql` | `meal_plan_recipes.added_to_list_at` — "Not added" / "Added" status for each planned dish |

## Manual price entry & keep-alive (Phase 2)

`/catalog` is the product catalog, with click-to-edit price and aisle fields
per item — the free/legal alternative to scraping (PRD section 5). Saving
calls `POST /api/products/resolve`, which upserts into `products` and
appends to `price_history`; the same route logs a purchase into
`inventory_batches` when a quantity and unit are supplied. `GET
/api/products` itself is read-only.

`/api/cron/keep-alive`, wired up in `vercel.json` as a daily Vercel Cron
job, does a trivial Supabase read so the free-tier project doesn't
auto-pause. It's exempted from the `/src/proxy.ts` password gate (cron
requests carry no login cookie) and instead checks a `CRON_SECRET` bearer
token.

## Recipe ingestion (Phase 3)

Adding a recipe happens on `/meal-plan`; the `/recipes` page itself is
browse-only. `POST /api/meal-plans/[id]/recipes` accepts an existing
`recipeId`, a `url`, or a free-text `dishText` (the last goes through
`extractFromText()`, covered in Phase 8). The URL path — also reachable
directly as `POST /api/recipes` — runs through `ingestRecipeFromUrl()`, which:

1. Checks `recipes` by `source_url` first — an exact match is returned
   immediately (`cached: true`), no re-fetch.
2. Otherwise fetches the page and tries, in order:
   - **Structured extraction** (`src/lib/recipes/extractStructured.ts`) —
     parses schema.org `Recipe` JSON-LD via `cheerio`. No API cost, no rate
     limit, succeeds on most recipe sites.
   - **LLM fallback** (`extractLLM.ts`) — tries Groq, then Gemini, then
     OpenRouter, then NVIDIA NIM, skipping any provider without an API key
     configured. All four confirmed working against real keys. NVIDIA NIM
     has a quirk worth knowing: it grants invocation access per-model, not
     account-wide — a key only works for whichever model's page on
     build.nvidia.com you clicked "Get API Key" from (ours is scoped to
     `openai/gpt-oss-20b`; other models 404 with "Function not found for
     account" even though they're in the same account's model listing).
   - **Readability fallback** (`extractReadability.ts`) — `@mozilla/readability`
     + `jsdom` for clean article text, splitting on "Ingredients"/"Instructions"
     headings when present.
3. Saves the result to `recipes`/`recipe_ingredients`, recording which
   engine succeeded in `extraction_method`.

All three extraction paths, and all four LLM providers, are verified working
against real requests (see [`TASKS.md`](./TASKS.md)).

## Unit conversion, FIFO deduction & shopping list (Phase 4)

`src/lib/units/convert.ts` converts between recipe units and pantry storage
units (e.g. "2 cups" → the ounces a batch is tracked in), on top of
`convert-units` plus a small custom table for units it doesn't know (bare
counts, a butter "stick", and non-convertible grocery units like "clove"
that only combine with themselves).

`src/lib/inventory/matchProducts.ts` resolves a recipe ingredient's
free-text name ("butter, softened") to matching `products` rows ("Unsalted
Butter") via case-insensitive **whole-word** regex matching — not plain
substring, which live testing caught matching "salt" against "Unsalted
Butter" and silently deducting the wrong product.

- **`POST /api/recipes/[id]/cook`** — records that the dish was cooked
  (`cook_log`, for the Recently Cooked / Cooked This Week views). It does
  **not** deduct inventory: stock only changes through explicit inventory
  edits (Inventory, Scan, receipts). This originally deducted each
  ingredient FIFO via `deduct_inventory_fifo()` / `deduct_inventory_batches()`;
  that was removed so a Cook tap can't silently drain the pantry. Both
  Postgres functions still exist, unused.
- **`GET /api/recipes/[id]/shopping-list`** — sums available inventory per
  ingredient (converted to its required unit), computes the shortfall,
  picks the cheapest matching product per shortfall item, and groups the
  result by store/aisle.
- **`/recipes/[id]`** — minimal UI with "Cook this recipe" and "Shopping
  list" buttons.

Verified end-to-end against live Supabase data (not just unit-tested): a
two-batch product correctly drained the older batch first, a shopping list
correctly omitted an ingredient that was already fully stocked, and a
failed/insufficient deduction left inventory completely unchanged,
confirming the stored procedure's atomicity under a real failure.

## Pantry intelligence (Phase 5)

`/pantry` lists everything currently in stock: `GET /api/pantry` returns
every `inventory_batches` row with `quantity_remaining > 0` joined to its
product, and the page groups those into one card per product name, grouped
by category (drag-and-drop to recategorize). `purchase_date` is the only
date on a batch, and it is what drives FIFO deduction order.

The reverse-match view reuses the same matching/conversion logic the cook and
shopping-list routes use: `src/lib/recipes/readyToCook.ts` sums available
quantity per ingredient across every stored recipe; a recipe with every
ingredient covered is "ready," one missing 1-2 ingredients is "almost
there." `GET /api/recipes/ready-to-cook`, surfaced on `/home`. Plain
water (`src/lib/inventory/alwaysAvailable.ts`) is always treated as
available, so it never counts as missing or appears on a shopping list.

Ready-to-cook and both shopping-list routes resolve ingredients against a
per-request in-memory snapshot (`src/lib/inventory/pantrySnapshot.ts`:
products, in-stock batches and aliases loaded in 3 queries) rather than
~3 queries per ingredient; same matching rules as `matchProducts()`.

Expiry tracking ("use soon" flags, `expiry_date`) and per-product price
sparklines were built in this phase and have since been removed — see
migration `0015_remove_expiry_and_push.sql`.

Verified against live data: a 6-ingredient recipe correctly landed in
"almost there" with exactly the one genuinely-unmatched ingredient listed
once 5 of 6 were stocked, then moved to "ready to cook" once the 6th was
added.

## Barcode logging & PWA (Phase 6)

`/scan` is the fast path into inventory (`POST /api/inventory`, one of two
write paths into `inventory_batches` alongside `POST /api/products/resolve`):

- Tries the native `BarcodeDetector` API first, falls back to
  `@zxing/browser` decoding the same camera video element for
  Safari/iOS/Firefox, which don't implement `BarcodeDetector`.
- `GET /api/barcode/[upc]` checks our own `products.barcode` first (reuses
  known store/price/aisle), then falls back to Open Food Facts (free, no
  API key) for a bare product name; 404s to manual entry with the UPC
  pre-filled if neither has it.
- `public/manifest.json` + a hand-rolled `public/sw.js` make the app
  installable and give it a cached app shell for offline launch -
  `/api/*` is always network-only since the app is nothing but live
  Supabase data. `src/proxy.ts` exempts `/manifest.json`, `/sw.js`, and
  `/icon*` from the password gate so the browser can fetch them
  unauthenticated.

Verified against live services: looked up a real UPC against Open Food
Facts, logged a batch from it, then confirmed a second lookup of the same
UPC resolved from our own `products` table instead of hitting Open Food
Facts again - and that a later manual price edit didn't null out the
scanned barcode. The camera permission/scan flow itself still needs manual
verification in a real browser - that can't be exercised headlessly.

## Frontend (Phase 7)

A shared `NavBar` (Home / Inventory / Meal Plan / Shopping Trip / Recipes /
All Products, plus a Scan quick-action and a mobile bottom dock) sits in the
root layout; `/` redirects to `/home`, which is the de facto landing screen.
`/recipes` has a client-side search box filtering by title or ingredient,
`/recipes/[id]` shows the recipe's own title/ingredients above the
Cook/Shopping-list buttons (via `GET /api/recipes/[id]`), and the shopping
list shows an estimated per-store subtotal.

**Gotcha found building this:** `cacheComponents: true` refuses to
prerender a dynamic route if a client hook's value (here, `NavBar`'s
`usePathname()`) is read outside a `<Suspense>` boundary anywhere in the
render tree — including shared layout chrome, not just the page itself.
Broke `pnpm build` on `/recipes/[id]` until `<NavBar />` was wrapped in
`<Suspense>` in `layout.tsx`. Same root cause as the Phase 4 `params`-via-`use()`
fix, just a different component tripping it this time.

## Project structure

```
src/
  app/
    home/                        Landing dashboard: cook-now matches, counts, spend
    pantry/                      In-stock list, grouped by category
    catalog/                     Product catalog: prices, aisles, categories, budget
    meal-plan/                   Weekly plans: add recipes by URL / dish / saved
    shopping-trip/               Plan shopping list, by dish or by store aisle
    recipes/                     Searchable saved-recipe list + recently cooked
    recipes/[id]/                Recipe detail, Cook / shopping list
    scan/                        Barcode scanner + receipt scanner (tabbed)
    aliases/                     CRUD for ingredient_aliases
    api/products/                GET the catalog (deduped, tagged with in-stock)
    api/products/resolve/        Upsert product + price_history (+ optional purchase)
    api/products/[id]/           PATCH price/aisle/category, DELETE product
    api/recipes/                  List recipes, ingest a recipe URL
    api/recipes/[id]/             Single recipe (title/ingredients)
    api/recipes/[id]/cook/        Mark as cooked (cook_log only, no deduction)
    api/recipes/[id]/shopping-list/  Single-recipe shortfall, grouped by store
    api/recipes/[id]/substitute-base/  Swap a from-scratch base for a ready-made one
    api/recipes/ready-to-cook/     Reverse-match: ready / almost-there recipes
    api/recipes/recently-cooked/   cook_log reads for the recently-cooked views
    api/meal-plans/               Create/list weekly plans, attach or scale recipes
    api/meal-plans/[id]/shopping-list/  Cross-recipe shortfall, grouped by dish
    api/receipts/scan/            Gemini vision read + match; writes nothing
    api/receipts/commit/          Apply the reviewed receipt lines
    api/receipt-item-aliases/     Learned receipt-line -> product mappings
    api/ingredient-aliases/       Alias CRUD for canonical ingredient folding
    api/categories/               Custom category list / create / delete
    api/budget/summary/           Spend from purchase_log (7d / 30d / recent)
    api/inventory/                Log a purchase (stock in)
    api/inventory/[productId]/    Clear a product's stock, keep the catalog row
    api/barcode/[upc]/            UPC lookup: own products first, else Open Food Facts
    api/pantry/                   Every in-stock batch, joined to its product
    api/cron/keep-alive/          Daily Supabase keep-alive (Vercel Cron)
  components/
    NavBar.tsx      Shared nav + mobile dock, hidden on /login
    RecipeModal.tsx        Recipe detail modal with Cook
    ReceiptScanner.tsx     Receipt photo -> matched review table -> commit
    Select.tsx             Native select with a consistent chevron
    QuickEditPopover.tsx   Click-to-edit price/aisle chip
    CategoryMovePopover.tsx  Keyboard-accessible recategorize menu
    Toast.tsx, LoadingMessages.tsx, ThemeToggle.tsx, TrashIcon.tsx
  lib/
    supabase/       Server-only Supabase client (admin.ts, service-role key)
    recipes/        Extraction + ingestion: extractStructured, extractLLM,
                    extractReadability, extractFromText, ingestFromUrl,
                    parseIngredientLine, substituteReadyMadeBase, readyToCook
    receipts/       extractReceipt.ts (Gemini vision), matchReceiptItems.ts
    units/          convert.ts - recipe unit <-> pantry storage unit conversion
    inventory/      matchProducts, findMatchingProduct, mergeDuplicateProducts,
                    canonicalBackfill, ingredientAliases, availability,
                    productCategories, stores - ingredient-to-product resolution
                    shared by the cook, shopping-list and ready-to-cook routes
    format/         ingredientName.ts, price.ts, titleCase.ts
    barcode/        lookupUpc.ts - Open Food Facts UPC lookup
  types/          Hand-maintained Database type for Supabase queries
  proxy.ts        Shared-password auth gate (Next.js 16 "proxy" convention,
                  formerly "middleware"); exempts /api/login, /api/cron,
                  /manifest.json, /sw.js, /icon*
supabase/
  migrations/     SQL migrations, applied in order
public/
  manifest.json   PWA manifest (installable app)
  sw.js           Service worker - cached app shell, network-only /api/*
vercel.json       Daily cron schedule for /api/cron/keep-alive
```

## Scripts

```bash
pnpm dev     # start the dev server
pnpm build   # production build
pnpm lint    # eslint
```

## Status

All 8 phases complete and verified end-to-end against live Supabase data
(and, for Phase 6, live external services): scaffold + auth, manual price
entry + keep-alive, recipe ingestion (all three extraction paths, all four
LLM providers), unit conversion/FIFO deduction/shopping list, ready-to-cook
reverse matching, barcode logging + PWA installability, a navigable
frontend, and weekly meal planning with the shopping trip.

Since then the app has also grown receipt scanning (Gemini vision, with a
review-before-commit table and learned per-store line aliases), budget
summary from `purchase_log`, server-side custom categories, and canonical
ingredient aliasing. Expiry tracking and push notifications were built and
then removed — there are no "use soon" alerts and no `expiry_date` column.

The one thing not verifiable from the CLI is the actual camera
permission/scan flow - that needs a real browser on a real device. Nothing
is deployed to Vercel yet — everything so far only runs locally; that's the
only thing left. See [`TASKS.md`](./TASKS.md) for the full phase-by-phase
breakdown.
