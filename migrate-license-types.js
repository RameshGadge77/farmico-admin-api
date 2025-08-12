const { MongoClient } = require('mongodb');

// Database connection URL - update with your MongoDB connection string
const url = 'mongodb://localhost:27017';
const dbName = 'your-database-name'; // Update with your actual database name

async function migrateLicenseTypes() {
  const client = new MongoClient(url);
  
  try {
    await client.connect();
    console.log('Connected to MongoDB');
    
    const db = client.db(dbName);
    const licensesCollection = db.collection('licenses');
    
    // Map old license types to new ones
    const typeMapping = {
      'seller': 'basic',
      'buyer': 'basic', 
      'both': 'premium'
    };
    
    console.log('Starting license type migration...');
    
    // Get all licenses that need migration
    const oldLicenses = await licensesCollection.find({
      type: { $in: ['seller', 'buyer', 'both'] }
    }).toArray();
    
    console.log(`Found ${oldLicenses.length} licenses to migrate`);
    
    let migratedCount = 0;
    let errors = [];
    
    for (const license of oldLicenses) {
      try {
        const newType = typeMapping[license.type];
        
        if (newType) {
          await licensesCollection.updateOne(
            { _id: license._id },
            { $set: { type: newType } }
          );
          
          console.log(`Migrated license ${license._id}: ${license.type} → ${newType}`);
          migratedCount++;
        } else {
          console.warn(`Unknown license type: ${license.type} for license ${license._id}`);
        }
      } catch (error) {
        console.error(`Error migrating license ${license._id}:`, error);
        errors.push({ licenseId: license._id, error: error.message });
      }
    }
    
    console.log(`\nMigration completed:`);
    console.log(`- Successfully migrated: ${migratedCount} licenses`);
    console.log(`- Errors: ${errors.length}`);
    
    if (errors.length > 0) {
      console.log('\nErrors encountered:');
      errors.forEach(err => {
        console.log(`  License ${err.licenseId}: ${err.error}`);
      });
    }
    
    // Show summary of new license types
    const summary = await licensesCollection.aggregate([
      { $group: { _id: '$type', count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]).toArray();
    
    console.log('\nLicense types after migration:');
    summary.forEach(item => {
      console.log(`  ${item._id}: ${item.count} licenses`);
    });
    
  } catch (error) {
    console.error('Error during migration:', error);
  } finally {
    await client.close();
    console.log('Database connection closed');
  }
}

// Run the migration
migrateLicenseTypes();
