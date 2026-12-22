/**
 * Global Pulse - Client Application
 * Features:
 * - Dynamic Category Filtering & Server Pagination
 * - Live Debounced Search & Keyboard Shortcuts ('/')
 * - Breaking News Ticker with Pause/Resume and Cycling Controls
 * - Bookmark / Saved Articles System with localStorage Persistence
 * - Reader Mode with Multi-paragraph Formatting & Font Size Controls
 * - Web Speech API Text-to-Speech (TTS) Narration
 * - Interactive Reader Discussion Comments (Server + Local Fallback)
 * - Administrative Publishing Modal with Key Remembrance
 * - Dark & Light Theme with OS Preference Auto-detection
 */

// Application State
const state = {
  category: "all",
  q: "",
  sort: "latest",
  page: 1,
  limit: 9,
  totalPages: 1,
  totalArticles: 0,
  showingSaved: false,
  adminKey: localStorage.getItem("portal_admin_key") || "",
  readerFontSize: 1.25, // rem
};

// Selectors
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

// DOM Element Builder
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === "className") {
      node.className = val;
    } else if (key === "dataset") {
      Object.assign(node.dataset, val);
    } else if (key in node) {
      node[key] = val;
    } else {
      node.setAttribute(key, val);
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(child));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

// Fallback image generator
const DEFAULT_FALLBACK_IMAGE = "https://images.unsplash.com/photo-1585829365295-ab7cd400c167?auto=format&fit=crop&w=800&q=80";

// Date Formatter
function formatDate(dateInput) {
  if (!dateInput) return "";
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return String(dateInput);

  const now = new Date();
  const diffHours = Math.floor((now - date) / (1000 * 60 * 60));

  if (diffHours < 1) return "Just now";
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffHours < 48) return "Yesterday";

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

