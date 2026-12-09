import { eq } from 'drizzle-orm';
import type { Database } from '../../database/database.module';
import { defaultHazards, hazardCategoryNames } from '../../database/schema';

export const HAZARD_CATEGORY_OTHERS = 'Others';

type CategoryDb = Pick<Database, 'insert' | 'select'>;

/** Adds any standard hazard category, and Others, that this tenant does not already have. */
export async function ensureHazardCategoryNames(
  db: CategoryDb,
  tenantId: string,
  actorId: string | null,
) {
  const defaults = await db.select({ category: defaultHazards.category }).from(defaultHazards);
  const wanted = new Set<string>();
  for (const row of defaults) {
    const name = row.category.trim();
    if (name) wanted.add(name);
  }
  wanted.add(HAZARD_CATEGORY_OTHERS);
  const existing = await db
    .select({ name: hazardCategoryNames.name })
    .from(hazardCategoryNames)
    .where(eq(hazardCategoryNames.tenantId, tenantId));
  const have = new Set(existing.map((row) => row.name.toLowerCase()));
  const missing = [...wanted].filter((name) => !have.has(name.toLowerCase()));
  if (missing.length === 0) return;
  await db.insert(hazardCategoryNames).values(
    missing.map((name) => ({
      tenantId,
      name,
      createdBy: actorId,
      updatedBy: actorId,
    })),
  );
}
