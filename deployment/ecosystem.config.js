module.exports = {
  apps: [
    {
      name: 'mandob-tracker',
      script: './src/server.js',
      cwd: './server',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        PORT: 5000
        // Set JWT_SECRET in host environment or .env before starting PM2
      }
    }
  ]
};
