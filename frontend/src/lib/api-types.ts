/**
 * Exact TypeScript DTO definitions mirroring locked docs/api/api-contracts.md (v1.0).
 * Money and percentage values are ALWAYS fixed 2-decimal strings (never numbers).
 * Dates are IST "YYYY-MM-DD" strings; timestamps are UTC ISO-8601 "Z" strings.
 */

export type UserRole = "OWNER" | "OPERATOR";
export type LoanStatus = "ACTIVE" | "COMPLETED";
export type CollectionStatus = "PAID" | "NOT_PAID";
export type EntrySource = "DAILY" | "BACKDATED" | "CORRECTION";
export type KannadaInputMode = "PHONETIC" | "NATIVE";
export type RoundingMode = "ROUND_HALF_UP" | "ROUND_HALF_EVEN" | "ROUND_DOWN";

export interface ApiErrorBody {
  code: string;
  message: string;
  details: Record<string, unknown>;
  request_id: string;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface UserDTO {
  id: number;
  username: string;
  email: string | null;
  display_name: string;
  role: UserRole;
  preferred_language: string;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthSessionResponse {
  user: UserDTO;
  csrf_token: string;
  business_date: string;
}

export interface PersonRefDTO {
  id: number;
  name_kn: string;
  extra_name: string | null;
  search_alias: string | null;
}

export interface PersonSummaryDTO {
  id: number;
  name_kn: string;
  extra_name: string | null;
  search_alias: string | null;
  notes: string | null;
  version: number;
  active_loan_count: number;
  completed_loan_count: number;
  total_loans: number;
  active_outstanding: string;
  created_at: string;
  updated_at: string;
}

export interface CollectionEntryDTO {
  id: number;
  loan_id: number;
  collection_date: string;
  status: CollectionStatus;
  amount: string;
  default_amount_snapshot: string;
  is_custom_amount: boolean;
  entry_source: EntrySource;
  is_backdated: boolean;
  reason: string | null;
  client_submission_id: string | null;
  supersedes_entry_id: number | null;
  superseded_by_id: number | null;
  is_active: boolean;
  created_by: number;
  created_by_name: string;
  created_at: string;
}

export interface CompletionAdjustmentDTO {
  id: number;
  loan_id: number;
  closure_date: string;
  repayment_target_snapshot: string;
  recorded_collected_snapshot: string;
  adjustment_amount: string;
  accounted_settled: string;
  reason: string;
  is_active: boolean;
  confirmed_by: number;
  confirmed_by_name: string;
  confirmed_at: string;
  reversed_by: number | null;
  reversed_by_name: string | null;
  reversed_at: string | null;
  reversal_reason: string | null;
}

export interface LoanBalanceSummaryDTO {
  loan_id: number;
  loan_code: string;
  status: LoanStatus;
  repayment_target: string;
  recorded_collected: string;
  completion_adjustment: string;
  accounted_settled: string;
  remaining: string;
  collection_pct: string;
  version: number;
}

export interface LoanListItemDTO {
  id: number;
  loan_code: string;
  person: PersonRefDTO;
  loan_date: string;
  loan_amount: string;
  deduction_pct: string;
  deduction_amount: string;
  disbursed_amount: string;
  repayment_target: string;
  default_daily_amount: string;
  expected_duration_days: number | null;
  recorded_collected: string;
  completion_adjustment: string;
  accounted_settled: string;
  remaining: string;
  collection_pct: string;
  status: LoanStatus;
  completed_at: string | null;
  last_collection_date: string | null;
  paid_entries_count: number;
  not_paid_entries_count: number;
  version: number;
  created_at: string;
}

export interface SiblingLoanDTO {
  id: number;
  loan_code: string;
  loan_date: string;
  loan_amount: string;
  recorded_collected: string;
  remaining: string;
  status: LoanStatus;
}

export interface LoanStatusHistoryDTO {
  id: number;
  loan_id: number;
  from_status: LoanStatus | null;
  to_status: LoanStatus;
  reason: string | null;
  metadata: Record<string, unknown>;
  changed_by: number;
  changed_by_name: string;
  changed_at: string;
}

export interface LoanDetailDTO extends LoanListItemDTO {
  notes: string | null;
  completed_by: number | null;
  completed_by_name: string | null;
  created_by: number;
  created_by_name: string;
  updated_by: number;
  updated_at: string;
  business_date: string;
  active_completion_adjustment: CompletionAdjustmentDTO | null;
  completion_adjustments_history: CompletionAdjustmentDTO[];
  sibling_loans: SiblingLoanDTO[];
  collection_entries: CollectionEntryDTO[];
  status_history: LoanStatusHistoryDTO[];
}

export interface BusinessSettingsDTO {
  business_name: string;
  default_deduction_pct: string;
  default_daily_pct: string;
  timezone: string;
  currency_code: string;
  rounding_mode: RoundingMode;
  installment_rounding_step: string;
  allow_overpayment_override: boolean;
  allow_reopen_completed_loan: boolean;
  default_kannada_input_mode: KannadaInputMode;
  max_backdate_days: number | null;
  version: number;
  updated_by: number | null;
  updated_at: string;
}

export interface DashboardSummaryDTO {
  business_date: string;
  total_loans: number;
  active_loan_count: number;
  completed_loan_count: number;
  total_persons: number;
  total_loan_amount: string;
  total_disbursed: string;
  total_repayment_target: string;
  total_recorded_collections: string;
  total_completion_adjustments: string;
  total_accounted_settled: string;
  active_outstanding: string;
  recorded_collection_pct: string;
  overall_collection_pct: string;
}

export interface DailyCollectionRowDTO {
  loan_id: number;
  loan_code: string;
  person: PersonRefDTO;
  loan_date: string;
  loan_amount: string;
  repayment_target: string;
  default_daily_amount: string;
  suggested_amount: string;
  recorded_collected: string;
  remaining: string;
  collection_pct: string;
  previous_day_status: "PAID" | "NOT_PAID" | "NONE";
  last_paid_date?: string | null;
  loan_version: number;
  existing_entry: CollectionEntryDTO | null;
}

export interface DailyCollectionResponseDTO {
  business_date: string;
  server_today_ist: string;
  is_past_date: boolean;
  summary: {
    active_loan_count: number;
    recorded_count: number;
    pending_count: number;
    recorded_paid_count: number;
    recorded_not_paid_count: number;
    recorded_paid_total: string;
  };
  items: DailyCollectionRowDTO[];
}

export interface CreateCollectionResponseDTO {
  entry: CollectionEntryDTO;
  loan_summary: LoanBalanceSummaryDTO;
}

export interface CorrectCollectionResponseDTO {
  entry: CollectionEntryDTO;
  superseded_entry: CollectionEntryDTO;
  loan_summary: LoanBalanceSummaryDTO;
}

export interface CompletionPreviewDTO {
  loan_id: number;
  loan_code: string;
  status: LoanStatus;
  business_date: string;
  repayment_target: string;
  recorded_collected: string;
  proposed_adjustment: string;
  accounted_settled_after: string;
  remaining_after: string;
  zero_recorded_warning: boolean;
  overpayment_anomaly: boolean;
  loan_version: number;
}

export type LedgerEventType =
  | "ALL"
  | "PAID"
  | "NOT_PAID"
  | "BACKDATED"
  | "CORRECTION"
  | "COMPLETION_ADJUSTMENT"
  | "LOAN_CREATED"
  | "LOAN_COMPLETED"
  | "LOAN_REOPENED";

export interface LedgerItemDTO {
  row_key: string;
  event_type: Exclude<LedgerEventType, "ALL">;
  business_date: string;
  occurred_at: string;
  loan_id: number;
  loan_code: string;
  person: PersonRefDTO;
  amount: string;
  status: string | null;
  entry_source: EntrySource | null;
  is_backdated: boolean;
  is_active: boolean;
  is_superseded: boolean;
  entity_id: number;
  actor_name: string;
  reason: string | null;
}

export interface LedgerResponseDTO extends PaginatedResponse<LedgerItemDTO> {
  summary: {
    recorded_cash_total: string;
    completion_adjustment_total: string;
    paid_count: number;
    not_paid_count: number;
    adjustment_count: number;
  };
}

export type ReportType =
  | "daily-collection"
  | "monthly-collection"
  | "active-outstanding"
  | "completed-loans"
  | "not-paid-history"
  | "loan-wise"
  | "reconciliation";

export interface ReportResponseDTO<TRow = Record<string, unknown>, TTotals = Record<string, unknown>>
  extends PaginatedResponse<TRow> {
  report_type: ReportType;
  generated_at: string;
  filters: Record<string, unknown>;
  totals: TTotals;
}

export interface AuditLogItemDTO {
  id: number;
  entity_type: string;
  entity_id: number | null;
  action: string;
  actor_user_id: number | null;
  actor_name: string | null;
  request_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface CreateLoanRequest {
  person_id?: number;
  new_person?: {
    name_kn: string;
    extra_name?: string | null;
    search_alias?: string | null;
    notes?: string | null;
  };
  loan_date?: string;
  loan_amount: string;
  deduction_pct?: string;
  deduction_amount?: string;
  default_daily_amount?: string;
  expected_duration_days?: number | null;
  notes?: string | null;
}

export interface CreateCollectionRequest {
  loan_id: number;
  collection_date?: string;
  status: CollectionStatus;
  amount: string;
  entry_source: "DAILY" | "BACKDATED";
  reason?: string | null;
  client_submission_id?: string | null;
}
