import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { PrismaClient } from "../prisma/generated/prisma/client/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/auth.js";
import collectionRoutes from "./routes/collections.js";
import lessonRoutes from "./routes/lessons.js";
import languageRoutes from "./routes/languages.js";
import wordRoutes from "./routes/words.js";
import settingsRoutes from "./routes/settings.js";
import translateRoutes from "./routes/translate.js";
import vocabularyRoutes from "./routes/vocabulary.js";
import reviewRoutes from "./routes/reviews.js";
import audioRoutes from "./routes/audio.js";
import ttsRoutes from "./routes/tts.js";
import progressRoutes from "./routes/progress.js";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });

const app = express();
const PORT = process.env.PORT || 3001;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(morgan("dev"));
// Lessons are sent as JSON and can be long.
app.use(express.json({ limit: "10mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/languages", languageRoutes);
app.use("/api/words", wordRoutes);
app.use("/api/collections", collectionRoutes);
app.use("/api", audioRoutes);
app.use("/api", lessonRoutes);
app.use("/api", progressRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/translate", translateRoutes);
app.use("/api/vocabulary", vocabularyRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/tts", ttsRoutes);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: { message: "Not found" } });
});

// Serve client build in production
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, "../../client/dist");
app.use(express.static(clientDist));
app.get("*", (_req, res, _next) => {
  res.sendFile(path.join(clientDist, "index.html"));
});

// Global error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
