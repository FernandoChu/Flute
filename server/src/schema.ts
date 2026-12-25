/**
 * The database tables. After changing them, run `bun run db:generate` to write
 * the migration; it is applied when Flute starts.
 */
import { randomUUID } from "node:crypto";
import { getTableColumns } from "drizzle-orm";
import {
  customType,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";
import type {
  ChatError,
  ChatKind,
  ChatSettings,
  Level,
  Correction,
  Explanation,
  PractiseWord,
  TurnState,
} from "shared";

/**
 * A date, stored as text like 2026-01-31T12:00:00.000+00:00. SQLite compares
 * dates as text, so all of them need this exact format.
 */
const timestamp = customType<{ data: Date; driverData: string }>({
  dataType: () => "datetime",
  toDriver: (date) => date.toISOString().replace("Z", "+00:00"),
  fromDriver: (value) => new Date(value),
});

const now = () => new Date();
const uuid = () => text("id").primaryKey().$defaultFn(() => randomUUID());
const createdAt = () => timestamp("created_at").notNull().$defaultFn(now);
const updatedAt = () => timestamp("updated_at").notNull().$defaultFn(now).$onUpdateFn(now);

const CASCADE = { onDelete: "cascade", onUpdate: "cascade" } as const;
const RESTRICT = { onDelete: "restrict", onUpdate: "cascade" } as const;
const SET_NULL = { onDelete: "set null", onUpdate: "cascade" } as const;

export const languages = sqliteTable("languages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique("languages_code_key"),
  name: text("name").notNull(),
});

export const users = sqliteTable("users", {
  id: uuid(),
  username: text("username").notNull().unique("users_username_key"),
  /** Null until a password is set with `bun run user`; can't log in until then */
  passwordHash: text("password_hash"),
  nativeLanguageId: integer("native_language_id").references(() => languages.id, SET_NULL),
  studyLanguageId: integer("study_language_id").references(() => languages.id, SET_NULL),
  ttsModel: text("tts_model"),
  ttsVoice: text("tts_voice"),
  /** For new chats. Null until they are changed. */
  // Levels are by language id
  chatSettings: text("chat_settings", { mode: "json" }).$type<
    Partial<ChatSettings> & { levels?: Record<number, Level> }
  >(),
  createdAt: createdAt(),
});

/** Use these to select a user, so that the password hash can't end up in a response. */
export const { passwordHash: _, ...publicUserColumns } = getTableColumns(users);

const userId = () => text("user_id").notNull().references(() => users.id, CASCADE);
const languageId = () => integer("language_id").notNull().references(() => languages.id, RESTRICT);

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 of the token in the user's cookie */
    id: text("id").primaryKey(),
    userId: userId(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: uuid(),
    userId: userId(),
    provider: text("provider").notNull(),
    apiKeyEncrypted: text("api_key_encrypted").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("api_keys_user_id_provider_key").on(t.userId, t.provider)],
);

/** Characters sent to a billed provider, per user and calendar month (UTC). */
export const apiUsage = sqliteTable(
  "api_usage",
  {
    id: uuid(),
    userId: userId(),
    provider: text("provider").notNull(),
    period: text("period").notNull(),
    characters: integer("characters").notNull().default(0),
  },
  (t) => [
    unique("api_usage_user_id_provider_period_key").on(t.userId, t.provider, t.period),
    index("api_usage_provider_period_idx").on(t.provider, t.period),
  ],
);

