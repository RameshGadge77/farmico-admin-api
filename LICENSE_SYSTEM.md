# License System Documentation

## Overview

The license system has been implemented to ensure that users have proper authorization to buy or sell products. Users must obtain and maintain valid licenses for their intended operations. The system is integrated at both the database and service levels for comprehens#### **License Population**: All user queries include license information
- **Complete User Profile**: Admins see full user profile including all licenses with pricing
- **Better Decision Making**: License history and pricing helps in approval decisions

### Service-Level Security
- **Embedded Validation**: License checks are part of business logic
- **Automatic Enforcement**: No risk of missing guard decorators
- **Better Error Messages**: More specific and user-friendly error responses
- **Performance Optimized**: Single database call includes license validation
- **Automatic Expiry Calculation**: No manual date management requiredation.

## System Architecture

### User-License Relationship
- Users have a virtual field `licenses` that automatically populates their license information
- When fetching users, their license data is included in the response
- License validation occurs at the service level before any product operations

### Service-Level License Validation
- License checks are embedded in the business logic of product operations
- No separate guard decorators needed - validation happens automatically
- More robust error handling and user feedback

## License Types

- **SELLER**: Allows users to create and manage product listings
- **BUYER**: Allows users to purchase products from listings
- **BOTH**: Combines both seller and buyer permissions

## License Status

- **PENDING**: License application is awaiting admin approval
- **APPROVED**: License is active and valid
- **REJECTED**: License application was denied
- **EXPIRED**: License has passed its expiry date
- **SUSPENDED**: License has been temporarily revoked

## API Endpoints

### For Users

#### Create License Application
```
POST /licenses
Authorization: Bearer <token>
Content-Type: application/json

{
  "type": "seller" | "buyer" | "both",
  "price": 99.99,
  "durationInMonths": 12,
  "documentUrl": "https://s3.bucket.com/license-document.pdf",
  "notes": "Additional information"
}

Note: expiryDate is automatically calculated from issueDate + durationInMonths
```

#### Get My Licenses
```
GET /licenses/my-licenses
Authorization: Bearer <token>
```

#### Get Active Licenses
```
GET /licenses/active
Authorization: Bearer <token>
```

#### Update License (Only Pending)
```
PATCH /licenses/:id
Authorization: Bearer <token>
Content-Type: application/json

{
  "type": "both",
  "price": 149.99,
  "durationInMonths": 24,
  "notes": "Updated requirements"
}

Note: expiryDate is automatically recalculated when durationInMonths is updated
```

### For Admins

#### Get All Users (with License Information)
```
GET /users?page=1&limit=10
Authorization: Bearer <admin-token>

Response includes user.licenses array with full license details
```

#### Get Single User (with License Information)
```
GET /users/:id
Authorization: Bearer <admin-token>

Response includes user.licenses array with full license details
```

#### Get All Licenses
```
GET /licenses?page=1&limit=10&status=pending&type=seller
Authorization: Bearer <admin-token>
```

#### Approve/Reject License
```
POST /licenses/:id/approve
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "status": "approved" | "rejected",
  "rejectionReason": "Reason for rejection",
  "notes": "Admin notes"
}
```

#### Renew License
```
POST /licenses/:id/renew
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "newDurationInMonths": 12,
  "notes": "License renewed for 1 year"
}

Note: issueDate is reset to current date and expiryDate is automatically calculated
```

#### Get Expiring Licenses
```
GET /licenses/expiring
Authorization: Bearer <admin-token>
```

#### Update Expired Licenses
```
POST /licenses/update-expired
Authorization: Bearer <admin-token>
```

## Product Operations with License Validation

### Create Product Listing (Requires SELLER License)
```
POST /product-listings
Authorization: Bearer <token>
Content-Type: multipart/form-data

{
  "productId": "60f7b1b3b3f4a4001f5e4a1b",
  "availableUnits": 100,
  "pricePerUnit": 25.50,
  "description": "High quality organic spices",
  "images": [file1, file2]
}

Note: License validation happens automatically in the service layer
```

### Purchase Product (Requires BUYER License)
```
POST /product-listings/:id/purchase
Authorization: Bearer <token>
Content-Type: application/json

{
  "quantity": 10,
  "notes": "Urgent delivery required"
}

Note: License validation happens automatically in the service layer
```

### Update/Delete Listing (Requires SELLER License)
```
PATCH /product-listings/:id
DELETE /product-listings/:id
Authorization: Bearer <token>

Note: License validation happens automatically in the service layer
```

