import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import { buildOfflineCommitteeReport } from '../services/gemini/creditPlanPipeline';
import { buildCreditReportHwpx } from '../services/export/creditReportHwpxBuilder';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';

describe('creditReportHwpxBuilder (.hwpx ZIP structure & OWPML validity)', () => {
  it('writes uncompressed mimetype first (STORE) and emits valid escaped OWPML tables & page break', async () => {
    const dataset = generateRealisticSampleDataset(60, 20260302);
    const config = {
      ...DEFAULT_SIMULATION_CONFIG,
      schoolName: '한빛<과학&인문>고등학교',
    };

    const analysis = analyzeDemand(
      dataset.subjects,
      dataset.teacherCapacities,
      dataset.anonymizedStudents,
      config
    );
    const scenarios = solveAllScenariosOffline(
      dataset.subjects,
      dataset.teacherCapacities,
      dataset.anonymizedStudents,
      analysis,
      config
    );
    const report = buildOfflineCommitteeReport(analysis, scenarios.current, config);

    const built = await buildCreditReportHwpx({
      analysis,
      scenario: scenarios.current,
      subjects: dataset.subjects,
      report,
      config,
    });

    // 1. Binary ZIP local file header inspection:
    // Bytes 0..3 = PK\x03\x04, bytes 8..9 = compression method (0 = STORE),
    // bytes 26..27 = filename length (8 for 'mimetype'), bytes 30..37 = 'mimetype'
    const bytes = built.uint8Array;
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const compressionMethod = bytes[8] | (bytes[9] << 8);
    expect(compressionMethod).toBe(0); // STORE (uncompressed)

    const filenameLen = bytes[26] | (bytes[27] << 8);
    const firstFileName = new TextDecoder().decode(bytes.slice(30, 30 + filenameLen));
    expect(firstFileName).toBe('mimetype');

    // 2. Inspect archive contents via JSZip
    const zip = await JSZip.loadAsync(bytes);
    const mimeContent = await zip.file('mimetype')?.async('string');
    expect(mimeContent).toBe('application/hwp+zip');

    expect(zip.file('META-INF/container.xml')).not.toBeNull();
    expect(zip.file('Contents/content.hpf')).not.toBeNull();
    expect(zip.file('Contents/header.xml')).not.toBeNull();
    expect(zip.file('Contents/section0.xml')).not.toBeNull();

    const sectionXml = (await zip.file('Contents/section0.xml')?.async('string')) ?? '';
    // XML escaping check for `<` and `&` in schoolName
    expect(sectionXml).toContain('한빛&lt;과학&amp;인문&gt;고등학교');
    expect(sectionXml).not.toContain('한빛<과학&인문>고등학교');

    // Contains tables (<hp:tbl>), A4 page dimensions, and page break before parent notice
    expect(sectionXml).toContain('<hp:tbl');
    expect(sectionXml).toContain('width="59528" height="84188"');
    expect(sectionXml).toContain('pageBreak="1"');
    expect(sectionXml).toContain('가 정 통 신 문');
    expect(sectionXml).toContain('A블록');
  });
});
