-- Drop the hardcoded check constraint on products.category
-- so users can freely create custom categories in the Inventory / Catalog UI.
alter table products
  drop constraint if exists products_category_check;

