// ============================================================
// 校验脚本：检查 public/audio/vinyl/playlist.json 里声明的
// 每一首曲目文件是否真实存在，缺失则报错并退出码非 0。
// 用法：node scripts/check-audio.mjs
// ============================================================

import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VINYL_DIR = path.join(__dirname, "..", "public", "audio", "vinyl");
const PLAYLIST = path.join(VINYL_DIR, "playlist.json");

async function main() {
  const raw = await fs.readFile(PLAYLIST, "utf8");
  let tracks;
  try {
    tracks = JSON.parse(raw).tracks;
  } catch {
    console.error("✗ playlist.json 解析失败");
    process.exit(1);
  }
  if (!Array.isArray(tracks) || tracks.length === 0) {
    console.error("✗ playlist.json 里没有曲目");
    process.exit(1);
  }

  let failed = false;
  for (const track of tracks) {
    const file = path.join(VINYL_DIR, track);
    try {
      await fs.access(file);
      console.log(`✓ ${track}`);
    } catch {
      console.error(`✗ 缺失：${track}`);
      failed = true;
    }
  }

  if (failed) {
    console.error(`\n共 ${tracks.length} 首，有缺失文件。`);
    process.exit(1);
  }
  console.log(`\n全部 ${tracks.length} 首曲目文件存在。`);
}

main().catch((err) => {
  console.error("校验失败：", err.message ?? err);
  process.exit(1);
});
