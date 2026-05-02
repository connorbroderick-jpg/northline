import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')
const publicDirectory = path.join(projectRoot, 'public')
const sourceLogoPath = path.join(publicDirectory, 'brand', 'northline-logo.svg')

const iconSpecs = [
  { fileName: 'pwa-192x192.png', size: 192, markScale: 0.7, radius: 36 },
  { fileName: 'pwa-512x512.png', size: 512, markScale: 0.7, radius: 96 },
  { fileName: 'pwa-maskable-512x512.png', size: 512, markScale: 0.56, radius: 0 },
  { fileName: 'apple-touch-icon.png', size: 180, markScale: 0.7, radius: 40 },
]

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

async function writeIcon({ fileName, size, ...iconSpec }, logoShapes) {
  const svg = buildIconSvg({
    ...iconSpec,
    logoShapes,
    size,
  })
  const renderer = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: size,
    },
  })
  const pngData = renderer.render().asPng()
  const outputPath = path.join(publicDirectory, fileName)

  await fs.writeFile(outputPath, pngData)
  console.log(`Generated ${path.relative(projectRoot, outputPath)} (${size}x${size})`)
}

const logoSvg = await fs.readFile(sourceLogoPath, 'utf8')
const logoShapes = extractLogoShapes(logoSvg)

if (!logoShapes) {
  throw new Error(`No SVG paths found in ${sourceLogoPath}`)
}

for (const iconSpec of iconSpecs) {
  await writeIcon(iconSpec, logoShapes)
}
