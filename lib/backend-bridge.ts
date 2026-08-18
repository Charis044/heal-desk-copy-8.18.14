import type { EmotionId } from "@/components/scene/emotion-theme"
import { toBackendEmotion } from "./emotion-map"

/**
 * 前端打字机记录 → 后端日记仓的「尽力而为」同步。
 *
 * 设计取舍（前端为主导）：
 * - 前端场景/归档仍以 localStorage（journal-record）为唯一主数据源，交互与展示不变。
 * - 这里只把内容「镜像」到后端 /api/diary，让「成长分析」页能读到真实记录、
 *   并在后端计算出韧性指数 / AI 回应 / 成长画像。
 * - 后端不可用（未部署 / 报错）时静默失败，绝不影响前端书写体验。
 *
 * 幂等与去重：
 * - JournalRecord 携带 backendId：有值 → PATCH 更新；无值 → POST 新建并回写 backendId。
 * - POST 附带 client_request_id（前端本地 id）作幂等键，网络重试不会产生重复镜像。
 */

export type SyncJournalPayload = {
  id: string
  pages: string[]
  emotion: EmotionId
  backendId?: string
}

/**
 * 同步一条记录到后端，返回后端日记 id（失败时返回 null）。
 */
export async function syncJournalToBackend(
  record: SyncJournalPayload,
): Promise<string | null> {
  try {
    const content = record.pages.join("\n").trim()
    if (!content) return record.backendId ?? null

    const emotion = toBackendEmotion(record.emotion)

    // 已有后端 id → 编辑场景，走 PATCH 更新，避免重复
    if (record.backendId) {
      const res = await fetch(`/api/diary/${record.backendId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, emotion }),
      })
      if (res.ok) return record.backendId
      // PATCH 404（后端记录被清掉/删了）→ 回退为下面新建
    }

    // 新建，带 client_request_id 幂等去重
    const res = await fetch("/api/diary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        emotion,
        content,
        lesson: "",
        next_action: "",
        growth_evidence: "",
        source: "handwritten",
        client_request_id: record.id,
      }),
    })
    if (!res.ok) return null

    const entry = (await res.json()) as { id?: string }
    return entry.id ?? null
  } catch {
    // 静默失败：分析页对空/失败有自己的空态兜底
    return null
  }
}

/**
 * 同步删除后端镜像（软删除，与纸叠回收站行为一致）。尽力而为。
 */
export async function deleteJournalFromBackend(
  backendId: string,
): Promise<void> {
  try {
    await fetch(`/api/diary/${backendId}`, { method: "DELETE" })
  } catch {
    // 静默失败
  }
}
