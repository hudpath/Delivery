// Delivery man dashboard: see open requests, accept them, and see your deliveries.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
  requested: "Waiting for a delivery man",
  accepted: "Accepted - go to pickup",
  picked_up: "Picked up - on the way",
  delivered: "Delivered"
};

// The next button a delivery man sees for each status.
const NEXT_STEP = {
  accepted: { label: "Mark as picked up", status: "picked_up", timeField: "pickedUpAt" },
  picked_up: { label: "Mark as delivered", status: "delivered", timeField: "deliveredAt" }
};

function formatTime(ts) {
  return ts && ts.toMillis ? new Date(ts.toMillis()).toLocaleString() : "just now";
}

let currentUser = null;
let profile = null;
let started = false;

onAuthStateChanged(auth, async (user) => {
  if (!user || started) return;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) return;
  currentUser = user;
  profile = snap.data();
  started = true;

  if (profile.verified !== true) {
    $("pending").classList.remove("hidden");
    return;
  }
  $("work").classList.remove("hidden");
  listenToOpenOrders();
  listenToMyOrders(user.uid);
});

function millis(order) {
  return order.createdAt && order.createdAt.toMillis ? order.createdAt.toMillis() : Date.now();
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

function buildCard(o, withAccept) {
  const card = document.createElement("div");
  card.className = "order";

  const badge = document.createElement("span");
  badge.className = "badge " + (o.status || "");
  badge.textContent = STATUS_TEXT[o.status] || o.status;
  card.appendChild(badge);

  const title = document.createElement("h3");
  title.textContent = o.item;
  card.appendChild(title);

  addLine(card, "Pickup", o.pickupAddress);
  addLine(card, "Drop-off", o.dropoffAddress);
  addLine(card, "Receiver", o.receiverName + " (" + o.receiverPhone + ")");
  if (!withAccept) {
    addLine(card, "Customer", o.customerName + " (" + o.customerPhone + ")");
    if (o.acceptedAt) addLine(card, "Accepted", formatTime(o.acceptedAt));
    if (o.pickedUpAt) addLine(card, "Picked up", formatTime(o.pickedUpAt));
    if (o.deliveredAt) addLine(card, "Delivered", formatTime(o.deliveredAt));

    const next = NEXT_STEP[o.status];
    if (next) {
      const stepBtn = document.createElement("button");
      stepBtn.textContent = next.label;
      stepBtn.addEventListener("click", () => advanceOrder(o.id, next, stepBtn));
      card.appendChild(stepBtn);
    }
  }

  if (withAccept) {
    const btn = document.createElement("button");
    btn.textContent = "Accept delivery";
    btn.addEventListener("click", () => acceptOrder(o.id, btn));
    card.appendChild(btn);
  }
  return card;
}

function renderList(boxId, orders, withAccept, emptyText) {
  const box = $(boxId);
  box.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sub";
    empty.textContent = emptyText;
    box.appendChild(empty);
    return;
  }
  orders.forEach((o) => box.appendChild(buildCard(o, withAccept)));
}

function listenToOpenOrders() {
  const q = query(collection(db, "orders"), where("status", "==", "requested"));
  onSnapshot(
    q,
    (snap) => {
      $("openMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(a) - millis(b)); // oldest first
      renderList("openOrders", orders, true, "No open requests right now.");
    },
    (err) => {
      $("openMsg").textContent = "Could not load requests (" + err.code + ")";
    }
  );
}

function listenToMyOrders(uid) {
  const q = query(collection(db, "orders"), where("driverId", "==", uid));
  onSnapshot(
    q,
    (snap) => {
      $("mineMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(b) - millis(a));
      renderList("myOrders", orders, false, "You have no deliveries yet.");
    },
    (err) => {
      $("mineMsg").textContent = "Could not load your deliveries (" + err.code + ")";
    }
  );
}

async function advanceOrder(orderId, step, btn) {
  // Marking delivered cannot be undone, so ask first.
  if (step.status === "delivered" && !confirm("Mark this delivery as delivered?")) return;
  $("mineMsg").textContent = "";
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: step.status,
      [step.timeField]: serverTimestamp()
    });
  } catch (err) {
    btn.disabled = false;
    $("mineMsg").textContent = "Could not update (" + (err.code || err.message) + ").";
  }
}

async function acceptOrder(orderId, btn) {
  $("openMsg").textContent = "";
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: "accepted",
      driverId: currentUser.uid,
      driverName: profile.name,
      driverPhone: profile.phone,
      acceptedAt: serverTimestamp()
    });
  } catch (err) {
    btn.disabled = false;
    $("openMsg").textContent =
      err.code === "permission-denied"
        ? "Could not accept. Someone else may have taken it already."
        : "Could not accept (" + (err.code || err.message) + ").";
  }
}
