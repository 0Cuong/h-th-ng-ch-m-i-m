import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSubmitCloudBallot,
  getCapabilityMatrixRows,
  hasSystemCapability,
} from './capabilities';

test('canSubmitCloudBallot strictly blocks GROUP_MEMBER and VIEWER and allows TEACHER/JUDGE', () => {
  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'GROUP_MEMBER',
      sessionMemberRole: 'GROUP_MEMBER',
      sessionMemberActive: true,
      isClassTeacherOrOwner: false,
    }),
    false,
  );

  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'VIEWER',
      sessionMemberRole: 'VIEWER',
      sessionMemberActive: true,
      isClassTeacherOrOwner: false,
    }),
    false,
  );

  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'JUDGE',
      sessionMemberRole: 'JUDGE',
      sessionMemberActive: false,
      isClassTeacherOrOwner: false,
    }),
    false,
  );

  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'JUDGE',
      sessionMemberRole: 'JUDGE',
      sessionMemberActive: true,
      isClassTeacherOrOwner: false,
    }),
    true,
  );

  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'TEACHER',
      sessionMemberRole: null,
      sessionMemberActive: false,
      isClassTeacherOrOwner: true,
    }),
    true,
  );

  assert.equal(
    canSubmitCloudBallot({
      systemRole: 'SUPER_ADMIN',
      sessionMemberRole: null,
      sessionMemberActive: false,
      isClassTeacherOrOwner: false,
    }),
    true,
  );
});

test('hasSystemCapability enforces admin, academic, and scoring boundaries', () => {
  assert.equal(hasSystemCapability('SUPER_ADMIN', 'MANAGE_USERS'), true);
  assert.equal(hasSystemCapability('ADMIN', 'VIEW_AUDIT_LOGS'), true);
  assert.equal(hasSystemCapability('TEACHER', 'MANAGE_SESSIONS'), true);
  assert.equal(hasSystemCapability('TEACHER', 'MANAGE_USERS'), false);
  assert.equal(hasSystemCapability('JUDGE', 'SCORE_CLOUD'), true);
  assert.equal(hasSystemCapability('JUDGE', 'MANAGE_RUBRIC'), false);
  assert.equal(hasSystemCapability('GROUP_MEMBER', 'SCORE_CLOUD'), false);
  assert.equal(hasSystemCapability('VIEWER', 'UPLOAD_ATTACHMENTS'), false);
  assert.equal(hasSystemCapability(null, 'SCORE_CLOUD'), false);
});

test('getCapabilityMatrixRows accurately reflects GROUP_MEMBER read-only scoring policy', () => {
  const rows = getCapabilityMatrixRows();
  assert.ok(rows.length >= 6);
  const groupMemberRow = rows.find((r) => r.cap.includes('GROUP_MEMBER'));
  assert.ok(groupMemberRow);
  assert.ok(groupMemberRow.roles.includes('KHÔNG có quyền gửi phiếu chấm'));
});
