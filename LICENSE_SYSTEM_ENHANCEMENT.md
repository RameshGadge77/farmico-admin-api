# License System Enhancement - New License Types

## Overview
Updated the license system to use three distinct license tiers (Basic, Premium, Enterprise) instead of the previous role-based system (Seller, Buyer, Both). Users can now only have one active license at a time, simplifying license management and business logic.

## Changes Made

### 1. License Schema Updates (`src/licenses/license.schema.ts`)
**Before:**
```typescript
export enum LicenseType {
  SELLER = 'seller',
  BUYER = 'buyer', 
  BOTH = 'both',
}
```

**After:**
```typescript
export enum LicenseType {
  BASIC = 'basic',
  PREMIUM = 'premium',
  ENTERPRISE = 'enterprise',
}
```

### 2. License Service Logic Updates (`src/licenses/licenses.service.ts`)

#### One License Per User Rule
- **`create()`**: Now checks for ANY active license instead of same-type license
- **`adminGrantLicense()`**: Enforces single license rule
- **Error message**: "User already has an active license. Only one license is allowed at a time."

#### Updated License Checking
- **`checkLicense()`**: Now accepts optional `requiredType` parameter
- If no specific type required, checks for any valid license
- Simplified logic removes complex OR conditions

### 3. Product Listings Service Updates (`src/products/product-listings.service.ts`)
Updated all license checks to work with any valid license:

- **`create()`**: Any licensed user can create product listings
- **`update()`**: Any licensed user can update their listings  
- **`remove()`**: Any licensed user can delete their listings
- **`purchase()`**: Any licensed user can purchase products

**Before:**
```typescript
// Check if user has valid seller license
const hasValidLicense = await this.licensesService.checkLicense(
  userId,
  LicenseType.SELLER,
);
```

**After:**
```typescript
// Check if user has any valid license
const hasValidLicense = await this.licensesService.checkLicense(userId);
```

### 4. License Guard Enhancements (`src/common/license.guard.ts`)
Added flexibility for license requirements:

- **`RequiredLicense(type)`**: Requires specific license type
- **`RequiredAnyLicense()`**: Requires any valid license (new)

```typescript
// Require specific license type
@RequiredLicense(LicenseType.PREMIUM)

// Require any valid license
@RequiredAnyLicense()
```

### 5. Migration Support

#### API Endpoints
- **`POST /licenses/migrate-license-types`** (Super Admin only)
  - Migrates existing licenses from old types to new types
  - Returns migration summary with counts

#### Migration Mapping
```typescript
const typeMapping = {
  'seller' → 'basic',
  'buyer' → 'basic', 
  'both' → 'premium'
};
```

#### Standalone Script
- **`migrate-license-types.js`** - Node.js script for database migration
- Can be run independently of the NestJS application
- Provides detailed migration logs and error handling

## Business Logic Changes

### License Tier System
1. **Basic License**: Entry-level access to platform features
2. **Premium License**: Enhanced features and capabilities  
3. **Enterprise License**: Full feature access with advanced functionality

### Single License Rule
- Users can only have one active license at any time
- Creating a new license when one exists will throw a conflict error
- License upgrades/downgrades require expiring current license first

### Universal Platform Access
- Any valid license grants access to core platform features
- Product listing creation, updating, and purchasing available to all licensed users
- Specific feature restrictions can be implemented based on license tier

## API Examples

### Creating Licenses
```bash
# Create Basic License
POST /licenses
{
  "type": "basic",
  "price": 29.99,
  "durationInMonths": 12,
  "documentUrl": "https://example.com/basic-license.pdf"
}

# Admin Grant Premium License
POST /licenses/admin-grant
{
  "userId": "64f123abc...",
  "type": "premium", 
  "price": 79.99,
  "durationInMonths": 12,
  "notes": "Promotional upgrade"
}
```

### Migration
```bash
# Migrate license types
POST /licenses/migrate-license-types
Authorization: Bearer <super-admin-token>

# Response
{
  "success": true,
  "message": "License type migration completed successfully",
  "migratedCount": 150,
  "summary": [
    { "type": "basic", "count": 120 },
    { "type": "premium", "count": 25 },
    { "type": "enterprise", "count": 5 }
  ]
}
```

## Database Migration Steps

### Using API (Recommended)
1. Ensure you have Super Admin access
2. Call migration endpoint:
```bash
curl -X POST http://localhost:5000/licenses/migrate-license-types \
  -H "Authorization: Bearer <super-admin-token>"
```

### Using Standalone Script
1. Update database connection in `migrate-license-types.js`
2. Run: `node migrate-license-types.js`

## Validation Rules

### License Creation
- Users cannot create multiple active licenses
- License type must be one of: basic, premium, enterprise
- Duration must be at least 1 month
- Price must be non-negative

### Product Operations
- Any valid license allows product listing operations
- License must be active and not expired
- User authentication still required

## Benefits

1. **Simplified Business Model**: Clear tier-based pricing structure
2. **Reduced Complexity**: Single license per user eliminates conflicts
3. **Universal Access**: All licensed users can use core platform features
4. **Scalable Tiers**: Easy to add new license types and features
5. **Clean Migration**: Seamless transition from old system

## Backward Compatibility

- Existing API endpoints remain unchanged
- Migration preserves all license data
- User relationships maintained
- activeLicense field continues to work seamlessly

## Notes

- The `activeLicense` field in User schema automatically updates with new system
- Existing license validation logic simplified but maintains security
- Product permissions now universal for licensed users
- License expiration and renewal logic unchanged
