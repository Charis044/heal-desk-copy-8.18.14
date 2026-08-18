// ============================================================
// 一次性迁移脚本：把本地 data/*.json 导入 Supabase。
// 用法（先配好环境变量）：
//   SUPABASE_URL=xxx SUPABASE_SERVICE_ROLE_KEY=yyy node scripts/migrate-json-to-db.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY 环境变量");
  process.exit(1);
}

const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function readJson(name) {
  return fs
    .readFile(path.join(DATA_DIR, name), "utf8")
    .then((raw) => JSON.parse(raw))
    .catch(() => null);
}

const pick = (o, keys) => {
  const out = {};
  for (const k of keys) out[k] = o?.[k] ?? null;
  return out;
};

async function main() {
  // diaries
  const entries = (await readJson("entries.json")) ?? [];
  if (entries.length) {
    const rows = entries.map((e) => ({
      id: e.id,
      emotion: e.emotion,
      content: e.content ?? "",
      lesson: e.lesson ?? "",
      next_action: e.next_action ?? "",
      growth_evidence: e.growth_evidence ?? "",
      resilience_score: e.resilience_score ?? 0,
      reflection_score: e.reflection_score ?? null,
      action_score: e.action_score ?? null,
      growth_score: e.growth_score ?? null,
      ai_response: e.ai_response ?? "",
      growth_insight: e.growth_insight ?? null,
      growth_area: e.growth_area ?? null,
      score_source: e.score_source ?? null,
      score_reasons: e.score_reasons ?? null,
      source: e.source ?? "handwritten",
      excluded_from_insights: e.excluded_from_insights ?? false,
      chat_id: e.chat_id ?? null,
      deleted_at: e.deleted_at ?? null,
      client_request_id: e.client_request_id ?? null,
      created_at: e.created_at,
    }));
    const { error } = await db.from("diaries").upsert(rows, { onConflict: "id" });
    if (error) throw error;
    console.log(`✓ diaries 导入 ${rows.length} 条`);
  } else {
    console.log("- diaries 无数据，跳过");
  }

  // chats
  const chats = (await readJson("chats.json")) ?? [];
  if (chats.length) {
    const rows = chats.map((c) => ({
      id: c.id,
      messages: c.messages ?? [],
      context: c.context ?? null,
      emotion: c.emotion ?? null,
      content: c.content ?? null,
      created_at: c.created_at,
    }));
    const { error } = await db.from("chats").upsert(rows, { onConflict: "id" });
    if (error) throw error;
    console.log(`✓ chats 导入 ${rows.length} 条`);
  } else {
    console.log("- chats 无数据，跳过");
  }

  // profile
  const profile = await readJson("profile.json");
  if (profile && (profile.mbti || profile.life_stage || profile.support_preference)) {
    const { error } = await db.from("profiles").upsert(
      {
        id: "default",
        mbti: profile.mbti ?? null,
        life_stage: profile.life_stage ?? null,
        support_preference: profile.support_preference ?? null,
      },
      { onConflict: "id" },
    );
    if (error) throw error;
    console.log("✓ profile 导入");
  } else {
    console.log("- profile 无数据，跳过");
  }

  // insights snapshot
  const snapshot = await readJson("insights-snapshot.json");
  if (snapshot && Array.isArray(snapshot.included_ids)) {
    const { error } = await db.from("insights").upsert(
      {
        id: "default",
        included_ids: snapshot.included_ids,
        included_count: snapshot.included_count ?? snapshot.included_ids.length,
        computed_at: snapshot.computed_at ?? new Date().toISOString(),
        profile: snapshot.profile ?? {},
        growth: snapshot.growth ?? [],
      },
      { onConflict: "id" },
    );
    if (error) throw error;
    console.log("✓ insights 快照导入");
  } else {
    console.log("- insights 无数据，跳过");
  }

  console.log("\n迁移完成。");
}

main().catch((err) => {
  console.error("迁移失败：", err.message ?? err);
  process.exit(1);
});
