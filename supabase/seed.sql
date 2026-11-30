-- CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12 — Seed Data (Idempotent & Trigger-Safe)
-- Chạy SAU khi đã áp dụng migrations 001..016 và tạo ít nhất 1 user active (bootstrap_super_admin.sql).

-- 1. Global default deterministic comment templates (zero-AI)
--    Sử dụng partial unique index uq_comment_templates_global_tier (where session_id is null)
insert into public.comment_templates (session_id, tier, label, overview_template, body_template)
values
  (
    null,
    'EXCELLENT',
    'Xuất sắc',
    'Sản phẩm chuyển thể đạt chất lượng xuất sắc ({{avgTotal}}/100 điểm), thể hiện tư duy thẩm mỹ sắc bén và sự hòa quyện nhuần nhuyễn giữa chất liệu văn học Thành phố Hồ Chí Minh với kỹ thuật STEAM.',
    '{{overview}} Điểm sáng nổi bật của {{groupShortName}} là {{strengthText}} ({{strongestCode}}: {{strongestAvg}}/{{strongestMax}}đ). Để sản phẩm hoàn hảo hơn khi trưng bày/lan tỏa trên Padlet lớp, nhóm cần lưu ý cải thiện thêm về {{improveText}} ({{weakestCode}}: {{weakestAvg}}/{{weakestMax}}đ).'
  ),
  (
    null,
    'GOOD',
    'Tốt',
    'Sản phẩm hoàn thiện chỉn chu, đạt mức Tốt ({{avgTotal}}/100 điểm), giữ trọn tinh thần nguyên tác văn học TP.HCM và vận dụng hiệu quả các yếu tố kỹ thuật – nghệ thuật.',
    '{{overview}} Điểm sáng nổi bật của {{groupShortName}} là {{strengthText}} ({{strongestCode}}: {{strongestAvg}}/{{strongestMax}}đ). Để sản phẩm hoàn hảo hơn khi trưng bày/lan tỏa trên Padlet lớp, nhóm cần lưu ý cải thiện thêm về {{improveText}} ({{weakestCode}}: {{weakestAvg}}/{{weakestMax}}đ).'
  ),
  (
    null,
    'PASS',
    'Đạt',
    'Sản phẩm đạt yêu cầu cơ bản của chuyên đề thực hành chuyển thể ({{avgTotal}}/100 điểm), tuy nhiên nhóm cần đầu tư thêm chiều sâu sáng tạo và độ tinh xảo.',
    '{{overview}} Điểm sáng nổi bật của {{groupShortName}} là {{strengthText}} ({{strongestCode}}: {{strongestAvg}}/{{strongestMax}}đ). Để sản phẩm hoàn hảo hơn khi trưng bày/lan tỏa trên Padlet lớp, nhóm cần lưu ý cải thiện thêm về {{improveText}} ({{weakestCode}}: {{weakestAvg}}/{{weakestMax}}đ).'
  ),
  (
    null,
    'NEEDS_IMPROVEMENT',
    'Cần cố gắng',
    'Sản phẩm còn sơ sài ({{avgTotal}}/100 điểm), nhóm cần bám sát nguyên tác văn học hơn và rà soát lại quy trình thiết kế kỹ thuật – nghệ thuật.',
    '{{overview}} Điểm sáng nổi bật của {{groupShortName}} là {{strengthText}} ({{strongestCode}}: {{strongestAvg}}/{{strongestMax}}đ). Để sản phẩm hoàn hảo hơn khi trưng bày/lan tỏa trên Padlet lớp, nhóm cần lưu ý cải thiện thêm về {{improveText}} ({{weakestCode}}: {{weakestAvg}}/{{weakestMax}}đ).'
  )
on conflict (tier) where session_id is null do nothing;

-- 2. Seed Lớp 12A17, 5 nhóm STEAM, phiên chấm DRAFT -> cài Rubric -> kiểm tra tổng 100 -> OPEN
do $$
declare
  v_owner_id uuid;
  v_class_id uuid := '11111111-1111-4111-8111-111111111217';
  v_session_id uuid := '22222222-2222-4222-8222-222222221217';
  v_existing_status public.session_status;
  v_crit_total numeric(8,2);
