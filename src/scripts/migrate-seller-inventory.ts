import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ProductListingsService } from '../products/product-listings.service';
import { SellerInventoryService } from '../products/seller-inventory.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ProductListing } from '../products/schemas/product-listing.schema';

/**
 * Migration script to populate SellerInventory table from existing ProductListings
 * Run this once after deploying the new SellerInventory feature
 */
export class SellerInventoryMigration {
  constructor(
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    private sellerInventoryService: SellerInventoryService,
  ) {}

  async migrate() {
    console.log('Starting SellerInventory migration...');

    // Get all active, stock-approved listings
    const listings = await this.listingModel
      .find({
        status: 'active',
        stockApproved: true,
        availableUnits: { $gt: 0 },
      })
      .exec();

    console.log(`Found ${listings.length} listings to migrate`);

    // Group listings by seller and product
    const sellerProductMap = new Map<string, Map<string, number>>();

    for (const listing of listings) {
      const sellerId = listing.seller.toString();
      const productId = listing.productId.toString();
      const key = `${sellerId}-${productId}`;

      if (!sellerProductMap.has(sellerId)) {
        sellerProductMap.set(sellerId, new Map());
      }

      const sellerMap = sellerProductMap.get(sellerId);
      const currentQuantity = sellerMap.get(productId) || 0;
      sellerMap.set(productId, currentQuantity + listing.availableUnits);
    }

    console.log(`Processing ${sellerProductMap.size} unique sellers`);

    // Create or update SellerInventory records
    let migratedCount = 0;
    for (const [sellerId, productMap] of sellerProductMap) {
      for (const [productId, totalQuantity] of productMap) {
        try {
          await this.sellerInventoryService.addInventory(
            sellerId,
            productId,
            totalQuantity,
          );
          migratedCount++;
          console.log(
            `Migrated: Seller ${sellerId}, Product ${productId}, Quantity ${totalQuantity}`,
          );
        } catch (error) {
          console.error(
            `Error migrating seller ${sellerId}, product ${productId}:`,
            error,
          );
        }
      }
    }

    console.log(`Migration completed. Migrated ${migratedCount} inventory records.`);
  }
}

// Standalone script runner
async function runMigration() {
  const app = await NestFactory.createApplicationContext(AppModule);
  
  const listingModel = app.get('ProductListingModel');
  const sellerInventoryService = app.get(SellerInventoryService);
  
  const migration = new SellerInventoryMigration(listingModel, sellerInventoryService);
  
  try {
    await migration.migrate();
    console.log('Migration completed successfully!');
  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    await app.close();
  }
}

// Run migration if this file is executed directly
if (require.main === module) {
  runMigration().catch(console.error);
}
