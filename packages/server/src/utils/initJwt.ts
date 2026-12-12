import { loadMongoUrl } from 'src/config';
import { MongoClient } from 'mongodb';
import { makeSalt } from './crypto';
export const initJwt = async () => {
  const mongoUrl = await loadMongoUrl();
  const client = new MongoClient(mongoUrl);
  try {
    const settings = client.db().collection('settings');
    const jwtSetting = await settings.findOneAndUpdate(
      { type: 'jwt' },
      { $setOnInsert: { value: { secret: makeSalt() } } },
      { upsert: true, returnDocument: 'after', projection: { 'value.secret': 1 } },
    );
    const secret = jwtSetting?.value?.secret;
    if (typeof secret !== 'string' || !secret) throw new Error('Invalid JWT signing key');
    return secret;
  } finally {
    // Nest owns the long-lived pool. This connection only serves bootstrap.
    await client.close();
  }
};
