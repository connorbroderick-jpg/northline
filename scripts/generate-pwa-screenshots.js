import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')
const publicDirectory = path.join(projectRoot, 'public')
const sourceLogoPath = path.join(publicDirectory, 'brand', 'northline-logo.svg')
const screenshotDirectory = path.join(publicDirectory, 'pwa-screenshots')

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

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function logoMark(logoShapes, x, y, size) {
  const scale = size / 500

  return `<g transform="translate(${x} ${y}) scale(${scale})">${logoShapes}</g>`
}

function card({ x, y, width, height, title, subtitle, accent = '#8de3ff' }) {
  return `
    <g>
      <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="28" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.15)" />
      <circle cx="${x + 34}" cy="${y + 36}" r="10" fill="${accent}" opacity="0.82" />
      <text x="${x + 58}" y="${y + 42}" fill="#f6fbff" font-size="24" font-weight="650">${esc(title)}</text>
      <text x="${x + 28}" y="${y + 88}" fill="rgba(228,240,255,0.76)" font-size="18">${esc(subtitle)}</text>
    </g>
  `
}

function pill(x, y, text, width = 150) {
  return `
    <g>
      <rect x="${x}" y="${y}" width="${width}" height="42" rx="21" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.12)" />
      <text x="${x + 24}" y="${y + 27}" fill="rgba(246,251,255,0.88)" font-size="16" font-weight="600">${esc(text)}</text>
    </g>
  `
}

