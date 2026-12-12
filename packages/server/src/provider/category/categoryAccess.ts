import type { Model } from 'mongoose';
import type { CategoryDocument } from 'src/scheme/category.schema';

// Legacy articles can omit the category. A nonempty reference, however,
// must resolve to a known public category before any protected data is read.
export function isUncategorized(name: unknown): boolean {
  return name === undefined || name === null || name === '';
}

export async function getPublicCategoryNames(
  model: Model<CategoryDocument>,
  articles?: ReadonlyArray<{ category?: string }>,
): Promise<Set<string>> {
  const names =
    articles && Array.from(new Set(articles.map((article) => article.category).filter(Boolean)));
  if (names?.length === 0) return new Set();
  const categories = await model
    .find(
      names ? { name: { $in: names } } : {},
      { name: 1, private: 1, _id: 0 },
      { maxTimeMS: 2_000 },
    )
    .lean()
    .exec();
  return new Set(
    categories.filter((category) => !category.private).map((category) => category.name),
  );
}
