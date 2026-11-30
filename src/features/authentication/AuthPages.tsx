import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, LogIn, MailCheck, ShieldCheck, UserPlus } from 'lucide-react';
import { APP_CONFIG } from '@/app/app-config';
import { InlineAlert, PageHeader } from '@/components/ui/Primitives';
import { useAuth } from '@/features/authentication/auth-context';
import { classifyError } from '@/lib/utils/errors';
import {
  forgotPasswordSchema,
  loginSchema,
  profileSchema,
  registerSchema,
} from '@/schemas/validation';
import { ROLE_LABELS, supabaseApi } from '@/services/supabase-api';
import { useApp } from '@/stores/app-context';
import type { z } from 'zod';

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;
type ForgotForm = z.infer<typeof forgotPasswordSchema>;
type ProfileForm = z.infer<typeof profileSchema>;

const UnconfiguredSupabaseNotice: React.FC = () => (
  <InlineAlert
    variant="warning"
    title="Chưa cấu hình Supabase Cloud"
    description="Cần thiết lập VITE_SUPABASE_URL và VITE_SUPABASE_PUBLISHABLE_KEY trong tệp môi trường (.env) để đăng nhập và đồng bộ dữ liệu nhiều thiết bị. Bạn vẫn có thể sử dụng ngay Chế độ Thực hành Rubric Cục bộ."
    action={
      <div className="flex items-center gap-2">
        <Link
          to="/status"
          className="px-3 py-1.5 rounded-lg border border-amber-400 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap"
        >
          Kiểm tra cấu hình
        </Link>
        <Link
          to="/sandbox"
          className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-600 whitespace-nowrap"
        >
          Chấm thử cục bộ
        </Link>
      </div>
    }
  />
);