// Toast Notifications System
function showToast(message, type = "info", duration = 4000) {
  const container = $("#toast-container");
  if (!container) return;

  const iconMap = {
    success: "✓",
    error: "✕",
    info: "ℹ",
  };

  const toast = el("div", { className: `toast ${type}` },
    el("span", { className: "toast-icon" }, iconMap[type] || "•"),
    el("span", { className: "toast-text", textContent: message })
  );

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(10px)";
    toast.style.transition = "all 0.3s ease";
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// Global Newsletter Alert Simulation
window.showNewsletterAlert = function () {
  showToast("Thank you for subscribing to Global Pulse Daily Briefing!", "success");
  const form = $("#newsletter-form");
  if (form) form.reset();
};

// API Fetch Helper with Comprehensive Error Handling
async function api(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = data.error || `Request failed with status ${response.status}`;
    const error = new Error(errorMsg);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

// -----------------------------------------------------------------------------
// Bookmarks / Saved Articles Management (localStorage)
// -----------------------------------------------------------------------------
function getBookmarks() {
  try {
    return JSON.parse(localStorage.getItem("portal_saved_bookmarks") || "[]");
  } catch {
    return [];
  }
}

function isBookmarked(id) {
  const bookmarks = getBookmarks();
  return bookmarks.includes(Number(id));
}

function toggleBookmark(id) {
  const numId = Number(id);
  let bookmarks = getBookmarks();
  const exists = bookmarks.includes(numId);

  if (exists) {
    bookmarks = bookmarks.filter((x) => x !== numId);
    showToast("Article removed from your saved list.", "info");
  } else {
    bookmarks.unshift(numId);
    showToast("Article saved to your bookmarks!", "success");
  }

  localStorage.setItem("portal_saved_bookmarks", JSON.stringify(bookmarks));
  updateBookmarksCount();
  updateBookmarkButtonsUI(numId, !exists);

  if (state.showingSaved) {
    loadArticles();
  }
}

function updateBookmarksCount() {
  const countEl = $("#bookmarks-count");
  if (countEl) {
    countEl.textContent = getBookmarks().length;
  }
}

function updateBookmarkButtonsUI(id, active) {
  $$(`[data-bookmark-id="${id}"]`).forEach((btn) => {
    btn.classList.toggle("bookmarked", active);
    btn.classList.toggle("active", active);
    btn.setAttribute("title", active ? "Remove from bookmarks" : "Save for later");
  });
}

function setupBookmarksView() {
  const btn = $("#bookmarks-view-btn");
  const savedBadge = $("#saved-filter-badge");

  if (btn) {
    btn.addEventListener("click", () => {
      const bookmarks = getBookmarks();
      if (!state.showingSaved && bookmarks.length === 0) {
        showToast("You haven't saved any articles yet. Click the bookmark icon on any card!", "info");
        return;
      }

      state.showingSaved = !state.showingSaved;
      state.page = 1;

      btn.classList.toggle("active", state.showingSaved);
      if (savedBadge) savedBadge.hidden = !state.showingSaved;

      const feedTitle = $("#feed-title");
      if (feedTitle) {
        feedTitle.textContent = state.showingSaved ? "Saved Reading List" : "All Articles";
      }

      window.location.hash = "#home";
      loadArticles();
    });
  }

  if (savedBadge) {
    savedBadge.addEventListener("click", () => {
      state.showingSaved = false;
      savedBadge.hidden = true;
      btn?.classList.remove("active");
      const feedTitle = $("#feed-title");
      if (feedTitle) feedTitle.textContent = "All Articles";
      loadArticles();
    });
  }
}

// -----------------------------------------------------------------------------
// Breaking News Ticker Controller
// -----------------------------------------------------------------------------
let breakingItems = [];
let tickerIndex = 0;
let tickerTimer = null;
let tickerPaused = false;

async function setupBreakingTicker() {
  const link = $("#ticker-link");
  const prevBtn = $("#ticker-prev");
  const nextBtn = $("#ticker-next");
  const toggleBtn = $("#ticker-toggle");
  const slider = $("#ticker-slider");

  if (!link) return;

  try {
    breakingItems = await api("/api/breaking");
    if (!breakingItems.length) {
      breakingItems = [
        { id: 1, title: "Next-Generation Quantum Computing Reaches Commercial Milestone" },
        { id: 2, title: "Global Renewable Energy Capacity Surpasses Traditional Power Forecasts" },
      ];
    }
  } catch {
    breakingItems = [{ id: 1, title: "Latest headlines and investigative reports available now." }];
  }

  function displayTicker(index) {
    if (!breakingItems.length) return;
    const item = breakingItems[index % breakingItems.length];
    link.style.opacity = "0";
    link.style.transform = "translateY(6px)";
    link.style.transition = "all 0.25s ease";

    setTimeout(() => {
      link.href = `#article-${item.id}`;
      link.textContent = item.title;
      link.style.opacity = "1";
      link.style.transform = "translateY(0)";
    }, 200);
  }

  function nextTicker() {
    tickerIndex = (tickerIndex + 1) % breakingItems.length;
    displayTicker(tickerIndex);
  }

  function prevTicker() {
    tickerIndex = (tickerIndex - 1 + breakingItems.length) % breakingItems.length;
    displayTicker(tickerIndex);
  }

  function startTicker() {
    clearInterval(tickerTimer);
    tickerTimer = setInterval(() => {
      if (!tickerPaused) nextTicker();
    }, 5000);
  }

  displayTicker(0);
  startTicker();

  if (prevBtn) prevBtn.addEventListener("click", () => { prevTicker(); startTicker(); });
  if (nextBtn) nextBtn.addEventListener("click", () => { nextTicker(); startTicker(); });

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      tickerPaused = !tickerPaused;
      toggleBtn.textContent = tickerPaused ? "▶" : "⏸";
      toggleBtn.title = tickerPaused ? "Resume ticker" : "Pause ticker";
    });
  }

  if (slider) {
    slider.addEventListener("mouseenter", () => { tickerPaused = true; });
    slider.addEventListener("mouseleave", () => {
      if (toggleBtn?.textContent === "⏸") tickerPaused = false;
    });
  }
}

// -----------------------------------------------------------------------------
// Categories Management
// -----------------------------------------------------------------------------
async function loadCategories() {
  try {
    const categories = await api("/api/categories");
    const nav = $("#category-nav");
    const footerCats = $("#footer-categories");
    const formCat = $("#form-category");

    const allCategories = [{ slug: "all", name: "All Topics", article_count: null }, ...categories];

    // Build Category Tabs
    if (nav) {
      nav.replaceChildren(
        ...allCategories.map((cat) => {
          const btn = el("button", {
            type: "button",
            className: "cat-btn",
            role: "tab",
            ariaPressed: String(cat.slug === state.category),
            onclick: () => selectCategory(cat.slug),
          }, cat.name);

          if (cat.article_count !== null) {
            btn.appendChild(el("span", { className: "cat-count", textContent: cat.article_count }));
          }

          if (cat.slug === state.category) btn.classList.add("active");
          return btn;
        })
      );
    }

    // Build Footer Categories
    if (footerCats) {
      footerCats.replaceChildren(
        ...categories.map((cat) =>
          el("a", {
            href: "#home",
            textContent: cat.name,
            onclick: (e) => {
              e.preventDefault();
              selectCategory(cat.slug);
              window.scrollTo({ top: 0, behavior: "smooth" });
            },
          })
        )
      );
    }

    // Build Admin Modal Dropdown Options
    if (formCat) {
      formCat.replaceChildren(
        el("option", { value: "", textContent: "-- Select a category --" }),
        ...categories.map((cat) =>
          el("option", { value: cat.slug, textContent: cat.name })
        )
      );
    }
  } catch (err) {
    console.error("Failed to load categories:", err);
    showStatusBanner("Unable to retrieve categories. Check if MySQL server is running.");
  }
}

