require("dotenv").config({ path: require("path").resolve(__dirname, ".env") });
const express = require("express");
const mysql = require("mysql2/promise");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: "250kb" }));
app.use(express.urlencoded({ extended: true, limit: "250kb" }));

// Basic CORS headers to allow cross-origin API calls if needed
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, x-admin-key, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Serve frontend static assets
app.use(express.static(path.join(__dirname, "public")));

// Database Connection Pool
const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT, 10) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "news_portal",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: "utf8mb4",
});

// Ensure comments table exists on boot (resilient schema check)
async function ensureCommentsTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS comments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        article_id INT NOT NULL,
        author_name VARCHAR(80) NOT NULL,
        content VARCHAR(1000) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_article_comments (article_id, created_at DESC)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  } catch (err) {
    // If database isn't connected yet, this is logged gently during listen
  }
}

// Admin Authentication Guard
function requireAdmin(req, res, next) {
  const configuredKey = process.env.ADMIN_KEY;
  const providedKey = req.get("x-admin-key") || (req.get("authorization") || "").replace(/^Bearer\s+/i, "");

  if (!configuredKey || configuredKey === "change-me-to-a-long-random-string") {
    console.warn("[WARN] ADMIN_KEY is not configured or using default placeholder in .env");
  }

  if (!configuredKey || providedKey !== configuredKey) {
    return res.status(401).json({
      success: false,
      error: "Unauthorized: Invalid or missing administrative credentials.",
    });
  }
  next();
}

