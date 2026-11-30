import { requireSupabaseClient } from '@/lib/supabase/client';
import { logStructuredError } from '@/lib/utils/errors';
import { withRetry } from '@/lib/utils/retry';
import type {
  AttachmentRecord,
  AuditLogEntry,
  BallotRecord,
  ClassMember,
  ClassMemberRole,
  Classroom,
  CommentTemplate,
  GroupEntity,
  Profile,
  RubricCriterion,
  ScoringSession,
  SessionMember,
  SessionMemberRole,
  SessionSettings,
  SessionStatus,
  SystemRole,
} from '@/types/domain';
import type { LegacyBallotItem } from '@/features/history/legacy-migration';

export interface SessionBundle {
  session: ScoringSession;
  settings: SessionSettings;
  criteria: RubricCriterion[];
  groups: GroupEntity[];
  members: SessionMember[];
  templates: CommentTemplate[];
}

export const supabaseApi = {
  // ---------- Health ----------
  async checkHealth(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = performance.now();
    try {
      const client = requireSupabaseClient();
      const { error } = await client
        .from('scoring_sessions')
        .select('id', { count: 'exact', head: true });
      const latencyMs = Math.round(performance.now() - start);
      if (error) {
        return { ok: false, latencyMs, message: error.message };
      }
      return { ok: true, latencyMs, message: 'Kết nối PostgreSQL ổn định' };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        message: logStructuredError('checkHealth', err).userMessage,
      };
    }
  },

  async checkStorageHealth(): Promise<{ ok: boolean; message: string }> {
    try {
      const client = requireSupabaseClient();
      const { error } = await client.storage.from('project-assets').list('', { limit: 1 });
      if (error) {
        return { ok: false, message: error.message };
      }
      return { ok: true, message: 'Bucket project-assets sẵn sàng' };
    } catch (err) {
      return {
        ok: false,
        message: logStructuredError('checkStorageHealth', err).userMessage,
      };
    }
  },

  // ---------- Profile & Users ----------
  async fetchProfile(userId: string, signal?: AbortSignal): Promise<Profile | null> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const query = client
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .abortSignal(attemptSignal)
          .maybeSingle();
        const { data, error } = await query;
        if (error) throw error;
        return data as Profile | null;
      },
      { signal },
    );
  },

  async updateMyProfile(
    _userId: string,
    patch: Pick<Profile, 'full_name' | 'theme_preference' | 'reduced_motion'>,
  ): Promise<Profile> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_my_profile_tx', {
      p_full_name: patch.full_name,
      p_theme_preference: patch.theme_preference,
      p_reduced_motion: patch.reduced_motion,
    });
    if (error) throw logStructuredError('updateMyProfile', error);
    return data as Profile;
  },

  async findActiveProfileByEmail(classId: string, email: string): Promise<Pick<
    Profile,
    'id' | 'full_name' | 'email' | 'system_role' | 'is_active'
  > | null> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('find_active_profile_by_email', {
      p_class_id: classId,
      p_email: email,
    });
    if (error) throw logStructuredError('findActiveProfileByEmail', error);
    const rows = (data ?? []) as Array<
      Pick<Profile, 'id' | 'full_name' | 'email' | 'system_role' | 'is_active'>
    >;
    return rows[0] ?? null;
  },

  async listAllProfiles(signal?: AbortSignal): Promise<Profile[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('profiles')
          .select('*')
          .order('created_at', { ascending: false })
          .abortSignal(attemptSignal);
        if (error) throw error;
        return (data ?? []) as Profile[];
      },
      { signal },
    );
  },

  async adminUpdateProfile(
    targetUserId: string,
    patch: Partial<Pick<Profile, 'system_role' | 'is_active' | 'full_name'>>,
  ): Promise<Profile> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .update(patch)
      .eq('id', targetUserId)
      .select('*')
      .single();
    if (error) throw logStructuredError('adminUpdateProfile', error);
    return data as Profile;
  },

  // ---------- Classes & Members ----------
  async listClasses(signal?: AbortSignal): Promise<Classroom[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('classes')
          .select('*')
          .order('created_at', { ascending: false })
          .abortSignal(attemptSignal);
        if (error) throw error;
        return (data ?? []) as Classroom[];
      },
      { signal },
    );
  },

  async createClass(input: {
    name: string;
    description: string;
    school_year: string;
  }): Promise<Classroom> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_class_tx', {
      p_name: input.name,
      p_description: input.description,
      p_school_year: input.school_year,
    });
    if (error) throw logStructuredError('createClass', error);
    return data as Classroom;
  },

  async updateClass(
    classId: string,
    patch: Partial<Pick<Classroom, 'name' | 'description' | 'school_year'>>,
  ): Promise<Classroom> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('classes')
      .update(patch)
      .eq('id', classId)
      .select('*')
      .single();
    if (error) throw logStructuredError('updateClass', error);
    return data as Classroom;
  },

  async listClassMembers(classId: string, signal?: AbortSignal): Promise<ClassMember[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('class_members')
          .select('*, profile:profiles(id, full_name, email, system_role, is_active)')
          .eq('class_id', classId)
          .order('joined_at', { ascending: true })
          .abortSignal(attemptSignal);
        if (error) throw error;
        return (data ?? []) as ClassMember[];
      },
      { signal },
    );
  },

  async upsertClassMember(
    classId: string,
    userId: string,
    memberRole: ClassMemberRole,
  ): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.from('class_members').upsert({
      class_id: classId,
      user_id: userId,
      member_role: memberRole,
    });
    if (error) throw logStructuredError('upsertClassMember', error);
  },

  async removeClassMember(classId: string, userId: string): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client
      .from('class_members')
      .delete()
      .eq('class_id', classId)
      .eq('user_id', userId);
    if (error) throw logStructuredError('removeClassMember', error);
  },

  // ---------- Groups ----------
  async listGroupsByClass(classId: string, signal?: AbortSignal): Promise<GroupEntity[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('groups')
          .select('*')
          .eq('class_id', classId)
          .order('display_order', { ascending: true })
          .abortSignal(attemptSignal);
        if (error) throw error;
        return (data ?? []) as GroupEntity[];
      },
      { signal },
    );
  },

  async createGroup(input: Omit<GroupEntity, 'id' | 'created_at' | 'updated_at'>): Promise<GroupEntity> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('groups')
      .insert(input)
      .select('*')
      .single();
    if (error) throw logStructuredError('createGroup', error);
    return data as GroupEntity;
  },

  async updateGroup(
    groupId: string,
    patch: Partial<Omit<GroupEntity, 'id' | 'class_id'>>,
  ): Promise<GroupEntity> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('groups')
      .update(patch)
      .eq('id', groupId)
      .select('*')
      .single();
    if (error) throw logStructuredError('updateGroup', error);
    return data as GroupEntity;
  },

  async deleteGroup(groupId: string): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.from('groups').delete().eq('id', groupId);
    if (error) throw logStructuredError('deleteGroup', error);
  },

  // ---------- Scoring Sessions ----------
  async listSessions(classId?: string, signal?: AbortSignal): Promise<ScoringSession[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        let query = client
          .from('scoring_sessions')
          .select('*, settings:session_settings(*)')
          .order('created_at', { ascending: false });
        if (classId) {
          query = query.eq('class_id', classId);
        }
        const { data, error } = await query.abortSignal(attemptSignal);
        if (error) throw error;
        return ((data ?? []) as Array<ScoringSession & { settings?: SessionSettings | SessionSettings[] }>).map(
          (row) => ({
            ...row,
            settings: Array.isArray(row.settings) ? row.settings[0] : row.settings,
          }),
        );
      },
      { signal },
    );
  },

  async getSessionBundle(sessionId: string, signal?: AbortSignal): Promise<SessionBundle> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        const { data: sessionData, error: sErr } = await client
          .from('scoring_sessions')
          .select('*')
          .eq('id', sessionId)
          .abortSignal(attemptSignal)
          .single();
        if (sErr) throw sErr;
        const session = sessionData as ScoringSession;

        const [settingsRes, criteriaRes, groupsRes, membersRes, templatesRes] =
          await Promise.all([
            client
              .from('session_settings')
              .select('*')
              .eq('session_id', sessionId)
              .abortSignal(attemptSignal)
              .single(),
            client
              .from('rubric_criteria')
              .select('*')
              .eq('session_id', sessionId)
              .order('display_order', { ascending: true })
              .abortSignal(attemptSignal),
            client
              .from('groups')
              .select('*')
              .eq('class_id', session.class_id)
              .order('display_order', { ascending: true })
              .abortSignal(attemptSignal),
            client
              .from('session_members')
              .select('*, profile:profiles(id, full_name, email, system_role)')
              .eq('session_id', sessionId)
              .abortSignal(attemptSignal),
            client
              .from('comment_templates')
              .select('*')
              .or(`session_id.is.null,session_id.eq.${sessionId}`)
              .abortSignal(attemptSignal),
          ]);

        if (settingsRes.error) throw settingsRes.error;
        if (criteriaRes.error) throw criteriaRes.error;
        if (groupsRes.error) throw groupsRes.error;
        if (membersRes.error) throw membersRes.error;
        if (templatesRes.error) throw templatesRes.error;

        const allTpls = (templatesRes.data ?? []) as CommentTemplate[];
        const mergedTpls = new Map<string, CommentTemplate>();
        for (const t of allTpls) {
          if (!t.session_id) mergedTpls.set(t.tier, t);
        }
        for (const t of allTpls) {
          if (t.session_id === sessionId) mergedTpls.set(t.tier, t);
        }

        return {
          session,
          settings: settingsRes.data as SessionSettings,
          criteria: (criteriaRes.data ?? []) as RubricCriterion[],
          groups: (groupsRes.data ?? []) as GroupEntity[],
          members: (membersRes.data ?? []) as SessionMember[],
          templates: Array.from(mergedTpls.values()),
        };
      },
      { signal },
    );
  },

  async canSubmitSessionBallot(sessionId: string): Promise<boolean> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('can_submit_session_ballot', {
      p_session_id: sessionId,
    });
    if (error) throw logStructuredError('canSubmitSessionBallot', error);
    return data === true;
  },

  async createSessionWizard(params: {
    class_id: string;
    title: string;
    description: string;
    created_by: string;
    settings: Omit<SessionSettings, 'session_id'>;
    criteria: Array<Omit<RubricCriterion, 'id' | 'session_id'>>;
  }): Promise<ScoringSession> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('create_session_tx', {
      p_class_id: params.class_id,
      p_title: params.title,
      p_description: params.description,
      p_settings: params.settings,
      p_criteria: params.criteria,
    });
    if (error) throw logStructuredError('createSessionWizard', error);
    return data as ScoringSession;
  },

  async transitionSessionStatus(
    sessionId: string,
    nextStatus: SessionStatus,
    reason = '',
  ): Promise<ScoringSession> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('transition_session_status', {
      p_session_id: sessionId,
      p_next_status: nextStatus,
      p_reason: reason,
    });
    if (error) throw logStructuredError('transitionSessionStatus', error);
    return data as ScoringSession;
  },

  async updateSessionSettings(
    sessionId: string,
    patch: Partial<Omit<SessionSettings, 'session_id'>>,
    reason = '',
  ): Promise<SessionSettings> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('update_session_settings_tx', {
      p_session_id: sessionId,
      p_patch: patch,
      p_reason: reason,
    });
    if (error) throw logStructuredError('updateSessionSettings', error);
    return data as SessionSettings;
  },

  async upsertSessionMember(
    sessionId: string,
    userId: string,
    role: SessionMemberRole,
    groupId: string | null,
    isActive = true,
  ): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.from('session_members').upsert({
      session_id: sessionId,
      user_id: userId,
      role,
      group_id: groupId,
      is_active: isActive,
    });
    if (error) throw logStructuredError('upsertSessionMember', error);
  },

  async upsertRubricCriterion(
    criterion: Omit<RubricCriterion, 'id'> & { id?: string },
  ): Promise<RubricCriterion> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('rubric_criteria')
      .upsert(criterion)
      .select('*')
      .single();
    if (error) throw logStructuredError('upsertRubricCriterion', error);
    return data as RubricCriterion;
  },

  async deleteRubricCriterion(criterionId: string): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.from('rubric_criteria').delete().eq('id', criterionId);
    if (error) throw logStructuredError('deleteRubricCriterion', error);
  },

  async upsertCommentTemplate(
    tpl: Omit<CommentTemplate, 'id'> & { id?: string },
  ): Promise<CommentTemplate> {
    const client = requireSupabaseClient();
    const { data, error } = await client
      .from('comment_templates')
      .upsert(tpl, { onConflict: 'session_id,tier' })
      .select('*')
      .single();
    if (error) throw logStructuredError('upsertCommentTemplate', error);
    return data as CommentTemplate;
  },

  // ---------- Ballots & RPC ----------
  async listBallotsBySession(
    sessionId: string,
    options: { limit?: number; offset?: number; signal?: AbortSignal } = {},
  ): Promise<BallotRecord[]> {
    const client = requireSupabaseClient();
    const limit = options.limit ?? 500;
    const offset = options.offset ?? 0;
    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('ballots')
          .select(
            '*, evaluator:profiles!ballots_evaluator_id_fkey(full_name), ballot_scores(criterion_id, score)',
          )
          .eq('session_id', sessionId)
          .is('voided_at', null)
          .order('submitted_at', { ascending: false })
          .range(offset, offset + limit - 1)
          .abortSignal(attemptSignal);
        if (error) throw error;

        type RawBallot = Omit<BallotRecord, 'scores' | 'evaluator_name'> & {
          evaluator?: { full_name: string } | null;
          ballot_scores?: Array<{ criterion_id: string; score: number }>;
        };

        return ((data ?? []) as RawBallot[]).map((row) => {
          const scores: Record<string, number> = {};
          for (const s of row.ballot_scores ?? []) {
            scores[s.criterion_id] = Number(s.score);
          }
          return {
            ...row,
            total_score: Number(row.total_score),
            evaluator_name: row.evaluator?.full_name ?? undefined,
            scores,
          };
        });
      },
      { signal: options.signal },
    );
  },

  async submitBallotViaRpc(params: {
    sessionId: string;
    targetGroupId: string;
    scores: Record<string, number>;
    note: string;
    idempotencyKey: string;
    expectedEvaluatorId: string;
  }): Promise<BallotRecord> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('submit_ballot_tx', {
      p_session_id: params.sessionId,
      p_target_group_id: params.targetGroupId,
      p_scores: params.scores,
      p_note: params.note,
      p_idempotency_key: params.idempotencyKey,
      p_expected_evaluator_id: params.expectedEvaluatorId,
    });
    if (error) throw logStructuredError('submitBallotViaRpc', error);
    const b = data as Omit<BallotRecord, 'scores'>;
    return { ...b, scores: params.scores };
  },

  async deleteBallotViaRpc(ballotId: string, reason = ''): Promise<void> {
    const client = requireSupabaseClient();
    const { error } = await client.rpc('delete_ballot_tx', {
      p_ballot_id: ballotId,
      p_reason: reason,
    });
    if (error) throw logStructuredError('deleteBallotViaRpc', error);
  },

  async importLegacyViaRpc(params: {
    sessionId: string;
    ballots: LegacyBallotItem[];
    works: Record<string, string>;
    teacherWeightX2: boolean;
  }): Promise<{ imported: number; skipped: number; errors?: Array<{ index: number; error: string }> }> {
    const client = requireSupabaseClient();
    const { data, error } = await client.rpc('import_legacy_ballots_tx', {
      p_session_id: params.sessionId,
      p_ballots: params.ballots,
      p_works: params.works,
      p_teacher_weight: params.teacherWeightX2,
    });
    if (error) throw logStructuredError('importLegacyViaRpc', error);
    return data as { imported: number; skipped: number; errors?: Array<{ index: number; error: string }> };
  },

  // ---------- Storage ----------
  async listAttachments(classId?: string, signal?: AbortSignal): Promise<AttachmentRecord[]> {
    const client = requireSupabaseClient();
    return withRetry(
      async (attemptSignal) => {
        let query = client
          .from('attachments')
          .select('*')
          .order('created_at', { ascending: false });
        if (classId) query = query.eq('class_id', classId);
        const { data, error } = await query.abortSignal(attemptSignal);
        if (error) throw error;
        return (data ?? []) as AttachmentRecord[];
      },
      { signal },
    );
  },

  async uploadAttachment(params: {
    file: File;
    classId: string;
    sessionId?: string | null;
    groupId?: string | null;
    uploaderId: string;
  }): Promise<AttachmentRecord> {
    const MAX_BYTES = 10 * 1024 * 1024;
    const ALLOWED_MIMES = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
    ]);
    const ALLOWED_EXT = /\.(jpe?g|png|webp|pdf|pptx|docx|txt)$/i;

    if (params.file.size <= 0 || params.file.size > MAX_BYTES) {
      throw logStructuredError(
        'uploadAttachment',
        new Error('STORAGE_ERROR: Kích thước tệp phải từ 1 byte đến tối đa 10MB.'),
      );
    }
    if (!ALLOWED_MIMES.has(params.file.type) || !ALLOWED_EXT.test(params.file.name)) {
      throw logStructuredError(
        'uploadAttachment',
        new Error('STORAGE_ERROR: Định dạng tệp không nằm trong danh sách cho phép (JPG, PNG, WEBP, PDF, DOCX, PPTX, TXT).'),
      );
    }

    const client = requireSupabaseClient();
    const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const folder = params.groupId || 'general';
    const storagePath = `${params.classId}/${folder}/${Date.now()}_${safeName}`;

    const { error: uploadErr } = await client.storage
      .from('project-assets')
      .upload(storagePath, params.file, {
        contentType: params.file.type,
        upsert: false,
      });
    if (uploadErr) throw logStructuredError('uploadAttachment.storage', uploadErr);

    const { data, error: dbErr } = await client
      .from('attachments')
      .insert({
        class_id: params.classId,
        session_id: params.sessionId ?? null,
        group_id: params.groupId ?? null,
        uploader_id: params.uploaderId,
        storage_bucket: 'project-assets',
        storage_path: storagePath,
        file_name: params.file.name,
        mime_type: params.file.type,
        file_size: params.file.size,
      })
      .select('*')
      .single();

    if (dbErr) {
      await client.storage.from('project-assets').remove([storagePath]);
      throw logStructuredError('uploadAttachment.db', dbErr);
    }
    return data as AttachmentRecord;
  },

  async getSignedAttachmentUrl(storagePath: string): Promise<string> {
    const client = requireSupabaseClient();
    const { data, error } = await client.storage
      .from('project-assets')
      .createSignedUrl(storagePath, 120);
    if (error || !data?.signedUrl) {
      throw logStructuredError('getSignedAttachmentUrl', error ?? new Error('Không tạo được signed URL'));
    }
    return data.signedUrl;
  },

  async deleteAttachment(att: AttachmentRecord): Promise<void> {
    const client = requireSupabaseClient();
    // Delete metadata record first (or tolerate missing storage file if already purged) so orphaned DB rows cannot lock UI
    const { error: storageErr } = await client.storage
      .from(att.storage_bucket)
      .remove([att.storage_path]);
    if (storageErr && !String(storageErr.message).toLowerCase().includes('not found')) {
      throw logStructuredError('deleteAttachment.storage', storageErr);
    }

    const { error: dbErr } = await client.from('attachments').delete().eq('id', att.id);
    if (dbErr) throw logStructuredError('deleteAttachment.db', dbErr);
  },

  // ---------- Audit Logs ----------
  async listAuditLogs(
    options: { limit?: number; offset?: number; signal?: AbortSignal } | number = 100,
  ): Promise<AuditLogEntry[]> {
    const client = requireSupabaseClient();
    const limit = typeof options === 'number' ? options : (options.limit ?? 100);
    const offset = typeof options === 'number' ? 0 : (options.offset ?? 0);
    const signal = typeof options === 'number' ? undefined : options.signal;

    return withRetry(
      async (attemptSignal) => {
        const { data, error } = await client
          .from('audit_logs')
          .select('*, actor:profiles!audit_logs_actor_id_fkey(email)')
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1)
          .abortSignal(attemptSignal);
        if (error) throw error;
        return ((data ?? []) as Array<AuditLogEntry & { actor?: { email: string } | null }>).map(
          (row) => ({
            ...row,
            actor_email: row.actor?.email ?? undefined,
          }),
        );
      },
      { signal },
    );
  },
};

export const ROLE_LABELS: Record<SystemRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Quản trị viên',
  TEACHER: 'Giáo viên / BGK',
  JUDGE: 'Giám khảo',
  GROUP_MEMBER: 'Thành viên nhóm',
  VIEWER: 'Người xem',
};