begin
  -- Chỉ chọn tài khoản đang hoạt động (is_active = true)
  select id into v_owner_id
  from public.profiles
  where is_active = true
  order by case when system_role = 'SUPER_ADMIN' then 0 else 1 end, created_at asc
  limit 1;

  if v_owner_id is null then
    raise notice 'No active profile found yet; skipping class/session seed until first user signs up.';
    return;
  end if;

  insert into public.classes (id, name, description, school_year, owner_id)
  values (
    v_class_id,
    'Lớp 12A17 — THPT Lương Văn Can',
    'Chuyên đề Dự án STEAM Ngữ Văn 12: Chuyển thể tác phẩm văn học Thành phố Hồ Chí Minh',
    '2025-2026',
    v_owner_id
  )
  on conflict (id) do nothing;

  insert into public.class_members (class_id, user_id, member_role)
  values (v_class_id, v_owner_id, 'TEACHER')
  on conflict (class_id, user_id) do nothing;

  -- Seed 5 nhóm STEAM mặc định
  insert into public.groups (class_id, code, name, project_type, project_title, art_strength, art_improve, display_order)
  values
    (v_class_id, 'G1', 'Nhóm 1: Tranh vẽ nghệ thuật', 'Tranh vẽ nghệ thuật', 'Bông áo cưới (Bình Nguyên Lộc)',
      'ngôn ngữ hội họa, bố cục đường nét và phối màu biểu cảm',
      'chiều sâu thị giác, sự hài hòa giữa mảng chính – phụ và sắc thái biểu cảm của đường nét', 1),
    (v_class_id, 'G2', 'Nhóm 2: Múa rối', 'Múa rối (rối bóng / rối que / rối tay)', 'Mùa len trâu (Sơn Nam)',
      'kỹ thuật chế tác con rối, cơ chế khớp chuyển động và hiệu ứng ánh sáng – bóng đổ sân khấu',
      'độ linh hoạt của khớp điều khiển con rối, sự ăn khớp giữa động tác rối với lời thoại và góc chiếu sáng', 2),
    (v_class_id, 'G3', 'Nhóm 3: Mô hình sa bàn 3D', 'Mô hình sa bàn 3D', 'Người Sài Gòn (Nguyễn Thị Minh Ngọc)',
      'tính toán tỷ lệ kiến trúc không gian, kết cấu vật liệu tái chế và bố trí ánh sáng đèn LED',
      'độ tinh xảo của các chi tiết tạo hình thu nhỏ, độ chắc chắn kết cấu và hiệu ứng ánh sáng tạo chiều sâu', 3),
    (v_class_id, 'G4', 'Nhóm 4: Nghệ thuật tổng hợp 1', 'Nghệ thuật tổng hợp 1 (Ca múa kịch / Nhạc kịch)', 'Cánh đồng bất tận (Nguyễn Ngọc Tư)',
      'sự hòa quyện giữa diễn xuất kịch tính, giai điệu âm nhạc và vũ đạo sân khấu',
      'nhịp điệu chuyển cảnh giữa ca – múa – kịch, đài từ nhân vật và sự đồng đều trong đội hình biểu diễn', 4),
    (v_class_id, 'G5', 'Nhóm 5: Nghệ thuật tổng hợp 2', 'Nghệ thuật tổng hợp 2 (Hát múa kết hợp kịch nói)', 'Kính vạn hoa (Nguyễn Nhật Ánh)',
      'kết hợp nhuần nhuyễn hát múa nghệ thuật với hành động kịch giàu cảm xúc',
      'sự liền mạch trong kịch bản chuyển thể, âm lượng giọng hát/lời thoại và khả năng làm chủ sân khấu', 5)
  on conflict (class_id, code) do nothing;

  select status into v_existing_status
  from public.scoring_sessions
  where id = v_session_id;

  -- Tạo phiên ở trạng thái DRAFT trước để tuân thủ trigger guard_rubric_immutability
  if v_existing_status is null then
    insert into public.scoring_sessions (id, class_id, title, description, status, created_by)
    values (
      v_session_id,
      v_class_id,
      'Đợt báo cáo Dự án STEAM Ngữ Văn 12 — Lớp 12A17',
      'Đánh giá 05 nhóm chuyển thể tác phẩm văn học TP.HCM theo Rubric 100 điểm',
      'DRAFT',
      v_owner_id
    );
  end if;

  insert into public.session_settings (
    session_id, teacher_weight_enabled, teacher_weight_multiplier,
    self_scoring_enabled, allow_ballot_editing, show_live_results,
    allow_public_results, scoring_increment, rounding_precision
  )
  values (v_session_id, false, 2.00, false, false, true, false, 0.50, 2)
  on conflict (session_id) do nothing;

  insert into public.session_members (session_id, user_id, role, is_active)
  values (v_session_id, v_owner_id, 'TEACHER', true)
  on conflict (session_id, user_id) do nothing;

  -- Chỉ chèn Rubric khi phiên đang DRAFT
  if coalesce(v_existing_status, 'DRAFT') = 'DRAFT' then
    insert into public.rubric_criteria (
      session_id, code, name, description, max_score, default_score, strength_phrase, improve_phrase, display_order, is_required
    )
    values
      (v_session_id, 'TC1', 'Giá trị Chuyển thể Văn học & Bản sắc TP.HCM',
        'Bám sát nguyên tác, chuyển dịch sáng tạo sang ngôn ngữ mới, làm nổi bật văn hóa & con người TP.HCM.',
        35, 28,
        'khả năng giải mã sâu sắc "linh hồn" nguyên tác, làm bật lên hơi thở văn hóa và vẻ đẹp con người Thành phố Hồ Chí Minh',
        'việc khai thác chiều sâu tư tưởng của nguyên tác văn học và làm rõ nét đặc trưng vùng đất Sài Gòn – TP.HCM',
        1, true),
      (v_session_id, 'TC2', 'Chất lượng Nghệ thuật & Kỹ thuật STEAM',
        'Tính thẩm mỹ, tỷ lệ hình học, ánh sáng, âm thanh, vật liệu tái chế và kỹ năng tạo hình/biểu diễn.',
        30, 24,
        'chất lượng tạo hình và kỹ thuật STEAM ấn tượng, vận dụng nhuần nhuyễn ',
        'chất lượng nghệ thuật và kỹ thuật STEAM, đặc biệt là ',
        2, true),
      (v_session_id, 'TC3', 'Ứng dụng Công nghệ số, AI & Bản quyền',
        'Khai thác AI hợp lý trong sản phẩm học tập, kiểm chứng thông tin, tích hợp mã QR/hồ sơ số và tuân thủ Luật SHTT.',
        15, 12,
        'tư duy làm chủ công nghệ số và GenAI minh bạch, tích hợp mã QR mượt mà và tuân thủ nghiêm túc Luật Sở hữu trí tuệ',
        'việc ứng dụng công cụ số, hoàn thiện Nhật ký sử dụng AI (AI Logbook) và đối chiếu kiểm chứng thông tin',
        3, true),
      (v_session_id, 'TC4', 'Thuyết trình & Phản biện Báo cáo',
        'Trình bày tự tin, mạch lạc ý đồ nghệ thuật và trả lời thuyết phục câu hỏi phản biện.',
        10, 8,
        'phong thái thuyết trình tự tin, mạch lạc, lý giải thuyết phục ý đồ nghệ thuật và phản biện sắc bén',
        'kỹ năng thuyết trình trực quan, kết nối chặt chẽ giữa sản phẩm với nguyên tác và sự chủ động khi phản biện',
        4, true),
      (v_session_id, 'TC5', 'Hợp tác nhóm & Hồ sơ quá trình',
        'Phân công đồng đều giữa các thành viên, hồ sơ Google Drive đầy đủ PHT 1, PHT 2, PHT 3.',
        10, 8,
        'tinh thần hợp tác nhóm đồng đều, phân công khoa học và hồ sơ học tập số trên Google Drive chỉn chu',
        'sự phối hợp đồng đều giữa các ban chuyên môn và tính đầy đủ của minh chứng quá trình trên Google Drive',
        5, true)
    on conflict (session_id, code) do nothing;

    select coalesce(sum(max_score), 0) into v_crit_total
    from public.rubric_criteria
    where session_id = v_session_id;

    if v_crit_total <> 100 then
      raise exception 'SEED_VALIDATION_ERROR: Tổng điểm Rubric mẫu phải bằng 100 (hiện tại: %).', v_crit_total;
    end if;

    -- Chuyển sang OPEN sau khi cấu hình Rubric & Settings hoàn tất
    perform set_config('app.allow_session_status_change', 'true', true);
    update public.scoring_sessions
    set status = 'OPEN'
    where id = v_session_id and status = 'DRAFT';
  end if;
end $$;
