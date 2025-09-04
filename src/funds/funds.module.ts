import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Fund, FundSchema } from './fund.schema';
import { User, UserSchema } from '../users/user.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { FundRequest, FundRequestSchema } from '../users/fund-request.schema';
import { FundsService } from './funds.service';
import { FundsController } from './funds.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Fund.name, schema: FundSchema },
      { name: User.name, schema: UserSchema },
      { name: Admin.name, schema: AdminSchema },
      { name: FundRequest.name, schema: FundRequestSchema },
    ]),
  ],
  controllers: [FundsController],
  providers: [FundsService],
  exports: [FundsService, MongooseModule],
})
export class FundsModule {}
