-- ==============================================================================
-- Essay Atelier (Margin) — Minimalist PostgreSQL Schema Additions & Maintenance
-- ==============================================================================
-- Supabase is used strictly as PostgreSQL Database via DATABASE_URL / DIRECT_URL.
-- Authentication (bcrypt + JWT Access Token + Refresh Token) is owned by NestJS.

-- 1. Sessions table (stores SHA-256 hash of Refresh Token; supports revocation)
CREATE TABLE IF NOT EXISTS public.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  refresh_token_hash text NOT NULL,
  user_agent text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_refresh_hash_uidx ON public.sessions (refresh_token_hash);
CREATE INDEX IF NOT EXISTS sessions_user_revoked_idx ON public.sessions (user_id, revoked_at);

-- 2. Bookmarks table (user_id + prompt_id)
CREATE TABLE IF NOT EXISTS public.bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  prompt_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bookmarks_user_prompt_uidx ON public.bookmarks (user_id, prompt_id);
CREATE INDEX IF NOT EXISTS bookmarks_user_created_idx ON public.bookmarks (user_id, created_at DESC);

-- 3. Preserve historical rows while removing redundant dataset-to-DB FK coupling
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS prompt_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS custom_prompt jsonb;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tc.table_name, tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
      AND tc.table_name IN ('submissions', 'drafts', 'bookmarks', 'sample_essays')
      AND ccu.table_name = 'writing_prompts'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', r.table_name, r.constraint_name);
  END LOOP;
END $$;

-- 4. Submissions L2 cache-lookup index (reuses submissions directly without duplicate cache rows)
CREATE INDEX IF NOT EXISTS submissions_cache_lookup_idx
  ON public.submissions (user_id, prompt_id, content_sha256, grading_mode, status);

-- 5. Single-roundtrip atomic grading admission & reservation (dedup + budget + quota + submission + job)
-- Transaction completes BEFORE calling external AI provider (0ms DB lock held during AI latency).
CREATE OR REPLACE FUNCTION public.reserve_and_create_grading_job(
  p_user_id uuid,
  p_prompt_id text,
  p_prompt_version integer,
  p_custom_prompt jsonb,
  p_parent_submission_id uuid,
  p_version_number integer,
  p_content text,
  p_content_sha256 text,
  p_word_count integer,
  p_duration_seconds integer,
  p_mode text,
  p_local_analysis jsonb,
  p_model_used text,
  p_rubric_version text,
  p_prompt_template_version text,
  p_idempotency_key text,
  p_cache_key text,
  p_quota_date text,
  p_daily_global_budget integer,
  p_monthly_global_budget integer,
  p_default_daily_quota integer,
  p_initial_status text DEFAULT 'processing'
)
RETURNS TABLE (
  outcome text,
  job_id uuid,
  submission_id uuid,
  job_status text,
  quota_limit integer
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_existing_job_id uuid;
  v_existing_sub_id uuid;
  v_existing_status text;
  v_daily_tokens bigint := 0;
  v_monthly_tokens bigint := 0;
  v_user_limit integer := p_default_daily_quota;
  v_active_count integer := 0;
  v_updated_quota_id uuid;
  v_new_sub_id uuid;
  v_new_job_id uuid;
  v_day_start timestamptz := (p_quota_date || 'T00:00:00Z')::timestamptz;
  v_month_start timestamptz := (left(p_quota_date, 7) || '-01T00:00:00Z')::timestamptz;
BEGIN
  -- Lock user row lightly to serialize concurrent requests from the same user and eliminate TOCTOU races
  SELECT COALESCE(u.daily_ai_quota, p_default_daily_quota)
  INTO v_user_limit
  FROM public.users u
  WHERE u.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    v_user_limit := p_default_daily_quota;
  END IF;

  -- 1. Active job deduplication check
  SELECT gj.id, gj.submission_id, gj.status
  INTO v_existing_job_id, v_existing_sub_id, v_existing_status
  FROM public.grading_jobs gj
  WHERE gj.user_id = p_user_id
    AND gj.idempotency_key = p_idempotency_key
    AND gj.status IN ('pending', 'processing')
  ORDER BY gj.created_at DESC
  LIMIT 1;

  IF v_existing_job_id IS NOT NULL THEN
    RETURN QUERY SELECT 'DEDUPLICATED'::text, v_existing_job_id, v_existing_sub_id, v_existing_status, v_user_limit;
    RETURN;
  END IF;

  -- 2. Active concurrency guard
  SELECT count(*)::int
  INTO v_active_count
  FROM public.grading_jobs gj
  WHERE gj.user_id = p_user_id
    AND gj.status IN ('pending', 'processing');

  IF v_active_count >= 2 THEN
    RETURN QUERY SELECT 'TOO_MANY_CONCURRENT'::text, NULL::uuid, NULL::uuid, NULL::text, v_user_limit;
    RETURN;
  END IF;

  -- 3. Global daily/monthly budget check
  SELECT
    COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= v_day_start), 0),
    COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= v_month_start), 0)
  INTO v_daily_tokens, v_monthly_tokens
  FROM public.ai_usage_logs
  WHERE created_at >= v_month_start;

  IF v_daily_tokens >= p_daily_global_budget THEN
    RETURN QUERY SELECT 'GLOBAL_DAILY_BUDGET'::text, NULL::uuid, NULL::uuid, NULL::text, v_user_limit;
    RETURN;
  END IF;

  IF v_monthly_tokens >= p_monthly_global_budget THEN
    RETURN QUERY SELECT 'GLOBAL_MONTHLY_BUDGET'::text, NULL::uuid, NULL::uuid, NULL::text, v_user_limit;
    RETURN;
  END IF;

  -- 4. Atomic daily user quota reservation
  INSERT INTO public.user_daily_quotas (user_id, quota_date, used_count, reserved_count, tokens_used)
  VALUES (p_user_id, p_quota_date, 0, 0, 0)
  ON CONFLICT (user_id, quota_date) DO NOTHING;

  UPDATE public.user_daily_quotas
  SET reserved_count = reserved_count + 1
  WHERE user_id = p_user_id
    AND quota_date = p_quota_date
    AND (used_count + reserved_count) < v_user_limit
  RETURNING id INTO v_updated_quota_id;

  IF v_updated_quota_id IS NULL THEN
    RETURN QUERY SELECT 'USER_QUOTA_EXCEEDED'::text, NULL::uuid, NULL::uuid, NULL::text, v_user_limit;
    RETURN;
  END IF;

  -- 5. Insert submission + job atomically
  INSERT INTO public.submissions (
    user_id, prompt_id, prompt_version, custom_prompt, parent_submission_id, version_number,
    content, content_sha256, word_count, duration_seconds, grading_mode, status,
    local_analysis, model_used, rubric_version, prompt_template_version
  )
  VALUES (
    p_user_id, p_prompt_id, COALESCE(p_prompt_version, 1), p_custom_prompt, p_parent_submission_id, p_version_number,
    p_content, p_content_sha256, p_word_count, p_duration_seconds, p_mode, p_initial_status,
    COALESCE(p_local_analysis, '{}'::jsonb), p_model_used, p_rubric_version, p_prompt_template_version
  )
  RETURNING id INTO v_new_sub_id;

  INSERT INTO public.grading_jobs (
    user_id, submission_id, idempotency_key, cache_key, mode, status, quota_reserved,
    ai_dispatched_at
  )
  VALUES (
    p_user_id, v_new_sub_id, p_idempotency_key, p_cache_key, p_mode, p_initial_status, true,
    CASE WHEN p_initial_status = 'processing' THEN now() ELSE NULL END
  )
  RETURNING id INTO v_new_job_id;

  RETURN QUERY SELECT 'CREATED'::text, v_new_job_id, v_new_sub_id, p_initial_status, v_user_limit;
