<p align="center">
  <img src=".github/banner.svg" alt="Flute — A reading-first language app" width="100%" />
</p>

A reading-based language learning app inspired by Lute3, LingQ, and Readlang. Import text content, select words for instant translations and audio playback, track vocabulary progress, and review with spaced repetition (FSRS).

The name Flute is to pay respect to Lute3, which stands for (Learning Using Texts). I'll let you decide what the `F` in Flute stands for.

## Installation

The recommended installation method is to run it using [docker](https://docs.docker.com/engine/install/). 
- Download this repository.
- Rename `.env.example` into `.env`, change the `ENCRYPTION_KEY` if wanted.
- `cd` into the folder, install and run with `docker compose build --no-cache && docker compose up -d`.
- Create your account with `docker compose exec app bun run user <username>`. The same command changes the password of an existing account. Then log in at http://localhost:3001.
- To read offline on a phone or tablet, serve Flute from an `https` address and add it to the home screen. Your books are then kept on the device, and what you do offline is sent later. Settings → Offline shows what is saved.
- Create an account in DeepL and get an [api key](https://www.deepl.com/en/your-account/keys). Put it in the settings in Flute.
- Create an account in Google Console, and then make a project. Get an [api key](https://console.cloud.google.com/apis/credentials) for `Cloud Text-to-Speech API`. Put it in the settings in Flute, and choose your preferred model and voice. I suggest the Chirp HD model for accuracy/price (roughly 15-20 hours of audio in the free tier).
  - WARNING: Unlike DeepL, Google Cloud can consume more tokens beyond the ones in the free tier and will charge you for this. Also, not all models have a free tier.
  - Flute stops at 450,000 translated and 900,000 spoken characters per provider each month. To change this, set the `MONTHLY_*` variables in `.env` (see `.env.example`). Also set quotas in Google Cloud, since these limits only cover requests made through Flute.

To update just run:
```
git pull
docker compose build --no-cache
docker compose up -d
```

The bottom of the settings shows which version your device has, and whether the server has another one.

To pause run `docker compose stop`, to re-start `docker compose up -d`.

### Backups

The database, `flute.db`, and the audio are all in the `data` volume. Stop Flute before copying it:
```
docker compose stop
docker compose cp app:/data ./flute-backup
docker compose start
```
Keep a copy of the `ENCRYPTION_KEY` in `.env` too: without it, the saved API keys can't be read.

### Hosting it on the internet

Put Flute behind a reverse proxy with HTTPS, such as Caddy, so that passwords aren't sent in plain text. If the proxy runs on the same machine, change the port in `docker-compose.yml` to `127.0.0.1:3001:3001`, so that Flute can only be reached through it.

### NixOS

The flake has a package and a NixOS module. Add it to your inputs:
```nix
inputs.flute = {
  url = "github:FernandoChu/Flute";
  inputs.nixpkgs.follows = "nixpkgs";
};
```
Then import the module in your configuration:
```nix
imports = [ inputs.flute.nixosModules.default ];

services.flute = {
  enable = true;
  # A file with the output of `openssl rand -hex 32`, for example from sops-nix
  encryptionKeyFile = config.sops.secrets.flute.path;
};

services.caddy.virtualHosts."flute.example.com".extraConfig = ''
  reverse_proxy localhost:3001
'';
```
Create your account with `sudo flute-user <username>`. The database and audio are in `/var/lib/flute`; stop the service before copying them. The other options are described in `nix/module.nix`.

### Chatting with Claude

You can practise in a chat with Claude: about what you read, with the words you are learning, or in a role-play. Words in the answers can be selected as in a book, and your mistakes are corrected. While reading or chatting, Claude can explain what you select (press E), and you can ask more about it there. That is saved with the chapter or chat. It's paid with your own Claude plan (Pro or Max) instead of an API key. Everyone who uses Flute needs their own. Chatting stops at the plan's limit, and doesn't use paid extra usage.

On NixOS:

1. Turn it on:
   ```nix
   services.flute.chat.enable = true;

   # Claude Code isn't free software
   nixpkgs.config.allowUnfreePredicate = pkg: lib.getName pkg == "claude-code";
   ```
2. Run `claude setup-token` on any computer with Claude Code, and save the token that it prints in Flute, in Settings → Chat. It's valid for a year.

Without NixOS, install [Claude Code](https://code.claude.com) and see `.env.example`. The Docker image doesn't have it, so chatting is off there.

What you write, your pictures, and the chapter you talk about are sent to Anthropic. With "Practise my words" on, so are the words you're learning.

### On your phone

Open Flute in the browser of your phone and choose "Add to Home screen" (Chrome: in the menu; Safari: under Share). It then opens full screen, like an app. On Android this needs HTTPS.

With HTTPS you can also read without a connection. Your books and words are kept on the phone, and what you change is sent when Flute can be reached again. Translating new words, chatting and explanations still need a connection. Settings → Offline shows what is saved.

- Tap a word to translate it. The bar at the bottom sets its status, reads it out and translates its sentence.
- Hold a word and drag to translate a phrase. Hold a word without dragging to open its details.

### Updating from a version with Postgres

Flute used to have a Postgres database and no passwords. After `git pull`, and before starting the new version:
```
docker compose cp app:/app/uploads ./old-uploads      # keeps your audio
docker compose build --no-cache
docker compose --profile import run --rm import       # copies the database
docker compose --profile import stop db
docker compose up -d --remove-orphans
docker compose cp ./old-uploads/. app:/data/uploads
docker compose exec app bun run user <username>    # sets your password
```
The import only reads the old database, which stays in the `pgdata` volume until you delete it.

## Suggested usage flow

1. Get an `epub` version of the book you want to read in the language you want to learn. 
   - You can use the [translate-book](https://github.com/FernandoChu/translate-book) skill to translate a source epub to your target language, further specifying difficulty level.
   - The TOC of the epub splits the import into chapters, so ensure it is correct.
2. Import the epub in the app (Library > New collection > Import file).
3. Read, and select words/sentences to translate them if needed.
4. Mark the status of the word by hovering over it and pressing numbers 1-5 (or by right clicking). Mark the words with a 1 that you wish to review later.
5. Go to the review section, and practice the flashcards, filter by status (e.g. by `1`).
