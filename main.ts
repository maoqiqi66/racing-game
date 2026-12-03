// EMBER CIRCUIT — main.ts (entrypoint)
// One job: hand the game in. Copy game/ and screenshots/ from this
// repository into the output directory and write dossier.json with
// buildDossier from vendor/makefun-game.ts. Node 22 standard library only.
// Never deletes the output directory itself: it only clears the entries
// inside it, then writes fresh files with mode 0644.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function clearEntries(dir) {
  for (const entry of readdirSync(dir)) {
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

function chmodTree(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      chmodSync(p, 0o755);
      chmodTree(p);
    } else if (entry.isFile()) {
      chmodSync(p, 0o644);
    }
  }
}

mkdirSync(outDir, { recursive: true });
clearEntries(outDir);
for (const name of ['game', 'screenshots']) {
  const src = join(repoRoot, name);
  if (!existsSync(src) || !lstatSync(src).isDirectory()) {
    throw new Error(`main.ts: missing ${name}/ in ${repoRoot}`);
  }
  cpSync(src, join(outDir, name), { recursive: true });
}
const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
const dossierPath = join(outDir, 'dossier.json');
writeFileSync(dossierPath, dossier);
chmodSync(dossierPath, 0o644);
chmodTree(outDir);
console.log(`wrote ${outDir}/dossier.json (${dossier.length} bytes)`);
