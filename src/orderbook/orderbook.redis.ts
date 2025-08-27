import Redis from 'ioredis';

export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

// Handle Redis connection errors gracefully
redis.on('error', (err) => {
  console.warn('Redis connection error:', err.message);
  console.warn('Order matching will work but without Redis persistence');
});

redis.on('connect', () => {
  console.log('Redis connected successfully');
});
