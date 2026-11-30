import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError, classifyError, logStructuredError } from './errors';

test('classifyError distinguishes TIMEOUT_ERROR, CONFLICT, NETWORK_ERROR, AUTH_ERROR, and VALIDATION_ERROR', () => {
  assert.equal(classifyError(new DOMException('The operation was aborted', 'AbortError')).code, 'TIMEOUT_ERROR');
  assert.equal(classifyError(new Error('Request timed out after 15000ms')).code, 'TIMEOUT_ERROR');
  assert.equal(classifyError(new Error('CONFLICT: Khóa idempotency đã tồn tại với nội dung khác.')).code, 'CONFLICT');
  assert.equal(classifyError(new Error('Failed to fetch')).code, 'NETWORK_ERROR');
  assert.equal(classifyError(new Error('AUTH_ERROR: JWT expired')).code, 'AUTH_ERROR');
  assert.equal(classifyError(new Error('PERMISSION_ERROR: row-level security violation')).code, 'PERMISSION_ERROR');
  assert.equal(classifyError(new Error('VALIDATION_ERROR: Điểm vượt mức tối đa')).code, 'VALIDATION_ERROR');
  assert.equal(classifyError(new Error('429 Too Many Requests')).code, 'RATE_LIMIT_ERROR');

  const passthrough = new AppError('CONFLICT', 'Đã tồn tại', 'raw', false);
  assert.equal(classifyError(passthrough), passthrough);
});

test('logStructuredError redacts JWT and Bearer secrets before logging', () => {
  const originalError = console.error;
  const captured: string[] = [];
  console.error = (...args: unknown[]) => {
    captured.push(args.map(String).join(' '));
  };

  try {
    logStructuredError(
      'unit-test',
      new Error('Authorization failed with Bearer supersecret123 and token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature_abc'),
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(captured.length, 1);
  assert.ok(!captured[0].includes('supersecret123'));
  assert.ok(!captured[0].includes('signature_abc'));
  assert.ok(captured[0].includes('[REDACTED]'));
});
