// Fixed category list for the Products catalog, tailored to the cuisines
// actually being cooked (Indian, Thai, South Indian, pizza, burger,
// pasta) rather than a generic grocery-store taxonomy. Order here is the
// display order on the Products page.
export const PRODUCT_CATEGORIES = [
  "Spices & Masalas",
  "Dairy & Paneer",
  "Vegetables & Herbs",
  "Rice, Grains & Noodles",
  "Lentils & Legumes",
  "Meat & Seafood",
  "Sauces, Pastes & Condiments",
  "Oils & Vinegars",
  "Breads, Dough & Tortillas",
  "Baking & Pantry Staples",
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

// Smart auto-categorizer for Indian dishes, pizza, pasta, burger, Thai, etc.
export function suggestCategory(productName: string): ProductCategory {
  const name = productName.toLowerCase();

  // Spices & Masalas
  if (
    /masala|chili|chilli|pepper|turmeric|cumin|jeera|coriander|dhania|cardamom|elaichi|cinnamon|clove|garam|mustard seed|rai|fennel|saunf|fenugreek|methi|paprika|oregano|basil|rosemary|thyme|chili flakes|bay leaf|tej patta|curry powder|curry leaf|hing|asafoetida|nutmeg|saffron|zaffran/i.test(
      name,
    ) &&
    !/paste|sauce|dressing/i.test(name)
  ) {
    return "Spices & Masalas";
  }

  // Dairy & Paneer (covers mozzarella, parmesan, cheddar, burger cheese, paneer, cream, milk, yogurt, butter)
  if (
    /paneer|cheese|mozzarella|parmesan|cheddar|gouda|feta|ricotta|milk|yogurt|curd|dahi|butter|cream|heavy cream|sour cream|ghee|half and half/i.test(
      name,
    )
  ) {
    return "Dairy & Paneer";
  }

  // Rice, Grains & Noodles (covers pasta, spaghetti, noodles, basmati rice, burger macaroni, penne)
  if (
    /rice|basmati|jasmine rice|pasta|spaghetti|penne|fusilli|macaroni|fettuccine|linguine|noodle|ramen|vermicelli|sevai|couscous|quinoa|oats/i.test(
      name,
    )
  ) {
    return "Rice, Grains & Noodles";
  }

  // Lentils & Legumes (covers Indian dals, chickpeas, kidney beans, rajma, chana, toor, moong, urad)
  if (
    /dal|daal|dahl|lentil|chickpea|chana|garbanzo|rajma|kidney bean|black bean|pinto bean|edamame|soybean|moong|urad|toor|arhar|masoor/i.test(
      name,
    )
  ) {
    return "Lentils & Legumes";
  }

  // Vegetables & Herbs (covers pizza veggies, burger toppings, Thai curry veggies, Indian sabzi items)
  if (
    /onion|garlic|ginger|potato|aloo|tomato|mushroom|bell pepper|capsicum|jalapeno|chili pepper|broccoli|spinach|palak|carrot|cucumber|lettuce|cabbage|cilantro|coriander leaf|mint|pudina|lemongrass|thai basil|galangal|lime|lemon|avocado|zucchini|eggplant|baingan|corn|peas|matar|cauliflower|gobi/i.test(
      name,
    ) &&
    !/paste|powder|sauce/i.test(name)
  ) {
    return "Vegetables & Herbs";
  }

  // Meat & Seafood (burger patties, pepperoni, chicken, shrimp, fish)
  if (
    /chicken|beef|pork|mutton|lamb|goat|turkey|meat|patty|patties|bacon|pepperoni|sausage|salami|shrimp|prawn|fish|salmon|tuna/i.test(
      name,
    )
  ) {
    return "Meat & Seafood";
  }

  // Sauces, Pastes & Condiments (pizza sauce, pasta marinara, pesto, burger ketchup/mayo, thai curry paste, ginger-garlic paste)
  if (
    /sauce|paste|ketchup|mayo|mayonnaise|mustard|marinara|pesto|pizza sauce|sriracha|soy sauce|fish sauce|oyster sauce|curry paste|salsa|tahini|chutney|hummus|relish/i.test(
      name,
    )
  ) {
    return "Sauces, Pastes & Condiments";
  }

  // Oils & Vinegars
  if (
    /oil|olive oil|sesame oil|canola oil|vegetable oil|mustard oil|coconut oil|vinegar|balsamic|cider vinegar/i.test(
      name,
    )
  ) {
    return "Oils & Vinegars";
  }

  // Breads, Dough & Tortillas (burger buns, pizza dough/crust, naan, roti, pita, tortillas, bread)
  if (
    /bun|buns|burger bun|bread|pizza crust|pizza dough|dough|naan|roti|paratha|chapati|tortilla|pita|bagel|croissant|wrap/i.test(
      name,
    )
  ) {
    return "Breads, Dough & Tortillas";
  }

  // Baking & Pantry Staples
  if (
    /flour|maida|atta|besan|sugar|salt|baking powder|baking soda|yeast|cocoa|cornstarch|corn flour|vanilla|breadcrumbs|panko/i.test(
      name,
    )
  ) {
    return "Baking & Pantry Staples";
  }

  return "Baking & Pantry Staples";
}