## License Validation Flow

### Service-Level Validation
1. **User Action**: User attempts to create/update/delete listing or purchase product
2. **Service Check**: Service automatically validates user's license before processing
3. **License Lookup**: System checks for valid, non-expired license of required type
4. **Business Logic**: If valid, proceed with operation; if invalid, return error
5. **Response**: User receives either success or detailed license error

### Database Integration
1. **User Queries**: All user queries automatically populate license information
2. **Virtual Field**: `user.licenses` contains array of user's licenses
3. **Relationship**: Licenses reference users via `userId` field
4. **Indexing**: Optimized queries with proper database indexes

## Updated Database Schema

### User Collection (Enhanced)
```javascript
{
  "_id": ObjectId,
  "name": String,
  "email": String,
  "password": String,
  "role": String,
  "status": String,
  "approvedBy": ObjectId,
  "approvedAt": Date,
  "rejectionReason": String,
  "licenses": [License], // Virtual field - auto-populated
  "createdAt": Date,
  "updatedAt": Date
}
```

### License Collection
```javascript
{
  "_id": ObjectId,
  "type": "seller",
  "status": "approved",
  "userId": ObjectId,
  "price": 99.99,
  "durationInMonths": 12,
  "issueDate": Date,
  "expiryDate": Date, // Auto-calculated from issueDate + durationInMonths
  "approvedBy": ObjectId,
  "approvedAt": Date,
  "rejectionReason": String,
  "documentUrl": String,
  "notes": String,
  "createdAt": Date,
  "updatedAt": Date
}
```

### ProductListing Collection (Enhanced)
```javascript
{
  "_id": ObjectId,
  "productId": ObjectId,
  "availableUnits": Number,
  "pricePerUnit": Number, // New field for pricing
  "description": String,
  "images": [String],
  "seller": ObjectId,
  "createdBy": ObjectId,
  "status": String,
  "createdAt": Date,
  "updatedAt": Date
}
```

## License Validation Rules

1. **Seller Operations**: Users need an active SELLER or BOTH license to:
   - Create product listings
   - Update their product listings
   - Delete their product listings

2. **Buyer Operations**: Users need an active BUYER or BOTH license to:
   - Purchase products from listings

3. **License Validity**: A license is considered valid if:
   - Status is APPROVED
   - Current date is before expiry date
   - License type matches the required operation (or is BOTH)

4. **Admin Exemption**: Admin and Super Admin roles can perform operations without license checks

5. **Service-Level Enforcement**: All validations happen in service methods, not at controller level

## Error Responses

### Missing License
```json
{
  "statusCode": 403,
  "message": "Valid seller license required to create product listings"
}
```

### Expired License
```json
{
  "statusCode": 403,
  "message": "Valid buyer license required to purchase products"
}
```

### Duplicate License Application
```json
{
  "statusCode": 409,
  "message": "User already has an active or pending seller license"
}
```

## Usage Flow

1. **User Registration**: User registers and gets approved by admin
2. **License Application**: User applies for required license type
3. **Admin Review**: Admin reviews and approves/rejects the application
4. **License Activation**: Approved license becomes active
5. **Product Operations**: User can now perform operations (validation happens automatically)
6. **License Renewal**: Admin can renew licenses before expiry
7. **Automatic Expiry**: System automatically marks expired licenses

## Key Improvements

### Enhanced User Management
- **License Population**: All user queries include license information
- **Complete User Profile**: Admins see full user profile including all licenses
- **Better Decision Making**: License history helps in approval decisions

### Service-Level Security
- **Embedded Validation**: License checks are part of business logic
- **Automatic Enforcement**: No risk of missing guard decorators
- **Better Error Messages**: More specific and user-friendly error responses
- **Performance Optimized**: Single database call includes license validation

### Database Optimization
- **Virtual Fields**: Efficient license population without additional queries
- **Proper Indexing**: Optimized for license lookup performance
- **Relationship Integrity**: Clear foreign key relationships

## Monitoring and Maintenance

- Use `GET /licenses/expiring` to monitor licenses expiring in the next 30 days
- Use `POST /licenses/update-expired` to automatically update expired licenses
- Regular license audits ensure compliance and security
- User profiles show complete license history for better support

## Security Features

- Users can only update their own pending licenses
- Only admins can approve, reject, or renew licenses
- License validation occurs at the service level before business logic
- Expired licenses are automatically detected and blocked
- Complete audit trail of all license operations
