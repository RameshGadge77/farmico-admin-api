import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../users/user.schema';
import { UsersModule } from '../users/users.module';
import { LoadTestingController } from './load-testing.controller';
import { LoadTestingService } from './load-testing.service';
import { LoadTestingEnabledGuard } from './guards/load-testing-enabled.guard';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
    UsersModule,
  ],
  controllers: [LoadTestingController],
  providers: [LoadTestingService, LoadTestingEnabledGuard],
})
export class LoadTestingModule {}
