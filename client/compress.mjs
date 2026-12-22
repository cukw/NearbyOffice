import { readdir, readFile, writeFile } from 'node:fs/promises'
import { gzipSync, brotliCompressSync } from 'node:zlib'

let gzipBytes = 0
let brotliBytes = 0
for (const file of await readdir('dist', { recursive: true })) {
  if (!/\.(?:html|css|js|svg)$/.test(file)) continue
  const path = 'dist/' + file
  const data = await readFile(path)
  const gz = gzipSync(data, { level: 9 })
  const br = brotliCompressSync(data)
  await writeFile(path + '.gz', gz)
  await writeFile(path + '.br', br)
  if (file.endsWith('.js')) {
    gzipBytes += gz.length
    brotliBytes += br.length
  }
}

console.log('Client JS total (bytes):', { gzip: gzipBytes, brotli: brotliBytes })
if (!gzipBytes || gzipBytes >= 300_000) throw new Error('Expected a JS bundle below 300 KB gzip')
