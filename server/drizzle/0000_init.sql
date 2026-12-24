CREATE TABLE IF NOT EXISTS `api_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`api_key_encrypted` text NOT NULL,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `api_keys_user_id_provider_key` ON `api_keys` (`user_id`,`provider`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `api_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`period` text NOT NULL,
	`characters` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `api_usage_provider_period_idx` ON `api_usage` (`provider`,`period`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `api_usage_user_id_provider_period_key` ON `api_usage` (`user_id`,`provider`,`period`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `collections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`source_language_id` integer NOT NULL,
	`target_language_id` integer NOT NULL,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`source_language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`target_language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `dictionary_urls` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language_id` integer NOT NULL,
	`label` text NOT NULL,
	`url_template` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `languages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `languages_code_key` ON `languages` (`code`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `lesson_progress` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`lesson_id` text NOT NULL,
	`current_page` integer DEFAULT 0 NOT NULL,
	`opened_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `lesson_progress_user_id_opened_at_idx` ON `lesson_progress` (`user_id`,`opened_at`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `lesson_progress_user_id_lesson_id_key` ON `lesson_progress` (`user_id`,`lesson_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`collection_id` text NOT NULL,
	`title` text NOT NULL,
	`text_content` text NOT NULL,
	`audio_url` text,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` datetime NOT NULL,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `translation_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`source_lang` text NOT NULL,
	`target_lang` text NOT NULL,
	`term` text NOT NULL,
	`provider` text NOT NULL,
	`translation` text NOT NULL,
	`created_at` datetime NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `translation_cache_source_lang_target_lang_term_provider_key` ON `translation_cache` (`source_lang`,`target_lang`,`term`,`provider`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text,
	`native_language_id` integer,
	`study_language_id` integer,
	`tts_model` text,
	`tts_voice` text,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`native_language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE set null,
	FOREIGN KEY (`study_language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `users_username_key` ON `users` (`username`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `word_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`word_id` text NOT NULL,
	`due` datetime NOT NULL,
	`stability` real DEFAULT 0 NOT NULL,
	`difficulty` real DEFAULT 0 NOT NULL,
	`elapsed_days` integer DEFAULT 0 NOT NULL,
	`scheduled_days` integer DEFAULT 0 NOT NULL,
	`reps` integer DEFAULT 0 NOT NULL,
	`lapses` integer DEFAULT 0 NOT NULL,
	`state` integer DEFAULT 0 NOT NULL,
	`learning_steps` integer DEFAULT 0 NOT NULL,
	`last_review` datetime,
	FOREIGN KEY (`word_id`) REFERENCES `words`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `word_reviews_word_id_key` ON `word_reviews` (`word_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `words` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language_id` integer NOT NULL,
	`term` text NOT NULL,
	`translation` text,
	`status` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`context_sentence` text,
	`context_sentence_translation` text,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `words_user_id_language_id_term_key` ON `words` (`user_id`,`language_id`,`term`);