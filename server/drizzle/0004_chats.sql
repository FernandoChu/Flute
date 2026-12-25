CREATE TABLE `chat_turns` (
	`chat_id` text NOT NULL,
	`id` text NOT NULL,
	`position` integer NOT NULL,
	`text` text NOT NULL,
	`image` text,
	`reply` text DEFAULT '' NOT NULL,
	`correction` text,
	`simpler` text,
	`state` text NOT NULL,
	`error` text,
	`created_at` datetime NOT NULL,
	PRIMARY KEY(`chat_id`, `id`),
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chat_turns_chat_id_position_key` ON `chat_turns` (`chat_id`,`position`);--> statement-breakpoint
CREATE TABLE `chats` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`language_id` integer NOT NULL,
	`native_language_id` integer NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`scenario` text,
	`lesson_id` text,
	`settings` text NOT NULL,
	`words` text,
	`finished_at` datetime,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`native_language_id`) REFERENCES `languages`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE cascade ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `chats_user_id_updated_at_idx` ON `chats` (`user_id`,`updated_at`);--> statement-breakpoint
ALTER TABLE `users` ADD `chat_settings` text;