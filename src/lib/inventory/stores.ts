// Stores a product can be bought at - matches the `products.store` check
// constraint in the database (see supabase/migrations/0013_add_stores.sql).
export const STORES = ["Walmart", "HEB", "Costco", "Trader Joe's"] as const;

export type StoreName = (typeof STORES)[number];

export function isStoreName(value: unknown): value is StoreName {
  return typeof value === "string" && (STORES as readonly string[]).includes(value);
}