function selectCategory(slug) {
  state.category = slug;
  state.page = 1;
  state.showingSaved = false;

  const savedBtn = $("#bookmarks-view-btn");
  const savedBadge = $("#saved-filter-badge");
  savedBtn?.classList.remove("active");
  if (savedBadge) savedBadge.hidden = true;

  // Update button active state
  $$(".cat-btn").forEach((btn) => {
    const isSelected = btn.textContent.toLowerCase().includes(slug) ||
      (slug === "all" && btn.textContent.includes("All Topics"));
    btn.setAttribute("aria-pressed", String(isSelected));
    btn.classList.toggle("active", isSelected);
  });

  const feedTitle = $("#feed-title");
  if (feedTitle) {
    feedTitle.textContent = slug === "all" ? "All Articles" : `${slug.charAt(0).toUpperCase() + slug.slice(1)} News`;
  }

  loadArticles();
  loadFeatured();
}

// -----------------------------------------------------------------------------
// Articles Grid & Pagination
// -----------------------------------------------------------------------------
function renderSkeletons(count = 6) {
  const grid = $("#grid");
  if (!grid) return;

  grid.replaceChildren(
    ...Array.from({ length: count }, () =>
      el("div", { className: "skeleton-card" },
        el("div", { className: "skeleton-media" }),
        el("div", { className: "skeleton-body" },
          el("div", { className: "skeleton-line short" }),
          el("div", { className: "skeleton-line title" }),
          el("div", { className: "skeleton-line text" }),
          el("div", { className: "skeleton-line text" })
        )
      )
    )
  );
}

function createArticleCard(article) {
  const imgUrl = article.image_url || DEFAULT_FALLBACK_IMAGE;
  const bookmarked = isBookmarked(article.id);

  const cardImage = el("img", {
    src: imgUrl,
    alt: article.title,
    className: "card-img",
    loading: "lazy",
    onerror: (e) => { e.target.src = DEFAULT_FALLBACK_IMAGE; },
  });

  // Bookmark button overlay
  const bookmarkBtn = el("button", {
    type: "button",
    className: `card-bookmark-btn ${bookmarked ? "bookmarked" : ""}`,
    dataset: { bookmarkId: article.id },
    title: bookmarked ? "Remove from bookmarks" : "Save for later",
    onclick: (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleBookmark(article.id);
    },
  },
    el("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: bookmarked ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 2 },
      el("path", { d: "m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" })
    )
  );

  return el("article", { className: "news-card" },
    el("div", { className: "card-media" },
      el("a", { href: `#article-${article.id}`, "aria-label": article.title }, cardImage),
      bookmarkBtn
    ),
    el("div", { className: "card-body" },
      el("div", { className: "card-category-row" },
        el("span", { className: "category-tag", textContent: article.categoryName || article.category }),
        el("span", { className: "read-badge", textContent: `⏱ ${article.read_time_minutes || 3}m` })
      ),
      el("h3", { className: "card-title" },
        el("a", { href: `#article-${article.id}`, textContent: article.title })
      ),
      el("p", { className: "card-summary", textContent: article.summary }),
      el("div", { className: "card-footer" },
        el("span", { textContent: `By ${article.author}` }),
        el("div", { className: "meta-row" },
          el("span", { textContent: formatDate(article.published_at) }),
          el("span", { className: "meta-dot", textContent: "•" }),
          el("span", { className: "views-count", textContent: `👁 ${article.views || 0}` })
        )
      )
    )
  );
}

async function loadArticles() {
  renderSkeletons(state.limit);

  const params = new URLSearchParams({
    category: state.showingSaved ? "all" : state.category,
    q: state.q,
    sort: state.sort,
    page: state.page,
    limit: state.limit,
  });

  if (state.showingSaved) {
    const savedIds = getBookmarks();
    if (!savedIds.length) {
      $("#grid").replaceChildren();
      const empty = $("#empty");
      empty.hidden = false;
      $("#empty-title").textContent = "No saved articles yet";
      $("#empty-desc").textContent = "Click the bookmark ribbon on any story to save it for offline or later reading.";
      $("#article-count-badge").textContent = "0 stories";
      updatePagination(false);
      return;
    }
    params.set("ids", savedIds.join(","));
  }

  try {
    const data = await api(`/api/articles?${params}`);
    const articles = data.articles || (Array.isArray(data) ? data : []);
    const pagination = data.pagination || { totalPages: 1, total: articles.length };

    state.totalPages = pagination.totalPages || 1;
    state.totalArticles = pagination.total || articles.length;

    const grid = $("#grid");
    const empty = $("#empty");
    const badge = $("#article-count-badge");

    if (badge) {
      badge.textContent = `${state.totalArticles} ${state.totalArticles === 1 ? "story" : "stories"}`;
    }

    if (articles.length === 0) {
      grid.replaceChildren();
      empty.hidden = false;
      $("#empty-title").textContent = "No matching articles found";
      $("#empty-desc").textContent = "Try searching for a different keyword or browse through our categories.";
      updatePagination(false);
      return;
    }

    empty.hidden = true;
    grid.replaceChildren(...articles.map(createArticleCard));
    updatePagination(true);
  } catch (err) {
    console.error("Failed to load articles:", err);
    $("#grid").replaceChildren();
    $("#empty").hidden = false;
    showToast("Error retrieving articles from database.", "error");
  }
}

