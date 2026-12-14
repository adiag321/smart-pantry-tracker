export type Database = {
  public: {
    Tables: {
      products: {
        Row: {
          id: string;
          name: string;
          store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
          aisle: string | null;
          price: number | null;
          barcode: string | null;
          last_updated: string;
          category: string | null;
          canonical_ingredient: string | null;
          min_quantity: number | null;
          min_quantity_unit: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
          aisle?: string | null;
          price?: number | null;
          barcode?: string | null;
          last_updated?: string;
          category?: string | null;
          canonical_ingredient?: string | null;
          min_quantity?: number | null;
          min_quantity_unit?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["products"]["Insert"]>;
        Relationships: [];
      };
      price_history: {
        Row: {
          id: string;
          product_id: string;
          price: number;
          recorded_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          price: number;
          recorded_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["price_history"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "price_history_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_batches: {
        Row: {
          batch_id: string;
          product_id: string;
          quantity_remaining: number;
          unit: string;
          purchase_date: string;
        };
        Insert: {
          batch_id?: string;
          product_id: string;
          quantity_remaining: number;
          unit: string;
          purchase_date?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["inventory_batches"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "inventory_batches_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      recipes: {
        Row: {
          id: string;
          title: string;
          source_url: string | null;
          instructions: string;
          extraction_method:
            | "structured"
            | "readability"
            | "llm"
            | "groq"
            | "gemini"
            | "openrouter"
            | "nvidia"
            | null;
          is_favorite: boolean;
          tags: string[];
        };
        Insert: {
          id?: string;
          title: string;
          source_url?: string | null;
          instructions: string;
          extraction_method?:
            | "structured"
            | "readability"
            | "llm"
            | "groq"
            | "gemini"
            | "openrouter"
            | "nvidia"
            | null;
          is_favorite?: boolean;
          tags?: string[];
        };
        Update: Partial<Database["public"]["Tables"]["recipes"]["Insert"]>;
        Relationships: [];
      };
      recipe_ingredients: {
        Row: {
          id: string;
          recipe_id: string;
          standardized_name: string;
          required_quantity: number;
          unit: string;
        };
        Insert: {
          id?: string;
          recipe_id: string;
          standardized_name: string;
          required_quantity: number;
          unit: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["recipe_ingredients"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "recipe_ingredients_recipe_id_fkey";
            columns: ["recipe_id"];
            isOneToOne: false;
            referencedRelation: "recipes";
            referencedColumns: ["id"];
          },
        ];
      };
      meal_plans: {
        Row: {
          id: string;
          week_start_date: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          week_start_date: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["meal_plans"]["Insert"]>;
        Relationships: [];
      };
      meal_plan_recipes: {
        Row: {
          id: string;
          meal_plan_id: string;
          recipe_id: string;
          scale: number;
          added_to_list_at: string | null;
        };
        Insert: {
          id?: string;
          meal_plan_id: string;
          recipe_id: string;
          scale?: number;
          added_to_list_at?: string | null;
        };
        Update: Partial<
          Database["public"]["Tables"]["meal_plan_recipes"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "meal_plan_recipes_meal_plan_id_fkey";
            columns: ["meal_plan_id"];
            isOneToOne: false;
            referencedRelation: "meal_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meal_plan_recipes_recipe_id_fkey";
            columns: ["recipe_id"];
            isOneToOne: false;
            referencedRelation: "recipes";
            referencedColumns: ["id"];
          },
        ];
      };
      custom_categories: {
        Row: {
          name: string;
          created_at: string;
        };
        Insert: {
          name: string;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["custom_categories"]["Insert"]
        >;
        Relationships: [];
      };
      ingredient_aliases: {
        Row: {
          token: string;
          display_name: string | null;
          created_at: string;
        };
        Insert: {
          token: string;
          display_name?: string | null;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["ingredient_aliases"]["Insert"]
        >;
        Relationships: [];
      };
      cook_log: {
        Row: {
          id: string;
          recipe_id: string;
          cooked_at: string;
        };
        Insert: {
          id?: string;
          recipe_id: string;
          cooked_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cook_log"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "cook_log_recipe_id_fkey";
            columns: ["recipe_id"];
            isOneToOne: false;
            referencedRelation: "recipes";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_log: {
        Row: {
          id: string;
          product_id: string;
          quantity: number;
          unit: string;
          price: number | null;
          total: number | null;
          purchased_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          quantity: number;
          unit: string;
          price?: number | null;
          total?: number | null;
          purchased_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["purchase_log"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "purchase_log_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      receipt_item_aliases: {
        Row: {
          id: string;
          raw_text: string;
          store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
          product_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          raw_text: string;
          store: "Walmart" | "HEB" | "Costco" | "Trader Joe's";
          product_id: string;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["receipt_item_aliases"]["Insert"]
        >;
        Relationships: [
          {
            foreignKeyName: "receipt_item_aliases_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      deduct_inventory_fifo: {
        Args: { p_product_id: string; p_amount: number };
        Returns: void;
      };
      deduct_inventory_batches: {
        Args: { p_deductions: { batch_id: string; amount: number }[] };
        Returns: void;
      };
    };
  };
};
