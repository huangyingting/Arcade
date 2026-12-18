import fs from 'node:fs/promises';
import path from 'node:path';
import { buildZipArchive } from '../src/lib/zip';

async function main() {
  const sourceDir = path.resolve('extensions/chrome-recorder');
  const outDir = path.resolve('dist');
  const outFile = path.join(outDir, 'showreel-chrome-recorder.zip');
  const files = ['manifest.json', 'background.js', 'content.js', 'popup.html', 'popup.js'];
  const entries = [];
  for (const name of files) {
    entries.push({ name, data: await fs.readFile(path.join(sourceDir, name)) });
  }
  await fs.mkdir(outDir, { recursive: true });
  const zip = buildZipArchive(entries);
  await fs.writeFile(outFile, zip);
  console.log(JSON.stringify({ ok: true, output: outFile, bytes: zip.byteLength, files }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
