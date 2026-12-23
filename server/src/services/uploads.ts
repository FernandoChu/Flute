import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Where uploaded and generated audio is stored. Set UPLOADS_DIR to move it. */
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
