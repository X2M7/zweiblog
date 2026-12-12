import {
  Body,
  Controller,
  ConflictException,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InitDto } from 'src/types/init.dto';
import { InitProvider } from 'src/provider/init/init.provider';
import { ISRProvider } from 'src/provider/isr/isr.provider';
import { StaticProvider } from 'src/provider/static/static.provider';
import { NotInitializedGuard } from 'src/provider/auth/notInitialized.guard';
import { imageUploadOptions } from 'src/utils/uploadLimits';

@ApiTags('init')
@ApiBearerAuth()
@Controller('/api/admin')
export class InitController {
  private initializing = false;

  constructor(
    private readonly initProvider: InitProvider,
    private readonly staticProvider: StaticProvider,
    private readonly isrProvider: ISRProvider,
  ) {}

  @Post('/init')
  @UseGuards(NotInitializedGuard)
  async initSystem(@Body() initDto: InitDto) {
    if (this.initializing) throw new ConflictException('初始化正在进行');
    this.initializing = true;
    try {
      if (await this.initProvider.checkHasInited()) {
        throw new ConflictException('已初始化');
      }
      await this.initProvider.init(initDto);
    } finally {
      this.initializing = false;
    }
    this.isrProvider.activeAll('初始化触发增量渲染！', undefined, {
      forceActice: true,
    });
    return {
      statusCode: 200,
      message: '初始化成功!',
    };
  }

  @Post('/init/upload')
  @UseGuards(NotInitializedGuard)
  @UseInterceptors(FileInterceptor('file', imageUploadOptions))
  async uploadImg(@UploadedFile() file: any, @Query('favicon') favicon: string) {
    const hasInit = await this.initProvider.checkHasInited();
    if (hasInit) {
      throw new ConflictException('已初始化');
    }
    let isFavicon = false;
    if (favicon && favicon == 'true') {
      isFavicon = true;
    }
    const res = await this.staticProvider.upload(file, 'img', isFavicon);
    return {
      statusCode: 200,
      data: res,
    };
  }
}
