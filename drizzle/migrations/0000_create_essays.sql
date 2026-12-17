CREATE TABLE public.essays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  prompt_id text NOT NULL,
  task_type text NOT NULL,
  prompt_title text NOT NULL,
  prompt_text text NOT NULL,
  content text NOT NULL,
  word_count integer NOT NULL DEFAULT 0,
  duration_seconds integer NOT NULL DEFAULT 0,
  overall_band numeric(2,1),
  task_score numeric(2,1),
  coherence_score numeric(2,1),
  lexical_score numeric(2,1),
  grammar_score numeric(2,1),
  feedback jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX essays_user_created_idx ON public.essays (user_id, created_at DESC);

ALTER TABLE public.essays ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read own essays" ON public.essays FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Users insert own essays" ON public.essays FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Users delete own essays" ON public.essays FOR DELETE TO authenticated USING (user_id = (select auth.uid()));

GRANT SELECT, INSERT, DELETE ON public.essays TO authenticated;