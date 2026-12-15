export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  app: {
    Tables: {
      activity_stat_adjustments: {
        Row: {
          days_in_guild_delta: number
          days_in_guild_set_on: string | null
          leader_count_delta: number
          missed_delta: number
          unmarked_delta: number
          user_id: string
          visited_delta: number
        }
        ComputedFields: never
        Insert: {
          days_in_guild_delta?: number
          days_in_guild_set_on?: string | null
          leader_count_delta?: number
          missed_delta?: number
          unmarked_delta?: number
          user_id: string
          visited_delta?: number
        }
        Update: {
          days_in_guild_delta?: number
          days_in_guild_set_on?: string | null
          leader_count_delta?: number
          missed_delta?: number
          unmarked_delta?: number
          user_id?: string
          visited_delta?: number
        }
        Relationships: [
          {
            foreignKeyName: 'activity_stat_adjustments_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      application_equipment_links: {
        Row: {
          application_id: string
          created_at: string
          id: string
          position: number
          url: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          id?: string
          position: number
          url: string
        }
        Update: {
          application_id?: string
          created_at?: string
          id?: string
          position?: number
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: 'application_equipment_links_application_id_fkey'
            columns: ['application_id']
            isOneToOne: false
            referencedRelation: 'join_applications'
            referencedColumns: ['id']
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_nickname: string | null
          actor_role: string | null
          category: string
          created_at: string
          details: NonNullable<Json>
          id: number
          summary: string
          target_email: string | null
          target_id: string | null
          target_kind: string | null
          target_nickname: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_nickname?: string | null
          actor_role?: string | null
          category: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          summary: string
          target_email?: string | null
          target_id?: string | null
          target_kind?: string | null
          target_nickname?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_nickname?: string | null
          actor_role?: string | null
          category?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          summary?: string
          target_email?: string | null
          target_id?: string | null
          target_kind?: string | null
          target_nickname?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'audit_log_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'audit_log_target_user_id_fkey'
            columns: ['target_user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      board_backgrounds: {
        Row: {
          created_at: string
          height: number
          id: string
          mime_type: string
          path: string
          session_id: string
          size_bytes: number
          status: string
          width: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          height: number
          id?: string
          mime_type: string
          path: string
          session_id: string
          size_bytes: number
          status: string
          width: number
        }
        Update: {
          created_at?: string
          height?: number
          id?: string
          mime_type?: string
          path?: string
          session_id?: string
          size_bytes?: number
          status?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: 'board_backgrounds_session_id_fkey'
            columns: ['session_id']
            isOneToOne: false
            referencedRelation: 'board_sessions'
            referencedColumns: ['id']
          },
        ]
      }
      board_chat_messages: {
        Row: {
          author_id: string | null
          author_nickname: string
          created_at: string
          id: string
          message: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          author_nickname: string
          created_at?: string
          id: string
          message: string
          session_id: string
        }
        Update: {
          author_id?: string | null
          author_nickname?: string
          created_at?: string
          id?: string
          message?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'board_chat_messages_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'board_chat_messages_session_id_fkey'
            columns: ['session_id']
            isOneToOne: false
            referencedRelation: 'board_sessions'
            referencedColumns: ['id']
          },
        ]
      }
      board_members: {
        Row: {
          joined_at: string
          last_seen_at: string
          redo_stack: NonNullable<Json>
          session_id: string
          undo_stack: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          joined_at?: string
          last_seen_at?: string
          redo_stack?: NonNullable<Json>
          session_id: string
          undo_stack?: NonNullable<Json>
          user_id: string
        }
        Update: {
          joined_at?: string
          last_seen_at?: string
          redo_stack?: NonNullable<Json>
          session_id?: string
          undo_stack?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'board_members_session_id_fkey'
            columns: ['session_id']
            isOneToOne: false
            referencedRelation: 'board_sessions'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'board_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      board_operations: {
        Row: {
          action: Json | null
          author_id: string | null
          created_at: string
          operation_id: string
          session_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action?: Json | null
          author_id?: string | null
          created_at?: string
          operation_id: string
          session_id: string
          version: number
        }
        Update: {
          action?: Json | null
          author_id?: string | null
          created_at?: string
          operation_id?: string
          session_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: 'board_operations_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'board_operations_session_id_fkey'
            columns: ['session_id']
            isOneToOne: false
            referencedRelation: 'board_sessions'
            referencedColumns: ['id']
          },
        ]
      }
      board_sessions: {
        Row: {
          action_count: number
          allow_member_drawing: boolean
          camera_x: number
          camera_y: number
          camera_zoom: number
          cleanup_attempts: number
          cleanup_error: string | null
          created_at: string
          expires_at: string
          id: string
          invite_hash: string | null
          last_activity_at: string
          owner_id: string
          state: NonNullable<Json>
          status: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action_count?: number
          allow_member_drawing?: boolean
          camera_x?: number
          camera_y?: number
          camera_zoom?: number
          cleanup_attempts?: number
          cleanup_error?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          invite_hash?: string | null
          last_activity_at?: string
          owner_id: string
          state?: NonNullable<Json>
          status?: string
          title: string
          version?: number
        }
        Update: {
          action_count?: number
          allow_member_drawing?: boolean
          camera_x?: number
          camera_y?: number
          camera_zoom?: number
          cleanup_attempts?: number
          cleanup_error?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          invite_hash?: string | null
          last_activity_at?: string
          owner_id?: string
          state?: NonNullable<Json>
          status?: string
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: 'board_sessions_owner_id_fkey'
            columns: ['owner_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      broadcast_drafts: {
        Row: {
          author_id: string
          body: string
          channels: string[]
          created_at: string
          id: string
          source_id: string | null
          source_kind: string | null
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          channels: string[]
          created_at?: string
          id?: string
          source_id?: string | null
          source_kind?: string | null
          subject?: string | null
        }
        Update: {
          author_id?: string
          body?: string
          channels?: string[]
          created_at?: string
          id?: string
          source_id?: string | null
          source_kind?: string | null
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'broadcast_drafts_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      broadcast_templates: {
        Row: {
          author_id: string
          body: string
          channels: string[]
          created_at: string
          id: string
          name: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          channels: string[]
          created_at?: string
          id?: string
          name: string
          subject?: string | null
        }
        Update: {
          author_id?: string
          body?: string
          channels?: string[]
          created_at?: string
          id?: string
          name?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'broadcast_templates_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      character_classes: {
        Row: {
          id: number
          is_active: boolean
          name: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: never
          is_active?: boolean
          name: string
          slug: string
          sort_order: number
        }
        Update: {
          id?: never
          is_active?: boolean
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      character_stat_history: {
        Row: {
          field: string
          id: string
          kind: string
          recorded_at: string
          user_id: string
          value: number | null
        }
        ComputedFields: never
        Insert: {
          field: string
          id?: string
          kind?: string
          recorded_at?: string
          user_id: string
          value?: number | null
        }
        Update: {
          field?: string
          id?: string
          kind?: string
          recorded_at?: string
          user_id?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: 'character_stat_history_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      discussion_messages: {
        Row: {
          author_id: string | null
          body: string
          changed_at: string
          created_at: string
          edited_at: string | null
          id: string
          reply_to_id: string | null
          thread_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          changed_at?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          reply_to_id?: string | null
          thread_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          changed_at?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          reply_to_id?: string | null
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'discussion_messages_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_messages_reply_to_id_fkey'
            columns: ['reply_to_id']
            isOneToOne: false
            referencedRelation: 'discussion_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_messages_thread_id_fkey'
            columns: ['thread_id']
            isOneToOne: false
            referencedRelation: 'discussion_threads'
            referencedColumns: ['id']
          },
        ]
      }
      discussion_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          message_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          message_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          message_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'discussion_reactions_message_id_fkey'
            columns: ['message_id']
            isOneToOne: false
            referencedRelation: 'discussion_messages'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_reactions_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      discussion_reads: {
        Row: {
          read_up_to: string
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          read_up_to: string
          thread_id: string
          user_id: string
        }
        Update: {
          read_up_to?: string
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'discussion_reads_thread_id_fkey'
            columns: ['thread_id']
            isOneToOne: false
            referencedRelation: 'discussion_threads'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_reads_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      discussion_threads: {
        Row: {
          created_at: string
          event_id: string | null
          id: string
          market_listing_id: string | null
          publication_id: string | null
          vote_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id?: string | null
          id?: string
          market_listing_id?: string | null
          publication_id?: string | null
          vote_id?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string | null
          id?: string
          market_listing_id?: string | null
          publication_id?: string | null
          vote_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'discussion_threads_event_id_fkey'
            columns: ['event_id']
            isOneToOne: true
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_threads_market_listing_id_fkey'
            columns: ['market_listing_id']
            isOneToOne: true
            referencedRelation: 'market_listings'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_threads_publication_id_fkey'
            columns: ['publication_id']
            isOneToOne: true
            referencedRelation: 'publications'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'discussion_threads_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: true
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      event_activity_records: {
        Row: {
          class_id: number
          event_id: string
          group_name: string | null
          is_leader: boolean
          nickname: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          class_id: number
          event_id: string
          group_name?: string | null
          is_leader?: boolean
          nickname: string
          status: string
          user_id: string
        }
        Update: {
          class_id?: number
          event_id?: string
          group_name?: string | null
          is_leader?: boolean
          nickname?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_activity_records_class_id_fkey'
            columns: ['class_id']
            isOneToOne: false
            referencedRelation: 'character_classes'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'event_activity_records_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'event_activity_records_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      event_attendance: {
        Row: {
          answer: string
          answered_at: string
          event_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: string
          answered_at?: string
          event_id: string
          user_id: string
        }
        Update: {
          answer?: string
          answered_at?: string
          event_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_attendance_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'event_attendance_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      event_group_members: {
        Row: {
          event_id: string
          group_id: string
          is_leader: boolean
          position: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          group_id: string
          is_leader?: boolean
          position: number
          user_id: string
        }
        Update: {
          event_id?: string
          group_id?: string
          is_leader?: boolean
          position?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_group_members_group_id_event_id_fkey'
            columns: ['group_id', 'event_id']
            isOneToOne: false
            referencedRelation: 'event_groups'
            referencedColumns: ['id', 'event_id']
          },
          {
            foreignKeyName: 'event_group_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      event_groups: {
        Row: {
          created_at: string
          event_id: string
          id: string
          is_locked: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          is_locked?: boolean
          name: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          is_locked?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_groups_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      event_templates: {
        Row: {
          created_at: string
          created_by: string
          description: string
          event_type: string
          id: string
          time_msk: string
          title: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          description: string
          event_type: string
          id?: string
          time_msk: string
          title: string
          weekday: number
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string
          event_type?: string
          id?: string
          time_msk?: string
          title?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: 'event_templates_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      events: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          created_by: string | null
          description: string
          event_type: string
          id: string
          recurring_preset: string | null
          starts_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          event_type: string
          id?: string
          recurring_preset?: string | null
          starts_at: string
          title: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          event_type?: string
          id?: string
          recurring_preset?: string | null
          starts_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'events_closed_by_fkey'
            columns: ['closed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'events_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      group_template_groups: {
        Row: {
          id: string
          name: string
          position: number
          template_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: string
          position: number
          template_id: string
        }
        Update: {
          id?: string
          name?: string
          position?: number
          template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'group_template_groups_template_id_fkey'
            columns: ['template_id']
            isOneToOne: false
            referencedRelation: 'group_templates'
            referencedColumns: ['id']
          },
        ]
      }
      group_template_members: {
        Row: {
          group_id: string
          is_leader: boolean
          position: number
          template_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          is_leader?: boolean
          position: number
          template_id: string
          user_id: string
        }
        Update: {
          group_id?: string
          is_leader?: boolean
          position?: number
          template_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'group_template_members_group_id_template_id_fkey'
            columns: ['group_id', 'template_id']
            isOneToOne: false
            referencedRelation: 'group_template_groups'
            referencedColumns: ['id', 'template_id']
          },
          {
            foreignKeyName: 'group_template_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      group_templates: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: 'group_templates_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      join_applications: {
        Row: {
          applicant_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          status: string
          submitted_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applicant_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          status: string
          submitted_at?: string
          updated_at?: string
        }
        Update: {
          applicant_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          status?: string
          submitted_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'join_applications_applicant_id_fkey'
            columns: ['applicant_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'join_applications_decided_by_fkey'
            columns: ['decided_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      kh_queue_entries: {
        Row: {
          auto_rejoin: boolean
          created_at: string
          game_nickname: string
          id: number
          queue_key: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          auto_rejoin?: boolean
          created_at?: string
          game_nickname: string
          id?: never
          queue_key: string
          user_id?: string | null
        }
        Update: {
          auto_rejoin?: boolean
          created_at?: string
          game_nickname?: string
          id?: never
          queue_key?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'kh_queue_entries_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      kh_queue_marks: {
        Row: {
          entry_id: number | null
          id: number
          queue_key: string | null
          title: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          entry_id?: number | null
          id?: never
          queue_key?: string | null
          title?: string
          user_id?: string | null
        }
        Update: {
          entry_id?: number | null
          id?: never
          queue_key?: string | null
          title?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'kh_queue_marks_entry_id_fkey'
            columns: ['entry_id']
            isOneToOne: false
            referencedRelation: 'kh_queue_entries'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'kh_queue_marks_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      kh_queue_rejoin_waitlist: {
        Row: {
          game_nickname: string
          id: number
          queue_key: string
          requested_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          game_nickname: string
          id?: never
          queue_key: string
          requested_at?: string
          user_id: string
        }
        Update: {
          game_nickname?: string
          id?: never
          queue_key?: string
          requested_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'kh_queue_rejoin_waitlist_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      kh_queue_settings: {
        Row: {
          id: boolean
          limited_queue_keys: string[]
          max_active_queues: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          limited_queue_keys?: string[]
          max_active_queues?: number
          updated_at?: string
        }
        Update: {
          id?: boolean
          limited_queue_keys?: string[]
          max_active_queues?: number
          updated_at?: string
        }
        Relationships: []
      }
      kh_reward_history: {
        Row: {
          game_nickname: string
          id: number
          issued_at: string
          issued_by: string | null
          queue_key: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          game_nickname: string
          id?: never
          issued_at?: string
          issued_by?: string | null
          queue_key: string
          user_id?: string | null
        }
        Update: {
          game_nickname?: string
          id?: never
          issued_at?: string
          issued_by?: string | null
          queue_key?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'kh_reward_history_issued_by_fkey'
            columns: ['issued_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'kh_reward_history_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      market_listings: {
        Row: {
          author_id: string | null
          category: string
          content: NonNullable<Json>
          cover_url: string | null
          created_at: string
          discussion_enabled: boolean
          excerpt: string
          id: string
          published_at: string | null
          search_text: string
          status: string
          summary: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          category: string
          content: NonNullable<Json>
          cover_url?: string | null
          created_at?: string
          discussion_enabled?: boolean
          excerpt: string
          id?: string
          published_at?: string | null
          search_text: string
          status: string
          summary?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          category?: string
          content?: NonNullable<Json>
          cover_url?: string | null
          created_at?: string
          discussion_enabled?: boolean
          excerpt?: string
          id?: string
          published_at?: string | null
          search_text?: string
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'market_listings_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      max_announcements: {
        Row: {
          body: string
          created_at: string
          event_id: string
          id: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          event_id: string
          id?: string
          subject?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          event_id?: string
          id?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'max_announcements_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      max_event_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          event_id: string
          media: string | null
          message_id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          event_id: string
          media?: string | null
          message_id: string
          sent_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          event_id?: string
          media?: string | null
          message_id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'max_event_messages_announcement_id_fkey'
            columns: ['announcement_id']
            isOneToOne: false
            referencedRelation: 'max_announcements'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'max_event_messages_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'max_event_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      max_link_codes: {
        Row: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        Update: {
          code_hash?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'max_link_codes_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      max_links: {
        Row: {
          blocked_at: string | null
          chat_id: number
          display_name: string
          linked_at: string
          max_user_id: number
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_at?: string | null
          chat_id: number
          display_name: string
          linked_at?: string
          max_user_id: number
          user_id: string
          username?: string | null
        }
        Update: {
          blocked_at?: string | null
          chat_id?: number
          display_name?: string
          linked_at?: string
          max_user_id?: number
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'max_links_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      max_vote_announcements: {
        Row: {
          body: string
          created_at: string
          id: string
          subject: string | null
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'max_vote_announcements_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: true
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      max_vote_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          media: string | null
          message_id: string
          sent_at: string
          user_id: string
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          media?: string | null
          message_id: string
          sent_at?: string
          user_id: string
          vote_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          media?: string | null
          message_id?: string
          sent_at?: string
          user_id?: string
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'max_vote_messages_announcement_id_vote_id_fkey'
            columns: ['announcement_id', 'vote_id']
            isOneToOne: false
            referencedRelation: 'max_vote_announcements'
            referencedColumns: ['id', 'vote_id']
          },
          {
            foreignKeyName: 'max_vote_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'max_vote_messages_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: false
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      officer_permissions: {
        Row: {
          officer_id: string
          permission_code: string
        }
        ComputedFields: never
        Insert: {
          officer_id: string
          permission_code: string
        }
        Update: {
          officer_id?: string
          permission_code?: string
        }
        Relationships: [
          {
            foreignKeyName: 'officer_permissions_officer_id_fkey'
            columns: ['officer_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: {
          about: string | null
          access_role: string
          avatar_path: string | null
          bd: number | null
          birth_date: string | null
          bu: number | null
          character_stats_source: string | null
          city: string | null
          class_id: number
          created_at: string
          display_name: string
          game_nickname: string
          hp: number | null
          id: string
          is_primary_admin: boolean
          joined_on: string | null
          pa: number | null
          pz: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          about?: string | null
          access_role: string
          avatar_path?: string | null
          bd?: number | null
          birth_date?: string | null
          bu?: number | null
          character_stats_source?: string | null
          city?: string | null
          class_id: number
          created_at?: string
          display_name: string
          game_nickname: string
          hp?: number | null
          id: string
          is_primary_admin?: boolean
          joined_on?: string | null
          pa?: number | null
          pz?: number | null
          updated_at?: string
        }
        Update: {
          about?: string | null
          access_role?: string
          avatar_path?: string | null
          bd?: number | null
          birth_date?: string | null
          bu?: number | null
          character_stats_source?: string | null
          city?: string | null
          class_id?: number
          created_at?: string
          display_name?: string
          game_nickname?: string
          hp?: number | null
          id?: string
          is_primary_admin?: boolean
          joined_on?: string | null
          pa?: number | null
          pz?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'profiles_class_id_fkey'
            columns: ['class_id']
            isOneToOne: false
            referencedRelation: 'character_classes'
            referencedColumns: ['id']
          },
        ]
      }
      publication_attachments: {
        Row: {
          content_type: string
          file_name: string
          id: string
          path: string
          position: number
          publication_id: string
          size: number
        }
        ComputedFields: never
        Insert: {
          content_type: string
          file_name: string
          id?: string
          path: string
          position: number
          publication_id: string
          size: number
        }
        Update: {
          content_type?: string
          file_name?: string
          id?: string
          path?: string
          position?: number
          publication_id?: string
          size?: number
        }
        Relationships: [
          {
            foreignKeyName: 'publication_attachments_publication_id_fkey'
            columns: ['publication_id']
            isOneToOne: false
            referencedRelation: 'publications'
            referencedColumns: ['id']
          },
        ]
      }
      publications: {
        Row: {
          author_id: string | null
          category: string
          content: NonNullable<Json>
          cover_url: string | null
          created_at: string
          discussion_enabled: boolean
          excerpt: string
          id: string
          published_at: string | null
          search_text: string
          show_author: boolean
          status: string
          summary: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          category: string
          content: NonNullable<Json>
          cover_url?: string | null
          created_at?: string
          discussion_enabled?: boolean
          excerpt: string
          id?: string
          published_at?: string | null
          search_text: string
          show_author?: boolean
          status: string
          summary?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          category?: string
          content?: NonNullable<Json>
          cover_url?: string | null
          created_at?: string
          discussion_enabled?: boolean
          excerpt?: string
          id?: string
          published_at?: string | null
          search_text?: string
          show_author?: boolean
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'publications_author_id_fkey'
            columns: ['author_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      push_deliveries: {
        Row: {
          attempts: number
          claim_until: string | null
          created_at: string
          expired_at: string | null
          failed_at: string | null
          id: string
          last_status: number | null
          next_attempt_at: string
          outbox_id: string
          sent_at: string | null
          subscription_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claim_until?: string | null
          created_at?: string
          expired_at?: string | null
          failed_at?: string | null
          id?: string
          last_status?: number | null
          next_attempt_at?: string
          outbox_id: string
          sent_at?: string | null
          subscription_id: string
        }
        Update: {
          attempts?: number
          claim_until?: string | null
          created_at?: string
          expired_at?: string | null
          failed_at?: string | null
          id?: string
          last_status?: number | null
          next_attempt_at?: string
          outbox_id?: string
          sent_at?: string | null
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'push_deliveries_outbox_id_fkey'
            columns: ['outbox_id']
            isOneToOne: false
            referencedRelation: 'push_outbox'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'push_deliveries_subscription_id_fkey'
            columns: ['subscription_id']
            isOneToOne: false
            referencedRelation: 'push_subscriptions'
            referencedColumns: ['id']
          },
        ]
      }
      push_outbox: {
        Row: {
          category: string
          created_at: string
          id: string
          recipient_id: string
          source_id: string
          source_kind: string
          target_id: string
          target_kind: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          recipient_id: string
          source_id: string
          source_kind: string
          target_id: string
          target_kind: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          recipient_id?: string
          source_id?: string
          source_kind?: string
          target_id?: string
          target_kind?: string
        }
        Relationships: [
          {
            foreignKeyName: 'push_outbox_recipient_id_fkey'
            columns: ['recipient_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      push_preferences: {
        Row: {
          events: boolean
          news: boolean
          personal: boolean
          updated_at: string
          user_id: string
          votes: boolean
        }
        ComputedFields: never
        Insert: {
          events?: boolean
          news?: boolean
          personal?: boolean
          updated_at?: string
          user_id: string
          votes?: boolean
        }
        Update: {
          events?: boolean
          news?: boolean
          personal?: boolean
          updated_at?: string
          user_id?: string
          votes?: boolean
        }
        Relationships: [
          {
            foreignKeyName: 'push_preferences_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'push_subscriptions_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: number
          target_id: string | null
          target_kind: string
          tournament_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          target_id?: string | null
          target_kind: string
          tournament_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          target_id?: string | null
          target_kind?: string
          tournament_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_audit_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_audit_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_broadcast_messages: {
        Row: {
          body: string
          channel: string
          chat_id: number
          choosing: boolean
          decided: boolean
          id: string
          media: string | null
          message_id: string
          recipient_id: number
          revision: number
          subject: string
          tournament_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          channel: string
          chat_id: number
          choosing?: boolean
          decided?: boolean
          id?: string
          media?: string | null
          message_id: string
          recipient_id: number
          revision?: number
          subject: string
          tournament_id: string
          user_id: string
        }
        Update: {
          body?: string
          channel?: string
          chat_id?: number
          choosing?: boolean
          decided?: boolean
          id?: string
          media?: string | null
          message_id?: string
          recipient_id?: number
          revision?: number
          subject?: string
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_broadcast_messages_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_broadcast_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_disputes: {
        Row: {
          created_at: string
          id: string
          match_id: string
          opened_by: string
          reason: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          state: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          match_id: string
          opened_by: string
          reason: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          state?: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          id?: string
          match_id?: string
          opened_by?: string
          reason?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          state?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_disputes_opened_by_fkey'
            columns: ['opened_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_disputes_resolved_by_fkey'
            columns: ['resolved_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_disputes_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_disputes_tournament_id_match_id_fkey'
            columns: ['tournament_id', 'match_id']
            isOneToOne: false
            referencedRelation: 'pvp_matches'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_draft_picks: {
        Row: {
          id: string
          picked_at: string
          picked_by: string
          profile_id: string
          team_id: string
          tournament_id: string
          turn_no: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          picked_at?: string
          picked_by: string
          profile_id: string
          team_id: string
          tournament_id: string
          turn_no: number
        }
        Update: {
          id?: string
          picked_at?: string
          picked_by?: string
          profile_id?: string
          team_id?: string
          tournament_id?: string
          turn_no?: number
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_draft_picks_picked_by_fkey'
            columns: ['picked_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_draft_picks_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_draft_picks_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_draft_picks_tournament_id_team_id_fkey'
            columns: ['tournament_id', 'team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_match_lineups: {
        Row: {
          id: string
          match_id: string
          profile_id: string
          recorded_at: string
          team_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          match_id: string
          profile_id: string
          recorded_at?: string
          team_id: string
        }
        Update: {
          id?: string
          match_id?: string
          profile_id?: string
          recorded_at?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_match_lineups_match_id_fkey'
            columns: ['match_id']
            isOneToOne: false
            referencedRelation: 'pvp_matches'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_match_lineups_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_match_lineups_team_id_fkey'
            columns: ['team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_matches: {
        Row: {
          approved_at: string | null
          best_of: number
          created_at: string
          id: string
          judge_id: string | null
          match_no: number
          round_no: number
          scheduled_at: string | null
          stage: string
          started_at: string | null
          status: string
          team_a_id: string | null
          team_a_ready_at: string | null
          team_b_id: string | null
          team_b_ready_at: string | null
          technical_reason: string | null
          tournament_id: string
          version: number
          winner_team_id: string | null
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          best_of?: number
          created_at?: string
          id?: string
          judge_id?: string | null
          match_no: number
          round_no: number
          scheduled_at?: string | null
          stage: string
          started_at?: string | null
          status?: string
          team_a_id?: string | null
          team_a_ready_at?: string | null
          team_b_id?: string | null
          team_b_ready_at?: string | null
          technical_reason?: string | null
          tournament_id: string
          version?: number
          winner_team_id?: string | null
        }
        Update: {
          approved_at?: string | null
          best_of?: number
          created_at?: string
          id?: string
          judge_id?: string | null
          match_no?: number
          round_no?: number
          scheduled_at?: string | null
          stage?: string
          started_at?: string | null
          status?: string
          team_a_id?: string | null
          team_a_ready_at?: string | null
          team_b_id?: string | null
          team_b_ready_at?: string | null
          technical_reason?: string | null
          tournament_id?: string
          version?: number
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_matches_judge_id_fkey'
            columns: ['judge_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_matches_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_matches_tournament_id_team_a_id_fkey'
            columns: ['tournament_id', 'team_a_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
          {
            foreignKeyName: 'pvp_matches_tournament_id_team_b_id_fkey'
            columns: ['tournament_id', 'team_b_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
          {
            foreignKeyName: 'pvp_matches_tournament_id_winner_team_id_fkey'
            columns: ['tournament_id', 'winner_team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_mpi_formula_configs: {
        Row: {
          class_baselines: NonNullable<Json>
          created_at: string
          formula_version: string
          updated_at: string
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          class_baselines?: NonNullable<Json>
          created_at?: string
          formula_version: string
          updated_at?: string
          weights: NonNullable<Json>
        }
        Update: {
          class_baselines?: NonNullable<Json>
          created_at?: string
          formula_version?: string
          updated_at?: string
          weights?: NonNullable<Json>
        }
        Relationships: []
      }
      pvp_player_results: {
        Row: {
          created_at: string
          id: string
          place: number
          profile_id: string
          team_id: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          place: number
          profile_id: string
          team_id: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          id?: string
          place?: number
          profile_id?: string
          team_id?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_player_results_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_player_results_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_player_results_tournament_id_team_id_fkey'
            columns: ['tournament_id', 'team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_registrations: {
        Row: {
          character_class: string
          character_name: string
          checked_in_at: string | null
          consented_at: string
          created_at: string
          id: string
          mpi_snapshot: Json | null
          profile_id: string
          role_preference: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          character_class: string
          character_name: string
          checked_in_at?: string | null
          consented_at?: string
          created_at?: string
          id?: string
          mpi_snapshot?: Json | null
          profile_id: string
          role_preference?: string | null
          tournament_id: string
        }
        Update: {
          character_class?: string
          character_name?: string
          checked_in_at?: string | null
          consented_at?: string
          created_at?: string
          id?: string
          mpi_snapshot?: Json | null
          profile_id?: string
          role_preference?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_registrations_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_registrations_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_rewards: {
        Row: {
          awarded_at: string | null
          awarded_by: string | null
          created_at: string
          description: string
          distribution: string
          id: string
          place: number
          profile_id: string | null
          quantity: number
          received_at: string | null
          received_by: string | null
          reward_kind: string
          team_id: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string | null
          awarded_by?: string | null
          created_at?: string
          description: string
          distribution?: string
          id?: string
          place: number
          profile_id?: string | null
          quantity?: number
          received_at?: string | null
          received_by?: string | null
          reward_kind?: string
          team_id?: string | null
          tournament_id: string
        }
        Update: {
          awarded_at?: string | null
          awarded_by?: string | null
          created_at?: string
          description?: string
          distribution?: string
          id?: string
          place?: number
          profile_id?: string | null
          quantity?: number
          received_at?: string | null
          received_by?: string | null
          reward_kind?: string
          team_id?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_rewards_awarded_by_fkey'
            columns: ['awarded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_rewards_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_rewards_received_by_fkey'
            columns: ['received_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_rewards_team_id_fkey'
            columns: ['team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_rewards_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_round_scores: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          match_id: string
          recorded_by: string
          result: string
          round_no: number
          winner_team_id: string | null
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          match_id: string
          recorded_by: string
          result: string
          round_no: number
          winner_team_id?: string | null
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          match_id?: string
          recorded_by?: string
          result?: string
          round_no?: number
          winner_team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_round_scores_match_id_fkey'
            columns: ['match_id']
            isOneToOne: false
            referencedRelation: 'pvp_matches'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_round_scores_recorded_by_fkey'
            columns: ['recorded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_round_scores_winner_team_id_fkey'
            columns: ['winner_team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_team_members: {
        Row: {
          id: string
          joined_at: string
          position: string
          profile_id: string
          ready: boolean
          team_id: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          joined_at?: string
          position: string
          profile_id: string
          ready?: boolean
          team_id: string
          tournament_id: string
        }
        Update: {
          id?: string
          joined_at?: string
          position?: string
          profile_id?: string
          ready?: boolean
          team_id?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_team_members_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_members_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_members_tournament_id_team_id_fkey'
            columns: ['tournament_id', 'team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_team_requests: {
        Row: {
          created_at: string
          created_by: string
          id: string
          kind: string
          profile_id: string
          requested_position: string
          state: string
          team_id: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          kind: string
          profile_id: string
          requested_position?: string
          state?: string
          team_id: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          profile_id?: string
          requested_position?: string
          state?: string
          team_id?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_team_requests_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_requests_profile_id_fkey'
            columns: ['profile_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_requests_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_requests_tournament_id_team_id_fkey'
            columns: ['tournament_id', 'team_id']
            isOneToOne: false
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_team_results: {
        Row: {
          created_at: string
          id: string
          losses: number
          place: number
          played: number
          points: number
          rounds_lost: number
          rounds_won: number
          team_id: string
          tournament_id: string
          wins: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          losses?: number
          place: number
          played?: number
          points?: number
          rounds_lost?: number
          rounds_won?: number
          team_id: string
          tournament_id: string
          wins?: number
        }
        Update: {
          created_at?: string
          id?: string
          losses?: number
          place?: number
          played?: number
          points?: number
          rounds_lost?: number
          rounds_won?: number
          team_id?: string
          tournament_id?: string
          wins?: number
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_team_results_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_team_results_tournament_id_team_id_fkey'
            columns: ['tournament_id', 'team_id']
            isOneToOne: true
            referencedRelation: 'pvp_teams'
            referencedColumns: ['tournament_id', 'id']
          },
        ]
      }
      pvp_teams: {
        Row: {
          created_at: string
          created_by: string
          id: string
          name: string
          status: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          name: string
          status?: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          status?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_teams_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pvp_teams_tournament_id_fkey'
            columns: ['tournament_id']
            isOneToOne: false
            referencedRelation: 'pvp_tournaments'
            referencedColumns: ['id']
          },
        ]
      }
      pvp_tournaments: {
        Row: {
          check_in_closes_at: string | null
          check_in_opens_at: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          draft_auto_pick: boolean
          draft_captain_order: NonNullable<Json>
          draft_paused_at: string | null
          draft_started_at: string | null
          draft_status: string
          draft_turn_ends_at: string | null
          draft_turn_no: number
          draft_turn_seconds: number
          format: string
          generation_seed: number | null
          id: string
          mpi_snapshot: NonNullable<Json>
          participant_limit: number
          registration_closes_at: string
          require_check_in: boolean
          reserve_slots: number
          settings: NonNullable<Json>
          settings_version: number
          starts_at: string
          state: string
          team_limit: number
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          check_in_closes_at?: string | null
          check_in_opens_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by: string
          draft_auto_pick?: boolean
          draft_captain_order?: NonNullable<Json>
          draft_paused_at?: string | null
          draft_started_at?: string | null
          draft_status?: string
          draft_turn_ends_at?: string | null
          draft_turn_no?: number
          draft_turn_seconds?: number
          format: string
          generation_seed?: number | null
          id?: string
          mpi_snapshot?: NonNullable<Json>
          participant_limit?: number
          registration_closes_at: string
          require_check_in?: boolean
          reserve_slots?: number
          settings?: NonNullable<Json>
          settings_version?: number
          starts_at: string
          state?: string
          team_limit?: number
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          check_in_closes_at?: string | null
          check_in_opens_at?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          draft_auto_pick?: boolean
          draft_captain_order?: NonNullable<Json>
          draft_paused_at?: string | null
          draft_started_at?: string | null
          draft_status?: string
          draft_turn_ends_at?: string | null
          draft_turn_no?: number
          draft_turn_seconds?: number
          format?: string
          generation_seed?: number | null
          id?: string
          mpi_snapshot?: NonNullable<Json>
          participant_limit?: number
          registration_closes_at?: string
          require_check_in?: boolean
          reserve_slots?: number
          settings?: NonNullable<Json>
          settings_version?: number
          starts_at?: string
          state?: string
          team_limit?: number
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: 'pvp_tournaments_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      section_views: {
        Row: {
          section: string
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          section: string
          seen_at: string
          user_id: string
        }
        Update: {
          section?: string
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'section_views_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_announcements: {
        Row: {
          body: string
          created_at: string
          event_id: string
          id: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          event_id: string
          id?: string
          subject?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          event_id?: string
          id?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_announcements_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_event_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          event_id: string
          media: string | null
          message_id: number
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          event_id: string
          media?: string | null
          message_id: number
          sent_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          event_id?: string
          media?: string | null
          message_id?: number
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_event_messages_announcement_id_fkey'
            columns: ['announcement_id']
            isOneToOne: false
            referencedRelation: 'telegram_announcements'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'telegram_event_messages_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'telegram_event_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_link_codes: {
        Row: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        Update: {
          code_hash?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_link_codes_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_links: {
        Row: {
          blocked_at: string | null
          chat_id: number
          display_name: string
          linked_at: string
          telegram_user_id: number
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_at?: string | null
          chat_id: number
          display_name: string
          linked_at?: string
          telegram_user_id: number
          user_id: string
          username?: string | null
        }
        Update: {
          blocked_at?: string | null
          chat_id?: number
          display_name?: string
          linked_at?: string
          telegram_user_id?: number
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_links_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_vote_announcements: {
        Row: {
          body: string
          created_at: string
          id: string
          subject: string | null
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_vote_announcements_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: true
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      telegram_vote_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          media: string | null
          message_id: number
          sent_at: string
          user_id: string
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          media?: string | null
          message_id: number
          sent_at?: string
          user_id: string
          vote_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          media?: string | null
          message_id?: number
          sent_at?: string
          user_id?: string
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'telegram_vote_messages_announcement_id_vote_id_fkey'
            columns: ['announcement_id', 'vote_id']
            isOneToOne: false
            referencedRelation: 'telegram_vote_announcements'
            referencedColumns: ['id', 'vote_id']
          },
          {
            foreignKeyName: 'telegram_vote_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'telegram_vote_messages_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: false
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      user_deletions: {
        Row: {
          cleanup_paths: string[]
          created_at: string
          email: string
          last_error: string | null
          nickname: string
          requested_by: string | null
          stage: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cleanup_paths?: string[]
          created_at?: string
          email: string
          last_error?: string | null
          nickname: string
          requested_by?: string | null
          stage: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cleanup_paths?: string[]
          created_at?: string
          email?: string
          last_error?: string | null
          nickname?: string
          requested_by?: string | null
          stage?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'user_deletions_requested_by_fkey'
            columns: ['requested_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      user_notifications: {
        Row: {
          actor_id: string | null
          body: string
          created_at: string
          id: string
          kind: string
          read_at: string | null
          recipient_id: string
          source_id: string
          source_kind: string
          target_id: string | null
          target_kind: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body?: string
          created_at?: string
          id?: string
          kind: string
          read_at?: string | null
          recipient_id: string
          source_id: string
          source_kind: string
          target_id?: string | null
          target_kind?: string | null
          title: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          created_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          recipient_id?: string
          source_id?: string
          source_kind?: string
          target_id?: string | null
          target_kind?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: 'user_notifications_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'user_notifications_recipient_id_fkey'
            columns: ['recipient_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      vk_announcements: {
        Row: {
          body: string
          created_at: string
          event_id: string
          id: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          event_id: string
          id?: string
          subject?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          event_id?: string
          id?: string
          subject?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'vk_announcements_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      vk_event_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          event_id: string
          media: string | null
          message_id: number
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          event_id: string
          media?: string | null
          message_id: number
          sent_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          event_id?: string
          media?: string | null
          message_id?: number
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'vk_event_messages_announcement_id_fkey'
            columns: ['announcement_id']
            isOneToOne: false
            referencedRelation: 'vk_announcements'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'vk_event_messages_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'vk_event_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      vk_link_codes: {
        Row: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          expires_at: string
          user_id: string
        }
        Update: {
          code_hash?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'vk_link_codes_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      vk_links: {
        Row: {
          blocked_at: string | null
          chat_id: number
          display_name: string
          linked_at: string
          user_id: string
          username: string | null
          vk_user_id: number
        }
        ComputedFields: never
        Insert: {
          blocked_at?: string | null
          chat_id: number
          display_name: string
          linked_at?: string
          user_id: string
          username?: string | null
          vk_user_id: number
        }
        Update: {
          blocked_at?: string | null
          chat_id?: number
          display_name?: string
          linked_at?: string
          user_id?: string
          username?: string | null
          vk_user_id?: number
        }
        Relationships: [
          {
            foreignKeyName: 'vk_links_user_id_fkey'
            columns: ['user_id']
            isOneToOne: true
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      vk_vote_announcements: {
        Row: {
          body: string
          created_at: string
          id: string
          subject: string | null
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          subject?: string | null
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'vk_vote_announcements_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: true
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      vk_vote_messages: {
        Row: {
          announcement_id: string
          chat_id: number
          media: string | null
          message_id: number
          sent_at: string
          user_id: string
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: string
          chat_id: number
          media?: string | null
          message_id: number
          sent_at?: string
          user_id: string
          vote_id: string
        }
        Update: {
          announcement_id?: string
          chat_id?: number
          media?: string | null
          message_id?: number
          sent_at?: string
          user_id?: string
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'vk_vote_messages_announcement_id_vote_id_fkey'
            columns: ['announcement_id', 'vote_id']
            isOneToOne: false
            referencedRelation: 'vk_vote_announcements'
            referencedColumns: ['id', 'vote_id']
          },
          {
            foreignKeyName: 'vk_vote_messages_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'vk_vote_messages_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: false
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      vote_ballots: {
        Row: {
          created_at: string
          id: string
          option_id: string
          updated_at: string
          vote_id: string
          voter_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          option_id: string
          updated_at?: string
          vote_id: string
          voter_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          option_id?: string
          updated_at?: string
          vote_id?: string
          voter_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'vote_ballots_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: false
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'vote_ballots_vote_id_option_id_fkey'
            columns: ['vote_id', 'option_id']
            isOneToOne: false
            referencedRelation: 'vote_options'
            referencedColumns: ['vote_id', 'id']
          },
          {
            foreignKeyName: 'vote_ballots_voter_id_fkey'
            columns: ['voter_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      vote_options: {
        Row: {
          id: string
          label: string
          normalized_label: string
          position: number
          vote_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          label: string
          normalized_label: string
          position: number
          vote_id: string
        }
        Update: {
          id?: string
          label?: string
          normalized_label?: string
          position?: number
          vote_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'vote_options_vote_id_fkey'
            columns: ['vote_id']
            isOneToOne: false
            referencedRelation: 'votes'
            referencedColumns: ['id']
          },
        ]
      }
      votes: {
        Row: {
          application_id: string | null
          closed_at: string | null
          closed_by: string | null
          context: string
          created_at: string
          created_by: string | null
          id: string
          is_public: boolean
          kind: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          context?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_public?: boolean
          kind: string
          title: string
          updated_at?: string
        }
        Update: {
          application_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          context?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_public?: boolean
          kind?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'votes_application_id_fkey'
            columns: ['application_id']
            isOneToOne: false
            referencedRelation: 'join_applications'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'votes_closed_by_fkey'
            columns: ['closed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'votes_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      pvp_sync_draft_cron: {
        Args: Record<PropertyKey, never>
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'app'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] &
        DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] &
        DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  app: {
    Enums: {},
  },
} as const