function desktopScreenshot(logoShapes) {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#06131d" />
          <stop offset="0.52" stop-color="#101826" />
          <stop offset="1" stop-color="#281f2d" />
        </linearGradient>
        <filter id="soft-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="26" stdDeviation="42" flood-color="#020713" flood-opacity="0.34" />
        </filter>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)" />
      <circle cx="310" cy="160" r="260" fill="#8de3ff" opacity="0.08" />
      <circle cx="1540" cy="860" r="360" fill="#f6bdd1" opacity="0.07" />
      <g filter="url(#soft-shadow)">
        <rect x="64" y="64" width="1792" height="952" rx="46" fill="rgba(255,255,255,0.045)" stroke="rgba(255,255,255,0.13)" />
      </g>
      ${logoMark(logoShapes, 112, 94, 68)}
      <text x="202" y="142" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="48" font-weight="700">Northline</text>
      <text x="112" y="246" fill="rgba(228,240,255,0.72)" font-family="Aptos, Segoe UI, sans-serif" font-size="24">Friday focus view</text>
      <text x="112" y="348" fill="#f6fbff" font-family="Aptos Display, Segoe UI, sans-serif" font-size="92" font-weight="750">Good afternoon</text>
      <text x="112" y="426" fill="rgba(228,240,255,0.74)" font-family="Aptos, Segoe UI, sans-serif" font-size="28">A calm dashboard for planning the next useful block.</text>
      ${card({ x: 112, y: 520, width: 270, height: 168, title: 'Weather', subtitle: 'Clear, 72 deg', accent: '#fcd34d' })}
      ${card({ x: 414, y: 520, width: 270, height: 168, title: 'Readiness', subtitle: 'Energy steady', accent: '#67e8f9' })}
      ${card({ x: 716, y: 520, width: 270, height: 168, title: 'Focus', subtitle: '120 min today', accent: '#b8c8ff' })}
      <rect x="112" y="748" width="874" height="148" rx="40" fill="rgba(255,255,255,0.065)" stroke="rgba(255,255,255,0.15)" />
      <text x="156" y="812" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="28" font-weight="650">Ask Northline what to do next...</text>
      <circle cx="920" cy="822" r="30" fill="rgba(141,227,255,0.18)" stroke="rgba(255,255,255,0.16)" />
      <path d="M910 821h20m0 0-8-8m8 8-8 8" stroke="#f6fbff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <g>
        <rect x="1114" y="112" width="682" height="856" rx="44" fill="rgba(255,255,255,0.065)" stroke="rgba(255,255,255,0.14)" />
        <text x="1160" y="178" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="34" font-weight="700">Suggestions</text>
        ${pill(1160, 220, 'Insights', 132)}
        ${pill(1310, 220, 'All', 82)}
        ${card({ x: 1160, y: 306, width: 590, height: 142, title: 'Daily schedule', subtitle: 'Protect a deep work block before admin.', accent: '#8de3ff' })}
        ${card({ x: 1160, y: 478, width: 590, height: 142, title: 'Next best action', subtitle: 'Choose the highest-leverage task first.', accent: '#b8c8ff' })}
        ${card({ x: 1160, y: 650, width: 590, height: 142, title: 'Weather context', subtitle: 'Use the clear window for a reset walk.', accent: '#fcd34d' })}
        ${card({ x: 1160, y: 822, width: 590, height: 92, title: 'Source status', subtitle: 'Static representative screenshot', accent: '#86efac' })}
      </g>
    </svg>
  `
}

function mobileScreenshot(logoShapes) {
  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#06131d" />
          <stop offset="0.62" stop-color="#101826" />
          <stop offset="1" stop-color="#281f2d" />
        </linearGradient>
      </defs>
      <rect width="390" height="844" fill="url(#bg)" />
      <circle cx="70" cy="88" r="96" fill="#8de3ff" opacity="0.08" />
      <circle cx="340" cy="760" r="150" fill="#f6bdd1" opacity="0.07" />
      ${logoMark(logoShapes, 24, 28, 38)}
      <text x="74" y="58" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="25" font-weight="700">Northline</text>
      <text x="24" y="122" fill="rgba(228,240,255,0.72)" font-family="Aptos, Segoe UI, sans-serif" font-size="14">Today</text>
      <text x="24" y="172" fill="#f6fbff" font-family="Aptos Display, Segoe UI, sans-serif" font-size="42" font-weight="750">Focus view</text>
      ${card({ x: 24, y: 214, width: 102, height: 112, title: 'Weather', subtitle: '72 deg', accent: '#fcd34d' })}
      ${card({ x: 144, y: 214, width: 102, height: 112, title: 'Ready', subtitle: 'Steady', accent: '#67e8f9' })}
      ${card({ x: 264, y: 214, width: 102, height: 112, title: 'Focus', subtitle: '120m', accent: '#b8c8ff' })}
      <rect x="24" y="354" width="342" height="74" rx="26" fill="rgba(255,255,255,0.065)" stroke="rgba(255,255,255,0.15)" />
      <text x="46" y="397" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="16" font-weight="650">Ask Northline...</text>
      <rect x="24" y="462" width="342" height="336" rx="32" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.14)" />
      <text x="48" y="512" fill="#f6fbff" font-family="Aptos, Segoe UI, sans-serif" font-size="24" font-weight="700">Suggestions</text>
      ${pill(48, 538, 'Insights', 92)}
      ${card({ x: 48, y: 604, width: 294, height: 70, title: 'Next action', subtitle: 'Start with one useful block.', accent: '#8de3ff' })}
      ${card({ x: 48, y: 694, width: 294, height: 70, title: 'Source card', subtitle: 'Static representative data.', accent: '#86efac' })}
    </svg>
  `
}

async function writeScreenshot(fileName, svg, width, height) {
  const renderer = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: width,
    },
  })
  const pngData = renderer.render().asPng()
  const outputPath = path.join(screenshotDirectory, fileName)

  await fs.writeFile(outputPath, pngData)
  console.log(`Generated ${path.relative(projectRoot, outputPath)} (${width}x${height})`)
}

await fs.mkdir(screenshotDirectory, { recursive: true })

const logoSvg = await fs.readFile(sourceLogoPath, 'utf8')
const logoShapes = extractLogoShapes(logoSvg)

if (!logoShapes) {
  throw new Error(`No SVG paths found in ${sourceLogoPath}`)
}

await writeScreenshot('desktop-wide.png', desktopScreenshot(logoShapes), 1920, 1080)
await writeScreenshot('mobile-narrow.png', mobileScreenshot(logoShapes), 390, 844)
