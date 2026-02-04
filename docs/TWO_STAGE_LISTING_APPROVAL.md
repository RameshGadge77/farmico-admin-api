# Two-Stage Listing Approval Workflow

## Overview

The listing approval process has been split into two stages to streamline seller onboarding and admin review:

1. **Stage 1**: Basic listing information approval
2. **Stage 2**: Media (images, videos, documents) approval

---

## Workflow Flow

### Stage 1: Basic Information Submission

**What the seller provides:**
- `receiptId` - Receipt identifier (string, doesn't need to exist in receipts table)
- `skuId` - SKU created by admin (must exist in SKU table)
- `quantity` - Amount to be listed (number, min: 1)

**Note:** `storageUnit` and `productId` are automatically retrieved from the SKU (set by admin when creating the SKU).

**API Endpoint:**
```
POST /product-listings/stage1
```

**Request Body:**
```json
{
  "receiptId": "RCP-12345",
  "skuId": "SKU-123456-789ABC-001234",
  "quantity": 100
}
```

**Response:**
- Status: `approvalStage: 'pending_stage1'`
- Listing status: `inactive`
- Message: "Listing Stage 1 created successfully. Awaiting admin approval."

---

### Stage 1: Admin Review

**Admin Actions:**

#### Approve Stage 1
```
POST /product-listings/stage1/:id/approve
```

**Effect:**
- `approvalStage` → `approved_stage1`
- Sets `stage1ApprovedBy`, `stage1ApprovedAt`
- Seller can now upload media

#### Reject Stage 1
```
POST /product-listings/stage1/:id/reject
```

**Request Body:**
```json
{
  "listingId": "64abc123def456789012",
  "rejectionReason": "Invalid receipt ID or quantity mismatch"
}
```

**Effect:**
- `approvalStage` → `rejected_stage1`
- Sets `stage1RejectionReason`, `stage1RejectedAt`
- Listing remains `inactive`

---

### Stage 2: Media Upload

**Prerequisites:**
- Stage 1 must be approved (`approvalStage: 'approved_stage1'`)

**What the seller provides:**
- Images (max 8 files)
- Videos (max 4 files)
- Documents (max 10 files)
- Description (optional)
- Quality check flag (optional)
- Best before date (optional)

**API Endpoint:**
```
POST /product-listings/stage2/:id/upload-media
```

**Request (multipart/form-data):**
```
images: [File, File, ...]
videos: [File, ...]
documents: [File, ...]
description: "High quality organic wheat"
qualityCheck: true
bestBefore: "2026-12-31"
```

**Effect:**
- Files uploaded to S3
- `approvalStage` → `pending_stage2`
- Awaiting admin media approval

---

### Stage 2: Admin Review

**Admin Actions:**

#### Approve Stage 2
```
POST /product-listings/stage2/:id/approve
```

**Effect:**
- `approvalStage` → `approved_stage2`
- Sets `stage2ApprovedBy`, `stage2ApprovedAt`
- Listing status → `active` (now live on marketplace)
- Legacy `approvalStatus` → `approved`
- Updates seller inventory

#### Reject Stage 2
```
POST /product-listings/stage2/:id/reject
```

**Request Body:**
```json
{
  "listingId": "64abc123def456789012",
  "rejectionReason": "Images are blurry or documents are invalid"
}
```

**Effect:**
- `approvalStage` → `rejected_stage2`
- Sets `stage2RejectionReason`, `stage2RejectedAt`
- Listing remains `inactive`
- Seller can re-upload media

---

## Approval Stages

| Stage | Status | Description |
|-------|--------|-------------|
| `pending_stage1` | Seller submitted basic info | Awaiting admin approval |
| `approved_stage1` | Admin approved basic info | Seller can upload media |
| `rejected_stage1` | Admin rejected basic info | Listing rejected, seller must fix |
| `pending_stage2` | Seller uploaded media | Awaiting admin media approval |
| `approved_stage2` | Admin approved media | Listing is live on marketplace |
| `rejected_stage2` | Admin rejected media | Seller can re-upload media |

---

## Database Schema Changes

### ProductListing Schema Fields

**Two-Stage Approval Fields:**
```typescript
approvalStage: 'pending_stage1' | 'approved_stage1' | 'rejected_stage1' | 
               'pending_stage2' | 'approved_stage2' | 'rejected_stage2'

// Stage 1
stage1ApprovedBy?: ObjectId (ref: Admin)
stage1ApprovedAt?: Date
stage1RejectionReason?: string
stage1RejectedAt?: Date

// Stage 2
stage2ApprovedBy?: ObjectId (ref: Admin)
stage2ApprovedAt?: Date
stage2RejectionReason?: string
stage2RejectedAt?: Date
```

**Legacy Fields (backward compatibility):**
```typescript
approvalStatus: 'pending' | 'approved' | 'rejected'
approvedBy?: ObjectId
approvedAt?: Date
rejectionReason?: string
rejectedAt?: Date
```

---

## Complete Workflow Example

### 1. Admin Creates SKU
```
POST /products/admin/create-sku
{
  "receiptId": "RCP-12345",
  "productId": "64xyz789abc012345678",
  "storageUnit": "64abc123def456789012",
  "brandName": "Organic Farms"
}
```
Response: `skuId: "SKU-123456-789ABC-001234"`

**Note:** Admin specifies the storage unit when creating the SKU. This ensures all listings for this SKU use the same storage location.

### 2. Seller Creates Stage 1 Listing
```
POST /product-listings/stage1
{
  "receiptId": "RCP-12345",
  "skuId": "SKU-123456-789ABC-001234",
  "quantity": 100
}
```
Status: `pending_stage1`

### 3. Admin Approves Stage 1
```
POST /product-listings/stage1/:id/approve
```
Status: `approved_stage1`

### 4. Seller Uploads Media
```
POST /product-listings/stage2/:id/upload-media
Files: images, videos, documents
```
Status: `pending_stage2`

### 5. Admin Approves Stage 2
```
POST /product-listings/stage2/:id/approve
```
Status: `approved_stage2`, listing is now `active`

---

## Key Differences from Old Flow

### Old (Single-Stage) Flow
1. Seller provides ALL fields (basic info + media)
2. Admin reviews everything at once
3. Approve/reject entire listing

### New (Two-Stage) Flow
1. **Stage 1**: Seller provides only basic mandatory fields
2. Admin reviews and approves basic info
3. **Stage 2**: Seller uploads media
4. Admin reviews and approves media
5. Listing goes live

---

## Benefits

1. **Faster Initial Approval**: Admins can quickly validate basic info without waiting for media
2. **Better UX for Sellers**: Sellers don't waste time uploading media if basic info is wrong
3. **Clearer Process**: Two distinct steps with clear requirements
4. **Flexibility**: Sellers can re-upload media if rejected without restarting entire process
5. **Resource Efficiency**: No unnecessary S3 uploads for listings that fail basic validation

---

## API Endpoints Summary

| Endpoint | Method | Role | Description |
|----------|--------|------|-------------|
| `/product-listings/stage1` | POST | Seller | Create listing (basic info) |
| `/product-listings/stage1/:id/approve` | POST | Admin | Approve Stage 1 |
| `/product-listings/stage1/:id/reject` | POST | Admin | Reject Stage 1 |
| `/product-listings/stage2/:id/upload-media` | POST | Seller | Upload media |
| `/product-listings/stage2/:id/approve` | POST | Admin | Approve Stage 2 |
| `/product-listings/stage2/:id/reject` | POST | Admin | Reject Stage 2 |

---

## Error Handling

- **SKU not found**: `NotFoundException` - Admin must create SKU first
- **SKU inactive**: `BadRequestException` - SKU must be active
- **No license**: `ForbiddenException` - Seller needs active license
- **Wrong stage**: `BadRequestException` - Can't approve/reject wrong stage
- **Not owner**: `ForbiddenException` - Only owner can upload media
- **Already approved**: `BadRequestException` - Can't re-approve

---

## Migration Notes

- Old listings still use legacy `approvalStatus` field
- New listings use `approvalStage` field
- Both systems can coexist during migration
- When Stage 2 is approved, legacy `approvalStatus` is set to 'approved' for compatibility
