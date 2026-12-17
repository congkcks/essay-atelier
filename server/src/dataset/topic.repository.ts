import type {
  LocalSampleEssayItem,
  LocalTopicListFilter,
  NormalizedWritingPrompt,
} from "./local-dataset.service";

export const TOPIC_REPOSITORY = Symbol("TOPIC_REPOSITORY");

export interface TopicRepositoryMeta {
  datasetAvailable: boolean;
  datasetDirName: string | null;
  counts: {
    total: number;
    task1Count: number;
    task2Count: number;
    duplicateSkipped: number;
    invalidSkipped: number;
  };
  categories: string[];
  topics: string[];
  writingTypes: string[];
  questionTypes: Array<{ questionType: string; task: number }>;
  cefrLevels: string[];
}

export interface TopicListPage {
  items: NormalizedWritingPrompt[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/**
 * Storage-agnostic Topic Repository contract (Luồng 04).
 * Stage 1 uses LocalDatasetService (indexed JSON files); future stages can swap in PostgreSQL.
 */
export interface ITopicRepository {
  getMeta(): Promise<TopicRepositoryMeta>;
  listTopics(filter?: LocalTopicListFilter): Promise<TopicListPage>;
  getTopicById(id: string): Promise<NormalizedWritingPrompt>;
  getSampleEssaysByPromptId(promptId: string, limit?: number): Promise<LocalSampleEssayItem[]>;
}
