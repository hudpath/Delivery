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
2. [DONE] Customer creates a delivery request
3. [DONE] Delivery man sees and accepts requests
4. [DONE] Status updates (requested, accepted, picked up, delivered)
5. [ ] Live map tracking
6. [ ] Payments, ratings, notifications

## Files
- index.html + app.js: login / signup
- customer.html, driver.html + dashboard.js: role-protected dashboards
- customer.js: delivery request form and the customer's live request list (Firestore collection `orders`)
- driver.js: open requests, accept button, the delivery man's own deliveries, and the picked up / delivered buttons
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
    function isCustomer() {
      return request.auth != null
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'customer';
    }

    function isVerifiedDriver() {
      return request.auth != null
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'driver'
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.verified == true;
    }

    match /users/{uid} {
      allow read: if request.auth != null && request.auth.uid == uid;
      allow create: if request.auth != null && request.auth.uid == uid
        && request.resource.data.role in ['customer', 'driver']
        && request.resource.data.verified == (request.resource.data.role == 'customer');
      allow update: if request.auth != null && request.auth.uid == uid
        && request.resource.data.role == resource.data.role
        && request.resource.data.verified == resource.data.verified;
    }

    match /orders/{orderId} {
      allow create: if isCustomer()
        && request.resource.data.customerId == request.auth.uid
        && request.resource.data.status == 'requested';
      allow read: if request.auth != null && (
        resource.data.customerId == request.auth.uid
        || resource.data.driverId == request.auth.uid
        || (isVerifiedDriver() && resource.data.status == 'requested')
      );
      allow update: if isVerifiedDriver()
        && resource.data.status == 'requested'
        && request.resource.data.status == 'accepted'
        && request.resource.data.driverId == request.auth.uid
        && request.resource.data.diff(resource.data).affectedKeys()
             .hasOnly(['status', 'driverId', 'driverName', 'driverPhone', 'acceptedAt']);
      allow update: if isVerifiedDriver()
        && resource.data.driverId == request.auth.uid
        && request.resource.data.driverId == resource.data.driverId
        && (
          (resource.data.status == 'accepted'
            && request.resource.data.status == 'picked_up'
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'pickedUpAt']))
          ||
          (resource.data.status == 'picked_up'
            && request.resource.data.status == 'delivered'
            && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'deliveredAt']))
        );
    }
  }
}
```

6. Run it locally: open the folder in VS Code and use the Live Server extension (opening the file directly will not work because of ES modules). Or deploy free on Netlify or Vercel.

## Decisions and to-do
- Drivers get `verified: false` on signup. Add ID/phone verification before letting them accept jobs.
- Never put customer addresses where other users can read them.
- Users can no longer edit their own `role` or `verified` fields (locked in step 3).
- Approve a delivery man: Firebase > Firestore > users > their record > set `verified` to true (boolean).
- Delivery men can currently see full addresses of open requests before accepting. Later, hide exact addresses until accepted.

## Change log
- Step 1 built: auth pages, roles, dashboards.
- Step 2 built: customers can create delivery requests and see their own list.
- Step 3 built: verified delivery men see open requests and accept them; customers see who accepted.
- Step 4 built: delivery men mark orders picked up, then delivered (in order only); customers see status and times live.
