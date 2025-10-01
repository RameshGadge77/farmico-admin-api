import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  OrderStatusFlow,
  OrderStatusFlowSchema,
} from './schemas/order-status-flow.schema';
import { User, UserSchema } from '../users/user.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { OrderStatusService } from './order-status.service';
import { OrderStatusController } from './order-status.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: OrderStatusFlow.name, schema: OrderStatusFlowSchema },
      { name: User.name, schema: UserSchema },
      { name: Admin.name, schema: AdminSchema },
    ]),
  ],
  controllers: [OrderStatusController],
  providers: [OrderStatusService],
  exports: [OrderStatusService],
})
export class OrderStatusModule {}