function updatePagination(hasArticles) {
  const nav = $("#pagination-nav");
  if (!nav) return;

  if (!hasArticles || state.totalPages <= 1) {
    nav.hidden = true;
    return;
  }

  nav.hidden = false;
  const prevBtn = $("#prev-page-btn");
  const nextBtn = $("#next-page-btn");
  const numbersWrap = $("#page-numbers");

  prevBtn.disabled = state.page <= 1;
  nextBtn.disabled = state.page >= state.totalPages;

  prevBtn.onclick = () => {
    if (state.page > 1) {
      state.page -= 1;
      loadArticles();
      window.scrollTo({ top: $("#latest").offsetTop - 80, behavior: "smooth" });
    }
  };

  nextBtn.onclick = () => {
    if (state.page < state.totalPages) {
      state.page += 1;
      loadArticles();
      window.scrollTo({ top: $("#latest").offsetTop - 80, behavior: "smooth" });
    }
  };

  numbersWrap.replaceChildren(
    ...Array.from({ length: state.totalPages }, (_, i) => {
      const pageNum = i + 1;
      const btn = el("button", {
        type: "button",
        className: `page-num ${pageNum === state.page ? "active" : ""}`,
        textContent: pageNum,
        onclick: () => {
          if (state.page !== pageNum) {
            state.page = pageNum;
            loadArticles();
            window.scrollTo({ top: $("#latest").offsetTop - 80, behavior: "smooth" });
          }
        },
      });
      return btn;
    })
  );
}

// -----------------------------------------------------------------------------
// Featured Story Section
// -----------------------------------------------------------------------------
async function loadFeatured() {
  const featuredSection = $("#featured");
  const featuredBox = $("#featured-box");
  if (!featuredSection || !featuredBox) return;

  // Hide featured when searching or in saved view
  if (state.q.trim() || state.page > 1 || state.showingSaved) {
    featuredSection.hidden = true;
    return;
  }

  try {
    const data = await api(`/api/articles?featured=1&category=${state.category}&limit=1`);
    const articles = data.articles || (Array.isArray(data) ? data : []);

    if (!articles.length) {
      featuredSection.hidden = true;
      return;
    }

    const item = articles[0];
    const imgUrl = item.image_url || DEFAULT_FALLBACK_IMAGE;

    featuredSection.hidden = false;
    featuredBox.replaceChildren(
      el("div", { className: "featured-card" },
        el("div", { className: "featured-media" },
          el("img", {
            src: imgUrl,
            alt: item.title,
            className: "featured-img",
            onerror: (e) => { e.target.src = DEFAULT_FALLBACK_IMAGE; },
          })
        ),
        el("div", { className: "featured-content" },
          el("span", { className: "category-tag", textContent: item.categoryName || item.category }),
          el("h3", { className: "featured-title" },
            el("a", { href: `#article-${item.id}`, textContent: item.title })
          ),
          el("p", { className: "featured-summary", textContent: item.summary }),
          el("div", { className: "meta-row" },
            el("span", { textContent: `By ${item.author}` }),
            el("span", { className: "meta-dot", textContent: "•" }),
            el("span", { textContent: formatDate(item.published_at) }),
            el("span", { className: "meta-dot", textContent: "•" }),
            el("span", { textContent: `⏱ ${item.read_time_minutes || 4} min read` }),
            el("span", { className: "meta-dot", textContent: "•" }),
            el("span", { textContent: `👁 ${item.views || 0} views` })
          )
        )
      )
    );
  } catch (err) {
    console.warn("Featured story load error:", err);
    featuredSection.hidden = true;
  }
}

