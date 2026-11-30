import { zipSync, strToU8 } from 'fflate';
import { z } from 'zod';
import { sortStatsByRank } from '@/lib/analytics/scoring';
import type {
  BallotRecord,
  GroupComputedStats,
  GroupEntity,
  RubricCriterion,
  ScoringSession,
} from '@/types/domain';

const FORMULA_INJECTION_RE = /^[\\s\\uFEFF]*[=+\\-@]/;

/**
 * Protects against CSV formula injection (Excel/Sheets DDE/formula execution)
 * and escapes quotes per RFC 4180.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let safe = value;
  if (FORMULA_INJECTION_RE.test(safe)) {
    safe = `'${safe}`;
  }
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface ReportContext {
  sessionTitle: string;
  className: string;
  teacherWeightEnabled: boolean;
  teacherWeightMultiplier: number;
  criteria: RubricCriterion[];
  stats: GroupComputedStats[];
  ballots: BallotRecord[];
  groups: GroupEntity[];
}

export function generateCsvReport(ctx: ReportContext): string {
  const ranked = sortStatsByRank(ctx.stats);
  const sortedCriteria = [...ctx.criteria].sort((a, b) => a.display_order - b.display_order);

  const lines: string[] = [];
  lines.push(sanitizeCsvCell(`BẢNG TỔNG HỢP KẾT QUẢ CHẤM ĐIỂM — ${ctx.sessionTitle}`));
  lines.push(
    sanitizeCsvCell(
      `Lớp: ${ctx.className} | Hệ số GV: ${
        ctx.teacherWeightEnabled ? `x${ctx.teacherWeightMultiplier}` : 'Không (1x)'
      }`,
    ),
  );
  lines.push('');

  const summaryHeader = [
    'Hạng',
    'Mã nhóm',
    'Tên nhóm',
    'Loại hình',
    'Tác phẩm',
    'Số phiếu',
    ...sortedCriteria.map((c) => `TB ${c.code} (${c.max_score}đ)`),
    'Tổng TB',
    'Thang 10',
    'Xếp loại',
    'Nhận xét chuyên môn',
  ];
  lines.push(summaryHeader.map((h) => sanitizeCsvCell(h)).join(','));

  for (const item of ranked) {
    const row: Array<string | number> = [
      item.rank !== null ? item.rank : '',
      item.group.code,
      item.group.name,
      item.group.project_type,
      item.group.project_title,
      item.ballotCount,
      ...sortedCriteria.map((c) =>
        item.ballotCount > 0 ? Number((item.avgCriteria[c.id] ?? 0).toFixed(2)) : '',
      ),
      item.ballotCount > 0 ? Number(item.avgTotal.toFixed(2)) : '',
      item.ballotCount > 0 ? Number(item.tenScale.toFixed(2)) : '',
      item.ratingLabel,
      item.autoComment,
    ];
    lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(','));
  }

  lines.push('');
  lines.push(sanitizeCsvCell('CHI TIẾT PHIẾU CHẤM'));
  const ballotHeader = [
    'Thời gian',
    'Người chấm',
    'Vai trò',
    'Nhóm được chấm',
    ...sortedCriteria.map((c) => `${c.code} (${c.max_score})`),
    'Tổng điểm',
    'Ghi chú',
    'Nguồn',
  ];
  lines.push(ballotHeader.map((h) => sanitizeCsvCell(h)).join(','));

  for (const b of ctx.ballots) {
    const grp = ctx.groups.find((g) => g.id === b.target_group_id);
    const evalLabel = b.is_legacy_unverified
      ? `${b.legacy_evaluator_code ?? 'LEGACY'} (Legacy)`
      : b.evaluator_name || b.evaluator_role;

    const row: Array<string | number> = [
      b.legacy_timestamp || b.submitted_at,
      evalLabel,
      b.evaluator_role,
      grp ? grp.name : b.target_group_id,
      ...sortedCriteria.map((c) => b.scores[c.id] ?? 0),
      b.total_score,
      b.note,
      b.is_legacy_unverified ? 'Legacy Import' : 'Verified',
    ];
    lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(','));
  }

  // Prepend UTF-8 BOM for proper Vietnamese rendering in Microsoft Excel
  return `\uFEFF${lines.join('\n')}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx: number): string {
  let n = colIdx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

type CellValue = string | number | boolean | null | undefined;

function buildWorksheetXml(rows: CellValue[][]): string {
  const rowXml = rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((val, cIdx) => {
          if (val === null || val === undefined || val === '') return '';
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          const styleAttr = rIdx === 0 ? ' s="1"' : '';
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          let text = String(val);
          if (FORMULA_INJECTION_RE.test(text)) {
            text = `'${text}`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(
            text,
          )}</t></is></c>`;
        })
        .filter(Boolean)
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
}

/**
 * Generates a real multi-sheet OOXML (.xlsx) workbook with 5 worksheets:
 * Summary, Leaderboard, Group Scores, Individual Ballots, Criterion Details.
 */
