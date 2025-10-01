import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Dispatch, DispatchSchema } from './schemas/dispatch.schema';
import { DispatchService } from './dispatch.service';
import { DispatchController } from './dispatch.controller';
import { AtomicOrderModule } from '../atomic-orders/atomic-order.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Dispatch.name, schema: DispatchSchema },
    ]),
    AtomicOrderModule,
  ],
  controllers: [DispatchController],
  providers: [DispatchService],
  exports: [DispatchService],
})
export class DispatchModule {}
