CREATE TABLE IF NOT EXISTS ai_web_search_cache (
  cache_key TEXT PRIMARY KEY,
  response_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_web_search_cache_expiry ON ai_web_search_cache(expires_at);
