// Standard Title Case utility for ingredients and products across Inventory,
// Products catalog, and Shopping Trip. Capitalizes the first letter of each
// word, including after hyphens, slashes, brackets, and commas.
export function toTitleCase(str: string): string {
  if (!str) return "";
  const clean = str.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-").trim();
  return clean
    .toLowerCase()
    .replace(/(^|[\s\-\/\(\[,])([a-z])/g, (_, sep, char) => sep + char.toUpperCase());
}

