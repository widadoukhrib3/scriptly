const store = require('./store');
const email = String(process.argv[2] || '').trim().toLowerCase();
if (!email) {
  console.error('Usage: npm run promote-admin -- learner@example.com');
  process.exit(1);
}
const user = store.get().users.find((item) => item.email === email);
if (!user) {
  console.error(`No Scriptly account found for ${email}. Create that account first.`);
  process.exit(1);
}
user.role = 'admin';
store.save();
console.log(`${email} now has the admin role. Sign out and sign in again to refresh the session.`);
