import { Test } from '@nestjs/testing';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { InitProvider } from 'src/provider/init/init.provider';
import { ISRProvider } from 'src/provider/isr/isr.provider';
import { StaticProvider } from 'src/provider/static/static.provider';
import { InitController } from './init.controller';

describe('first-run ownership', () => {
  const directory = mkdtempSync(join(tmpdir(), 'zweiblog-setup-'));
  const file = join(directory, 'init.key');
  const assets = join(directory, 'static');
  const owner = { id: 0, type: 'admin' };
  const users = {
    exists: jest.fn(),
    create: jest.fn(),
  };
  const upload = jest.fn();
  const init = new InitProvider(
    { create: jest.fn() } as any,
    users as any,
    null,
    null,
    { updateMenuSetting: jest.fn() } as any,
    null,
    { restart: jest.fn() } as any,
  );
  const body = { user: { username: 'owner', password: 'test-only' }, siteInfo: {} };
  const key = () => readFileSync(file, 'utf8').trim();
  let app: any;
  let initialized = false;

  beforeAll(async () => {
    mkdirSync(assets);
    const module = await Test.createTestingModule({
      controllers: [InitController],
      providers: [
        { provide: InitProvider, useValue: init },
        { provide: StaticProvider, useValue: { upload } },
        { provide: ISRProvider, useValue: { activeAll: jest.fn() } },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });
  beforeEach(() => {
    jest.clearAllMocks();
    initialized = false;
    users.exists.mockReturnValue({ exec: async () => (initialized ? { _id: 'owner' } : null) });
    users.create.mockImplementation(async () => {
      initialized = true;
      return owner;
    });
  });
  afterEach(() => {
    init.initializationKey.clear();
    jest.useRealTimers();
  });
  afterAll(async () => {
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('rejects missing or invalid keys on both routes before parsing uploads', async () => {
    init.initializationKey.start(directory, assets);
    const api = request(app.getHttpServer());
    await api.post('/api/admin/init').send(body).expect(403);
    await api
      .post('/api/admin/init')
      .set('Authorization', 'Bearer ' + 'f'.repeat(64))
      .send(body)
      .expect(403);
    await api
      .post('/api/admin/init/upload')
      .set('content-type', 'multipart/form-data')
      .send('bad')
      .expect(403);
    expect(upload).not.toHaveBeenCalled();
    expect(users.create).not.toHaveBeenCalled();
  });

  it('permits first-run uploads, allows retries and revokes the key when the owner exists', async () => {
    init.initializationKey.start(directory, assets);
    const authorization = 'Bearer ' + key();
    const api = request(app.getHttpServer());
    upload.mockResolvedValueOnce({ src: '/static/img/logo.png' });
    await api
      .post('/api/admin/init/upload?favicon=true')
      .set('Authorization', authorization)
      .attach('file', Buffer.from('test'), 'logo.png')
      .expect(201);
    expect(upload).toHaveBeenCalledWith(expect.anything(), 'img', true);
    users.create.mockRejectedValueOnce(new Error('temporary database error'));
    const submit = () => api.post('/api/admin/init').set('Authorization', authorization).send(body);
    await submit().expect(400);
    await submit().expect(201);
    expect(init.initializationKey.accepts(authorization)).toBe(false);
    expect(existsSync(file)).toBe(false);
    await submit().expect(409);
    await api.post('/api/admin/init/upload').set('Authorization', authorization).expect(409);
    expect(users.create).toHaveBeenCalledTimes(2);
  });

  it('lets only one simultaneous submission create the first administrator', async () => {
    init.initializationKey.start(directory, assets);
    const authorization = 'Bearer ' + key();
    const api = request(app.getHttpServer());
    const responses = await Promise.all(
      [1, 2].map(() => api.post('/api/admin/init').set('Authorization', authorization).send(body)),
    );
    expect(responses.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(users.create).toHaveBeenCalledTimes(1);
  });

  it('creates a missing private log directory on first boot', () => {
    const log = join(directory, 'new-log');
    init.initializationKey.start(log, assets);
    expect(existsSync(join(log, 'init.key'))).toBe(true);
    if (process.platform !== 'win32') expect(statSync(log).mode & 0o777).toBe(0o700);
  });

  it('rotates private keys on expiry and never issues one in a static directory', () => {
    jest.useFakeTimers();
    const credential = init.initializationKey;
    expect(() => credential.start(assets, assets)).toThrow('outside');
    credential.start(directory, assets);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    const previous = 'Bearer ' + key();
    expect(credential.accepts(previous)).toBe(true);
    jest.advanceTimersByTime(30 * 60 * 1000);
    expect(credential.accepts(previous)).toBe(false);
    expect(credential.accepts('Bearer ' + key())).toBe(true);
    credential.clear();
    jest.advanceTimersByTime(30 * 60 * 1000);
    expect(existsSync(file)).toBe(false);
  });
});
