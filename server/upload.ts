import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, unlink } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { finished, pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import busboy from 'busboy'

const run = promisify(execFile)
const MAX_BYTES = 50 * 1024 * 1024
const MAX_PAGES = 100
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
export interface Presentation { fileId: string; name: string; pages: string[] }

export class UploadError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function receive(request: IncomingMessage, destination: string) {
  if (Number(request.headers['content-length']) > MAX_BYTES + 65536) {
    throw new UploadError(413, 'Files must be 50 MB or smaller.')
  }
  let parser: ReturnType<typeof busboy>
  try {
    parser = busboy({
      headers: request.headers,
      defParamCharset: 'utf8',
      // Busboy emits 'limit' as soon as the threshold is reached.
      limits: { files: 1, fields: 0, parts: 2, fileSize: MAX_BYTES + 1 },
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
    stream.on('limit', () => { failure = new UploadError(413, 'Files must be 50 MB or smaller.') })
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
  if (!width || !height || width * height > 50_000_000) {
    throw new UploadError(413, 'Image dimensions exceed the limit.')
  }
}

// Skip metadata segments until the JPEG frame header. Do not decode potentially
// huge images in the server process or send them to every browser in the room.
async function checkJpeg(handle: Awaited<ReturnType<typeof open>>, size: number) {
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

// Check the actual container, never trust a client-supplied Content-Type or path.
async function detect(path: string, name: string) {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    const data = Buffer.alloc(32)
    await handle.read(data, 0, data.length, 0)
    if (/\.pdf$/i.test(name) && data.toString('ascii', 0, 5) === '%PDF-') return 'pdf'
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
    throw new UploadError(415, 'Choose a valid PDF, PNG or JPEG file.')
  } finally {
    await handle.close()
  }
}

async function renderPdf(directory: string, source: string) {
  try {
    const { stdout } = await run('pdfinfo', ['-f', '1', '-l', String(MAX_PAGES + 1), source], {
      timeout: 30_000, killSignal: 'SIGKILL',
    })
    const pages = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1])
    if (pages > MAX_PAGES) throw new UploadError(413, 'PDFs may contain at most 100 pages.')
    if (!pages) throw new UploadError(422, 'The PDF has no readable pages.')
    // Bound the longest edge of exceptionally tall pages without cropping them.
    const tall = [...stdout.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)/gm)]
      .some(([, w, h]) => Number(h) > Number(w) * 2)
    const scale = tall ? ['-scale-to', '1280'] : ['-scale-to-x', '1280', '-scale-to-y', '-1']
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
    } else {
      const page = 'page-1.' + format
      await rename(source, join(directory, page))
      files = [page]
    }
    const pages = files.map(file => '/uploads/' + roomId + '/' + fileId + '/' + file)
    return { fileId, name, pages }
  } catch (cause) {
    await rm(directory, { recursive: true, force: true })
    throw cause
  }
}
