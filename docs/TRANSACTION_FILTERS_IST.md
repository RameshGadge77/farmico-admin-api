# Transaction Filters with IST Timezone Support

## Overview

All transaction listing and analytics APIs now support time-based filtering with **IST (Indian Standard Time - UTC+05:30)** timezone support. This ensures that all dates and times are displayed and filtered according to Indian time.

---

## ✅ APIs with Filter Support

### 1. Seller Listings
**Endpoint:** `GET /transactions/seller/listings`

Returns seller's commodity listings with optional time filters.

### 2. Seller Orders
**Endpoint:** `GET /transactions/seller/orders`

Returns seller's placed orders with optional time filters.

### 3. Buyer Activity
**Endpoint:** `GET /transactions/buyer/activity`

Returns buyer's orders and fund deposits with optional time filters.

### 4. Seller Analytics
**Endpoint:** `GET /transactions/seller/analytics`

Returns aggregated sales analytics (already documented separately).

### 5. Buyer Analytics
**Endpoint:** `GET /transactions/buyer/analytics`

Returns aggregated spending analytics (already documented separately).

---

## 📅 Filter Options

All three listing endpoints support the following filters:

| Filter | Description | Date Range (IST) | Query Parameter |
|--------|-------------|------------------|-----------------|
| **None** | All transactions | All time | No filter parameter |
| **Today** | Today's transactions | 00:00 IST to now | `filter=today` |
| **Week** | Last 7 days | 7 days ago to now | `filter=week` |
| **Month** | Last 30 days | 30 days ago to now | `filter=month` |
| **Custom** | Custom date range | Your specified range | `filter=custom&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` |

---

## 🔍 Query Parameters

### Common Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `page` | number | No | `1` | Page number for pagination |
| `limit` | number | No | `50` | Items per page (max 100) |
| `filter` | string | No | - | Time filter: `today`, `week`, `month`, `custom` |
| `startDate` | string (YYYY-MM-DD) | Conditional | - | Start date (required if filter=custom) |
| `endDate` | string (YYYY-MM-DD) | Conditional | - | End date (required if filter=custom) |

---

## 📊 Example Requests

### Seller Listings

**All Listings (No Filter):**
```bash
GET /transactions/seller/listings?page=1&limit=20
Authorization: Bearer <token>
```

**Today's Listings (IST):**
```bash
GET /transactions/seller/listings?filter=today&page=1&limit=20
Authorization: Bearer <token>
```

**This Week's Listings:**
```bash
GET /transactions/seller/listings?filter=week&page=1&limit=20
Authorization: Bearer <token>
```

**This Month's Listings:**
```bash
GET /transactions/seller/listings?filter=month&page=1&limit=20
Authorization: Bearer <token>
```

**Custom Date Range (January 2024):**
```bash
GET /transactions/seller/listings?filter=custom&startDate=2024-01-01&endDate=2024-01-31&page=1&limit=20
Authorization: Bearer <token>
```

### Seller Orders

**Today's Orders (IST):**
```bash
GET /transactions/seller/orders?filter=today&page=1&limit=20
Authorization: Bearer <token>
```

**This Week's Orders:**
```bash
GET /transactions/seller/orders?filter=week&page=1&limit=20
Authorization: Bearer <token>
```

**Custom Range:**
```bash
GET /transactions/seller/orders?filter=custom&startDate=2024-01-01&endDate=2024-01-31
Authorization: Bearer <token>
```

### Buyer Activity

**Today's Activity (IST):**
```bash
GET /transactions/buyer/activity?filter=today&page=1&limit=20
Authorization: Bearer <token>
```

**This Week's Activity:**
```bash
GET /transactions/buyer/activity?filter=week&page=1&limit=20
Authorization: Bearer <token>
```

**Custom Range:**
```bash
GET /transactions/buyer/activity?filter=custom&startDate=2024-01-15&endDate=2024-01-27
Authorization: Bearer <token>
```

---

## 🌍 IST Timezone Details

### What is IST?
- **Full Name:** Indian Standard Time
- **UTC Offset:** +05:30 (5 hours 30 minutes ahead of UTC)
- **No DST:** India does not observe Daylight Saving Time

### How It Works

All dates and times returned by the API are automatically converted to IST:

**Example:**
```json
{
  "transactions": [
    {
      "_id": "...",
      "createdAt": "2024-01-27T14:30:00.000+05:30",  // IST format
      "updatedAt": "2024-01-27T14:30:00.000+05:30",
      // ... other fields
    }
  ],
  "filter": "today",
  "period": {
    "start": "2024-01-27T00:00:00.000+05:30",  // Start of day in IST
    "end": "2024-01-27T23:59:59.999+05:30",    // Current time in IST
    "timezone": "IST (UTC+05:30)"
  }
}
```

### Date Format
All dates are returned in ISO 8601 format with IST offset:
```
YYYY-MM-DDTHH:mm:ss.sss+05:30
```

Example: `2024-01-27T14:30:00.000+05:30` = January 27, 2024, 2:30 PM IST

---

## 📋 Response Structure

### With Filter Applied

