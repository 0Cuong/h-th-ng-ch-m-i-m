import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import {
  DEFAULT_SESSION_SETTINGS,
  LEGACY_DEFAULT_CRITERIA,
  LEGACY_DEFAULT_GROUPS,
  LEGACY_DEMO_BALLOTS,
} from '../../constants/legacy-seed';
import { computeWeightedGroupStats } from '../../lib/analytics/scoring';
import {
  generateCsvReport,
  generateJsonBackup,
  generateXlsxReport,
  sanitizeCsvCell,
  validateJsonBackup,
} from './export';

test('sanitizeCsvCell prevents CSV formula injection and escapes quotes', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+1+1'), `"'+1+1"`);
  assert.equal(sanitizeCsvCell('-2+3'), `"'-2+3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(sanitizeCsvCell('  =1+1'), `"'  =1+1"`);
  assert.equal(sanitizeCsvCell('\\t+SUM(A1)'), `"'\\t+SUM(A1)"`);
  assert.equal(sanitizeCsvCell('\\uFEFF@SUM(A1)'), `"'\\uFEFF@SUM(A1)"`);
  assert.equal(sanitizeCsvCell(-2), '-2');
  assert.equal(sanitizeCsvCell('Lớp 12A17'), `"Lớp 12A17"`);
});

test('generateCsvReport includes UTF-8 BOM and Vietnamese group headings', () => {
  const stats = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: LEGACY_DEMO_BALLOTS,
    settings: DEFAULT_SESSION_SETTINGS,
  });

  const csv = generateCsvReport({
    sessionTitle: 'STEAM Ngữ Văn 12',
    className: 'Lớp 12A17',
    teacherWeightEnabled: false,
    teacherWeightMultiplier: 2,
    criteria: LEGACY_DEFAULT_CRITERIA,
    stats,
    ballots: LEGACY_DEMO_BALLOTS,
    groups: LEGACY_DEFAULT_GROUPS,
  });

  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Nhóm 2: Múa rối'));
  assert.ok(csv.includes('CHI TIẾT PHIẾU CHẤM'));
});

test('generateXlsxReport creates a valid 5-sheet OOXML workbook archive', () => {
  const stats = computeWeightedGroupStats({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: LEGACY_DEMO_BALLOTS,
    settings: DEFAULT_SESSION_SETTINGS,
  });

  const bytes = generateXlsxReport({
    sessionTitle: 'STEAM Ngữ Văn 12',
    className: 'Lớp 12A17',
    teacherWeightEnabled: true,
    teacherWeightMultiplier: 2,
    criteria: LEGACY_DEFAULT_CRITERIA,
    stats,
    ballots: LEGACY_DEMO_BALLOTS,
    groups: LEGACY_DEFAULT_GROUPS,
  });

  // PK zip signature
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);

  const unzipped = unzipSync(bytes);
  assert.ok(unzipped['xl/workbook.xml']);
  assert.ok(unzipped['xl/worksheets/sheet1.xml']);
  assert.ok(unzipped['xl/worksheets/sheet5.xml']);
  const wbXml = new TextDecoder().decode(unzipped['xl/workbook.xml']);
  assert.ok(wbXml.includes('Summary'));
  assert.ok(wbXml.includes('Leaderboard'));
  assert.ok(wbXml.includes('Group Scores'));
  assert.ok(wbXml.includes('Individual Ballots'));
  assert.ok(wbXml.includes('Criterion Details'));
});

test('generateJsonBackup and validateJsonBackup round-trip cleanly', () => {
  const json = generateJsonBackup({
    groups: LEGACY_DEFAULT_GROUPS,
    criteria: LEGACY_DEFAULT_CRITERIA,
    ballots: LEGACY_DEMO_BALLOTS,
  });
  const check = validateJsonBackup(json);
  assert.equal(check.valid, true);
  assert.equal(check.data?.ballots.length, LEGACY_DEMO_BALLOTS.length);

  const bad = validateJsonBackup('{ invalid json');
  assert.equal(bad.valid, false);
});
