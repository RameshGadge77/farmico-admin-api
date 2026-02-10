# Transaction Analytics API

## Overview

The Transaction Analytics API provides time-based analytics for sellers and buyers, including total sales/spending, percentage changes, time-series chart data, and breakdowns by transaction type.

---

## Endpoints

### 1. Seller Analytics

**GET** `/transactions/seller/analytics`

**Authentication:** Required (Seller/User)

**Description:** Get seller's listing analytics with time-based filtering and comparison with previous period.

#### Query Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `filter` | string | No | `today` | Time filter: `today`, `week`, `month`, `custom` |
| `startDate` | string (ISO 8601) | Conditional | - | Required if filter is `custom` |
| `endDate` | string (ISO 8601) | Conditional | - | Required if filter is `custom` |

#### Example Requests

**Today's Analytics:**
```bash
GET /transactions/seller/analytics?filter=today
Authorization: Bearer <token>
```

**This Week:**
```bash
GET /transactions/seller/analytics?filter=week
Authorization: Bearer <token>
```

**This Month:**
```bash
GET /transactions/seller/analytics?filter=month
Authorization: Bearer <token>
```

**Custom Date Range:**
```bash
GET /transactions/seller/analytics?filter=custom&startDate=2024-01-01&endDate=2024-01-31
Authorization: Bearer <token>
```

#### Response Structure

```json
{
  "summary": {
    "totalSales": 1425256.25,
    "totalTransactions": 45,
    "percentageChange": 15.5,
    "comparisonPeriod": "today",
    "previousPeriodSales": 1236310.00
  },
  "chartData": [
    {
      "timestamp": "2024-01-27 08:00",
      "amount": 1368.96,
      "transactionCount": 3
    },
    {
      "timestamp": "2024-01-27 09:00",
      "amount": 2547.80,
      "transactionCount": 5
    },
    {
      "timestamp": "2024-01-27 10:00",
      "amount": 3890.50,
      "transactionCount": 7
    }
  ],
  "topProducts": [
    {
      "productId": "65f1234567890abcdef12345",
      "productName": "Premium Wheat",
      "totalAmount": 250000,
      "totalListings": 15
    },
    {
      "productId": "65f1234567890abcdef12346",
      "productName": "Organic Rice",
      "totalAmount": 180000,
      "totalListings": 12
    }
  ],
  "period": {
    "start": "2024-01-27T00:00:00.000Z",
    "end": "2024-01-27T23:59:59.999Z",
    "filter": "today"
  }
}
```

#### Response Fields

**summary:**
- `totalSales` - Total sales amount in the selected period
- `totalTransactions` - Number of transactions (listings)
- `percentageChange` - Percentage change compared to previous period (positive or negative)
- `comparisonPeriod` - The filter used (today, week, month, custom)
- `previousPeriodSales` - Total sales in the comparison period

**chartData:**
- Array of time-series data points for the chart
- `timestamp` - Time label (hourly for today, daily for week/month)
- `amount` - Total sales at that time
- `transactionCount` - Number of transactions at that time

**topProducts:**
- Top 5 products by sales amount
- `productId` - Product ID
- `productName` - Product name
- `totalAmount` - Total sales for this product
- `totalListings` - Number of listings for this product

**period:**
- `start` - Period start date (ISO 8601)
- `end` - Period end date (ISO 8601)
- `filter` - The filter applied

---

### 2. Buyer Analytics

**GET** `/transactions/buyer/analytics`

**Authentication:** Required (Buyer/User)

**Description:** Get buyer's order and fund analytics with time-based filtering.

#### Query Parameters

Same as Seller Analytics (filter, startDate, endDate)

#### Example Requests

**Today's Analytics:**
```bash
GET /transactions/buyer/analytics?filter=today
Authorization: Bearer <token>
```

**Custom Range:**
```bash
GET /transactions/buyer/analytics?filter=custom&startDate=2024-01-01&endDate=2024-01-31
Authorization: Bearer <token>
```

