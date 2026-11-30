import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(80),
    email: z.string().trim().email('Email không hợp lệ'),
    password: z
      .string()
      .min(8, 'Mật khẩu tối thiểu 8 ký tự')
      .max(128),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp',
    path: ['confirmPassword'],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ'),
});

export const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(80),
  theme_preference: z.enum(['light', 'dark', 'system']),
  reduced_motion: z.boolean(),
});

export const classSchema = z.object({
  name: z.string().trim().min(2, 'Tên lớp tối thiểu 2 ký tự').max(120),
  description: z.string().trim().max(500),
  school_year: z.string().trim().min(4).max(20),
});

export const groupSchema = z.object({
  code: z.string().trim().min(1, 'Mã nhóm bắt buộc').max(24),
  name: z.string().trim().min(2, 'Tên nhóm tối thiểu 2 ký tự').max(140),
  project_type: z.string().trim().max(120),
  project_title: z.string().trim().max(160),
  description: z.string().trim().max(500),
  art_strength: z.string().trim().max(300),
  art_improve: z.string().trim().max(300),
  display_order: z.number().int().min(0),
});

export const sessionSchema = z.object({
  class_id: z.string().min(1, 'Vui lòng chọn lớp học'),
  title: z.string().trim().min(3, 'Tên phiên tối thiểu 3 ký tự').max(160),
  description: z.string().trim().max(500),
  teacher_weight_enabled: z.boolean(),
  teacher_weight_multiplier: z.number().min(1).max(10),
  self_scoring_enabled: z.boolean(),
  allow_ballot_editing: z.boolean(),
  show_live_results: z.boolean(),
  allow_public_results: z.boolean(),
  scoring_increment: z.number().min(0.1).max(5),
});

export const rubricCriterionSchema = z
  .object({
    code: z.string().trim().min(1, 'Mã tiêu chí bắt buộc').max(20),
    name: z.string().trim().min(2, 'Tên tiêu chí bắt buộc').max(160),
    description: z.string().trim().max(500),
    max_score: z.number().positive('Điểm tối đa phải > 0').max(1000),
    default_score: z.number().min(0, 'Điểm mặc định không được âm'),
    strength_phrase: z.string().trim().max(300),
    improve_phrase: z.string().trim().max(300),
    display_order: z.number().int().min(0),
    is_required: z.boolean(),
  })
  .refine((c) => c.default_score <= c.max_score, {
    message: 'Điểm mặc định không thể lớn hơn điểm tối đa',
    path: ['default_score'],
  });

export const legacyBallotSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string().optional().default(''),
  evaluator: z.string().min(1),
  targetGroup: z.string().min(1),
  scores: z.record(z.string(), z.number().min(0)),
  total: z.number().min(0).optional(),
  note: z.string().optional().default(''),
});

export const legacyWorksSchema = z.record(z.string(), z.string());
