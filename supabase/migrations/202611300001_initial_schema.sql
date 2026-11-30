-- 0Cuong Scoring System — Migration 0001: Core Schema, Constraints, Indexes, Triggers
-- Compatible with Supabase PostgreSQL 15+

create extension if not exists "pgcrypto";

-- 1. Domain Enums
do $$ begin
  create type public.system_role as enum (
    'SUPER_ADMIN',
    'ADMIN',
    'TEACHER',
    'JUDGE',
    'GROUP_MEMBER',
    'VIEWER'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.class_member_role as enum (
    'TEACHER',
    'ASSISTANT',
    'STUDENT'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.session_status as enum (
    'DRAFT',
    'OPEN',
    'LOCKED',
    'PUBLISHED',
    'ARCHIVED'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.session_member_role as enum (
    'TEACHER',
    'JUDGE',
    'GROUP_MEMBER',
    'VIEWER'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.ballot_status as enum (
    'DRAFT',
    'SUBMITTED',
    'LOCKED'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.legacy_import_status as enum (
    'PENDING',
    'COMPLETED',
    'FAILED'
  );
exception when duplicate_object then null; end $$;

-- 2. Timestamp helper trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 3. Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) >= 1),
  email text not null unique,
  avatar_url text,
  system_role public.system_role not null default 'VIEWER',
  is_active boolean not null default true,
  theme_preference text not null default 'system' check (theme_preference in ('light', 'dark', 'system')),
  reduced_motion boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-provision profile on auth signup (always defaults to VIEWER, ignoring client user_metadata role)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  derived_name text;
begin
  derived_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'user@example.com'), '@', 1)
  );
  insert into public.profiles (id, full_name, email, system_role, is_active)
  values (new.id, derived_name, coalesce(new.email, ''), 'VIEWER', true)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. Classes
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  description text not null default '',
  school_year text not null default '2025-2026',
  owner_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_classes_owner_id on public.classes(owner_id);
create trigger trg_classes_updated_at
  before update on public.classes
  for each row execute function public.set_updated_at();

-- 5. Class Members
create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role public.class_member_role not null default 'STUDENT',
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id)
);

create index if not exists idx_class_members_user_id on public.class_members(user_id);

-- 6. Groups
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  code text not null check (char_length(trim(code)) between 1 and 24),
  name text not null check (char_length(trim(name)) between 2 and 140),
  description text not null default '',
  project_type text not null default '',
  project_title text not null default '',
  art_strength text not null default '',
  art_improve text not null default '',
  display_order integer not null default 1 check (display_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, code)
);

create index if not exists idx_groups_class_order on public.groups(class_id, display_order);
create trigger trg_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

-- 7. Scoring Sessions
create table if not exists public.scoring_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 160),
  description text not null default '',
  status public.session_status not null default 'DRAFT',
  starts_at timestamptz,
  ends_at timestamptz,
  published_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create index if not exists idx_sessions_class_status on public.scoring_sessions(class_id, status);
create index if not exists idx_sessions_created_by on public.scoring_sessions(created_by);
create trigger trg_scoring_sessions_updated_at
  before update on public.scoring_sessions
  for each row execute function public.set_updated_at();

