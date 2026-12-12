import { Logger } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const KEY_TTL_MS = 30 * 60 * 1000;

/** Only the current process can issue a key. A restored file never authorizes a request. */
export class InitializationKey {
  private readonly logger = new Logger(InitializationKey.name);
  private file: string;
  private secret: Buffer;
  private expiresAt = 0;
  private timer: NodeJS.Timeout;

  start(logDirectory: string, staticDirectory: string) {
    fs.mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
    const directory = fs.realpathSync(logDirectory);
    const relative = path.relative(fs.realpathSync(staticDirectory), directory);
    if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
      throw new Error('The initialization key directory must be outside the static directory');
    }
    this.file = path.join(directory, 'init.key');
    this.rotate();
    this.logger.log(`初始化密钥已写入 ${this.file}，每 30 分钟更新，初始化成功后失效。`);
  }

  private rotate() {
    const secret = randomBytes(32);
    const temporary = this.file + '.' + randomBytes(12).toString('hex');
    // Replace the directory entry atomically, including existing files with unsafe permissions.
    try {
      fs.writeFileSync(temporary, secret.toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, this.file);
    } catch (error) {
      fs.rmSync(temporary, { force: true });
      throw error;
    }
    this.secret = secret;
    this.expiresAt = Date.now() + KEY_TTL_MS;
    this.timer = setTimeout(() => {
      try {
        this.rotate();
      } catch {
        this.clear();
        this.logger.error('初始化密钥更新失败，请检查日志目录权限后重启服务。');
      }
    }, KEY_TTL_MS);
    this.timer.unref();
  }

  accepts(authorization: unknown): boolean {
    if (!this.secret || Date.now() >= this.expiresAt || typeof authorization !== 'string') {
      return false;
    }
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    return Boolean(match && timingSafeEqual(this.secret, Buffer.from(match[1], 'hex')));
  }

  clear() {
    this.secret = undefined;
    clearTimeout(this.timer);
    if (!this.file) return;
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      this.logger.warn('初始化密钥已失效，请手动删除旧的 init.key 文件。');
    }
    this.file = undefined;
  }
}
