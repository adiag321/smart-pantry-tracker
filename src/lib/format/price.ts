// Produce is priced per pound at the store, unlike packaged goods where the
// price is a flat per-item cost - so the display needs to say "/lb" only for
// that category, everywhere a product/ingredient price is shown.
const PER_POUND_CATEGORY = "Fruits & Vegetables";

export function formatPrice(price: number, category?: string | null): string {
  const amount = `$${price.toFixed(2)}`;
  return category === PER_POUND_CATEGORY ? `${amount}/lb` : amount;
}
