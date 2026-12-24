
import { useMemo, useState, useEffect } from "react";
import "./App.css";

import {
  collection,
  addDoc,
  onSnapshot,
  query,
  where,
  writeBatch,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp
} from "firebase/firestore";

import {
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signOut
} from "firebase/auth";

import { db, auth } from "./services/firebase";

const categories = [
  "All",
  "Movies",
  "Anime",
  "Web Series",
  "Storyline Games"
];

const emptyForm = {
  title: "",
  category: "Movies",
  year: "",
  rating: "",
  genre: "",
  poster: "",
  description: ""
};

const validCategories = categories.slice(1);

function PosterCard({ item, onSelect }) {
  return (
    <button
      className="poster-card"
      onClick={() => onSelect(item)}
    >
      <div className="poster-image">
        <img
          src={item.poster}
          alt={item.title}
          loading="lazy"
          onError={e => {
            e.currentTarget.style.display = "none";
          }}
        />
        <span className="poster-rating">
          ★ {item.rating}/10
        </span>
      </div>

      <div className="poster-info">
        <h3>{item.title}</h3>
        <p>{item.genre}</p>
      </div>
    </button>
  );
}

export default function App() {
  const [activeCategory, setActiveCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);

  const [showAdd, setShowAdd] = useState(false);
  const [uploadMode, setUploadMode] = useState("single");
  const [form, setForm] = useState(emptyForm);
  const [bulkJSON, setBulkJSON] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [allMovies, setAllMovies] = useState([]);
  const [firebaseError, setFirebaseError] = useState("");

  // AUTHENTICATION

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      currentUser => {
        setUser(currentUser);
        setAuthLoading(false);
      }
    );

    return unsubscribe;
  }, []);

  // FIRESTORE LISTENER

  useEffect(() => {
    if (!user) {
      setAllMovies([]);
      return;
    }

    const titlesQuery = query(
      collection(db, "titles"),
      where("userId", "==", user.uid)
    );

    const unsubscribe = onSnapshot(
      titlesQuery,
      snapshot => {
        const savedTitles = snapshot.docs.map(item => ({
          ...item.data(),
          id: item.id
        }));

        setAllMovies(savedTitles);
        setFirebaseError("");
      },
      error => {
        console.error(error);
        setFirebaseError(error.message);
      }
    );

    return unsubscribe;
  }, [user]);

  // LOGIN

  const handleGoogleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      alert("Login failed: " + error.message);
    }
  };

  // LOGOUT

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setShowAdd(false);
      setEditingId(null);
      setForm(emptyForm);
      setSelected(null);
    } catch (error) {
      alert(error.message);
    }
  };

  // VALIDATE TITLE

  const validateTitle = item => {
    if (!item.title?.trim()) {
      throw new Error("Title is required.");
    }

    if (!validCategories.includes(item.category)) {
      throw new Error("Select a valid category.");
    }

    const year = Number(item.year);
    const rating = Number(item.rating);

    if (!Number.isInteger(year) || year < 1900 || year > 2100) {
      throw new Error("Enter a valid release year.");
    }

    if (!Number.isFinite(rating) || rating < 0 || rating > 10) {
      throw new Error("Rating must be between 0 and 10.");
    }

    if (!item.genre?.trim()) {
      throw new Error("Genre is required.");
    }

    if (!item.poster?.trim()) {
      throw new Error("Poster URL is required.");
    }

    try {
      const url = new URL(item.poster);

      if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error();
      }
    } catch {
      throw new Error("Enter a valid poster image URL.");
    }

    return {
      title: item.title.trim(),
      category: item.category,
      year,
      rating,
      genre: item.genre.trim(),
      poster: item.poster.trim(),
      description: item.description?.trim() || ""
    };
  };

  // SINGLE UPLOAD AND EDIT

  const handleSingleUpload = async e => {
    e.preventDefault();

    if (!user) {
      alert("Please sign in first.");
      return;
    }

    setSaving(true);

    try {
      const newTitle = validateTitle(form);

      if (editingId) {
        await updateDoc(doc(db, "titles", editingId), {
          ...newTitle,
          updatedAt: serverTimestamp()
        });

        alert("Title updated successfully!");
      } else {
        await addDoc(collection(db, "titles"), {
          ...newTitle,
          userId: user.uid,
          createdAt: serverTimestamp()
        });

        alert("Successfully added to MYVERSE!");
      }

      setForm(emptyForm);
      setEditingId(null);
      setShowAdd(false);
    } catch (error) {
      alert("Upload failed: " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // EDIT SELECTED TITLE

  const handleEditSelected = () => {
    if (!selected) return;

    setForm({
      title: selected.title || "",
      category: selected.category || "Movies",
      year: String(selected.year ?? ""),
      rating: String(selected.rating ?? ""),
      genre: selected.genre || "",
      poster: selected.poster || "",
      description: selected.description || ""
    });

    setEditingId(selected.id);
    setUploadMode("single");
    setSelected(null);
    setShowAdd(true);
  };

  // DELETE SELECTED TITLE

  const handleDeleteSelected = async () => {
    if (!selected || !user) return;

    const confirmed = window.confirm(
      `Delete "${selected.title}" from MYVERSE?`
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "titles", selected.id));
      setSelected(null);
      alert("Title deleted successfully!");
    } catch (error) {
      alert("Delete failed: " + error.message);
    }
  };

  // BULK UPLOAD

  const handleBulkUpload = async () => {
    if (!user) {
      alert("Please sign in first.");
      return;
    }

    setSaving(true);

    try {
      const entries = JSON.parse(bulkJSON);

      if (!Array.isArray(entries) || entries.length === 0) {
        throw new Error("Enter a non-empty JSON array.");
      }

      if (entries.length > 500) {
        throw new Error("Maximum 500 titles per import.");
      }

      const validatedEntries = entries.map(validateTitle);
      const batch = writeBatch(db);

      validatedEntries.forEach(item => {
        const newDoc = doc(collection(db, "titles"));

        batch.set(newDoc, {
          ...item,
          userId: user.uid,
          createdAt: serverTimestamp()
        });
      });

      await batch.commit();

      setBulkJSON("");
      setShowAdd(false);

      alert(`${validatedEntries.length} titles imported!`);
    } catch (error) {
      alert("Bulk upload failed: " + error.message);
    } finally {
      setSaving(false);
    }
  };

  // CATEGORY COUNTS

  const categoryCounts = {
    All: allMovies.length,
    Movies: allMovies.filter(x => x.category === "Movies").length,
    Anime: allMovies.filter(x => x.category === "Anime").length,
    "Web Series": allMovies.filter(x => x.category === "Web Series").length,
    "Storyline Games": allMovies.filter(x => x.category === "Storyline Games").length
  };

  // FEATURED TITLES - TOP 5 HIGHEST RATED

  const featuredTitles = useMemo(() => {
    return [...allMovies]
      .sort((a, b) => Number(b.rating) - Number(a.rating))
      .slice(0, 5);
  }, [allMovies]);

  // SELECTED CATEGORY FILTER

  const filtered = useMemo(() => {
    return allMovies.filter(item => {
      const matchesCategory =
        activeCategory === "All" ||
        item.category === activeCategory;

      const matchesSearch =
        item.title.toLowerCase().includes(search.toLowerCase());

      return matchesCategory && matchesSearch;
    });
  }, [allMovies, activeCategory, search]);

  const categoryTitle =
    activeCategory === "All"
      ? "All Titles"
      : activeCategory === "Storyline Games"
        ? "Games"
        : activeCategory;

  return (
    <div className="app">

      {/* NAVBAR */}

      <header className="navbar">

        <a className="logo" href="#">
          MY<span>VERSE</span>
        </a>

        <nav className="nav-links">
          {categories.map(category => (
            <button
              key={category}
              className={activeCategory === category ? "active" : ""}
              onClick={() => setActiveCategory(category)}
            >
              {category === "All" ? "Home" : category}
            </button>
          ))}
        </nav>

        <div className="nav-actions">

          <input
            className="search-input"
            placeholder="Search your vault..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          {authLoading ? (
            <button className="add-button" disabled>
              Loading...
            </button>
          ) : user ? (
            <>
              <button
                className="add-button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyForm);
                  setUploadMode("single");
                  setShowAdd(true);
                }}
              >
                + Add
              </button>

              <button className="add-button" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <button className="add-button" onClick={handleGoogleLogin}>
              Sign in
            </button>
          )}

        </div>
      </header>

      <main>

        {/* HERO */}

        <section className="hero">

          <div className="hero-content">

            <span className="hero-label">
              YOUR PERSONAL ENTERTAINMENT VAULT
            </span>

            <h1>
              Every story.<br />
              <span>One universe.</span>
            </h1>

            <p>
              Your movies, anime, series and unforgettable
              gaming stories — all in one place.
            </p>

            <div className="hero-buttons">

              <button
                className="primary-button"
                onClick={() => {
                  setActiveCategory("All");
                  document.getElementById("collection")?.scrollIntoView({
                    behavior: "smooth"
                  });
                }}
              >
                Explore Collection
              </button>

              <span className="private-label">
                🔒 Private collection
              </span>

            </div>
          </div>

          <div className="hero-glow" />

        </section>

        {/* FEATURED TITLES */}

        {featuredTitles.length > 0 && (
          <section className="featured-section">

            <div className="section-heading">
              <h2>Featured Titles</h2>
              <span>Top rated in your collection</span>
            </div>

            <div className="poster-row">
              {featuredTitles.map(item => (
                <PosterCard
                  key={item.id}
                  item={item}
                  onSelect={setSelected}
                />
              ))}
            </div>

          </section>
        )}

        {/* CLICKABLE CATEGORY NAVIGATION */}

        <div className="collection-summary" id="collection">

          {categories.map(category => (
            <button
              key={category}
              type="button"
              className={
                activeCategory === category
                  ? "category-stat active"
                  : "category-stat"
              }
              onClick={() => {
                setActiveCategory(category);
                document.getElementById("collection")?.scrollIntoView({
                  behavior: "smooth",
                  block: "center"
                });
              }}
            >

              <strong>{categoryCounts[category]}</strong>

              <span>
                {category === "All"
                  ? "Total titles"
                  : category === "Storyline Games"
                    ? "Games"
                    : category}
              </span>

            </button>
          ))}

        </div>

        {/* FIREBASE ERROR */}

        {firebaseError && (
          <div className="empty-state">
            Firebase error: {firebaseError}
          </div>
        )}

        {/* SELECTED COLLECTION */}

        <div className="library">

          <section className="content-section">

            <div className="section-heading">
              <h2>{categoryTitle}</h2>
              <span>{filtered.length} titles</span>
            </div>

            {filtered.length > 0 ? (
              <div className="poster-grid">
                {filtered.map(item => (
                  <PosterCard
                    key={item.id}
                    item={item}
                    onSelect={setSelected}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                {search
                  ? "No matching titles found. Try another search."
                  : `No ${categoryTitle.toLowerCase()} in your universe yet. Add your first title!`}
              </div>
            )}

          </section>

        </div>

      </main>

      {/* FOOTER */}

      <footer>
        MYVERSE <span>·</span> YOUR STORIES, YOUR UNIVERSE.
      </footer>

      {/* DETAILS POPUP */}

      {selected && (
        <div
          className="modal-backdrop"
          onClick={() => setSelected(null)}
        >

          <div
            className="details-modal"
            onClick={e => e.stopPropagation()}
          >

            <button
              className="close-button"
              onClick={() => setSelected(null)}
            >
              ×
            </button>

            <img
              src={selected.poster}
              alt={selected.title}
            />

            <div className="modal-content">

              <span className="hero-label">
                {selected.category}
              </span>

              <h2>{selected.title}</h2>

              <p className="modal-meta">
                ★ {selected.rating}/10 · {selected.year} · {selected.genre}
              </p>

              <p>{selected.description}</p>

              <div
                className="modal-actions"
                style={{
                  display: "flex",
                  gap: "12px",
                  flexWrap: "wrap",
                  marginTop: "24px"
                }}
              >

                <button
                  type="button"
                  className="primary-button"
                  onClick={handleEditSelected}
                >
                  Edit
                </button>

                <button
                  type="button"
                  className="primary-button"
                  style={{ background: "#8b1e1e" }}
                  onClick={handleDeleteSelected}
                >
                  Delete
                </button>

              </div>

            </div>
          </div>
        </div>
      )}

      {/* UPLOAD POPUP */}

      {showAdd && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!saving) {
              setShowAdd(false);
              setEditingId(null);
            }
          }}
        >

          <div
            className="upload-modal"
            onClick={e => e.stopPropagation()}
          >

            <button
              className="close-button"
              disabled={saving}
              onClick={() => {
                setShowAdd(false);
                setEditingId(null);
              }}
            >
              ×
            </button>

            <span className="hero-label">
              MYVERSE LIBRARY
            </span>

            <h2>
              {editingId ? "Edit title" : "Add to your universe"}
            </h2>

            {!editingId && (
              <div className="upload-tabs">

                <button
                  type="button"
                  className={uploadMode === "single" ? "active" : ""}
                  onClick={() => setUploadMode("single")}
                >
                  Single Upload
                </button>

                <button
                  type="button"
                  className={uploadMode === "bulk" ? "active" : ""}
                  onClick={() => setUploadMode("bulk")}
                >
                  Bulk Upload
                </button>

              </div>
            )}

            {/* SINGLE UPLOAD */}

            {uploadMode === "single" || editingId ? (

              <form
                onSubmit={handleSingleUpload}
                className="upload-form"
              >

                <input
                  required
                  placeholder="Title"
                  value={form.title}
                  onChange={e => setForm({
                    ...form,
                    title: e.target.value
                  })}
                />

                <select
                  value={form.category}
                  onChange={e => setForm({
                    ...form,
                    category: e.target.value
                  })}
                >
                  {validCategories.map(category => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>

                <input
                  required
                  type="number"
                  placeholder="Release year"
                  min="1900"
                  max="2100"
                  value={form.year}
                  onChange={e => setForm({
                    ...form,
                    year: e.target.value
                  })}
                />

                <input
                  required
                  type="number"
                  placeholder="Rating (0–10)"
                  min="0"
                  max="10"
                  step="0.1"
                  value={form.rating}
                  onChange={e => setForm({
                    ...form,
                    rating: e.target.value
                  })}
                />

                <input
                  required
                  placeholder="Genre"
                  value={form.genre}
                  onChange={e => setForm({
                    ...form,
                    genre: e.target.value
                  })}
                />

                <input
                  required
                  type="url"
                  placeholder="Poster image URL"
                  value={form.poster}
                  onChange={e => setForm({
                    ...form,
                    poster: e.target.value
                  })}
                />

                <textarea
                  placeholder="Description"
                  rows="4"
                  value={form.description}
                  onChange={e => setForm({
                    ...form,
                    description: e.target.value
                  })}
                />

                <button
                  type="submit"
                  className="primary-button"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editingId
                      ? "Save Changes"
                      : "Add to MYVERSE"}
                </button>

              </form>

            ) : (

              /* BULK UPLOAD */

              <div className="upload-form">

                <p>Paste a JSON array containing your titles.</p>

                <textarea
                  rows="12"
                  placeholder={`[
  {
    "title": "Interstellar",
    "category": "Movies",
    "year": 2014,
    "rating": 10,
    "genre": "Sci-Fi",
    "poster": "https://example.com/poster.jpg",
    "description": "A space adventure."
  }
]`}
                  value={bulkJSON}
                  onChange={e => setBulkJSON(e.target.value)}
                />

                <button
                  type="button"
                  className="primary-button"
                  onClick={handleBulkUpload}
                  disabled={saving}
                >
                  {saving ? "Uploading..." : "Import Titles"}
                </button>

              </div>
            )}

          </div>
        </div>
      )}

    </div>
  );
}
