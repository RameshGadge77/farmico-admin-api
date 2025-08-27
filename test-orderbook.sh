#!/bin/bash

echo "Testing Orderbook API..."

# Test markets endpoint
echo "1. Testing Markets endpoint:"
curl -s -X GET http://localhost:5000/orders/markets | echo "Markets: $(cat)"

# Create a sample buy order
echo -e "\n2. Creating a BUY order:"
BUY_ORDER='{
  "userId": "507f1f77bcf86cd799439011",
  "productId": "507f1f77bcf86cd799439011", 
  "symbol": "TURMERIC-AAA-25KG",
  "side": "BUY",
  "price": 100,
  "quantity": 10
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$BUY_ORDER" | echo "Buy Order Response: $(cat)"

# Create a sample sell order
echo -e "\n3. Creating a SELL order:"
SELL_ORDER='{
  "userId": "507f1f77bcf86cd799439012",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG", 
  "side": "SELL",
  "price": 95,
  "quantity": 5
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$SELL_ORDER" | echo "Sell Order Response: $(cat)"

# Check all orders
echo -e "\n4. Checking all orders:"
curl -s -X GET http://localhost:5000/orders/all | echo "All Orders: $(cat)"

# Check trades
echo -e "\n5. Checking trades:"
curl -s -X GET http://localhost:5000/orders/trades | echo "All Trades: $(cat)"

echo -e "\nTest completed!"
