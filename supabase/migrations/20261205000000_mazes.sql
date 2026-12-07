-- Saved mazes: one row per saved maze + world-model preset + (optional) trained agent.
-- Run once: paste into the Supabase SQL editor, or `supabase link` + `supabase db push`.

create table if not exists public.mazes (
  id uuid primary key default gen_random_uuid(),
  -- default auth.uid(): inserts from the browser don't need to send user_id
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  grid jsonb not null,            -- 6x6 array of 0 empty / 1 wall / 2 goal
  start jsonb not null,           -- { row, col }
  model_mazes int not null,       -- world-model preset: training mazes
  model_steps int not null,       -- world-model preset: steps per maze
  agent jsonb,                    -- { weights, heat, summary } or null if not trained
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- keep rows small: a trained agent is ~50 KB of JSON
  constraint mazes_agent_size check (agent is null or pg_column_size(agent) < 300000)
);

create index if not exists mazes_user_updated_idx on public.mazes (user_id, updated_at desc);

-- Row Level Security: the browser talks to this table directly with the
-- public anon key, so these policies are what keep users to their own rows.
alter table public.mazes enable row level security;

create policy "Users can read their own mazes"
  on public.mazes for select
  using (auth.uid() = user_id);

create policy "Users can create their own mazes"
  on public.mazes for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own mazes"
  on public.mazes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own mazes"
  on public.mazes for delete
  using (auth.uid() = user_id);
