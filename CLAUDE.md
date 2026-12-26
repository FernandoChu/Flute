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
bun run db:seed          # Create the database if needed, and seed 20 languages
bun run db:generate      # Write a migration after changing src/schema.ts

# Accounts
bun run user <username>  # Create a user, or change their password
```

## Architecture

**Names**: what the app calls a chapter is a `lesson` in the code, the API and the database. Texts that the user sees say "chapter".

**Monorepo** with Bun workspaces: `shared`, `server`, `client`. Bun is the runtime, package manager and test runner (`bun:test`). It runs TypeScript directly, so only the client is built.

### shared/
Types (`WordStatus` enum, entity interfaces), constants (providers, file types), `tokenizer.ts` (tokenization, word normalization, sentence extraction) and `chat.ts` (chats, their settings and events) and `changes.ts` (changes made while reading, and `previewChange()`, which has to do the same as the server). Used by both server and client.

### server/
Express 4 + Drizzle ORM + SQLite (`bun:sqlite`). Routes in `src/routes/`, services in `src/services/`.

- **Auth**: Password logins. The browser gets a session token in an `httpOnly` cookie; the `Session` table stores its hash. `requireAuth` middleware sets `req.user`. There is no sign-up: accounts are created with `bun run user`
- **Database access**: `src/db.ts` and `src/schema.ts`. Queries are synchronous: end them with `.all()`, `.get()` or `.run()`, or they do nothing. Group changes, or a check and the change that depends on it, in `transaction(() => …)`; it can't be async. Select users with `publicUserColumns`, which leaves out the password hash. Use `isOneOf()` for lists of any length
- **Migrations**: in `server/drizzle/`, applied when the database is opened. The first one uses `IF NOT EXISTS`, because older databases were made by Prisma
- **Translation**: Provider pattern (`src/services/translation/`) — factory returns Google or DeepL provider based on user's stored API key. Keys encrypted with AES-256-GCM via `encryption.ts`
- **Usage limits**: every billed provider call goes through `withUsageLimit()` (`src/services/usage/`), which counts characters per user, provider and month in `ApiUsage`
- **SRS**: `ts-fsrs` library wrapped in `srs.service.ts` — handles card scheduling, rating (Again/Hard/Good/Easy), interval formatting. `review.service.ts` saves ratings, with the schedule from before the last one in `previous`, to undo it
- **File parsing**: `file-parser.ts` handles .txt, .epub (a lesson for each entry in the table of contents, which can cover several files or start in the middle of one), .srt
- **Changes made while reading**: `change.service.ts` applies them (`POST /api/offline/changes`). They can be old, or sent twice: `applied_changes` has their ids, and the latest change to each field of a word wins. A change that isn't possible is left out, never an error, or the device would send it forever. `offline.service.ts` gives the device its copy
- **Chat**: `src/services/chat/`, for users who saved a token of their own Claude plan (`login.ts`; it's in `api_keys`, as `claude`). `claude.provider.ts` runs Claude Code through the Agent SDK (`CLAUDE_PATH`; its own copy of Claude Code is removed when packaging) and is the only file that knows about it; tests replace it with `setProvider()` and never call Claude. `config.ts` chooses what its process can see: never pass on `ANTHROPIC_*` or Flute's secrets. `turns.ts` gives answers: one at a time for all users, to limit memory, sent as a JSON object per line. They go on when the browser is gone; sending the same turn id again joins them. `prompts.ts` has everything that Claude is told
- **Serving the client**: `client-files.ts`. Its ETags come from the contents: with Express's own, browsers keep old versions, because Nix gives all files the same date
- **Authorization**: `assertOwnership(userId, resource, resourceId)` checks collection/lesson ownership

### client/
React 19 + Vite 6 + Wouter (routing) + TanStack Query + Tailwind CSS 4.

- **Word state**: `useWordStatuses` hook uses `useSyncExternalStore` with an external store to avoid O(n) re-renders — each `WordToken` subscribes only to its own term
- **Offline reading**: `lib/offline/`. Changes to words and to the place in a lesson are only made with `makeChange()`, online too: it keeps them in IndexedDB until the server has them. `updateCopy()` keeps the lessons and words there up to date, and `fetchOrCopy()` reads from it when Flute can't be reached. Pages that work offline have to use that instead of `apiFetch()`. `service-worker.js` keeps Flute's own files; only the built client has it, and browsers need https for it (or localhost)
- **Version**: `vite.config.ts` puts the commit in `index.html` (what the device has) and in `version.json` (what the server has, so the service worker must not keep it). `Version` compares them in the settings
- **Themes**: each needs its colors in `index.css`, `color-scheme: only …` there, or browsers that darken websites change them, and a manifest, which colors Android's bottom bar
- **Auth state**: `useAuth` hook; `lib/current-user.ts` keeps the username in localStorage to choose which pages to show, synced across tabs
- **Touch**: `lib/touch.ts` tells whether the last press was a finger. Then `useTextSelection` selects phrases by holding and dragging, `SelectionBubble` shows what the finger covers, and `SelectionBar` replaces the keyboard shortcuts
- **Phones**: below Tailwind's `sm`, `TabBar` replaces the navigation at the top, and `ReadingControls` replaces those tabs in the reader. Anything fixed to the bottom has to stay above `--bottom-bar`. Inline styles can't have breakpoints, so use classes for layout. Classes in `index.css` override Tailwind's
- **Status bar**: `useHiddenStatusBar` hides the one of Android, or also the one at the bottom, with full screen mode, on all pages. Pages can be drawn behind that bar: anything that sticks to the top has to stay below `env(safe-area-inset-top)`
- **Reading position**: `useReadingPosition` saves which word is at the top of the view, as a character offset in the lesson, so it holds for any font, screen and page size
- **Reading appearance**: `ReadingAppearance` has the settings that all lessons share (`useReaderSettings`), for the reader, chats (`inChat`) and the settings page. What concerns one lesson goes in the menu next to its title
- **Fonts**: from `@fontsource-variable` packages, imported in `main.tsx`, so that nothing is loaded from other servers
- **Selecting words**: `useInteractiveText` (`components/reader/InteractiveText.tsx`) has all of it, for the reader and chats. Each answer in a chat is a `data-text-block`, which selections can't leave, and its tokens have positions that no other text on the page has
- **Explanations**: `useExplanations` has what Claude explained about a lesson or a chat, and the questions after that, for `ExplanationsPanel`. The server saves them (`explanations.service.ts`), with the lesson, or with the chat and the message; `lib/place.ts` finds and shows the text they are about; deleted ones are kept for a day, to undo it. On wide screens the panel is `docked`: the page has to leave `--docked-panel` free on the right
- **Chat**: `useChat` has the open conversation, and follows answers while they are written. `useChatStatus` tells whether this account can chat; hide everything about it otherwise
- **Waiting for the server**: whatever the user presses has to show that right away, there or with `BusyBar`, the line at the top. That appears by itself for mutations and for what is loaded for the first time. Put other requests in `whileBusy()`
- **API layer**: `lib/api.ts` — `apiFetch()` wrapper; a 401 response logs the user out
- **Dev proxy**: Vite proxies `/api` requests to `http://localhost:3001`

