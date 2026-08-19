import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppConfigController } from './app-config.controller';
import { AppConfigService } from './app-config.service';
import { StoreVersionService } from './store-version.service';
import {
  AppVersionConfig,
  AppVersionConfigSchema,
} from './schemas/app-version-config.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AppVersionConfig.name, schema: AppVersionConfigSchema },
    ]),
  ],
  controllers: [AppConfigController],
  providers: [AppConfigService, StoreVersionService],
})
export class AppConfigModule {}
