# Admin Grant License Feature

## Overview
Admins can now grant licenses to any user with custom duration and settings through a dedicated API endpoint. This feature allows administrative control over license distribution.

## New API Endpoint

### `POST /licenses/admin-grant`

**Description**: Allows admins to grant a license to any user with custom parameters.

**Authorization**: 
- Requires JWT authentication
- Requires ADMIN or SUPER_ADMIN role

**Request Body**:
```json
{
  "userId": "string",         // ID of the user to grant license to
  "type": "seller|buyer|both", // Type of license
  "price": "number",          // License price (minimum: 0)
  "durationInMonths": "number", // Duration in months (minimum: 1)
  "documentUrl": "string",    // Optional: URL to license document
  "notes": "string"           // Optional: Additional notes
}
```

**Response**:
```json
{
  "_id": "license_id",
  "type": "seller",
  "status": "active",
  "userId": "user_id",
  "price": 99.99,
  "durationInMonths": 12,
  "issueDate": "2025-08-12T15:04:31.000Z",
  "expiryDate": "2026-08-12T15:04:31.000Z",
  "documentUrl": "https://example.com/license.pdf",
  "notes": "Business license (Granted by admin: admin_id)",
  "createdAt": "2025-08-12T15:04:31.000Z",
  "updatedAt": "2025-08-12T15:04:31.000Z"
}
```

## Features

### 1. User Validation
- Verifies that the target user exists before granting license
- Returns `404 Not Found` if user doesn't exist

### 2. Duplicate Prevention
- Checks if user already has an active license of the same type
- Returns `409 Conflict` if duplicate license exists

### 3. Admin Tracking
- Automatically appends admin ID to notes field
- Format: `"Your notes (Granted by admin: admin_id)"` or `"Granted by admin: admin_id"`

### 4. Automatic Activation
- Granted licenses are immediately set to `active` status
- No approval workflow needed

### 5. Automatic Expiry Calculation
- Expiry date calculated automatically from issue date + duration
- Uses the same pre-save hook as regular licenses

## Example Usage

### Grant a Seller License
```bash
curl -X POST http://localhost:5000/licenses/admin-grant \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_jwt_token>" \
  -d '{
    "userId": "66b0a1234567890123456789",
    "type": "seller",
    "price": 199.99,
    "durationInMonths": 24,
    "documentUrl": "https://example.com/premium-license.pdf",
    "notes": "Premium seller license for enterprise client"
  }'
```

### Grant a Buyer License with Minimum Duration
```bash
curl -X POST http://localhost:5000/licenses/admin-grant \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_jwt_token>" \
  -d '{
    "userId": "66b0a1234567890123456789",
    "type": "buyer",
    "price": 0,
    "durationInMonths": 1,
    "notes": "Trial buyer license"
  }'
```

### Grant a Universal License
```bash
curl -X POST http://localhost:5000/licenses/admin-grant \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <admin_jwt_token>" \
  -d '{
    "userId": "66b0a1234567890123456789",
    "type": "both",
    "price": 299.99,
    "durationInMonths": 12,
    "notes": "Full marketplace access license"
  }'
```

## Error Responses

### 404 - User Not Found
```json
{
  "statusCode": 404,
  "message": "Target user not found",
  "error": "Not Found"
}
```

### 409 - Duplicate License
```json
{
  "statusCode": 409,
  "message": "User already has an active seller license",
  "error": "Conflict"
}
```

### 400 - Validation Error
```json
{
  "statusCode": 400,
  "message": [
    "userId should not be empty",
    "type must be a valid enum value",
    "price must not be less than 0",
    "durationInMonths must not be less than 1"
  ],
  "error": "Bad Request"
}
```

### 401 - Unauthorized
```json
{
  "statusCode": 401,
  "message": "Unauthorized"
}
```

### 403 - Insufficient Permissions
```json
{
  "statusCode": 403,
  "message": "Forbidden resource",
  "error": "Forbidden"
}
```

## Integration with Existing System

### License Validation
- Granted licenses work with existing `checkLicense()` validation
- Users can immediately use granted licenses for product operations

### License Management
- Granted licenses appear in user's license list (`GET /licenses/my-licenses`)
- Visible in admin license list (`GET /licenses`)
- Can be renewed using existing renewal endpoint

### Expiry Management
- Follows same expiry rules as regular licenses
- Included in expiry checking and auto-update processes

## Use Cases

1. **Enterprise Onboarding**: Quickly grant licenses to business partners
2. **Customer Support**: Resolve license issues by granting replacement licenses
3. **Promotional Campaigns**: Grant special licenses with custom durations
4. **System Migration**: Bulk license assignment during data migration
5. **VIP Treatment**: Grant premium licenses with extended durations

## Security Considerations

1. **Admin Only**: Endpoint restricted to admin roles only
2. **User Validation**: Ensures target user exists before granting
3. **Audit Trail**: Admin ID recorded in license notes for tracking
4. **Input Validation**: All parameters validated according to business rules
5. **Duplicate Prevention**: Prevents creation of duplicate active licenses
