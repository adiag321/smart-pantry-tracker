-- Product catalog categories (PRD section 3A), tailored to the cuisines
-- actually cooked (Indian/Thai/South Indian/pizza/burger/pasta) rather
-- than a generic grocery taxonomy. Nullable - existing rows and anything
-- added without picking a category stay uncategorized rather than being
-- forced into a guess.
alter table products
  add column category text check (
    category in (
      'Spices & Masalas',
      'Dairy & Paneer',
      'Rice, Grains & Noodles',
      'Lentils & Legumes',
      'Vegetables & Herbs',
      'Meat & Seafood',
      'Sauces, Pastes & Condiments',
      'Oils & Vinegars',
      'Breads, Dough & Tortillas',
      'Baking & Pantry Staples'
    )
  );
