import { Router, Request, Response, NextFunction } from "express";
import { requireAuth } from "../middleware/auth.js";
import { and, asc, eq } from "drizzle-orm";
import { db, transaction } from "../db.js";
import { apiKeys, dictionaryUrls, users } from "../schema.js";
import { encrypt } from "../services/encryption.js";
import { getProvider } from "../services/translation/factory.js";
import { getTtsProvider } from "../services/tts/factory.js";
import { getUsageSummary } from "../services/usage/usage.service.js";
import { TRANSLATION_PROVIDERS, TTS_PROVIDERS } from "shared";

const router = Router();
router.use(requireAuth);

/** What the browser may know about a saved API key: never the key itself. */
const publicKeyColumns = {
  id: apiKeys.id,
  provider: apiKeys.provider,
  createdAt: apiKeys.createdAt,
};

function findDictionaries(userId: string) {
  return db
    .select()
    .from(dictionaryUrls)
    .where(eq(dictionaryUrls.userId, userId))
    .orderBy(asc(dictionaryUrls.languageId), asc(dictionaryUrls.position))
    .all();
}

// GET /api/settings/api-keys — list which providers the user has keys for
router.get(
  "/api-keys",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const keys = db
        .select(publicKeyColumns)
        .from(apiKeys)
        .where(eq(apiKeys.userId, req.user.id))
        .all();

      const data = keys.map((k) => ({
        id: k.id,
        provider: k.provider,
        hasKey: true,
        createdAt: k.createdAt,
      }));

      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/settings/api-keys — save or update an API key
router.post(
  "/api-keys",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { provider, apiKey } = req.body;

      if (!provider || !apiKey) {
        res.status(400).json({
          error: { message: "provider and apiKey are required" },
        });
        return;
      }

      const ALL_PROVIDERS = [...TRANSLATION_PROVIDERS, ...TTS_PROVIDERS];
      if (!ALL_PROVIDERS.includes(provider)) {
        res.status(400).json({
          error: { message: `Invalid provider. Must be one of: ${ALL_PROVIDERS.join(", ")}` },
        });
        return;
      }

      const apiKeyEncrypted = encrypt(String(apiKey).trim());

      const key = db
        .insert(apiKeys)
        .values({ userId: req.user.id, provider, apiKeyEncrypted })
        .onConflictDoUpdate({
          target: [apiKeys.userId, apiKeys.provider],
          set: { apiKeyEncrypted },
        })
        .returning(publicKeyColumns)
        .get();

      res.status(201).json({
        data: { id: key.id, provider: key.provider, hasKey: true, createdAt: key.createdAt },
      });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/settings/api-keys/:provider
router.delete(
  "/api-keys/:provider",
  async (req: Request<{ provider: string }>, res: Response, next: NextFunction) => {
    try {
      const { provider } = req.params;

      db.delete(apiKeys)
        .where(and(eq(apiKeys.userId, req.user.id), eq(apiKeys.provider, provider)))
        .run();

      res.json({ data: { success: true } });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/settings/api-keys/test — validate that a key works
router.post(
  "/api-keys/test",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { provider } = req.body;
      const apiKey = String(req.body.apiKey ?? "").trim();

      if (!provider || !apiKey) {
        res.status(400).json({
          error: { message: "provider and apiKey are required" },
        });
        return;
      }

      if ((TTS_PROVIDERS as readonly string[]).includes(provider)) {
        const ttsProvider = getTtsProvider(provider, apiKey);
        await ttsProvider.synthesize("hello", "en-US");
      } else {
        const translationProvider = getProvider(provider, apiKey);
        await translationProvider.translateWord("hello", "en", "es");
      }

      res.json({ data: { valid: true } });
    } catch (err: any) {
      res.json({
        data: {
          valid: false,
          error: err.response?.data?.error?.message || err.message || "Key validation failed",
        },
      });
    }
  },
);

// GET /api/settings/usage — characters sent to each provider this month
router.get(
  "/usage",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: getUsageSummary(req.user.id) });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/settings/languages — get user's language preferences
router.get(
  "/languages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({
        data: {
          nativeLanguageId: req.user.nativeLanguageId,
          studyLanguageId: req.user.studyLanguageId,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/settings/languages — update user's language preferences
router.put(
  "/languages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { nativeLanguageId, studyLanguageId } = req.body;

      const saved = db
        .update(users)
        .set({
          nativeLanguageId: nativeLanguageId ?? null,
          studyLanguageId: studyLanguageId ?? null,
        })
        .where(eq(users.id, req.user.id))
        .returning({
          nativeLanguageId: users.nativeLanguageId,
          studyLanguageId: users.studyLanguageId,
        })
        .get();

      res.json({ data: saved });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/settings/dictionaries — list all dictionary URLs for the user
router.get(
  "/dictionaries",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: findDictionaries(req.user.id) });
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/settings/dictionaries — replace all dictionary URLs for the user
router.put(
  "/dictionaries",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { entries } = req.body as {
        entries: { languageId: number; label: string; urlTemplate: string }[];
      };

      if (!Array.isArray(entries)) {
        res.status(400).json({ error: { message: "entries array is required" } });
        return;
      }
      if (!entries.every((e) => e?.languageId && e.label?.trim() && e.urlTemplate?.trim())) {
        res.status(400).json({
          error: { message: "Each dictionary needs a language, label and URL" },
        });
        return;
      }

      transaction(() => {
        db.delete(dictionaryUrls).where(eq(dictionaryUrls.userId, req.user.id)).run();
        entries.forEach((e, i) => {
          db.insert(dictionaryUrls)
            .values({
              userId: req.user.id,
              languageId: e.languageId,
              label: e.label.trim(),
              urlTemplate: e.urlTemplate.trim(),
              position: i,
            })
            .run();
        });
      });

      res.json({ data: findDictionaries(req.user.id) });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
