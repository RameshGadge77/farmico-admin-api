import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Fund, FundSchema } from './fund.schema';
import { User, UserSchema } from '../users/user.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { FundRequest, FundRequestSchema } from '../users/fund-request.schema';
import {
  FundLeadForm,
  FundLeadFormSchema,
} from './fund-lead-form.schema';
import {
  MarketplaceEnquiry,
  MarketplaceEnquirySchema,
} from './marketplace-enquiry.schema';
import { Trade, TradeSchema } from '../orderbook/trade.schema';
import { Order, OrderSchema } from '../orderbook/order.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { FundsService } from './funds.service';
import { FundsController } from './funds.controller';
import { TransactionsModule } from '../transactions/transactions.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Fund.name, schema: FundSchema },
      { name: User.name, schema: UserSchema },
      { name: Admin.name, schema: AdminSchema },
      { name: FundRequest.name, schema: FundRequestSchema },
      { name: FundLeadForm.name, schema: FundLeadFormSchema },
      { name: MarketplaceEnquiry.name, schema: MarketplaceEnquirySchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Order.name, schema: OrderSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
    ]),
    TransactionsModule,
    NotificationsModule,
  ],
  controllers: [FundsController],
  providers: [FundsService],
  exports: [FundsService, MongooseModule],
})
export class FundsModule {}
