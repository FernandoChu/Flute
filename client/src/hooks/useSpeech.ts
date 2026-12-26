import { useCallback, useEffect, useRef } from "react";
import { apiRequest } from "../lib/api";
import { whileBusy } from "../lib/busy";

/**
 * Returns a function that plays the pronunciation of a text. Starting another
 * one, or leaving the page, stops it.
 */
export function useSpeech(
  langCode: string | undefined,
  onError: (err: unknown) => void,
) {
  const cacheRef = useRef(new Map<string, string>());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const requestRef = useRef(0);

  // Stop playback and free the audio when leaving
  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      requestRef.current++;
      audioRef.current?.pause();
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);

  return useCallback(
    async (text: string | null | undefined) => {
      if (!text || !langCode) return;

      const request = ++requestRef.current;
      audioRef.current?.pause();
      audioRef.current = null;

      const cacheKey = `${langCode}|${text}`;
      try {
        let blobUrl = cacheRef.current.get(cacheKey);
        if (!blobUrl) {
          const blob = await whileBusy(
            apiRequest("/tts/speak", {
              method: "POST",
              body: JSON.stringify({ text, lang: langCode }),
            }).then((res) => res.blob()),
          );
          // Something else was played, or the page was closed
          if (request !== requestRef.current) return;
          blobUrl = URL.createObjectURL(blob);
          cacheRef.current.set(cacheKey, blobUrl);
        }

        const audio = new Audio(blobUrl);
        audioRef.current = audio;
        await audio.play();
      } catch (err) {
        // Pausing before playback starts rejects play() with an AbortError
        if (request === requestRef.current) onError(err);
      }
    },
    [langCode, onError],
  );
}
