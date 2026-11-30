import type { AppErrorCode } from '@/types/domain';

export class AppError extends Error {
  public readonly code: AppErrorCode;
  public readonly userMessage: string;
  public readonly retryable: boolean;

  constructor(
    code: AppErrorCode,
    userMessage: string,
    technicalMessage?: string,
    retryable = false,
  ) {
    super(technicalMessage || userMessage);
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
    this.retryable = retryable;
  }
}

export function classifyError(err: unknown): AppError {
  if (err instanceof AppError) return err;

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err);

  const msgLower = rawMsg.toLowerCase();

  if (
    msgLower.includes('failed to fetch') ||
    msgLower.includes('network') ||
    msgLower.includes('offline') ||
    msgLower.includes('err_internet_disconnected')
  ) {
    return new AppError(
      'NETWORK_ERROR',
      'Không thể kết nối máy chủ. Dữ liệu nháp vẫn được giữ an toàn trên thiết bị.',
      rawMsg,
      true,
    );
  }

  if (msgLower.includes('auth_error') || msgLower.includes('invalid login') || msgLower.includes('jwt') || msgLower.includes('session')) {
    return new AppError(
      'AUTH_ERROR',
      rawMsg.replace(/^AUTH_ERROR:\s*/i, '') || 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      rawMsg,
      false,
    );
  }

  if (msgLower.includes('permission_error') || msgLower.includes('row-level security') || msgLower.includes('permission denied')) {
    return new AppError(
      'PERMISSION_ERROR',
      rawMsg.replace(/^PERMISSION_ERROR:\s*/i, '') || 'Bạn không có quyền thực hiện thao tác này.',
      rawMsg,
      false,
    );
  }

  if (msgLower.includes('validation_error') || msgLower.includes('violates check constraint') || msgLower.includes('conflict')) {
    return new AppError(
      'VALIDATION_ERROR',
      rawMsg.replace(/^(VALIDATION_ERROR|CONFLICT):\s*/i, ''),
      rawMsg,
      false,
    );
  }

  if (msgLower.includes('rate limit') || msgLower.includes('429') || msgLower.includes('too many requests')) {
    return new AppError(
      'RATE_LIMIT_ERROR',
      'Hệ thống đang chạm giới hạn tần suất (Supabase Free / Rate limit). Vui lòng thử lại sau ít phút.',
      rawMsg,
      true,
    );
  }

  if (msgLower.includes('storage') || msgLower.includes('bucket') || msgLower.includes('payload too large')) {
    return new AppError(
      'STORAGE_ERROR',
      'Không thể xử lý tệp đính kèm trên Storage. Kiểm tra định dạng và dung lượng tối đa 10MB.',
      rawMsg,
      false,
    );
  }

  if (msgLower.includes('realtime') || msgLower.includes('websocket')) {
    return new AppError(
      'REALTIME_ERROR',
      'Kết nối đồng bộ thời gian thực bị gián đoạn.',
      rawMsg,
      true,
    );
  }

  if (msgLower.includes('pgrst') || msgLower.includes('postgres') || msgLower.includes('duplicate key')) {
    return new AppError(
      'DATABASE_ERROR',
      'Lỗi thao tác cơ sở dữ liệu. Vui lòng kiểm tra dữ liệu và thử lại.',
      rawMsg,
      false,
    );
  }

  return new AppError(
    'UNKNOWN_ERROR',
    rawMsg || 'Đã xảy ra lỗi không xác định.',
    rawMsg,
    false,
  );
}

/**
 * Structured logger that strips potential tokens/passwords before recording.
 */
export function logStructuredError(context: string, err: unknown): AppError {
  const classified = classifyError(err);
  const sanitizedMessage = classified.message.replace(
    /(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|Bearer\s+\S+)/gi,
    '[REDACTED]',
  );
  console.error(`[${classified.code}] [${context}] ${sanitizedMessage}`);
  return classified;
}