export function generateXlsxReport(ctx: ReportContext): Uint8Array {
  const ranked = sortStatsByRank(ctx.stats);
  const sortedCriteria = [...ctx.criteria].sort((a, b) => a.display_order - b.display_order);

  const summaryRows: CellValue[][] = [
    ['Thông số', 'Giá trị'],
    ['Hệ thống', 'CHẤM ĐIỂM & NHẬN XÉT DỰ ÁN STEAM NGỮ VĂN 12'],
    ['Lớp học', ctx.className],
    ['Phiên chấm', ctx.sessionTitle],
    ['Tổng số nhóm', ctx.groups.length],
    ['Tổng số phiếu', ctx.ballots.length],
    [
      'Hệ số Giáo viên',
      ctx.teacherWeightEnabled ? `Bật (x${ctx.teacherWeightMultiplier})` : 'Tắt (1x)',
    ],
    ['Thời gian xuất', new Date().toISOString()],
  ];

  const leaderboardRows: CellValue[][] = [
    ['Hạng', 'Mã nhóm', 'Tên nhóm', 'Tác phẩm', 'Số phiếu', 'Tổng TB', 'Thang 10', 'Xếp loại'],
    ...ranked.map((r) => [
      r.rank ?? '-',
      r.group.code,
      r.group.name,
      r.group.project_title,
      r.ballotCount,
      r.ballotCount > 0 ? Number(r.avgTotal.toFixed(2)) : '-',
      r.ballotCount > 0 ? Number(r.tenScale.toFixed(2)) : '-',
      r.ratingLabel,
    ]),
  ];

  const groupScoresRows: CellValue[][] = [
    [
      'Mã nhóm',
      'Tên nhóm',
      ...sortedCriteria.map((c) => `${c.code} (/${c.max_score})`),
      'Tổng TB',
      'Nhận xét chuyên môn',
    ],
    ...ctx.stats.map((s) => [
      s.group.code,
      s.group.name,
      ...sortedCriteria.map((c) =>
        s.ballotCount > 0 ? Number((s.avgCriteria[c.id] ?? 0).toFixed(2)) : '-',
      ),
      s.ballotCount > 0 ? Number(s.avgTotal.toFixed(2)) : '-',
      s.autoComment,
    ]),
  ];

  const ballotRows: CellValue[][] = [
    [
      'ID phiếu',
      'Thời gian',
      'Người chấm',
      'Vai trò',
      'Nhóm',
      ...sortedCriteria.map((c) => c.code),
      'Tổng điểm',
      'Ghi chú',
      'Legacy',
    ],
    ...ctx.ballots.map((b) => {
      const grp = ctx.groups.find((g) => g.id === b.target_group_id);
      return [
        b.id,
        b.legacy_timestamp || b.submitted_at,
        b.is_legacy_unverified
          ? `${b.legacy_evaluator_code ?? 'LEGACY'} (Chưa xác minh)`
          : b.evaluator_name || b.evaluator_role,
        b.evaluator_role,
        grp ? grp.name : b.target_group_id,
        ...sortedCriteria.map((c) => b.scores[c.id] ?? 0),
        b.total_score,
        b.note,
        b.is_legacy_unverified ? 'Có' : 'Không',
      ];
    }),
  ];

  const criterionRows: CellValue[][] = [
    ['Mã', 'Tên tiêu chí', 'Mô tả', 'Điểm tối đa', 'Điểm mặc định', 'Bắt buộc'],
    ...sortedCriteria.map((c) => [
      c.code,
      c.name,
      c.description,
      c.max_score,
      c.default_score,
      c.is_required ? 'Có' : 'Không',
    ]),
  ];

  const sheets = [
    { name: 'Summary', rows: summaryRows },
    { name: 'Leaderboard', rows: leaderboardRows },
    { name: 'Group Scores', rows: groupScoresRows },
    { name: 'Individual Ballots', rows: ballotRows },
    { name: 'Criterion Details', rows: criterionRows },
  ];

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('\n  ')}
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map(
        (s, i) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('\n    ')}
  </sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="1" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`),
  };

  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(buildWorksheetXml(s.rows));
  });

  return zipSync(files, { level: 6 });
}

const jsonBackupSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  session: z.custom<ScoringSession>().optional(),
  groups: z.array(
    z.object({
      id: z.string().min(1),
      code: z.string().min(1),
      name: z.string().min(1),
      project_type: z.string().optional().default(''),
      project_title: z.string().optional().default(''),
      display_order: z.number().int().optional().default(1),
    }),
  ),
  criteria: z.array(
    z.object({
      id: z.string().min(1),
      code: z.string().min(1),
      name: z.string().min(1),
      max_score: z.number().positive(),
    }),
  ),
  ballots: z.array(
    z.object({
      id: z.string().min(1),
      target_group_id: z.string().min(1),
      total_score: z.number().min(0),
      note: z.string().optional().default(''),
      scores: z.record(z.string(), z.number().min(0)),
    }),
  ),
});

export type JsonBackupPayload = z.infer<typeof jsonBackupSchema>;

export function generateJsonBackup(ctx: {
  session?: ScoringSession;
  groups: GroupEntity[];
  criteria: RubricCriterion[];
  ballots: BallotRecord[];
}): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      note: 'Tệp xuất cục bộ từ thiết bị người dùng (không phải bản sao lưu máy chủ tự động).',
      session: ctx.session,
      groups: ctx.groups,
      criteria: ctx.criteria,
      ballots: ctx.ballots,
    },
    null,
    2,
  );
}

export function validateJsonBackup(rawText: string): {
  valid: boolean;
  data?: JsonBackupPayload;
  error?: string;
} {
  try {
    const parsed: unknown = JSON.parse(rawText);
    const result = jsonBackupSchema.safeParse(parsed);
    if (!result.success) {
      return {
        valid: false,
        error: result.error.issues.map((i) => i.message).join('; '),
      };
    }
    return { valid: true, data: result.data };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'JSON không hợp lệ.',
    };
  }
}

export function triggerFileDownload(
  content: BlobPart,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
