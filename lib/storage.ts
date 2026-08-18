import { promises as fs } from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ChatRecord, DiaryEntry, InsightsSnapshot, UserProfile } from "./types";

/**
 * 数据持久化存储（仅服务端使用）。
 *
 * 两种后端，按是否配置 Supabase 自动切换：
 *  1. Supabase（生产 / 上线）：配置了 SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY 时启用。
 *     service_role key 绕过 RLS，仅供服务端读写；本模块只被 app/api/** 引用，不进前端 bundle。
 *  2. 本地文件仓（开发兜底）：未配置 Supabase 时回退到 data/*.json，行为与旧版一致。
 *
 * 对外函数签名保持不变（loadEntries/saveEntries/... 等），API 层与前端零改动。
 */

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "entries.json");
const TMP_FILE = DATA_FILE + ".tmp";
const PROFILE_FILE = path.join(DATA_DIR, "profile.json");
const CHATS_FILE = path.join(DATA_DIR, "chats.json");
const CHATS_TMP = CHATS_FILE + ".tmp";
const INSIGHTS_FILE = path.join(DATA_DIR, "insights-snapshot.json");

// 写操作串行化（仅文件仓分支使用）：避免并发请求互相覆盖
let writeChain: Promise<void> = Promise.resolve();
let chatWriteChain: Promise<void> = Promise.resolve();

// ============================================================
// Supabase 客户端（单例）
// ============================================================

function isDbConfigured(): boolean {
  return !!(
    process.env.SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

let supabaseClient: SupabaseClient | null = null;
function getSupabase(): SupabaseClient | null {
  if (!isDbConfigured()) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }
  return supabaseClient;
}

// ============================================================
// 日记（diaries）
// ============================================================

function toDiaryRow(e: DiaryEntry) {
  return {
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
  };
}

async function loadEntriesDb(): Promise<DiaryEntry[]> {
  const db = getSupabase()!;
  const { data, error } = await db
    .from("diaries")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as DiaryEntry[];
}

async function saveEntriesDb(entries: DiaryEntry[]): Promise<void> {
  const db = getSupabase()!;
  const rows = entries.map(toDiaryRow);
  if (rows.length > 0) {
    const { error } = await db.from("diaries").upsert(rows, {
      onConflict: "id",
    });
    if (error) throw error;
  }
  // 全量替换语义：删除 DB 里存在、但本次未传入的记录
  const { data: existing } = await db.from("diaries").select("id");
  const keep = new Set(rows.map((r) => r.id));
  const toDelete = (existing ?? [])
    .filter((r) => !keep.has(r.id))
    .map((r) => r.id);
  if (toDelete.length > 0) {
    const { error } = await db.from("diaries").delete().in("id", toDelete);
    if (error) throw error;
  }
}

// ============================================================
// 用户画像（profiles）
// ============================================================

async function loadProfileDb(): Promise<UserProfile | null> {
  const db = getSupabase()!;
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const profile: UserProfile = {
    mbti: data.mbti ?? null,
    life_stage: data.life_stage ?? null,
    support_preference: data.support_preference ?? null,
  };
  if (!profile.mbti && !profile.life_stage && !profile.support_preference) {
    return null;
  }
  return profile;
}

async function saveProfileDb(profile: UserProfile): Promise<void> {
  const db = getSupabase()!;
  const { error } = await db.from("profiles").upsert(
    {
      id: "default",
      mbti: profile.mbti,
      life_stage: profile.life_stage,
      support_preference: profile.support_preference,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) throw error;
}

async function clearProfileDb(): Promise<void> {
  const db = getSupabase()!;
  const { error } = await db.from("profiles").upsert(
    { id: "default", mbti: null, life_stage: null, support_preference: null },
    { onConflict: "id" },
  );
  if (error) throw error;
}

// ============================================================
// 聊天（chats）
// ============================================================

async function loadChatsDb(): Promise<ChatRecord[]> {
  const db = getSupabase()!;
  const { data, error } = await db
    .from("chats")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((c) => ({
    id: c.id,
    created_at: c.created_at,
    messages: c.messages ?? [],
    context: c.context ?? undefined,
    emotion: c.emotion ?? null,
    content: c.content ?? undefined,
  })) as ChatRecord[];
}

async function saveChatsDb(chats: ChatRecord[]): Promise<void> {
  const db = getSupabase()!;
  const rows = chats.map((c) => ({
    id: c.id,
    messages: c.messages ?? [],
    context: c.context ?? null,
    emotion: c.emotion ?? null,
    content: c.content ?? null,
    created_at: c.created_at,
  }));
  if (rows.length > 0) {
    const { error } = await db.from("chats").upsert(rows, {
      onConflict: "id",
    });
    if (error) throw error;
  }
  const { data: existing } = await db.from("chats").select("id");
  const keep = new Set(rows.map((r) => r.id));
  const toDelete = (existing ?? [])
    .filter((r) => !keep.has(r.id))
    .map((r) => r.id);
  if (toDelete.length > 0) {
    const { error } = await db.from("chats").delete().in("id", toDelete);
    if (error) throw error;
  }
}

// ============================================================
// 左栏画像快照（insights）
// ============================================================

async function loadInsightsSnapshotDb(): Promise<InsightsSnapshot | null> {
  const db = getSupabase()!;
  const { data, error } = await db
    .from("insights")
    .select("*")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  if (!data || !Array.isArray(data.included_ids)) return null;
  return {
    included_ids: data.included_ids,
    included_count: data.included_count ?? 0,
    computed_at: data.computed_at,
    profile: data.profile ?? {},
    growth: data.growth ?? [],
  };
}

async function saveInsightsSnapshotDb(snapshot: InsightsSnapshot): Promise<void> {
  const db = getSupabase()!;
  const { error } = await db.from("insights").upsert(
    {
      id: "default",
      included_ids: snapshot.included_ids,
      included_count: snapshot.included_count,
      computed_at: snapshot.computed_at,
      profile: snapshot.profile,
      growth: snapshot.growth,
    },
    { onConflict: "id" },
  );
  if (error) throw error;
}

async function clearInsightsSnapshotDb(): Promise<void> {
  const db = getSupabase()!;
  const { error } = await db.from("insights").delete().eq("id", "default");
  if (error) throw error;
}

// ============================================================
// 回收站清理
// ============================================================

export const TRASH_RETENTION_DAYS = 30;

async function cleanupTrashDb(): Promise<void> {
  const db = getSupabase()!;
  const cutoff = new Date(
    Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const { error } = await db.from("diaries").delete().lt("deleted_at", cutoff);
  if (error) throw error;
}

// ============================================================
// 文件仓分支（未配置 Supabase 时）
// ============================================================

async function ensureFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch {
    await fs.writeFile(DATA_FILE, "[]", "utf8");
  }
}

async function loadEntriesFile(): Promise<DiaryEntry[]> {
  await ensureFile();
  const raw = await fs.readFile(DATA_FILE, "utf8");
  try {
    const data = JSON.parse(raw) as DiaryEntry[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function saveEntriesFile(entries: DiaryEntry[]): Promise<void> {
  await ensureFile();
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      await fs.writeFile(TMP_FILE, JSON.stringify(entries, null, 2), "utf8");
      await fs.rename(TMP_FILE, DATA_FILE);
    });
  await writeChain;
}

async function loadProfileFile(): Promise<UserProfile | null> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(PROFILE_FILE, "utf8");
    if (!raw.trim()) return null;
    const profile = JSON.parse(raw) as UserProfile;
    if (!profile.mbti && !profile.life_stage && !profile.support_preference) {
      return null;
    }
    return profile;
  } catch {
    return null;
  }
}

async function saveProfileFile(profile: UserProfile): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(PROFILE_FILE, JSON.stringify(profile, null, 2), "utf8");
}

