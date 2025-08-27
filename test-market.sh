#!/bin/bash

echo "Testing MARKET Order..."

# Test: Place a market sell order that should match with the existing buy order
echo "1. Placing MARKET SELL order..."
curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "507f1f77bcf86cd799439023",
    "productId": "507f1f77bcf86cd799439012",
    "symbol": "PEPPER-AA-10KG",
    "side": "SELL",
    "orderType": "MARKET",
    "quantity": 3
  }' | echo "Market Sell Response: $(cat)"

# Check if trade was executed
echo -e "\n2. Checking all orders after market order..."
curl -s -X GET http://localhost:5000/orders/all | echo "Orders: $(cat)"

echo -e "\n3. Checking trades..."
curl -s -X GET http://localhost:5000/orders/trades | echo "Trades: $(cat)"

echo -e "\nMarket order test completed!"
