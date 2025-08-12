# Active License Enhancement

## Overview
Added `activeLicense` field to the User schema to provide direct reference to a user's currently active license. This enhancement improves performance and simplifies queries for accessing a user's active license information.

## Changes Made

### 1. User Schema Updates (`src/users/user.schema.ts`)
- Added `activeLicense` field of type `ObjectId` referencing the License collection
- Field is optional (`required: false`) to handle users without active licenses
- Maintains existing virtual `licenses` field for accessing all user licenses

```typescript
@Prop({ type: Types.ObjectId, ref: 'License', required: false })
activeLicense: Types.ObjectId;
```

### 2. License Service Enhancements (`src/licenses/licenses.service.ts`)
Enhanced all license mutation methods to automatically maintain the `activeLicense` field:

- **`create()`**: Sets activeLicense when creating new active licenses
- **`adminGrantLicense()`**: Sets activeLicense when admin grants licenses
- **`update()`**: Updates activeLicense when license status changes
- **`renew()`**: Updates activeLicense when renewing licenses
- **`remove()`**: Recalculates activeLicense when deleting licenses
- **`updateExpiredLicenses()`**: Clears/updates activeLicense for expired licenses

#### Helper Methods Added:
- `updateUserActiveLicense()`: Sets user's activeLicense to specific license
- `clearUserActiveLicense()`: Removes activeLicense from user
- `setMostRecentActiveLicense()`: Finds and sets most recent active license for user

### 3. License DTO Updates (`src/licenses/license.dto.ts`)
- Added `status` field to `UpdateLicenseDto` to allow status updates via API
- Maintains validation with `@IsEnum(LicenseStatus)` and `@IsOptional()`

### 4. Users Service Updates (`src/users/users.service.ts`)
- Updated `findAll()` and `findOne()` to populate activeLicense field
- Added `findOneWithActiveLicense()` method for efficient active license queries

### 5. Migration Support
Created migration utilities to set activeLicense for existing users:

#### API Endpoint:
- `POST /licenses/migrate-active-licenses` (Super Admin only)
- Automatically sets activeLicense for all existing users based on their current active licenses

#### Standalone Script:
- `update-active-licenses.js` - Node.js script for database migration
- Can be run independently of the NestJS application

## Usage Examples

### Getting User with Active License
```typescript
// Via Users Service
const user = await this.usersService.findOneWithActiveLicense(userId);
console.log(user.activeLicense); // Direct license object

// Manual population
const user = await this.userModel.findById(userId).populate('activeLicense');
```

### Checking Active License Status
```typescript
const user = await this.userModel.findById(userId).populate('activeLicense');
if (user.activeLicense && user.activeLicense.status === 'ACTIVE') {
  // User has active license
  console.log(`License expires: ${user.activeLicense.expiryDate}`);
}
```

### API Usage
```bash
# Migrate existing users' activeLicense fields
POST /licenses/migrate-active-licenses
Authorization: Bearer <super-admin-token>

# Get user with active license populated
GET /users/:id
Authorization: Bearer <token>
```

## Benefits

1. **Performance**: Direct reference eliminates need for complex queries to find active licenses
2. **Simplicity**: Single field access instead of filtering through all licenses
3. **Consistency**: Automatically maintained by license service operations
4. **Flexibility**: Maintains existing virtual licenses field for backward compatibility

## Database Migration

### Using API (Recommended)
```bash
curl -X POST http://localhost:3000/licenses/migrate-active-licenses \
  -H "Authorization: Bearer <super-admin-token>"
```

### Using Standalone Script
1. Update database connection in `update-active-licenses.js`
2. Run: `node update-active-licenses.js`

## Notes

- The `activeLicense` field is automatically maintained by the system
- When multiple active licenses exist, the most recently issued one is set as activeLicense
- Field is cleared when user has no active licenses
- Existing virtual `licenses` field remains unchanged for compatibility
- All license operations (create, update, delete, expire) automatically update this field
