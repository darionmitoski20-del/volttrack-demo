/**
 * Database types for the Supabase client.
 *
 * These are maintained by hand to match the migrations. In a live project you
 * can regenerate them from the running database with:
 *   npm run db:types
 * (see package.json → supabase gen types typescript --local)
 */

export type Role = 'owner' | 'employee';
export type MemberStatus = 'active' | 'inactive' | 'suspended' | 'removed' | 'locked';
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';
export type JobSiteStatus = 'planned' | 'active' | 'paused' | 'completed' | 'archived';
export type TimeEntryStatus = 'active' | 'completed' | 'incomplete' | 'edited';
export type TimesheetStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'exported';

export interface MaterialCategory {
  id: string;
  company_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface Material {
  id: string;
  company_id: string;
  job_site_id: string;
  added_by: string;
  category_id: string | null;
  category_name: string;
  name: string;
  description: string | null;
  quantity: number;
  unit: string;
  price: number | null;
  photo_url: string | null;
  receipt_url: string | null;
  clock_in: string;
  clock_out: string | null;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Company {
  id: string;
  name: string;
  timezone: string;
  address: string | null;
  email: string | null;
  address_line: string | null;
  city: string | null;
  postal_code: string | null;
  phone: string | null;
  auto_submit_day: number | null;
  auto_submit_hour: number | null;
  logo_url: string | null;
  ot_multiplier: number;
  mount_standards?: Record<string, string> | null;
  /** Bids feature on (default) or off. Missing until migration 0043 runs, so treat missing as on. */
  bids_enabled?: boolean | null;
  /** Pipe Bender feature on (default) or off. Missing until migration 0048 runs, so treat missing as on. */
  bender_enabled?: boolean | null;
  time_mode?: 'clock' | 'manual' | null;
  overtime_alert_hours: number;
  created_at: string;
  updated_at: string;
}

export interface EmployeeRate {
  id: string;
  company_id: string;
  user_id: string;
  hourly_rate: number;
  updated_at: string;
}

export interface CompanyMember {
  id: string;
  company_id: string;
  user_id: string;
  role: Role;
  status: MemberStatus;
  /** the manager he reports to; empty = straight to the owner */
  manager_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ManagerRow { company_id: string; user_id: string; perms: string[]; all_sites: boolean; created_at: string; updated_at: string }
export interface ManagerSiteRow { company_id: string; user_id: string; job_site_id: string }

export interface EmployeeInvitation {
  id: string;
  company_id: string;
  email: string;
  full_name: string;
  role: Role;
  secure_token: string;
  status: InvitationStatus;
  expires_at: string;
  invited_by: string | null;
  accepted_at: string | null;
  created_at: string;
}

export interface JobSite {
  id: string;
  company_id: string;
  name: string;
  client_name: string | null;
  address: string | null;
  description: string | null;
  status: JobSiteStatus;
  lat?: number | null;
  lng?: number | null;
  estimated_hours: number | null;
  budget_amount: number | null;
  start_date: string | null;
  end_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobSiteAssignment {
  id: string;
  company_id: string;
  job_site_id: string;
  employee_id: string;
  assigned_at: string;
  assigned_by: string | null;
}

export interface TimeEntry {
  id: string;
  company_id: string;
  employee_id: string;
  job_site_id: string;
  clock_in: string;
  clock_out: string | null;
  employee_note: string | null;
  owner_note: string | null;
  /** who corrected the shift (owner or manager) */
  edited_by?: string | null;
  in_lat?: number | null; in_lng?: number | null; in_dist?: number | null;
  out_lat?: number | null; out_lng?: number | null; out_dist?: number | null;
  status: TimeEntryStatus;
  created_at: string;
  updated_at: string;
}

export interface Break {
  id: string;
  company_id: string;
  time_entry_id: string;
  employee_id: string;
  started_at: string;
  ended_at: string | null;
  created_at: string;
}

export interface Timesheet {
  id: string;
  company_id: string;
  employee_id: string;
  week_start: string;
  week_end: string;
  regular_minutes: number;
  overtime_minutes: number;
  status: TimesheetStatus;
  employee_comment: string | null;
  owner_comment: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLog {
  id: string;
  company_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  created_at: string;
}

export interface Notification {
  id: string;
  company_id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  /** where a tap leads, without /app or /me in front */
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
}

export type ChatChannelType = 'dm' | 'group';

export interface ChatChannel {
  id: string;
  company_id: string;
  type: ChatChannelType;
  name: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatChannelMember {
  id: string;
  channel_id: string;
  user_id: string;
  joined_at: string;
  last_read_at: string;
}

export type AttachmentType = 'image' | 'file';

export interface ChatMessage {
  id: string;
  channel_id: string;
  sender_id: string;
  content: string;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_type: AttachmentType | null;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface ChatReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface InvitationPreview {
  valid: boolean;
  reason: string;
  email?: string;
  full_name?: string;
  company_name?: string;
}


// -- Plan Reader -------------------------------------------------------------

export type PlanVersionStatus = 'processing' | 'done' | 'error';

export interface PlanVersion {
  id: string;
  company_id: string;
  job_site_id: string;
  n: number;
  file_name: string;
  pdf_path: string | null;
  status: PlanVersionStatus;
  sheet_count: number;
  item_count: number;
  diff: PlanDiff | null;
  error: string | null;
  created_by: string;
  created_at: string;
}

export interface PlanDiffRow { sheet: string; room: string; name: string; n: number }
export interface PlanDiff {
  prev: number | null;
  matched: number;
  added: PlanDiffRow[];
  removed: PlanDiffRow[];
  removed_done: PlanDiffRow[];
}

export interface PlanSheet {
  id: string;
  company_id: string;
  version_id: string;
  page: number;
  number: string;
  title: string | null;
  discipline: string;
  floor: string;
  level: number;
  width: number;
  height: number;
  image_path: string | null;
  offset_x: number;
  offset_y: number;
}

export type PlanItemSource = 'symbol' | 'text' | 'manual';

export interface PlanItem {
  id: string;
  company_id: string;
  job_site_id: string;
  version_id: string;
  uid: string;
  sheet: string;
  cls: string;
  name: string;
  x: number;
  y: number;
  room: string;
  existing: boolean;
  conf: number | null;
  src: PlanItemSource;
  grp: string | null;
  dims: number[] | null;
  feat: string | null;
  crop: string | null;
}

export interface PlanWork {
  id: string;
  company_id: string;
  job_site_id: string;
  item_uid: string;
  done: boolean;
  user_id: string;
  created_at: string;
}

export interface PlanSymbol {
  id: string;
  company_id: string;
  grp: string;
  cls: string;
  dims: number[];
  feat: string;
  created_by: string | null;
  created_at: string;
}

export interface PlanDrawing {
  id: string;
  company_id: string;
  job_site_id: string;
  sheet: string;
  points: number[];
  color: string;
  width: number;
  created_by: string | null;
  created_at: string;
}

export interface PlanIssue {
  id: string;
  company_id: string;
  job_site_id: string;
  sheet: string;
  x: number;
  y: number;
  note: string | null;
  status: string;
  created_by: string | null;
  created_at: string;
  fixed_by: string | null;
  fixed_at: string | null;
  punch_list_id: string | null;
}

export interface PunchList {
  id: string;
  company_id: string;
  job_site_id: string;
  title: string;
  from_name: string | null;
  received_on: string | null;
  due_on: string | null;
  notes: string | null;
  file_path: string | null;
  file_name: string | null;
  file_type: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Panel {
  id: string;
  company_id: string;
  job_site_id: string;
  name: string;
  system: string;
  spaces: number;
  main: string | null;
  brand: string | null;
  location: string | null;
  source: 'manual' | 'plan';
  created_by: string | null;
  created_at: string;
}

export interface PanelBreaker {
  id: string;
  company_id: string;
  panel_id: string;
  n: number;
  poles: number;
  amps: number;
  type: string;
  description: string | null;
  room: string | null;
  brand: string | null;
  model: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface PanelLink {
  id: string;
  company_id: string;
  job_site_id: string;
  breaker_id: string;
  item_uid: string;
  created_by: string | null;
  created_at: string;
}

export interface PlanAiPage {
  id: string;
  company_id: string;
  job_site_id: string;
  version_id: string;
  page: number;
  title: string;
  result: unknown;
  status: string;
  job_id: string | null;
  file_id: string | null;
  error: string | null;
  updated_at: string;
  created_by: string | null;
  created_at: string;
}

export interface Inspection {
  id: string;
  company_id: string;
  job_site_id: string;
  type: string;
  inspection_date: string;
  inspection_time: string | null;
  inspector: string | null;
  inspector_phone: string | null;
  status: string;
  notes: string | null;
  assignee_ids: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type BidStatus = 'invited' | 'estimating' | 'submitted' | 'won' | 'lost';

export interface Bid {
  id: string;
  company_id: string;
  job_site_id: string;
  gc_name: string | null;
  gc_contact: string | null;
  scope: string | null;
  due_at: string | null;
  walkthrough_at: string | null;
  status: BidStatus;
  amount: number | null;
  notes: string | null;
  source: 'manual' | 'email';
  submitted_at: string | null;
  decided_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyBilling {
  company_id: string;
  plan: string;
  reads_per_month: number;
  status: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  trial_end: string | null;
  cancel_at_period_end: boolean;
  updated_at: string;
}

export interface ScheduleSite {
  id: string;
  company_id: string;
  day: string;
  job_site_id: string;
  start_time: string;
  note: string | null;
  sent_at: string | null;
  changed_at: string | null;
  created_at: string;
}

export interface ScheduleCrew {
  id: string;
  schedule_id: string;
  company_id: string;
  day: string;
  user_id: string;
  seen_at: string | null;
  notified_at: string | null;
  created_at: string;
}

export interface GarageItem {
  id: string;
  company_id: string;
  name: string;
  unit: string;
  category: string;
  qty: number;
  min_qty: number;
  location: string | null;
  photo_path: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GarageMove {
  id: string;
  item_id: string;
  company_id: string;
  user_id: string | null;
  change: number;
  kind: 'take' | 'add' | 'adjust';
  job_site_id: string | null;
  note: string | null;
  created_at: string;
}

export interface AiChat {
  id: string;
  company_id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AiMessage {
  id: string;
  chat_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  image_path: string | null;
  voice: boolean;
  created_at: string;
}

export interface AiUsageDaily { user_id: string; company_id: string; day: string; questions: number; photos: number }

export interface Vehicle {
  id: string;
  company_id: string;
  name: string;
  make_model: string | null;
  year: number | null;
  plate: string | null;
  vin: string | null;
  driver_id: string | null;
  reg_expires: string | null;
  ins_expires: string | null;
  insp_expires: string | null;
  oil_interval_mi: number;
  oil_interval_months: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface VehicleService {
  id: string;
  vehicle_id: string;
  company_id: string;
  service_date: string;
  work: string;
  is_oil_change: boolean;
  odometer: number | null;
  shop: string | null;
  cost: number | null;
  receipt_path: string | null;
  odometer_path: string | null;
  added_by: string | null;
  created_at: string;
}

export type VehicleExpenseKind = 'fuel' | 'insurance' | 'loan' | 'other';
export interface VehicleExpense {
  id: string;
  vehicle_id: string;
  company_id: string;
  kind: VehicleExpenseKind;
  expense_date: string;
  amount: number;
  gallons: number | null;
  vendor: string | null;
  receipt_path: string | null;
  added_by: string | null;
  created_at: string;
}

export type VehicleDocKind = 'registration' | 'insurance' | 'inspection' | 'other';
export interface VehicleDoc {
  id: string;
  vehicle_id: string;
  company_id: string;
  kind: VehicleDocKind;
  file_path: string;
  expires: string | null;
  created_at: string;
}

export interface VehicleIssue {
  id: string;
  vehicle_id: string;
  company_id: string;
  note: string;
  photo_path: string | null;
  status: 'open' | 'fixed';
  reported_by: string | null;
  created_at: string;
  fixed_at: string | null;
}

export interface PlanAiUsage {
  id: string;
  company_id: string;
  version_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface PlanAiQuestion {
  id: string;
  company_id: string;
  job_site_id: string;
  version_id: string;
  user_id: string | null;
  question: string;
  answer: string | null;
  status: string;
  job_id: string | null;
  created_at: string;
}

type Row<T> = T;
type Insert<T> = Partial<T>;
type Update<T> = Partial<T>;

interface TableDef<T> {
  Row: Row<T>;
  Insert: Insert<T>;
  Update: Update<T>;
  Relationships: [];
}

export interface Database {
  public: {
    Tables: {
      profiles: TableDef<Profile>;
      companies: TableDef<Company>;
      company_members: TableDef<CompanyMember>;
      managers: TableDef<ManagerRow>;
      manager_sites: TableDef<ManagerSiteRow>;
      employee_invitations: TableDef<EmployeeInvitation>;
      job_sites: TableDef<JobSite>;
      job_site_assignments: TableDef<JobSiteAssignment>;
      time_entries: TableDef<TimeEntry>;
      breaks: TableDef<Break>;
      timesheets: TableDef<Timesheet>;
      audit_logs: TableDef<AuditLog>;
      notifications: TableDef<Notification>;
      chat_channels: TableDef<ChatChannel>;
      chat_channel_members: TableDef<ChatChannelMember>;
      chat_messages: TableDef<ChatMessage>;
      chat_reactions: TableDef<ChatReaction>;
      employee_rates: TableDef<EmployeeRate>;
      push_subscriptions: TableDef<PushSubscriptionRow>;
      plan_versions: TableDef<PlanVersion>;
      plan_sheets: TableDef<PlanSheet>;
      plan_items: TableDef<PlanItem>;
      plan_work: TableDef<PlanWork>;
      plan_symbols: TableDef<PlanSymbol>;
      plan_drawings: TableDef<PlanDrawing>;
      plan_issues: TableDef<PlanIssue>;
      punch_lists: TableDef<PunchList>;
      panels: TableDef<Panel>;
      panel_breakers: TableDef<PanelBreaker>;
      panel_links: TableDef<PanelLink>;
      plan_ai_pages: TableDef<PlanAiPage>;
      plan_ai_questions: TableDef<PlanAiQuestion>;
      company_billing: TableDef<CompanyBilling>;
      inspections: TableDef<Inspection>;
      bids: TableDef<Bid>;
      plan_ai_usage: TableDef<PlanAiUsage>;
      schedule_sites: TableDef<ScheduleSite>;
      schedule_crew: TableDef<ScheduleCrew>;
      garage_items: TableDef<GarageItem>;
      garage_moves: TableDef<GarageMove>;
      ai_chats: TableDef<AiChat>;
      ai_messages: TableDef<AiMessage>;
      ai_usage_daily: TableDef<AiUsageDaily>;
      vehicles: TableDef<Vehicle>;
      vehicle_services: TableDef<VehicleService>;
      vehicle_expenses: TableDef<VehicleExpense>;
      vehicle_docs: TableDef<VehicleDoc>;
      vehicle_issues: TableDef<VehicleIssue>;
    };
    Views: Record<string, never>;
    Functions: {
      save_push_subscription: { Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_user_agent?: string | null }; Returns: undefined };
      last_reminder: {
        Args: { p_company: string };
        Returns: { sent_at: string; user_id: string; full_name: string; emailed: boolean; pushed: boolean; seen: boolean; submitted: boolean }[];
      };
      create_company_and_owner: {
        Args: { p_name: string; p_timezone?: string; p_address?: string | null; p_phone?: string | null };
        Returns: Company;
      };
      accept_invitation: { Args: { p_token: string }; Returns: CompanyMember };
      delete_job_site: { Args: { p_job_site_id: string; p_delete_hours?: boolean }; Returns: undefined };
      clock_in: { Args: { p_job_site_id: string; p_note?: string | null }; Returns: TimeEntry };
      start_break: { Args: { p_time_entry_id: string }; Returns: Break };
      end_break: { Args: { p_time_entry_id: string }; Returns: Break };
      clock_out: { Args: { p_time_entry_id: string; p_note?: string | null }; Returns: TimeEntry };
      refresh_timesheet: { Args: { p_employee: string; p_week_start: string }; Returns: Timesheet };
      submit_timesheet: { Args: { p_timesheet_id: string; p_comment?: string | null }; Returns: Timesheet };
      review_timesheet: {
        Args: { p_timesheet_id: string; p_approve: boolean; p_comment?: string | null };
        Returns: Timesheet;
      };
      create_job_site: {
        Args: {
          p_name: string;
          p_client_name?: string | null;
          p_address?: string | null;
          p_description?: string | null;
          p_status?: JobSiteStatus;
          p_estimated_hours?: number | null;
          p_start_date?: string | null;
          p_end_date?: string | null;
        };
        Returns: JobSite;
      };
      update_job_site: {
        Args: {
          p_id: string;
          p_name: string;
          p_client_name?: string | null;
          p_address?: string | null;
          p_description?: string | null;
          p_status?: JobSiteStatus;
          p_estimated_hours?: number | null;
          p_start_date?: string | null;
          p_end_date?: string | null;
        };
        Returns: JobSite;
      };
      set_member_status: { Args: { p_member_id: string; p_status: MemberStatus }; Returns: CompanyMember };
      remove_member: { Args: { p_member_id: string }; Returns: void };
      set_member_rate: { Args: { p_member_id: string; p_rate: number }; Returns: EmployeeRate };
      set_job_site_budget: { Args: { p_job_site_id: string; p_budget_amount: number | null }; Returns: JobSite };
      employee_update_entry: {
        Args: {
          p_id: string;
          p_job_site_id: string;
          p_clock_in: string;
          p_clock_out: string;
          p_note?: string | null;
        };
        Returns: TimeEntry;
      };
      employee_delete_entry: { Args: { p_id: string }; Returns: void };
      create_invitation: {
        Args: { p_email: string; p_full_name: string; p_role?: Role };
        Returns: EmployeeInvitation;
      };
      revoke_invitation: { Args: { p_id: string }; Returns: EmployeeInvitation };
      resend_invitation: { Args: { p_id: string }; Returns: EmployeeInvitation };
      assign_employee: { Args: { p_job_site_id: string; p_employee_id: string }; Returns: JobSiteAssignment };
      unassign_employee: { Args: { p_assignment_id: string }; Returns: void };
      edit_time_entry: {
        Args: {
          p_id: string;
          p_clock_in: string;
          p_clock_out?: string | null;
          p_job_site_id?: string | null;
          p_owner_note?: string | null;
        };
        Returns: TimeEntry;
      };
      add_manual_time_entry: {
        Args: {
          p_job_site_id: string;
          p_clock_in: string;
          p_clock_out: string;
          p_note?: string | null;
        };
        Returns: TimeEntry;
      };
      invitation_preview: { Args: { p_token: string }; Returns: InvitationPreview };
      update_own_profile: {
        Args: { p_full_name: string; p_phone?: string | null; p_avatar_url?: string | null };
        Returns: Profile;
      };
      employee_create_job_site: {
        Args: { p_name: string; p_client_name?: string | null; p_description?: string | null };
        Returns: JobSite;
      };
      employee_add_hours: {
        Args: {
          p_job_site_id: string;
          p_clock_in: string;
          p_clock_out: string;
          p_note?: string | null;
          p_coworker_ids?: string[];
          p_force?: boolean;
        };
        Returns: TimeEntry;
      };
      create_dm_channel: {
        Args: { p_other_user_id: string };
        Returns: ChatChannel;
      };
      create_group_channel: {
        Args: { p_name: string; p_member_ids: string[] };
        Returns: ChatChannel;
      };
      send_message: {
        Args: {
          p_channel_id: string;
          p_content: string;
          p_attachment_path?: string | null;
          p_attachment_name?: string | null;
          p_attachment_type?: AttachmentType | null;
        };
        Returns: ChatMessage;
      };
      mark_channel_read: {
        Args: { p_channel_id: string };
        Returns: void;
      };
      edit_message: {
        Args: { p_message_id: string; p_content: string };
        Returns: ChatMessage;
      };
      delete_message: { Args: { p_message_id: string }; Returns: ChatMessage };
      delete_chat_channel: { Args: { p_channel_id: string }; Returns: undefined };
      toggle_reaction: { Args: { p_message_id: string; p_emoji: string }; Returns: boolean };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