#### Response Structure

```json
{
  "summary": {
    "totalSpent": 850000.50,
    "orderTotal": 750000.00,
    "fundTotal": 100000.50,
    "totalTransactions": 38,
    "percentageChange": -5.2,
    "comparisonPeriod": "today",
    "previousPeriodSpent": 895789.47
  },
  "chartData": [
    {
      "timestamp": "2024-01-27 08:00",
      "orderAmount": 25000,
      "fundAmount": 0,
      "totalAmount": 25000,
      "transactionCount": 2
    },
    {
      "timestamp": "2024-01-27 09:00",
      "orderAmount": 35000,
      "fundAmount": 50000,
      "totalAmount": 85000,
      "transactionCount": 4
    }
  ],
  "breakdown": {
    "orders": 750000.00,
    "fundsDeposited": 100000.50
  },
  "period": {
    "start": "2024-01-27T00:00:00.000Z",
    "end": "2024-01-27T23:59:59.999Z",
    "filter": "today"
  }
}
```

#### Response Fields

**summary:**
- `totalSpent` - Total amount spent (orders + funds)
- `orderTotal` - Total spent on orders
- `fundTotal` - Total funds deposited
- `totalTransactions` - Number of transactions
- `percentageChange` - Change compared to previous period
- `comparisonPeriod` - Filter applied
- `previousPeriodSpent` - Previous period total

**chartData:**
- Time-series data with breakdown
- `timestamp` - Time label
- `orderAmount` - Amount spent on orders
- `fundAmount` - Amount deposited as funds
- `totalAmount` - Combined total
- `transactionCount` - Number of transactions

**breakdown:**
- `orders` - Total spent on orders
- `fundsDeposited` - Total funds deposited

---

## Filter Behavior

### `today`
- **Period:** From 00:00:00 today to now
- **Comparison:** Same time range yesterday
- **Chart Grouping:** Hourly (e.g., "08:00", "09:00")

### `week`
- **Period:** Last 7 days (including today)
- **Comparison:** Previous 7 days
- **Chart Grouping:** Daily (e.g., "2024-01-20", "2024-01-21")

### `month`
- **Period:** Last 30 days (including today)
- **Comparison:** Previous 30 days
- **Chart Grouping:** Daily

### `custom`
- **Period:** User-specified date range
- **Comparison:** Equal-length period before start date
- **Chart Grouping:** Hourly (if ≤1 day) or Daily (if >1 day)

---

## Use Cases

### 1. Dashboard Widget - Today's Performance

```javascript
// Fetch today's analytics
const response = await fetch('/transactions/seller/analytics?filter=today', {
  headers: { 'Authorization': `Bearer ${token}` }
});
const data = await response.json();

// Display
console.log(`Total Sales: ₹${data.summary.totalSales}`);
console.log(`Change: ${data.summary.percentageChange}%`);
```

### 2. Weekly Trend Chart

```javascript
// Get week data
const response = await fetch('/transactions/seller/analytics?filter=week', {
  headers: { 'Authorization': `Bearer ${token}` }
});
const data = await response.json();

// Plot chart with data.chartData
data.chartData.forEach(point => {
  console.log(`${point.timestamp}: ₹${point.amount}`);
});
```

### 3. Custom Date Range Report

```javascript
// Get custom range
const response = await fetch(
  '/transactions/seller/analytics?filter=custom&startDate=2024-01-01&endDate=2024-01-31',
  { headers: { 'Authorization': `Bearer ${token}` } }
);
const data = await response.json();

// Generate report
console.log(`January Sales: ₹${data.summary.totalSales}`);
console.log(`Top Product: ${data.topProducts[0].productName}`);
```

### 4. Comparison Display

