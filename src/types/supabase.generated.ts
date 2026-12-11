export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accommodations: {
        Row: {
          address: string
          amount_brl: number | null
          chain: string | null
          check_in: string
          check_in_time: string | null
          check_out: string
          check_out_time: string | null
          city: string
          confirmation_code: string | null
          created_at: string
          currency: string
          distance_to_airport_km: number | null
          file_url: string | null
          fx_rate_used: number | null
          geocoded_at: string | null
          guest_ids: string[]
          id: string
          is_breakfast_included: boolean
          lat: number | null
          linked_decision_id: string | null
          lng: number | null
          name: string
          notes: string | null
          parking_fee_per_night: number | null
          payment_method: string | null
          place_id: string | null
          price_total: number
          purchase_date: string | null
          replacement_reason: string | null
          resort_fee_per_night: number | null
          room_type: string | null
          status: string
          trip_id: string
        }
        Insert: {
          address: string
          amount_brl?: number | null
          chain?: string | null
          check_in: string
          check_in_time?: string | null
          check_out: string
          check_out_time?: string | null
          city: string
          confirmation_code?: string | null
          created_at?: string
          currency?: string
          distance_to_airport_km?: number | null
          file_url?: string | null
          fx_rate_used?: number | null
          geocoded_at?: string | null
          guest_ids?: string[]
          id?: string
          is_breakfast_included?: boolean
          lat?: number | null
          linked_decision_id?: string | null
          lng?: number | null
          name: string
          notes?: string | null
          parking_fee_per_night?: number | null
          payment_method?: string | null
          place_id?: string | null
          price_total?: number
          purchase_date?: string | null
          replacement_reason?: string | null
          resort_fee_per_night?: number | null
          room_type?: string | null
          status?: string
          trip_id: string
        }
        Update: {
          address?: string
          amount_brl?: number | null
          chain?: string | null
          check_in?: string
          check_in_time?: string | null
          check_out?: string
          check_out_time?: string | null
          city?: string
          confirmation_code?: string | null
          created_at?: string
          currency?: string
          distance_to_airport_km?: number | null
          file_url?: string | null
          fx_rate_used?: number | null
          geocoded_at?: string | null
          guest_ids?: string[]
          id?: string
          is_breakfast_included?: boolean
          lat?: number | null
          linked_decision_id?: string | null
          lng?: number | null
          name?: string
          notes?: string | null
          parking_fee_per_night?: number | null
          payment_method?: string | null
          place_id?: string | null
          price_total?: number
          purchase_date?: string | null
          replacement_reason?: string | null
          resort_fee_per_night?: number | null
          room_type?: string | null
          status?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "accommodations_linked_decision_id_fkey"
            columns: ["linked_decision_id"]
            isOneToOne: false
            referencedRelation: "decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accommodations_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_reminders: {
        Row: {
          id: string
          itinerary_item_id: string
          kind: string
          lead_minutes: number
          participant_id: string | null
          scheduled_for: string
          sent_at: string
          tenant_id: string
          trip_id: string
        }
        Insert: {
          id?: string
          itinerary_item_id: string
          kind?: string
          lead_minutes: number
          participant_id?: string | null
          scheduled_for: string
          sent_at?: string
          tenant_id: string
          trip_id: string
        }
        Update: {
          id?: string
          itinerary_item_id?: string
          kind?: string
          lead_minutes?: number
          participant_id?: string | null
          scheduled_for?: string
          sent_at?: string
          tenant_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_reminders_itinerary_item_id_fkey"
            columns: ["itinerary_item_id"]
            isOneToOne: false
            referencedRelation: "itinerary_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_reminders_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_reminders_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_reminders_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_provider_configs: {
        Row: {
          created_at: string
          daily_token_limit: number
          id: string
          is_active: boolean
          is_default: boolean
          model_name: string
          monthly_budget_usd: number
          provider: string
          temperature: number
          tenant_id: string
        }
        Insert: {
          created_at?: string
          daily_token_limit?: number
          id?: string
          is_active?: boolean
          is_default?: boolean
          model_name: string
          monthly_budget_usd?: number
          provider: string
          temperature?: number
          tenant_id: string
        }
        Update: {
          created_at?: string
          daily_token_limit?: number
          id?: string
          is_active?: boolean
          is_default?: boolean
          model_name?: string
          monthly_budget_usd?: number
          provider?: string
          temperature?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_provider_configs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_quota_reservations: {
        Row: {
          created_at: string
          id: string
          tenant_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          tenant_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_quota_reservations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_logs: {
        Row: {
          estimated_cost_usd: number
          function_name: string
          id: string
          latency_ms: number | null
          model: string
          provider: string
          tenant_id: string
          timestamp: string
          tokens_input: number
          tokens_output: number
          tool_rounds: number | null
          tools_called: string | null
          user_name: string
        }
        Insert: {
          estimated_cost_usd?: number
          function_name: string
          id?: string
          latency_ms?: number | null
          model: string
          provider: string
          tenant_id: string
          timestamp?: string
          tokens_input?: number
          tokens_output?: number
          tool_rounds?: number | null
          tools_called?: string | null
          user_name: string
        }
        Update: {
          estimated_cost_usd?: number
          function_name?: string
          id?: string
          latency_ms?: number | null
          model?: string
          provider?: string
          tenant_id?: string
          timestamp?: string
          tokens_input?: number
          tokens_output?: number
          tool_rounds?: number | null
          tools_called?: string | null
          user_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_logs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_finding_resolutions: {
        Row: {
          finding_id: string
          resolved_at: string
          resolved_by_id: string | null
          trip_id: string
        }
        Insert: {
          finding_id: string
          resolved_at?: string
          resolved_by_id?: string | null
          trip_id: string
        }
        Update: {
          finding_id?: string
          resolved_at?: string
          resolved_by_id?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_finding_resolutions_resolved_by_id_fkey"
            columns: ["resolved_by_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_finding_resolutions_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      decisions: {
        Row: {
          alternatives_considered: string[]
          chosen_decision: string
          created_at: string
          date: string
          decided_by_id: string | null
          financial_impact_usd: number | null
          id: string
          is_active: boolean
          reason: string
          topic: string
          trip_id: string
        }
        Insert: {
          alternatives_considered?: string[]
          chosen_decision: string
          created_at?: string
          date?: string
          decided_by_id?: string | null
          financial_impact_usd?: number | null
          id?: string
          is_active?: boolean
          reason: string
          topic: string
          trip_id: string
        }
        Update: {
          alternatives_considered?: string[]
          chosen_decision?: string
          created_at?: string
          date?: string
          decided_by_id?: string | null
          financial_impact_usd?: number | null
          id?: string
          is_active?: boolean
          reason?: string
          topic?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "decisions_decided_by_id_fkey"
            columns: ["decided_by_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "decisions_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          category: string
          file_size: string | null
          file_url: string
          id: string
          linked_entity_id: string | null
          linked_entity_type: string | null
          notes: string | null
          title: string
          trip_id: string
          uploaded_at: string
        }
        Insert: {
          category: string
          file_size?: string | null
          file_url: string
          id?: string
          linked_entity_id?: string | null
          linked_entity_type?: string | null
          notes?: string | null
          title: string
          trip_id: string
          uploaded_at?: string
        }
        Update: {
          category?: string
          file_size?: string | null
          file_url?: string
          id?: string
          linked_entity_id?: string | null
          linked_entity_type?: string | null
          notes?: string | null
          title?: string
          trip_id?: string
          uploaded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      exchange_rates: {
        Row: {
          date: string
          fetched_at: string
          pair: string
          rate: number
          source: string
        }
        Insert: {
          date: string
          fetched_at?: string
          pair?: string
          rate: number
          source?: string
        }
        Update: {
          date?: string
          fetched_at?: string
          pair?: string
          rate?: number
          source?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          amount_brl: number
          amount_usd: number
          beneficiary_ids: string[]
          category: string
          created_at: string
          currency: string
          date: string
          description: string
          exchange_rate: number
          gift_card_id: string | null
          id: string
          paid_by_id: string
          payment_method_id: string | null
          status: string
          trip_id: string
        }
        Insert: {
          amount: number
          amount_brl: number
          amount_usd: number
          beneficiary_ids?: string[]
          category: string
          created_at?: string
          currency?: string
          date?: string
          description: string
          exchange_rate: number
          gift_card_id?: string | null
          id?: string
          paid_by_id: string
          payment_method_id?: string | null
          status?: string
          trip_id: string
        }
        Update: {
          amount?: number
          amount_brl?: number
          amount_usd?: number
          beneficiary_ids?: string[]
          category?: string
          created_at?: string
          currency?: string
          date?: string
          description?: string
          exchange_rate?: number
          gift_card_id?: string | null
          id?: string
          paid_by_id?: string
          payment_method_id?: string | null
          status?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_gift_card_id_fkey"
            columns: ["gift_card_id"]
            isOneToOne: false
            referencedRelation: "gift_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_paid_by_id_fkey"
            columns: ["paid_by_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      external_conditions: {
        Row: {
          cache_key: string
          expires_at: string
          fetched_at: string
          id: string
          payload: Json
          scope: string
          source: string
        }
        Insert: {
          cache_key: string
          expires_at: string
          fetched_at?: string
          id?: string
          payload: Json
          scope: string
          source: string
        }
        Update: {
          cache_key?: string
          expires_at?: string
          fetched_at?: string
          id?: string
          payload?: Json
          scope?: string
          source?: string
        }
        Relationships: []
      }
      flights: {
        Row: {
          airline: string
          arrival_time: string
          booking_code: string
          class_type: string
          created_at: string
          currency: string
          departure_time: string
          destination_airport: string
          file_url: string | null
          flight_number: string
          id: string
          loyalty_program: string | null
          notes: string | null
          origin_airport: string
          passenger_ids: string[]
          price_cash: number | null
          price_points: number | null
          seats: Json | null
          status: string
          taxes_amount: number | null
          terminal: string | null
          trip_id: string
        }
        Insert: {
          airline: string
          arrival_time: string
          booking_code: string
          class_type?: string
          created_at?: string
          currency?: string
          departure_time: string
          destination_airport: string
          file_url?: string | null
          flight_number: string
          id?: string
          loyalty_program?: string | null
          notes?: string | null
          origin_airport: string
          passenger_ids?: string[]
          price_cash?: number | null
          price_points?: number | null
          seats?: Json | null
          status?: string
          taxes_amount?: number | null
          terminal?: string | null
          trip_id: string
        }
        Update: {
          airline?: string
          arrival_time?: string
          booking_code?: string
          class_type?: string
          created_at?: string
          currency?: string
          departure_time?: string
          destination_airport?: string
          file_url?: string | null
          flight_number?: string
          id?: string
          loyalty_program?: string | null
          notes?: string | null
          origin_airport?: string
          passenger_ids?: string[]
          price_cash?: number | null
          price_points?: number | null
          seats?: Json | null
          status?: string
          taxes_amount?: number | null
          terminal?: string | null
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flights_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_cards: {
        Row: {
          beneficiary_id: string | null
          card_code_masked: string
          cashback_amount: number | null
          cashback_pct: number
          created_at: string
          currency: string
          current_balance: number
          effective_savings: number | null
          effective_savings_pct: number | null
          expiry_date: string | null
          id: string
          net_cost: number | null
          nominal_value: number
          notes: string | null
          paid_amount: number
          purchase_date: string
          purchased_by_id: string | null
          status: string
          store_brand: string
          trip_id: string
        }
        Insert: {
          beneficiary_id?: string | null
          card_code_masked: string
          cashback_amount?: number | null
          cashback_pct?: number
          created_at?: string
          currency?: string
          current_balance?: number
          effective_savings?: number | null
          effective_savings_pct?: number | null
          expiry_date?: string | null
          id?: string
          net_cost?: number | null
          nominal_value: number
          notes?: string | null
          paid_amount: number
          purchase_date?: string
          purchased_by_id?: string | null
          status?: string
          store_brand: string
          trip_id: string
        }
        Update: {
          beneficiary_id?: string | null
          card_code_masked?: string
          cashback_amount?: number | null
          cashback_pct?: number
          created_at?: string
          currency?: string
          current_balance?: number
          effective_savings?: number | null
          effective_savings_pct?: number | null
          expiry_date?: string | null
          id?: string
          net_cost?: number | null
          nominal_value?: number
          notes?: string | null
          paid_amount?: number
          purchase_date?: string
          purchased_by_id?: string | null
          status?: string
          store_brand?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gift_cards_beneficiary_id_fkey"
            columns: ["beneficiary_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_cards_purchased_by_id_fkey"
            columns: ["purchased_by_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_cards_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_item_outcomes: {
        Row: {
          asked_at: string
          id: string
          itinerary_item_id: string
          note: string | null
          resolved_at: string | null
          resolved_by_participant_id: string | null
          status: string
          tenant_id: string
          trip_id: string
        }
        Insert: {
          asked_at?: string
          id?: string
          itinerary_item_id: string
          note?: string | null
          resolved_at?: string | null
          resolved_by_participant_id?: string | null
          status: string
          tenant_id: string
          trip_id: string
        }
        Update: {
          asked_at?: string
          id?: string
          itinerary_item_id?: string
          note?: string | null
          resolved_at?: string | null
          resolved_by_participant_id?: string | null
          status?: string
          tenant_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_item_outcomes_itinerary_item_id_fkey"
            columns: ["itinerary_item_id"]
            isOneToOne: true
            referencedRelation: "itinerary_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itinerary_item_outcomes_resolved_by_participant_id_fkey"
            columns: ["resolved_by_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itinerary_item_outcomes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itinerary_item_outcomes_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_items: {
        Row: {
          area: string | null
          base_order: number | null
          category: string
          child_friendly: boolean
          child_switch: boolean
          city: string
          counts_toward_completion: boolean | null
          created_at: string
          currency: string | null
          date: string
          description: string | null
          early_closure_risk: boolean
          estimated_cost: number | null
          external_entity_id: string | null
          geocoded_at: string | null
          id: string
          item_type: string | null
          last_showtime_of_day: boolean
          lat: number | null
          lightning_lane: string | null
          lightning_lane_priority_rank: number | null
          lng: number | null
          location: string | null
          min_age_years: number | null
          min_height_cm: number | null
          notes: string | null
          operational_status: string | null
          park: string | null
          participant_ids: string[]
          participant_status: Json
          payment_method_id: string | null
          place_id: string | null
          plan_b: string | null
          priority_tier: string | null
          recommended_arrival_min_before: number | null
          recommended_window: string | null
          reminder_minutes_before: number | null
          show_block_end: string | null
          show_block_start: string | null
          single_rider: boolean
          status: string
          time_end: string | null
          time_is_estimated: boolean
          time_start: string
          title: string
          trip_id: string
        }
        Insert: {
          area?: string | null
          base_order?: number | null
          category: string
          child_friendly?: boolean
          child_switch?: boolean
          city: string
          counts_toward_completion?: boolean | null
          created_at?: string
          currency?: string | null
          date: string
          description?: string | null
          early_closure_risk?: boolean
          estimated_cost?: number | null
          external_entity_id?: string | null
          geocoded_at?: string | null
          id?: string
          item_type?: string | null
          last_showtime_of_day?: boolean
          lat?: number | null
          lightning_lane?: string | null
          lightning_lane_priority_rank?: number | null
          lng?: number | null
          location?: string | null
          min_age_years?: number | null
          min_height_cm?: number | null
          notes?: string | null
          operational_status?: string | null
          park?: string | null
          participant_ids?: string[]
          participant_status?: Json
          payment_method_id?: string | null
          place_id?: string | null
          plan_b?: string | null
          priority_tier?: string | null
          recommended_arrival_min_before?: number | null
          recommended_window?: string | null
          reminder_minutes_before?: number | null
          show_block_end?: string | null
          show_block_start?: string | null
          single_rider?: boolean
          status?: string
          time_end?: string | null
          time_is_estimated?: boolean
          time_start: string
          title: string
          trip_id: string
        }
        Update: {
          area?: string | null
          base_order?: number | null
          category?: string
          child_friendly?: boolean
          child_switch?: boolean
          city?: string
          counts_toward_completion?: boolean | null
          created_at?: string
          currency?: string | null
          date?: string
          description?: string | null
          early_closure_risk?: boolean
          estimated_cost?: number | null
          external_entity_id?: string | null
          geocoded_at?: string | null
          id?: string
          item_type?: string | null
          last_showtime_of_day?: boolean
          lat?: number | null
          lightning_lane?: string | null
          lightning_lane_priority_rank?: number | null
          lng?: number | null
          location?: string | null
          min_age_years?: number | null
          min_height_cm?: number | null
          notes?: string | null
          operational_status?: string | null
          park?: string | null
          participant_ids?: string[]
          participant_status?: Json
          payment_method_id?: string | null
          place_id?: string | null
          plan_b?: string | null
          priority_tier?: string | null
          recommended_arrival_min_before?: number | null
          recommended_window?: string | null
          reminder_minutes_before?: number | null
          show_block_end?: string | null
          show_block_start?: string | null
          single_rider?: boolean
          status?: string
          time_end?: string | null
          time_is_estimated?: boolean
          time_start?: string
          title?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_items_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      itinerary_planning_sessions: {
        Row: {
          committed_at: string | null
          completed_blocks: Json
          conversation_log: Json
          created_at: string
          created_by: string
          draft_items: Json
          grilling_items: Json
          id: string
          mode: string
          parameters: Json
          pdf_storage_path: string | null
          raw_extraction: Json | null
          save_pdf_to_documents: boolean
          status: string
          tenant_id: string
          total_cost_usd: number
          total_tokens_in: number
          total_tokens_out: number
          trip_id: string
          updated_at: string
        }
        Insert: {
          committed_at?: string | null
          completed_blocks?: Json
          conversation_log?: Json
          created_at?: string
          created_by: string
          draft_items?: Json
          grilling_items?: Json
          id?: string
          mode: string
          parameters?: Json
          pdf_storage_path?: string | null
          raw_extraction?: Json | null
          save_pdf_to_documents?: boolean
          status: string
          tenant_id: string
          total_cost_usd?: number
          total_tokens_in?: number
          total_tokens_out?: number
          trip_id: string
          updated_at?: string
        }
        Update: {
          committed_at?: string | null
          completed_blocks?: Json
          conversation_log?: Json
          created_at?: string
          created_by?: string
          draft_items?: Json
          grilling_items?: Json
          id?: string
          mode?: string
          parameters?: Json
          pdf_storage_path?: string | null
          raw_extraction?: Json | null
          save_pdf_to_documents?: boolean
          status?: string
          tenant_id?: string
          total_cost_usd?: number
          total_tokens_in?: number
          total_tokens_out?: number
          trip_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "itinerary_planning_sessions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "itinerary_planning_sessions_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_accounts: {
        Row: {
          balance_points: number
          cash_equivalent_usd: number
          cpm_usd: number
          created_at: string
          holder_id: string
          id: string
          notes: string | null
          program_name: string
          trip_id: string
        }
        Insert: {
          balance_points?: number
          cash_equivalent_usd?: number
          cpm_usd?: number
          created_at?: string
          holder_id: string
          id?: string
          notes?: string | null
          program_name: string
          trip_id: string
        }
        Update: {
          balance_points?: number
          cash_equivalent_usd?: number
          cpm_usd?: number
          created_at?: string
          holder_id?: string
          id?: string
          notes?: string | null
          program_name?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_accounts_holder_id_fkey"
            columns: ["holder_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_accounts_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      luggages: {
        Row: {
          bag_identifier: string
          created_at: string
          current_weight_kg: number | null
          description: string | null
          id: string
          max_weight_kg: number
          participant_id: string
          shopping_space_reserved_pct: number | null
          trip_id: string
          type: string
        }
        Insert: {
          bag_identifier: string
          created_at?: string
          current_weight_kg?: number | null
          description?: string | null
          id?: string
          max_weight_kg: number
          participant_id: string
          shopping_space_reserved_pct?: number | null
          trip_id: string
          type: string
        }
        Update: {
          bag_identifier?: string
          created_at?: string
          current_weight_kg?: number | null
          description?: string | null
          id?: string
          max_weight_kg?: number
          participant_id?: string
          shopping_space_reserved_pct?: number | null
          trip_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "luggages_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "luggages_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          role: string
          tenant_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: string
          tenant_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_locations: {
        Row: {
          lat: number
          lng: number
          participant_id: string
          shared_at: string
          tenant_id: string
          trip_id: string
        }
        Insert: {
          lat: number
          lng: number
          participant_id: string
          shared_at?: string
          tenant_id: string
          trip_id: string
        }
        Update: {
          lat?: number
          lng?: number
          participant_id?: string
          shared_at?: string
          tenant_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "participant_locations_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: true
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_locations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_locations_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      participants: {
        Row: {
          avatar_color: string
          avatar_emoji: string | null
          avatar_preset_id: string | null
          birth_date: string
          budget_limit_usd: number
          can_manage_budget: boolean
          can_manage_itinerary: boolean
          created_at: string
          dietary_restrictions: string[] | null
          full_name: string
          guardian_consent_at: string | null
          guardian_consent_by: string | null
          guardian_consent_version: string | null
          height_cm: number | null
          id: string
          is_minor: boolean
          nickname: string | null
          notes: string | null
          passport_expiry: string | null
          passport_number: string | null
          relationship: string
          responsible_participant_id: string | null
          trip_id: string
          user_id: string | null
          visa_status: string | null
          whatsapp_opt_in: boolean
          whatsapp_phone: string | null
          whatsapp_verification_code: string | null
          whatsapp_verified_at: string | null
        }
        Insert: {
          avatar_color?: string
          avatar_emoji?: string | null
          avatar_preset_id?: string | null
          birth_date: string
          budget_limit_usd?: number
          can_manage_budget?: boolean
          can_manage_itinerary?: boolean
          created_at?: string
          dietary_restrictions?: string[] | null
          full_name: string
          guardian_consent_at?: string | null
          guardian_consent_by?: string | null
          guardian_consent_version?: string | null
          height_cm?: number | null
          id?: string
          is_minor?: boolean
          nickname?: string | null
          notes?: string | null
          passport_expiry?: string | null
          passport_number?: string | null
          relationship: string
          responsible_participant_id?: string | null
          trip_id: string
          user_id?: string | null
          visa_status?: string | null
          whatsapp_opt_in?: boolean
          whatsapp_phone?: string | null
          whatsapp_verification_code?: string | null
          whatsapp_verified_at?: string | null
        }
        Update: {
          avatar_color?: string
          avatar_emoji?: string | null
          avatar_preset_id?: string | null
          birth_date?: string
          budget_limit_usd?: number
          can_manage_budget?: boolean
          can_manage_itinerary?: boolean
          created_at?: string
          dietary_restrictions?: string[] | null
          full_name?: string
          guardian_consent_at?: string | null
          guardian_consent_by?: string | null
          guardian_consent_version?: string | null
          height_cm?: number | null
          id?: string
          is_minor?: boolean
          nickname?: string | null
          notes?: string | null
          passport_expiry?: string | null
          passport_number?: string | null
          relationship?: string
          responsible_participant_id?: string | null
          trip_id?: string
          user_id?: string | null
          visa_status?: string | null
          whatsapp_opt_in?: boolean
          whatsapp_phone?: string | null
          whatsapp_verification_code?: string | null
          whatsapp_verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "participants_guardian_consent_by_fkey"
            columns: ["guardian_consent_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participants_responsible_participant_id_fkey"
            columns: ["responsible_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participants_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_writes: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          payload: Json
          preview: string
          sender_phone: string
          tenant_id: string
          tool_name: string
          trip_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          payload: Json
          preview: string
          sender_phone: string
          tenant_id: string
          tool_name: string
          trip_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          payload?: Json
          preview?: string
          sender_phone?: string
          tenant_id?: string
          tool_name?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pending_writes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pending_writes_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name: string
          id: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      purchase_items: {
        Row: {
          beneficiary_id: string | null
          brand: string | null
          brl_equivalent_price: number | null
          category: string
          created_at: string
          delivery_location: string | null
          estimated_savings_pct: number | null
          gift_card_eligible: boolean
          id: string
          link_url: string | null
          notes: string | null
          price_found_usd: number | null
          priority: string
          product_name: string
          quantity: number
          status: string
          store_name: string | null
          target_participant_id: string
          target_price_usd: number
          trip_id: string
        }
        Insert: {
          beneficiary_id?: string | null
          brand?: string | null
          brl_equivalent_price?: number | null
          category: string
          created_at?: string
          delivery_location?: string | null
          estimated_savings_pct?: number | null
          gift_card_eligible?: boolean
          id?: string
          link_url?: string | null
          notes?: string | null
          price_found_usd?: number | null
          priority?: string
          product_name: string
          quantity?: number
          status?: string
          store_name?: string | null
          target_participant_id: string
          target_price_usd?: number
          trip_id: string
        }
        Update: {
          beneficiary_id?: string | null
          brand?: string | null
          brl_equivalent_price?: number | null
          category?: string
          created_at?: string
          delivery_location?: string | null
          estimated_savings_pct?: number | null
          gift_card_eligible?: boolean
          id?: string
          link_url?: string | null
          notes?: string | null
          price_found_usd?: number | null
          priority?: string
          product_name?: string
          quantity?: number
          status?: string
          store_name?: string | null
          target_participant_id?: string
          target_price_usd?: number
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_beneficiary_id_fkey"
            columns: ["beneficiary_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_target_participant_id_fkey"
            columns: ["target_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_cleanup_queue: {
        Row: {
          bucket_id: string
          created_at: string
          id: string
          object_path: string
          tenant_id: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          id?: string
          object_path: string
          tenant_id: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          id?: string
          object_path?: string
          tenant_id?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to_id: string | null
          category: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          priority: string
          status: string
          title: string
          trip_id: string
        }
        Insert: {
          assigned_to_id?: string | null
          category: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          status?: string
          title: string
          trip_id: string
        }
        Update: {
          assigned_to_id?: string | null
          category?: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          priority?: string
          status?: string
          title?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_id_fkey"
            columns: ["assigned_to_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invite_token: string
          invited_by_id: string | null
          role: string
          tenant_id: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invite_token?: string
          invited_by_id?: string | null
          role: string
          tenant_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invite_token?: string
          invited_by_id?: string | null
          role?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_invites_invited_by_id_fkey"
            columns: ["invited_by_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_invites_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          created_at: string
          id: string
          name: string
          plan: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          plan?: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          plan?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      transport_reservations: {
        Row: {
          additional_driver_ids: string[]
          category_or_model: string | null
          confirmation_code: string | null
          created_at: string
          currency: string
          dropoff_location: string
          dropoff_time: string
          id: string
          notes: string | null
          pickup_location: string
          pickup_time: string
          price_total: number
          primary_driver_id: string | null
          provider_company: string
          requires_followup_transport: boolean
          status: string
          trip_id: string
          type: string
        }
        Insert: {
          additional_driver_ids?: string[]
          category_or_model?: string | null
          confirmation_code?: string | null
          created_at?: string
          currency?: string
          dropoff_location: string
          dropoff_time: string
          id?: string
          notes?: string | null
          pickup_location: string
          pickup_time: string
          price_total?: number
          primary_driver_id?: string | null
          provider_company: string
          requires_followup_transport?: boolean
          status?: string
          trip_id: string
          type: string
        }
        Update: {
          additional_driver_ids?: string[]
          category_or_model?: string | null
          confirmation_code?: string | null
          created_at?: string
          currency?: string
          dropoff_location?: string
          dropoff_time?: string
          id?: string
          notes?: string | null
          pickup_location?: string
          pickup_time?: string
          price_total?: number
          primary_driver_id?: string | null
          provider_company?: string
          requires_followup_transport?: boolean
          status?: string
          trip_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "transport_reservations_primary_driver_id_fkey"
            columns: ["primary_driver_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transport_reservations_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_advisories: {
        Row: {
          city: string
          fetched_at: string
          for_date: string
          id: string
          items: Json
          sources: Json
          tenant_id: string
          trip_id: string
        }
        Insert: {
          city: string
          fetched_at?: string
          for_date: string
          id?: string
          items?: Json
          sources?: Json
          tenant_id: string
          trip_id: string
        }
        Update: {
          city?: string
          fetched_at?: string
          for_date?: string
          id?: string
          items?: Json
          sources?: Json
          tenant_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_advisories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_advisories_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_broadcast_deliveries: {
        Row: {
          broadcast_id: string
          id: string
          participant_id: string
          sent_at: string
          tenant_id: string
          wa_message_id: string | null
        }
        Insert: {
          broadcast_id: string
          id?: string
          participant_id: string
          sent_at?: string
          tenant_id: string
          wa_message_id?: string | null
        }
        Update: {
          broadcast_id?: string
          id?: string
          participant_id?: string
          sent_at?: string
          tenant_id?: string
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trip_broadcast_deliveries_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "trip_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_broadcast_deliveries_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_broadcast_deliveries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_broadcasts: {
        Row: {
          body: string
          created_at: string
          enabled: boolean
          id: string
          kind: string
          participant_ids: string[]
          send_at: string
          slug: string
          tenant_id: string
          trip_id: string
        }
        Insert: {
          body: string
          created_at?: string
          enabled?: boolean
          id?: string
          kind?: string
          participant_ids?: string[]
          send_at: string
          slug: string
          tenant_id: string
          trip_id: string
        }
        Update: {
          body?: string
          created_at?: string
          enabled?: boolean
          id?: string
          kind?: string
          participant_ids?: string[]
          send_at?: string
          slug?: string
          tenant_id?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_broadcasts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_broadcasts_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_ideas: {
        Row: {
          category: string | null
          content: string
          created_at: string
          id: string
          participant_id: string | null
          source: string
          status: string
          trip_id: string
        }
        Insert: {
          category?: string | null
          content: string
          created_at?: string
          id?: string
          participant_id?: string | null
          source?: string
          status?: string
          trip_id: string
        }
        Update: {
          category?: string | null
          content?: string
          created_at?: string
          id?: string
          participant_id?: string | null
          source?: string
          status?: string
          trip_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_ideas_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_ideas_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
      trips: {
        Row: {
          cover_image: string | null
          created_at: string
          currency_base: string
          destination_main: string
          end_date: string
          id: string
          start_date: string
          status: string
          tenant_id: string
          title: string
          updated_at: string
        }
        Insert: {
          cover_image?: string | null
          created_at?: string
          currency_base?: string
          destination_main: string
          end_date: string
          id?: string
          start_date: string
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
        }
        Update: {
          cover_image?: string | null
          created_at?: string
          currency_base?: string
          destination_main?: string
          end_date?: string
          id?: string
          start_date?: string
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trips_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_configs: {
        Row: {
          admin_alert_phone: string | null
          checkin_cooldown_minutes: number
          checkin_grace_minutes: number
          checkins_enabled: boolean
          created_at: string
          digest_time: string
          enabled: boolean
          evening_digest_time: string
          id: string
          message_retention_days: number
          monthly_message_quota: number | null
          phone_number_id: string
          provider: string
          quiet_hours_end: string
          quiet_hours_start: string
          reminder_cooldown_minutes: number
          reminder_lead_minutes: number
          reminders_enabled: boolean
          routing_mode: string
          tenant_id: string
          timezone: string
        }
        Insert: {
          admin_alert_phone?: string | null
          checkin_cooldown_minutes?: number
          checkin_grace_minutes?: number
          checkins_enabled?: boolean
          created_at?: string
          digest_time?: string
          enabled?: boolean
          evening_digest_time?: string
          id?: string
          message_retention_days?: number
          monthly_message_quota?: number | null
          phone_number_id?: string
          provider?: string
          quiet_hours_end?: string
          quiet_hours_start?: string
          reminder_cooldown_minutes?: number
          reminder_lead_minutes?: number
          reminders_enabled?: boolean
          routing_mode?: string
          tenant_id: string
          timezone?: string
        }
        Update: {
          admin_alert_phone?: string | null
          checkin_cooldown_minutes?: number
          checkin_grace_minutes?: number
          checkins_enabled?: boolean
          created_at?: string
          digest_time?: string
          enabled?: boolean
          evening_digest_time?: string
          id?: string
          message_retention_days?: number
          monthly_message_quota?: number | null
          phone_number_id?: string
          provider?: string
          quiet_hours_end?: string
          quiet_hours_start?: string
          reminder_cooldown_minutes?: number
          reminder_lead_minutes?: number
          reminders_enabled?: boolean
          routing_mode?: string
          tenant_id?: string
          timezone?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_configs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_messages: {
        Row: {
          body: string
          created_at: string
          direction: string
          id: string
          kind: string
          payload: Json
          sender_phone: string | null
          tenant_id: string
          wa_message_id: string | null
        }
        Insert: {
          body?: string
          created_at?: string
          direction: string
          id?: string
          kind?: string
          payload?: Json
          sender_phone?: string | null
          tenant_id: string
          wa_message_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          direction?: string
          id?: string
          kind?: string
          payload?: Json
          sender_phone?: string | null
          tenant_id?: string
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_sessions: {
        Row: {
          active_tenant_id: string
          active_trip_id: string | null
          platform_phone_number_id: string
          sender_phone: string
          updated_at: string
        }
        Insert: {
          active_tenant_id: string
          active_trip_id?: string | null
          platform_phone_number_id: string
          sender_phone: string
          updated_at?: string
        }
        Update: {
          active_tenant_id?: string
          active_trip_id?: string | null
          platform_phone_number_id?: string
          sender_phone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_sessions_active_tenant_id_fkey"
            columns: ["active_tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_sessions_active_trip_id_fkey"
            columns: ["active_trip_id"]
            isOneToOne: false
            referencedRelation: "trips"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      tenant_monthly_ai_costs: {
        Row: {
          ai_calls: number | null
          avg_latency_ms: number | null
          avg_tool_rounds: number | null
          copilot_calls: number | null
          estimated_cost_usd: number | null
          inbound_chat_messages: number | null
          month: string | null
          monthly_message_quota: number | null
          outbound_messages: number | null
          tenant_id: string | null
          tokens_input: number | null
          tokens_output: number | null
          whatsapp_bot_calls: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_tenant_invite: { Args: { p_token: string }; Returns: string }
      apply_itinerary_changes: {
        Args: { p_changes: Json; p_trip_id: string }
        Returns: Json
      }
      can_write_tenant: { Args: { p_tenant_id: string }; Returns: boolean }
      can_write_trip: { Args: { p_trip_id: string }; Returns: boolean }
      commit_planned_itinerary: {
        Args: { p_session_id: string }
        Returns: Json
      }
      create_tenant_with_owner: { Args: { p_name: string }; Returns: string }
      delete_tenant: { Args: { p_tenant_id: string }; Returns: undefined }
      generate_whatsapp_verification_code: {
        Args: { p_participant_id: string }
        Returns: string
      }
      is_tenant_admin: { Args: { p_tenant_id: string }; Returns: boolean }
      is_tenant_member: { Args: { p_tenant_id: string }; Returns: boolean }
      is_trip_member: { Args: { p_trip_id: string }; Returns: boolean }
      list_my_pending_invites: {
        Args: never
        Returns: {
          created_at: string
          expires_at: string
          id: string
          invite_token: string
          role: string
          tenant_id: string
          tenant_name: string
        }[]
      }
      log_ai_usage: {
        Args: {
          p_estimated_cost_usd: number
          p_function_name: string
          p_latency_ms?: number
          p_model: string
          p_provider: string
          p_reservation_id: string
          p_tenant_id: string
          p_tokens_input: number
          p_tokens_output: number
          p_tool_rounds?: number
          p_tools_called?: string
        }
        Returns: string
      }
      plan_message_quota: { Args: { p_plan: string }; Returns: number }
      purge_expired_whatsapp_data: {
        Args: never
        Returns: {
          logs_anonymized: number
          messages_deleted: number
          tenant_id: string
        }[]
      }
      release_ai_quota: {
        Args: { p_reservation_id: string }
        Returns: undefined
      }
      reserve_ai_quota: {
        Args: {
          p_daily_token_limit: number
          p_monthly_budget_usd: number
          p_rpd_limit: number
          p_rpm_limit: number
          p_tenant_id: string
          p_user_id?: string
        }
        Returns: Json
      }
      search_itinerary_items: {
        Args: {
          p_date?: string
          p_limit?: number
          p_query: string
          p_trip_id: string
        }
        Returns: {
          id: string
          item_date: string
          participant_status: Json
          score: number
          time_start: string
          title: string
        }[]
      }
      search_tasks: {
        Args: {
          p_limit?: number
          p_query: string
          p_statuses?: string[]
          p_trip_id: string
        }
        Returns: {
          due_date: string
          id: string
          score: number
          status: string
          title: string
        }[]
      }
      tenant_message_quota: { Args: { p_tenant_id: string }; Returns: number }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

