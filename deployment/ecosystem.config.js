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
        PORT: 5000,
        JWT_SECRET: 'mandob_production_secret_key_change_me'
      }
    }
  ]
};
