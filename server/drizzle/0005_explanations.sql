CREATE TABLE `explanations` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`selection` text NOT NULL,
	`position` integer NOT NULL,
	`exchanges` text NOT NULL,
	`deleted_at` datetime,
	`created_at` datetime NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `explanations_lesson_id_idx` ON `explanations` (`lesson_id`);