-- 8. Session Settings (normalized authoritative rule config)
create table if not exists public.session_settings (
  session_id uuid primary key references public.scoring_sessions(id) on delete cascade,
  teacher_weight_enabled boolean not null default false,
  teacher_weight_multiplier numeric(5,2) not null default 2.00 check (teacher_weight_multiplier >= 1.00 and teacher_weight_multiplier <= 10.00),
  self_scoring_enabled boolean not null default false,
  allow_ballot_editing boolean not null default false,
  show_live_results boolean not null default true,
  allow_public_results boolean not null default false,
  scoring_increment numeric(4,2) not null default 0.50 check (scoring_increment > 0 and scoring_increment <= 5.00),
  rounding_precision smallint not null default 2 check (rounding_precision between 0 and 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_session_settings_updated_at
  before update on public.session_settings
  for each row execute function public.set_updated_at();

-- 9. Session Members (explicit role + optional group membership per session)
create table if not exists public.session_members (
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.session_member_role not null default 'VIEWER',
  group_id uuid references public.groups(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

create index if not exists idx_session_members_user on public.session_members(user_id);
create index if not exists idx_session_members_group on public.session_members(group_id);
create trigger trg_session_members_updated_at
  before update on public.session_members
  for each row execute function public.set_updated_at();

-- 10. Rubric Criteria (locked once session leaves DRAFT or has ballots)
create table if not exists public.rubric_criteria (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  code text not null check (char_length(trim(code)) between 1 and 20),
  name text not null check (char_length(trim(name)) between 2 and 160),
  description text not null default '',
  max_score numeric(6,2) not null check (max_score > 0 and max_score <= 1000),
  default_score numeric(6,2) not null default 0 check (default_score >= 0),
  strength_phrase text not null default '',
  improve_phrase text not null default '',
  display_order integer not null default 1 check (display_order >= 0),
  is_required boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, code),
  check (default_score <= max_score)
);

create index if not exists idx_rubric_session_order on public.rubric_criteria(session_id, display_order);
create trigger trg_rubric_criteria_updated_at
  before update on public.rubric_criteria
  for each row execute function public.set_updated_at();

-- 11. Deterministic Comment Templates (zero-AI customizable feedback templates)
create table if not exists public.comment_templates (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.scoring_sessions(id) on delete cascade,
  tier text not null check (tier in ('EXCELLENT', 'GOOD', 'PASS', 'NEEDS_IMPROVEMENT', 'NO_DATA')),
  label text not null,
  overview_template text not null,
  body_template text not null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, tier)
);

create trigger trg_comment_templates_updated_at
  before update on public.comment_templates
  for each row execute function public.set_updated_at();

-- 12. Ballots
create table if not exists public.ballots (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  evaluator_id uuid references public.profiles(id) on delete set null,
  evaluator_role public.session_member_role not null default 'JUDGE',
  target_group_id uuid not null references public.groups(id) on delete cascade,
  status public.ballot_status not null default 'SUBMITTED',
  total_score numeric(7,2) not null default 0 check (total_score >= 0),
  note text not null default '' check (char_length(note) <= 2000),
  idempotency_key text not null unique,
  is_legacy_unverified boolean not null default false,
  legacy_evaluator_code text,
  legacy_timestamp text,
  legacy_source_id text,
  revision integer not null default 1 check (revision >= 1),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent duplicate non-legacy ballots for the same (session, evaluator, target_group)
create unique index if not exists uq_ballots_session_evaluator_group
  on public.ballots(session_id, evaluator_id, target_group_id)
  where evaluator_id is not null and is_legacy_unverified = false;

-- Prevent duplicate legacy imports for the same source ballot ID in a session
create unique index if not exists uq_ballots_legacy_source
  on public.ballots(session_id, legacy_source_id)
  where legacy_source_id is not null;

create index if not exists idx_ballots_session_group on public.ballots(session_id, target_group_id);
create index if not exists idx_ballots_evaluator on public.ballots(evaluator_id);
create index if not exists idx_ballots_submitted_at on public.ballots(submitted_at desc);

create trigger trg_ballots_updated_at
  before update on public.ballots
  for each row execute function public.set_updated_at();

-- 13. Ballot Scores (per criterion)
create table if not exists public.ballot_scores (
  id uuid primary key default gen_random_uuid(),
  ballot_id uuid not null references public.ballots(id) on delete cascade,
  criterion_id uuid not null references public.rubric_criteria(id) on delete restrict,
  score numeric(6,2) not null check (score >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ballot_id, criterion_id)
);

create index if not exists idx_ballot_scores_ballot on public.ballot_scores(ballot_id);
create index if not exists idx_ballot_scores_criterion on public.ballot_scores(criterion_id);
create trigger trg_ballot_scores_updated_at
  before update on public.ballot_scores
  for each row execute function public.set_updated_at();

-- 14. Attachments (project evidence files in Supabase Storage)
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  session_id uuid references public.scoring_sessions(id) on delete set null,
  group_id uuid references public.groups(id) on delete set null,
  uploader_id uuid not null references public.profiles(id) on delete restrict,
  storage_bucket text not null default 'project-assets',
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 10485760),
  created_at timestamptz not null default now()
);

create index if not exists idx_attachments_class_group on public.attachments(class_id, group_id);

-- 15. Immutable Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs(created_at desc);
create index if not exists idx_audit_logs_entity on public.audit_logs(entity_type, entity_id);

-- 16. Legacy Import Logs
create table if not exists public.legacy_import_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.scoring_sessions(id) on delete cascade,
  imported_by uuid not null references public.profiles(id) on delete restrict,
  total_detected integer not null default 0,
  total_imported integer not null default 0,
  total_skipped integer not null default 0,
  status public.legacy_import_status not null default 'COMPLETED',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
