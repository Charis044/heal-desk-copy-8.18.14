import {
  buildInsightsPreview,
  buildInsightsSnapshot,
  countableEntries,
  pendingCount,
  shouldAutoRefresh,
} from "./insights";
import { tryBuildGrowthProfileLlm } from "./growthProfile";
import {
  loadEntries,
  loadInsightsSnapshot,
  loadProfile,
  saveInsightsSnapshot,
} from "./storage";
import type {
  GrowthProfile,
  InsightsResponse,
  InsightsSnapshot,
} from "./types";

export async function refreshInsightsFromDisk(): Promise<InsightsSnapshot> {
  const entries = await loadEntries();
  const profile = await loadProfile();
  const supportPreference = profile?.support_preference ?? null;
  const countable = countableEntries(entries);

  // 优先用 LLM 基于真实日记生成画像；失败 / 未配置 / 无日记时回退规则版
  let llmProfile: GrowthProfile | null = null;
  if (countable.length > 0) {
    try {
      llmProfile = await tryBuildGrowthProfileLlm(countable);
    } catch {
      llmProfile = null;
    }
  }

  const snapshot = buildInsightsSnapshot(
    entries,
    supportPreference,
    llmProfile ?? undefined,
  );
  await saveInsightsSnapshot(snapshot);
  return snapshot;
}

export async function maybeAutoRefreshInsights(): Promise<void> {
  const entries = await loadEntries();
  const countable = countableEntries(entries);
  const prev = await loadInsightsSnapshot();
  if (!shouldAutoRefresh(countable.length, prev)) return;
  await refreshInsightsFromDisk();
}

export async function readInsightsResponse(): Promise<InsightsResponse> {
  const entries = await loadEntries();
  const snapshot = await loadInsightsSnapshot();
  const countable = countableEntries(entries);
  return {
    snapshot,
    pending_count: pendingCount(entries, snapshot),
    countable_count: countable.length,
    // 无正式快照时给出冷启动预览（满 7 篇前左栏不再空白）
    preview: snapshot ? null : buildInsightsPreview(entries),
  };
}