```json
{
  "transactions": [
    {
      "_id": "65f1234567890abcdef12345",
      "userId": {
        "name": "John Doe",
        "email": "john@example.com"
      },
      "transactionType": "COMMODITY_LISTING",
      "amount": 5000,
      "createdAt": "2024-01-27T14:30:00.000+05:30",  // IST
      "updatedAt": "2024-01-27T14:30:00.000+05:30",  // IST
      // ... other populated fields
    }
  ],
  "pagination": {
    "currentPage": 1,
    "totalPages": 5,
    "totalTransactions": 95,
    "hasNext": true,
    "hasPrev": false
  },
  "filter": "today",
  "period": {
    "start": "2024-01-27T00:00:00.000+05:30",
    "end": "2024-01-27T23:59:59.999+05:30"
  }
}
```

### Without Filter (All Time)

```json
{
  "transactions": [...],
  "pagination": {
    "currentPage": 1,
    "totalPages": 10,
    "totalTransactions": 195,
    "hasNext": true,
    "hasPrev": false
  },
  "filter": "all"
  // No period field when filter is not applied
}
```

---

## 🎯 Use Cases

### 1. Dashboard - Today's Activity
Show today's transactions on the dashboard:

```javascript
const response = await fetch(
  '/transactions/seller/listings?filter=today&limit=10',
  { headers: { 'Authorization': `Bearer ${token}` } }
);
const data = await response.json();

// Display today's listings
console.log(`Today's Listings: ${data.pagination.totalTransactions}`);
```

### 2. Weekly Report
Generate a weekly activity report:

```javascript
const response = await fetch(
  '/transactions/seller/orders?filter=week&limit=100',
  { headers: { 'Authorization': `Bearer ${token}` } }
);
const data = await response.json();

// Show week's summary
console.log(`Week: ${data.period.start} to ${data.period.end}`);
console.log(`Total Orders: ${data.pagination.totalTransactions}`);
```

### 3. Custom Date Range Report
Export transactions for a specific period:

```javascript
const startDate = '2024-01-01';
const endDate = '2024-01-31';

const response = await fetch(
  `/transactions/buyer/activity?filter=custom&startDate=${startDate}&endDate=${endDate}&limit=1000`,
  { headers: { 'Authorization': `Bearer ${token}` } }
);
const data = await response.json();

