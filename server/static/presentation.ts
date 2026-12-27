const MIB = 1024 ** 2
export const UPLOAD = {
  maxMiB: 50,
  maxPages: 100,
  maxImagePixels: 50_000_000,
  maxResources: 10_000,
  maxExpandedBytes: 256 * MIB,
  maxArchiveIndexBytes: 4 * MIB,
  pageWidth: 1280,
  concurrency: 2,
} as const

export const UPLOAD_BYTES = UPLOAD.maxMiB * MIB
export const UPLOAD_SIZE_MESSAGE = `Files must be ${UPLOAD.maxMiB} MB or smaller.`
export const LEGACY_FORMATS = [['doc', 'MS Word 97'], ['ppt', 'MS PowerPoint 97'], ['xls', 'MS Excel 97']] as const
export const OPEN_XML_FORMATS = [['docx', 'word/document.xml'], ['pptx', 'ppt/presentation.xml'], ['xlsx', 'xl/workbook.xml']] as const
export const OPEN_DOCUMENT_FORMATS = [['odt', 'text'], ['odp', 'presentation'], ['ods', 'spreadsheet']] as const

export const UPLOAD_FORMATS = [
  ...LEGACY_FORMATS.map(([extension]) => extension),
  ...OPEN_XML_FORMATS.map(([extension]) => extension),
  ...OPEN_DOCUMENT_FORMATS.map(([extension]) => extension),
  'pdf', 'jpg', 'jpeg', 'png',
] as const

export const MONITOR = { width: UPLOAD.pageWidth, height: 720 } as const
export const SCREEN_CAPTURE = {
  maxBitrate: 1_500_000,
  maxFrameRate: 15,
  idealFrameRate: 12,
  maxWidth: 1920,
  maxHeight: 1080,
} as const
