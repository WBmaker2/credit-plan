export type DetectedEncoding = 'utf-8' | 'euc-kr';

export interface DecodedTextFile {
  text: string;
  encoding: DetectedEncoding;
}

/**
 * 한국 학교 현장(나이스·리로스쿨·엑셀 기본 저장 CSV)의 EUC-KR(CP949) 및 UTF-8 인코딩을
 * ArrayBuffer 바이트 레벨에서 자동 판별하여 한글 깨짐 없이 디코딩합니다.
 */
export function decodeUploadedTextBuffer(buffer: ArrayBuffer): DecodedTextFile {
  const bytes = new Uint8Array(buffer);

  // UTF-8 BOM (EF BB BF) 확인
  const hasUtf8Bom =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;

  if (hasUtf8Bom) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { text, encoding: 'utf-8' };
  }

  // 1차 시도: 엄격(fatal: true) UTF-8 디코딩
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encoding: 'utf-8' };
  } catch {
    // 2차 폴백: EUC-KR / CP949 디코딩 (브라우저 및 Node ICU의 euc-kr 디코더는 CP949 확장 한글 지원)
    try {
      const text = new TextDecoder('euc-kr').decode(bytes);
      return { text, encoding: 'euc-kr' };
    } catch {
      // 최종 안전 폴백: 비엄격 UTF-8
      const text = new TextDecoder('utf-8').decode(bytes);
      return { text, encoding: 'utf-8' };
    }
  }
}

/**
 * 브라우저 File 객체에서 ArrayBuffer를 읽어 인코딩 자동 감지 디코딩을 수행합니다.
 */
export async function readTextFileWithEncoding(file: File): Promise<DecodedTextFile> {
  const buffer = await file.arrayBuffer();
  return decodeUploadedTextBuffer(buffer);
}