### Key data flow (Reader)
1. Lesson text tokenized via shared `tokenizer.ts`
2. Each token rendered as `WordToken` (memo'd, subscribes to its term in external store)
3. Word click → popup with status/translation/notes; changes show right away, and the word that the server returns replaces them
4. Phrase selection → sentence translation via translation provider

### Packaging
- **Docker**: `Dockerfile`, `docker-compose.yml`
- **Nix**: `flake.nix`, with the package, NixOS module and a virtual machine test in `nix/`. New files must be added to git before Nix can see them. When `bun.lock` changes, update the two hashes in `nix/package.nix` (see the comment there), then run `nix flake check`

## Database

SQLite with Drizzle. Schema at `server/src/schema.ts`. Key tables: users, sessions, languages, collections, lessons, words, word_reviews, applied_changes, chats, chat_turns, explanations, api_keys, translation_cache. Dates are stored as text, always through the `timestamp` column type.

Word status values: New=0, Learning1=1, Learning2=2, Learning3=3, Learning4=4, Known=5, Ignored=6.

## Environment

Requires `.env` in `server/` with:
- `DATABASE_FILE` — optional, the SQLite file (default `data/flute.db`)
- `ENCRYPTION_KEY`, or `ENCRYPTION_KEY_FILE` — for API key encryption
- `PORT` — server port (default 3001)
- `HOST` — optional, only accept connections to this address
- `UPLOADS_DIR` — optional, where lesson audio is stored (default `uploads/`)
- `CLAUDE_PATH`, `CHAT_DIR` — optional, for chatting with Claude (see `.env.example`). Without a saved token, `bun run dev` uses the login of Claude Code on this computer
- `MONTHLY_{TRANSLATION,TTS}_CHARS_{PER_USER,TOTAL}` — optional monthly character limits (see `.env.example`)