// Export January transactions
exportToCSV(data.transactions);
```

### 4. Filter Selector Component

```jsx
function TransactionList() {
  const [filter, setFilter] = useState('today');
  const [transactions, setTransactions] = useState([]);

  useEffect(() => {
    const endpoint = `/transactions/seller/listings?filter=${filter}&limit=20`;
    fetch(endpoint, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    .then(res => res.json())
    .then(data => setTransactions(data.transactions));
  }, [filter]);

  return (
    <div>
      <div className="filters">
        <button onClick={() => setFilter('today')}>Today</button>
        <button onClick={() => setFilter('week')}>Week</button>
        <button onClick={() => setFilter('month')}>Month</button>
      </div>
      
      {/* Display transactions */}
      {transactions.map(txn => (
        <div key={txn._id}>
          <p>{new Date(txn.createdAt).toLocaleString('en-IN')}</p>
          {/* Display other fields */}
        </div>
      ))}
    </div>
  );
}
```

---

## ⚙️ Technical Implementation

### Date Range Calculation (IST)

The API uses IST-aware date calculations:

**Today Filter:**
- Start: 00:00:00 IST today
- End: Current time IST

**Week Filter:**
- Start: 7 days ago from now
- End: Current time

**Month Filter:**
- Start: 30 days ago from now
- End: Current time

**Custom Filter:**
- Start: User-provided start date (treated as IST)
- End: User-provided end date (treated as IST)

### Database Queries

All queries are performed in UTC (MongoDB default), but:
1. Input dates are converted from IST to UTC for queries
2. Results are converted from UTC to IST before returning
3. Aggregation pipelines use `timezone: '+05:30'` for grouping

### Date Conversion Logic

```javascript
// IST offset: UTC+5:30 = 5.5 * 60 * 60 * 1000 milliseconds
const istOffset = 5.5 * 60 * 60 * 1000;

// Convert UTC to IST
function convertToIST(utcDate) {
  const date = new Date(utcDate);
  const istDate = new Date(date.getTime() + istOffset);
  return istDate.toISOString().replace('Z', '+05:30');
}

// Example:
// UTC: 2024-01-27T09:00:00.000Z
// IST: 2024-01-27T14:30:00.000+05:30
```

---

## 🔒 Security & Validation

### Input Validation
- Date format validated (YYYY-MM-DD)
- Start date must be before end date
- Date range limited to reasonable periods

### Authorization
- Users can only see their own transactions
- JWT authentication required
- Role-based access control enforced

### Error Responses

**Invalid Filter:**
```json
{
  "statusCode": 400,
  "message": "Invalid filter. Must be one of: today, week, month, custom"
}
```

**Missing Custom Dates:**
```json
{
  "statusCode": 400,
  "message": "Start date and end date are required for custom filter"
}
```

**Invalid Date Format:**
```json
{
  "statusCode": 400,
  "message": "Invalid date format. Use YYYY-MM-DD"
}
```

---

## 📱 Frontend Integration

### React Example with Date Picker

```jsx
import { useState } from 'react';
import DatePicker from 'react-datepicker';

function TransactionFilter({ onFilterChange }) {
  const [filter, setFilter] = useState('today');
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);

  const handleQuickFilter = (filterType) => {
    setFilter(filterType);
    onFilterChange(filterType);
  };

  const handleCustomFilter = () => {
    if (startDate && endDate) {
      const start = startDate.toISOString().split('T')[0];
      const end = endDate.toISOString().split('T')[0];
      onFilterChange('custom', start, end);
    }
  };

  return (
    <div className="filter-container">
      <button 
        onClick={() => handleQuickFilter('today')}
        className={filter === 'today' ? 'active' : ''}
      >
        Today
      </button>
      <button 
        onClick={() => handleQuickFilter('week')}
        className={filter === 'week' ? 'active' : ''}
      >
        Week
      </button>
      <button 
        onClick={() => handleQuickFilter('month')}
        className={filter === 'month' ? 'active' : ''}
      >
        Month
      </button>
      
      {filter === 'custom' && (
        <div className="date-picker">
          <DatePicker
            selected={startDate}
            onChange={date => setStartDate(date)}
            selectsStart
            startDate={startDate}
            endDate={endDate}
            placeholderText="Start Date"
          />
          <DatePicker
            selected={endDate}
            onChange={date => setEndDate(date)}
            selectsEnd
            startDate={startDate}
            endDate={endDate}
            minDate={startDate}
            placeholderText="End Date"
          />
          <button onClick={handleCustomFilter}>Apply</button>
        </div>
      )}
    </div>
  );
}
```

### Date Display

```javascript
// Display IST dates in user-friendly format
function formatISTDate(istDateString) {
  const date = new Date(istDateString);
  
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

// Example:
// Input: "2024-01-27T14:30:00.000+05:30"
// Output: "27 Jan 2024, 2:30 PM"
```

---

## 🧪 Testing

### Test Cases

1. **No Filter** - Returns all transactions
2. **Today Filter** - Returns only today's transactions (IST)
3. **Week Filter** - Returns last 7 days
4. **Month Filter** - Returns last 30 days
5. **Custom Filter** - Returns specified range
6. **Invalid Filter** - Returns 400 error
7. **Missing Custom Dates** - Returns 400 error
8. **Timezone Verification** - All dates in IST format

### Test HTTP File

See `docs/SIMPLIFIED_APIs.http` for complete test requests (requests #5a-5h, #10a-10d).

---

## 💡 Tips & Best Practices

### 1. Default Behavior
If no filter is provided, all transactions are returned (no date filtering).

### 2. Performance
- Use filters to limit result sets
- Prefer `today` or `week` for real-time dashboards
- Use `custom` for specific reports

### 3. Pagination
- Always paginate results
- Default limit is 50, max is 100
- Use `hasNext` and `hasPrev` for navigation

### 4. Caching
Consider caching filtered results:
```javascript
// Cache key format: transactions:{userId}:{filter}:{date}
const cacheKey = `transactions:${userId}:today:${currentDate}`;
```

### 5. Date Display
Always display dates in IST to users for consistency.

---

## 📊 Comparison: Listing vs Analytics APIs

| Feature | Listing APIs | Analytics APIs |
|---------|-------------|----------------|
| **Returns** | Individual transactions | Aggregated data |
| **Pagination** | Yes | No |
| **Filters** | today, week, month, custom | today, week, month, custom |
| **Populated Fields** | Full details | Summary only |
| **Use Case** | Transaction history, details | Charts, statistics |
| **Performance** | Moderate | Fast (aggregated) |

**Use Listing APIs when:**
- You need individual transaction details
- Building transaction history tables
- Exporting transaction data

**Use Analytics APIs when:**
- Building charts and graphs
- Showing summary statistics
- Dashboard widgets

---

## 🔄 Migration from Old API

If you were using the old API without filters:

**Before:**
```javascript
GET /transactions/seller/listings?page=1&limit=20
// Returns all transactions, dates in UTC
```

**After (same behavior):**
```javascript
GET /transactions/seller/listings?page=1&limit=20
// Returns all transactions, dates in IST
// No breaking changes, just added IST conversion
```

**New (with filter):**
```javascript
GET /transactions/seller/listings?filter=today&page=1&limit=20
// Returns only today's transactions, dates in IST
```

---

## ✅ Summary

The transaction APIs now support:

✅ **Time Filters** - Today, Week, Month, Custom
✅ **IST Timezone** - All dates in Indian Standard Time
✅ **Flexible Filtering** - Optional, backwards compatible
✅ **Period Information** - Returns applied filter details
✅ **Consistent Format** - ISO 8601 with +05:30 offset

Perfect for building:
- Transaction history pages with filters
- Dashboard widgets showing recent activity
- Date range reports
- Time-based analytics

---

**Version:** 1.0.0
**Status:** Production Ready ✅
**Last Updated:** January 2026
**Timezone:** IST (UTC+05:30)
