/** Add the languages that Flute supports: `bun run db:seed` */
import { closeDatabase, db } from "../db.js";
import { languages } from "../schema.js";

const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "ru", name: "Russian" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "ar", name: "Arabic" },
  { code: "hi", name: "Hindi" },
  { code: "nl", name: "Dutch" },
  { code: "sv", name: "Swedish" },
  { code: "pl", name: "Polish" },
  { code: "tr", name: "Turkish" },
  { code: "vi", name: "Vietnamese" },
  { code: "th", name: "Thai" },
  { code: "cs", name: "Czech" },
  { code: "uk", name: "Ukrainian" },
];

for (const { code, name } of LANGUAGES) {
  db.insert(languages)
    .values({ code, name })
    .onConflictDoUpdate({ target: languages.code, set: { name } })
    .run();
}
console.log(`Seeded ${LANGUAGES.length} languages`);
closeDatabase();
