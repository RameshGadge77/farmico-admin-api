import Redis from 'ioredis';

export const notificationsRedis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  maxRetriesPerRequest: null,
});

notificationsRedis.on('error', (err) => {
  console.warn('Notifications Redis connection error:', err.message);
});

notificationsRedis.on('connect', () => {
  console.log('Notifications Redis connected successfully');
});
