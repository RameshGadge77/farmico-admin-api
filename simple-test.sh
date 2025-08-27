#!/bin/bash

echo "Simple Market & Limit Order Test"

# Test 1: Place a limit buy order
echo "1. Placing LIMIT BUY order..."
curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "507f1f77bcf86cd799439021",
    "productId": "507f1f77bcf86cd799439011", 
    "symbol": "PEPPER-AA-10KG",
    "side": "BUY",
    "orderType": "LIMIT",
    "price": 105,
    "quantity": 8,
    "timeInForce": "GTC"
  }' | echo "Response: $(cat)"

# Test 2: Check all orders
echo -e "\n2. Checking all orders..."
curl -s -X GET http://localhost:5000/orders/all | echo "Orders: $(cat)"

echo -e "\nTest completed!"
