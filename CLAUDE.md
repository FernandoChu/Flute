# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Flute is a LingQ-style language learning app for reading-based study. Users import text content, click words for translations, track vocabulary status, and review via spaced repetition (FSRS). Multi-user with password logins. Users supply their own translation API keys (Google Translate, DeepL).

## Commands

```bash
# Development (from repo root)
bun install
bun run dev              # Start both server (3001) and client (5173) concurrently
bun run dev:server       # Server only
bun run dev:client       # Client only

# Checks
bun run test             # Run tests in shared + server workspaces
bun run typecheck        # Type-check the server
bun run build            # Type-check and build the client (tsc + vite build)

# Database
bun run db:migrate       # Create or update the database and Prisma client
bun run db:seed          # Seed 20 languages
bun run db:studio        # Visual DB editor

# Accounts
bun run user <username>  # Create a user, or change their password
```

## Architecture

**Monorepo** with Bun workspaces: `shared`, `server`, `client`. Bun is the runtime, package manager and test runner (`bun:test`). It runs TypeScript directly, so only the client is built.

### shared/
Types (`WordStatus` enum, entity interfaces), constants (providers, file types), and `tokenizer.ts` (tokenization, word normalization, sentence extraction). Used by both server and client.

### server/
Express 4 + Prisma ORM + SQLite. Routes in `src/routes/`, services in `src/services/`.

- **Auth**: Password logins. The browser gets a session token in an `httpOnly` cookie; the `Session` table stores its hash. `requireAuth` middleware sets `req.user`. There is no sign-up: accounts are created with `bun run user`
- **Database access**: `src/db.ts`, through our own Prisma adapter for `bun:sqlite` in `src/bun-sqlite-adapter.ts`. All queries share one SQLite connection, and wait while a transaction is open. Inside `prisma.$transaction(async (tx) => …)` only use `tx`, or it hangs. `skipDuplicates` and `mode: "insensitive"` don't exist for SQLite
- **Translation**: Provider pattern (`src/services/translation/`) — factory returns Google or DeepL provider based on user's stored API key. Keys encrypted with AES-256-GCM via `encryption.ts`
- **Usage limits**: every billed provider call goes through `withUsageLimit()` (`src/services/usage/`), which counts characters per user, provider and month in `ApiUsage`
- **SRS**: `ts-fsrs` library wrapped in `srs.service.ts` — handles card scheduling, rating (Again/Hard/Good/Easy), interval formatting
- **File parsing**: `file-parser.ts` handles .txt, .epub (chapters→lessons), .srt
- **Authorization**: `assertOwnership(userId, resource, resourceId)` checks collection/lesson ownership

### client/
React 19 + Vite 6 + Wouter (routing) + TanStack Query + Tailwind CSS 4.

- **Word state**: `useWordStatuses` hook uses `useSyncExternalStore` with an external store to avoid O(n) re-renders — each `WordToken` subscribes only to its own term
- **Auth state**: `useAuth` hook; `lib/current-user.ts` keeps the username in localStorage to choose which pages to show, synced across tabs
- **API layer**: `lib/api.ts` — `apiFetch()` wrapper; a 401 response logs the user out
- **Dev proxy**: Vite proxies `/api` requests to `http://localhost:3001`

### Key data flow (Reader)
1. Lesson text tokenized via shared `tokenizer.ts`
2. Each token rendered as `WordToken` (memo'd, subscribes to its term in external store)
3. Word click → popup with status/translation/notes; changes go to the API, then the returned word updates the local store
4. Phrase selection → sentence translation via translation provider

## Database

SQLite with Prisma. Schema at `server/prisma/schema.prisma`. Key models: User, Session, Language, Collection, Lesson, Word, WordReview, ApiKey, TranslationCache.

Word status values: New=0, Learning1=1, Learning2=2, Learning3=3, Learning4=4, Known=5, Ignored=6.

## Environment

Requires `.env` in `server/` with:
- `DATABASE_FILE` — optional, the SQLite file (default `data/flute.db`)
- `ENCRYPTION_KEY` — for API key encryption
- `PORT` — server port (default 3001)
- `UPLOADS_DIR` — optional, where lesson audio is stored (default `uploads/`)
- `MONTHLY_{TRANSLATION,TTS}_CHARS_{PER_USER,TOTAL}` — optional monthly character limits (see `.env.example`)
