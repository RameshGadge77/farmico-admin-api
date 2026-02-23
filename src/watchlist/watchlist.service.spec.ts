import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { WatchlistService } from './watchlist.service';
import { Product } from '../products/schemas/product.schema';
import { Watchlist } from '../schemas/watchlist.schema';
import { ProductAttribute } from '../product-attributes/schemas/attribute.schema';
import { ActiveSku } from '../products/schemas/active-sku.schema';

describe('WatchlistService', () => {
  let service: WatchlistService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WatchlistService,
        {
          provide: getModelToken(Product.name),
          useValue: {},
        },
        {
          provide: getModelToken(Watchlist.name),
          useValue: {},
        },
        {
          provide: getModelToken(ProductAttribute.name),
          useValue: {},
        },
        {
          provide: getModelToken(ActiveSku.name),
          useValue: {},
        },
      ],
    }).compile();

    service = module.get<WatchlistService>(WatchlistService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
