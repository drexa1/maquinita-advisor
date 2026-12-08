PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY,
    name TEXT,
    region TEXT,
    category TEXT,
    frequency TEXT,
    provider TEXT,
    url TEXT,
    history_start TEXT,
    last_success TEXT,
    next_check TEXT,
    last_error TEXT
);

CREATE TABLE IF NOT EXISTS observations (
    source_id TEXT REFERENCES sources(id),
    date TEXT,
    value REAL,
    status TEXT,
    fetched_at TEXT,
    PRIMARY KEY (source_id, date)
);

CREATE TABLE IF NOT EXISTS vintages (
    source_id TEXT REFERENCES sources(id),
    date TEXT,
    vintage_date TEXT,
    vintage_end TEXT,
    value REAL,
    status TEXT,
    origin TEXT,
    fetched_at TEXT,
    PRIMARY KEY (source_id, date, vintage_date, origin)
);

CREATE TABLE IF NOT EXISTS forecasts (
    id TEXT PRIMARY KEY,
    issued TEXT,
    created TEXT,
    model TEXT,
    backtest INTEGER,
    prediction TEXT,
    observed TEXT
);

CREATE TABLE IF NOT EXISTS feeds (
    id TEXT PRIMARY KEY,
    name TEXT,
    url TEXT,
    last_success TEXT,
    next_check TEXT,
    last_error TEXT
);

CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    published TEXT,
    feed TEXT REFERENCES feeds(id),
    channel TEXT,
    language TEXT,
    title TEXT,
    summary TEXT,
    url TEXT,
    fetched_at TEXT,
    embedding BLOB,
    novelty REAL,
    event_id TEXT,
    topic TEXT,
    topic_score REAL
);
CREATE INDEX IF NOT EXISTS documents_published ON documents(published);