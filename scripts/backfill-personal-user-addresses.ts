import * as dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config();

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is not set');
  }

  const isDryRun = process.argv.includes('--dry-run');
  await mongoose.connect(mongoUri);

  const db = mongoose.connection;
  const addressesCollection = db.collection('useraddresses');

  // Find userIds that have exactly one address document.
  const singleAddressUsers = await addressesCollection
    .aggregate([
      { $group: { _id: '$userId', count: { $sum: 1 }, ids: { $push: '$_id' } } },
      { $match: { count: 1 } },
    ])
    .toArray();

  const addressIds = singleAddressUsers
    .map((u: any) => u.ids?.[0])
    .filter(Boolean);

  let modifiedCount = 0;

  if (!isDryRun && addressIds.length > 0) {
    const res = await addressesCollection.updateMany(
      { _id: { $in: addressIds }, personal: { $ne: true } },
      { $set: { personal: true, updatedAt: new Date() } },
    );
    modifiedCount = res.modifiedCount || 0;
  } else {
    // In dry-run, estimate how many would change.
    const wouldChange = await addressesCollection.countDocuments({
      _id: { $in: addressIds },
      personal: { $ne: true },
    });
    modifiedCount = wouldChange;
  }

  await mongoose.disconnect();

  console.log(
    JSON.stringify(
      {
        dryRun: isDryRun,
        singleAddressUsers: singleAddressUsers.length,
        candidateAddresses: addressIds.length,
        updated: modifiedCount,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