// -----------------------------------------------------------------------------
// Popular / Most-Read Sidebar
// -----------------------------------------------------------------------------
async function loadPopular() {
  const list = $("#popular-list");
  if (!list) return;

  try {
    const items = await api("/api/popular");
    if (!items.length) {
      list.replaceChildren(el("li", { className: "popular-item", textContent: "No trending stories yet." }));
      return;
    }

    list.replaceChildren(
      ...items.map((item) =>
        el("li", { className: "popular-item" },
          el("div", { className: "popular-info" },
            el("div", { className: "popular-category", textContent: item.categoryName || item.category }),
            el("h4", { className: "popular-title" },
              el("a", { href: `#article-${item.id}`, textContent: item.title })
            ),
            el("div", { className: "popular-views", textContent: `${item.views || 0} readers` })
          )
        )
      )
    );
  } catch (err) {
    console.warn("Failed to load popular articles:", err);
  }
}

// -----------------------------------------------------------------------------
// Web Speech API: Text-to-Speech Audio Reader
// -----------------------------------------------------------------------------
let activeSpeechUtterance = null;

function toggleArticleSpeech(title, body, btn) {
  if (!("speechSynthesis" in window)) {
    showToast("Text-to-speech narration is not supported in this browser.", "info");
    return;
  }

  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    btn.classList.remove("playing");
    btn.textContent = "🎧 Listen";
    return;
  }

  const cleanText = `${title}. ${body.replace(/\n+/g, " ")}`;
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.rate = 1.0;
  utterance.pitch = 1.0;

  btn.classList.add("playing");
  btn.textContent = "⏹ Stop Listening";

  utterance.onend = () => {
    btn.classList.remove("playing");
    btn.textContent = "🎧 Listen";
  };
  utterance.onerror = () => {
    btn.classList.remove("playing");
    btn.textContent = "🎧 Listen";
  };

  activeSpeechUtterance = utterance;
  window.speechSynthesis.speak(utterance);
}