export const collections = sqliteTable("collections", {
  id: uuid(),
  userId: userId(),
  title: text("title").notNull(),
  sourceLanguageId: integer("source_language_id")
    .notNull()
    .references(() => languages.id, RESTRICT),
  targetLanguageId: integer("target_language_id")
    .notNull()
    .references(() => languages.id, RESTRICT),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const lessons = sqliteTable("lessons", {
  id: uuid(),
  collectionId: text("collection_id")
    .notNull()
    .references(() => collections.id, CASCADE),
  title: text("title").notNull(),
  textContent: text("text_content").notNull(),
  audioUrl: text("audio_url"),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const lessonProgress = sqliteTable(
  "lesson_progress",
  {
    id: uuid(),
    userId: userId(),
    lessonId: text("lesson_id")
      .notNull()
      .references(() => lessons.id, CASCADE),
    currentPage: integer("current_page").notNull().default(0),
    /** The first character in view, counted from the start of the lesson */
    position: integer("position"),
    openedAt: timestamp("opened_at").notNull().$defaultFn(now).$onUpdateFn(now),
  },
  (t) => [
    unique("lesson_progress_user_id_lesson_id_key").on(t.userId, t.lessonId),
    index("lesson_progress_user_id_opened_at_idx").on(t.userId, t.openedAt),
  ],
);

export const words = sqliteTable(
  "words",
  {
    id: uuid(),
    userId: userId(),
    languageId: languageId(),
    term: text("term").notNull(),
    translation: text("translation"),
    status: integer("status").notNull().default(0),
    notes: text("notes"),
    contextSentence: text("context_sentence"),
    contextSentenceTranslation: text("context_sentence_translation"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("words_user_id_language_id_term_key").on(t.userId, t.languageId, t.term)],
);

/**
 * Changes to words that a device sent, so that one which is sent again isn't
 * made again.
 */
export const appliedChanges = sqliteTable(
  "applied_changes",
  {
    userId: userId(),
    /** Chosen by the device */
    id: text("id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.id] })],
);

/** JSON has no dates, so they are strings */
export interface PreviousReview {
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  learningSteps: number;
  lastReview: string | null;
}

export const wordReviews = sqliteTable("word_reviews", {
  id: uuid(),
  wordId: text("word_id")
    .notNull()
    .unique("word_reviews_word_id_key")
    .references(() => words.id, CASCADE),
  due: timestamp("due").notNull().$defaultFn(now),
  stability: real("stability").notNull().default(0),
  difficulty: real("difficulty").notNull().default(0),
  elapsedDays: integer("elapsed_days").notNull().default(0),
  scheduledDays: integer("scheduled_days").notNull().default(0),
  reps: integer("reps").notNull().default(0),
  lapses: integer("lapses").notNull().default(0),
  state: integer("state").notNull().default(0),
  learningSteps: integer("learning_steps").notNull().default(0),
  lastReview: timestamp("last_review"),
  /** The columns above, before the last rating. For undoing it. */
  previous: text("previous", { mode: "json" }).$type<PreviousReview>(),
});

export const dictionaryUrls = sqliteTable("dictionary_urls", {
  id: uuid(),
  userId: userId(),
  languageId: languageId(),
  label: text("label").notNull(),
  urlTemplate: text("url_template").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: createdAt(),
});

export const translationCache = sqliteTable(
  "translation_cache",
  {
    id: uuid(),
    sourceLang: text("source_lang").notNull(),
    targetLang: text("target_lang").notNull(),
    term: text("term").notNull(),
    provider: text("provider").notNull(),
    translation: text("translation").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("translation_cache_source_lang_target_lang_term_provider_key").on(
      t.sourceLang,
      t.targetLang,
      t.term,
      t.provider,
    ),
  ],
);

/** Conversations with Claude */
export const chats = sqliteTable(
  "chats",
  {
    id: uuid(),
    userId: userId(),
    /** The languages that the user had when it started */
    languageId: languageId(),
    nativeLanguageId: integer("native_language_id")
      .notNull()
      .references(() => languages.id, RESTRICT),
    title: text("title").notNull(),
    kind: text("kind").$type<ChatKind>().notNull(),
    /** What a role-play is about */
    scenario: text("scenario"),
    lessonId: text("lesson_id").references(() => lessons.id, SET_NULL),
    settings: text("settings", { mode: "json" }).$type<ChatSettings>().notNull(),
    /** The words to practise. Chosen once, so that they stay the same. */
    words: text("words", { mode: "json" }).$type<PractiseWord[]>(),
    finishedAt: timestamp("finished_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("chats_user_id_updated_at_idx").on(t.userId, t.updatedAt)],
);

/** A message from the user, and Claude's reply */
export const chatTurns = sqliteTable(
  "chat_turns",
  {
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, CASCADE),
    /** Chosen by the browser, so that sending a message twice adds it once */
    id: text("id").notNull(),
    position: integer("position").notNull(),
    /** Empty when Claude starts the conversation */
    text: text("text").notNull(),
    /** The file name of a picture */
    image: text("image"),
    reply: text("reply").notNull().default(""),
    correction: text("correction", { mode: "json" }).$type<Correction>(),
    /** The reply in easier words */
    simpler: text("simpler"),
    state: text("state").$type<TurnState>().notNull(),
    error: text("error", { mode: "json" }).$type<ChatError>(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.id] }),
    unique("chat_turns_chat_id_position_key").on(t.chatId, t.position),
  ],
);

/** What Claude explained about a lesson, or about a message in a chat */
export const explanations = sqliteTable(
  "explanations",
  {
    /** Chosen by the browser, so that asking twice adds it once */
    id: text("id").primaryKey(),
    /** Either this, or the chat and the message */
    lessonId: text("lesson_id").references(() => lessons.id, CASCADE),
    chatId: text("chat_id").references(() => chats.id, CASCADE),
    turnId: text("turn_id"),
    /** Also when the lesson doesn't have this text anymore */
    selection: text("selection").notNull(),
    position: integer("position").notNull(),
    exchanges: text("exchanges", { mode: "json" }).$type<Explanation["exchanges"]>().notNull(),
    /** Kept for a while, to undo it */
    deletedAt: timestamp("deleted_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("explanations_lesson_id_idx").on(t.lessonId),
    index("explanations_chat_id_idx").on(t.chatId),
  ],
);
