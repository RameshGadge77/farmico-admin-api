const { MongoClient } = require('mongodb');

// Database connection URL - update with your MongoDB connection string
const url = 'mongodb://localhost:27017';
const dbName = 'your-database-name'; // Update with your actual database name

async function updateActiveLicenses() {
  const client = new MongoClient(url);
  
  try {
    await client.connect();
    console.log('Connected to MongoDB');
    
    const db = client.db(dbName);
    const usersCollection = db.collection('users');
    const licensesCollection = db.collection('licenses');
    
    // Get all users
    const users = await usersCollection.find({}).toArray();
    console.log(`Found ${users.length} users to process`);
    
    let updatedCount = 0;
    let clearedCount = 0;
    
    for (const user of users) {
      // Find the most recent active license for this user
      const activeLicense = await licensesCollection.findOne(
        {
          userId: user._id,
          status: 'ACTIVE',
          expiryDate: { $gt: new Date() }
        },
        {
          sort: { issueDate: -1 }
        }
      );
      
      if (activeLicense) {
        // Update user with activeLicense reference
        await usersCollection.updateOne(
          { _id: user._id },
          { $set: { activeLicense: activeLicense._id } }
        );
        updatedCount++;
        console.log(`Updated user ${user.email} with active license ${activeLicense._id}`);
      } else {
        // Clear activeLicense if no active license found
        await usersCollection.updateOne(
          { _id: user._id },
          { $unset: { activeLicense: 1 } }
        );
        clearedCount++;
        console.log(`Cleared activeLicense for user ${user.email} - no active license found`);
      }
    }
    
    console.log(`\nMigration completed:`);
    console.log(`- Users with active licenses set: ${updatedCount}`);
    console.log(`- Users with activeLicense cleared: ${clearedCount}`);
    console.log(`- Total users processed: ${users.length}`);
    
  } catch (error) {
    console.error('Error updating active licenses:', error);
  } finally {
    await client.close();
    console.log('Database connection closed');
  }
}

// Run the migration
updateActiveLicenses();