// -----------------------------------------------------------------------------
// Interactive Discussion / Comments Module
// -----------------------------------------------------------------------------
async function loadCommentsSection(articleId) {
  const container = el("section", { className: "comments-section" });
  const countTitle = el("h3", { className: "comments-title", textContent: "Discussion (0)" });

  const listContainer = el("div", { className: "comments-list" },
    el("div", { className: "empty-comments", textContent: "Loading reader thoughts..." })
  );

  // Form for posting a comment
  const authorInput = el("input", {
    type: "text",
    placeholder: "Your Name",
    required: true,
    maxLength: 80,
    className: "comment-name-input",
  });

  const contentInput = el("textarea", {
    placeholder: "Join the discussion... What are your insights?",
    required: true,
    rows: 3,
    maxLength: 1000,
    className: "comment-text-input",
  });

  const submitBtn = el("button", {
    type: "submit",
    className: "btn-primary",
  }, "Post Comment");

  const form = el("form", { className: "comment-form" },
    el("div", { className: "form-row" },
      el("div", { className: "form-group flex-1" }, authorInput)
    ),
    el("div", { className: "form-group" }, contentInput),
    el("div", { style: "display: flex; justify-content: flex-end;" }, submitBtn)
  );

  const formCard = el("div", { className: "comment-form-card" }, form);

  container.append(
    el("div", { className: "comments-header" }, countTitle),
    formCard,
    listContainer
  );

  function renderComment(c) {
    const initials = c.author_name
      ? c.author_name.split(" ").map((x) => x[0]).join("").toUpperCase().slice(0, 2)
      : "U";

    return el("div", { className: "comment-item" },
      el("div", { className: "comment-avatar", textContent: initials }),
      el("div", { className: "comment-content-wrap" },
        el("div", { className: "comment-meta" },
          el("span", { className: "comment-author", textContent: c.author_name }),
          el("span", { className: "comment-time", textContent: formatDate(c.created_at) })
        ),
        el("p", { className: "comment-text", textContent: c.content })
      )
    );
  }

  // Load existing comments from API (or local storage fallback)
  let comments = [];
  try {
    comments = await api(`/api/articles/${articleId}/comments`);
  } catch {
    comments = [];
  }

  // Check if any locally saved comment exists
  try {
    const local = JSON.parse(localStorage.getItem(`portal_comments_${articleId}`) || "[]");
    comments = [...local, ...comments];
  } catch {}

  countTitle.textContent = `Discussion (${comments.length})`;

  if (!comments.length) {
    listContainer.replaceChildren(
      el("div", { className: "empty-comments", textContent: "No comments yet. Be the first to share your perspective!" })
    );
  } else {
    listContainer.replaceChildren(...comments.map(renderComment));
  }

  // Handle new comment submission
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const authorName = authorInput.value.trim();
    const commentBody = contentInput.value.trim();

    if (!authorName || !commentBody) return;

    submitBtn.disabled = true;
    submitBtn.textContent = "Posting...";

    const newComment = {
      author_name: authorName,
      content: commentBody,
      created_at: new Date().toISOString(),
    };

    try {
      const res = await api(`/api/articles/${articleId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newComment),
      });

      const posted = res.comment || newComment;
      comments.unshift(posted);

      // Save locally as backup
      try {
        const local = JSON.parse(localStorage.getItem(`portal_comments_${articleId}`) || "[]");
        local.unshift(posted);
        localStorage.setItem(`portal_comments_${articleId}`, JSON.stringify(local));
      } catch {}

      showToast("Comment published!", "success");
      form.reset();
      countTitle.textContent = `Discussion (${comments.length})`;
      listContainer.replaceChildren(...comments.map(renderComment));
    } catch (err) {
      showToast(err.message || "Failed to post comment.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Post Comment";
    }
  });

  return container;
}

// -----------------------------------------------------------------------------
// Single Article Reader View
// -----------------------------------------------------------------------------
async function route() {
  const hash = window.location.hash || "#home";
  const match = hash.match(/^#article-(\d+)$/);

  // Stop any active TTS narration when navigating
  if (window.speechSynthesis && window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
  }

  const homeView = $("#home");
  const readerView = $("#article-view");

  if (!match) {
    homeView.hidden = false;
    readerView.hidden = true;
    return;
  }

  homeView.hidden = true;
  readerView.hidden = false;

  const articleId = match[1];

  readerView.replaceChildren(
    el("div", { className: "article-reader-container" },
      el("div", { className: "reader-back-nav" },
        el("a", { href: "#home", className: "back-link" }, "← Back to Headlines")
      ),
      el("div", { className: "skeleton-line title" }),
      el("div", { className: "skeleton-line text", style: "margin: 1.5rem 0;" }),
      el("div", { className: "skeleton-media", style: "height: 320px; border-radius: 12px;" })
    )
  );

  window.scrollTo({ top: 0, behavior: "smooth" });

  try {
    const data = await api(`/api/articles/${articleId}`);
    const article = data.article || data;
    const related = data.related || [];
    const bookmarked = isBookmarked(article.id);

    // Split body into multiple semantic paragraphs
    const paragraphs = (article.body || "")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);

    const authorInitials = article.author
      ? article.author.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
      : "ED";

    // Reader action buttons
    const bookmarkActionBtn = el("button", {
      type: "button",
      className: `action-btn ${bookmarked ? "active" : ""}`,
      dataset: { bookmarkId: article.id },
      title: bookmarked ? "Remove from bookmarks" : "Save for later reading",
      onclick: () => {
        toggleBookmark(article.id);
        const nowBookmarked = isBookmarked(article.id);
        bookmarkActionBtn.classList.toggle("active", nowBookmarked);
        bookmarkActionBtn.textContent = nowBookmarked ? "★ Saved" : "☆ Save Story";
      },
    }, bookmarked ? "★ Saved" : "☆ Save Story");

    const ttsBtn = el("button", {
      type: "button",
      className: "action-btn tts-btn",
      title: "Listen to this article with speech narration",
      onclick: () => toggleArticleSpeech(article.title, article.body, ttsBtn),
    }, "🎧 Listen");

    const fontDecBtn = el("button", {
      type: "button",
      className: "action-btn",
      title: "Decrease text size",
      onclick: () => {
        state.readerFontSize = Math.max(1.0, state.readerFontSize - 0.1);
        document.documentElement.style.setProperty("--article-font-size", `${state.readerFontSize}rem`);
      },
    }, "A-");

    const fontIncBtn = el("button", {
      type: "button",
      className: "action-btn",
      title: "Increase text size",
      onclick: () => {
        state.readerFontSize = Math.min(1.8, state.readerFontSize + 0.1);
        document.documentElement.style.setProperty("--article-font-size", `${state.readerFontSize}rem`);
      },
    }, "A+");

    // Related Articles Cards
    const relatedCards = related.map((r) =>
      el("div", { className: "news-card" },
        el("div", { className: "card-body" },
          el("span", { className: "category-tag", textContent: r.categoryName || r.category }),
          el("h4", { className: "card-title" },
            el("a", { href: `#article-${r.id}`, textContent: r.title })
          ),
          el("p", { className: "card-summary", textContent: r.summary }),
          el("div", { className: "card-footer" },
            el("span", { textContent: formatDate(r.published_at) })
          )
        )
      )
    );

    // Build Comments section asynchronously
    const commentsComponent = await loadCommentsSection(article.id);

    readerView.replaceChildren(
      el("div", { className: "article-reader-container" },
        // Back Navigation
        el("div", { className: "reader-back-nav" },
          el("a", { href: "#home", className: "back-link" }, "← Back to Headlines")
        ),

        // Reader Header
        el("header", { className: "reader-header" },
          el("span", { className: "category-tag", textContent: article.categoryName || article.category }),
          el("h1", { className: "reader-title", textContent: article.title }),
          el("p", { className: "reader-lead", textContent: article.summary }),

          // Byline & Actions
          el("div", { className: "reader-byline" },
            el("div", { className: "author-block" },
              el("div", { className: "author-avatar", textContent: authorInitials }),
              el("div", { className: "author-info-text" },
                el("span", { className: "author-name", textContent: `By ${article.author}` }),
                el("span", { className: "publish-date", textContent: `Published ${formatDate(article.published_at)} · ⏱ ${article.read_time_minutes || 3} min read · 👁 ${article.views} views` })
              )
            ),
            el("div", { className: "reader-actions" },
              bookmarkActionBtn,
              ttsBtn,
              fontDecBtn,
              fontIncBtn,
              el("button", {
                type: "button",
                className: "action-btn",
                title: "Copy article link",
                onclick: () => {
                  navigator.clipboard.writeText(window.location.href);
                  showToast("Article link copied to clipboard!", "success");
                },
              }, "🔗 Copy Link"),
              el("button", {
                type: "button",
                className: "action-btn",
                title: "Print this article",
                onclick: () => window.print(),
              }, "🖨 Print"),
              el("button", {
                type: "button",
                className: "action-btn delete-btn",
                title: "Delete this article (Requires Admin Key)",
                onclick: () => promptDeleteArticle(article.id),
              }, "🗑 Delete")
            )
          )
        ),

        // Hero Image
        article.image_url ? el("div", { className: "reader-media" },
          el("img", {
            src: article.image_url,
            alt: article.title,
            className: "reader-img",
            onerror: (e) => { e.target.src = DEFAULT_FALLBACK_IMAGE; },
          })
        ) : null,

        // Body Content
        el("article", { className: "reader-body-content" },
          ...paragraphs.map((para) => el("p", { textContent: para }))
        ),

        // Interactive Discussion Comments Section
        commentsComponent,

        // Related Stories Section
        related.length ? el("section", { className: "related-section" },
          el("h3", { className: "related-title", textContent: `More from ${article.categoryName || "this topic"}` }),
          el("div", { className: "news-grid" }, ...relatedCards)
        ) : null
      )
    );

    loadPopular();
  } catch (err) {
    console.error("Failed to load article view:", err);
    readerView.replaceChildren(
      el("div", { className: "article-reader-container empty-state" },
        el("div", { className: "empty-icon" }, "⚠️"),
        el("h2", { textContent: "Article Not Found" }),
        el("p", { textContent: "The requested article may have been removed or does not exist." }),
        el("a", { href: "#home", className: "btn-primary", textContent: "Return to Homepage" })
      )
    );
  }
}

