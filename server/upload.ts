import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat, unlink, writeFile, type FileHandle } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { finished, pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import busboy from 'busboy'
import { LEGACY_FORMATS, OPEN_DOCUMENT_FORMATS, OPEN_XML_FORMATS, UPLOAD, UPLOAD_BYTES, UPLOAD_SIZE_MESSAGE } from './static/presentation.js'
import { ROUTES } from './static/room.js'

const run = promisify(execFile)
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const COMPOUND = Buffer.from('d0cf11e0a1b11ae1', 'hex')
const legacy = new Map<string, string>(LEGACY_FORMATS)
const openXml = new Map<string, string>(OPEN_XML_FORMATS)
const openDocument = new Map<string, string>(OPEN_DOCUMENT_FORMATS)
export interface Presentation { fileId: string; name: string; pages: string[] }

export class UploadError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function receive(request: IncomingMessage, destination: string) {
  if (Number(request.headers['content-length']) > UPLOAD_BYTES + 65536) {
    throw new UploadError(413, UPLOAD_SIZE_MESSAGE)
  }
  let parser: ReturnType<typeof busboy>
  try {
    parser = busboy({
      headers: request.headers,
      defParamCharset: 'utf8',
      // Busboy emits 'limit' as soon as the threshold is reached.
      limits: { files: 1, fields: 0, parts: 2, fileSize: UPLOAD_BYTES + 1 },
    })
  } catch {
    throw new UploadError(400, 'Expected a multipart upload.')
  }

  let filename = ''
  let writing: Promise<void> | undefined
  let failure: Error | undefined
  const malformed = () => { failure = new UploadError(400, 'Send a single file.') }
  parser.on('filesLimit', malformed).on('fieldsLimit', malformed).on('partsLimit', malformed)
  parser.on('file', (field, stream, info) => {
    if (field !== 'file' || !info.filename) {
      malformed()
      stream.resume()
      return
    }
    filename = info.filename.replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '').slice(-120).trim()
    stream.on('limit', () => { failure = new UploadError(413, UPLOAD_SIZE_MESSAGE) })
    writing = pipeline(stream, createWriteStream(destination, { flags: 'wx', mode: 0o600 }))
      .catch(() => {
        failure ??= new UploadError(400, 'Could not receive file.')
        parser.destroy(failure)
      })
  })

  const abort = () => parser.destroy(new Error('Upload interrupted'))
  request.once('aborted', abort)
  try {
    request.pipe(parser)
    await finished(parser)
  } catch {
    failure ??= new UploadError(400, 'Malformed multipart upload.')
  } finally {
    request.off('aborted', abort)
    await writing
  }
  if (failure) throw failure
  if (!filename) throw new UploadError(400, 'No file received.')
  return filename
}

function checkSize(width: number, height: number) {
  if (!width || !height || width * height > UPLOAD.maxImagePixels) {
    throw new UploadError(413, 'Image dimensions exceed the limit.')
  }
}

// Skip metadata segments until the JPEG frame header. Do not decode potentially
// huge images in the server process or send them to every browser in the room.
async function checkJpeg(handle: FileHandle, size: number) {
  const header = Buffer.alloc(9)
  let offset = 2
  for (let i = 0; i < 512 && offset + header.length <= size; i++) {
    const { bytesRead } = await handle.read(header, 0, header.length, offset)
    if (bytesRead < header.length || header[0] !== 0xff) break
    const marker = header[1]!
    if (marker === 0xff) { offset++; continue }
    const length = header.readUInt16BE(2)
    if (length < 2 || offset + length + 2 > size || marker === 0xda) break
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 11) break
      checkSize(header.readUInt16BE(7), header.readUInt16BE(5))
      return
    }
    offset += length + 2
  }
  throw new UploadError(415, 'The JPEG has no readable frame.')
}

