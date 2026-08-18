-- ============================================================
-- 韧芽 (Resilience Sprout) Supabase 数据库 Schema
-- 对应 lib/storage.ts 的文件仓结构（entries/chats/profile/insights）
-- 在 Supabase SQL Editor 里整段执行即可。
--
-- 当前阶段（无登录）由服务端用 service_role key 读写；
-- 登录接入后（user_id + RLS）再收紧，此处已预留 user_id 列与 RLS 策略。
-- ============================================================

-- ---------- profiles：用户初始画像（Onboarding） ----------
create table if not exists public.profiles (
  id text primary key default 'default',        -- 无登录阶段固定单条；接入 Auth 后改用 user_id 区分
  user_id uuid references auth.users(id) on delete cascade,
  mbti text,
  life_stage text,
  support_preference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- diaries：日记（打字机手写 + 小熊红笔记） ----------
create table if not exists public.diaries (
  id text primary key,                          -- 沿用现有 uid 格式，避免前端契约改动
  user_id uuid references auth.users(id) on delete cascade,
  emotion text not null,
  content text not null default '',
  lesson text not null default '',
  next_action text not null default '',
  growth_evidence text not null default '',
  resilience_score int not null default 0,
  reflection_score int,
  action_score int,
  growth_score int,
  ai_response text not null default '',
  growth_insight text,
  growth_area text,
  score_source text,                            -- llm | rule
  score_reasons jsonb,                          -- {resilience,reflection,action,growth}
  source text not null default 'handwritten',   -- handwritten | bear
  excluded_from_insights boolean not null default false,
  chat_id text,
  deleted_at timestamptz,                       -- 软删除（回收站 30 天）
  client_request_id text,                       -- 前端幂等键（打字机本地 id）
  created_at timestamptz not null default now(),
  unique (user_id, client_request_id)           -- 幂等去重（user_id 为空时用 client_request_id 单独约束见下）
);

-- 兼容无登录阶段（user_id 为空）：client_request_id 全局唯一
create unique index if not exists diaries_client_request_id_key
  on public.diaries (client_request_id)
  where client_request_id is not null and user_id is null;

create index if not exists diaries_deleted_at_idx on public.diaries (deleted_at);
create index if not exists diaries_created_at_idx on public.diaries (created_at desc);

-- ---------- chats：小熊完整对话 ----------
create table if not exists public.chats (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  messages jsonb not null default '[]',         -- [{role,content}]
  context text,
  emotion text,
  content text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- insights：左栏画像 / 折线快照 ----------
create table if not exists public.insights (
  id text primary key default 'default',        -- 无登录阶段固定单条
  user_id uuid references auth.users(id) on delete cascade,
  included_ids jsonb not null default '[]',
  included_count int not null default 0,
  computed_at timestamptz not null default now(),
  profile jsonb not null default '{}',
  growth jsonb not null default '[]'
);

-- ---------- RLS：默认开启，未登录由 service_role 绕过 ----------
alter table public.profiles enable row level security;
alter table public.diaries enable row level security;
alter table public.chats enable row level security;
alter table public.insights enable row level security;

-- 登录用户只能读写自己的数据（接入 Auth 后生效）
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = user_id);
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = user_id);
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = user_id);

create policy "diaries_all_own" on public.diaries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "chats_all_own" on public.chats
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "insights_all_own" on public.insights
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 回收站 30 天自动清理（可选：用 Supabase cron 定时跑） ----------
-- select cron.schedule('cleanup-trash', '0 4 * * *',
--   $$ delete from public.diaries where deleted_at < now() - interval '30 days' $$);
