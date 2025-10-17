# Storage Unit CRUD APIs - Complete Documentation

## Overview
This document provides comprehensive examples and documentation for all Storage Unit CRUD operations in the Farmico Admin API.

**Base URL**: `http://localhost:5000/storage-units`

**Authentication**: All endpoints require JWT authentication with appropriate admin roles.

**Important**: `skuId` fields in all examples reference actual product `_id` values from your products collection. Each product entry represents a unique SKU.

---

## 1. Create Storage Unit

### POST `/storage-units`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Request Body**:
```json
{
  "type": "warehouse",
  "address": {
    "line1": "Plot No. 123, Industrial Area",
    "line2": "Sector 15",
    "city": "Gurgaon",
    "state": "Haryana",
    "country": "India",
    "postalCode": "122001"
  },
  "contactEmail": "warehouse001@farmico.com",
  "contactNumber": "+91-9876543210",
  "geoLocation": {
    "type": "Point",
    "coordinates": [77.2090, 28.6139]
  },
  "manager": {
    "name": "John Doe",
    "contactEmail": "john.doe@farmico.com",
    "contactNumber": "+91-9876543211"
  },
  "capacity": {
    "unit": "cubic_meters",
    "total": 1000
  },
  "supportedSkus": [
    {
      "skuId": "64f123456789abcdef012001"
    },
    {
      "skuId": "64f123456789abcdef012002",
      "maxQuantity": 300
    }
  ],
  "dispatchPartners": [
    {
      "name": "BlueDart Express",
      "contactEmail": "support@bluedart.com",
      "contactNumber": "+91-1800-123-4567",
      "partnerId": "BD_001"
    }
  ]
}
```

**Success Response (201)**:
```json
{
  "statusCode": 201,
  "message": "Storage unit created successfully",
  "data": {
    "_id": "64f123456789abcdef012345",
    "storeId": "WH_20240901_001",
    "type": "warehouse",
    "address": {
      "line1": "Plot No. 123, Industrial Area",
      "line2": "Sector 15",
      "city": "Gurgaon",
      "state": "Haryana",
      "country": "India",
      "postalCode": "122001"
    },
    "contactEmail": "warehouse001@farmico.com",
    "contactNumber": "+91-9876543210",
    "geoLocation": {
      "type": "Point",
      "coordinates": [77.2090, 28.6139]
    },
    "manager": {
      "name": "John Doe",
      "contactEmail": "john.doe@farmico.com",
      "contactNumber": "+91-9876543211"
    },
    "capacity": {
      "unit": "cubic_meters",
      "total": 1000
    },
    "supportedSkus": [
      {
        "skuId": "64f123456789abcdef012001"
      }
    ],
    "dispatchPartners": [
      {
        "name": "BlueDart Express",
        "contactEmail": "support@bluedart.com",
        "contactNumber": "+91-1800-123-4567",
        "partnerId": "BD_001"
      }
    ],
    "createdAt": "2024-09-01T10:00:00.000Z",
    "updatedAt": "2024-09-01T10:00:00.000Z"
  }
}
```

**Error Response (400)**:
```json
{
  "statusCode": 400,
  "message": "Storage unit with storeId WH_20240901_001 already exists",
  "data": null
}
```

---

## 2. Get All Storage Units

### GET `/storage-units?page=1&limit=10`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Query Parameters**:
- `page` (optional): Page number (default: 1)
- `limit` (optional): Items per page (default: 10)

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage units retrieved successfully",
  "data": [
    {
      "_id": "64f123456789abcdef012345",
      "storeId": "STORE_WH_001",
      "type": "warehouse",
      "address": {
        "line1": "Plot No. 123, Industrial Area",
        "city": "Gurgaon",
        "country": "India"
      },
      "capacity": {
        "unit": "cubic_meters",
        "total": 1000
      },
      "createdAt": "2024-09-01T10:00:00.000Z"
    }
  ],
  "pagination": {
    "total": 25,
    "page": 1,
    "limit": 10,
    "totalPages": 3
  }
}
```

---

## 3. Get Storage Units by Type

### GET `/storage-units/type/warehouse?page=1&limit=5`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Path Parameters**:
- `type`: Storage unit type (`warehouse`, `cold_storage`, or `general_storage`)

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage units of type 'warehouse' retrieved successfully",
  "data": [
    {
      "_id": "64f123456789abcdef012345",
      "storeId": "STORE_WH_001",
      "type": "warehouse",
      "capacity": {
        "unit": "cubic_meters",
        "total": 1000
      }
    }
  ],
  "pagination": {
    "total": 15,
    "page": 1,
    "limit": 5,
    "totalPages": 3
  }
}
```

---

## 4. Find Nearby Storage Units

