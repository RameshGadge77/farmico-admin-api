# Product Listing Media Upload API

## Overview
This API allows users to upload images, videos, and documents for product listings. You can either create a new listing with media or update an existing listing with new media files.

## Endpoints

### 1. Create Product Listing with Media
**POST** `/product-listings`

Creates a new product listing with optional media files.

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
Content-Type: multipart/form-data
```

**Form Data:**
- `productId` (required): MongoDB ObjectId of the product
- `storageUnit` (required): MongoDB ObjectId of the storage unit
- `availableUnits` (required): Number of available units
- `description` (optional): Product listing description
- `qualityCheck` (optional): Boolean
- `bestBefore` (optional): Date string
- `images` (optional): Up to 8 image files
- `videos` (optional): Up to 4 video files
- `documents` (optional): Up to 10 document files

**Response:**
```json
{
  "_id": "listing_id",
  "productId": {...},
  "storageUnit": "storage_unit_id",
  "availableUnits": 100,
  "images": ["https://s3.amazonaws.com/..."],
  "videos": ["https://s3.amazonaws.com/..."],
  "documents": ["https://s3.amazonaws.com/..."],
  "seller": "user_id",
  "status": "active",
  "createdAt": "2025-12-30T...",
  "updatedAt": "2025-12-30T..."
}
```

### 2. Update Product Listing
**PATCH** `/product-listings/:id`

Updates an existing product listing and optionally adds/replaces media files.

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
Content-Type: multipart/form-data
```

**Form Data:**
- `description` (optional): Updated description
- `availableUnits` (optional): Updated number of units
- `status` (optional): 'active' or 'inactive'
- `images` (optional): Up to 8 image files (will be merged with existing)
- `videos` (optional): Up to 4 video files (will be merged with existing)
- `documents` (optional): Up to 10 document files (will be merged with existing)

### 3. Upload Media to Existing Listing
**PATCH** `/product-listings/:id/upload-media`

Dedicated endpoint for uploading media files to an existing product listing. This is the recommended endpoint for your React Native frontend.

**Headers:**
```
Authorization: Bearer <JWT_TOKEN>
Content-Type: multipart/form-data
```

**Form Data:**
- `images` (optional): Up to 8 image files
- `videos` (optional): Up to 4 video files
- `documents` (optional): Up to 10 document files

**Notes:**
- All uploaded files are automatically added to existing media (no replacement)
- Only the listing owner can upload media
- Files are uploaded to AWS S3
- Supported formats: Images (jpg, png, etc.), Videos (mp4, mov, etc.), Documents (pdf, doc, etc.)

## React Native Example

```typescript
import * as DocumentPicker from 'expo-document-picker';

async function uploadMediaToListing(
  listingId: string,
  images: any[],
  videos: any[],
  documents: any[]
) {
  const formData = new FormData();

  // Append images
  images.forEach((image, index) => {
    formData.append('images', {
      uri: image.uri,
      type: image.mimeType || 'image/jpeg',
      name: `image_${index}.jpg`,
    } as any);
  });

  // Append videos
  videos.forEach((video, index) => {
    formData.append('videos', {
      uri: video.uri,
      type: video.mimeType || 'video/mp4',
      name: `video_${index}.mp4`,
    } as any);
  });

  // Append documents
  documents.forEach((doc, index) => {
    formData.append('documents', {
      uri: doc.uri,
      type: doc.mimeType || 'application/pdf',
      name: doc.name || `document_${index}.pdf`,
    } as any);
  });

  try {
    const response = await fetch(
      `${API_URL}/product-listings/${listingId}/upload-media`,
      {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${authToken}`,
          // Don't set Content-Type - let the browser set it with boundary
        },
        body: formData,
      }
    );

    const result = await response.json();
    
    if (!response.ok) {
      throw new Error(result.message || 'Upload failed');
    }

    return result;
  } catch (error) {
    console.error('Error uploading media:', error);
    throw error;
  }
}

// Usage in your component
const handleSubmit = async () => {
  if (videos.length === 0) {
    Alert.alert("Required", "Please upload at least 1 video");
    return;
  }
  if (images.length < 4) {
    Alert.alert("Required", "Please upload at least 4 images");
    return;
  }

  try {
    const result = await uploadMediaToListing(
      productListingId, // The ID of your existing product listing
      images,
      videos,
      [] // documents if any
    );
    
    Alert.alert("Success", "Media uploaded successfully!");
    router.back();
  } catch (error) {
    Alert.alert("Error", error.message || "Failed to upload media");
  }
};
```

## Integration with Your Frontend

Based on your React Native code, here's how to integrate:

1. **Create the product listing first** (if not already created):
   - Call `POST /product-listings` with product details
   - Get the `listingId` from the response

2. **Upload media using the dedicated endpoint**:
   - Call `PATCH /product-listings/:id/upload-media`
   - Send images, videos, and documents as multipart/form-data
   - The media files will be uploaded to S3 and URLs stored in the database

## Validation Rules

- **Images**: Maximum 8 files per upload
- **Videos**: Maximum 4 files per upload  
- **Documents**: Maximum 10 files per upload
- User must own the listing to upload media
- User must have an active license (unless admin)

## Error Responses

**404 Not Found:**
```json
{
  "statusCode": 404,
  "message": "Product listing not found"
}
```

**403 Forbidden:**
```json
{
  "statusCode": 403,
  "message": "You can only upload media to your own listings"
}
```

**400 Bad Request:**
```json
{
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [...]
}
```
