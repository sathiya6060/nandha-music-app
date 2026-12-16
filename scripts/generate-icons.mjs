// v1.2.17: real 192x192 + 512x512 manifest icons, generated at build
// time from the existing orange N logo (public/assets/nandha-logo.png,
// 1080x1080) so the manifest sizes are truthful without committing
// binary files. Pure Node (node:zlib only — no new dependency):
// PNG decode (8-bit RGB/RGBA, all filters) -> bilinear resize ->
// PNG encode. The generated files are gitignored build outputs.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateSync, deflateSync } from 'node:zlib'

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG')
  let offset = 8, width = 0, height = 0, colorType = 6, bitDepth = 8
  const idat = []
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const data = buf.subarray(offset + 8, offset + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      bitDepth = data[8]; colorType = data[9]
    } else if (type === 'IDAT') idat.push(data)
    offset += 12 + len
  }
  if (bitDepth !== 8 || ![2, 6].includes(colorType)) {
    throw new Error(`unsupported PNG: bitDepth=${bitDepth} colorType=${colorType}`)
  }
  const channels = colorType === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(width * height * 4)
  let pos = 0
  const prevRow = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos]; pos += 1
    const row = Buffer.from(raw.subarray(pos, pos + stride)); pos += stride
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0
      const up = prevRow[x]
      const upLeft = x >= channels ? prevRow[x - channels] : 0
      let predictor = 0
      if (filter === 1) predictor = left
      else if (filter === 2) predictor = up
      else if (filter === 3) predictor = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - upLeft
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft)
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      } else if (filter !== 0) throw new Error(`unsupported PNG filter ${filter}`)
      row[x] = (row[x] + predictor) & 0xff
    }
    row.copy(prevRow)
    for (let x = 0; x < width; x += 1) {
      const src = x * channels, dst = (y * width + x) * 4
      pixels[dst] = row[src]; pixels[dst + 1] = row[src + 1]; pixels[dst + 2] = row[src + 2]
      pixels[dst + 3] = channels === 4 ? row[src + 3] : 255
    }
  }
  return { width, height, pixels }
}

export function resizeRgba({ width, height, pixels }, size) {
  const out = Buffer.alloc(size * size * 4)
  const scaleX = width / size, scaleY = height / size
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Box-average the source footprint (downscale): clean edges,
      // no aliasing on the logo curves.
      const x0 = Math.floor(x * scaleX), x1 = Math.max(x0 + 1, Math.floor((x + 1) * scaleX))
      const y0 = Math.floor(y * scaleY), y1 = Math.max(y0 + 1, Math.floor((y + 1) * scaleY))
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const i = (sy * width + sx) * 4
          const alpha = pixels[i + 3] / 255
          r += pixels[i] * alpha; g += pixels[i + 1] * alpha; b += pixels[i + 2] * alpha
          a += pixels[i + 3]; n += 1
        }
      }
      const dst = (y * size + x) * 4
      const meanAlpha = a / n
      const unpremultiply = meanAlpha > 0 ? 255 / meanAlpha : 0
      out[dst] = Math.min(255, Math.round((r / n) * unpremultiply))
      out[dst + 1] = Math.min(255, Math.round((g / n) * unpremultiply))
      out[dst + 2] = Math.min(255, Math.round((b / n) * unpremultiply))
      out[dst + 3] = Math.round(meanAlpha)
    }
  }
  return { width: size, height: size, pixels: out }
}

