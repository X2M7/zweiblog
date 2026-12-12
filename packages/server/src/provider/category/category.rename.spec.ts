import { connectTestMongo } from '../../../test/mongo';
import { ArticleSchema } from 'src/scheme/article.schema';
import { CategorySchema } from 'src/scheme/category.schema';
import { ArticleProvider } from '../article/article.provider';
import { CategoryProvider } from './category.provider';

const testMongo = process.env.ZWEIBLOG_TEST_MONGO_URI ? it : it.skip;

testMongo('an interrupted private category rename stays protected and can be retried', async () => {
  const connection = await connectTestMongo();
  try {
    const categories = connection.model('Category', CategorySchema);
    const articles = connection.model('Article', ArticleSchema);
    const articleProvider = new ArticleProvider(articles, categories, {} as any, {} as any);
    const categoryProvider = new CategoryProvider(categories, articleProvider);
    await categories.create({ id: 1, name: 'old', private: true, password: 'legacy-key' });
    await articles.create([
      { id: 1, title: 'Title', category: 'old', content: 'needle', summary: 'hidden' },
      { id: 2, title: 'Visible', content: 'needle' },
    ]);

    // Interrupt after article references move but before the category's policy does.
    jest.spyOn(categories, 'updateOne').mockImplementationOnce(() => {
      throw new Error('interrupted');
    });
    await expect(categoryProvider.updateCategoryByName('old', { name: 'new' })).rejects.toThrow(
      'interrupted',
    );
    expect(await articles.findOne({ id: 1 })).toMatchObject({ category: 'new' });
    const { article } = await articleProvider.getByIdOrPathnameWithPreNext(1, 'public');
    expect(article.private).toBe(true);
    expect(article).not.toHaveProperty('content');
    expect(article).not.toHaveProperty('summary');
    expect(await articleProvider.getByIdWithPassword(1, 'legacy-key')).toBeNull();
    expect((await articleProvider.searchByString('needle', false)).map((item) => item.id)).toEqual([
      2,
    ]);

    await categoryProvider.updateCategoryByName('old', { name: 'new' });
    expect(await articleProvider.getByIdWithPassword(1, 'legacy-key')).toMatchObject({
      category: 'new',
      content: 'needle',
    });
    expect(
      (await articleProvider.getByIdOrPathnameWithPreNext(1, 'public')).article,
    ).not.toHaveProperty('content');
  } finally {
    await connection.dropDatabase();
    await connection.close();
  }
});
