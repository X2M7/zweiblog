import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import { createConnection } from 'mongoose';

export function connectTestMongo() {
  // Jest runs CommonJS suites without VM dynamic imports. Use the driver's
  // native OS adapter directly so the handshake includes client metadata.
  return createConnection(process.env.ZWEIBLOG_TEST_MONGO_URI, {
    dbName: 'zweiblog_test_' + randomUUID().replace(/-/g, ''),
    serverSelectionTimeoutMS: 5000,
    runtimeAdapters: { os },
  }).asPromise();
}
