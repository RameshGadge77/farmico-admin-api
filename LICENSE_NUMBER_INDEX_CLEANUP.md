# License Number Index Cleanup

## Issue Description
The error `E11000 duplicate key error collection: test.licenses index: licenseNumber_1 dup key: { licenseNumber: null }` occurs because:

1. The license schema previously had a `licenseNumber` field with a unique index
2. The `licenseNumber` field was removed from the schema during system simplification
3. MongoDB still has the old index `licenseNumber_1` that expects unique values
4. When creating new licenses, MongoDB tries to index `null` for `licenseNumber`, causing duplicates

## Solution Methods

### Method 1: API Endpoint (Recommended)
Use the built-in cleanup endpoint to remove the old index:

```bash
# Call the cleanup endpoint (requires SUPER_ADMIN role)
curl -X POST http://localhost:5000/licenses/cleanup-indexes \
  -H "Authorization: Bearer <super_admin_jwt_token>" \
  -H "Content-Type: application/json"
```

**Response:**
```json
{
  "success": true,
  "message": "Successfully removed licenseNumber index and cleaned up documents"
}
```

### Method 2: Direct Database Commands
Connect to MongoDB and run these commands:

```javascript
// Connect to your database
use test;  // Replace 'test' with your actual database name

// Drop the problematic index
db.licenses.dropIndex("licenseNumber_1");

// Clean up any existing licenseNumber fields in documents
db.licenses.updateMany(
  { licenseNumber: { $exists: true } },
  { $unset: { licenseNumber: 1 } }
);

// Verify the index has been removed
db.licenses.getIndexes();
```

### Method 3: MongoDB Compass GUI
1. Open MongoDB Compass
2. Connect to your database
3. Navigate to `test` database → `licenses` collection
4. Go to the "Indexes" tab
5. Find the `licenseNumber_1` index
6. Click the trash icon to delete it

## Verification

After cleanup, verify the fix by:

1. **Check indexes:**
```bash
# In MongoDB shell
db.licenses.getIndexes();
```

2. **Test license creation:**
```bash
curl -X POST http://localhost:5000/licenses \
  -H "Authorization: Bearer <jwt_token>" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "seller",
    "price": 99.99,
    "durationInMonths": 12
  }'
```

3. **Check server logs:**
The error should no longer appear when creating licenses.

## Current License Schema
The updated schema no longer includes `licenseNumber`:

```typescript
@Schema({ timestamps: true })
export class License extends Document {
  @Prop({ required: true, enum: LicenseType })
  type: LicenseType;

  @Prop({ required: true, enum: LicenseStatus, default: LicenseStatus.ACTIVE })
  status: LicenseStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ required: true, min: 1 })
  durationInMonths: number;

  @Prop({ required: true })
  issueDate: Date;

  @Prop({ required: false })
  expiryDate: Date;

  @Prop({ type: String, required: false })
  documentUrl: string;

  @Prop({ type: String, required: false })
  notes: string;
}
```

## Current Indexes
After cleanup, the collection should have these indexes:

```javascript
[
  {
    "v": 2,
    "key": { "_id": 1 },
    "name": "_id_"
  },
  {
    "v": 2,
    "key": { "userId": 1 },
    "name": "userId_1"
  },
  {
    "v": 2,
    "key": { "status": 1 },
    "name": "status_1"
  },
  {
    "v": 2,
    "key": { "expiryDate": 1 },
    "name": "expiryDate_1"
  },
  {
    "v": 2,
    "key": { "createdAt": 1, "updatedAt": 1 },
    "name": "createdAt_1_updatedAt_1"
  }
]
```

## Prevention
To prevent similar issues in the future:

1. **Schema Migration Planning**: When removing fields, always consider existing database indexes
2. **Index Management**: Document all custom indexes and their purposes
3. **Environment Consistency**: Ensure development, staging, and production databases are synchronized
4. **Migration Scripts**: Create proper migration scripts for schema changes

## API Endpoints

### New Cleanup Endpoint
- **URL**: `POST /licenses/cleanup-indexes`
- **Auth**: Requires SUPER_ADMIN role
- **Purpose**: Remove old licenseNumber index and clean up documents
- **Response**: Success/failure message

### Existing License Endpoints
All existing license endpoints continue to work normally after cleanup:
- `POST /licenses` - Create license
- `GET /licenses` - List licenses
- `POST /licenses/admin-grant` - Admin grant license
- All other license management endpoints

## Troubleshooting

### If Cleanup Fails
```bash
# Error: "index not found"
# This means the index was already removed - no action needed

# Error: "insufficient privileges"
# Use a SUPER_ADMIN account for the cleanup endpoint

# Error: "collection doesn't exist"
# This is normal if no licenses have been created yet
```

### If Error Persists
1. Check if there are multiple database connections
2. Verify you're cleaning the correct database
3. Restart the application after cleanup
4. Check for any custom application code creating the old index

## Status
✅ **Fixed**: Cleanup endpoint added to handle the licenseNumber index issue  
✅ **Tested**: Server compiles and starts successfully  
✅ **Ready**: System ready for normal license operations
