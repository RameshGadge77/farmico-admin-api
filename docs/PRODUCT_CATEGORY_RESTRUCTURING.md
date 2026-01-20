# Product Category & SKU Restructuring Guide

## Overview

The product and SKU flow has been restructured to separate product categories from attributes. This allows for a more flexible system where:

1. **Product Categories** are created first (e.g., "Clove") - these are NOT SKUs
2. **SKUs** are created by combining a product category with specific attributes
3. **Listings** remain the same - sellers create listings for specific SKUs

## New Flow

### Previous Flow:
```
Product (with attributes embedded) → SKU → Listings
```

### New Flow:
```
Product Category (base product like "clove") → 
  + Attributes (category, packaging, quality) → 
    SKU → 
      Listings
```

## Database Schema Changes

### 1. New Schema: ProductCategory

**File**: `src/products/schemas/product-category.schema.ts`

```typescript
{
  name: string,           // e.g., "Clove", "Rice", "Wheat"
  description?: string,
  images?: string[],
  isActive: boolean,
  createdBy: ObjectId,
  updatedBy: ObjectId
}
```

### 2. Updated Schema: Product

**File**: `src/products/schemas/product.schema.ts`

**Added field**:
- `productCategory: ObjectId` - Reference to ProductCategory

**Existing fields** (still required):
- `category: ObjectId` - Reference to ProductAttribute (category type)
- `packagingUnit: ObjectId` - Reference to ProductAttribute (packaging type)
- `qualityType: ObjectId` - Reference to ProductAttribute (quality type)
- `sku: string` - Generated automatically
- `name: string`
- `lowestTradeableUnit: number`
- `images: string[]`
- `createdBy: ObjectId`

## API Endpoints

### Product Categories

#### Create Product Category
```http
POST /product-categories
Authorization: Bearer <admin_token>
Content-Type: multipart/form-data

Body:
{
  "name": "Clove",
  "description": "Aromatic spice",
  "isActive": true
}
Files: images (optional, up to 5)
```

#### Get All Product Categories
```http
GET /product-categories?page=1&limit=10&search=clove&isActive=true
```

#### Get Product Category by ID
```http
GET /product-categories/:id
```

#### Update Product Category
```http
PUT /product-categories/:id
Authorization: Bearer <admin_token>
Content-Type: multipart/form-data

Body:
{
  "name": "Clove (Updated)",
  "description": "Updated description",
  "isActive": true
}
Files: images (optional)
```

#### Delete Product Category (Soft Delete)
```http
DELETE /product-categories/:id
Authorization: Bearer <admin_token>
```

#### Hard Delete Product Category
```http
DELETE /product-categories/:id/hard
Authorization: Bearer <super_admin_token>
```

### Products (SKUs)

#### Create Product (SKU)
```http
POST /products
Authorization: Bearer <admin_token>
Content-Type: multipart/form-data

Body:
{
  "name": "Clove - Organic - 1kg - Grade A",
  "productCategory": "507f1f77bcf86cd799439011",  // NEW: Required
  "category": "507f1f77bcf86cd799439012",         // Existing: Still required (e.g., Spice)
  "packagingUnit": "507f1f77bcf86cd799439013",    // Existing: Still required (e.g., Kilogram)
  "qualityType": "507f1f77bcf86cd799439014",      // Existing: Still required (e.g., Grade A)
  "lowestTradeableUnit": 1,
  "sku": "CLO-SP-KG-A-001"  // Optional, auto-generated if not provided
}
Files: images (optional)
```

## SKU Generation Format

SKUs are now generated using the following format:

```
<PRODUCT_CATEGORY>-<CATEGORY>-<PACKAGING>-<QUALITY>-<NUMBER>
```

**Example**:
- Product Category: "Clove" → CLO (3 chars)
- Category: "Spice" → SP (2 chars)
- Packaging: "Kilogram" → KG (2 chars)
- Quality: "A Grade" → A (1 char)
- Sequential Number: 001

**Result**: `CLO-SP-KG-A-001`

## Migration Steps

### For Existing Databases:

1. **Create Product Categories**
   - Extract unique product names/types from existing products
   - Create ProductCategory entries for each unique product type

2. **Update Existing Products**
   - Add `productCategory` field to existing products
   - Link each product to its appropriate ProductCategory

