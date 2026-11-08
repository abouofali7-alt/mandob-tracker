const { db } = require('./src/config/db');
db.run("UPDATE trips SET status = 'settled' WHERE id = 2", () => {
  db.run("UPDATE users SET is_on_trip = 0 WHERE id = 2", () => {
    console.log("Trip 2 settled, rep free!");
    process.exit(0);
  });
});
