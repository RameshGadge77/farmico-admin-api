# Farmico Admin Panel Backend Documentation

## Table of Contents
1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Environment Setup](#environment-setup)
4. [Core Modules](#core-modules)
5. [Real-Time Matching Engine](#real-time-matching-engine)
6. [API Endpoints](#api-endpoints)
7. [Database Schemas](#database-schemas)
8. [Testing](#testing)
9. [Deployment](#deployment)
10. [Troubleshooting](#troubleshooting)

---

## Overview

The Farmico Admin Panel Backend is a comprehensive NestJS-based API that powers a spice commodity trading platform. It features:

- **User Management**: Authentication, roles, and licensing
- **Product Catalog**: Spice products with attributes and listings
- **Real-Time Order Matching Engine**: Price-time priority matching for commodity trades
- **Market Data**: Trade history and market analytics
- **File Management**: S3 integration for document storage

### Technology Stack
- **Framework**: NestJS (Node.js)
- **Database**: MongoDB with Mongoose ODM
- **Cache/Order Book**: Redis
- **Authentication**: JWT with Passport
- **File Storage**: AWS S3
- **Validation**: class-validator, class-transformer

---

## Architecture

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Client Apps   │───▶│   NestJS API    │───▶│    MongoDB      │
│ (Web/Mobile)    │    │                 │    │   (Persistence) │
└─────────────────┘    └─────────────────┘    └─────────────────┘
                               │
                               ▼
                       ┌─────────────────┐
                       │      Redis      │
                       │  (Order Book)   │
                       └─────────────────┘
```

### Key Components

1. **Authentication Layer**: JWT-based auth with role-based access control
2. **Business Logic**: Modular services for each domain
3. **Matching Engine**: Real-time order matching with Redis
4. **Data Layer**: MongoDB with proper schema validation

---

## Environment Setup

### Prerequisites
- Node.js 18.x or higher
- MongoDB (local or Atlas)
- Redis (optional, fallback included)
- AWS Account (for S3)

### Installation

```bash
# Clone repository
git clone https://github.com/Blok-Miners/farmico-admin-api.git
cd farmico-admin-api

# Install dependencies
pnpm install

# Set up environment variables
cp .env.example .env
```

### Environment Variables

```bash
# Database
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/

# Authentication
JWT_SECRET=your-super-secret-key-change-in-production

# AWS S3
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key
AWS_REGION=your-region
AWS_S3_BUCKET=your-bucket-name

# Redis (optional)
REDIS_HOST=localhost
REDIS_PORT=6379
```

### Running the Application

```bash
# Development
pnpm start:dev

# Production
pnpm build
pnpm start:prod

# Testing
pnpm test
```

---

## Core Modules

### 1. Authentication Module (`src/auth/`)

Handles user authentication and authorization.

#### Key Features:
- JWT token generation and validation
- Role-based access control (user, admin, super_admin)
- Admin and user authentication endpoints

#### Files:
- `auth.service.ts` - Core authentication logic
- `jwt.strategy.ts` - JWT validation strategy
- `auth.controller.ts` - Auth endpoints
- `admin.schema.ts` - Admin user schema

#### Example Usage:

```typescript
// Login
POST /auth/login
{
  "email": "admin@example.com",
  "password": "password123"
}

// Response
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "...",
    "email": "admin@example.com",
    "role": "admin"
  }
}
```

### 2. Users Module (`src/users/`)

Manages user accounts, approvals, and licensing.

#### Key Features:
- User registration and profile management
- Admin approval workflow
- License assignment and tracking
- Bulk user operations

#### Schema:
```typescript
{
  name: string,
  email: string,
  password: string,
  role: 'user' | 'admin' | 'super_admin',
  status: 'pending' | 'approved' | 'rejected' | 'active' | 'inactive',
  companyName?: string,
  documents: string[],
  approvedBy?: ObjectId,
  approvedAt?: Date,
  activeLicense?: ObjectId
}
```

### 3. Products Module (`src/products/`)

Manages spice product catalog and listings.

#### Key Features:
- Product catalog management
- Product listings with stock tracking
- Approval workflows for listings
- Product attributes and specifications

#### Example Product:
```json
{
  "name": "Premium Turmeric",
  "description": "High-quality turmeric from India",
  "category": "Spices",
  "attributes": {
    "origin": "India",
    "quality": "Grade A",
    "packaging": "25kg bags"
  }
}
```

### 4. Licenses Module (`src/licenses/`)

Manages trading licenses and subscriptions.

#### Key Features:
- License creation and management
- Subscription tracking
- License validation for trading

---

## Real-Time Matching Engine

The heart of the trading platform - a sophisticated order matching system.

### Architecture

```
Order Placement → Validation → Redis Order Book → Price-Time Matching → Trade Execution
```

### Key Components

#### 1. Order Schema (`src/orderbook/order.schema.ts`)

```typescript
{
  userId: ObjectId,          // User placing the order
  productId: ObjectId,       // Product being traded
  symbol: string,            // Trading symbol (e.g., "TURMERIC-AAA-25KG")
  side: 'BUY' | 'SELL',     // Order direction
  orderType: 'MARKET' | 'LIMIT', // Order type
  price?: number,            // Price (required for LIMIT orders)
  quantity: number,          // Quantity to trade
  status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED'
}
```

#### 2. Trade Schema (`src/orderbook/trade.schema.ts`)

```typescript
{
  buyOrderId: ObjectId,      // Reference to buy order
  sellOrderId: ObjectId,     // Reference to sell order
  price: number,             // Execution price
  quantity: number,          // Traded quantity
  createdAt: Date            // Trade timestamp
}
```

#### 3. Market Schema (`src/orderbook/market.schema.ts`)

```typescript
{
  symbol: string,            // Unique trading symbol
  productId: ObjectId,       // Associated product
  attributes: {              // Product specifications
    quality: string,
    packaging: string,
    origin: string
  }
}
```

### Order Types

#### LIMIT Orders
- Must specify a price
- Only execute at specified price or better
- Added to order book if not immediately matchable

```json
{
  "userId": "507f1f77bcf86cd799439011",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 105,
  "quantity": 10
}
```

#### MARKET Orders
- No price specified
- Execute immediately at best available price
- Guarantee execution (if liquidity exists)

```json
{
  "userId": "507f1f77bcf86cd799439011",
  "productId": "507f1f77bcf86cd799439011", 
  "symbol": "TURMERIC-AAA-25KG",
  "side": "SELL",
  "orderType": "MARKET",
  "quantity": 5
}
```

### Matching Logic

#### Price-Time Priority
1. **Price Priority**: Best price gets matched first
   - BUY orders: Highest price first
   - SELL orders: Lowest price first
2. **Time Priority**: Among same prices, earliest timestamp wins

#### Execution Flow
1. Order validation (price requirements, quantities)
2. Market price discovery (for market orders)
3. Order book insertion (for limit orders)
4. Matching algorithm execution
5. Trade creation and order updates
6. Redis order book maintenance

### Redis Order Book Structure

```
Key: orderbook:{symbol}:buy    # Buy orders (sorted by -price, +time)
Key: orderbook:{symbol}:sell   # Sell orders (sorted by +price, +time)

Value: JSON serialized order objects
Score: price * 1e10 ± timestamp (for sorting)
```

---

## API Endpoints

### Authentication Endpoints

```bash
POST /auth/login              # User login
POST /auth/admin/login        # Admin login
GET  /auth/profile            # Get current user profile (protected)
```

### User Management Endpoints

```bash
GET    /users                 # List all users (admin)
POST   /users                 # Create new user
GET    /users/:id             # Get user details
PUT    /users/:id             # Update user
DELETE /users/:id             # Delete user
POST   /users/bulk            # Bulk user operations
POST   /users/:id/approve     # Approve user (admin)
```

### Product Endpoints

```bash
GET    /products              # List products
POST   /products              # Create product
GET    /products/:id          # Get product details
PUT    /products/:id          # Update product
DELETE /products/:id          # Delete product

GET    /products/listings     # List all product listings
POST   /products/listings     # Create product listing
PUT    /products/listings/:id # Update listing
```

### Order Book Endpoints

```bash
POST   /orders                # Place new order
GET    /orders/all            # Get all orders
GET    /orders/markets        # Get available markets/symbols
GET    /orders/trades         # Get all trades
GET    /orders/trades/:symbol # Get trades for specific symbol
```

### Dashboard Endpoints

```bash
GET    /dashboard/stats       # Get platform statistics
GET    /dashboard/analytics   # Get trading analytics
```

---

## Database Schemas

### User Schema
```typescript
{
  _id: ObjectId,
  name: string,
  email: string,
  password: string,              // Hashed with bcrypt
  role: 'user' | 'admin' | 'super_admin',
  status: 'pending' | 'approved' | 'rejected' | 'active' | 'inactive',
  companyName?: string,
  documents: string[],           // S3 URLs
  approvedBy?: ObjectId,         // Admin who approved
  approvedAt?: Date,
  rejectionReason?: string,
  activeLicense?: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```

### Product Schema
```typescript
{
  _id: ObjectId,
  name: string,
  description: string,
  category: string,
  images: string[],              // S3 URLs
  attributes: Object,            // Flexible product attributes
  isActive: boolean,
  createdBy: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```

### Order Schema
```typescript
{
  _id: ObjectId,
  userId: ObjectId,
  productId: ObjectId,
  symbol: string,
  side: 'BUY' | 'SELL',
  orderType: 'MARKET' | 'LIMIT',
  price?: number,
  quantity: number,
  status: 'OPEN' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED',
  createdAt: Date,
  updatedAt: Date
}
```

### Trade Schema
```typescript
{
  _id: ObjectId,
  buyOrderId: ObjectId,
  sellOrderId: ObjectId,
  price: number,
  quantity: number,
  createdAt: Date
}
```

---

## Testing

### Unit Tests
```bash
pnpm test                     # Run all tests
pnpm test:watch              # Run tests in watch mode
pnpm test:cov                # Run tests with coverage
```

### Integration Tests
```bash
pnpm test:e2e                # End-to-end tests
```

### Manual Testing Scripts

#### Test Order Matching
```bash
# Start server
pnpm start:dev

# Test basic limit orders
bash test-orderbook.sh

# Test market orders
bash test-market.sh

# Test complex scenarios
bash test-market-limit.sh
```

#### Example Test Cases

1. **Limit Order Placement**
```bash
curl -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "507f1f77bcf86cd799439011",
    "productId": "507f1f77bcf86cd799439011",
    "symbol": "TURMERIC-AAA-25KG",
    "side": "BUY",
    "orderType": "LIMIT",
    "price": 100,
    "quantity": 10
  }'
```

2. **Market Order Execution**
```bash
curl -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "507f1f77bcf86cd799439012",
    "productId": "507f1f77bcf86cd799439011",
    "symbol": "TURMERIC-AAA-25KG",
    "side": "SELL",
    "orderType": "MARKET",
    "quantity": 5
  }'
```

3. **Check Results**
```bash
# View all orders
curl http://localhost:5000/orders/all

# View trades
curl http://localhost:5000/orders/trades
```

---

## Deployment

### Production Environment

1. **Environment Variables**
```bash
NODE_ENV=production
MONGODB_URI=mongodb+srv://prod-user:password@cluster.mongodb.net/
JWT_SECRET=very-secure-production-secret
```

2. **Build and Deploy**
```bash
pnpm build
pm2 start dist/main.js --name farmico-api
```

3. **Database Setup**
```bash
# Ensure MongoDB indexes
# Ensure Redis is configured for high availability
```

### Docker Deployment

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build
EXPOSE 5000
CMD ["npm", "run", "start:prod"]
```

### Monitoring

- Use PM2 for process management
- Set up MongoDB monitoring
- Redis monitoring for order book health
- Application logs and error tracking

---

## Troubleshooting

### Common Issues

#### 1. Redis Connection Errors
**Problem**: Redis unavailable
**Solution**: The system includes an in-memory fallback
```typescript
// OrderBookManager automatically falls back to in-memory storage
console.warn('Redis operation failed, using in-memory fallback');
```

#### 2. Order Matching Issues
**Problem**: Orders not matching
**Check**:
- Price validation (limit orders)
- Quantity availability
- Symbol correctness
- Redis order book state

#### 3. Authentication Failures
**Problem**: JWT token issues
**Check**:
- JWT_SECRET configuration
- Token expiration
- User role permissions

#### 4. Database Connection
**Problem**: MongoDB connection errors
**Check**:
- MONGODB_URI format
- Network connectivity
- Database credentials

### Debug Commands

```bash
# Check order book state
curl http://localhost:5000/orders/all

# Check available markets
curl http://localhost:5000/orders/markets

# Check trade history
curl http://localhost:5000/orders/trades

# Check server health
curl http://localhost:5000/health
```

### Logs and Monitoring

```bash
# Application logs
tail -f logs/application.log

# PM2 logs (if using PM2)
pm2 logs farmico-api

# MongoDB logs
tail -f /var/log/mongodb/mongod.log
```

---

## Performance Considerations

### Order Book Performance
- Redis sorted sets provide O(log N) insertion and retrieval
- In-memory fallback for development/testing
- Consider Redis Cluster for high-volume production

### Database Optimization
- Proper indexing on frequently queried fields
- Connection pooling
- Query optimization for large datasets

### Scaling Considerations
- Horizontal scaling with load balancers
- Database sharding for large order volumes
- Redis Cluster for order book distribution

---

## Security Best Practices

1. **Authentication**
   - Strong JWT secrets
   - Token expiration policies
   - Role-based access control

2. **Data Validation**
   - Input validation with class-validator
   - SQL injection prevention (MongoDB)
   - Rate limiting on API endpoints

3. **File Upload Security**
   - S3 bucket policies
   - File type validation
   - Virus scanning for uploads

---

## Future Enhancements

### Planned Features
- Time In Force orders (GTC, IOC, FOK) - foundation already laid
- Advanced order types (Stop-Loss, Take-Profit)
- Real-time WebSocket feeds
- Mobile app support
- Advanced analytics and reporting

### Technical Improvements
- GraphQL API layer
- Microservices architecture
- Enhanced monitoring and alerting
- Advanced caching strategies

---

## Support and Contributing

For issues and feature requests, please create tickets in the GitHub repository.

### Development Guidelines
1. Follow TypeScript best practices
2. Write tests for new features
3. Document API changes
4. Follow conventional commit messages

### Contact
- Repository: https://github.com/Blok-Miners/farmico-admin-api
- Email: support@farmico.com

---

*This documentation is maintained alongside the codebase. Last updated: August 21, 2025*