```javascript
const data = await fetchAnalytics('today');
const { totalSales, percentageChange, previousPeriodSales } = data.summary;

const message = percentageChange > 0
  ? `You sold ${percentageChange}% higher than yesterday`
  : `You sold ${Math.abs(percentageChange)}% lower than yesterday`;

console.log(message);
console.log(`Today: ₹${totalSales}`);
console.log(`Yesterday: ₹${previousPeriodSales}`);
```

---

## Chart Integration Examples

### React Chart.js Example

```jsx
import { Line } from 'react-chartjs-2';
import { useEffect, useState } from 'react';

function SalesChart({ filter }) {
  const [chartData, setChartData] = useState(null);

  useEffect(() => {
    fetch(`/transactions/seller/analytics?filter=${filter}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
    .then(res => res.json())
    .then(data => {
      setChartData({
        labels: data.chartData.map(d => d.timestamp),
        datasets: [{
          label: 'Sales',
          data: data.chartData.map(d => d.amount),
          borderColor: 'rgb(75, 192, 192)',
          tension: 0.4
        }]
      });
    });
  }, [filter]);

  if (!chartData) return <div>Loading...</div>;

  return <Line data={chartData} />;
}
```

### Recharts Example

```jsx
import { LineChart, Line, XAxis, YAxis, Tooltip } from 'recharts';

function AnalyticsChart({ data }) {
  return (
    <LineChart width={600} height={300} data={data.chartData}>
      <XAxis dataKey="timestamp" />
      <YAxis />
      <Tooltip 
        content={({ active, payload }) => {
          if (active && payload && payload.length) {
            return (
              <div className="tooltip">
                <p>Total Txn #{payload[0].payload.transactionCount}</p>
                <p>Amount: ₹{payload[0].value}</p>
              </div>
            );
          }
          return null;
        }}
      />
      <Line 
        type="monotone" 
        dataKey="amount" 
        stroke="#82ca9d" 
        strokeWidth={2}
      />
    </LineChart>
  );
}
```

---

## Frontend Filter Component Example

```jsx
function AnalyticsFilter({ onFilterChange }) {
  const [filter, setFilter] = useState('today');
  const [customDates, setCustomDates] = useState({
    startDate: '',
    endDate: ''
  });

  const handleFilterChange = (newFilter) => {
    setFilter(newFilter);
    if (newFilter !== 'custom') {
      onFilterChange(newFilter);
    }
  };

  const handleCustomSubmit = () => {
    onFilterChange('custom', customDates.startDate, customDates.endDate);
  };

  return (
    <div className="filter-buttons">
      <button 
        onClick={() => handleFilterChange('today')}
        className={filter === 'today' ? 'active' : ''}
      >
        Today
      </button>
      <button 
        onClick={() => handleFilterChange('week')}
        className={filter === 'week' ? 'active' : ''}
      >
        Week
      </button>
      <button 
        onClick={() => handleFilterChange('month')}
        className={filter === 'month' ? 'active' : ''}
      >
        Month
      </button>
      <button 
        onClick={() => handleFilterChange('custom')}
        className={filter === 'custom' ? 'active' : ''}
      >
        Custom
      </button>

      {filter === 'custom' && (
        <div className="custom-date-picker">
          <input 
            type="date" 
            value={customDates.startDate}
            onChange={(e) => setCustomDates({
              ...customDates, 
              startDate: e.target.value
            })}
          />
          <input 
            type="date" 
            value={customDates.endDate}
            onChange={(e) => setCustomDates({
              ...customDates, 
              endDate: e.target.value
            })}
          />
          <button onClick={handleCustomSubmit}>Apply</button>
        </div>
      )}
    </div>
  );
}
```

---

## Comparison Logic

The API automatically calculates percentage changes by comparing:

- **Today:** Current day vs. previous day (yesterday)
- **Week:** Last 7 days vs. previous 7 days
- **Month:** Last 30 days vs. previous 30 days
- **Custom:** Your date range vs. equal period before start date

**Formula:**
```
percentageChange = ((current - previous) / previous) * 100
```

**Examples:**
- Current: ₹100,000, Previous: ₹80,000 → +25% (growth)
- Current: ₹80,000, Previous: ₹100,000 → -20% (decline)
- Current: ₹50,000, Previous: ₹0 → +100% (first sales)

---

## Performance Considerations

### Caching Recommendations

For production, consider caching analytics data:

```javascript
// Cache key format: analytics:{userId}:{filter}:{date}
const cacheKey = `analytics:${userId}:today:${today}`;

