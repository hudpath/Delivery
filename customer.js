// Customer dashboard: create delivery requests and see your own requests live.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, addDoc, doc, getDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
  requested: "Waiting for a delivery man",
  accepted: "Delivery man assigned",
  picked_up: "Picked up - on the way",
  delivered: "Delivered"
};

function formatTime(ts) {
  return ts && ts.toMillis ? new Date(ts.toMillis()).toLocaleString() : "just now";
}

let currentUser = null;
let profile = null;
let unsubscribe = null;

onAuthStateChanged(auth, async (user) => {
  if (!user) return;
  currentUser = user;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) return;
  profile = snap.data();
  listenToOrders(user.uid);
});

function millis(order) {
  // Right after creating an order the server time is not set yet.
  return order.createdAt && order.createdAt.toMillis ? order.createdAt.toMillis() : Date.now();
}

function listenToOrders(uid) {
  if (unsubscribe) unsubscribe();
  const q = query(collection(db, "orders"), where("customerId", "==", uid));
  unsubscribe = onSnapshot(
    q,
    (snap) => {
      $("listMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(b) - millis(a));
      renderOrders(orders);
    },
    (err) => {
      $("listMsg").textContent = "Could not load requests (" + err.code + ")";
    }
  );
}

function addLine(parent, label, text) {
  const row = document.createElement("div");
  row.className = "line";
  const strong = document.createElement("strong");
  strong.textContent = label + ": ";
  row.appendChild(strong);
  row.appendChild(document.createTextNode(text));
  parent.appendChild(row);
}

function renderOrders(orders) {
  const box = $("orders");
  box.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sub";
    empty.textContent = "No requests yet.";
    box.appendChild(empty);
    return;
  }
  orders.forEach((o) => {
    const card = document.createElement("div");
    card.className = "order";

    const badge = document.createElement("span");
    badge.className = "badge " + (o.status || "");
    badge.textContent = STATUS_TEXT[o.status] || o.status;
    card.appendChild(badge);

    const title = document.createElement("h3");
    title.textContent = o.item;
    card.appendChild(title);

    addLine(card, "From", o.pickupAddress);
    addLine(card, "To", o.dropoffAddress);
    addLine(card, "Receiver", o.receiverName + " (" + o.receiverPhone + ")");
    if (o.driverName) {
      addLine(card, "Delivery man", o.driverName + " (" + o.driverPhone + ")");
    }
    addLine(card, "Requested", new Date(millis(o)).toLocaleString());
    if (o.acceptedAt) addLine(card, "Accepted", formatTime(o.acceptedAt));
    if (o.pickedUpAt) addLine(card, "Picked up", formatTime(o.pickedUpAt));
    if (o.deliveredAt) addLine(card, "Delivered", formatTime(o.deliveredAt));

    box.appendChild(card);
  });
}

$("orderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("formMsg");
  msg.className = "error";
  msg.textContent = "";

  if (!currentUser || !profile) {
    msg.textContent = "Still loading your profile. Try again in a moment.";
    return;
  }

  const data = {
    customerId: currentUser.uid,
    customerName: profile.name,
    customerPhone: profile.phone,
    pickupAddress: $("pickup").value.trim(),
    dropoffAddress: $("dropoff").value.trim(),
    item: $("item").value.trim(),
    receiverName: $("receiverName").value.trim(),
    receiverPhone: $("receiverPhone").value.trim(),
    status: "requested",
    driverId: null,
    createdAt: serverTimestamp()
  };

  if (!data.pickupAddress || !data.dropoffAddress || !data.item ||
      !data.receiverName || !data.receiverPhone) {
    msg.textContent = "Please fill in every field.";
    return;
  }

  const btn = $("sendBtn");
  btn.disabled = true;
  try {
    await addDoc(collection(db, "orders"), data);
    $("orderForm").reset();
    msg.className = "ok";
    msg.textContent = "Request sent. A delivery man will pick it up soon.";
  } catch (err) {
    msg.textContent = "Could not send request (" + (err.code || err.message) + ").";
  } finally {
    btn.disabled = false;
  }
});
