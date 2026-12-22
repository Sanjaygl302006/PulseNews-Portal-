-- =============================================================================
-- Global Pulse - Database Schema & Seed Data
-- Database Engine: MySQL 8.0+ / MariaDB 10.5+
-- Charset: utf8mb4, Collation: utf8mb4_unicode_ci
-- =============================================================================

CREATE DATABASE IF NOT EXISTS news_portal
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE news_portal;

-- -----------------------------------------------------------------------------
-- Table: categories
-- Stores editorial categories for classifying articles.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Table: articles
-- Stores news articles, metadata, view counts, and publication timestamps.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS articles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(250) NOT NULL,
  summary VARCHAR(500) NOT NULL,
  body MEDIUMTEXT NOT NULL,
  author VARCHAR(120) NOT NULL,
  image_url VARCHAR(500) DEFAULT NULL,
  category_id INT NOT NULL,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  read_time_minutes INT UNSIGNED NOT NULL DEFAULT 3,
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_articles_category FOREIGN KEY (category_id)
    REFERENCES categories(id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  INDEX idx_published_at (published_at DESC),
  INDEX idx_category_id (category_id),
  INDEX idx_is_featured (is_featured),
  INDEX idx_views (views DESC),
  FULLTEXT INDEX idx_fulltext_search (title, summary, body)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Table: comments
-- Interactive reader discussion comments per article.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  article_id INT NOT NULL,
  author_name VARCHAR(80) NOT NULL,
  content VARCHAR(1000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_comments_article FOREIGN KEY (article_id)
    REFERENCES articles(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  INDEX idx_article_comments (article_id, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- Initial Seed: Categories
-- -----------------------------------------------------------------------------
INSERT INTO categories (slug, name, description) VALUES
  ('technology', 'Technology', 'Computing, artificial intelligence, software, and gadgets'),
  ('business', 'Business', 'Markets, finance, economy, entrepreneurship, and global trade'),
  ('science', 'Science', 'Space exploration, biotechnology, climate research, and physics'),
  ('sports', 'Sports', 'Football, cricket, motorsport, athletics, and international games'),
  ('entertainment', 'Entertainment', 'Cinema, music, digital media, arts, and popular culture'),
  ('education', 'Education', 'Academic research, skill development, e-learning, and universities'),
  ('world', 'World News', 'Geopolitics, diplomacy, international summits, and global events')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description);

-- -----------------------------------------------------------------------------
-- Initial Seed: Sample Articles
-- -----------------------------------------------------------------------------
INSERT INTO articles (id, title, summary, body, author, category_id, image_url, is_featured, views, read_time_minutes) VALUES
(
  1,
  'Next-Generation Quantum Computing Reaches Commercial Milestone',
  'Researchers announce breakthrough quantum error mitigation technique enabling fault-tolerant calculations at industrial scale.',
  'A major research consortium has unveiled a breakthrough quantum processor architecture that demonstrates real-time algorithmic error mitigation without prohibitive hardware overhead.\n\nThe research paper, published this week in leading international journals, details how the hybrid superconducting qubit system maintained state coherence across multiple complex matrix operations.\n\nIndustry analysts note this represents a pivotal leap toward practical commercial applications in pharmaceuticals, molecular modeling, and cryptanalysis. Cloud providers are scheduled to integrate the new processors into their preview tiers by next quarter.',
  'Elena Rostova',
  1,
  'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=1200&q=80',
  1,
  1420,
  4
),
(
  2,
  'Global Renewable Energy Capacity Surpasses Traditional Power Forecasts',
  'Solar and offshore wind additions set historic installation records, lowering wholesale electricity pricing across international grids.',
  'Global clean energy deployments accelerated to unprecedented levels throughout the previous fiscal cycle, outpacing even the most optimistic International Energy Agency projections.\n\nRapid technological efficiencies in perovskite-silicon tandem photovoltaic cells, coupled with automated high-capacity offshore turbine deployment, drove significant capital reductions.\n\nEnergy economists emphasize that while battery storage and modern transmission infrastructure remain bottlenecks, distributed microgrid investments have effectively cushioned major metropolitan zones from seasonal grid volatility.',
  'Marcus Vance',
  2,
  'https://images.unsplash.com/photo-1466611653911-95081537e5b7?auto=format&fit=crop&w=1200&q=80',
  0,
  985,
  3
),
(
  3,
  'Deep Space Telescope Identifies Atmospheric Water Vapor on Terrestrial Exoplanet',
  'Spectroscopic data reveals cloud layers and water absorption bands within the habitable zone of an M-dwarf star system.',
  'Astronomers analyzing deep infrared spectrographs from the observatory platform have identified clear water vapor signatures within the stratosphere of a rocky exoplanet approximately 48 light-years away.\n\nThe world, designated LHS-3154b, orbits snugly inside its host stars habitable orbit. The presence of atmospheric carbon dioxide alongside water indicators suggests active geochemical recycling.\n\nFollow-up observations with high-resolution transit spectroscopy are slated for the upcoming observation cycle to evaluate whether atmospheric methane or ozone biosignatures may be detected.',
  'Dr. Sarah Chen',
  3,
  'https://images.unsplash.com/photo-1614728894747-a83421e2b9c9?auto=format&fit=crop&w=1200&q=80',
  0,
  1820,
  5
),
(
  4,
  'Championship Thriller: Extra-Time Header Seals Historic Continental Cup Victory',
  'An exhilarating final saw defensive resilience crumble under intense pressure as underdog squad claims historic silverware.',
  'In one of the most pulse-pounding championship finals in contemporary sports history, underdog squad Dynamo Athletic secured their first continental title with a stoppage-time header in the 119th minute.\n\nThe match saw fluctuating momentum throughout regulation time, with both goalkeepers producing world-class reflex saves to keep the scoreboard deadlocked.\n\nSupporters erupted across the capital as the referee blew the final whistle, marking the culmination of a Cinderella tournament campaign that captivated sporting audiences worldwide.',
  'David Morales',
  4,
  'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=1200&q=80',
  0,
  740,
  3
),
(
  5,
  'Independent Cinema and Immersive Audio Revolutionize Virtual Festivals',
  'Boutique film distribution platforms partner with spatial acoustic laboratories to deliver theater-grade experiences to home audiences.',
  'The digital cinematic landscape is undergoing a creative renaissance as boutique distributors and pioneering acoustic researchers deploy spatial object-based audio across streaming festival networks.\n\nAudiences donning standard stereo headphones can now experience dynamic acoustic depth that replicates the acoustic response of premiere Dolby Atmos cinema halls.\n\nCritics acclaim the format as a democratizing force for independent filmmakers worldwide who lack multi-million dollar theatrical distribution budgets yet demand pristine audiovisual fidelity.',
  'Chloe Dupuis',
  5,
  'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80',
  0,
  520,
  3
),
(
  6,
  'Adaptive AI Tutors Bridge STEM Competency Gaps in Secondary Schools',
  'Multi-district pilot shows 38% improvement in algebra and physics proficiencies using contextual diagnostic guidance.',
  'An extensive twelve-month educational trial involving over 25,000 secondary students has demonstrated tangible academic gains through adaptive interactive learning assistants.\n\nRather than offering canned responses, the platform analyzes individual cognitive friction points in mathematical reasoning, tailoring real-time visual analogies and step-by-step Socratic scaffolding.\n\nEducators reported that having real-time student mastery dashboards allowed them to conduct targeted small-group intervention sessions, elevating underperforming student tiers faster than conventional curricula.',
  'Priya Patel',
  6,
  'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1200&q=80',
  0,
  610,
  4
),
(
  7,
  'International Climate & Trade Summit Concludes with Historic Green Freight Accord',
  'Delegates from 74 nations ratify strict zero-emission maritime corridors and standardized carbon-offset verifications.',
  'The biennial global sustainability summit closed this evening with the signing of the Geneva Maritime Protocol, mandating zero-emission bunker fuel adoption across high-density transoceanic trade lanes by 2035.\n\nUnder the accord, port authorities will implement harmonized customs waivers and bunkering subsidies for commercial vessels powered by green methanol and synthetic e-ammonia.\n\nInternational logistics executives present at the plenary session hailed the regulatory clarity, noting that long-term capital fleet investment had previously been delayed by patchwork regional policies.',
  'Alistair Wright',
  7,
  'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?auto=format&fit=crop&w=1200&q=80',
  0,
  890,
  4
),
(
  8,
  'Autonomous Supply Chain Robotics Cut Fulfillment Cycle Times in Half',
  'Next-generation collaborative swarm robots navigate complex fulfillment centers with millimeter accuracy.',
  'E-commerce logistics operators have begun rolling out autonomous swarm warehousing units capable of three-dimensional dynamic bin retrieval.\n\nEquipped with edge-computed LiDAR and computer vision, these compact bots operate safely around human staff while dramatically reducing order packing cycle times from hours to mere minutes.\n\nEarly operational metrics indicate substantial reductions in misplaced inventory and improved ergonomics for fulfillment specialists.',
  'Elena Rostova',
  1,
  'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=1200&q=80',
  0,
  430,
  3
)
ON DUPLICATE KEY UPDATE
  title = VALUES(title),
  summary = VALUES(summary),
  body = VALUES(body),
  image_url = VALUES(image_url),
  views = VALUES(views);

-- -----------------------------------------------------------------------------
-- Initial Seed: Sample Reader Comments
-- -----------------------------------------------------------------------------
INSERT INTO comments (id, article_id, author_name, content) VALUES
  (1, 1, 'Michael Chang', 'The reduction in hardware error overhead is what makes this paper so remarkable. Incredible work!'),
  (2, 1, 'Sophia Loren', 'Excited to see cloud providers testing this in their preview environments next quarter.'),
  (3, 2, 'Julian Thorne', 'Perovskite solar efficiency gains are truly accelerating at an exponential curve.'),
  (4, 3, 'Dr. Aris Thorne', 'LHS-3154b is one of the most promising targets for upcoming spectroscopic confirmation.')
ON DUPLICATE KEY UPDATE
  content = VALUES(content);
