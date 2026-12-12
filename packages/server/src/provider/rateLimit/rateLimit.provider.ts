import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'crypto';
import { Model } from 'mongoose';
import { RateLimit, RateLimitDocument } from '../../scheme/rateLimit.schema';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimitResult extends RateLimitDecision {
  remaining: number;
}

const identityHash = (scope: string, identity: string) =>
  createHash('sha256').update(`${scope}\0${identity}`, 'utf8');

export const rateLimitKeyHash = (scope: string, identity: string) =>
  identityHash(scope, identity).digest('hex');

const sharedLimits = {
  'login-global': { seconds: 60, site: 300, ip: 30 },
  'viewer-global': { seconds: 60, site: 1000, ip: 60 },
  'content-password-global': { seconds: 900, site: 300, ip: 30 },
  'comment:image:global-day': { seconds: 86400, site: 500, ip: 30 },
};

@Injectable()
export class RateLimitProvider {
  constructor(
    @InjectModel(RateLimit.name)
    private readonly rateLimitModel: Model<RateLimitDocument>,
  ) {}

  // Each fixed window has one TTL document. Only admitted sources create
  // fields, bounded by the site limit (at most 1000 hashes, no raw IPs).
  async consumeShared(scope: keyof typeof sharedLimits, ip: string): Promise<RateLimitDecision> {
    const limits = sharedLimits[scope];
    const now = Date.now();
    const windowMs = limits.seconds * 1000;
    const bucket = Math.floor(now / windowMs);
    const resetAt = (bucket + 1) * windowMs;
    const images = scope === 'comment:image:global-day';
    const keyHash = rateLimitKeyHash(scope, images ? 'all' : 'site');
    // A 128-bit identifier keeps the busiest window below 40 KiB.
    const source = identityHash(scope, ip).digest().subarray(0, 16).toString('base64url');
    const budgets: Record<string, number> = { count: limits.site, [`ip_${source}`]: limits.ip };
    if (images) {
      // Daily and hourly quotas must pass together, even after the hour rolls over.
      const hour = `hour_${Math.floor(now / 3600000) % 24}`;
      budgets[hour] = 100;
      budgets[`${hour}_${source}`] = 10;
    }

    const belowLimit = [];
    const increments: Record<string, unknown> = { expiresAt: new Date(resetAt + 60000) };
    for (const [field, max] of Object.entries(budgets)) {
      const current = { $ifNull: [`$${field}`, 0] };
      belowLimit.push({ $lt: [current, max] });
      increments[field] = { $add: [current, 1] };
    }
    // One atomic decision works on standalone MongoDB too. Rejection leaves
    // the document unchanged and therefore cannot spend another IP's quota.
    const pipeline = [
      {
        $replaceWith: {
          $cond: [{ $and: belowLimit }, { $mergeObjects: ['$$ROOT', increments] }, '$$ROOT'],
        },
      },
    ];
    const update = (upsert: boolean) =>
      this.rateLimitModel.collection.updateOne({ keyHash, bucket }, pipeline, { upsert });
    let result;
    try {
      result = await update(true);
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      // A concurrent first request already created this unique window.
      result = await update(false);
    }
    return {
      allowed: result.upsertedCount === 1 || result.modifiedCount === 1,
      retryAfterSeconds: Math.ceil((resetAt - now) / 1000),
    };
  }

  async consume(
    scope: string,
    identity: string,
    maxAttempts: number,
    windowSeconds: number,
  ): Promise<RateLimitResult> {
    const limit = Math.max(1, Math.min(10_000, Math.floor(Number(maxAttempts) || 1)));
    const duration = Math.max(1, Math.min(86_400, Math.floor(Number(windowSeconds) || 1)));
    const now = Date.now();
    const windowMs = duration * 1000;
    const bucket = Math.floor(now / windowMs);
    const keyHash = rateLimitKeyHash(String(scope).slice(0, 64), String(identity).slice(0, 2048));
    const expiresAt = new Date((bucket + 1) * windowMs + 60_000);
    const query = { keyHash, bucket };
    const update = {
      $inc: { count: 1 },
      $setOnInsert: { keyHash, bucket, expiresAt },
    };

    let state: RateLimitDocument | null;
    try {
      state = await this.rateLimitModel
        .findOneAndUpdate(query, update, {
          upsert: true,
          returnDocument: 'after',
          setDefaultsOnInsert: true,
        })
        .exec();
    } catch (error: any) {
      // Concurrent first writes can race before the unique index is visible.
      // Retry without upsert; the winning request already created the bucket.
      if (error?.code !== 11000) throw error;
      state = await this.rateLimitModel
        .findOneAndUpdate(query, { $inc: { count: 1 } }, { returnDocument: 'after' })
        .exec();
    }

    const count = Math.max(1, Number(state?.count) || 1);
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1000)),
    };
  }

  async clear(scope: string, identity: string) {
    const keyHash = rateLimitKeyHash(String(scope).slice(0, 64), String(identity).slice(0, 2048));
    await this.rateLimitModel.deleteMany({ keyHash }).exec();
  }
}
