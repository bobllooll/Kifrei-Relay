const admin = require('firebase-admin');
const dotenv = require('dotenv');

dotenv.config();

// Initialize Firebase Admin
// The service account JSON can be provided as an env var (stringified JSON)
let serviceAccount;
try { 
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  } else {
    // Fallback for local testing
    serviceAccount = require('./serviceAccountKey.json');
  }
} catch (error) {
  console.error('Failed to load Firebase Service Account Key. Ensure FIREBASE_SERVICE_ACCOUNT env var is set.');
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  projectId: serviceAccount.project_id
});

const db = admin.firestore();
const fcm = admin.messaging();

console.log('🚀 Notification Relay started...');

// Watch the broadcasts collection
const query = db.collection('broadcasts')
  .orderBy('timestamp', 'desc')
  .limit(1);

let isInitialLoad = true;

query.onSnapshot(snapshot => {
  if (isInitialLoad) {
    console.log('📦 Initial snapshot loaded. Waiting for new alerts...');
    isInitialLoad = false;
    return;
  }

  snapshot.docChanges().forEach(async change => {
    if (change.type === 'added') {
      const data = change.doc.data();
      const docId = change.doc.id;

      // Safety check: Only process messages from the last 5 minutes
      const timestamp = data.timestamp ? data.timestamp.toDate() : new Date();
      const now = new Date();
      const ageMs = now - timestamp;
      
      if (ageMs > 5 * 60 * 1000) {
        console.log(`⚠️ Ignored old alert: ${docId} (Age: ${Math.round(ageMs/1000)}s)`);
        return;
      }

      console.log(`🔔 New alert detected: ${docId} - "${data.title}"`);

      // Construct FCM Message
      const message = {
        topic: 'all_counselors',
        notification: {
          title: data.title || 'Emergency Alert',
          body: data.body || 'A new alert has been received.',
        },
        data: {
          title: data.title || '',
          body: data.body || '',
          type: data.type || 'info',
          location: data.location || '',
          senderName: data.senderName || '',
          timestamp: timestamp.toISOString(),
          docId: docId
        },
        android: {
          priority: 'high',
          notification: {
            channelId: 'emergency_alerts',
            priority: 'max',
            defaultSound: true,
            defaultVibrateTimings: true,
          }
        }
      };

      try {
        const response = await fcm.send(message);
        console.log('✅ FCM message sent successfully:', response);
      } catch (error) {
        console.error('❌ Error sending FCM message:', error);
      }
    }
  });
}, error => {
  console.error('❌ Firestore Snapshot Error:', error);
});

// Optional: Simple HTTP server to keep Render "Web Service" happy
if (process.env.PORT) {
  const http = require('http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Notification Relay is running\n');
  });
  server.listen(process.env.PORT, () => {
    console.log(`📡 Status server listening on port ${process.env.PORT}`);
  });
}
