#!/bin/bash

echo "Testing Market & Limit Orders..."

# Clear previous data first
echo "1. Checking current state:"
curl -s -X GET http://localhost:5000/orders/all | echo "Current Orders: $(cat)"

echo -e "\n2. Testing LIMIT BUY order (price: 105):"
LIMIT_BUY='{
  "userId": "507f1f77bcf86cd799439021",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "PEPPER-AA-10KG",
  "side": "BUY",
  "orderType": "LIMIT",
  "price": 105,
  "quantity": 8,
  "timeInForce": "GTC"
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$LIMIT_BUY" | echo "Limit Buy Order: $(cat)"

echo -e "\n3. Testing LIMIT SELL order (price: 110 - should not match):"
LIMIT_SELL_HIGH='{
  "userId": "507f1f77bcf86cd799439022",
  "productId": "507f1f77bcf86cd799439012",
  "symbol": "PEPPER-AA-10KG",
  "side": "SELL",
  "orderType": "LIMIT",
  "price": 110,
  "quantity": 5,
  "timeInForce": "GTC"
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$LIMIT_SELL_HIGH" | echo "Limit Sell High: $(cat)"

echo -e "\n4. Testing MARKET SELL order (should match with BUY at 105):"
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

echo -e "\n5. Testing IOC order (should partially fill and cancel remaining):"
IOC_ORDER='{
  "userId": "507f1f77bcf86cd799439024",
  "productId": "507f1f77bcf86cd799439012",
  "symbol": "PEPPER-AA-10KG",
  "side": "SELL",
  "orderType": "LIMIT",
  "price": 100,
  "quantity": 10,
  "timeInForce": "IOC"
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$IOC_ORDER" | echo "IOC Order: $(cat)"

echo -e "\n6. Checking final state:"
curl -s -X GET http://localhost:5000/orders/all | echo "Final Orders: $(cat)"

echo -e "\n7. Checking all trades:"
curl -s -X GET http://localhost:5000/orders/trades | echo "All Trades: $(cat)"

echo -e "\nMarket & Limit Order test completed!"
