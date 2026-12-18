import {
  pgTable,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name").notNull(),
    role: text("role").notNull().default("user"), // 'user' | 'admin'
    cefrLevel: text("cefr_level").notNull().default("B1"), // A1..C2
    targetBand: numeric("target_band", { precision: 2, scale: 1 }).notNull().default("6.5"),
    dailyWordGoal: integer("daily_word_goal").notNull().default(250),
    dailyAiQuota: integer("daily_ai_quota").notNull().default(15),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_uidx").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_refresh_hash_uidx").on(t.refreshTokenHash),
    index("sessions_user_revoked_idx").on(t.userId, t.revokedAt),
  ],
);

export const writingPrompts = pgTable(
  "writing_prompts",
  {
    id: text("id").primaryKey(),
    task: integer("task").notNull(), // 1 or 2
    examModule: text("exam_module").notNull(), // academic | general | academic_or_general
    topic: text("topic").notNull(),
    questionType: text("question_type").notNull(),
    cefrLevel: text("cefr_level").notNull().default("B2"),
    difficulty: text("difficulty").notNull().default("standard"), // foundation | standard | advanced
    prompt: text("prompt").notNull(),
    minWords: integer("min_words").notNull().default(250),
    timeLimitMinutes: integer("time_limit_minutes").notNull().default(40),
    figure: jsonb("figure"),
    bulletPoints: jsonb("bullet_points"),
    register: text("register"),
    hintVi: text("hint_vi"),
    version: integer("version").notNull().default(1),
    sourceId: text("source_id").notNull().default("original"),
    license: text("license").notNull().default("original-project-content"),
    synthetic: boolean("synthetic").notNull().default(true),
    isPublished: boolean("is_published").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("writing_prompts_task_module_idx").on(t.task, t.examModule),
    index("writing_prompts_level_idx").on(t.cefrLevel),
    index("writing_prompts_topic_idx").on(t.topic),
    index("writing_prompts_published_idx").on(t.isPublished),
  ],
);

