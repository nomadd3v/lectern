// Library module: types.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  lectern: {
    Tables: {
      ai_usage_log: {
        Row: {
          calls: number
          cost_usd: number
          course_id: string | null
          created_at: string
          deleted_at: string | null
          id: string
          input_chars: number
          input_tokens: number
          model: string | null
          ok: boolean
          output_tokens: number
          task: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calls?: number
          cost_usd?: number
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          input_chars?: number
          input_tokens?: number
          model?: string | null
          ok?: boolean
          output_tokens?: number
          task: string
          tenant_id?: string
          user_id?: string
        }
        Update: {
          calls?: number
          cost_usd?: number
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          input_chars?: number
          input_tokens?: number
          model?: string | null
          ok?: boolean
          output_tokens?: number
          task?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_sends: {
        Row: {
          announcement: string
          email: string
          id: string
          sent_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          announcement: string
          email: string
          id?: string
          sent_at?: string
          tenant_id: string
        }
        Update: {
          announcement?: string
          email?: string
          id?: string
          sent_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          author_id: string
          body_md: string
          course_id: string | null
          created_at: string
          deleted_at: string | null
          id: string
          tenant_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body_md?: string
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          tenant_id?: string
          title: string
        }
        Update: {
          author_id?: string
          body_md?: string
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          tenant_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcements_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "announcements_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "announcements_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "announcements_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      applications: {
        Row: {
          answers: NonNullable<Json>
          created_at: string
          decided_at: string | null
          decided_by: string | null
          deleted_at: string | null
          education_level: string | null
          email: string | null
          full_name: string | null
          heard_about: string | null
          id: string
          source: string | null
          status: string
          submitted_at: string | null
          tenant_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          deleted_at?: string | null
          education_level?: string | null
          email?: string | null
          full_name?: string | null
          heard_about?: string | null
          id?: string
          source?: string | null
          status?: string
          submitted_at?: string | null
          tenant_id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          deleted_at?: string | null
          education_level?: string | null
          email?: string | null
          full_name?: string | null
          heard_about?: string | null
          id?: string
          source?: string | null
          status?: string
          submitted_at?: string | null
          tenant_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "applications_decided_by_fkey"
            columns: ["decided_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "applications_decided_by_fkey"
            columns: ["decided_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "applications_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_user_id_fkey"
            columns: ["user_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "applications_user_id_fkey"
            columns: ["user_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      assignment_answer_keys: {
        Row: {
          answer_key_md: string
          assignment_id: string
          created_at: string
          key_json: Json | null
          preset_key: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          answer_key_md: string
          assignment_id: string
          created_at?: string
          key_json?: Json | null
          preset_key?: string | null
          tenant_id?: string
        }
        Update: {
          answer_key_md?: string
          assignment_id?: string
          created_at?: string
          key_json?: Json | null
          preset_key?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignment_answer_keys_assignment_fkey"
            columns: ["assignment_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "assignment_answer_keys_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          category_id: string | null
          course_id: string
          created_at: string
          deleted_at: string | null
          due_at: string | null
          id: string
          instructions_md: string
          is_required_for_completion: boolean
          points_possible: number
          tenant_id: string
          title: string
          updated_at: string
          worksheet_form: Json | null
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          course_id: string
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          instructions_md?: string
          is_required_for_completion?: boolean
          points_possible?: number
          tenant_id?: string
          title: string
          updated_at?: string
          worksheet_form?: Json | null
        }
        Update: {
          category_id?: string | null
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          id?: string
          instructions_md?: string
          is_required_for_completion?: boolean
          points_possible?: number
          tenant_id?: string
          title?: string
          updated_at?: string
          worksheet_form?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "assignments_category_id_fkey"
            columns: ["category_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "grade_categories"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "assignments_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "assignments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cohorts: {
        Row: {
          created_at: string
          deleted_at: string | null
          ends_on: string | null
          id: string
          name: string
          sort_order: number
          starts_on: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          ends_on?: string | null
          id?: string
          name: string
          sort_order?: number
          starts_on?: string | null
          tenant_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          ends_on?: string | null
          id?: string
          name?: string
          sort_order?: number
          starts_on?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cohorts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      course_excerpts: {
        Row: {
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          source: string | null
          tenant_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          source?: string | null
          tenant_id?: string
          text: string
        }
        Update: {
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          source?: string | null
          tenant_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_excerpts_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "course_excerpts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      course_resources: {
        Row: {
          author: string | null
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type: string | null
          pdf_rendition_path: string | null
          requirement: string
          size_bytes: number | null
          sort_order: number
          storage_path: string | null
          tenant_id: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type?: string | null
          pdf_rendition_path?: string | null
          requirement?: string
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title: string
          url?: string | null
        }
        Update: {
          author?: string | null
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type?: string | null
          pdf_rendition_path?: string | null
          requirement?: string
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "course_resources_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "course_resources_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          billing_enabled: boolean
          cohort_id: string | null
          course_fee_cents: number | null
          created_at: string
          curriculum_preset: string | null
          deleted_at: string | null
          description: string
          ends_on: string | null
          id: string
          instructor_id: string
          lecturer_name: string | null
          pass_threshold_pct: number
          sort_order: number
          starts_on: string | null
          status: Database["lectern"]["Enums"]["course_status"]
          tenant_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_enabled?: boolean
          cohort_id?: string | null
          course_fee_cents?: number | null
          created_at?: string
          curriculum_preset?: string | null
          deleted_at?: string | null
          description?: string
          ends_on?: string | null
          id?: string
          instructor_id: string
          lecturer_name?: string | null
          pass_threshold_pct?: number
          sort_order?: number
          starts_on?: string | null
          status?: Database["lectern"]["Enums"]["course_status"]
          tenant_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          billing_enabled?: boolean
          cohort_id?: string | null
          course_fee_cents?: number | null
          created_at?: string
          curriculum_preset?: string | null
          deleted_at?: string | null
          description?: string
          ends_on?: string | null
          id?: string
          instructor_id?: string
          lecturer_name?: string | null
          pass_threshold_pct?: number
          sort_order?: number
          starts_on?: string | null
          status?: Database["lectern"]["Enums"]["course_status"]
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_cohort_id_fkey"
            columns: ["cohort_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "courses_instructor_id_fkey"
            columns: ["instructor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "courses_instructor_id_fkey"
            columns: ["instructor_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "courses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      dev_ai_log: {
        Row: {
          actions: NonNullable<Json>
          author_id: string
          created_at: string
          deleted_at: string | null
          id: string
          prompt: string
          reply: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          actions?: NonNullable<Json>
          author_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          prompt: string
          reply?: string | null
          tenant_id?: string
        }
        Update: {
          actions?: NonNullable<Json>
          author_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          prompt?: string
          reply?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dev_ai_log_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "dev_ai_log_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "dev_ai_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      discussion_replies: {
        Row: {
          author_id: string
          body_json: Json | null
          body_md: string
          created_at: string
          deleted_at: string | null
          id: string
          parent_reply_id: string | null
          tenant_id: string
          thread_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body_json?: Json | null
          body_md: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          parent_reply_id?: string | null
          tenant_id?: string
          thread_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body_json?: Json | null
          body_md?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          parent_reply_id?: string | null
          tenant_id?: string
          thread_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "discussion_replies_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_replies_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_replies_parent_reply_id_fkey"
            columns: ["parent_reply_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "discussion_replies"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_replies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discussion_replies_thread_id_fkey"
            columns: ["thread_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "discussion_threads"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      discussion_threads: {
        Row: {
          author_id: string
          body_json: Json | null
          body_md: string
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          pinned: boolean
          tenant_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body_json?: Json | null
          body_md: string
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          pinned?: boolean
          tenant_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          body_json?: Json | null
          body_md?: string
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          pinned?: boolean
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "discussion_threads_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_threads_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_threads_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "discussion_threads_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      drip_sends: {
        Row: {
          id: string
          lead_id: string
          lead_kind: string
          sent_at: string
          step: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lead_id: string
          lead_kind: string
          sent_at?: string
          step: number
          tenant_id: string
        }
        Update: {
          id?: string
          lead_id?: string
          lead_kind?: string
          sent_at?: string
          step?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "drip_sends_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      email_suppressions: {
        Row: {
          created_at: string
          email: string
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          reason?: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          email?: string
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_suppressions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          completed_at: string | null
          completion_override_by: string | null
          completion_override_reason: string | null
          course_id: string
          created_at: string
          enrolled_by: string | null
          id: string
          pace: string | null
          start_on: string | null
          status: Database["lectern"]["Enums"]["enrollment_status"]
          student_id: string
          tenant_id: string
          tier: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completion_override_by?: string | null
          completion_override_reason?: string | null
          course_id: string
          created_at?: string
          enrolled_by?: string | null
          id?: string
          pace?: string | null
          start_on?: string | null
          status?: Database["lectern"]["Enums"]["enrollment_status"]
          student_id: string
          tenant_id?: string
          tier?: string | null
        }
        Update: {
          completed_at?: string | null
          completion_override_by?: string | null
          completion_override_reason?: string | null
          course_id?: string
          created_at?: string
          enrolled_by?: string | null
          id?: string
          pace?: string | null
          start_on?: string | null
          status?: Database["lectern"]["Enums"]["enrollment_status"]
          student_id?: string
          tenant_id?: string
          tier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_completion_override_by_fkey"
            columns: ["completion_override_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_completion_override_by_fkey"
            columns: ["completion_override_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_enrolled_by_fkey"
            columns: ["enrolled_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_enrolled_by_fkey"
            columns: ["enrolled_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "enrollments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          author_id: string
          created_at: string
          deleted_at: string | null
          id: string
          kind: string
          message: string
          page_path: string | null
          tenant_id: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: string
          message: string
          page_path?: string | null
          tenant_id?: string
          user_agent?: string | null
        }
        Update: {
          author_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: string
          message?: string
          page_path?: string | null
          tenant_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedback_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "feedback_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "feedback_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      grade_categories: {
        Row: {
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          name: string
          sort_order: number
          tenant_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          name: string
          sort_order?: number
          tenant_id?: string
          weight?: number
        }
        Update: {
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          name?: string
          sort_order?: number
          tenant_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "grade_categories_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "grade_categories_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      grade_scale_bands: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          letter: string
          min_pct: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          letter: string
          min_pct: number
          tenant_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          letter?: string
          min_pct?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "grade_scale_bands_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      info_requests: {
        Row: {
          consented_at: string
          created_at: string
          deleted_at: string | null
          email: string
          event_id: string | null
          full_name: string
          id: string
          phone: string | null
          source: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          consented_at?: string
          created_at?: string
          deleted_at?: string | null
          email: string
          event_id?: string | null
          full_name: string
          id?: string
          phone?: string | null
          source?: string | null
          tenant_id?: string
        }
        Update: {
          consented_at?: string
          created_at?: string
          deleted_at?: string | null
          email?: string
          event_id?: string | null
          full_name?: string
          id?: string
          phone?: string | null
          source?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "info_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_attachments: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          lesson_id: string
          mime_type: string | null
          pdf_rendition_path: string | null
          size_bytes: number | null
          sort_order: number
          storage_path: string | null
          tenant_id: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          lesson_id: string
          mime_type?: string | null
          pdf_rendition_path?: string | null
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title: string
          url?: string | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["lectern"]["Enums"]["attachment_kind"]
          lesson_id?: string
          mime_type?: string | null
          pdf_rendition_path?: string | null
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lesson_attachments_lesson_id_fkey"
            columns: ["lesson_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "lesson_attachments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_completions: {
        Row: {
          completed_at: string
          lesson_id: string
          student_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          lesson_id: string
          student_id: string
          tenant_id?: string
        }
        Update: {
          completed_at?: string
          lesson_id?: string
          student_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_completions_lesson_id_fkey"
            columns: ["lesson_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "lesson_completions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "lesson_completions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "lesson_completions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_notes: {
        Row: {
          body_json: Json | null
          body_md: string
          created_at: string
          deleted_at: string | null
          id: string
          lesson_id: string
          student_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_json?: Json | null
          body_md?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          lesson_id: string
          student_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          body_json?: Json | null
          body_md?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          lesson_id?: string
          student_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_notes_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_notes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_notes_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_notes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          content_md: string
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          live_at: string | null
          live_url: string | null
          published_at: string | null
          recording_url: string | null
          section_title: string | null
          sort_order: number
          stream_video_uid: string | null
          tenant_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content_md?: string
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          live_at?: string | null
          live_url?: string | null
          published_at?: string | null
          recording_url?: string | null
          section_title?: string | null
          sort_order?: number
          stream_video_uid?: string | null
          tenant_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          content_md?: string
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          live_at?: string | null
          live_url?: string | null
          published_at?: string | null
          recording_url?: string | null
          section_title?: string | null
          sort_order?: number
          stream_video_uid?: string | null
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lessons_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "lessons_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      link_hits: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          referrer: string | null
          slug: string
          tenant_id: string
          user_agent: string | null
          variant: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          referrer?: string | null
          slug: string
          tenant_id?: string
          user_agent?: string | null
          variant?: string | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          referrer?: string | null
          slug?: string
          tenant_id?: string
          user_agent?: string | null
          variant?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "link_hits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      managed_page_versions: {
        Row: {
          author_id: string | null
          content: NonNullable<Json>
          created_at: string
          id: string
          note: string | null
          slug: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          content: NonNullable<Json>
          created_at?: string
          id?: string
          note?: string | null
          slug: string
          tenant_id?: string
        }
        Update: {
          author_id?: string | null
          content?: NonNullable<Json>
          created_at?: string
          id?: string
          note?: string | null
          slug?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "managed_page_versions_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "managed_page_versions_author_id_fkey"
            columns: ["author_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "managed_page_versions_slug_fkey"
            columns: ["tenant_id", "slug"]
            isOneToOne: false
            referencedRelation: "managed_pages"
            referencedColumns: ["tenant_id", "slug"]
          },
          {
            foreignKeyName: "managed_page_versions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      managed_pages: {
        Row: {
          content: NonNullable<Json>
          slug: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          slug: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: NonNullable<Json>
          slug?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "managed_pages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "managed_pages_updated_by_fkey"
            columns: ["updated_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "managed_pages_updated_by_fkey"
            columns: ["updated_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      manual_grade_items: {
        Row: {
          category_id: string | null
          course_id: string
          created_at: string
          deleted_at: string | null
          id: string
          points_possible: number
          sort_order: number
          tenant_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          course_id: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          points_possible?: number
          sort_order?: number
          tenant_id?: string
          title: string
        }
        Update: {
          category_id?: string | null
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          points_possible?: number
          sort_order?: number
          tenant_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "manual_grade_items_category_id_fkey"
            columns: ["category_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "grade_categories"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grade_items_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grade_items_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      manual_grades: {
        Row: {
          feedback: string | null
          graded_at: string | null
          graded_by: string | null
          id: string
          item_id: string
          score: number | null
          student_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          feedback?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          item_id: string
          score?: number | null
          student_id: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          feedback?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          item_id?: string
          score?: number | null
          student_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "manual_grades_graded_by_fkey"
            columns: ["graded_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grades_graded_by_fkey"
            columns: ["graded_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grades_item_id_fkey"
            columns: ["item_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "manual_grade_items"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grades_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grades_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "manual_grades_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_events: {
        Row: {
          channel: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          email: string
          id: string
          kind: string
          note: string | null
          occurred_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          channel?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          email: string
          id?: string
          kind: string
          note?: string | null
          occurred_at?: string
          tenant_id?: string
        }
        Update: {
          channel?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          email?: string
          id?: string
          kind?: string
          note?: string | null
          occurred_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string
          id: string
          role: Database["lectern"]["Enums"]["user_role"]
          status: Database["lectern"]["Enums"]["approval_status"]
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name: string
          id: string
          role?: Database["lectern"]["Enums"]["user_role"]
          status?: Database["lectern"]["Enums"]["approval_status"]
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          role?: Database["lectern"]["Enums"]["user_role"]
          status?: Database["lectern"]["Enums"]["approval_status"]
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_answers: {
        Row: {
          correct_option_id: string
          question_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          correct_option_id: string
          question_id: string
          tenant_id?: string
        }
        Update: {
          correct_option_id?: string
          question_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_answers_correct_option_id_fkey"
            columns: ["correct_option_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "quiz_options"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_answers_question_id_fkey"
            columns: ["question_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "quiz_questions"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_answers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_attempts: {
        Row: {
          answers: NonNullable<Json>
          attempt_number: number
          id: string
          quiz_id: string
          score: number
          student_id: string
          submitted_at: string
          tenant_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          answers: NonNullable<Json>
          attempt_number: number
          id?: string
          quiz_id: string
          score: number
          student_id: string
          submitted_at?: string
          tenant_id?: string
          total: number
        }
        Update: {
          answers?: NonNullable<Json>
          attempt_number?: number
          id?: string
          quiz_id?: string
          score?: number
          student_id?: string
          submitted_at?: string
          tenant_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_quiz_id_fkey"
            columns: ["quiz_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_attempts_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_attempts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_options: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          label: string
          question_id: string
          sort_order: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          label: string
          question_id: string
          sort_order?: number
          tenant_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          label?: string
          question_id?: string
          sort_order?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_options_question_id_fkey"
            columns: ["question_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "quiz_questions"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_options_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_questions: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["lectern"]["Enums"]["question_kind"]
          prompt: string
          quiz_id: string
          sort_order: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["lectern"]["Enums"]["question_kind"]
          prompt: string
          quiz_id: string
          sort_order?: number
          tenant_id?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["lectern"]["Enums"]["question_kind"]
          prompt?: string
          quiz_id?: string
          sort_order?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_quiz_id_fkey"
            columns: ["quiz_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quiz_questions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          attempt_limit: number
          category_id: string | null
          course_id: string
          created_at: string
          deleted_at: string | null
          description: string
          id: string
          is_required_for_completion: boolean
          published_at: string | null
          shuffle_choices: boolean
          tenant_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_limit?: number
          category_id?: string | null
          course_id: string
          created_at?: string
          deleted_at?: string | null
          description?: string
          id?: string
          is_required_for_completion?: boolean
          published_at?: string | null
          shuffle_choices?: boolean
          tenant_id?: string
          title: string
          updated_at?: string
        }
        Update: {
          attempt_limit?: number
          category_id?: string | null
          course_id?: string
          created_at?: string
          deleted_at?: string | null
          description?: string
          id?: string
          is_required_for_completion?: boolean
          published_at?: string | null
          shuffle_choices?: boolean
          tenant_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_category_id_fkey"
            columns: ["category_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "grade_categories"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quizzes_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "quizzes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          hits: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          hits?: number
          key: string
          window_start: string
        }
        Update: {
          hits?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      registration_payments: {
        Row: {
          admin_fee_cents: number
          amount_cents: number
          course_id: string | null
          created_at: string
          currency: string
          deleted_at: string | null
          funded_by: string
          id: string
          instalment_no: number | null
          kind: string
          lessons_through: number | null
          paid_at: string | null
          payarc_charge_id: string | null
          payarc_order_id: string | null
          period: string | null
          plan: string | null
          plan_id: string | null
          status: string
          student_id: string
          tenant_id: string
          terms_accepted_at: string | null
          tier: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_fee_cents?: number
          amount_cents: number
          course_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          funded_by?: string
          id?: string
          instalment_no?: number | null
          kind: string
          lessons_through?: number | null
          paid_at?: string | null
          payarc_charge_id?: string | null
          payarc_order_id?: string | null
          period?: string | null
          plan?: string | null
          plan_id?: string | null
          status?: string
          student_id: string
          tenant_id?: string
          terms_accepted_at?: string | null
          tier?: string | null
          updated_at?: string
        }
        Update: {
          admin_fee_cents?: number
          amount_cents?: number
          course_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          funded_by?: string
          id?: string
          instalment_no?: number | null
          kind?: string
          lessons_through?: number | null
          paid_at?: string | null
          payarc_charge_id?: string | null
          payarc_order_id?: string | null
          period?: string | null
          plan?: string | null
          plan_id?: string | null
          status?: string
          student_id?: string
          tenant_id?: string
          terms_accepted_at?: string | null
          tier?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "registration_payments_course_id_fkey"
            columns: ["course_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "registration_payments_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "registration_payments_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "registration_payments_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      seminary_pages: {
        Row: {
          content_md: string
          slug: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          content_md?: string
          slug: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          content_md?: string
          slug?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seminary_pages_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      seminary_resources: {
        Row: {
          author: string | null
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type: string | null
          pdf_rendition_path: string | null
          size_bytes: number | null
          sort_order: number
          storage_path: string | null
          tenant_id: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type?: string | null
          pdf_rendition_path?: string | null
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title: string
          url?: string | null
        }
        Update: {
          author?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["lectern"]["Enums"]["attachment_kind"]
          mime_type?: string | null
          pdf_rendition_path?: string | null
          size_bytes?: number | null
          sort_order?: number
          storage_path?: string | null
          tenant_id?: string
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seminary_resources_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      student_billing: {
        Row: {
          classification: string
          created_at: string
          deleted_at: string | null
          id: string
          monthly_rate_override_cents: number | null
          note: string | null
          payarc_plan_id: string | null
          set_by: string | null
          student_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          classification?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          monthly_rate_override_cents?: number | null
          note?: string | null
          payarc_plan_id?: string | null
          set_by?: string | null
          student_id: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          classification?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          monthly_rate_override_cents?: number | null
          note?: string | null
          payarc_plan_id?: string | null
          set_by?: string | null
          student_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_billing_set_by_fkey"
            columns: ["set_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "student_billing_set_by_fkey"
            columns: ["set_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "student_billing_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "student_billing_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "student_billing_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      submissions: {
        Row: {
          assignment_id: string
          body_text: string | null
          created_at: string
          feedback: string | null
          file_path: string | null
          graded_at: string | null
          graded_by: string | null
          id: string
          score: number | null
          student_id: string
          submitted_at: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          body_text?: string | null
          created_at?: string
          feedback?: string | null
          file_path?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          score?: number | null
          student_id: string
          submitted_at?: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          assignment_id?: string
          body_text?: string | null
          created_at?: string
          feedback?: string | null
          file_path?: string | null
          graded_at?: string | null
          graded_by?: string | null
          id?: string
          score?: number | null
          student_id?: string
          submitted_at?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "submissions_assignment_id_fkey"
            columns: ["assignment_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "submissions_graded_by_fkey"
            columns: ["graded_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "submissions_graded_by_fkey"
            columns: ["graded_by", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "submissions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "submissions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "submissions_tenant_id_fkey"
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
          default_curriculum_preset: string | null
          deleted_at: string | null
          features: NonNullable<Json>
          hosts: string[]
          id: string
          name: string
          processor: string
          slug: string
          theme: NonNullable<Json>
          vocabulary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_curriculum_preset?: string | null
          deleted_at?: string | null
          features?: NonNullable<Json>
          hosts?: string[]
          id?: string
          name: string
          processor?: string
          slug: string
          theme?: NonNullable<Json>
          vocabulary?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          default_curriculum_preset?: string | null
          deleted_at?: string | null
          features?: NonNullable<Json>
          hosts?: string[]
          id?: string
          name?: string
          processor?: string
          slug?: string
          theme?: NonNullable<Json>
          vocabulary?: NonNullable<Json>
        }
        Relationships: []
      }
      tuition_elections: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          method: string
          monthly_rate_cents: number | null
          months: number | null
          net_total_cents: number
          note: string | null
          plan_id: string
          status: string
          student_id: string
          tenant_id: string
          term_years: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          method: string
          monthly_rate_cents?: number | null
          months?: number | null
          net_total_cents: number
          note?: string | null
          plan_id: string
          status?: string
          student_id: string
          tenant_id?: string
          term_years: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          method?: string
          monthly_rate_cents?: number | null
          months?: number | null
          net_total_cents?: number
          note?: string | null
          plan_id?: string
          status?: string
          student_id?: string
          tenant_id?: string
          term_years?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tuition_elections_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tuition_elections_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tuition_elections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tuition_subscriptions: {
        Row: {
          cancel_reason: string | null
          canceled_at: string | null
          created_at: string
          currency: string
          deleted_at: string | null
          ends_at: string | null
          id: string
          monthly_rate_cents: number
          months: number
          payarc_customer_id: string | null
          payarc_plan_id: string | null
          payarc_subscription_id: string | null
          plan_id: string
          started_at: string | null
          status: string
          student_id: string
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          canceled_at?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          ends_at?: string | null
          id?: string
          monthly_rate_cents: number
          months: number
          payarc_customer_id?: string | null
          payarc_plan_id?: string | null
          payarc_subscription_id?: string | null
          plan_id: string
          started_at?: string | null
          status?: string
          student_id: string
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          cancel_reason?: string | null
          canceled_at?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          ends_at?: string | null
          id?: string
          monthly_rate_cents?: number
          months?: number
          payarc_customer_id?: string | null
          payarc_plan_id?: string | null
          payarc_subscription_id?: string | null
          plan_id?: string
          started_at?: string | null
          status?: string
          student_id?: string
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tuition_subscriptions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tuition_subscriptions_student_id_fkey"
            columns: ["student_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "tuition_subscriptions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      worksheet_responses: {
        Row: {
          answers: NonNullable<Json>
          assignment_id: string
          attempt: number
          created_at: string
          id: string
          result: Json | null
          student_id: string
          submitted_at: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          assignment_id: string
          attempt?: number
          created_at?: string
          id?: string
          result?: Json | null
          student_id?: string
          submitted_at?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          assignment_id?: string
          attempt?: number
          created_at?: string
          id?: string
          result?: Json | null
          student_id?: string
          submitted_at?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "worksheet_responses_assignment_fkey"
            columns: ["assignment_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id", "tenant_id"]
          },
          {
            foreignKeyName: "worksheet_responses_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "member_directory"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "worksheet_responses_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "worksheet_responses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      member_directory: {
        Row: {
          avatar_url: string | null
          full_name: string | null
          id: string | null
          role: Database["lectern"]["Enums"]["user_role"] | null
          tenant_id: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          full_name?: string | null
          id?: string | null
          role?: Database["lectern"]["Enums"]["user_role"] | null
          tenant_id?: string | null
        }
        Update: {
          avatar_url?: string | null
          full_name?: string | null
          id?: string | null
          role?: Database["lectern"]["Enums"]["user_role"] | null
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      ai_calls_last_24h: { Args: Record<PropertyKey, never>; Returns: number }
      archive_profile: { Args: { p_id: string }; Returns: boolean }
      attribution_by_source: {
        Args: { p_since?: string }
        Returns: {
          accepted: number
          applications: number
          hits: number
          paid_course: number
          paid_registration: number
          source: string
        }[]
      }
      attribution_heard_about: {
        Args: { p_since?: string }
        Returns: {
          applications: number
          heard_about: string
        }[]
      }
      can_access_course: { Args: { cid: string }; Returns: boolean }
      can_browse_course: { Args: { cid: string }; Returns: boolean }
      can_read_course: { Args: { cid: string }; Returns: boolean }
      current_tenant_id: { Args: Record<PropertyKey, never>; Returns: string }
      decide_application: {
        Args: { p_application_id: string; p_decision: string }
        Returns: boolean
      }
      default_tenant_id: { Args: Record<PropertyKey, never>; Returns: string }
      has_completed: { Args: { cid: string }; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_course_instructor: { Args: { cid: string }; Returns: boolean }
      is_enrolled: { Args: { cid: string }; Returns: boolean }
      is_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      member_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["lectern"]["Enums"]["user_role"]
      }
      rate_limit_hit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      record_link_hit: {
        Args: {
          p_referrer?: string
          p_slug: string
          p_user_agent?: string
          p_variant?: string
        }
        Returns: undefined
      }
      request_client_ip: { Args: Record<PropertyKey, never>; Returns: string }
      request_tenant_id: { Args: Record<PropertyKey, never>; Returns: string }
      resolve_tenant: {
        Args: { p_key: string }
        Returns: {
          features: Json
          hosts: string[]
          id: string
          name: string
          processor: string
          slug: string
          theme: Json
          vocabulary: Json
        }[]
      }
      restart_worksheet: { Args: { p_assignment_id: string }; Returns: number }
      restore_profile: { Args: { p_id: string }; Returns: boolean }
      soft_delete: { Args: { p_id: string; p_kind: string }; Returns: boolean }
      submit_info_request: {
        Args: {
          p_consent?: boolean
          p_email: string
          p_event_id?: string
          p_full_name: string
          p_phone?: string
          p_source?: string
        }
        Returns: undefined
      }
      submit_quiz_attempt: {
        Args: { p_answers: Json; p_quiz_id: string }
        Returns: {
          answers: NonNullable<Json>
          attempt_number: number
          id: string
          quiz_id: string
          score: number
          student_id: string
          submitted_at: string
          tenant_id: string
          total: number
        }
        SetofOptions: {
          from: "*"
          to: "quiz_attempts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submit_worksheet: {
        Args: { p_assignment_id: string; p_body_text: string }
        Returns: Json
      }
    }
    Enums: {
      approval_status: "pending" | "approved" | "rejected"
      attachment_kind: "file" | "link"
      course_status: "draft" | "published" | "archived"
      enrollment_status: "active" | "completed" | "dropped"
      question_kind: "multiple_choice" | "true_false"
      user_role: "admin" | "instructor" | "student"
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
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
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
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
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

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  lectern: {
    Enums: {
      approval_status: ["pending", "approved", "rejected"],
      attachment_kind: ["file", "link"],
      course_status: ["draft", "published", "archived"],
      enrollment_status: ["active", "completed", "dropped"],
      question_kind: ["multiple_choice", "true_false"],
      user_role: ["admin", "instructor", "student"],
    },
  },
} as const
