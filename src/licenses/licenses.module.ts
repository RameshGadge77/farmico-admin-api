import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LicensesService } from './licenses.service';
import { LicensesController } from './licenses.controller';
import { License, LicenseSchema } from './license.schema';
import { User, UserSchema } from 'src/users/user.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { BrokerProfile, BrokerProfileSchema } from '../broker/broker-profile.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: License.name, schema: LicenseSchema },
      { name: User.name, schema: UserSchema },
      { name: BrokerProfile.name, schema: BrokerProfileSchema },
    ]),
    NotificationsModule,
  ],
  controllers: [LicensesController],
  providers: [LicensesService],
  exports: [LicensesService],
})
export class LicensesModule {}
