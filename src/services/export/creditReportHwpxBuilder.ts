import JSZip from 'jszip';
import {
  buildContainerXml,
  buildManifestXml,
  buildVersionXml,
  HWPX_MIMETYPE,
} from './templates/containerXml';
import { buildContentHpf } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';
import {
  buildReportSectionXml,
  type ReportSectionInput,
} from './templates/reportSectionXml';

export interface BuiltHwpxResult {
  blob: Blob;
  uint8Array: Uint8Array;
  filename: string;
}

/**
 * 교육과정위원회 심의 보고서 & 학부모 수강 확정 안내문 .hwpx 빌더
 * - OCF 규격에 따라 `mimetype`을 최우선·무압축(STORE)으로 기록합니다.
 */
export async function buildCreditReportHwpx(
  input: ReportSectionInput
): Promise<BuiltHwpxResult> {
  const zip = new JSZip();

  // 1. mimetype 최우선 무압축(STORE) 기록
  zip.file('mimetype', HWPX_MIMETYPE, { compression: 'STORE' });

  const nowIso = new Date().toISOString();
  const docTitle = `${input.config.academicYear} ${input.config.schoolName} 고교학점제 선택과목 개설·이동수업 편성 검토 보고서`;

  // 2. OWPML 필수 메타/컨테이너/헤더/본문 XML 기록
  zip.file('version.xml', buildVersionXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/container.xml', buildContainerXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/manifest.xml', buildManifestXml(), { compression: 'DEFLATE' });
  zip.file(
    'Contents/content.hpf',
    buildContentHpf(docTitle, `${input.config.schoolName} 교육과정부`, nowIso),
    { compression: 'DEFLATE' }
  );
  zip.file('Contents/header.xml', buildHeaderXml(), { compression: 'DEFLATE' });
  zip.file('Contents/section0.xml', buildReportSectionXml(input), {
    compression: 'DEFLATE',
  });

  const uint8Array = await zip.generateAsync({
    type: 'uint8array',
    mimeType: HWPX_MIMETYPE,
  });
  const blob = new Blob([uint8Array as BlobPart], { type: HWPX_MIMETYPE });

  const mode = input.templateMode ?? input.config.hwpxTemplateMode ?? 'committee';
  const safeSchool = input.config.schoolName.replace(/[^\w가-힣-]/g, '');
  const docSuffix =
    mode === 'draft' ? '고교학점제_편성확정_기안문' : '교육과정위원회_이동수업편성보고서';
  const filename = `${safeSchool || 'CreditPlan'}_${docSuffix}.hwpx`;

  return {
    blob,
    uint8Array,
    filename,
  };
}
