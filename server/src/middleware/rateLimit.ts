import { Request, Response, NextFunction } from "express";

const windowMs = 60_000; // 1 minute
const maxRequests = 60;

interface BucketEntry {
  count: number;
  resetAt: number;
}

type Buckets = Map<string, BucketEntry>;

const translationBuckets: Buckets = new Map();
const ttsBuckets: Buckets = new Map();
const chatBuckets: Buckets = new Map();

// Clean up stale entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const buckets of [translationBuckets, ttsBuckets, chatBuckets]) {
    for (const [key, entry] of buckets) {
      if (now > entry.resetAt) buckets.delete(key);
    }
  }
}, 5 * 60_000);

/** Limits translation requests. */
export function rateLimit(req: Request, res: Response, next: NextFunction) {
  limitRequests(translationBuckets, req, res, next);
}

/** Limits text-to-speech requests, counted apart from translations. */
export function ttsRateLimit(req: Request, res: Response, next: NextFunction) {
  limitRequests(ttsBuckets, req, res, next);
}

/** Limits what is asked of Claude. */
export function chatRateLimit(req: Request, res: Response, next: NextFunction) {
  limitRequests(chatBuckets, req, res, next);
}

function limitRequests(
  buckets: Buckets,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const userId = req.user?.id ?? "anonymous";
  const now = Date.now();

  let entry = buckets.get(userId);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(userId, entry);
  }

  entry.count++;

  if (entry.count > maxRequests) {
    res.status(429).json({
      error: { message: "Too many requests. Please try again later." },
    });
    return;
  }

  next();
}