// -----------------------------------------------------------------------------
// Admin Article Deletion
// -----------------------------------------------------------------------------
async function promptDeleteArticle(id) {
  let key = state.adminKey;
  if (!key) {
    key = prompt("Please enter the Admin Security Key to delete this article:");
    if (!key) return;
  }

  if (!confirm(`Are you sure you want to permanently delete article #${id}?`)) {
    return;
  }

  try {
    await api(`/api/articles/${id}`, {
      method: "DELETE",
      headers: { "x-admin-key": key },
    });
    showToast("Article successfully deleted.", "success");
    window.location.hash = "#home";
    loadArticles();
    loadCategories();
    loadPopular();
  } catch (err) {
    showToast(err.message || "Failed to delete article. Verify your Admin Key.", "error");
  }
}

// -----------------------------------------------------------------------------
// Admin Publishing Dialog
// -----------------------------------------------------------------------------
function setupAdminDialog() {
  const dialog = $("#admin-dialog");
  const openBtn = $("#admin-open-btn");
  const closeBtn = $("#dialog-close-btn");
  const cancelBtn = $("#dialog-cancel-btn");
  const form = $("#article-form");
  const submitBtn = $("#dialog-submit-btn");
  const adminKeyInput = $("#form-admin-key");
  const rememberCheckbox = $("#remember-key-cb");

  if (!dialog || !form) return;

  if (state.adminKey) {
    adminKeyInput.value = state.adminKey;
    rememberCheckbox.checked = true;
  }

  const openDialog = () => {
    dialog.showModal();
    openBtn.setAttribute("aria-expanded", "true");
  };

  const closeDialog = () => {
    dialog.close();
    openBtn.setAttribute("aria-expanded", "false");
  };

  openBtn.addEventListener("click", openDialog);
  closeBtn.addEventListener("click", closeDialog);
  cancelBtn.addEventListener("click", closeDialog);

  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) closeDialog();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const formData = new FormData(form);
    const key = formData.get("admin_key").trim();

    const payload = {
      title: formData.get("title").trim(),
      category: formData.get("category"),
      author: formData.get("author").trim(),
      image_url: formData.get("image_url").trim() || null,
      summary: formData.get("summary").trim(),
      body: formData.get("body").trim(),
      is_featured: formData.get("is_featured") === "on" ? 1 : 0,
    };

    submitBtn.disabled = true;
    submitBtn.querySelector(".btn-text").textContent = "Publishing...";
    submitBtn.querySelector(".btn-spinner").hidden = false;

    try {
      const result = await api("/api/articles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": key,
        },
        body: JSON.stringify(payload),
      });

      if (rememberCheckbox.checked) {
        state.adminKey = key;
        localStorage.setItem("portal_admin_key", key);
      } else {
        localStorage.removeItem("portal_admin_key");
        state.adminKey = "";
      }

      showToast("Article published successfully!", "success");
      form.reset();
      if (state.adminKey) adminKeyInput.value = state.adminKey;
      closeDialog();

      await Promise.all([loadCategories(), loadArticles(), loadFeatured(), loadPopular()]);
      if (result.id) {
        window.location.hash = `#article-${result.id}`;
      }
    } catch (err) {
      showToast(err.message || "Failed to publish article. Check Admin Key.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector(".btn-text").textContent = "Publish Article";
      submitBtn.querySelector(".btn-spinner").hidden = true;
    }
  });
}

