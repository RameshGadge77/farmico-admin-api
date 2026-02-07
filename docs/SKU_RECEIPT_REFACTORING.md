# SKU Receipt-Based Refactoring Guide

## Overview

This document describes the major architectural change in how SKUs (Stock Keeping Units) are handled in the Farmico Admin API. SKUs are no longer product-level identifiers; instead, they are now **listing-level identifiers generated from receipts**.

## Key Changes

### 1. **SKU Model Changes**

#### Previous Model
- SKUs were properties of Products
- One Product = One SKU
- Product schema had a unique `sku` field
- Flow: Product → SKU → Listing

#### New Model
- SKUs are properties of ProductListings
- One Receipt generates ONE SKU that is shared across all fragment listings
- Multiple listings can share the same SKU (fragments from same receipt)
- SKU IDs are generated when creating the first listing from a receipt
- Flow: Receipt → ONE SKU → Multiple Fragment Listings (optional)
- Seller can list receipt in portions (e.g., 100 + 100 + 150 from a 350 total)

### 2. **Schema Updates**

#### Product Schema
```typescript
// REMOVED: SKU field is no longer part of Product
// REMOVED: @Prop({ required: true }) sku: string;
// REMOVED: ProductSchema.index({ sku: 1 }, { unique: true });

// Product now only contains:
- name (auto-generated from commodity)
- lowestTradeableUnit
- description
- commodity, category, packagingUnit, qualityType (attributes)
- images, videos, documents (media)
- createdBy
```

#### ProductListing Schema
```typescript
// NEW FIELDS:
@Prop({ type: String, required: true })
skuId: string; // SKU identifier (shared across fragment listings from same receipt)

@Prop({ type: Types.ObjectId, ref: 'Receipt', required: true })
receiptId: Types.ObjectId; // Reference to source receipt

@Prop({ type: Number, required: true, min: 0 })
originalQuantity: number; // Quantity for this fragment listing

@Prop({ type: Number, required: true, min: 0, default: 0 })
listedQuantity: number; // Amount from this fragment currently listed on marketplace

@Prop({ type: Boolean, default: false })
fullyListed: boolean; // Flag when all quantity from this fragment is listed

@Prop({ type: Date, required: false })
fullyListedAt?: Date; // Timestamp when fully listed

// APPROVAL WORKFLOW:
@Prop({ type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' })
approvalStatus: string; // Listing approval status

@Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
approvedBy?: Types.ObjectId; // Admin who approved the listing

@Prop({ type: Date, required: false })
approvedAt?: Date; // Timestamp of approval

@Prop({ type: String, required: false })
rejectionReason?: string; // Reason for rejection

@Prop({ type: Date, required: false })
rejectedAt?: Date; // Timestamp of rejection

// UPDATED STATUS:
@Prop({ type: String, enum: ['active', 'inactive', 'fully_listed'], default: 'active' })
status: string; // Added 'fully_listed' status
```

#### Receipt Schema
```typescript
// NEW FIELDS:
@Prop({ type: String, default: null })
generatedSkuId: string | null; // Single SKU ID generated from this receipt (shared by all fragment listings)

@Prop({ type: Number, default: 0, min: 0 })
listedQuantity: number; // Total quantity listed across all fragment listings from this receipt

@Prop({ type: Boolean, default: false })
isFullyListed: boolean; // Whether entire receipt is fully listed (all fragments sum to totalQuantity)

// UPDATED STATUS:
@Prop({
  type: String,
  enum: ['draft', 'confirmed', 'cancelled', 'fully_listed'],
  default: 'draft',
})
status: string; // Added 'fully_listed' status

// INDEX:
ReceiptSchema.index({ generatedSkuId: 1 });
```

### 3. **SKU Generation**

#### SKU ID Format
```
SKU-{RECEIPT_ID_LAST_6}-{PRODUCT_ID_LAST_6}-{SEQUENCE}-{TIMESTAMP}

Example:
SKU-abc123-def456-001-123456
```

#### Generation Location
- **Method**: `ProductListingsService.generateSkuId()`
- **Timing**: When creating listings from receipts
- **Uniqueness**: Guaranteed via unique index on `skuId` field

### 4. **API Changes**

