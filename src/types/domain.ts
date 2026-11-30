export type SystemRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'TEACHER'
  | 'JUDGE'
  | 'GROUP_MEMBER'
  | 'VIEWER';

export type ClassMemberRole = 'TEACHER' | 'ASSISTANT' | 'STUDENT';

export type SessionStatus = 'DRAFT' | 'OPEN' | 'LOCKED' | 'PUBLISHED' | 'ARCHIVED';

export type SessionMemberRole = 'TEACHER' | 'JUDGE' | 'GROUP_MEMBER' | 'VIEWER';

export type BallotStatus = 'DRAFT' | 'SUBMITTED' | 'LOCKED' | 'VOIDED';

export type SyncState =
  | 'LOCAL_DRAFT'
  | 'PENDING_SYNC'
  | 'SYNCING'
  | 'SYNCED'
  | 'FAILED'
  | 'CONFLICT'
  | 'AUTH_REQUIRED';

export type ThemeMode = 'light' | 'dark' | 'system';

export type RealtimeConnectionState =
  | 'CONNECTED'
  | 'CONNECTING'
  | 'DISCONNECTED'
  | 'RECONNECTING'
  | 'UNAVAILABLE';

export type AppErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT_ERROR'
  | 'AUTH_ERROR'
  | 'PERMISSION_ERROR'
  | 'VALIDATION_ERROR'
  | 'CONFLICT'
  | 'DATABASE_ERROR'
  | 'RATE_LIMIT_ERROR'
  | 'STORAGE_ERROR'
  | 'REALTIME_ERROR'
  | 'UNKNOWN_ERROR';

export type CommentTier =
  | 'EXCELLENT'
  | 'GOOD'
  | 'PASS'
  | 'NEEDS_IMPROVEMENT'
  | 'NO_DATA';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  system_role: SystemRole;
  is_active: boolean;
  theme_preference: ThemeMode;
  reduced_motion: boolean;
  created_at: string;
  updated_at: string;
}

export interface Classroom {
  id: string;
  name: string;
  description: string;
  school_year: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface ClassMember {
  class_id: string;
  user_id: string;
  member_role: ClassMemberRole;
  joined_at: string;
  profile?: Pick<Profile, 'id' | 'full_name' | 'email' | 'system_role' | 'is_active'>;
}

export interface GroupEntity {
  id: string;
  class_id: string;
  code: string;
  name: string;
  description: string;
  project_type: string;
  project_title: string;
  art_strength: string;
  art_improve: string;
  display_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface SessionSettings {
  session_id: string;
  teacher_weight_enabled: boolean;
  teacher_weight_multiplier: number;
  self_scoring_enabled: boolean;
  allow_ballot_editing: boolean;
  show_live_results: boolean;
  allow_public_results: boolean;
  scoring_increment: number;
  rounding_precision: number;
  config_version?: number;
}

export interface ScoringSession {
  id: string;
  class_id: string;
  title: string;
  description: string;
  status: SessionStatus;
  starts_at: string | null;
  ends_at: string | null;
  published_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  settings?: SessionSettings;
}

export interface SessionMember {
  session_id: string;
  user_id: string;
  role: SessionMemberRole;
  group_id: string | null;
  is_active: boolean;
  profile?: Pick<Profile, 'id' | 'full_name' | 'email' | 'system_role'>;
}

export interface RubricCriterion {
  id: string;
  session_id: string;
  code: string;
  name: string;
  description: string;
  max_score: number;
  default_score: number;
  strength_phrase: string;
  improve_phrase: string;
  display_order: number;
  is_required: boolean;
}

export interface CommentTemplate {
  id: string;
  session_id: string | null;
  tier: CommentTier;
  label: string;
  overview_template: string;
  body_template: string;
}

export interface BallotRecord {
  id: string;
  session_id: string;
  evaluator_id: string | null;
  evaluator_name?: string;
  evaluator_role: SessionMemberRole;
  target_group_id: string;
  status: BallotStatus;
  total_score: number;
  note: string;
  idempotency_key: string;
  is_legacy_unverified: boolean;
  legacy_evaluator_code: string | null;
  legacy_timestamp: string | null;
  legacy_source_id: string | null;
  revision: number;
  submitted_at: string;
  voided_at?: string | null;
  scores: Record<string, number>;
}

export interface CriterionStat {
  criterionId: string;
  code: string;
  name: string;
  maxScore: number;
  avgScore: number;
  ratio: number;
}

export interface GroupComputedStats {
  group: GroupEntity;
  ballotCount: number;
  weightedCount: number;
  avgCriteria: Record<string, number>;
  criterionStats: CriterionStat[];
  avgTotal: number;
  tenScale: number;
  rank: number | null;
  isTied: boolean;
  tier: CommentTier;
  ratingLabel: string;
  autoComment: string;
  notes: Array<{
    evaluatorLabel: string;
    note: string;
    isLegacy: boolean;
  }>;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_email?: string;
  action: string;
  entity_type: string;
  entity_id: string;
  class_id?: string | null;
  session_id?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AttachmentRecord {
  id: string;
  class_id: string;
  session_id: string | null;
  group_id: string | null;
  uploader_id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
}

export interface OfflineDraft {
  key: string; // `${mode}:${sessionId}:${evaluatorId}:${targetGroupId}`
  sessionId: string;
  targetGroupId: string;
  scores: Record<string, number>;
  note: string;
  workTitle?: string;
  /** Stable key kept with the draft so a reload after an ambiguous submit can replay safely. */
  idempotencyKey?: string;
  /** Deterministic client fingerprint used only to decide whether the saved key still matches this payload. */
  payloadHash?: string;
  updatedAt: string;
}

export interface PendingSubmission {
  id: string;
  ownerUserId: string;
  idempotencyKey: string;
  payloadHash: string;
  sessionId: string;
  targetGroupId: string;
  targetGroupName: string;
  scores: Record<string, number>;
  note: string;
  syncState: SyncState;
  attempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}
