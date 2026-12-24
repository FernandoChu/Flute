CREATE TABLE `applied_changes` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` datetime NOT NULL,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE cascade
);