// Cache for 5-15 minutes depending on filter
- Today: 5 minutes
- Week: 15 minutes
- Month: 30 minutes
- Custom: No cache (or 5 minutes)
```

### Database Indexes

The following indexes optimize analytics queries:

```javascript
// Already created in transaction.schema.ts
- { userId: 1, createdAt: -1 }
- { transactionType: 1, createdAt: -1 }
- { userRole: 1, createdAt: -1 }
```

### Large Datasets

For users with thousands of transactions:
- Chart data is aggregated (not raw transactions)
- Top products limited to 5
- Consider pagination for detailed views

---

## Error Responses

### Invalid Filter
```json
{
  "statusCode": 400,
  "message": "Invalid filter. Must be one of: today, week, month, custom"
}
```

### Missing Custom Dates
```json
{
  "statusCode": 400,
  "message": "Start date and end date are required for custom filter"
}
```

### Invalid Date Format
```json
{
  "statusCode": 400,
  "message": "Invalid date format. Use ISO 8601 (YYYY-MM-DD)"
}
```

### Invalid User ID
```json
{
  "statusCode": 404,
  "message": "Invalid user ID"
}
```

---

## HTTP Request Examples

```http
### Get Today's Seller Analytics
GET http://localhost:3000/transactions/seller/analytics?filter=today
Authorization: Bearer YOUR_TOKEN

### Get This Week's Seller Analytics
GET http://localhost:3000/transactions/seller/analytics?filter=week
Authorization: Bearer YOUR_TOKEN

### Get This Month's Seller Analytics
GET http://localhost:3000/transactions/seller/analytics?filter=month
Authorization: Bearer YOUR_TOKEN

### Get Custom Range Seller Analytics
GET http://localhost:3000/transactions/seller/analytics?filter=custom&startDate=2024-01-01&endDate=2024-01-31
Authorization: Bearer YOUR_TOKEN

### Get Today's Buyer Analytics
GET http://localhost:3000/transactions/buyer/analytics?filter=today
Authorization: Bearer YOUR_TOKEN

### Get Custom Range Buyer Analytics
GET http://localhost:3000/transactions/buyer/analytics?filter=custom&startDate=2024-01-01&endDate=2024-01-31
Authorization: Bearer YOUR_TOKEN
```

---

## Testing Checklist

- [ ] Test all four filters (today, week, month, custom)
- [ ] Verify percentage calculation with known data
- [ ] Check chart data time grouping (hourly vs daily)
- [ ] Verify custom date range validation
- [ ] Test with no transactions (edge case)
- [ ] Test with single transaction
- [ ] Verify top products sorting
- [ ] Check timezone handling
- [ ] Test buyer vs seller data separation
- [ ] Verify authentication works

---

## Summary

The Transaction Analytics API provides:

✅ **Time-based filtering** - Today, Week, Month, Custom
✅ **Percentage comparisons** - Automatic comparison with previous period
✅ **Chart-ready data** - Time-series aggregated data for graphs
✅ **Top performers** - Top 5 products for sellers
✅ **Breakdown analysis** - Orders vs Funds for buyers
✅ **Flexible grouping** - Hourly or daily based on period

Perfect for building:
- Dashboard analytics widgets
- Sales/spending trend charts
- Performance comparison displays
- Top product insights
- Time-based reports

---

**Version:** 1.0.0
**Status:** Production Ready ✅
**Last Updated:** January 2026
