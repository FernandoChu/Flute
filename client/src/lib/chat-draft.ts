import { useCallback, useState } from "react";

/** A picture, made smaller, as a `data:` address */
export interface Message {
  text: string;
  picture?: string;
}

/** The message that a new chat starts with, on its way to the chat's page */
const firstMessages = new Map<string, Message>();
export const setFirstMessage = (chatId: string, message: Message) =>
  firstMessages.set(chatId, message);
export function takeFirstMessage(chatId: string): Message | undefined {
  const message = firstMessages.get(chatId);
  firstMessages.delete(chatId);
  return message;
}

/** Keeps what was typed when the page is left or reloaded */
export function useDraft(name: string): [string, (text: string) => void] {
  const key = `chatDraft:${name}`;
  const [text, setText] = useState(() => sessionStorage.getItem(key) ?? "");
  const update = useCallback(
    (next: string) => {
      setText(next);
      if (next) sessionStorage.setItem(key, next);
      else sessionStorage.removeItem(key);
    },
    [key],
  );
  return [text, update];
}

/** `crypto.randomUUID` only exists on secure addresses */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

/** Pixels on the longest side. Enough for Claude to read a sign or menu. */
const MAX_SIZE = 1280;

/** Make a picture smaller, which also removes where and when it was taken */
export async function shrinkPicture(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("This picture can't be opened.");
  });
  const scale = Math.min(1, MAX_SIZE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