// -----------------------------------------------------------------------------
// Theme Management
// -----------------------------------------------------------------------------
function setupTheme() {
  const toggleBtn = $("#theme-toggle");
  const themeIcon = toggleBtn ? toggleBtn.querySelector(".theme-icon") : null;

  const currentTheme = localStorage.getItem("portal_theme") ||
    (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  const applyTheme = (theme) => {
    if (theme === "dark") {
      document.body.classList.add("dark");
      if (themeIcon) themeIcon.textContent = "🌙";
    } else {
      document.body.classList.remove("dark");
      if (themeIcon) themeIcon.textContent = "☀️";
    }
  };

  applyTheme(currentTheme);

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const isDark = document.body.classList.toggle("dark");
      const nextTheme = isDark ? "dark" : "light";
      localStorage.setItem("portal_theme", nextTheme);
      applyTheme(nextTheme);
    });
  }
}

// -----------------------------------------------------------------------------
// Search, Filters & Shortcuts
// -----------------------------------------------------------------------------
function setupSearchAndFilters() {
  const searchInput = $("#news-search");
  const clearBtn = $("#search-clear-btn");
  const sortSelect = $("#sort-select");
  const resetBtn = $("#reset-filter-btn");

  let searchTimeout;

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      clearTimeout(searchTimeout);
      const val = e.target.value;
      if (clearBtn) clearBtn.hidden = !val;

      searchTimeout = setTimeout(() => {
        state.q = val;
        state.page = 1;
        loadArticles();
        loadFeatured();
      }, 250);
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        clearBtn.hidden = true;
        state.q = "";
        state.page = 1;
        loadArticles();
        loadFeatured();
        searchInput.focus();
      });
    }
  }

  // Keyboard shortcut '/' to search
  window.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== searchInput && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      e.preventDefault();
      searchInput?.focus();
    }
  });

  if (sortSelect) {
    sortSelect.addEventListener("change", (e) => {
      state.sort = e.target.value;
      state.page = 1;
      loadArticles();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      if (clearBtn) clearBtn.hidden = true;
      state.q = "";
      state.category = "all";
      state.page = 1;
      selectCategory("all");
    });
  }
}

// -----------------------------------------------------------------------------
// Live Date & Diagnostics Banner
// -----------------------------------------------------------------------------
function updateLiveDate() {
  const dateEl = $("#current-date");
  if (dateEl) {
    const options = { weekday: "long", month: "short", day: "numeric", year: "numeric" };
    dateEl.textContent = new Date().toLocaleDateString("en-US", options);
  }
}

function showStatusBanner(msg) {
  const banner = $("#status-banner");
  const msgEl = $("#status-message");
  const dismissBtn = $("#status-dismiss");

  if (banner && msgEl) {
    msgEl.textContent = msg;
    banner.hidden = false;
    dismissBtn?.addEventListener("click", () => { banner.hidden = true; });
  }
}

// -----------------------------------------------------------------------------
// Application Bootstrapper
// -----------------------------------------------------------------------------
window.addEventListener("hashchange", route);

(async function init() {
  updateLiveDate();
  setupTheme();
  setupBookmarksView();
  updateBookmarksCount();
  setupBreakingTicker();
  setupSearchAndFilters();
  setupAdminDialog();

  // Parallel initial data load
  await Promise.all([
    loadCategories(),
    loadArticles(),
    loadFeatured(),
    loadPopular(),
  ]);

  // Handle direct link to article on initial load
  route();
})();
