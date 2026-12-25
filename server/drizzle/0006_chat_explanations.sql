PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_explanations` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text,
	`chat_id` text,
	`turn_id` text,
	`selection` text NOT NULL,
	`position` integer NOT NULL,
	`exchanges` text NOT NULL,
	`deleted_at` datetime,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_explanations`("id", "lesson_id", "selection", "position", "exchanges", "deleted_at", "created_at") SELECT "id", "lesson_id", "selection", "position", "exchanges", "deleted_at", "created_at" FROM `explanations`;--> statement-breakpoint
DROP TABLE `explanations`;--> statement-breakpoint
ALTER TABLE `__new_explanations` RENAME TO `explanations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `explanations_lesson_id_idx` ON `explanations` (`lesson_id`);--> statement-breakpoint
CREATE INDEX `explanations_chat_id_idx` ON `explanations` (`chat_id`);