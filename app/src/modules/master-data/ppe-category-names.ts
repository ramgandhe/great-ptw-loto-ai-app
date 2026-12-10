import { eq } from 'drizzle-orm';
import type { Database } from '../../database/database.module';
import { defaultPpeCategories, ppeCategories } from '../../database/schema';

export const PPE_CATEGORY_OTHERS = 'Others';

type CategoryDb = Pick<Database, 'insert' | 'select'>;

/** Adds any platform PPE category, and Others, that this tenant does not already have. */
export async function ensurePpeCategoryNames(db: CategoryDb, tenantId: string, actorId: string | null) {
  const defaults = await db.select({ name: defaultPpeCategories.name }).from(defaultPpeCategories);
  const wanted = new Set<string>();
  for (const row of defaults) {
    const name = row.name.trim();
    if (name) wanted.add(name);
  }
  wanted.add(PPE_CATEGORY_OTHERS);
  const existing = await db
    .select({ name: ppeCategories.name })
    .from(ppeCategories)
    .where(eq(ppeCategories.tenantId, tenantId));
  const have = new Set(existing.map((row) => row.name.toLowerCase()));
  const missing = [...wanted].filter((name) => !have.has(name.toLowerCase()));
  if (missing.length === 0) return;
  await db.insert(ppeCategories).values(
    missing.map((name) => ({
      tenantId,
      name,
      createdBy: actorId,
      updatedBy: actorId,
    })),
  );
}