#### Create Product Listing (Direct)
```typescript
POST /product-listings

Request Body:
{
  productId: string;           // MongoDB ID of product
  receiptId: string;           // MongoDB ID of receipt
  skuId: string;               // Pre-generated SKU ID
  storageUnit: string;         // Storage unit ID
  originalQuantity: number;    // Total quantity from receipt
  availableUnits: number;      // Amount available for listing
  description?: string;
  images?: string[];
  videos?: string[];
  documents?: string[];
  qualityCheck?: boolean;
  bestBefore?: string;
}
```

#### Create Listings from Receipt
```typescript
POST /product-listings/from-receipt

Request Body:
{
  receiptNumber: string;  // Receipt number (unique identifier)
  quantity?: number;      // Optional: quantity for this fragment (defaults to total receipt quantity)
}

Response:
{
  message: string;
  listing: ProductListing;  // Single fragment listing created from receipt
}
```

The system automatically:
1. Validates the receipt exists and is confirmed
2. Generates SKU on first listing (reuses same SKU for subsequent fragments)
3. Validates quantity doesn't exceed remaining unlisted amount
4. Creates ONE fragment listing with specified quantity in 'pending' status
5. Updates receipt's listedQuantity and isFullyListed status
6. Uses first item's product for all fragment listings
7. **Requires admin approval before listing becomes active**

#### Approve Listing Request (Admin Only)
```typescript
POST /product-listings/:id/approve

Response:
{
  message: string;
  listing: ProductListing; // Listing with approvalStatus='approved', status='active'
}

Side Effects:
- Sets approvalStatus to 'approved'
- Sets status to 'active'
- Records approvedBy admin ID and approvedAt timestamp
```

#### Reject Listing Request (Admin Only)
```typescript
POST /product-listings/:id/reject

Request Body:
{
  rejectionReason: string; // Required reason for rejection
}

Response:
{
  message: string;
  listing: ProductListing; // Listing with approvalStatus='rejected', status='inactive'
}

Side Effects:
- Sets approvalStatus to 'rejected'
- Sets status to 'inactive'
- Records rejectionReason and rejectedAt timestamp
```

#### Mark Listing as Fully Listed
```typescript
POST /product-listings/:id/mark-fully-listed

Response:
ProductListing with status='fully_listed' and fullyListedAt timestamp

Side Effects:
- Updates Receipt.isFullyListed = true
- Updates Receipt.status = 'fully_listed'
- Updates Receipt.listedQuantity to match original quantity
```

#### Update Listed Quantity
```typescript
PATCH /product-listings/:id/update-listed-quantity

Request Body:
{
  quantitySold: number;  // Amount sold in this transaction
}

Response:
ProductListing with updated listedQuantity and availableUnits

Behavior:
- Increments listedQuantity by quantitySold
- Decrements availableUnits by quantitySold
- Automatically marks as fully listed if all quantity sold
- Updates Receipt.listedQuantity tracking
```

### 5. **Database Indexes**

```typescript
// ProductListing indexes
ProductListingSchema.index({ skuId: 1 });                      // Fast SKU lookup (non-unique)
ProductListingSchema.index({ receiptId: 1 });                  // Find all fragments by receipt
ProductListingSchema.index({ skuId: 1, receiptId: 1 });        // Compound index for receipt fragments
ProductListingSchema.index({ productId: 1 });                  // Find by product
ProductListingSchema.index({ seller: 1 });                     // Seller's listings
ProductListingSchema.index({ status: 1 });                     // Filter by status
ProductListingSchema.index({ fullyListed: 1 });                // Track fully listed
ProductListingSchema.index({ approvalStatus: 1 });             // Filter by approval status
```

### 6. **Trading Symbol**

#### Previous System
- Trading symbol = Product SKU
- Symbol was static and tied to product

#### New System
- Trading symbol = Listing skuId
- Symbol changes when all quantity is listed (new listing = new SKU)
- Enables dynamic product listing lifecycle tracking

```typescript
// In orderbook/product-market.service.ts
async generateProductSymbol(listingId: string): Promise<string> {
  const listing = await this.listingModel.findById(listingId);
  return listing.skuId; // Trading symbol is now the listing skuId
}

async getProductBySymbol(symbol: string) {
  // Find listing by skuId (which is now the symbol)
  const listing = await this.listingModel.findOne({ skuId: symbol });
  // Return product data from the listing's productId
}
```

### 7. **Service Method Changes**

#### ProductListingsService

**New Methods:**
- `generateSkuId(receiptId: string, productId: string, sequence?: number): string`
  - Generates unique SKU IDs for listings
  
- `markAsFullyListed(listingId: string): Promise<ProductListing>`
  - Marks listing and receipt as fully listed
  