export const LoginPage: React.FC = () => {
  const { signIn, authError } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginForm) => {
    setSubmitError(null);
    try {
      await signIn(values.email, values.password);
      pushToast('success', 'Đăng nhập thành công.');
      navigate('/');
    } catch (err) {
      setSubmitError(classifyError(err).userMessage);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8 space-y-5">
      <PageHeader
        title="Đăng nhập Hệ thống"
        subtitle="Xác thực bằng Supabase Auth để chấm điểm trực tuyến và đồng bộ thời gian thực."
      />

      {!APP_CONFIG.isSupabaseConfigured && <UnconfiguredSupabaseNotice />}
      {(submitError || authError) && (
        <InlineAlert
          variant="error"
          title="Không thể đăng nhập"
          description={submitError ?? authError ?? ''}
        />
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div>
          <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Email tài khoản
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            {...register('email')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
            placeholder="giaovien@truong.edu.vn"
          />
          {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
        </div>

        <div>
          <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Mật khẩu
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            {...register('password')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
          />
          {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || !APP_CONFIG.isSupabaseConfigured}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
        >
          <LogIn className="w-4 h-4" />
          {isSubmitting ? 'Đang xác thực...' : 'Đăng nhập'}
        </button>

        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
          <Link to="/register" className="text-red-700 dark:text-red-400 font-semibold hover:underline">
            Tạo tài khoản mới
          </Link>
          <Link to="/forgot-password" className="text-slate-600 dark:text-slate-400 hover:underline">
            Quên mật khẩu?
          </Link>
        </div>
      </form>
    </div>
  );
};

export const RegisterPage: React.FC = () => {
  const { signUp } = useAuth();
  const { pushToast } = useApp();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterForm) => {
    setSubmitError(null);
    try {
      const res = await signUp(values.fullName, values.email, values.password);
      if (res.needsEmailConfirm) {
        setNeedsConfirm(true);
        pushToast('info', 'Vui lòng kiểm tra email để xác nhận tài khoản.');
      } else {
        pushToast('success', 'Đăng ký tài khoản thành công.');
        navigate('/');
      }
    } catch (err) {
      setSubmitError(classifyError(err).userMessage);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8 space-y-5">
      <PageHeader
        title="Đăng ký Tài khoản"
        subtitle="Tài khoản mới mặc định có vai trò VIEWER và được quản trị viên phân quyền vào lớp/phiên chấm."
      />

      {!APP_CONFIG.isSupabaseConfigured && <UnconfiguredSupabaseNotice />}
      {submitError && (
        <InlineAlert variant="error" title="Đăng ký thất bại" description={submitError} />
      )}
      {needsConfirm && (
        <InlineAlert
          variant="success"
          title="Đã gửi email xác thực"
          description="Kiểm tra hộp thư của bạn và bấm vào liên kết xác nhận trước khi đăng nhập."
        />
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div>
          <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Họ và tên
          </label>
          <input
            id="reg-name"
            type="text"
            {...register('fullName')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            placeholder="Nguyễn Văn A"
          />
          {errors.fullName && <p className="mt-1 text-xs text-red-600">{errors.fullName.message}</p>}
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Email
          </label>
          <input
            id="reg-email"
            type="email"
            {...register('email')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
        </div>

        <div>
          <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Mật khẩu (tối thiểu 8 ký tự)
          </label>
          <input
            id="reg-pass"
            type="password"
            {...register('password')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>}
        </div>

        <div>
          <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Xác nhận mật khẩu
          </label>
          <input
            id="reg-confirm"
            type="password"
            {...register('confirmPassword')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          {errors.confirmPassword && (
            <p className="mt-1 text-xs text-red-600">{errors.confirmPassword.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || !APP_CONFIG.isSupabaseConfigured}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <UserPlus className="w-4 h-4" />
          {isSubmitting ? 'Đang tạo tài khoản...' : 'Đăng ký'}
        </button>

        <div className="text-xs text-center pt-2 border-t border-slate-200 dark:border-slate-800">
          Đã có tài khoản?{' '}
          <Link to="/login" className="text-red-700 dark:text-red-400 font-semibold hover:underline">
            Đăng nhập
          </Link>
        </div>
      </form>
    </div>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { sendPasswordReset } = useAuth();
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotForm>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const onSubmit = async (values: ForgotForm) => {
    setErrorMsg(null);
    try {
      await sendPasswordReset(values.email);
      setSent(true);
    } catch (err) {
      setErrorMsg(classifyError(err).userMessage);
    }
  };

  return (
    <div className="max-w-md mx-auto py-8 space-y-5">
      <PageHeader
        title="Khôi phục Mật khẩu"
        subtitle="Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu từ Supabase Auth."
      />
      {!APP_CONFIG.isSupabaseConfigured && <UnconfiguredSupabaseNotice />}
      {errorMsg && <InlineAlert variant="error" title="Lỗi gửi yêu cầu" description={errorMsg} />}
      {sent && (
        <InlineAlert
          variant="success"
          title="Đã gửi email khôi phục"
          description="Kiểm tra hộp thư đến hoặc thư rác để hoàn tất đặt lại mật khẩu."
        />
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div>
          <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Email
          </label>
          <input
            id="forgot-email"
            type="email"
            {...register('email')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || !APP_CONFIG.isSupabaseConfigured}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-semibold"
        >
          <MailCheck className="w-4 h-4" />
          {isSubmitting ? 'Đang gửi...' : 'Gửi liên kết đặt lại'}
        </button>

        <div className="text-xs text-center pt-2 border-t border-slate-200 dark:border-slate-800">
          <Link to="/login" className="text-slate-600 dark:text-slate-400 hover:underline">
            Quay lại đăng nhập
          </Link>
        </div>
      </form>
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { profile, status, refreshProfile } = useAuth();
  const { setTheme, setReducedMotionPref, pushToast } = useApp();
  const [saving, setSaving] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    values: {
      full_name: profile?.full_name ?? '',
      theme_preference: profile?.theme_preference ?? 'system',
      reduced_motion: profile?.reduced_motion ?? false,
    },
  });

  if (status !== 'AUTHENTICATED' || !profile) {
    return (
      <div className="max-w-xl mx-auto py-8 space-y-4">
        <PageHeader title="Hồ sơ Cá nhân" />
        <InlineAlert
          variant="info"
          title="Chưa đăng nhập"
          description="Đăng nhập tài khoản Supabase để quản lý hồ sơ cá nhân và đồng bộ tùy chọn giao diện."
          action={
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-lg bg-red-700 text-white text-xs font-semibold"
            >
              Đăng nhập
            </Link>
          }
        />
      </div>
    );
  }

  const onSubmit = async (values: ProfileForm) => {
    setSaving(true);
    try {
      await supabaseApi.updateMyProfile(profile.id, values);
      setTheme(values.theme_preference);
      setReducedMotionPref(values.reduced_motion);
      await refreshProfile();
      pushToast('success', 'Đã cập nhật hồ sơ cá nhân.');
    } catch (err) {
      pushToast('error', classifyError(err).userMessage);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-xl space-y-5">
      <PageHeader
        title="Hồ sơ Cá nhân"
        subtitle="Thông tin tài khoản được bảo vệ bởi RLS — vai trò hệ thống chỉ có Super Admin mới có thể thay đổi."
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{profile.email}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Vai trò: <span className="font-semibold text-slate-800 dark:text-slate-200">{ROLE_LABELS[profile.system_role]}</span>
          </p>
        </div>
        <KeyRound className="w-5 h-5 text-slate-400" />
      </div>

      <form
        onSubmit={handleSubmit(onSubmit)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div>
          <label htmlFor="prof-name" className="block text-xs font-semibold mb-1.5">
            Họ và tên
          </label>
          <input
            id="prof-name"
            type="text"
            {...register('full_name')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          {errors.full_name && <p className="mt-1 text-xs text-red-600">{errors.full_name.message}</p>}
        </div>

        <div>
          <label htmlFor="prof-theme" className="block text-xs font-semibold mb-1.5">
            Giao diện mặc định
          </label>
          <select
            id="prof-theme"
            {...register('theme_preference')}
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="system">Theo hệ thống (System)</option>
            <option value="light">Sáng (Light)</option>
            <option value="dark">Tối (Dark)</option>
          </select>
        </div>

        <label className="flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            {...register('reduced_motion')}
            className="w-4 h-4 accent-red-700 rounded"
          />
          <span>Giảm chuyển động (Reduced Motion)</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-semibold disabled:opacity-60"
        >
          {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
        </button>
      </form>
    </div>
  );
};