### GET `/storage-units/nearby?lng=77.2090&lat=28.6139&maxDistance=5000`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Query Parameters**:
- `lng`: Longitude (required)
- `lat`: Latitude (required)
- `maxDistance`: Maximum distance in meters (optional, default: 10000)

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Nearby storage units retrieved successfully",
  "data": [
    {
      "_id": "64f123456789abcdef012345",
      "storeId": "STORE_WH_001",
      "type": "warehouse",
      "geoLocation": {
        "type": "Point",
        "coordinates": [77.2090, 28.6139]
      },
      "address": {
        "city": "Gurgaon",
        "state": "Haryana"
      }
    }
  ],
  "location": {
    "longitude": 77.2090,
    "latitude": 28.6139,
    "maxDistance": 5000
  }
}
```

---

## 5. Get Storage Statistics

### GET `/storage-units/stats`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage statistics retrieved successfully",
  "data": {
    "totalUnits": 25,
    "byType": [
      {
        "type": "warehouse",
        "count": 18,
        "totalCapacity": 15000,
        "averageCapacity": 833.33
      },
      {
        "type": "cold_storage",
        "count": 7,
        "totalCapacity": 3500,
        "averageCapacity": 500.00
      }
    ]
  }
}
```

---

## 6. Get Storage Unit by Store ID

### GET `/storage-units/store/STORE_WH_001`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage unit retrieved successfully",
  "data": {
    "_id": "64f123456789abcdef012345",
    "storeId": "STORE_WH_001",
    "type": "warehouse",
    "address": {
      "line1": "Plot No. 123, Industrial Area",
      "line2": "Sector 15",
      "city": "Gurgaon",
      "state": "Haryana",
      "country": "India",
      "postalCode": "122001"
    },
    "manager": {
      "name": "John Doe",
      "contactEmail": "john.doe@farmico.com",
      "contactNumber": "+91-9876543211"
    },
    "capacity": {
      "unit": "cubic_meters",
      "total": 1000
    },
    "supportedSkus": [
      {
        "skuId": "64f123456789abcdef012001"
      }
    ],
    "createdAt": "2024-09-01T10:00:00.000Z",
    "updatedAt": "2024-09-01T10:00:00.000Z"
  }
}
```

---

## 7. Get Storage Unit by ID

### GET `/storage-units/64f123456789abcdef012345`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage unit retrieved successfully",
  "data": {
    "_id": "64f123456789abcdef012345",
    "storeId": "STORE_WH_001",
    "type": "warehouse",
    "address": {
      "line1": "Plot No. 123, Industrial Area",
      "city": "Gurgaon",
      "country": "India"
    },
    "geoLocation": {
      "type": "Point",
      "coordinates": [77.2090, 28.6139]
    },
    "capacity": {
      "unit": "cubic_meters",
      "total": 1000
    }
  }
}
```

**Error Response (404)**:
```json
{
  "statusCode": 404,
  "message": "Storage unit with ID 64f123456789abcdef012345 not found",
  "data": null
}
```

---

## 8. Update Storage Unit

### PATCH `/storage-units/64f123456789abcdef012345`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Request Body** (partial update):
```json
{
  "contactEmail": "updated.warehouse001@farmico.com",
  "capacity": {
    "unit": "cubic_meters",
    "total": 1200
  },
  "manager": {
    "name": "Jane Smith",
    "contactEmail": "jane.smith@farmico.com",
    "contactNumber": "+91-9876543212"
  }
}
```

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage unit updated successfully",
  "data": {
    "_id": "64f123456789abcdef012345",
    "storeId": "STORE_WH_001",
    "type": "warehouse",
    "contactEmail": "updated.warehouse001@farmico.com",
    "capacity": {
      "unit": "cubic_meters",
      "total": 1200
    },
    "manager": {
      "name": "Jane Smith",
      "contactEmail": "jane.smith@farmico.com",
      "contactNumber": "+91-9876543212"
    },
    "updatedAt": "2024-09-01T12:00:00.000Z"
  }
}
```

---

## 9. Delete Storage Unit

### DELETE `/storage-units/64f123456789abcdef012345`

**Required Roles**: `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Storage unit with ID 64f123456789abcdef012345 has been successfully deleted",
  "data": {
    "_id": "64f123456789abcdef012345",
    "storeId": "STORE_WH_001",
    "type": "warehouse"
  }
}
```

---

## 10. Add Supported SKU

### POST `/storage-units/64f123456789abcdef012345/skus`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Request Body**:
```json
{
  "skuId": "64f123456789abcdef012003"
}
```

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "SKU added successfully to storage unit",
  "data": {
    "_id": "64f123456789abcdef012345",
    "supportedSkus": [
      {
        "skuId": "64f123456789abcdef012001"
      },
      {
        "skuId": "64f123456789abcdef012003"
      }
    ]
  }
}
```

---

## 11. Remove Supported SKU

### DELETE `/storage-units/64f123456789abcdef012345/skus/64f123456789abcdef012003`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "SKU removed successfully from storage unit",
  "data": {
    "_id": "64f123456789abcdef012345",
    "supportedSkus": [
      {
        "skuId": "64f123456789abcdef012001"
      }
    ]
  }
}
```

---

## 12. Add Dispatch Partner

### POST `/storage-units/64f123456789abcdef012345/dispatch-partners`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Request Body**:
```json
{
  "name": "FedEx Express",
  "contactEmail": "support@fedex.com",
  "contactNumber": "+91-1800-222-333",
  "partnerId": "FEDEX_001"
}
```

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Dispatch partner added successfully to storage unit",
  "data": {
    "_id": "64f123456789abcdef012345",
    "dispatchPartners": [
      {
        "name": "BlueDart Express",
        "partnerId": "BD_001"
      },
      {
        "name": "FedEx Express",
        "contactEmail": "support@fedex.com",
        "contactNumber": "+91-1800-222-333",
        "partnerId": "FEDEX_001"
      }
    ]
  }
}
```

