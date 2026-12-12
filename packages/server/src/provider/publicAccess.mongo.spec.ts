import { connectTestMongo } from '../../test/mongo';
import { Connection, Model } from 'mongoose';
import { CustomPageDocument, CustomPageSchema } from 'src/scheme/customPage.schema';
import { RateLimitDocument, RateLimitSchema } from 'src/scheme/rateLimit.schema';
import { CustomPageProvider } from './customPage/customPage.provider';
import { RateLimitProvider, rateLimitKeyHash } from './rateLimit/rateLimit.provider';

const describeMongo = process.env.ZWEIBLOG_TEST_MONGO_URI ? describe : describe.skip;
describeMongo('public request handling with real MongoDB', () => {
  let connection: Connection;
  let counters: Model<RateLimitDocument>;
  let limits: RateLimitProvider;

  beforeAll(async () => {
    connection = await connectTestMongo();
    counters = connection.model<RateLimitDocument>('RateLimit', RateLimitSchema);
    await counters.init();
    limits = new RateLimitProvider(counters);
  });
  beforeEach(async () => {
    await counters.deleteMany({});
    // Start at midnight, safely away from MongoDB's server-side TTL cleanup.
    const tomorrow = (Math.floor(Date.now() / 86400000) + 1) * 86400000;
    jest.spyOn(Date, 'now').mockReturnValue(tomorrow);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
      await connection.close();
    }
  });

  it.each([
    ['login-global', 30],
    ['content-password-global', 30],
    ['viewer-global', 60],
    ['comment:image:global-day', 10],
  ] as const)(
    'only charges accepted requests to %s during concurrent first writes',
    async (scope, max) => {
      const requests = await Promise.all(
        Array.from({ length: max + 10 }, () => limits.consumeShared(scope, '203.0.113.1')),
      );
      expect(requests.filter((r) => r.allowed)).toHaveLength(max);
      await expect(limits.consumeShared(scope, '203.0.113.2')).resolves.toMatchObject({
        allowed: true,
      });
      const docs = await counters.find().lean();
      expect(docs).toHaveLength(1);
      expect(docs[0].count).toBe(max + 1);
      expect(docs[0].expiresAt).toBeInstanceOf(Date);
      expect(JSON.stringify(docs)).not.toContain('203.0.113.');
    },
  );

  it('honours existing site usage and creates no records for sources after exhaustion', async () => {
    await counters.create({
      keyHash: rateLimitKeyHash('login-global', 'site'),
      bucket: Math.floor(Date.now() / 60000),
      count: 299,
      expiresAt: new Date(Date.now() + 120000),
    });
    const requests = await Promise.all(
      Array.from({ length: 10 }, (_, n) => limits.consumeShared('login-global', 'source-' + n)),
    );
    expect(requests.filter((r) => r.allowed)).toHaveLength(1);
    const docs = await counters.find().lean();
    expect(docs).toHaveLength(1);
    expect(docs[0].count).toBe(300);
    expect(Object.keys(docs[0]).filter((key) => key.startsWith('ip_'))).toHaveLength(1);
  });

  it('resets hourly image limits without resetting or overcharging the daily limit', async () => {
    const start = Date.now();
    const upload = () => limits.consumeShared('comment:image:global-day', 'source');
    for (let hour = 0; hour < 3; hour++) {
      jest.mocked(Date.now).mockReturnValue(start + hour * 3600000);
      const results = await Promise.all(Array.from({ length: 11 }, upload));
      expect(results.filter((r) => r.allowed)).toHaveLength(10);
    }
    jest.mocked(Date.now).mockReturnValue(start + 3 * 3600000);
    await expect(upload()).resolves.toMatchObject({ allowed: false });
    expect((await counters.findOne().lean()).count).toBe(30);
    jest.mocked(Date.now).mockReturnValue(start + 86400000);
    await expect(upload()).resolves.toMatchObject({ allowed: true });
  });

  it('selects the deepest complete custom-page prefix in one indexed lookup', async () => {
    const model = connection.model<CustomPageDocument>('CustomPage', CustomPageSchema);
    await model.init();
    await model.insertMany([
      { name: 'site', path: '/site', type: 'folder', sandboxMode: 'trusted' },
      { name: 'nested', path: '/site/文档', type: 'folder', sandboxMode: 'isolated' },
    ]);
    const pages = new CustomPageProvider(model);
    const query = jest.spyOn(model.collection, 'findOne');
    const result = await pages.getCustomPageForRequest('/site/文档' + '/x'.repeat(62));
    expect(result.path).toBe('/site/文档');
    expect(result.sandboxMode).toBe('isolated');
    expect(query).toHaveBeenCalledTimes(1);
    expect((await pages.getCustomPageForRequest('/site/文档2')).path).toBe('/site');
    await expect(pages.getCustomPageForRequest('/sitemap')).resolves.toBeNull();
  });
});
