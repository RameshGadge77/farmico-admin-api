#!/bin/bash

echo "🚀 Fund Management System Test"
echo ""

# Test 1: Admin Login
echo "1. Testing admin login..."
LOGIN_RESPONSE=$(curl -s -X POST "http://localhost:5000/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@gmail.com", "password": "admin123"}')

echo "Login response: $LOGIN_RESPONSE"

# Extract token (simple grep/sed approach)
TOKEN=$(echo $LOGIN_RESPONSE | grep -o '"access_token":"[^"]*"' | cut -d'"' -f4)
USER_ID=$(echo $LOGIN_RESPONSE | grep -o '"sub":"[^"]*"' | cut -d'"' -f4)

if [ -z "$TOKEN" ]; then
    echo "❌ Failed to get admin token"
    exit 1
fi

echo "✅ Admin login successful"
echo "Token: ${TOKEN:0:50}..."
echo "User ID: $USER_ID"
echo ""

# Test 2: Get all users
echo "2. Getting all users..."
USERS_RESPONSE=$(curl -s -X GET "http://localhost:5000/users" \
  -H "Authorization: Bearer $TOKEN")

echo "Users response: $USERS_RESPONSE"
echo ""

# Test 3: Try to approve funds for admin user (using their own ID)
echo "3. Testing fund approval for admin user..."
FUND_APPROVAL_RESPONSE=$(curl -s -X POST "http://localhost:5000/users/funds/approve" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$USER_ID\", \"amount\": 10000, \"notes\": \"Test fund approval\"}")

echo "Fund approval response: $FUND_APPROVAL_RESPONSE"
echo ""

# Test 4: Check user balance
echo "4. Checking user balance..."
BALANCE_RESPONSE=$(curl -s -X GET "http://localhost:5000/users/funds/my/balance" \
  -H "Authorization: Bearer $TOKEN")

echo "Balance response: $BALANCE_RESPONSE"
echo ""

# Test 5: System fund summary
echo "5. Getting system fund summary..."
SUMMARY_RESPONSE=$(curl -s -X GET "http://localhost:5000/users/funds/all/summary" \
  -H "Authorization: Bearer $TOKEN")

echo "Summary response: $SUMMARY_RESPONSE"
echo ""

echo "🎉 Fund Management Test Complete!"