3. **Update SKU Format** (Optional)
   - Regenerate SKUs using the new format
   - Or keep existing SKUs and only use new format for new products

### Example Migration Script:

```typescript
// 1. Create product categories from unique product names
const uniqueProductNames = await Product.distinct('name');
for (const name of uniqueProductNames) {
  await ProductCategory.create({
    name: name.split('-')[0].trim(), // Extract base name
    isActive: true,
    createdBy: adminId
  });
}

// 2. Link products to categories
const products = await Product.find();
for (const product of products) {
  const baseName = product.name.split('-')[0].trim();
  const category = await ProductCategory.findOne({ name: baseName });
  if (category) {
    product.productCategory = category._id;
    await product.save();
  }
}
```

## Code Changes Summary

### New Files Created:
1. `src/products/schemas/product-category.schema.ts`
2. `src/products/dto/product-category.dto.ts`
3. `src/products/product-category.service.ts`
4. `src/products/product-category.controller.ts`

### Modified Files:
1. `src/products/schemas/product.schema.ts` - Added `productCategory` field
2. `src/products/dto/product.dto.ts` - Added `productCategory` to DTOs
3. `src/products/products.service.ts` - Updated SKU generation logic
4. `src/products/products.module.ts` - Registered new schemas and services

## Example Usage

### 1. Create a Product Category (Base Product)
```bash
curl -X POST http://localhost:3000/product-categories \
  -H "Authorization: Bearer <token>" \
  -F "name=Clove" \
  -F "description=Aromatic spice used in cooking"
```

Response:
```json
{
  "_id": "507f1f77bcf86cd799439011",
  "name": "Clove",
  "description": "Aromatic spice used in cooking",
  "isActive": true,
  "createdBy": "...",
  "createdAt": "2026-01-20T..."
}
```

### 2. Create SKUs by Combining Category + Attributes

**SKU 1: Clove + Organic + 1kg + Grade A**
```bash
curl -X POST http://localhost:3000/products \
  -H "Authorization: Bearer <token>" \
  -F "name=Clove - Organic - 1kg - Grade A" \
  -F "productCategory=507f1f77bcf86cd799439011" \
  -F "category=<spice_category_id>" \
  -F "packagingUnit=<kilogram_id>" \
  -F "qualityType=<grade_a_id>" \
  -F "lowestTradeableUnit=1"
```

Generated SKU: `CLO-SP-KG-A-001`

**SKU 2: Clove + Organic + 500g + Grade B**
```bash
curl -X POST http://localhost:3000/products \
  -H "Authorization: Bearer <token>" \
  -F "name=Clove - Organic - 500g - Grade B" \
  -F "productCategory=507f1f77bcf86cd799439011" \
  -F "category=<spice_category_id>" \
  -F "packagingUnit=<gram_id>" \
  -F "qualityType=<grade_b_id>" \
  -F "lowestTradeableUnit=500"
```

Generated SKU: `CLO-SP-GR-B-001`

### 3. Sellers Create Listings (No Change)

Sellers continue to create listings for specific SKUs as before:

```bash
curl -X POST http://localhost:3000/products/listings \
  -H "Authorization: Bearer <seller_token>" \
  -d '{
    "productId": "<sku_id>",
    "storageUnit": "<storage_unit_id>",
    "availableUnits": 100,
    "description": "Fresh organic cloves"
  }'
```

## Benefits of New Structure

1. **Separation of Concerns**: Product categories (like "Clove") are separate from their attributes
2. **Flexible SKU Generation**: Multiple SKUs can be created from one product category with different attributes
3. **Better Organization**: Easier to manage product hierarchies
4. **Scalability**: Easy to add new attributes without changing product categories
5. **Clearer Product Taxonomy**: Product Category → Attributes → SKU → Listing

## Backward Compatibility

- The `category`, `packagingUnit`, and `qualityType` fields are still required in the Product schema
- Existing product listing flow remains unchanged
- Old SKU format can coexist with new format if needed
- All existing APIs continue to work with the addition of the `productCategory` field

## Notes

- Product categories should be created before creating SKUs
- SKUs are automatically generated based on the combination of product category + attributes
- The listing flow remains exactly the same - sellers create listings for specific SKUs
- Admin users can manage product categories through the new endpoints
