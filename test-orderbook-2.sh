#!/bin/bash

echo "Testing complete matching scenario..."

# Create another sell order to match the remaining buy quantity
echo "Creating another SELL order to match remaining BUY quantity:"
SELL_ORDER2='{
  "userId": "507f1f77bcf86cd799439013",
  "productId": "507f1f77bcf86cd799439011",
  "symbol": "TURMERIC-AAA-25KG", 
  "side": "SELL",
  "price": 98,
  "quantity": 5
}'

curl -s -X POST http://localhost:5000/orders \
  -H "Content-Type: application/json" \
  -d "$SELL_ORDER2" | echo "Second Sell Order Response: $(cat)"

echo -e "\nChecking all orders after second trade:"
curl -s -X GET http://localhost:5000/orders/all | echo "All Orders: $(cat)"

echo -e "\nChecking all trades:"
curl -s -X GET http://localhost:5000/orders/trades | echo "All Trades: $(cat)"
