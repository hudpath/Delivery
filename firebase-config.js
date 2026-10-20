// Paste your own Firebase project settings below.
// Firebase console > Project settings > Your apps > Web app > Config
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDUlxD5SAYwJO_5sUgmc9gLzpf_KdseMtE",
  authDomain: "zerux-81c1c.firebaseapp.com",
  projectId: "zerux-81c1c",
  appId: "1:468248205076:web:b3f496cbefeee1ae9d5401"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
