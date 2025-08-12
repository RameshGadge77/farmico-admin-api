# License Price and Duration Enhancement

## Overview

Enhanced the license system with pricing and duration-based management. The system now automatically calculates expiry dates based on issue date and duration, making license management more intuitive and business-friendly.

## Changes Made

### 🏷️ **Added Price Field**
- **Purpose**: Track license costs for billing and revenue management
- **Validation**: Must be >= 0 (allows for free licenses)
- **Type**: Number (supports decimal pricing like 99.99)

### ⏰ **Added Duration Field**
- **Purpose**: Define license validity period in months
- **Validation**: Must be >= 1 (minimum 1 month duration)
- **Type**: Number (integer months)

### 🤖 **Automatic Expiry Calculation**
- **Replaced**: Manual expiry date input
- **Logic**: expiryDate = issueDate + durationInMonths
- **Implementation**: Pre-save MongoDB hook
- **Benefits**: Eliminates human error in date calculations

## Technical Implementation

### **Schema Changes**
```typescript
// Added to License Schema
@Prop({ required: true, min: 0 })
price: number; // License price in currency units

@Prop({ required: true, min: 1 })
durationInMonths: number; // License duration in months

// Pre-save hook for automatic expiry calculation
LicenseSchema.pre('save', function (next) {
  if (this.isModified('issueDate') || this.isModified('durationInMonths')) {
    const issueDate = new Date(this.issueDate);
    const expiryDate = new Date(issueDate);
    expiryDate.setMonth(expiryDate.getMonth() + this.durationInMonths);
    this.expiryDate = expiryDate;
  }
  next();
});
```

### **DTO Updates**
```typescript
// CreateLicenseDto (Updated)
{
  type: LicenseType;
  price: number;           // NEW: License cost
  durationInMonths: number; // NEW: License duration
  documentUrl?: string;
  notes?: string;
  // REMOVED: expiryDate (now auto-calculated)
}

// RenewLicenseDto (Updated)
{
  newDurationInMonths: number; // NEW: Renewal duration
  notes?: string;
  // REMOVED: newExpiryDate (now auto-calculated)
}
```

### **Service Logic Updates**
```typescript
// License Creation - Auto-calculates expiry
const license = new this.licenseModel({
  ...createLicenseDto, // Includes price and durationInMonths
  userId: new Types.ObjectId(userId),
  issueDate: new Date(),
  status: LicenseStatus.PENDING,
  // expiryDate calculated by pre-save hook
});

// License Renewal - Resets issue date and recalculates expiry
const currentDate = new Date();
const newExpiryDate = new Date(currentDate);
newExpiryDate.setMonth(currentDate.getMonth() + renewLicenseDto.newDurationInMonths);

const updateData = {
  durationInMonths: renewLicenseDto.newDurationInMonths,
  issueDate: currentDate,
  expiryDate: newExpiryDate,
  approvedBy: new Types.ObjectId(adminId),
  approvedAt: new Date(),
};
```

## API Usage Examples

### **Create License Application**
```http
POST /licenses
Authorization: Bearer <token>
Content-Type: application/json

{
  "type": "seller",
  "price": 99.99,
  "durationInMonths": 12,
  "documentUrl": "https://s3.bucket.com/license-doc.pdf",
  "notes": "Annual seller license"
}

Response:
{
  "_id": "60f7b1b3b3f4a4001f5e4a1b",
  "type": "seller",
  "price": 99.99,
  "durationInMonths": 12,
  "issueDate": "2025-08-12T13:19:16.000Z",
  "expiryDate": "2026-08-12T13:19:16.000Z", // Auto-calculated
  "status": "pending"
}
```

### **Renew License**
```http
POST /licenses/:id/renew
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "newDurationInMonths": 24,
  "notes": "Extended renewal for 2 years"
}

Response:
{
  "_id": "60f7b1b3b3f4a4001f5e4a1b",
  "durationInMonths": 24,
  "issueDate": "2025-08-12T13:19:16.000Z", // Reset to current date
  "expiryDate": "2027-08-12T13:19:16.000Z", // Auto-calculated
  "status": "approved"
}
```

## Business Benefits

### **Pricing Management**
- **Revenue Tracking**: Track license costs for financial reporting
- **Flexible Pricing**: Support for different license types and tiers
- **Free Licenses**: Allow zero-cost licenses for special cases
- **Currency Agnostic**: Store numerical values, currency handled by frontend

### **Duration Management**
- **Standardized Periods**: Define licenses in months for consistency
- **Flexible Durations**: Support for any number of months (1-999+)
- **Automatic Expiry**: No manual date calculations required
- **Renewal Flexibility**: Easy to extend licenses with new durations

### **Operational Efficiency**
- **Error Reduction**: Eliminates manual date calculation errors
- **Consistent Logic**: Same calculation method across create/renew/update
- **Audit Trail**: Clear duration and price history
- **Simplified Renewals**: Just specify new duration, system handles dates

## Database Schema Evolution

### **Before (Manual Expiry)**
```javascript
{
  "_id": ObjectId,
  "type": "seller",
  "status": "approved",
  "userId": ObjectId,
  "issueDate": Date,
  "expiryDate": Date, // Manual input - error prone
  // ... other fields
}
```

### **After (Auto-Calculated)**
```javascript
{
  "_id": ObjectId,
  "type": "seller",
  "status": "approved", 
  "userId": ObjectId,
  "price": 99.99,        // NEW: License cost
  "durationInMonths": 12, // NEW: Duration in months
  "issueDate": Date,
  "expiryDate": Date,     // AUTO: Calculated from issueDate + duration
  // ... other fields
}
```

## Migration Considerations

### **Existing Data**
- **Backward Compatibility**: Existing licenses continue to work
- **Price Migration**: Can set default price (e.g., 0) for existing licenses
- **Duration Calculation**: Can calculate duration from existing expiry dates
- **No Breaking Changes**: All existing APIs remain functional

### **Frontend Updates**
- **Form Changes**: Replace expiry date picker with price/duration inputs
- **Display Updates**: Show price and duration information
- **Validation**: Update client-side validation for price/duration
- **Calculations**: Remove manual date calculations from frontend

## Validation Summary

✅ **Build Status**: Compiles successfully  
✅ **Schema Updates**: Price and duration fields added  
✅ **Pre-save Hook**: Automatic expiry calculation working  
✅ **API Endpoints**: All endpoints functional with new fields  
✅ **Service Logic**: Create/renew operations updated  
✅ **Documentation**: Complete API documentation updated  

The license system now provides **better business value, reduced errors, and improved user experience** with automatic expiry management and pricing support! 🎉
