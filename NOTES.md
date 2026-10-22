# Delivery Website - Project Notes

Keep this file updated. Paste it at the start of every new Claude chat.

## What it is
A website where customers request a delivery man to move products from one place to another and track the movement. Delivery men see where to collect and where to deliver.

## Stack
- Plain HTML, CSS, JavaScript (no build step)
- Firebase Authentication (email + password)
- Firebase Firestore (database)
- Leaflet + OpenStreetMap for maps; the browser's geolocation for the delivery man's position
- Planned: Paystack or Flutterwave for payments

## Build steps
1. [DONE] Login and signup for customers and delivery men
2. [DONE] Customer creates a delivery request
3. [DONE] Delivery man sees and accepts requests
4. [DONE] Status updates (requested, accepted, picked up, delivered)
5. [DONE] Live map tracking
6. Payments, ratings, notifications
   - 6a [DONE] Delivery fee (customer offers it, cash on delivery) and customer ratings
   - 6b [ ] Notifications
   - 6c [ ] Online payments (needs a secure server, e.g. Firebase Cloud Functions)

## Files
- index.html + app.js: login / signup
- customer.html, driver.html + dashboard.js: role-protected dashboards
- customer.js: delivery request form, the customer's live request list (Firestore collection `orders`), and the live tracking map
- driver.js: open requests, accept button, the delivery man's own deliveries, picked up / delivered buttons, and live location sharing (Firestore collection `tracking`)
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

    function orderOf(orderId) {
      return get(/databases/$(database)/documents/orders/$(orderId)).data;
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
        && request.resource.data.status == 'requested'
        && request.resource.data.price is number
        && request.resource.data.price >= 100
        && request.resource.data.price <= 1000000;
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
      allow update: if isCustomer()
        && resource.data.customerId == request.auth.uid
        && resource.data.status == 'delivered'
        && !('rating' in resource.data)
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['rating', 'ratingComment', 'ratedAt'])
        && request.resource.data.rating in [1, 2, 3, 4, 5]
        && request.resource.data.ratingComment is string
        && request.resource.data.ratingComment.size() <= 300;
    }

    match /tracking/{orderId} {
      allow read: if request.auth != null
        && (orderOf(orderId).customerId == request.auth.uid
            || orderOf(orderId).driverId == request.auth.uid);
      allow create, update: if isVerifiedDriver()
        && orderOf(orderId).driverId == request.auth.uid
        && orderOf(orderId).status in ['accepted', 'picked_up']
        && request.resource.data.keys().hasOnly(['lat', 'lng', 'updatedAt'])
        && request.resource.data.lat is number
        && request.resource.data.lng is number
        && request.resource.data.lat >= -90 && request.resource.data.lat <= 90
        && request.resource.data.lng >= -180 && request.resource.data.lng <= 180;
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
- Location sharing only works while the delivery man's page is open (the page asks the phone to keep the screen on). True background tracking needs a native Android app.
- Public OpenStreetMap tiles and the Nominatim address search are fine for testing and light use. Move to a hosted map service before launch. Customer addresses are sent to Nominatim to place pins.
- Pins are placed by adding `COUNTRY_HINT` ("Nigeria") to the typed address (top of customer.js). Addresses that can't be found just get no pin.
- Each location update costs a few Firestore reads because the rules use get(). Fine for testing; optimise before launch.
- The delivery fee is offered by the customer (₦100 to ₦1,000,000) and paid in cash on delivery. `paymentMethod: "cash"` is stored on each order to prepare for online payments (6c).
- Ratings: one per order, given by the customer after delivery, never editable. Delivery men see their own average. Public averages (shown to customers before a delivery man accepts) need a server to calculate safely.

## Change log
- Step 1 built: auth pages, roles, dashboards.
- Step 2 built: customers can create delivery requests and see their own list.
- Step 3 built: verified delivery men see open requests and accept them; customers see who accepted.
- Step 4 built: delivery men mark orders picked up, then delivered (in order only); customers see status and times live.
- Step 5 built: delivery man shares live location during active deliveries; customers see it on a map with pickup and drop-off pins.
- Step 6a built: delivery fee on every request (cash on delivery), customer ratings after delivery, delivery man's average rating.
