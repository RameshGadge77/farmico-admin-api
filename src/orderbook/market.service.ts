import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Market } from './market.schema';

@Injectable()
export class MarketService implements OnModuleInit {
  constructor(@InjectModel(Market.name) private marketModel: Model<Market>) {}

  async onModuleInit() {
    // Create sample markets if they don't exist
    const sampleMarkets = [
      {
        symbol: 'TURMERIC-AAA-25KG',
        productId: '507f1f77bcf86cd799439011', // dummy ObjectId
        attributes: { quality: 'AAA', packaging: '25KG' },
      },
      {
        symbol: 'PEPPER-AA-10KG',
        productId: '507f1f77bcf86cd799439012', // dummy ObjectId
        attributes: { quality: 'AA', packaging: '10KG' },
      },
    ];

    for (const market of sampleMarkets) {
      const exists = await this.marketModel.findOne({ symbol: market.symbol });
      if (!exists) {
        await this.marketModel.create(market);
        console.log(`Created sample market: ${market.symbol}`);
      }
    }
  }

  async getAllMarkets() {
    return this.marketModel.find().exec();
  }

  async getMarketBySymbol(symbol: string) {
    return this.marketModel.findOne({ symbol }).exec();
  }
}
