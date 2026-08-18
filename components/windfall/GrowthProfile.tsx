import type { GrowthProfile, InsightsPreview } from "@/lib/types";
import { getEmotion } from "@/lib/emotions";

/** 满 7 篇生成完整画像的阈值（与 lib/insights.ts 的刷新规则保持一致） */
const FULL_PROFILE_THRESHOLD = 7;

/** 能力标签 → 图标：让不同标签有差异化图标（按关键词匹配） */
const AREA_ICONS: [string[], string][] = [
  [["觉察", "自省", "看见", "感受", "理解"], "🪞"],
  [["拒绝", "抗", "反馈", "批评"], "🛡️"],
  [["边界", "表达", "说不", "沟通"], "🧱"],
  [["接纳", "允许", "放下", "接受"], "🤲"],
  [["行动", "计划", "执行", "迈出"], "⚡"],
  [["韧性", "坚持", "面对", "站稳"], "🌱"],
  [["记录", "持续", "坚持写"], "📖"],
  [["幽默", "乐观", "轻松", "玩笑"], "😄"],
  [["求助", "学习", "请教", "寻求"], "🙋"],
  [["感谢", "感激", "感恩"], "💛"],
  [["希望", "期待", "向往"], "✨"],
];

/** 关键词匹配不到时的兜底图标池（按标签稳定哈希分配，保证同一标签图标稳定） */
const FALLBACK_ICONS = ["✨", "🌟", "🍀", "🕊️", "💡", "🧩", "🌿"];

function areaIcon(label: string): string {
  for (const [keywords, icon] of AREA_ICONS) {
    if (keywords.some((k) => label.includes(k))) return icon;
  }
  let h = 0;
  for (let i = 0; i < label.length; i++) {
    h = (h * 31 + label.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_ICONS[h % FALLBACK_ICONS.length];
}

interface GrowthProfileProps {
  profile: GrowthProfile | null;
  loading: boolean;
  /** 冷启动预览：满 7 篇前、无正式画像时用于展示轻量反馈 */
  preview?: InsightsPreview | null;
}

/**
 * 「我的韧性画像」：AI 看过历史日记后，自动总结的「正在发生的变化」。
 *
 * 不是人格测试、不是成长树、不是 Dashboard。
 * 只是帮助用户「翻开过去保存下来的自己，看看自己什么时候开始变得不一样」。
 */
export default function GrowthProfileView({
  profile,
  loading,
  preview,
}: GrowthProfileProps) {
  if (loading) {
    return (
      <section>
        <h2 className="section-title">我的韧性画像</h2>
        <div className="paper-inset mt-6 p-6 text-center font-serif text-[0.9rem] text-[#9a8b78]">
          正在翻看你写下的这些日子……
        </div>
      </section>
    );
  }

  if (!profile) {
    const countable = preview?.countable ?? 0;
    const top = preview?.top_emotions ?? [];
    const remaining = Math.max(0, FULL_PROFILE_THRESHOLD - countable);
    const progressPct = Math.min(
      100,
      Math.round((countable / FULL_PROFILE_THRESHOLD) * 100),
    );

    return (
      <section>
        <h2 className="section-title">我的韧性画像</h2>
        <div className="paper-inset mt-6 p-6">
          {countable === 0 ? (
            <p className="font-serif text-[0.95rem] leading-relaxed text-[#5a4030]">
              从第一篇开始，慢慢写。
            </p>
          ) : (
            <p className="font-serif text-[0.95rem] leading-relaxed text-[#5a4030]">
              已写 {countable} 篇，再写 {remaining} 篇就能看到第一幅完整画像。
            </p>
          )}

          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[rgba(90,61,43,0.12)]">
            <div
              className="h-full rounded-full bg-[#67944B] transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {top.length > 0 && (
            <div className="mt-5">
              <p className="text-[0.78rem] font-semibold text-[#a88a63]">
                最近你写得最多的情绪
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {top.map((t) => {
                  const def = getEmotion(t.emotion);
                  return (
                    <span
                      key={t.emotion}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(90,61,43,0.15)] bg-[rgba(255,248,238,0.5)] px-3 py-1 font-serif text-[0.82rem] text-[#5a4030]"
                    >
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: def.color }}
                        aria-hidden
                      />
                      {def.label} × {t.count}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <p className="mt-5 border-t border-[rgba(90,61,43,0.12)] pt-4 font-serif text-[0.85rem] leading-relaxed text-[#9a8b78]">
            这只是初步观察，还不是完整的画像。写到第 7 篇，它才会真正开始认识你。
          </p>
        </div>
      </section>
    );
  }

  const empty =
    profile.strengths.length === 0 && profile.patterns.length === 0;

  return (
    <section>
      <h2 className="section-title">我的韧性画像</h2>
      <p className="mt-2 text-[0.9rem] text-[#8a7156]">
        最近的你，正在发生什么变化？
      </p>

      {empty && (
        <div className="paper-inset mt-5 p-8 text-center font-serif text-[0.9rem] text-[#9a8b78]">
          记录得多了，这里会慢慢显出你自己都没注意到的变化。
        </div>
      )}

      {/* AI 动态发现（3 个以内） */}
      {profile.strengths.length > 0 && (
        <div className="mt-5 space-y-3">
          {profile.strengths.map((s) => (
            <div key={s.label} className="paper-inset gprof-insight p-5">
              <div className="flex items-start gap-3">
                <span className="gprof-dna" aria-hidden>
                  {areaIcon(s.label)}
                </span>
                <div>
                  <p className="gprof-label">{s.label}</p>
                  <p className="mt-1 text-[0.95rem] leading-relaxed text-[#3b3028]">
                    {s.note}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 正在形成的能力标签 */}
      {profile.growth_areas.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="text-[0.78rem] font-semibold text-[#a88a63]">
            正在形成的能力
          </span>
          {profile.growth_areas.map((a) => (
            <span key={a} className="gprof-chip">
              {areaIcon(a)} {a}
            </span>
          ))}
        </div>
      )}

      {/* 我的行为模式（过去 → 现在） */}
      {profile.patterns.length > 0 && (
        <div className="mt-8">
          <h3 className="text-[0.95rem] font-bold text-[#5a4030]">
            你正在改变的地方
          </h3>

          <div className="mt-4 space-y-4">
            {profile.patterns.map((p, i) => (
              <div key={i} className="paper-inset p-5">
                <p className="gprof-trigger">{p.trigger}</p>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="gprof-phase gprof-past">过去</p>
                    <ul className="mt-1.5 space-y-1">
                      {p.before.map((step, j) => (
                        <li key={j} className="gprof-step">
                          <span className="gprof-step-node" />
                          {step}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="gprof-phase gprof-now">现在</p>
                    <ul className="mt-1.5 space-y-1">
                      {p.after.map((step, j) => (
                        <li key={j} className="gprof-step">
                          <span className="gprof-step-node gprof-step-node-now" />
                          {step}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <p className="mt-4 border-t border-[rgba(90,61,43,0.12)] pt-3 text-[0.9rem] leading-relaxed text-[#5a4030]">
                  {p.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
