# Delivery Website - Project Notes

Keep this file updated. Paste it at the start of every new Claude chat.

## What it is
A website where customers request a delivery man to move products from one place to another and track the movement. Delivery men see where to collect and where to deliver.

## Stack
- Plain HTML, CSS, JavaScript (no build step)
- Firebase Authentication (email + password)
- Firebase Firestore (database)
- Planned: Leaflet + OpenStreetMap for maps, Paystack or Flutterwave for payments

## Build steps
1. [DONE] Login and signup for customers and delivery men
2. [ ] Customer creates a delivery request
3. [ ] Delivery man sees and accepts requests
4. [ ] Status updates (requested, accepted, picked up, delivered)
5. [ ] Live map tracking
6. [ ] Payments, ratings, notifications

## Files
- index.html + app.js: login / signup
- customer.html, driver.html + dashboard.js: role-protected dashboards
- firebase-config.js: your Firebase keys (paste your own)
- style.css: shared styles

## Setup (one time)
1. Go to console.firebase.google.com and create a project.
2. Add a Web app and copy its config into firebase-config.js.
3. Build > Authentication > Get started > turn on Email/Password.
4. Build > Firestore Database > Create database.
5. Firestore > Rules, paste this and publish:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

6. Run it locally: open the folder in VS Code and use the Live Server extension (opening the file directly will not work because of ES modules). Or deploy free on Netlify or Vercel.

## Decisions and to-do
- Drivers get `verified: false` on signup. Add ID/phone verification before letting them accept jobs.
- Never put customer addresses where other users can read them.
- Tighten Firestore rules as new collections (orders) are added.

## Change log
- Step 1 built: auth pages, roles, dashboards.