- `updateListedQuantity(listingId: string, quantitySold: number): Promise<ProductListing>`
  - Tracks quantity sold and updates receipt

**Modified Methods:**
- `createFromReceipt()`
  - Now generates ONE SKU ID for the entire receipt
  - Updates Receipt with the generated SKU ID
  - Creates a single listing for the receipt's total quantity
  - Associates listing with source Receipt
  
- `createFromReceipt2()`
  - Similar to createFromReceipt but uses different DTO
  - Generates ONE SKU ID and ONE listing per receipt

#### ProductsService

**Removed Methods:**
- `generateSKU()` - No longer needed (SKU generation moved to listings)

**Modified Methods:**
- `create()`
  - No longer generates SKU on product creation
  - Products are just attribute combinations
  - SKUs created when listing from receipt

## Migration Path

### For Existing Data

1. **Products with SKU field**
   - SKU field will be ignored/removed
   - Products still exist and can be referenced by listings
   - Historical SKU data can be archived if needed

2. **Existing Listings**
   - Listings without receiptId/skuId need migration
   - Create Receipt record and backfill skuId
   - Update listing.receiptId reference

### For New Workflows

1. **Admin Creates Products**: No SKU needed at product level
2. **Seller Creates Receipts**: Upload items to storage with quantities
3. **Seller Requests Listings**: Submit listing request from receipt
   - Each receipt generates ONE unique SKU (on first listing request)
   - Seller can create multiple fragment listing requests sharing the same SKU
   - Example: Receipt with 350 units → Request 100, then 100, then 150 (all share same SKU)
   - All listing requests start with approvalStatus='pending'
4. **Admin Approves/Rejects**: Review and approve or reject listing requests
   - Approved listings become active on marketplace
   - Rejected listings become inactive with rejection reason
5. **Track Sales**: Update listed quantity as items sell
   - When all quantity from receipt is listed across all fragments, receipt is marked fully_listed
   - New receipt needed to list more of the same product (generates new SKU)

## Business Logic Impact

### Receipt to Listing Lifecycle

```
Receipt Created (draft)
    ↓
Receipt Confirmed (confirmed, totalQuantity: 350)
    ↓
Seller Requests First Fragment Listing (quantity: 100)
    ↓
ONE SKU Generated: SKU-abc123-def456-001-123456
    ├─ Fragment 1: 100 units (skuId: SKU-abc123..., approvalStatus: pending)
    │  Receipt.listedQuantity: 100/350
    ↓
Seller Requests Second Fragment Listing (quantity: 100)
    ├─ Fragment 2: 100 units (skuId: SKU-abc123... - SAME SKU, approvalStatus: pending)
    │  Receipt.listedQuantity: 200/350
    ↓
Seller Requests Third Fragment Listing (quantity: 150)
    ├─ Fragment 3: 150 units (skuId: SKU-abc123... - SAME SKU, approvalStatus: pending)
    │  Receipt.listedQuantity: 350/350
    │  Receipt.isFullyListed: true
    ↓
Admin Reviews Listing Requests
    ├─ Admin approves Fragment 1 → approvalStatus: approved, status: active
    ├─ Admin approves Fragment 2 → approvalStatus: approved, status: active
    └─ Admin approves Fragment 3 → approvalStatus: approved, status: active
    ↓
All Fragments Active on Marketplace
    ↓
Items Sell from Individual Fragments
    Fragment 1: listedQuantity increases as sold
    Fragment 2: listedQuantity increases as sold  
    Fragment 3: listedQuantity increases as sold
```

## API Usage Examples

### 1. Create Fragment Listing from Receipt

```bash
# POST /product-listings/from-receipt (First Fragment - 100 units)
curl -X POST http://localhost:3000/product-listings/from-receipt \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "receiptNumber": "RCP-2026-001",
    "quantity": 100
  }'

# Response
{
  "message": "Product listing created successfully from receipt",
  "listing": {
    "_id": "507f...",
    "productId": "507f...",
    "skuId": "SKU-abc123-def456-001-123456",
    "receiptId": "507f...",
    "originalQuantity": 100,
    "availableUnits": 100,
    "listedQuantity": 0,
    "fullyListed": false,
    "status": "active"
  }
}

# POST /product-listings/from-receipt (Second Fragment - 100 units, SAME SKU)
curl -X POST http://localhost:3000/product-listings/from-receipt \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "receiptNumber": "RCP-2026-001",
    "quantity": 100
  }'

# Response (Notice SAME skuId)
{
  "message": "Product listing created successfully from receipt",
  "listing": {
    "_id": "507f999...",
    "productId": "507f...",
    "skuId": "SKU-abc123-def456-001-123456",  // SAME SKU!
    "receiptId": "507f...",                    // SAME Receipt!
    "originalQuantity": 100,
    "availableUnits": 100,
    "listedQuantity": 0,
    "fullyListed": false,
    "status": "active"
  }
}

# POST /product-listings/from-receipt (Third Fragment - 150 units)
# Receipt now fully listed: 100 + 100 + 150 = 350
curl -X POST http://localhost:3000/product-listings/from-receipt \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "receiptNumber": "RCP-2026-001",
    "quantity": 150
  }'
```

