// BotArena entry program (Node 22, standard library only).
// Copies game/ (the static app: game/index.html plus its ES modules, no build step,
// no network) and screenshots/ beside this file into /output, then writes
// /output/dossier.json with buildDossier from the vendored make.fun library.
// Locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the app itself with any static server, e.g. `python3 -m http.server -d game 8080`.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// The gate's caps: only text_max_bytes shapes the dossier bytes; the rest refuse an
// entry the gate would refuse (screenshot count/size, game file count/size/path).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
  console.log("BotArena: game/, screenshots/ and dossier.json written to " + out);
} catch (err) {
  if (err instanceof DossierError) {
    console.error("BotArena: buildDossier refused this entry: " + err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
