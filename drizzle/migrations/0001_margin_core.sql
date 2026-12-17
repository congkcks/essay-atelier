-- Margin / Essay Atelier core PostgreSQL schema (Render Free + Neon/Supabase compatible)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'user',
  cefr_level text NOT NULL DEFAULT 'B1',
  target_band numeric(2,1) NOT NULL DEFAULT 6.5,
  daily_word_goal integer NOT NULL DEFAULT 250,
  daily_ai_quota integer NOT NULL DEFAULT 15,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_uidx ON public.users (email);

CREATE TABLE IF NOT EXISTS public.writing_prompts (
  id text PRIMARY KEY,
  task integer NOT NULL,
  exam_module text NOT NULL,
  topic text NOT NULL,
  question_type text NOT NULL,
  cefr_level text NOT NULL DEFAULT 'B2',
  difficulty text NOT NULL DEFAULT 'standard',
  prompt text NOT NULL,
  min_words integer NOT NULL DEFAULT 250,
  time_limit_minutes integer NOT NULL DEFAULT 40,
  figure jsonb,
  bullet_points jsonb,
  register text,
  hint_vi text,
  version integer NOT NULL DEFAULT 1,
  source_id text NOT NULL DEFAULT 'original',
  license text NOT NULL DEFAULT 'original-project-content',
  synthetic boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS writing_prompts_task_module_idx ON public.writing_prompts (task, exam_module);
CREATE INDEX IF NOT EXISTS writing_prompts_level_idx ON public.writing_prompts (cefr_level);
CREATE INDEX IF NOT EXISTS writing_prompts_topic_idx ON public.writing_prompts (topic);
CREATE INDEX IF NOT EXISTS writing_prompts_published_idx ON public.writing_prompts (is_published);

CREATE TABLE IF NOT EXISTS public.sample_essays (
  id text PRIMARY KEY,
  prompt_id text NOT NULL REFERENCES public.writing_prompts(id) ON DELETE CASCADE,
  essay text NOT NULL,
  word_count integer NOT NULL,
  tr_score numeric(3,1),
  cc_score numeric(3,1),
  lr_score numeric(3,1),
  gra_score numeric(3,1),
  criterion_mean numeric(3,2),
  reference_candidate boolean NOT NULL DEFAULT false,
  score_origin text NOT NULL DEFAULT 'llm_judgment',
  human_verified boolean NOT NULL DEFAULT false,
  split text,
  flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_id text NOT NULL DEFAULT 'synessay',
  license text NOT NULL DEFAULT 'CC-BY-4.0',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sample_essays_prompt_ref_idx ON public.sample_essays (prompt_id, reference_candidate);
CREATE INDEX IF NOT EXISTS sample_essays_mean_idx ON public.sample_essays (criterion_mean);

CREATE TABLE IF NOT EXISTS public.error_patterns (
  id text PRIMARY KEY,
  incorrect text NOT NULL,
  correct text NOT NULL,
  normalized_incorrect text NOT NULL,
  category text NOT NULL,
  error_group text NOT NULL DEFAULT 'G',
  cefr_level text,
  pattern_id text,
  error_type text,
  explanation_en text,
  explanation_vi text,
  practice_prompt text,
  lesson text,
  source_id text NOT NULL,
  license text NOT NULL
);
CREATE INDEX IF NOT EXISTS error_patterns_group_idx ON public.error_patterns (error_group);
CREATE INDEX IF NOT EXISTS error_patterns_category_idx ON public.error_patterns (category);
CREATE INDEX IF NOT EXISTS error_patterns_level_idx ON public.error_patterns (cefr_level);
CREATE INDEX IF NOT EXISTS error_patterns_norm_idx ON public.error_patterns (normalized_incorrect);

CREATE TABLE IF NOT EXISTS public.knowledge_items (
  id text PRIMARY KEY,
  item_type text NOT NULL,
  category text,
  topic text,
  cefr_level text,
  term text,
  payload jsonb NOT NULL,
  source_id text NOT NULL,
  license text NOT NULL
);
CREATE INDEX IF NOT EXISTS knowledge_items_type_level_idx ON public.knowledge_items (item_type, cefr_level);
CREATE INDEX IF NOT EXISTS knowledge_items_type_topic_idx ON public.knowledge_items (item_type, topic);
CREATE INDEX IF NOT EXISTS knowledge_items_term_idx ON public.knowledge_items (term);

CREATE TABLE IF NOT EXISTS public.dictionary_entries (
  id text PRIMARY KEY,
  term text NOT NULL,
  normalized_term text NOT NULL,
  definition text NOT NULL,
  familiarity_rank integer,
  familiarity_score numeric(7,6),
  source_id text NOT NULL DEFAULT 'linguabase',
  license text NOT NULL DEFAULT 'CC0-1.0'
);
CREATE INDEX IF NOT EXISTS dictionary_entries_norm_idx ON public.dictionary_entries (normalized_term);

CREATE TABLE IF NOT EXISTS public.dataset_import_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_path text NOT NULL,
  record_type text NOT NULL,
  total_read integer NOT NULL,
  imported_count integer NOT NULL,
  skipped_count integer NOT NULL,
  error_count integer NOT NULL,
  errors_sample jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  prompt_id text NOT NULL REFERENCES public.writing_prompts(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  word_count integer NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS drafts_user_prompt_uidx ON public.drafts (user_id, prompt_id);
CREATE INDEX IF NOT EXISTS drafts_user_updated_idx ON public.drafts (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  prompt_id text NOT NULL REFERENCES public.writing_prompts(id) ON DELETE CASCADE,
  parent_submission_id uuid,
  version_number integer NOT NULL DEFAULT 1,
  content text NOT NULL,
  content_sha256 text NOT NULL,
  word_count integer NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  grading_mode text NOT NULL DEFAULT 'fast',
  status text NOT NULL DEFAULT 'pending',
  overall_band numeric(2,1),
  task_score numeric(2,1),
  coherence_score numeric(2,1),
  lexical_score numeric(2,1),
  grammar_score numeric(2,1),
  local_analysis jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_feedback jsonb,
  cache_hit boolean NOT NULL DEFAULT false,
  model_used text,
  rubric_version text NOT NULL DEFAULT 'ielts-v1',
  prompt_template_version text NOT NULL DEFAULT 'v1.0',
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  reasoning_tokens integer NOT NULL DEFAULT 0,
  latency_ms integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  graded_at timestamptz
);
CREATE INDEX IF NOT EXISTS submissions_user_created_idx ON public.submissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_user_prompt_idx ON public.submissions (user_id, prompt_id);
CREATE INDEX IF NOT EXISTS submissions_sha_idx ON public.submissions (content_sha256);

CREATE TABLE IF NOT EXISTS public.grading_cache (
  cache_key text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  prompt_id text NOT NULL,
  content_sha256 text NOT NULL,
  grading_mode text NOT NULL,
  model text NOT NULL,
  rubric_version text NOT NULL,
  prompt_template_version text NOT NULL,
  overall_band numeric(2,1) NOT NULL,
  task_score numeric(2,1) NOT NULL,
  coherence_score numeric(2,1) NOT NULL,
  lexical_score numeric(2,1) NOT NULL,
  grammar_score numeric(2,1) NOT NULL,
  ai_feedback jsonb NOT NULL,
  hit_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_hit_at timestamptz
);
CREATE INDEX IF NOT EXISTS grading_cache_user_sha_idx ON public.grading_cache (user_id, content_sha256);
CREATE INDEX IF NOT EXISTS grading_cache_created_idx ON public.grading_cache (created_at DESC);

CREATE TABLE IF NOT EXISTS public.explanation_cache (
  cache_key text PRIMARY KEY,
  error_code text NOT NULL,
  original_span text NOT NULL,
  correction text NOT NULL,
  explanation_vi text NOT NULL,
  source text NOT NULL,
  hit_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.grading_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL REFERENCES public.submissions(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  cache_key text NOT NULL,
  mode text NOT NULL DEFAULT 'fast',
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 2,
  lease_owner text,
  lease_expires_at timestamptz,
  ai_dispatched_at timestamptz,
  quota_reserved boolean NOT NULL DEFAULT false,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS grading_jobs_active_idempotency_uidx
  ON public.grading_jobs (user_id, idempotency_key)
  WHERE status IN ('pending', 'processing');
CREATE INDEX IF NOT EXISTS grading_jobs_status_lease_idx ON public.grading_jobs (status, lease_expires_at);
CREATE INDEX IF NOT EXISTS grading_jobs_user_status_idx ON public.grading_jobs (user_id, status);
CREATE INDEX IF NOT EXISTS grading_jobs_created_idx ON public.grading_jobs (created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_daily_quotas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quota_date text NOT NULL,
  used_count integer NOT NULL DEFAULT 0,
  reserved_count integer NOT NULL DEFAULT 0,
  tokens_used integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS user_daily_quotas_user_date_uidx ON public.user_daily_quotas (user_id, quota_date);

CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  job_id uuid,
  operation text NOT NULL,
  model text NOT NULL,
  cache_hit boolean NOT NULL DEFAULT false,
  status text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  reasoning_tokens integer NOT NULL DEFAULT 0,
  total_tokens integer NOT NULL DEFAULT 0,
  estimated_cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  latency_ms integer NOT NULL DEFAULT 0,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_logs_created_idx ON public.ai_usage_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_logs_op_status_idx ON public.ai_usage_logs (operation, status);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
