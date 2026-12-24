
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "myverse-28a4f.firebaseapp.com",
  projectId: "myverse-28a4f",
  messagingSenderId: "771044368361",
  appId: "1:771044368361:web:6356b720d3d36400bb7578",
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const auth = getAuth(app);

export default app;