async function clearProfileFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(PROFILE_FILE, "{}", "utf8");
}

async function loadChatsFile(): Promise<ChatRecord[]> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(CHATS_FILE, "utf8");
    const data = JSON.parse(raw) as ChatRecord[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function saveChatsFile(chats: ChatRecord[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  chatWriteChain = chatWriteChain
    .catch(() => {})
    .then(async () => {
      await fs.writeFile(CHATS_TMP, JSON.stringify(chats, null, 2), "utf8");
      await fs.rename(CHATS_TMP, CHATS_FILE);
    });
  await chatWriteChain;
}

async function loadInsightsSnapshotFile(): Promise<InsightsSnapshot | null> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(INSIGHTS_FILE, "utf8");
    if (!raw.trim()) return null;
    const data = JSON.parse(raw) as InsightsSnapshot;
    if (!data || !Array.isArray(data.included_ids)) return null;
    return data;
  } catch {
    return null;
  }
}

async function saveInsightsSnapshotFile(snapshot: InsightsSnapshot): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(INSIGHTS_FILE, JSON.stringify(snapshot, null, 2), "utf8");
}

async function clearInsightsSnapshotFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.unlink(INSIGHTS_FILE);
  } catch {
    /* 文件不存在即可 */
  }
}

async function cleanupTrashFile(): Promise<void> {
  const entries = await loadEntriesFile();
  const cutoff = Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const kept = entries.filter(
    (e) => !e.deleted_at || new Date(e.deleted_at).getTime() >= cutoff,
  );
  if (kept.length !== entries.length) {
    await saveEntriesFile(kept);
  }
}

// ============================================================
// 对外接口：DB 优先，文件仓兜底（签名与旧版完全一致）
// ============================================================

export async function loadEntries(): Promise<DiaryEntry[]> {
  return isDbConfigured() ? loadEntriesDb() : loadEntriesFile();
}

export async function saveEntries(entries: DiaryEntry[]): Promise<void> {
  return isDbConfigured() ? saveEntriesDb(entries) : saveEntriesFile(entries);
}

export async function loadProfile(): Promise<UserProfile | null> {
  return isDbConfigured() ? loadProfileDb() : loadProfileFile();
}

export async function saveProfile(profile: UserProfile): Promise<void> {
  return isDbConfigured() ? saveProfileDb(profile) : saveProfileFile(profile);
}

export async function clearProfile(): Promise<void> {
  return isDbConfigured() ? clearProfileDb() : clearProfileFile();
}

export async function loadChats(): Promise<ChatRecord[]> {
  return isDbConfigured() ? loadChatsDb() : loadChatsFile();
}

export async function saveChats(chats: ChatRecord[]): Promise<void> {
  return isDbConfigured() ? saveChatsDb(chats) : saveChatsFile(chats);
}

export async function loadInsightsSnapshot(): Promise<InsightsSnapshot | null> {
  return isDbConfigured()
    ? loadInsightsSnapshotDb()
    : loadInsightsSnapshotFile();
}

export async function saveInsightsSnapshot(
  snapshot: InsightsSnapshot,
): Promise<void> {
  return isDbConfigured()
    ? saveInsightsSnapshotDb(snapshot)
    : saveInsightsSnapshotFile(snapshot);
}

export async function clearInsightsSnapshot(): Promise<void> {
  return isDbConfigured() ? clearInsightsSnapshotDb() : clearInsightsSnapshotFile();
}

export async function cleanupTrash(): Promise<void> {
  return isDbConfigured() ? cleanupTrashDb() : cleanupTrashFile();
}
