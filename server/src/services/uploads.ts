import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Where uploaded and generated audio, and pictures in chats, are stored. Set UPLOADS_DIR to move it. */
const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(__dirname, "../../../uploads");

export const AUDIO_DIR = path.join(UPLOADS_DIR, "audio");

export function lessonAudioDir(userId: string, lessonId: string): string {
  return path.join(AUDIO_DIR, userId, lessonId);
}

/**
 * URL for a lesson's audio file. The version changes on every upload, so the
 * browser doesn't keep playing the file it replaced.
 */
export function lessonAudioUrl(
  userId: string,
  lessonId: string,
  filename: string,
): string {
  return `/api/audio/${userId}/${lessonId}/${filename}?v=${Date.now()}`;
}

/** Delete a lesson's audio files, except `keep` if given. */
export async function removeLessonAudio(
  userId: string,
  lessonId: string,
  keep?: string,
): Promise<void> {
  const dir = lessonAudioDir(userId, lessonId);
  if (!keep) {
    await fs.promises.rm(dir, { recursive: true, force: true });
    return;
  }
  for (const name of await fs.promises.readdir(dir)) {
    if (name !== keep) await fs.promises.rm(path.join(dir, name), { force: true });
  }
}

/** Pictures that users sent to Claude, in a folder per chat */
export const CHAT_PICTURES_DIR = path.join(UPLOADS_DIR, "chat");

export const chatPictureUrl = (chatId: string, filename: string): string =>
  `/api/chats/${chatId}/pictures/${filename}`;

export function saveChatPicture(chatId: string, filename: string, data: Buffer): void {
  const dir = path.join(CHAT_PICTURES_DIR, chatId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), data);
}

/** Null if it's gone */
export function readChatPicture(chatId: string, filename: string): Buffer | null {
  try {
    return fs.readFileSync(path.join(CHAT_PICTURES_DIR, chatId, filename));
  } catch {
    return null;
  }
}

export async function removeChatPictures(chatId: string): Promise<void> {
  await fs.promises.rm(path.join(CHAT_PICTURES_DIR, chatId), { recursive: true, force: true });
}
