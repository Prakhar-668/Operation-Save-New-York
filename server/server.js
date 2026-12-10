const http = require('http');
const { getEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');
const { createSocketServer } = require('./config/socket');

const startServer = async () => {
  const env = getEnv();

  await connectDB(env.MONGODB_URI, { dbName: env.MONGODB_DB_NAME });
  console.log(
    `Connected to ${env.IS_MONGODB_ATLAS ? 'MongoDB Atlas' : 'MongoDB'} (database: ${
      env.MONGODB_DB_NAME || 'default'
    })`
  );

  const app = createApp(env);
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer, {
    env,
    sessionMiddleware: app.locals.sessionMiddleware,
  });
  app.set('io', io);

  httpServer.listen(env.PORT, () => {
    console.log(
      `Operation: Save New York API server running in ${env.NODE_ENV} mode on port ${env.PORT}`
    );
  });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    io.close(() => {
      httpServer.close(async () => {
        await disconnectDB();
        console.log('Server and MongoDB connection closed');
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

startServer().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});

