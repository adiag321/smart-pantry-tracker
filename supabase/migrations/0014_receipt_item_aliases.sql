-- Learned mapping from a raw receipt-OCR line (e.g. "GV WHOLE MILK" on a
-- Walmart receipt) to the product it actually refers to. Store-scoped
-- because the same abbreviation means different things - or nothing - on a
-- different store's receipt, unlike ingredient_aliases (migration 0009)
-- which folds clean recipe-ingredient tokens and is intentionally global.
-- Receipt text is messy and exact (OCR'd, not hand-picked), so this is a
-- direct string lookup rather than ingredient_aliases' whole-word regex
-- matching - once a line is confirmed once on the scan review screen, the
-- same text on a future receipt from the same store resolves instantly
-- with no AI call.
create table receipt_item_aliases (
  id uuid primary key default gen_random_uuid(),
  raw_text text not null,
  store text not null,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (raw_text, store)
);