// Median-cut palette (<=256 colours): the flat orange logo +
// transparent background palettizes to a few KB, like PIL optimize.
function buildPalette(pixels) {
  const counts = new Map()
  for (let i = 0; i < pixels.length; i += 4) {
    const key = (pixels[i] << 24) | (pixels[i + 1] << 16) | (pixels[i + 2] << 8) | pixels[i + 3]
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  let boxes = [[...counts.entries()].map(([key, count]) => ({
    r: (key >>> 24) & 255, g: (key >>> 16) & 255, b: (key >>> 8) & 255, a: key & 255, count,
  }))]
  while (boxes.length < 256) {
    let splitIndex = -1, splitRange = 0, splitChannel = 'r'
    boxes.forEach((box, index) => {
      if (box.length < 2) return
      for (const channel of ['r', 'g', 'b', 'a']) {
        let min = 255, max = 0
        for (const c of box) { min = Math.min(min, c[channel]); max = Math.max(max, c[channel]) }
        if (max - min > splitRange) { splitRange = max - min; splitIndex = index; splitChannel = channel }
      }
    })
    if (splitIndex < 0) break
    const box = boxes.splice(splitIndex, 1)[0]
      .sort((x, y) => x[splitChannel] - y[splitChannel])
    const total = box.reduce((sum, c) => sum + c.count, 0)
    let acc = 0, cut = 1
    while (cut < box.length - 1 && acc + box[cut].count < total / 2) { acc += box[cut].count; cut += 1 }
    boxes.push(box.slice(0, cut), box.slice(cut))
  }
  return boxes.map((box) => {
    const total = box.reduce((sum, c) => sum + c.count, 0)
    const mean = (channel) => Math.round(box.reduce((sum, c) => sum + c[channel] * c.count, 0) / total)
    return { r: mean('r'), g: mean('g'), b: mean('b'), a: mean('a') }
  })
}

export function encodePng({ width, height, pixels }) {
  const palette = buildPalette(pixels)
  const indexCache = new Map()
  const indices = Buffer.alloc(width * height)
  for (let i = 0, px = 0; i < pixels.length; i += 4, px += 1) {
    const key = (pixels[i] << 24) | (pixels[i + 1] << 16) | (pixels[i + 2] << 8) | pixels[i + 3]
    let best = indexCache.get(key)
    if (best === undefined) {
      let bestDistance = Infinity
      palette.forEach((c, index) => {
        const distance = (pixels[i] - c.r) ** 2 + (pixels[i + 1] - c.g) ** 2
          + (pixels[i + 2] - c.b) ** 2 + (pixels[i + 3] - c.a) ** 2
        if (distance < bestDistance) { bestDistance = distance; best = index }
      })
      indexCache.set(key, best)
    }
    indices[px] = best
  }
  const raw = Buffer.alloc((width + 1) * height)
  // Per-row best filter (minimum sum of absolute signed residuals).
  for (let y = 0; y < height; y += 1) {
    let bestFilter = 0, bestScore = Infinity, bestRow = null
    for (let filter = 0; filter <= 4; filter += 1) {
      const row = Buffer.alloc(width)
      let score = 0
      for (let x = 0; x < width; x += 1) {
        const left = x >= 1 ? indices[y * width + x - 1] : 0
        const up = y > 0 ? indices[(y - 1) * width + x] : 0
        const upLeft = x >= 1 && y > 0 ? indices[(y - 1) * width + x - 1] : 0
        let predictor = 0
        if (filter === 1) predictor = left
        else if (filter === 2) predictor = up
        else if (filter === 3) predictor = (left + up) >> 1
        else if (filter === 4) {
          const p = left + up - upLeft
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft)
          predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
        }
        const value = (indices[y * width + x] - predictor) & 0xff
        row[x] = value
        score += value < 128 ? value : 256 - value
      }
      if (score < bestScore) { bestScore = score; bestFilter = filter; bestRow = row }
    }
    raw[y * (width + 1)] = bestFilter
    bestRow.copy(raw, y * (width + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 3 // 8-bit palette
  const plte = Buffer.concat(palette.map((c) => Buffer.from([c.r, c.g, c.b])))
  const trns = Buffer.from(palette.map((c) => c.a))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('tRNS', trns),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function makeIconPng(sourceBuf, size) {
  return encodePng(resizeRgba(decodePng(sourceBuf), size))
}

// favicon.ico (16 Dec 2026): browsers request /favicon.ico regardless of
// <link> tags; it 404'd live on every load. ICO container wrapping PNG
// entries (16/32/48) from the same logo, generated at build time like
// the manifest icons — no binary committed.
export function makeFaviconIco(sourceBuf, sizes = [16, 32, 48]) {
  const pngs = sizes.map((size) => makeIconPng(sourceBuf, size))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(pngs.length, 4)
  let offset = 6 + pngs.length * 16
  const entries = pngs.map((png, i) => {
    const entry = Buffer.alloc(16)
    entry[0] = sizes[i] >= 256 ? 0 : sizes[i]
    entry[1] = sizes[i] >= 256 ? 0 : sizes[i]
    entry.writeUInt16LE(1, 4) // colour planes
    entry.writeUInt16LE(32, 6) // bits per pixel
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    return entry
  })
  return Buffer.concat([header, ...entries, ...pngs])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = readFileSync(new URL('../public/assets/nandha-logo.png', import.meta.url))
  for (const size of [48, 192, 512]) {
    const png = makeIconPng(source, size)
    writeFileSync(new URL(`../public/assets/nandha-logo-${size}.png`, import.meta.url), png)
    console.log(`[icons] nandha-logo-${size}.png ${size}x${size} ${png.length} bytes`)
  }
  const ico = makeFaviconIco(source)
  writeFileSync(new URL('../public/favicon.ico', import.meta.url), ico)
  console.log(`[icons] favicon.ico ${ico.length} bytes`)
}
