import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { WordStatus } from "shared";
import { cardToDb, getEmptyCard } from "./srs.service.js";

export async function getUserWords(userId: string, languageId: number) {
  return prisma.word.findMany({
    where: { userId, languageId },
    include: { review: true },
  });
}

export async function createWord(data: {
  userId: string;
  languageId: number;
  term: string;
  translation?: string | null;
  status?: number;
  notes?: string | null;
  contextSentence?: string | null;
  contextSentenceTranslation?: string | null;
}) {
  const word = await prisma.word.upsert({
    where: {
      userId_languageId_term: {
        userId: data.userId,
        languageId: data.languageId,
        term: data.term,
      },
    },
    update: {
      ...(data.translation !== undefined && { translation: data.translation }),
      ...(data.status !== undefined && { status: data.status }),
      ...(data.notes !== undefined && { notes: data.notes }),
      ...(data.contextSentence !== undefined && { contextSentence: data.contextSentence }),
      ...(data.contextSentenceTranslation !== undefined && {
        contextSentenceTranslation: data.contextSentenceTranslation,
      }),
    },
    create: {
      userId: data.userId,
      languageId: data.languageId,
      term: data.term,
      translation: data.translation ?? null,
      status: data.status ?? 0,
      notes: data.notes ?? null,
      contextSentence: data.contextSentence ?? null,
      contextSentenceTranslation: data.contextSentenceTranslation ?? null,
    },
    // No `include` here: with one, Prisma doesn't use the database's own
    // upsert, and saving a word twice at once can fail
  });

  // Auto-create review when status transitions to Learning (1+)
  if (isLearning(word.status)) await createReviews([word.id]);

  return prisma.word.findUniqueOrThrow({
    where: { id: word.id },
    include: { review: true },
  });
}

export async function updateWord(
  wordId: string,
  data: {
    translation?: string | null;
    status?: number;
    notes?: string | null;
    contextSentence?: string | null;
    contextSentenceTranslation?: string | null;
  },
) {
  const word = await prisma.word.update({
    where: { id: wordId },
    data: {
      ...(data.translation !== undefined && { translation: data.translation }),
      ...(data.status !== undefined && { status: data.status }),
      ...(data.notes !== undefined && { notes: data.notes }),
      ...(data.contextSentence !== undefined && { contextSentence: data.contextSentence }),
      ...(data.contextSentenceTranslation !== undefined && {
        contextSentenceTranslation: data.contextSentenceTranslation,
      }),
    },
    include: { review: true },
  });

  // Auto-create review when status transitions to Learning (1+)
  if (isLearning(word.status) && !word.review) await createReviews([word.id]);

  return word;
}

export async function batchUpdateStatus(
  userId: string,
  wordIds: string[],
  status: number,
) {
  const { count } = await prisma.word.updateMany({
    where: { id: { in: wordIds }, userId },
    data: { status },
  });

  // Auto-create reviews for words transitioning to Learning
  if (isLearning(status)) {
    const wordsWithoutReview = await prisma.word.findMany({
      where: { id: { in: wordIds }, userId, review: null },
      select: { id: true },
    });
    await createReviews(wordsWithoutReview.map((w) => w.id));
  }

  return { updated: count };
}

/**
 * Mark words as Known when the reader finishes a page. Only words that are
 * New or not saved yet change; any other status is the user's own choice.
 */
export async function markNewWordsKnown(
  userId: string,
  languageId: number,
  words: { term: string; contextSentence?: string }[],
) {
  const now = new Date();
  const rows = words.map((w) => ({
    id: randomUUID(),
    term: w.term,
    sentence: w.contextSentence ?? null,
  }));
  await prisma.$executeRaw`
    INSERT INTO words (id, user_id, language_id, term, status, context_sentence, created_at, updated_at)
    SELECT value ->> 'id', ${userId}, ${languageId}, value ->> 'term',
           ${WordStatus.Known}, value ->> 'sentence', ${now}, ${now}
    FROM json_each(${JSON.stringify(rows)})
    WHERE true
    ON CONFLICT (user_id, language_id, term)
    DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
    WHERE status = ${WordStatus.New}`;

  return prisma.word.findMany({
    where: { userId, languageId, term: { in: words.map((w) => w.term) } },
  });
}

function isLearning(status: number): boolean {
  return status >= WordStatus.Learning1 && status <= WordStatus.Learning4;
}

/** Create review cards. Words that already have one keep it. */
async function createReviews(wordIds: string[]) {
  const card = cardToDb(getEmptyCard());
  await prisma.$transaction(
    wordIds.map((wordId) =>
      prisma.wordReview.upsert({
        where: { wordId },
        update: {},
        create: { wordId, ...card },
      }),
    ),
  );
}
