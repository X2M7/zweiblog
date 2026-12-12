import {
  CanActivate,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InitProvider } from '../init/init.provider';

@Injectable()
export class NotInitializedGuard implements CanActivate {
  constructor(private readonly initProvider: InitProvider) {}

  async canActivate(context: ExecutionContext) {
    if (await this.initProvider.checkHasInited()) {
      throw new ConflictException('ZweiBlog has already been initialized');
    }
    // This guard runs before Multer, including during the first-run wizard.
    const { authorization } = context.switchToHttp().getRequest().headers;
    if (!this.initProvider.initializationKey.accepts(authorization)) {
      throw new ForbiddenException(
        '初始化密钥无效或已过期，请重新读取 init.key。Invalid or expired setup key. Read init.key again.',
      );
    }
    return true;
  }
}
