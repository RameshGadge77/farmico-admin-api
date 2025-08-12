# Product Categories

The following categories are now available as hardcoded enum values:

## Available Categories:

1. **Powdered Spices** - `POWDERED_SPICES`
2. **Whole Spices** - `WHOLE_SPICES`
3. **Spice Blends / Mixes** - `SPICE_BLENDS_MIXES`
4. **Herbs & Aromatics** - `HERBS_AROMATICS`
5. **Specialty / Premium Spices** - `SPECIALTY_PREMIUM_SPICES`
6. **Pepper Varieties** - `PEPPER_VARIETIES`

## Example API Request:

```json
POST /products
{
  "name": "Turmeric Powder",
  "lowestTradeableUnit": 1,
  "packagingType": "bag",
  "availableUnits": 500,
  "category": "Powdered Spices",
  "qualityType": "organic"
}
```

## Example Filter Request:

```
GET /products?category=Powdered Spices&qualityType=organic
```

## Notes:

- Categories are now validated at the API level
- Invalid categories will be rejected with validation errors
- Frontend dropdowns should use these exact values
- Categories are case-sensitive and must match exactly