// Async route wrapper to catch errors cleanly
const wrap = (fn) => (req, res, next) =>
  fn(req, res, next).catch((err) => {
    console.error(`[API ERROR] ${req.method} ${req.originalUrl}:`, err);
    res.status(500).json({
      success: false,
      error: "Internal server error occurred.",
      details: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  });

// -----------------------------------------------------------------------------
// System Health Check Endpoint
// -----------------------------------------------------------------------------
app.get("/api/health", wrap(async (_req, res) => {
  try {
    const [dbResult] = await pool.query("SELECT 1 AS connected");
    res.json({
      status: "healthy",
      database: dbResult[0].connected === 1 ? "connected" : "unknown",
      timestamp: new Date().toISOString(),
      uptime_seconds: Math.floor(process.uptime()),
    });
  } catch (err) {
    res.status(503).json({
      status: "unhealthy",
      database: "disconnected",
      message: "Database connection failed. Please ensure MySQL is running and schema is imported.",
      error: err.message,
    });
  }
}));

// -----------------------------------------------------------------------------
// Breaking News Headlines (for live ticker)
// -----------------------------------------------------------------------------
app.get("/api/breaking", wrap(async (_req, res) => {
  try {
    const query = `
      SELECT a.id, a.title, c.slug AS category, c.name AS categoryName, a.published_at
      FROM articles a
      JOIN categories c ON c.id = a.category_id
      ORDER BY a.is_featured DESC, a.published_at DESC
      LIMIT 8
    `;
    const [rows] = await pool.query(query);
    res.json(rows);
  } catch (err) {
    res.json([]);
  }
}));

// -----------------------------------------------------------------------------
// Verify Admin Key
// -----------------------------------------------------------------------------
app.post("/api/admin/verify", requireAdmin, (_req, res) => {
  res.json({ success: true, message: "Administrative authorization verified." });
});

// -----------------------------------------------------------------------------
// Categories Endpoint (includes article counts)
// -----------------------------------------------------------------------------
app.get("/api/categories", wrap(async (_req, res) => {
  const query = `
    SELECT c.id, c.slug, c.name, c.description,
           COUNT(a.id) AS article_count
    FROM categories c
    LEFT JOIN articles a ON a.category_id = c.id
    GROUP BY c.id, c.slug, c.name, c.description
    ORDER BY c.id ASC
  `;
  const [rows] = await pool.query(query);
  res.json(rows);
}));

// -----------------------------------------------------------------------------
// Articles Listing Endpoint (Filtering, Search, Pagination, Sorting)
// -----------------------------------------------------------------------------
app.get("/api/articles", wrap(async (req, res) => {
  const { category = "all", q = "", featured, sort = "latest", ids } = req.query;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 9, 1), 50);
  const offset = (page - 1) * limit;

  const where = [];
  const params = [];

  // Support querying specific ID list (e.g. for bookmarks)
  if (ids) {
    const idList = ids.split(",").map((x) => parseInt(x, 10)).filter((x) => !Number.isNaN(x) && x > 0);
    if (idList.length > 0) {
      where.push(`a.id IN (${idList.map(() => "?").join(",")})`);
      params.push(...idList);
    } else {
      return res.json({ success: true, articles: [], pagination: { page: 1, limit, total: 0, totalPages: 1 } });
    }
  }

  if (category && category !== "all") {
    where.push("c.slug = ?");
    params.push(category);
  }

  const queryTrimmed = q ? q.toString().trim() : "";
  if (queryTrimmed) {
    where.push("(a.title LIKE ? OR a.summary LIKE ? OR a.body LIKE ?)");
    const searchTerm = `%${queryTrimmed}%`;
    params.push(searchTerm, searchTerm, searchTerm);
  }

  if (featured === "1" || featured === "true") {
    where.push("a.is_featured = 1");
  }

  const whereClause = where.length ? "WHERE " + where.join(" AND ") : "";

  // Determine sorting order
  let orderBy = "a.published_at DESC";
  if (sort === "popular") {
    orderBy = "a.views DESC, a.published_at DESC";
  } else if (sort === "oldest") {
    orderBy = "a.published_at ASC";
  }

  // Count total matching rows for pagination
  const countQuery = `
    SELECT COUNT(*) AS total
    FROM articles a
    JOIN categories c ON c.id = a.category_id
    ${whereClause}
  `;
  const [countRows] = await pool.query(countQuery, params);
  const total = countRows[0].total;
  const totalPages = Math.ceil(total / limit) || 1;

  // Retrieve paginated article records
  const articlesQuery = `
    SELECT a.id, a.title, a.summary, a.author, a.image_url,
           a.is_featured, a.views, a.read_time_minutes, a.published_at,
           c.slug AS category, c.name AS categoryName
    FROM articles a
    JOIN categories c ON c.id = a.category_id
    ${whereClause}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  const [articles] = await pool.query(articlesQuery, [...params, limit, offset]);

  res.json({
    success: true,
    articles,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  });
}));

// -----------------------------------------------------------------------------
// Popular / Most-Read Articles
// -----------------------------------------------------------------------------
app.get("/api/popular", wrap(async (_req, res) => {
  const query = `
    SELECT a.id, a.title, a.summary, a.views, a.image_url, a.published_at,
           c.slug AS category, c.name AS categoryName
    FROM articles a
    JOIN categories c ON c.id = a.category_id
    ORDER BY a.views DESC, a.published_at DESC
    LIMIT 5
  `;
  const [rows] = await pool.query(query);
  res.json(rows);
}));

// -----------------------------------------------------------------------------
// Single Article Details (increments view count, returns related & navigation)
// -----------------------------------------------------------------------------
app.get("/api/articles/:id", wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (Number.isNaN(id) || id <= 0) {
    return res.status(400).json({ success: false, error: "Invalid article identifier." });
  }

  const query = `
    SELECT a.id, a.title, a.summary, a.body, a.author, a.image_url,
           a.category_id, a.is_featured, a.views, a.read_time_minutes,
           a.published_at, a.updated_at,
           c.slug AS category, c.name AS categoryName
    FROM articles a
    JOIN categories c ON c.id = a.category_id
    WHERE a.id = ?
  `;
  const [rows] = await pool.query(query, [id]);
  if (!rows.length) {
    return res.status(404).json({ success: false, error: "Article not found." });
  }

  const article = rows[0];

  // Increment view counter asynchronously
  pool.query("UPDATE articles SET views = views + 1 WHERE id = ?", [id]).catch((err) => {
    console.error("[WARN] Failed to increment article view count:", err);
  });
  article.views += 1;

  // Retrieve previous and next adjacent articles for navigation
  const [prevRows] = await pool.query(
    "SELECT id, title FROM articles WHERE id < ? ORDER BY id DESC LIMIT 1",
    [id]
  );
  const [nextRows] = await pool.query(
    "SELECT id, title FROM articles WHERE id > ? ORDER BY id ASC LIMIT 1",
    [id]
  );

  // Retrieve up to 3 related articles from same category
  const [relatedRows] = await pool.query(
    `SELECT a.id, a.title, a.summary, a.image_url, a.published_at,
            c.slug AS category, c.name AS categoryName
     FROM articles a
     JOIN categories c ON c.id = a.category_id
     WHERE a.category_id = ? AND a.id != ?
     ORDER BY a.published_at DESC
     LIMIT 3`,
    [article.category_id, id]
  );

  res.json({
    success: true,
    article,
    navigation: {
      prev: prevRows[0] || null,
      next: nextRows[0] || null,
    },
    related: relatedRows,
  });
}));

// -----------------------------------------------------------------------------
// Reader Comments: Get Comments for an Article
// -----------------------------------------------------------------------------
app.get("/api/articles/:id/comments", wrap(async (req, res) => {
  const articleId = parseInt(req.params.id, 10);
  if (Number.isNaN(articleId) || articleId <= 0) {
    return res.status(400).json({ success: false, error: "Invalid article identifier." });
  }

  try {
    const query = `
      SELECT id, article_id, author_name, content, created_at
      FROM comments
      WHERE article_id = ?
      ORDER BY created_at DESC
      LIMIT 100
    `;
    const [rows] = await pool.query(query, [articleId]);
    res.json(rows);
  } catch (err) {
    // If comments table does not exist yet, return empty list gracefully
    res.json([]);
  }
}));

// -----------------------------------------------------------------------------
// Reader Comments: Post a Comment on an Article
// -----------------------------------------------------------------------------
app.post("/api/articles/:id/comments", wrap(async (req, res) => {
  const articleId = parseInt(req.params.id, 10);
  if (Number.isNaN(articleId) || articleId <= 0) {
    return res.status(400).json({ success: false, error: "Invalid article identifier." });
  }

  const { author_name, content } = req.body;

  if (!author_name || typeof author_name !== "string" || !author_name.trim()) {
    return res.status(400).json({ success: false, error: "Author name is required." });
  }
  if (!content || typeof content !== "string" || !content.trim()) {
    return res.status(400).json({ success: false, error: "Comment text cannot be empty." });
  }

  const cleanName = author_name.trim().slice(0, 80);
  const cleanContent = content.trim().slice(0, 1000);

  // Ensure table exists
  await ensureCommentsTable();

  // Verify article exists
  const [artCheck] = await pool.query("SELECT id FROM articles WHERE id = ?", [articleId]);
  if (!artCheck.length) {
    return res.status(404).json({ success: false, error: "Target article not found." });
  }

  const insertQuery = `
    INSERT INTO comments (article_id, author_name, content)
    VALUES (?, ?, ?)
  `;
  const [insertResult] = await pool.query(insertQuery, [articleId, cleanName, cleanContent]);

  res.status(201).json({
    success: true,
    message: "Comment posted successfully.",
    comment: {
      id: insertResult.insertId,
      article_id: articleId,
      author_name: cleanName,
      content: cleanContent,
      created_at: new Date().toISOString(),
    },
  });
}));

// -----------------------------------------------------------------------------
// Create New Article (Admin Only)
// -----------------------------------------------------------------------------
app.post("/api/articles", requireAdmin, wrap(async (req, res) => {
  const {
    title,
    summary,
    body,
    author,
    category,
    image_url = null,
    is_featured = 0,
    read_time_minutes,
  } = req.body;

  if (
    !title || typeof title !== "string" || !title.trim() ||
    !summary || typeof summary !== "string" || !summary.trim() ||
    !body || typeof body !== "string" || !body.trim() ||
    !author || typeof author !== "string" || !author.trim() ||
    !category || typeof category !== "string" || !category.trim()
  ) {
    return res.status(400).json({
      success: false,
      error: "Fields 'title', 'summary', 'body', 'author', and 'category' are required strings.",
    });
  }

  if (title.trim().length > 250) {
    return res.status(400).json({ success: false, error: "Title exceeds maximum length of 250 characters." });
  }
  if (summary.trim().length > 500) {
    return res.status(400).json({ success: false, error: "Summary exceeds maximum length of 500 characters." });
  }
  if (author.trim().length > 120) {
    return res.status(400).json({ success: false, error: "Author exceeds maximum length of 120 characters." });
  }
  if (image_url && typeof image_url === "string" && image_url.trim().length > 500) {
    return res.status(400).json({ success: false, error: "Image URL exceeds maximum length of 500 characters." });
  }

  const [catRows] = await pool.query(
    "SELECT id, name, slug FROM categories WHERE slug = ? OR id = ?",
    [category.trim().toLowerCase(), parseInt(category, 10) || 0]
  );

  if (!catRows.length) {
    return res.status(400).json({
      success: false,
      error: `Category '${category}' not found. Please choose a valid category slug.`,
    });
  }

  const categoryId = catRows[0].id;
  const calculatedReadTime =
    parseInt(read_time_minutes, 10) ||
    Math.max(1, Math.ceil(body.trim().split(/\s+/).length / 200));

  const insertQuery = `
    INSERT INTO articles (
      title, summary, body, author, image_url,
      category_id, is_featured, views, read_time_minutes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `;
  const [insertResult] = await pool.query(insertQuery, [
    title.trim(),
    summary.trim(),
    body.trim(),
    author.trim(),
    image_url ? image_url.trim() : null,
    categoryId,
    is_featured ? 1 : 0,
    calculatedReadTime,
  ]);

  res.status(201).json({
    success: true,
    message: "Article created successfully.",
    id: insertResult.insertId,
    article: {
      id: insertResult.insertId,
      title: title.trim(),
      category: catRows[0].slug,
      categoryName: catRows[0].name,
      author: author.trim(),
      read_time_minutes: calculatedReadTime,
    },
  });
}));

// -----------------------------------------------------------------------------
// Update Existing Article (Admin Only)
// -----------------------------------------------------------------------------
app.put("/api/articles/:id", requireAdmin, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (Number.isNaN(id) || id <= 0) {
    return res.status(400).json({ success: false, error: "Invalid article identifier." });
  }

  const [existing] = await pool.query("SELECT id FROM articles WHERE id = ?", [id]);
  if (!existing.length) {
    return res.status(404).json({ success: false, error: "Article not found." });
  }

  const { title, summary, body, author, category, image_url, is_featured, read_time_minutes } = req.body;
  const updates = [];
  const params = [];

  if (title !== undefined) {
    if (!title.trim() || title.trim().length > 250) {
      return res.status(400).json({ success: false, error: "Title must be between 1 and 250 characters." });
    }
    updates.push("title = ?");
    params.push(title.trim());
  }

  if (summary !== undefined) {
    if (!summary.trim() || summary.trim().length > 500) {
      return res.status(400).json({ success: false, error: "Summary must be between 1 and 500 characters." });
    }
    updates.push("summary = ?");
    params.push(summary.trim());
  }

  if (body !== undefined) {
    if (!body.trim()) {
      return res.status(400).json({ success: false, error: "Body cannot be empty." });
    }
    updates.push("body = ?");
    params.push(body.trim());
  }

  if (author !== undefined) {
    if (!author.trim() || author.trim().length > 120) {
      return res.status(400).json({ success: false, error: "Author must be between 1 and 120 characters." });
    }
    updates.push("author = ?");
    params.push(author.trim());
  }

  if (category !== undefined) {
    const [catRows] = await pool.query(
      "SELECT id FROM categories WHERE slug = ? OR id = ?",
      [category.toString().trim().toLowerCase(), parseInt(category, 10) || 0]
    );
    if (!catRows.length) {
      return res.status(400).json({ success: false, error: `Invalid category '${category}'.` });
    }
    updates.push("category_id = ?");
    params.push(catRows[0].id);
  }

  if (image_url !== undefined) {
    updates.push("image_url = ?");
    params.push(image_url ? image_url.trim() : null);
  }

  if (is_featured !== undefined) {
    updates.push("is_featured = ?");
    params.push(is_featured ? 1 : 0);
  }

  if (read_time_minutes !== undefined) {
    updates.push("read_time_minutes = ?");
    params.push(Math.max(1, parseInt(read_time_minutes, 10) || 3));
  }

  if (!updates.length) {
    return res.status(400).json({ success: false, error: "No fields provided to update." });
  }

  params.push(id);
  await pool.query(`UPDATE articles SET ${updates.join(", ")} WHERE id = ?`, params);

  res.json({ success: true, message: "Article updated successfully.", id });
}));

// -----------------------------------------------------------------------------
// Delete Article (Admin Only)
// -----------------------------------------------------------------------------
app.delete("/api/articles/:id", requireAdmin, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (Number.isNaN(id) || id <= 0) {
    return res.status(400).json({ success: false, error: "Invalid article identifier." });
  }

  const [result] = await pool.query("DELETE FROM articles WHERE id = ?", [id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ success: false, error: "Article not found or already deleted." });
  }

  res.json({
    success: true,
    message: "Article deleted successfully.",
    id,
  });
}));

// -----------------------------------------------------------------------------
// Fallback for Single Page Application routing (home, article hash)
// -----------------------------------------------------------------------------
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// -----------------------------------------------------------------------------
// Server Initialization with Diagnostic Database Ping
// -----------------------------------------------------------------------------
app.listen(PORT, async () => {
  console.log(`=======================================================`);
  console.log(`📰 Global Pulse Server started successfully!`);
  console.log(`🚀 Web Interface : http://localhost:${PORT}`);
  console.log(`🔌 REST API Base : http://localhost:${PORT}/api`);
  console.log(`⚙️  Environment   : ${process.env.NODE_ENV || "development"}`);
  console.log(`=======================================================`);

  try {
    const conn = await pool.getConnection();
    console.log("✅ Database status : Connected to MySQL (" + (process.env.DB_NAME || "news_portal") + ")");
    conn.release();
    await ensureCommentsTable();
  } catch (err) {
    console.warn("⚠️  Database warning: Unable to connect to MySQL database.");
    console.warn("👉 Please ensure MySQL server is running and run: mysql -u root -p < schema.sql");
    console.warn(`   Details: ${err.message}`);
  }
});
