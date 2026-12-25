import { eq } from "drizzle-orm";
import { db } from "../db.js";
import { collections, lessons } from "../schema.js";

type Resource = "collection" | "lesson";

/** Throws unless the collection or lesson exists and belongs to the user. */
export function assertOwnership(
  userId: string,
  resource: Resource,
  resourceId: string,
): void {
  switch (resource) {
    case "collection": {
      const owner = db
        .select({ userId: collections.userId })
        .from(collections)
        .where(eq(collections.id, resourceId))
        .get();
      if (!owner) throw new NotFoundError("Collection not found");
      if (owner.userId !== userId) throw new ForbiddenError();
      break;
    }
    case "lesson": {
      const owner = db
        .select({ userId: collections.userId })
        .from(lessons)
        .innerJoin(collections, eq(collections.id, lessons.collectionId))
        .where(eq(lessons.id, resourceId))
        .get();
      if (!owner) throw new NotFoundError("Chapter not found");
      if (owner.userId !== userId) throw new ForbiddenError();
      break;
    }
  }
}

export class NotFoundError extends Error {
  status = 404;
  constructor(message = "Not found") {
    super(message);
  }
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(message = "Forbidden") {
    super(message);
  }
}
