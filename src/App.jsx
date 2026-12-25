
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

const validCategories = categories.slice(1);

// Existing titles without a status are automatically treated as completed.
const getTitleStatus = item => item.status || "completed";

const emptyForm = {
  title: "",
  category: "Movies",
  year: "",
  rating: "",
  genre: "",
  poster: "",
  description: "",
  status: "completed"
};

function PosterCard({ item, onSelect, onHover }) {
  const status = getTitleStatus(item);

  return (
    <button
      type="button"
      className="poster-card"
      onClick={() => onSelect(item)}
      onMouseEnter={() => onHover?.(item)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(item)}
      onBlur={() => onHover?.(null)}
    >
      <div className="poster-image">
        {item.poster ? (
          <img
            src={item.poster}
            alt={item.title}
            loading="lazy"
            onError={e => {
              e.currentTarget.style.display = "none";
            }}
          />
        ) : (
          <div className="poster-placeholder">NO POSTER</div>
        )}

        <span className="poster-rating">
          ★ {Number(item.rating || 0).toFixed(1)}/10
        </span>

        {status === "plan" && (
          <span className="watchlist-badge">
            PLAN TO WATCH
          </span>
        )}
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
  const [activeLibraryTab, setActiveLibraryTab] = useState("completed");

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

  // FILTERS AND SORTING

  const [sortBy, setSortBy] = useState("default");
  const [genreFilter, setGenreFilter] = useState("All");
  const [collectionFilter, setCollectionFilter] = useState("All");
  const [hoveredTitle, setHoveredTitle] = useState(null);

  // CUSTOM COLLECTIONS

  const [customCollections, setCustomCollections] = useState([]);
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [collectionName, setCollectionName] = useState("");
  const [editingCollectionId, setEditingCollectionId] = useState(null);
  const [collectionSaving, setCollectionSaving] = useState(false);

  // AUTHENTICATION

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, currentUser => {
      setUser(currentUser);
      setAuthLoading(false);
    });

    return unsubscribe;
  }, []);

  // FIRESTORE TITLES LISTENER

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

  // FIRESTORE CUSTOM COLLECTIONS LISTENER

  useEffect(() => {
    if (!user) {
      setCustomCollections([]);
      return;
    }

    const collectionsQuery = query(
      collection(db, "collections"),
      where("userId", "==", user.uid)
    );

    const unsubscribe = onSnapshot(
      collectionsQuery,
      snapshot => {
        setCustomCollections(
          snapshot.docs.map(item => ({
            ...item.data(),
            id: item.id
          }))
        );
      },
      error => {
        console.error("Collections error:", error);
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
      const url = new URL(item.poster.trim());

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
      description: item.description?.trim() || "",
      status: item.status === "plan" ? "plan" : "completed"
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
          collectionIds: [],
          createdAt: serverTimestamp()
        });

        alert(
          newTitle.status === "plan"
            ? "Added to your Watchlist!"
            : "Successfully added to MYVERSE!"
        );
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
      description: selected.description || "",
      status: getTitleStatus(selected)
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

  // CHANGE WATCH STATUS

  const handleChangeStatus = async nextStatus => {
    if (!selected || !user) return;

    try {
      await updateDoc(doc(db, "titles", selected.id), {
        status: nextStatus,
        updatedAt: serverTimestamp()
      });

      setSelected({
        ...selected,
        status: nextStatus
      });

      setActiveLibraryTab(
        nextStatus === "plan" ? "watchlist" : "completed"
      );

      alert(
        nextStatus === "completed"
          ? "Moved to Completed!"
          : "Added to your Watchlist!"
      );
    } catch (error) {
      alert("Could not update status: " + error.message);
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
          collectionIds: [],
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

  // CREATE OR UPDATE CUSTOM COLLECTION

  const handleSaveCollection = async e => {
    e.preventDefault();

    if (!user || !collectionName.trim()) return;

    setCollectionSaving(true);

    try {
      if (editingCollectionId) {
        await updateDoc(
          doc(db, "collections", editingCollectionId),
          {
            name: collectionName.trim(),
            updatedAt: serverTimestamp()
          }
        );
      } else {
        await addDoc(collection(db, "collections"), {
          name: collectionName.trim(),
          userId: user.uid,
          createdAt: serverTimestamp()
        });
      }

      setCollectionName("");
      setEditingCollectionId(null);
      setShowCollectionModal(false);
    } catch (error) {
      alert("Collection save failed: " + error.message);
    } finally {
      setCollectionSaving(false);
    }
  };

  // EDIT COLLECTION

  const handleEditCollection = item => {
    setCollectionName(item.name);
    setEditingCollectionId(item.id);
    setShowCollectionModal(true);
  };

  // DELETE COLLECTION

  const handleDeleteCollection = async item => {
    const confirmed = window.confirm(
      `Delete collection "${item.name}"? Titles inside it will not be deleted.`
    );

    if (!confirmed) return;

    try {
      const batch = writeBatch(db);

      allMovies
        .filter(title => (title.collectionIds || []).includes(item.id))
        .forEach(title => {
          batch.update(doc(db, "titles", title.id), {
            collectionIds: (title.collectionIds || []).filter(
              id => id !== item.id
            )
          });
        });

      batch.delete(doc(db, "collections", item.id));
      await batch.commit();

      if (collectionFilter === item.id) {
        setCollectionFilter("All");
      }

      alert("Collection deleted.");
    } catch (error) {
      alert("Could not delete collection: " + error.message);
    }
  };

  // ADD OR REMOVE TITLE FROM A COLLECTION

  const toggleTitleCollection = async (collectionId, checked) => {
    if (!selected) return;

    const currentIds = selected.collectionIds || [];

    const updatedIds = checked
      ? [...new Set([...currentIds, collectionId])]
      : currentIds.filter(id => id !== collectionId);

    try {
      await updateDoc(doc(db, "titles", selected.id), {
        collectionIds: updatedIds,
        updatedAt: serverTimestamp()
      });

      setSelected({
        ...selected,
        collectionIds: updatedIds
      });
    } catch (error) {
      alert("Could not update collection: " + error.message);
    }
  };

  // SEPARATE COMPLETED AND WATCHLIST TITLES

  const completedMovies = useMemo(
    () => allMovies.filter(item => getTitleStatus(item) === "completed"),
    [allMovies]
  );

  const watchlistMovies = useMemo(
    () => allMovies.filter(item => getTitleStatus(item) === "plan"),
    [allMovies]
  );

  // CATEGORY COUNTS

  const categoryCounts = {
    All: completedMovies.length,
    Movies: completedMovies.filter(x => x.category === "Movies").length,
    Anime: completedMovies.filter(x => x.category === "Anime").length,
    "Web Series": completedMovies.filter(
      x => x.category === "Web Series"
    ).length,
    "Storyline Games": completedMovies.filter(
      x => x.category === "Storyline Games"
    ).length
  };

  // FEATURED TITLES - COMPLETED ONLY

  const featuredTitles = useMemo(() => {
    return [...completedMovies]
      .sort((a, b) => Number(b.rating) - Number(a.rating))
      .slice(0, 5);
  }, [completedMovies]);

  // AVAILABLE GENRES

  const availableGenres = useMemo(() => {
    const source =
      activeLibraryTab === "watchlist"
        ? watchlistMovies
        : completedMovies;

    const genres = source.flatMap(item =>
      (item.genre || "")
        .split(/[,·|]/)
        .map(genre => genre.trim())
        .filter(Boolean)
    );

    return ["All", ...new Set(genres)].sort((a, b) => {
      if (a === "All") return -1;
      if (b === "All") return 1;
      return a.localeCompare(b);
    });
  }, [completedMovies, watchlistMovies, activeLibraryTab]);

  // STATISTICS - COMPLETED TITLES

  const averageRating = useMemo(() => {
    if (!completedMovies.length) return "0.0";

    const total = completedMovies.reduce(
      (sum, item) => sum + Number(item.rating || 0),
      0
    );

    return (total / completedMovies.length).toFixed(1);
  }, [completedMovies]);

  const highestRated = useMemo(() => {
    if (!completedMovies.length) return null;

    return [...completedMovies].sort(
      (a, b) => Number(b.rating) - Number(a.rating)
    )[0];
  }, [completedMovies]);

  const favouriteGenre = useMemo(() => {
    const counts = {};

    completedMovies.forEach(item => {
      (item.genre || "")
        .split(/[,·|]/)
        .map(x => x.trim())
        .filter(Boolean)
        .forEach(genre => {
          counts[genre] = (counts[genre] || 0) + 1;
        });
    });

    const entries = Object.entries(counts).sort(
      (a, b) => b[1] - a[1]
    );

    return entries.length ? entries[0][0] : "—";
  }, [completedMovies]);

  // FILTER AND SORT TITLES

  const filtered = useMemo(() => {
    const source =
      activeLibraryTab === "watchlist"
        ? watchlistMovies
        : completedMovies;

    let result = source.filter(item => {
      const matchesCategory =
        activeCategory === "All" ||
        item.category === activeCategory;

      const matchesSearch =
        item.title.toLowerCase().includes(search.toLowerCase());

      const titleGenres = (item.genre || "")
        .split(/[,·|]/)
        .map(x => x.trim().toLowerCase());

      const matchesGenre =
        genreFilter === "All" ||
        titleGenres.includes(genreFilter.toLowerCase());

      const matchesCollection =
        collectionFilter === "All" ||
        (item.collectionIds || []).includes(collectionFilter);

      return (
        matchesCategory &&
        matchesSearch &&
        matchesGenre &&
        matchesCollection
      );
    });

    result = [...result];

    switch (sortBy) {
      case "rating":
        result.sort((a, b) => Number(b.rating) - Number(a.rating));
        break;

      case "rating-low":
        result.sort((a, b) => Number(a.rating) - Number(b.rating));
        break;

      case "year":
        result.sort((a, b) => Number(b.year) - Number(a.year));
        break;

      case "year-old":
        result.sort((a, b) => Number(a.year) - Number(b.year));
        break;

      case "title":
        result.sort((a, b) => a.title.localeCompare(b.title));
        break;

      case "recent":
        result.sort((a, b) => {
          const dateA = a.createdAt?.seconds || 0;
          const dateB = b.createdAt?.seconds || 0;
          return dateB - dateA;
        });
        break;

      default:
        break;
    }

    return result;
  }, [
    completedMovies,
    watchlistMovies,
    activeLibraryTab,
    activeCategory,
    search,
    genreFilter,
    collectionFilter,
    sortBy
  ]);

  const categoryTitle =
    activeCategory === "All"
      ? "All Titles"
      : activeCategory === "Storyline Games"
        ? "Games"
        : activeCategory;

  const activeCollection = customCollections.find(
    item => item.id === collectionFilter
  );

  const libraryHeading =
    activeCollection
      ? activeCollection.name
      : activeLibraryTab === "watchlist"
        ? "My Watchlist"
        : categoryTitle;

  const heroImage = hoveredTitle?.poster || "";

  // RESET FILTERS

  const resetFilters = () => {
    setSearch("");
    setGenreFilter("All");
    setCollectionFilter("All");
    setSortBy("default");
    setActiveCategory("All");
  };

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

        <section
          className={`hero ${heroImage ? "hero-has-image" : ""}`}
          style={
            heroImage
              ? { "--hero-image": `url("${heroImage}")` }
              : {}
          }
        >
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
                  setActiveLibraryTab("completed");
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
              <span>Hover over a poster to change the hero background</span>
            </div>

            <div className="poster-row">
              {featuredTitles.map(item => (
                <PosterCard
                  key={item.id}
                  item={item}
                  onSelect={setSelected}
                  onHover={setHoveredTitle}
                />
              ))}
            </div>
          </section>
        )}

        {/* CATEGORY BAR */}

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
                  ? "Completed titles"
                  : category === "Storyline Games"
                    ? "Games"
                    : category}
              </span>
            </button>
          ))}
        </div>

        {/* PERSONAL STATISTICS */}

        <section className="stats-section">
          <div className="section-heading">
            <h2>Your MYVERSE Statistics</h2>
            <span>Based on your completed collection</span>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <span className="stat-icon">🎬</span>
              <div>
                <strong>{completedMovies.length}</strong>
                <p>Completed titles</p>
              </div>
            </div>

            <div className="stat-card">
              <span className="stat-icon">📋</span>
              <div>
                <strong>{watchlistMovies.length}</strong>
                <p>Plan to watch</p>
              </div>
            </div>

            <div className="stat-card">
              <span className="stat-icon">⭐</span>
              <div>
                <strong>{averageRating}/10</strong>
                <p>Average rating</p>
              </div>
            </div>

            <div className="stat-card">
              <span className="stat-icon">🏆</span>
              <div>
                <strong className="stat-long">
                  {highestRated?.title || "—"}
                </strong>
                <p>Highest rated title</p>
              </div>
            </div>
          </div>
        </section>

        {/* CUSTOM COLLECTIONS */}

        <section className="custom-collections-section">
          <div className="section-heading collection-heading">
            <div>
              <h2>My Collections</h2>
              <span>Your own shelves, your own universe</span>
            </div>

            {user && (
              <button
                className="small-red-button"
                onClick={() => {
                  setCollectionName("");
                  setEditingCollectionId(null);
                  setShowCollectionModal(true);
                }}
              >
                + Create Collection
              </button>
            )}
          </div>

          <div className="custom-collection-list">
            <button
              className={
                collectionFilter === "All"
                  ? "collection-chip active"
                  : "collection-chip"
              }
              onClick={() => setCollectionFilter("All")}
            >
              All Titles
            </button>

            {customCollections.map(item => (
              <div className="collection-chip-wrap" key={item.id}>
                <button
                  className={
                    collectionFilter === item.id
                      ? "collection-chip active"
                      : "collection-chip"
                  }
                  onClick={() => {
                    setCollectionFilter(item.id);
                    setActiveCategory("All");
                  }}
                >
                  {item.name}
                </button>

                <button
                  className="collection-edit-button"
                  title="Edit collection"
                  onClick={() => handleEditCollection(item)}
                >
                  ✎
                </button>

                <button
                  className="collection-delete-button"
                  title="Delete collection"
                  onClick={() => handleDeleteCollection(item)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* FIREBASE ERROR */}

        {firebaseError && (
          <div className="empty-state">
            Firebase error: {firebaseError}
          </div>
        )}

        {/* LIBRARY */}

        <div className="library">
          <section className="content-section">

            <div className="section-heading">
              <h2>{libraryHeading}</h2>
              <span>{filtered.length} titles</span>
            </div>

            {/* COMPLETED AND WATCHLIST TABS */}

            <div className="upload-tabs library-tabs">
              <button
                type="button"
                className={
                  activeLibraryTab === "completed" ? "active" : ""
                }
                onClick={() => {
                  setActiveLibraryTab("completed");
                  setGenreFilter("All");
                }}
              >
                ✓ Completed ({completedMovies.length})
              </button>

              <button
                type="button"
                className={
                  activeLibraryTab === "watchlist" ? "active" : ""
                }
                onClick={() => {
                  setActiveLibraryTab("watchlist");
                  setGenreFilter("All");
                }}
              >
                + Watchlist ({watchlistMovies.length})
              </button>
            </div>

            {/* SORT AND FILTER */}

            <div className="filter-bar">
              <div className="filter-control">
                <label>Sort by</label>
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value)}
                >
                  <option value="default">Default order</option>
                  <option value="recent">Recently added</option>
                  <option value="rating">Highest rating</option>
                  <option value="rating-low">Lowest rating</option>
                  <option value="year">Newest year</option>
                  <option value="year-old">Oldest year</option>
                  <option value="title">Title A–Z</option>
                </select>
              </div>

              <div className="filter-control">
                <label>Genre</label>
                <select
                  value={genreFilter}
                  onChange={e => setGenreFilter(e.target.value)}
                >
                  {availableGenres.map(genre => (
                    <option key={genre} value={genre}>
                      {genre === "All" ? "All genres" : genre}
                    </option>
                  ))}
                </select>
              </div>

              <button className="reset-filter" onClick={resetFilters}>
                Reset filters
              </button>
            </div>

            {/* POSTER GRID */}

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
                {search ||
                genreFilter !== "All" ||
                collectionFilter !== "All"
                  ? "No matching titles found. Try changing your filters."
                  : activeLibraryTab === "watchlist"
                    ? "Your Watchlist is empty. Add titles you plan to watch!"
                    : `No ${categoryTitle.toLowerCase()} in your completed collection yet.`}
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

            {selected.poster ? (
              <img
                src={selected.poster}
                alt={selected.title}
              />
            ) : (
              <div className="poster-placeholder modal-placeholder">
                NO POSTER
              </div>
            )}

            <div className="modal-content">
              <span className="hero-label">
                {selected.category}
              </span>

              <h2>{selected.title}</h2>

              <p className="modal-meta">
                ★ {selected.rating}/10 · {selected.year} · {selected.genre}
              </p>

              <p>{selected.description}</p>

              {/* WATCH STATUS */}

              <div className="title-collections">
                <h3>Watch status</h3>

                {getTitleStatus(selected) === "plan" ? (
                  <>
                    <p className="muted-text">
                      This title is in your Watchlist.
                    </p>

                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => handleChangeStatus("completed")}
                    >
                      ✓ Mark as Completed
                    </button>
                  </>
                ) : (
                  <>
                    <p className="muted-text">
                      This title is in your Completed collection.
                    </p>

                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => handleChangeStatus("plan")}
                    >
                      + Move to Watchlist
                    </button>
                  </>
                )}
              </div>

              {/* ASSIGN TO MULTIPLE COLLECTIONS */}

              <div className="title-collections">
                <h3>Add to collections</h3>

                {customCollections.length > 0 ? (
                  customCollections.map(item => (
                    <label
                      className="collection-checkbox"
                      key={item.id}
                    >
                      <input
                        type="checkbox"
                        checked={(selected.collectionIds || []).includes(
                          item.id
                        )}
                        onChange={e =>
                          toggleTitleCollection(item.id, e.target.checked)
                        }
                      />
                      {item.name}
                    </label>
                  ))
                ) : (
                  <p className="muted-text">
                    Create a collection first to organise this title.
                  </p>
                )}
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleEditSelected}
                >
                  Edit
                </button>

                <button
                  type="button"
                  className="primary-button delete-action"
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

            {uploadMode === "single" || editingId ? (
              <form
                onSubmit={handleSingleUpload}
                className="upload-form"
              >
                <input
                  required
                  placeholder="Title"
                  value={form.title}
                  onChange={e =>
                    setForm({ ...form, title: e.target.value })
                  }
                />

                <select
                  value={form.category}
                  onChange={e =>
                    setForm({ ...form, category: e.target.value })
                  }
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
                  onChange={e =>
                    setForm({ ...form, year: e.target.value })
                  }
                />

                <input
                  required
                  type="number"
                  placeholder="Rating (0–10)"
                  min="0"
                  max="10"
                  step="0.1"
                  value={form.rating}
                  onChange={e =>
                    setForm({ ...form, rating: e.target.value })
                  }
                />

                <input
                  required
                  placeholder="Genre"
                  value={form.genre}
                  onChange={e =>
                    setForm({ ...form, genre: e.target.value })
                  }
                />

                <input
                  required
                  type="url"
                  placeholder="Poster image URL"
                  value={form.poster}
                  onChange={e =>
                    setForm({ ...form, poster: e.target.value })
                  }
                />

                {/* SELECT WATCH STATUS */}

                <label className="status-form-label">
                  Watch status
                </label>

                <select
                  value={form.status}
                  onChange={e =>
                    setForm({ ...form, status: e.target.value })
                  }
                >
                  <option value="completed">Completed</option>
                  <option value="plan">Plan to Watch</option>
                </select>

                <textarea
                  placeholder="Description"
                  rows="4"
                  value={form.description}
                  onChange={e =>
                    setForm({ ...form, description: e.target.value })
                  }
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
              <div className="upload-form">
                <p>
                  Paste a JSON array containing your titles.
                  You can optionally include a status of "plan"
                  for Watchlist titles. Without it, titles are Completed.
                </p>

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
    "description": "A space adventure.",
    "status": "completed"
  },
  {
    "title": "Inception",
    "category": "Movies",
    "year": 2010,
    "rating": 9,
    "genre": "Sci-Fi",
    "poster": "https://example.com/poster.jpg",
    "status": "plan"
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

      {/* CREATE / EDIT COLLECTION POPUP */}

      {showCollectionModal && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!collectionSaving) {
              setShowCollectionModal(false);
              setCollectionName("");
              setEditingCollectionId(null);
            }
          }}
        >
          <form
            className="collection-modal"
            onSubmit={handleSaveCollection}
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              className="close-button"
              onClick={() => {
                setShowCollectionModal(false);
                setCollectionName("");
                setEditingCollectionId(null);
              }}
            >
              ×
            </button>

            <span className="hero-label">MYVERSE COLLECTIONS</span>

            <h2>
              {editingCollectionId
                ? "Rename collection"
                : "Create a collection"}
            </h2>

            <input
              autoFocus
              required
              maxLength="40"
              placeholder="Example: Marvel Universe"
              value={collectionName}
              onChange={e => setCollectionName(e.target.value)}
            />

            <button
              className="primary-button"
              type="submit"
              disabled={collectionSaving}
            >
              {collectionSaving
                ? "Saving..."
                : editingCollectionId
                  ? "Save Changes"
                  : "Create Collection"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