### 2. Mark Listing as Fully Listed

```bash
# POST /product-listings/:id/mark-fully-listed
curl -X POST http://localhost:3000/product-listings/507f.../mark-fully-listed \
  -H "Authorization: Bearer <token>"

# Response
{
  "_id": "507f...",
  "skuId": "SKU-abc123-def456-001-123456",
  "status": "fully_listed",
  "fullyListed": true,
  "fullyListedAt": "2026-01-31T10:30:00Z"
}
```

### 3. Update Listed Quantity

```bash
# PATCH /product-listings/:id/update-listed-quantity
curl -X PATCH http://localhost:3000/product-listings/507f.../update-listed-quantity \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "quantitySold": 50
  }'

# Response
{
  "_id": "507f...",
  "skuId": "SKU-abc123-def456-001-123456",
  "originalQuantity": 100,
  "availableUnits": 50,
  "listedQuantity": 50,
  "status": "active"
}
```

## Breaking Changes

1. **Product.sku field removed**
   - Products no longer have SKU field
   - Use Listing.skuId instead

2. **SKU uniqueness**
   - Previously: One SKU per Product (globally unique)
   - Now: One SKU per Receipt (shared across multiple fragment listings)
   - Same product can have multiple SKUs from different receipts
   - Multiple listings can share the same SKU (fragments from same receipt)

3. **Trading symbols**
   - Previously: Symbol = Product.sku (static)
   - Now: Symbol = Listing.skuId (dynamic)
   - Symbols change when receipts are fully listed

4. **Product creation**
   - No longer need to provide SKU when creating products
   - SKU generation removed from product creation flow

5. **API endpoints**
   - `POST /product-listings` now requires receiptId and skuId
   - New endpoints for fully listing and quantity tracking

## Testing Checklist

- [ ] Create product without SKU
- [ ] Create receipt with multiple items (totalQuantity: 350)
- [ ] Generate first fragment listing (quantity: 100) - should create SKU
- [ ] Generate second fragment listing (quantity: 100) - should reuse same SKU
- [ ] Generate third fragment listing (quantity: 150) - should mark receipt as fully_listed
- [ ] Verify all fragment listings have the same skuId
- [ ] Verify receipt.listedQuantity updates correctly (100 → 200 → 350)
- [ ] Attempt to exceed receipt quantity - should fail validation
- [ ] Update listing quantity and verify fragment tracking
- [ ] Mark fragment listing as fully listed
- [ ] Verify trading symbols use correct skuId
- [ ] Test orderbook with new symbol system
- [ ] Verify all indexes are created (including non-unique skuId)
- [ ] Test database migrations

## Rollback Plan

If rollback is needed:
1. Keep old Product.sku field in schema (don't delete)
2. Revert ProductListing schema changes
3. Revert Receipt schema changes
4. Restore old ProductsService methods
5. Update controller endpoints to use old flow
6. Migrate data back if needed

## Performance Considerations

1. **Index usage**: New indexes on skuId, receiptId, and fullyListed improve query performance
2. **Lookup efficiency**: skuId is unique and indexed for fast trading symbol resolution
3. **Receipt tracking**: generatedSkus array enables efficient batch updates
4. **Query patterns**:
   - Find by skuId: O(1) with index
   - Find by receipt: O(n) where n = items in receipt (typically small)
   - Find fully listed: O(n) with index on fullyListed flag

## Future Enhancements

1. **SKU versioning**: Track SKU history across listings
2. **Partial fulfillment**: Better tracking of partially sold receipts
3. **SKU generation strategies**: Custom SKU formats per seller/commodity
4. **Batch operations**: Bulk update quantity and status
5. **Analytics**: Insights on listing-to-sale conversion by receipt