export const sampleEssays = pgTable(
  "sample_essays",
  {
    id: text("id").primaryKey(),
    promptId: text("prompt_id")
      .notNull()
      .references(() => writingPrompts.id, { onDelete: "cascade" }),
    essay: text("essay").notNull(),
    wordCount: integer("word_count").notNull(),
    trScore: numeric("tr_score", { precision: 3, scale: 1 }),
    ccScore: numeric("cc_score", { precision: 3, scale: 1 }),
    lrScore: numeric("lr_score", { precision: 3, scale: 1 }),
    graScore: numeric("gra_score", { precision: 3, scale: 1 }),
    criterionMean: numeric("criterion_mean", { precision: 3, scale: 2 }),
    referenceCandidate: boolean("reference_candidate").notNull().default(false),
    scoreOrigin: text("score_origin").notNull().default("llm_judgment"),
    humanVerified: boolean("human_verified").notNull().default(false),
    split: text("split"),
    flags: jsonb("flags").notNull().default([]),
    sourceId: text("source_id").notNull().default("synessay"),
    license: text("license").notNull().default("CC-BY-4.0"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sample_essays_prompt_ref_idx").on(t.promptId, t.referenceCandidate),
    index("sample_essays_mean_idx").on(t.criterionMean),
  ],
);

export const errorPatterns = pgTable(
  "error_patterns",
  {
    id: text("id").primaryKey(),
    incorrect: text("incorrect").notNull(),
    correct: text("correct").notNull(),
    normalizedIncorrect: text("normalized_incorrect").notNull(),
    category: text("category").notNull(),
    errorGroup: text("error_group").notNull().default("G"), // G | V | C | T
    cefrLevel: text("cefr_level"),
    patternId: text("pattern_id"),
    errorType: text("error_type"),
    explanationEn: text("explanation_en"),
    explanationVi: text("explanation_vi"),
    practicePrompt: text("practice_prompt"),
    lesson: text("lesson"),
    sourceId: text("source_id").notNull(),
    license: text("license").notNull(),
  },
  (t) => [
    index("error_patterns_group_idx").on(t.errorGroup),
    index("error_patterns_category_idx").on(t.category),
    index("error_patterns_level_idx").on(t.cefrLevel),
    index("error_patterns_norm_idx").on(t.normalizedIncorrect),
  ],
);

export const knowledgeItems = pgTable(
  "knowledge_items",
  {
    id: text("id").primaryKey(),
    itemType: text("item_type").notNull(),
    category: text("category"),
    topic: text("topic"),
    cefrLevel: text("cefr_level"),
    term: text("term"),
    payload: jsonb("payload").notNull(),
    sourceId: text("source_id").notNull(),
    license: text("license").notNull(),
  },
  (t) => [
    index("knowledge_items_type_level_idx").on(t.itemType, t.cefrLevel),
    index("knowledge_items_type_topic_idx").on(t.itemType, t.topic),
    index("knowledge_items_term_idx").on(t.term),
  ],
);

export const dictionaryEntries = pgTable(
  "dictionary_entries",
  {
    id: text("id").primaryKey(),
    term: text("term").notNull(),
    normalizedTerm: text("normalized_term").notNull(),
    definition: text("definition").notNull(),
    familiarityRank: integer("familiarity_rank"),
    familiarityScore: numeric("familiarity_score", { precision: 7, scale: 6 }),
    sourceId: text("source_id").notNull().default("linguabase"),
    license: text("license").notNull().default("CC0-1.0"),
  },
  (t) => [index("dictionary_entries_norm_idx").on(t.normalizedTerm)],
);

export const datasetImportLogs = pgTable("dataset_import_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  filePath: text("file_path").notNull(),
  recordType: text("record_type").notNull(),
  totalRead: integer("total_read").notNull(),
  importedCount: integer("imported_count").notNull(),
  skippedCount: integer("skipped_count").notNull(),
  errorCount: integer("error_count").notNull(),
  errorsSample: jsonb("errors_sample").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const drafts = pgTable(
  "drafts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => writingPrompts.id, { onDelete: "cascade" }),
    content: text("content").notNull().default(""),
    wordCount: integer("word_count").notNull().default(0),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("drafts_user_prompt_uidx").on(t.userId, t.promptId),
    index("drafts_user_updated_idx").on(t.userId, t.updatedAt),
  ],
);

export const submissions = pgTable(
  "submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    promptVersion: integer("prompt_version").notNull().default(1),
    customPrompt: jsonb("custom_prompt"),
    parentSubmissionId: uuid("parent_submission_id"),
    versionNumber: integer("version_number").notNull().default(1),
    content: text("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    wordCount: integer("word_count").notNull().default(0),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    gradingMode: text("grading_mode").notNull().default("fast"), // local | fast | deep
    status: text("status").notNull().default("pending"), // pending | processing | completed | failed | uncertain
    overallBand: numeric("overall_band", { precision: 2, scale: 1 }),
    taskScore: numeric("task_score", { precision: 2, scale: 1 }),
    coherenceScore: numeric("coherence_score", { precision: 2, scale: 1 }),
    lexicalScore: numeric("lexical_score", { precision: 2, scale: 1 }),
    grammarScore: numeric("grammar_score", { precision: 2, scale: 1 }),
    localAnalysis: jsonb("local_analysis").notNull().default({}),
    aiFeedback: jsonb("ai_feedback"),
    cacheHit: boolean("cache_hit").notNull().default(false),
    modelUsed: text("model_used"),
    rubricVersion: text("rubric_version").notNull().default("ielts-v1"),
    promptTemplateVersion: text("prompt_template_version").notNull().default("v1.0"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    reasoningTokens: integer("reasoning_tokens").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
  },
  (t) => [
    index("submissions_user_created_idx").on(t.userId, t.createdAt),
    index("submissions_user_prompt_idx").on(t.userId, t.promptId),
    index("submissions_sha_idx").on(t.contentSha256),
  ],
);

export const gradingCache = pgTable(
  "grading_cache",
  {
    cacheKey: text("cache_key").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    contentSha256: text("content_sha256").notNull(),
    gradingMode: text("grading_mode").notNull(),
    model: text("model").notNull(),
    rubricVersion: text("rubric_version").notNull(),
    promptTemplateVersion: text("prompt_template_version").notNull(),
    overallBand: numeric("overall_band", { precision: 2, scale: 1 }).notNull(),
    taskScore: numeric("task_score", { precision: 2, scale: 1 }).notNull(),
    coherenceScore: numeric("coherence_score", { precision: 2, scale: 1 }).notNull(),
    lexicalScore: numeric("lexical_score", { precision: 2, scale: 1 }).notNull(),
    grammarScore: numeric("grammar_score", { precision: 2, scale: 1 }).notNull(),
    aiFeedback: jsonb("ai_feedback").notNull(),
    hitCount: integer("hit_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastHitAt: timestamp("last_hit_at", { withTimezone: true }),
  },
  (t) => [
    index("grading_cache_user_sha_idx").on(t.userId, t.contentSha256),
    index("grading_cache_created_idx").on(t.createdAt),
  ],
);

export const explanationCache = pgTable("explanation_cache", {
  cacheKey: text("cache_key").primaryKey(),
  errorCode: text("error_code").notNull(),
  originalSpan: text("original_span").notNull(),
  correction: text("correction").notNull(),
  explanationVi: text("explanation_vi").notNull(),
  source: text("source").notNull(), // dataset | ai | rule
  hitCount: integer("hit_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gradingJobs = pgTable(
  "grading_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    cacheKey: text("cache_key").notNull(),
    mode: text("mode").notNull().default("fast"),
    status: text("status").notNull().default("pending"), // pending | processing | completed | failed | cancelled | uncertain
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(2),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    aiDispatchedAt: timestamp("ai_dispatched_at", { withTimezone: true }),
    quotaReserved: boolean("quota_reserved").notNull().default(false),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("grading_jobs_status_lease_idx").on(t.status, t.leaseExpiresAt),
    index("grading_jobs_user_status_idx").on(t.userId, t.status),
    index("grading_jobs_created_idx").on(t.createdAt),
  ],
);

export const userDailyQuotas = pgTable(
  "user_daily_quotas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    quotaDate: text("quota_date").notNull(), // YYYY-MM-DD (UTC)
    usedCount: integer("used_count").notNull().default(0),
    reservedCount: integer("reserved_count").notNull().default(0),
    tokensUsed: integer("tokens_used").notNull().default(0),
  },
  (t) => [uniqueIndex("user_daily_quotas_user_date_uidx").on(t.userId, t.quotaDate)],
);

export const aiUsageLogs = pgTable(
  "ai_usage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    jobId: uuid("job_id"),
    operation: text("operation").notNull(),
    model: text("model").notNull(),
    cacheHit: boolean("cache_hit").notNull().default(false),
    status: text("status").notNull(), // success | error | timeout | circuit_open | cache_hit
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    reasoningTokens: integer("reasoning_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 10, scale: 6 })
      .notNull()
      .default("0"),
    latencyMs: integer("latency_ms").notNull().default(0),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_usage_logs_created_idx").on(t.createdAt),
    index("ai_usage_logs_op_status_idx").on(t.operation, t.status),
  ],
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookmarks = pgTable(
  "bookmarks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => writingPrompts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bookmarks_user_prompt_uidx").on(t.userId, t.promptId),
    index("bookmarks_user_created_idx").on(t.userId, t.createdAt),
  ],
);
