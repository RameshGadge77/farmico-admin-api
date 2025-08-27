#!/bin/bash

echo "Testing Simplified Market & Limit Orders (No TIF)..."

echo "1. Testing LIMIT BUY order:"
LIMIT_BUY='{
  "userId": "507f1f77bcf86cd799439021",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "PEPPER-AA-10KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 105,
  "quantity": 8
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$LIMIT_BUY" | echo "Limit Buy Order: $(cat)"

echo -e "\n2. Testing MARKET SELL order (should match with BUY at 105):"
MARKET_SELL='{
  "userId": "507f1f77bcf86cd799439023",
  "productId": "507f1f77bcf86cd799439012",
  "symbol": "PEPPER-AA-10KG",
  "side": "SELL",
  "orderType": "MARKET",
  "quantity": 3
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$MARKET_SELL" | echo "Market Sell Order: $(cat)"

echo -e "\n3. Checking all orders:"
curl -s -X GET http://localhost:5000/orders/all | echo "All Orders: $(cat)"

echo -e "\n4. Checking trades:"
curl -s -X GET http://localhost:5000/orders/trades | echo "All Trades: $(cat)"

echo -e "\nSimplified Market & Limit Order test completed!"
