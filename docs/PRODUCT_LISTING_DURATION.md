# Product Listing Duration Feature

## Overview
Product listings now support **start and end dates** to define the duration for which a listing is active. This enables automatic expiration tracking and notifications.

## New Fields Added

### Schema Fields
- `startDate`: Optional Date - When the listing becomes active
- `endDate`: Optional Date - When the listing expires
- Both fields are optional and can be null

### Example Request
```json
{
  "productId": "64f123456789abcdef012345",
  "storageUnit": "64f123456789abcdef012346",
  "availableUnits": 100,
  "description": "Fresh organic apples",
  "startDate": "2025-10-03T00:00:00.000Z",
  "endDate": "2025-10-10T23:59:59.000Z"
}
```

## New API Endpoints

### 1. Get Expired Listings
**GET** `/product-listings/expired`
- **Access**: Admin only
- **Description**: Returns all listings that have passed their end date
- **Response**: Array of expired listings with product and seller details

### 2. Get Listings Expiring Soon  
**GET** `/product-listings/expiring-soon?days=7`
- **Access**: Admin and Users
- **Description**: Returns listings expiring within specified days (default: 7)
- **Query Parameters**:
  - `days` (optional): Number of days to look ahead (default: 7)

### 3. Enhanced Filtering
**GET** `/product-listings?expired=true`
- **New filter parameters**:
  - `startDate`: Filter by start date
  - `endDate`: Filter by end date  
  - `expired`: Boolean to show only expired (true) or active (false) listings

## Service Methods Added

### `getExpiredListings()`
Returns all expired active listings for notifications.

### `getListingsExpiringWithinDays(days)`
Returns listings expiring within the specified number of days.

### `isListingExpired(listing)`
Utility method to check if a specific listing is expired.

### `getDaysUntilExpiration(listing)`
Returns the number of days until a listing expires (or null if no end date).

## Frontend Integration

### UI Notifications
```javascript
// Check for expired listings
const expiredListings = await fetch('/api/product-listings/expired');

// Check for listings expiring in 3 days
const expiringSoon = await fetch('/api/product-listings/expiring-soon?days=3');

// Show notification badge
if (expiredListings.length > 0) {
  showNotification(`${expiredListings.length} listings have expired`);
}
```

### Visual Indicators
```javascript
// Add visual indicators based on expiration status
const getDaysUntilExpiration = (endDate) => {
  if (!endDate) return null;
  const now = new Date();
  const end = new Date(endDate);
  return Math.ceil((end - now) / (1000 * 60 * 60 * 24));
};

// Color coding
const getExpirationStatus = (listing) => {
  const days = getDaysUntilExpiration(listing.endDate);
  if (days === null) return 'no-expiry';
  if (days < 0) return 'expired';
  if (days <= 3) return 'expiring-soon';
  if (days <= 7) return 'expiring-this-week';
  return 'active';
};
```

## Database Considerations

### Migration
No migration required - new fields are optional and will be `null` for existing listings.

### Indexing
Consider adding indexes for performance:
```javascript
// MongoDB indexes for better query performance
db.productlistings.createIndex({ "endDate": 1, "status": 1 });
db.productlistings.createIndex({ "startDate": 1, "endDate": 1 });
```

## Notifications Strategy

### Daily Cron Jobs
```javascript
// Example: Daily check for expired listings
const notifyExpiredListings = async () => {
  const expired = await productListingService.getExpiredListings();
  const expiringSoon = await productListingService.getListingsExpiringWithinDays(3);
  
  // Send notifications to sellers
  expired.forEach(listing => {
    sendNotification(listing.seller, `Your listing "${listing.productId.name}" has expired`);
  });
  
  expiringSoon.forEach(listing => {
    const days = getDaysUntilExpiration(listing);
    sendNotification(listing.seller, `Your listing expires in ${days} days`);
  });
};
```

## Benefits

1. **Automatic Expiration Tracking**: No manual monitoring needed
2. **Proactive Notifications**: Warn users before listings expire
3. **Better Inventory Management**: Remove expired listings from active trading
4. **Enhanced User Experience**: Clear visibility of listing lifecycle
5. **Flexible Duration**: Optional fields don't break existing functionality

## Usage Examples

### Create Listing with 30-day Duration
```json
{
  "productId": "...",
  "storageUnit": "...",
  "availableUnits": 500,
  "startDate": "2025-10-03T00:00:00Z",
  "endDate": "2025-11-02T23:59:59Z"
}
```

### Create Listing without Expiration
```json
{
  "productId": "...",
  "storageUnit": "...",
  "availableUnits": 500
  // No startDate/endDate = never expires
}
```

This feature provides flexible duration management while maintaining backward compatibility with existing listings.