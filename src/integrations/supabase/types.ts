export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      auction_audit_logs: {
        Row: {
          action: string
          actor_id: string
          created_at: string
          id: string
          new_data: Json | null
          player_id: string | null
          previous_data: Json | null
          room_id: string
        }
        Insert: {
          action: string
          actor_id: string
          created_at?: string
          id?: string
          new_data?: Json | null
          player_id?: string | null
          previous_data?: Json | null
          room_id: string
        }
        Update: {
          action?: string
          actor_id?: string
          created_at?: string
          id?: string
          new_data?: Json | null
          player_id?: string | null
          previous_data?: Json | null
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auction_audit_logs_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auction_audit_logs_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      bids: {
        Row: {
          amount: number
          created_at: string
          id: string
          player_id: string
          room_id: string
          team_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          player_id: string
          room_id: string
          team_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          player_id?: string
          room_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bids_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bids_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bids_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          allocated_at: string | null
          allocated_to_team_id: string | null
          base_price: number
          batting_hand: string | null
          bowling_arm: string | null
          bowling_type: string | null
          category: string | null
          created_at: string
          gender: string
          id: string
          image_url: string | null
          is_wicketkeeper: boolean | null
          marked_unsold_at: string | null
          name: string
          player_role: string | null
          room_id: string
          slot: number
          slot_id: string | null
          sold_price: number | null
          sold_to_team_id: string | null
          status: string
          updated_at: string
        }
        Insert: {
          allocated_at?: string | null
          allocated_to_team_id?: string | null
          base_price?: number
          batting_hand?: string | null
          bowling_arm?: string | null
          bowling_type?: string | null
          category?: string | null
          created_at?: string
          gender?: string
          id?: string
          image_url?: string | null
          is_wicketkeeper?: boolean | null
          marked_unsold_at?: string | null
          name: string
          player_role?: string | null
          room_id: string
          slot?: number
          slot_id?: string | null
          sold_price?: number | null
          sold_to_team_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          allocated_at?: string | null
          allocated_to_team_id?: string | null
          base_price?: number
          batting_hand?: string | null
          bowling_arm?: string | null
          bowling_type?: string | null
          category?: string | null
          created_at?: string
          gender?: string
          id?: string
          image_url?: string | null
          is_wicketkeeper?: boolean | null
          marked_unsold_at?: string | null
          name?: string
          player_role?: string | null
          room_id?: string
          slot?: number
          slot_id?: string | null
          sold_price?: number | null
          sold_to_team_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_allocated_to_team_id_fkey"
            columns: ["allocated_to_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "players_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "players_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "players_sold_to_team_id_fkey"
            columns: ["sold_to_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      rooms: {
        Row: {
          admin_id: string
          auction_mode: string
          bid_increment: number
          code: string
          created_at: string
          current_player_id: string | null
          id: string
          name: string
          status: string
          timer_duration: number
          timer_enabled: boolean
          timer_end_at: string | null
          updated_at: string
        }
        Insert: {
          admin_id: string
          auction_mode?: string
          bid_increment?: number
          code: string
          created_at?: string
          current_player_id?: string | null
          id?: string
          name: string
          status?: string
          timer_duration?: number
          timer_enabled?: boolean
          timer_end_at?: string | null
          updated_at?: string
        }
        Update: {
          admin_id?: string
          auction_mode?: string
          bid_increment?: number
          code?: string
          created_at?: string
          current_player_id?: string | null
          id?: string
          name?: string
          status?: string
          timer_duration?: number
          timer_enabled?: boolean
          timer_end_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_current_player_fk"
            columns: ["current_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      slots: {
        Row: {
          created_at: string
          id: string
          name: string
          room_id: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          room_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          room_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "slots_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          budget: number
          created_at: string
          id: string
          logo_emoji: string | null
          name: string
          remaining_budget: number
          room_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          budget?: number
          created_at?: string
          id?: string
          logo_emoji?: string | null
          name: string
          remaining_budget?: number
          room_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          budget?: number
          created_at?: string
          id?: string
          logo_emoji?: string | null
          name?: string
          remaining_budget?: number
          room_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_random_allocation: {
        Args: {
          p_allocations: Json
          p_room_id: string
        }
        Returns: number
      }
      claim_room_host: {
        Args: {
          p_room_code: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"]
      }
      edit_sold_player: {
        Args: {
          p_new_amount: number
          p_new_team_id: string
          p_player_id: string
          p_room_id: string
        }
        Returns: undefined
      }
      host_sell_player: {
        Args: {
          p_amount: number
          p_player_id: string
          p_room_id: string
          p_team_id: string
        }
        Returns: undefined
      }
      lookup_room_by_code: {
        Args: {
          p_room_code: string
        }
        Returns: Database["public"]["Tables"]["rooms"]["Row"][]
      }
      manual_sell_player: {
        Args: {
          p_amount: number
          p_player_id: string
          p_room_id: string
          p_team_id: string
        }
        Returns: undefined
      }
      mark_player_unsold: {
        Args: {
          p_player_id: string
          p_room_id: string
        }
        Returns: undefined
      }
      return_player_to_pool: {
        Args: {
          p_player_id: string
          p_room_id: string
        }
        Returns: undefined
      }
      update_random_allocation: {
        Args: {
          p_new_team_id?: string | null
          p_player_id: string
          p_room_id: string
        }
        Returns: undefined
      }
      update_all_team_budgets: {
        Args: {
          p_new_budget: number
          p_room_id: string
        }
        Returns: number
      }
      update_team_budget: {
        Args: {
          p_new_budget: number
          p_room_id: string
          p_team_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never