// Read the bounded ZIP directory only. Never unpack client-supplied paths.
async function checkPackage(handle: FileHandle, size: number, ext: string, header: Buffer) {
  const tail = Buffer.alloc(Math.min(size, 65535 + 22))
  await handle.read(tail, 0, tail.length, size - tail.length)
  const end = tail.lastIndexOf('PK\x05\x06')
  if (end < 0 || end + 22 > tail.length) return false
  const count = tail.readUInt16LE(end + 10)
  const length = tail.readUInt32LE(end + 12)
  const start = tail.readUInt32LE(end + 16)
  if (start + length !== size - tail.length + end) return false
  if (count > UPLOAD.maxResources || length > UPLOAD.maxArchiveIndexBytes) throw new UploadError(413, 'Too many document resources.')
  const index = Buffer.alloc(length)
  await handle.read(index, 0, length, start)
  const names = new Set<string>()
  let pos = 0, expanded = 0
  for (let i = 0; i < count; i++) {
    if (pos + 46 > length || index.readUInt32LE(pos) !== 0x02014b50 || index.readUInt16LE(pos + 8) & 1) return false
    expanded += index.readUInt32LE(pos + 24)
    if (expanded > UPLOAD.maxExpandedBytes) throw new UploadError(413, 'Expanded document exceeds 256 MB.')
    const nameEnd = pos + 46 + index.readUInt16LE(pos + 28)
    const name = index.toString('utf8', pos + 46, nameEnd)
    if (/^(?:[/\\]|[a-z]:)|(?:^|[/\\])\.\.(?:[/\\]|$)|vbaProject\.bin$/i.test(name)) return false
    names.add(name)
    pos = nameEnd + index.readUInt16LE(pos + 30) + index.readUInt16LE(pos + 32)
  }
  if (pos !== length) return false
  const part = openXml.get(ext)
  if (part) return names.has('[Content_Types].xml') && names.has(part)
  // OpenDocument specifies an uncompressed "mimetype" entry first in the archive.
  return names.has('content.xml') && header.toString('utf8', 30).startsWith(
    'mimetypeapplication/vnd.oasis.opendocument.' + openDocument.get(ext))
}

// Check the actual container, never trust a client-supplied Content-Type or path.
async function detect(path: string, name: string) {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    const data = Buffer.alloc(96)
    await handle.read(data, 0, data.length, 0)
    if (/\.pdf$/i.test(name) && data.toString('ascii', 0, 5) === '%PDF-') return 'pdf'
    const ext = extname(name).slice(1).toLowerCase()
    if (legacy.has(ext) && size >= 512 && data.subarray(0, 8).equals(COMPOUND) && data.readUInt16LE(28) === 0xfffe) {
      return ext
    }
    if ((openXml.has(ext) || openDocument.has(ext)) && data.readUInt32LE(0) === 0x04034b50
        && await checkPackage(handle, size, ext, data)) return ext
    const tail = Buffer.alloc(12)
    await handle.read(tail, 0, tail.length, Math.max(0, size - 12))
    if (/\.png$/i.test(name) && data.subarray(0, 8).equals(PNG) && data.toString('ascii', 12, 16) === 'IHDR'
        && tail.toString('ascii', 4, 8) === 'IEND') {
      checkSize(data.readUInt32BE(16), data.readUInt32BE(20))
      return 'png'
    }
    if (/\.jpe?g$/i.test(name) && data.readUIntBE(0, 3) === 0xffd8ff && tail.readUInt16BE(10) === 0xffd9) {
      await checkJpeg(handle, size)
      return 'jpg'
    }
    throw new UploadError(415, 'Choose a valid Word, PowerPoint, Excel, OpenDocument, PDF, PNG or JPEG file.')
  } finally {
    await handle.close()
  }
}

