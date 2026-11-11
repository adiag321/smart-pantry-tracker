export type Database = {
  public: {
    Tables: {
      products: {
        Row: {
          id: string;
          name: string;
          store: "Walmart" | "HEB";
          aisle: string | null;
          price: number | null;
          barcode: string | null;
          last_updated: string;
          category: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          store: "Walmart" | "HEB";
          aisle?: string | null;
          price?: number | null;
          barcode?: string | null;
          last_updated?: string;
          category?: string | null;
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
          expiry_date: string | null;
        };
        Insert: {
          batch_id?: string;
          product_id: string;
          quantity_remaining: number;
          unit: string;
          purchase_date?: string;
          expiry_date?: string | null;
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
        };
        Insert: {
          id?: string;
          meal_plan_id: string;
          recipe_id: string;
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
    };
    Views: Record<string, never>;
    Functions: {
      deduct_inventory_fifo: {
        Args: { p_product_id: string; p_amount: number };
        Returns: void;
      };
    };
  };
};