---

## 13. Remove Dispatch Partner

### DELETE `/storage-units/64f123456789abcdef012345/dispatch-partners/FEDEX_001`

**Required Roles**: `ADMIN`, `SUPER_ADMIN`

**Success Response (200)**:
```json
{
  "statusCode": 200,
  "message": "Dispatch partner removed successfully from storage unit",
  "data": {
    "_id": "64f123456789abcdef012345",
    "dispatchPartners": [
      {
        "name": "BlueDart Express",
        "partnerId": "BD_001"
      }
    ]
  }
}
```

---

## cURL Examples

### 1. Create Storage Unit
```bash
curl -X POST "http://localhost:5000/storage-units" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "type": "cold_storage",
    "address": {
      "line1": "Cold Storage Complex",
      "city": "Mumbai",
      "country": "India"
    },
    "capacity": {
      "unit": "cubic_meters",
      "total": 800
    }
  }'
```

### 1b. Create Storage Unit with Custom Store ID
```bash
curl -X POST "http://localhost:5000/storage-units" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "storeId": "CUSTOM_STORE_001",
    "type": "cold_storage",
    "address": {
      "line1": "Cold Storage Complex",
      "city": "Mumbai",
      "country": "India"
    },
    "capacity": {
      "unit": "cubic_meters",
      "total": 800
    }
  }'
```

### 2. Get All Storage Units
```bash
curl -X GET "http://localhost:5000/storage-units?page=1&limit=5" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 3. Find Nearby Storage Units
```bash
curl -X GET "http://localhost:5000/storage-units/nearby?lng=77.2090&lat=28.6139&maxDistance=10000" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### 4. Update Storage Unit
```bash
curl -X PATCH "http://localhost:5000/storage-units/64f123456789abcdef012345" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "capacity": {
      "unit": "cubic_meters",
      "total": 1500
    }
  }'
```

### 5. Add SKU Support
```bash
curl -X POST "http://localhost:5000/storage-units/64f123456789abcdef012345/skus" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "skuId": "64f123456789abcdef012004"
  }'
```

---

## Error Codes

| Status Code | Description |
|-------------|-------------|
| 200 | Success |
| 201 | Created |
| 400 | Bad Request (validation error, duplicate storeId) |
| 401 | Unauthorized (invalid JWT token) |
| 403 | Forbidden (insufficient role permissions) |
| 404 | Not Found (storage unit not found) |
| 409 | Conflict (duplicate storeId or SKU) |
| 500 | Internal Server Error |

---

## Validation Rules

### SKU Reference Information:
- `skuId`: Must reference an existing product `_id` from the products collection
- Each product in the products table represents a unique SKU
- `maxQuantity`: Optional field to limit how much of this SKU can be stored in this unit
- If `maxQuantity` is not specified, there's no quantity restriction for that SKU

### Required Fields for Creation:
- `type`: Must be "warehouse", "cold_storage", or "general_storage"
- `address.line1`: Required string
- `address.city`: Required string
- `address.country`: Required string
- `capacity.total`: Required positive number
- `capacity.unit`: Must be one of: "kg", "liters", "cubic_meters", "units"

### Auto-Generated Fields:
- `storeId`: If not provided, will be auto-generated using format:
  - **Warehouse**: `WH_YYYYMMDD_001` (e.g., `WH_20240901_001`)
  - **Cold Storage**: `CS_YYYYMMDD_001` (e.g., `CS_20240901_001`)
  - **General Storage**: `GS_YYYYMMDD_001` (e.g., `GS_20240901_001`)
  - Counter increments if multiple units are created on the same day

### Optional Fields:
- `geoLocation`: Point coordinates [longitude, latitude]
- `manager`: Manager contact information
- `supportedSkus`: Array of supported product IDs (references to products collection)
  - `skuId`: Required - MongoDB ObjectId of the product
  - `maxQuantity`: Optional - Maximum quantity limit for this product in this storage unit
- `dispatchPartners`: Array of logistics partners

---

## Role-Based Access Control

| Endpoint | ADMIN | SUPER_ADMIN |
|----------|-------|-------------|
| Create Storage Unit | ✅ | ✅ |
| Get All Storage Units | ✅ | ✅ |
| Get Storage Unit | ✅ | ✅ |
| Update Storage Unit | ✅ | ✅ |
| Delete Storage Unit | ❌ | ✅ |
| Manage SKUs | ✅ | ✅ |
| Manage Dispatch Partners | ✅ | ✅ |

---

This completes the comprehensive documentation for all Storage Unit CRUD operations with detailed examples, error handling, and usage instructions.