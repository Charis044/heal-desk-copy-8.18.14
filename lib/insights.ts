import { localDateKey } from "./date";
import { buildGrowthProfile, communicationStyleFor } from "./growthProfile";
import type {
  DiaryEntry,
  EmotionKey,
  GrowthPoint,
  GrowthProfile,
  InsightsPreview,
  InsightsSnapshot,
  SupportPreferenceKey,
} from "./types";

/** 会进入总结 / 图表的笔记：未进回收站、未划掉 */
export function isCountable(entry: DiaryEntry): boolean {
  return !entry.deleted_at && !entry.excluded_from_insights;
}

export function countableEntries(entries: DiaryEntry[]): DiaryEntry[] {
  return entries.filter(isCountable);
}

/** 一篇笔记一个点，按时间正序 */
export function buildGrowthPoints(entries: DiaryEntry[]): GrowthPoint[] {
  return [...entries]
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    )
    .map((e) => ({
      id: e.id,
      date: localDateKey(e.created_at),
      score: e.resilience_score ?? 0,
      reflected: true,
    }));
}

export function pendingCount(
  entries: DiaryEntry[],
  snapshot: InsightsSnapshot | null,
): number {
  const countable = countableEntries(entries);
  if (!snapshot) return countable.length;
  const included = new Set(snapshot.included_ids);
  return countable.filter((e) => !included.has(e.id)).length;
}

/** 新增导致总数第一次落到新的 7 的倍数时才自动刷新 */
export function shouldAutoRefresh(
  countableCount: number,
  snapshot: InsightsSnapshot | null,
): boolean {
  if (countableCount === 0 || countableCount % 7 !== 0) return false;
  const prev = snapshot?.included_count ?? 0;
  return countableCount > prev;
}

export function buildInsightsSnapshot(
  entries: DiaryEntry[],
  supportPreference: SupportPreferenceKey | null,
  profileOverride?: GrowthProfile,
): InsightsSnapshot {
  const countable = countableEntries(entries);
  const profile: GrowthProfile = {
    ...(profileOverride ?? buildGrowthProfile(countable, supportPreference)),
    // communication_style 始终由 support_preference 规则映射生成（弱上下文，与 AI 无关）
    communication_style: communicationStyleFor(supportPreference),
  };
  return {
    included_ids: countable.map((e) => e.id),
    included_count: countable.length,
    computed_at: new Date().toISOString(),
    profile,
    growth: buildGrowthPoints(countable),
  };
}

/**
 * 冷启动「初步观察」：满 7 篇前、尚无正式快照时，基于已计入笔记给出
 * 轻量的情绪分布，让左栏不再空白。文案由前端组装，这里只给数据。
 */
export function buildInsightsPreview(entries: DiaryEntry[]): InsightsPreview {
  const countable = countableEntries(entries);
  const countByEmotion = new Map<EmotionKey, number>();
  for (const e of countable) {
    countByEmotion.set(e.emotion, (countByEmotion.get(e.emotion) ?? 0) + 1);
  }
  const top_emotions = [...countByEmotion.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emotion, count]) => ({ emotion, count }));

  return { countable: countable.length, top_emotions };
}
