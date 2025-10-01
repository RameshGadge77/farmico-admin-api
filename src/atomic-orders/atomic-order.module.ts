import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AtomicOrderController } from './atomic-order.controller';
import { AtomicOrderService } from './atomic-order.service';
import { AtomicOrder, AtomicOrderSchema } from './schemas/atomic-order.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AtomicOrder.name, schema: AtomicOrderSchema },
    ]),
  ],
  controllers: [AtomicOrderController],
  providers: [AtomicOrderService],
  exports: [AtomicOrderService],
})
export class AtomicOrderModule {}