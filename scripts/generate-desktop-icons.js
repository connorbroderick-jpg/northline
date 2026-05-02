import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')
const buildDirectory = path.join(projectRoot, 'build')
const sourceLogoPath = path.join(projectRoot, 'public', 'brand', 'northline-logo.svg')
const desktopPngSize = 512
const icoSizes = [16, 24, 32, 48, 64, 128, 256]

function extractLogoShapes(svg) {
  return [...svg.matchAll(/<(?:path|polygon)\b[^>]*>/g)]
    .map(([tag]) =>
      tag
        .replace(/\sclass="[^"]*"/g, '')
        .replace(/\sfill="[^"]*"/g, '')
        .replace(/<(path|polygon)\s/, '<$1 fill="#f6fbff" '),
    )
    .join('\n')
}

function buildIconSvg({ logoShapes, markScale, radius, size }) {
  const markSize = size * markScale
  const offset = (size - markSize) / 2
  const scale = markSize / 500

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs>
        <linearGradient id="northline-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#06131d" />
          <stop offset="0.52" stop-color="#101826" />
          <stop offset="1" stop-color="#1c2130" />
        </linearGradient>
        <filter id="mark-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="${size * 0.018}" stdDeviation="${size * 0.018}" flood-color="#000814" flood-opacity="0.38" />
        </filter>
      </defs>
      <rect width="${size}" height="${size}" rx="${radius}" fill="url(#northline-bg)" />
      <g transform="translate(${offset} ${offset}) scale(${scale})" filter="url(#mark-shadow)">
        ${logoShapes}
      </g>
    </svg>
  `
}

function renderIcon(logoShapes, size) {
  const svg = buildIconSvg({
    logoShapes,
    markScale: 0.7,
    radius: Math.round(size * 0.19),
    size,
  })
  const renderer = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: size,
    },
  })

  return renderer.render()
}

function createDibImage({ width, height, pixels }) {
  const header = Buffer.alloc(40)
  const pixelData = Buffer.alloc(width * height * 4)
  const maskStride = Math.ceil(width / 32) * 4
  const mask = Buffer.alloc(maskStride * height)

  header.writeUInt32LE(40, 0)
  header.writeInt32LE(width, 4)
  header.writeInt32LE(height * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16)
  header.writeUInt32LE(pixelData.length, 20)
  header.writeInt32LE(0, 24)
  header.writeInt32LE(0, 28)
  header.writeUInt32LE(0, 32)
  header.writeUInt32LE(0, 36)

  for (let y = 0; y < height; y += 1) {
    const destinationY = height - 1 - y

    for (let x = 0; x < width; x += 1) {
      const sourceOffset = (y * width + x) * 4
      const destinationOffset = (destinationY * width + x) * 4

      pixelData[destinationOffset] = pixels[sourceOffset + 2]
      pixelData[destinationOffset + 1] = pixels[sourceOffset + 1]
      pixelData[destinationOffset + 2] = pixels[sourceOffset]
      pixelData[destinationOffset + 3] = pixels[sourceOffset + 3]
    }
  }

  return Buffer.concat([header, pixelData, mask])
}

function createIco(images) {
  const directory = Buffer.alloc(6 + images.length * 16)
  let imageOffset = directory.length

  directory.writeUInt16LE(0, 0)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(images.length, 4)

  images.forEach((image, index) => {
    const entryOffset = 6 + index * 16
    const widthByte = image.width >= 256 ? 0 : image.width
    const heightByte = image.height >= 256 ? 0 : image.height

    directory[entryOffset] = widthByte
    directory[entryOffset + 1] = heightByte
    directory[entryOffset + 2] = 0
    directory[entryOffset + 3] = 0
    directory.writeUInt16LE(1, entryOffset + 4)
    directory.writeUInt16LE(32, entryOffset + 6)
    directory.writeUInt32LE(image.data.length, entryOffset + 8)
    directory.writeUInt32LE(imageOffset, entryOffset + 12)

    imageOffset += image.data.length
  })

  return Buffer.concat([directory, ...images.map((image) => image.data)])
}

function inspectIco(buffer) {
  const count = buffer.readUInt16LE(4)
  const entries = []

  for (let index = 0; index < count; index += 1) {
    const entryOffset = 6 + index * 16
    const width = buffer[entryOffset] || 256
    const height = buffer[entryOffset + 1] || 256
    const bitCount = buffer.readUInt16LE(entryOffset + 6)
    const bytesInRes = buffer.readUInt32LE(entryOffset + 8)
    const imageOffset = buffer.readUInt32LE(entryOffset + 12)
    const pngSignature = buffer.subarray(imageOffset, imageOffset + 8)
    const isPng = pngSignature.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

    entries.push({ width, height, bitCount, bytesInRes, format: isPng ? 'png' : 'dib' })
  }

  return entries
}

const logoSvg = await fs.readFile(sourceLogoPath, 'utf8')
const logoShapes = extractLogoShapes(logoSvg)

if (!logoShapes) {
  throw new Error(`No SVG paths found in ${sourceLogoPath}`)
}

await fs.mkdir(buildDirectory, { recursive: true })

const desktopImage = renderIcon(logoShapes, desktopPngSize)
const desktopPngPath = path.join(buildDirectory, 'icon.png')

await fs.writeFile(desktopPngPath, desktopImage.asPng())

const icoImages = icoSizes.map((size) => {
  const renderedImage = renderIcon(logoShapes, size)

  return {
    width: renderedImage.width,
    height: renderedImage.height,
    data: createDibImage({
      width: renderedImage.width,
      height: renderedImage.height,
      pixels: renderedImage.pixels,
    }),
  }
})
const icoBuffer = createIco(icoImages)
const icoPath = path.join(buildDirectory, 'icon.ico')

await fs.writeFile(icoPath, icoBuffer)

console.log(`Generated ${path.relative(projectRoot, desktopPngPath)} (${desktopPngSize}x${desktopPngSize})`)
console.log(`Generated ${path.relative(projectRoot, icoPath)}`)
for (const entry of inspectIco(icoBuffer)) {
  console.log(`- ${entry.width}x${entry.height} ${entry.bitCount}-bit ${entry.format} (${entry.bytesInRes} bytes)`)
}
