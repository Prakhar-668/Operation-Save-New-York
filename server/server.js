const { getEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');

const startServer = async () => {
  const env = getEnv();

  await connectDB(env.MONGODB_URI);
  console.log('Connected to MongoDB');

  const app = createApp(env);
  const server = app.listen(env.PORT, () => {
    console.log(
      `Operation: Save New York API server running in ${env.NODE_ENV} mode on port ${env.PORT}`
    );
  });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await disconnectDB();
      console.log('Server and MongoDB connection closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

startServer().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});