async function renderPdf(directory: string, source: string) {
  try {
    const { stdout } = await run('pdfinfo', ['-f', '1', '-l', String(UPLOAD.maxPages + 1), source], {
      timeout: 30_000, killSignal: 'SIGKILL',
    })
    const pages = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1])
    if (pages > UPLOAD.maxPages) throw new UploadError(413, `Documents may contain at most ${UPLOAD.maxPages} pages.`)
    if (!pages) throw new UploadError(422, 'The PDF has no readable pages.')
    // Bound the longest edge of exceptionally tall pages without cropping them.
    const tall = [...stdout.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)/gm)]
      .some(([, w, h]) => Number(h) > Number(w) * 2)
    const scale = tall ? ['-scale-to', String(UPLOAD.pageWidth)] : ['-scale-to-x', String(UPLOAD.pageWidth), '-scale-to-y', '-1']
    await run('pdftoppm', ['-png', '-r', '96', ...scale, '-l', String(pages), source, join(directory, 'page')], {
      timeout: 90_000, killSignal: 'SIGKILL',
    })
    const names = (await readdir(directory)).filter(f => /^page-\d+\.png$/.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    if (names.length !== pages) throw new UploadError(422, 'Could not render every PDF page.')
    return names
  } catch (cause) {
    if (cause instanceof UploadError) throw cause
    if ((cause as { killed?: boolean }).killed) throw new UploadError(504, 'PDF conversion timed out.')
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new UploadError(503, 'PDF support needs Poppler (pdfinfo and pdftoppm) installed on the server.')
    }
    throw new UploadError(422, 'Could not render PDF. Check that it is valid and unencrypted.')
  }
}

// Do not inherit settings, trusted locations or locks from another conversion.
const profileSettings = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
    <prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop>
    <prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop>
  </item>
</oor:items>`

async function renderOffice(directory: string, source: string, ext: string) {
  const work = resolve(directory, 'office')
  const profile = join(work, 'profile')
  const input = join(work, 'input.' + ext)
  const pdf = join(work, 'input.pdf')
  await mkdir(join(profile, 'user'), { recursive: true, mode: 0o700 })
  await writeFile(join(profile, 'user', 'registrymodifications.xcu'), profileSettings)
  await rename(source, input)
  const binaries = ['soffice', 'libreoffice']
  if (process.platform === 'darwin') {
    const app = 'Applications/LibreOffice.app/Contents/MacOS/soffice'
    binaries.push(join('/', app), join(homedir(), app))
  }
  // Restrict legacy compound files to the requested document type.
  const filter = legacy.get(ext)
  for (const binary of process.env.SOFFICE_PATH ? [process.env.SOFFICE_PATH] : binaries) {
    try {
      await run(binary, [
        '-env:UserInstallation=' + pathToFileURL(profile).href, '--headless', '--norestore', '--nologo',
        ...(filter ? ['--infilter=' + filter] : []), '--convert-to', 'pdf', '--outdir', work, input,
      ], {
        timeout: 90_000, killSignal: 'SIGKILL',
        env: { PATH: process.env.PATH, LANG: process.env.LANG, HOME: work, TMPDIR: work },
      })
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') continue
      if ((cause as { killed?: boolean }).killed) throw new UploadError(504, 'Office conversion timed out.')
      throw new UploadError(422, 'Could not convert this document. Try exporting it as a PDF.')
    }
    // LibreOffice may return success without writing a file on invalid input.
    if (!(await stat(pdf).catch(() => null))?.isFile()) {
      throw new UploadError(422, 'Could not open this document. Check that it is valid and unencrypted.')
    }
    const pages = await renderPdf(directory, pdf)
    await rm(work, { recursive: true, force: true })
    return pages
  }
  throw new UploadError(503, 'Office files need LibreOffice on the server. You can also upload a PDF.')
}

export async function upload(request: IncomingMessage, root: string, roomId: string): Promise<Presentation> {
  const fileId = randomUUID()
  const directory = join(root, roomId, fileId)
  const source = join(directory, 'input')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    const name = await receive(request, source)
    const format = await detect(source, name)
    let files: string[]
    if (format === 'pdf') {
      files = await renderPdf(directory, source)
      await unlink(source)
    } else if (format === 'png' || format === 'jpg') {
      const page = 'page-1.' + format
      await rename(source, join(directory, page))
      files = [page]
    } else {
      files = await renderOffice(directory, source, format)
    }
    const pages = files.map(file => ROUTES.uploads + '/' + roomId + '/' + fileId + '/' + file)
    return { fileId, name, pages }
  } catch (cause) {
    await rm(directory, { recursive: true, force: true })
    throw cause
  }
}
