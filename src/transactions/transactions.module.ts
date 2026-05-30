import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TransactionsService } from './transactions.service';
import { TransactionsController } from './transactions.controller';
import { Transaction, TransactionSchema } from './schemas/transaction.schema';
import { User, UserSchema } from 'src/users/user.schema';
import { Order, OrderSchema } from 'src/orderbook/order.schema';
import { SKU, SKUSchema } from '../products/schemas/sku.schema';
import {
  DealRoom,
  DealRoomSchema,
} from '../deal-room/schemas/deal-room.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Transaction.name, schema: TransactionSchema },
      { name: User.name, schema: UserSchema },
      { name: Order.name, schema: OrderSchema },
      { name: SKU.name, schema: SKUSchema },
      { name: DealRoom.name, schema: DealRoomSchema },
    ]),
  ],
  controllers: [TransactionsController],
  providers: [TransactionsService],
  exports: [TransactionsService],
})
export class TransactionsModule {}
