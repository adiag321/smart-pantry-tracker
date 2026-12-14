-- User-defined catalog/inventory categories, stored server-side so they
-- sync across devices (previously kept in localStorage, which meant a
-- category created on one device didn't appear as a selectable/droppable
-- option on another - inconsistent with the rest of this being a single
-- shared Supabase backend). Name-only; a category "exists" once it's in
-- this table, independent of whether any product currently uses it.
create table custom_categories (
  name text primary key,
  created_at timestamptz not null default now()
);
