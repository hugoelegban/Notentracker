// Erzeugt die PNG-Symbole für den Home-Bildschirm aus public/icons/icon.svg.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const icons = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = readFileSync(`${icons}icon.svg`, 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();

for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  await page.setViewportSize({ width: size, height: size });
  // Randlos in Markenfarbe: iOS und Android runden die Ecken selbst ab.
  const square = svg.replace('rx="14"', 'rx="0"').replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${square}`);
  await page.screenshot({ path: `${icons}${file}` });
}
await browser.close();
console.log('Symbole erzeugt');
