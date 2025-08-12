// Database cleanup script to remove old licenseNumber index
// Run this in MongoDB shell or through a migration script

// Connect to your database
use test;  // or your actual database name

// Drop the old licenseNumber index
db.licenses.dropIndex("licenseNumber_1");

// Verify the index has been removed
db.licenses.getIndexes();

// Optional: Clean up any documents that might have null licenseNumber fields
db.licenses.updateMany(
  { licenseNumber: { $exists: true } },
  { $unset: { licenseNumber: 1 } }
);

console.log("Cleanup completed: licenseNumber index removed and field cleaned up");