END;
$$;

-- 6. Single-roundtrip atomic completion (updates submission + job + quota + usage log in 1 DB call)
CREATE OR REPLACE FUNCTION public.finalize_grading_job(
  p_job_id uuid,
  p_submission_id uuid,
  p_user_id uuid,
  p_quota_date text,
  p_overall_band numeric,
  p_tr numeric,
  p_cc numeric,
  p_lr numeric,
  p_gra numeric,
  p_ai_feedback jsonb,
  p_model_used text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_reasoning_tokens integer,
  p_latency_ms integer
)
RETURNS SETOF public.submissions
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_total_tokens integer := GREATEST(0, COALESCE(p_input_tokens, 0) + COALESCE(p_output_tokens, 0) + COALESCE(p_reasoning_tokens, 0));
  v_quota_reserved boolean := false;
  v_row public.submissions%ROWTYPE;
BEGIN
  UPDATE public.submissions
  SET
    status = 'completed',
    overall_band = p_overall_band,
    task_score = p_tr,
    coherence_score = p_cc,
    lexical_score = p_lr,
    grammar_score = p_gra,
    ai_feedback = p_ai_feedback,
    model_used = p_model_used,
    input_tokens = COALESCE(p_input_tokens, 0),
    output_tokens = COALESCE(p_output_tokens, 0),
    reasoning_tokens = COALESCE(p_reasoning_tokens, 0),
    latency_ms = COALESCE(p_latency_ms, 0),
    graded_at = v_now
  WHERE id = p_submission_id
  RETURNING * INTO v_row;

  UPDATE public.grading_jobs
  SET status = 'completed', updated_at = v_now, completed_at = v_now
  WHERE id = p_job_id
  RETURNING quota_reserved INTO v_quota_reserved;

  IF COALESCE(v_quota_reserved, false) THEN
    UPDATE public.user_daily_quotas
    SET
      used_count = used_count + 1,
      reserved_count = GREATEST(0, reserved_count - 1),
      tokens_used = tokens_used + v_total_tokens
    WHERE user_id = p_user_id AND quota_date = p_quota_date;
  END IF;

  RETURN NEXT v_row;
END;
$$;

-- 7. Automated maintenance helper to keep Supabase Free storage slim
CREATE OR REPLACE FUNCTION public.cleanup_technical_data(days_to_keep integer DEFAULT 14)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  DELETE FROM public.sessions WHERE (revoked_at IS NOT NULL OR expires_at < now()) AND created_at < now() - make_interval(days => 7);
  DELETE FROM public.ai_usage_logs WHERE created_at < now() - make_interval(days => GREATEST(7, days_to_keep));
  DELETE FROM public.grading_jobs WHERE status IN ('completed', 'failed', 'cancelled') AND created_at < now() - make_interval(days => GREATEST(7, days_to_keep));
END;
$$;
