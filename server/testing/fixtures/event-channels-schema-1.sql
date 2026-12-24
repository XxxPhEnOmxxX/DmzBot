-- event-channels.db as DmzBot wrote it at schema 1 (main, db3a4fa16a), with one channel on.
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE channels (
  id TEXT PRIMARY KEY, author TEXT NOT NULL, state TEXT NOT NULL, paused_reason TEXT, connected INTEGER NOT NULL DEFAULT 0,
  was_on INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL, secret BLOB, token BLOB, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE revisions (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, number INTEGER NOT NULL, flow TEXT NOT NULL, slots TEXT NOT NULL,
  log INTEGER NOT NULL, by TEXT NOT NULL, card TEXT, at INTEGER NOT NULL, PRIMARY KEY (channel, number)
) STRICT;
CREATE TABLE subjects (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, status TEXT NOT NULL, sealed BLOB NOT NULL,
  idle_ms INTEGER, apart INTEGER NOT NULL, last_at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX subjects_last ON subjects(status, last_at);
CREATE TABLE conversations (
  thread TEXT PRIMARY KEY, bot TEXT NOT NULL, channel TEXT NOT NULL, subject TEXT, author TEXT NOT NULL, ended INTEGER, settled INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX conversations_open ON conversations(channel, subject) WHERE ended IS NULL;
CREATE INDEX conversations_ended ON conversations(ended) WHERE settled = 0;
CREATE TABLE missed (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT NOT NULL, count INTEGER NOT NULL, first_at INTEGER NOT NULL,
  node TEXT NOT NULL, slot TEXT NOT NULL, PRIMARY KEY (channel, subject)
) STRICT;
CREATE TABLE batches (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, subject TEXT, node TEXT NOT NULL, slot TEXT NOT NULL,
  status TEXT NOT NULL, due_at INTEGER NOT NULL, first_at INTEGER NOT NULL, omitted INTEGER NOT NULL DEFAULT 0, run TEXT,
  round INTEGER NOT NULL DEFAULT 0, missed INTEGER, missed_since INTEGER
) STRICT;
CREATE INDEX batches_due ON batches(status, due_at);
CREATE INDEX batches_subject ON batches(channel, subject);
CREATE UNIQUE INDEX batches_run ON batches(run) WHERE run IS NOT NULL;
CREATE TABLE batch_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE, bytes INTEGER NOT NULL, sealed BLOB NOT NULL
) STRICT;
CREATE INDEX batch_events_batch ON batch_events(batch);
CREATE TABLE receipts (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE INDEX receipts_at ON receipts(at);
CREATE TABLE releases (channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, slot TEXT NOT NULL, subject TEXT, at INTEGER NOT NULL) STRICT;
CREATE INDEX releases_at ON releases(channel, at);
CREATE TABLE samples (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, type TEXT NOT NULL, sample TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (channel, type)
) STRICT;
CREATE TABLE polls (
  channel TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE, every_ms INTEGER NOT NULL, asked_at INTEGER, wait_ms INTEGER NOT NULL DEFAULT 0,
  failures INTEGER NOT NULL DEFAULT 0, denied INTEGER NOT NULL DEFAULT 0, basis TEXT, cursor BLOB, read_at INTEGER, summary TEXT, compared_at INTEGER
) STRICT;
CREATE TABLE polled (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, ref TEXT NOT NULL, compared TEXT NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (channel, ref)
) STRICT;
CREATE TABLE call_secrets (
  channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, name TEXT NOT NULL, sealed BLOB NOT NULL, PRIMARY KEY (channel, name)
) STRICT;
CREATE TABLE requests (
  id TEXT PRIMARY KEY, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, revision INTEGER NOT NULL, kind TEXT NOT NULL,
  asks TEXT NOT NULL, lines TEXT NOT NULL, person TEXT NOT NULL, bot TEXT NOT NULL, thread TEXT NOT NULL, at INTEGER NOT NULL
) STRICT;
CREATE INDEX requests_channel ON requests(channel);
CREATE TABLE trail (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, at INTEGER NOT NULL, effect TEXT NOT NULL,
  why TEXT, node TEXT, slot TEXT, subject TEXT, bytes INTEGER NOT NULL, count INTEGER NOT NULL
) STRICT;
CREATE INDEX trail_channel ON trail(channel, id);
CREATE INDEX trail_at ON trail(at);
INSERT INTO meta (key, value) VALUES ('check', 'OLBQaKgsZC93fXseUVMGElArLwJ21HWIL2BYeXQRnu8');
INSERT INTO channels (id, author, state, paused_reason, connected, was_on, revision, secret, token, created_at) VALUES ('ch_Oj3eLTVQZ__ZEu8Y', 'p_author', 'on', NULL, 1, 1, 1, X'1ca54ba0c60f58bd8d48829dcbeb922094d2d37f57addadcd1de9e9debc3362d0c1be6196237bdc826f7ce48b89e5d39128387b4d28ec4c2559d434ce835f561c3cf97279ff140', NULL, 1798027200000);
INSERT INTO revisions (channel, number, flow, slots, log, by, card, at) VALUES ('ch_Oj3eLTVQZ__ZEu8Y', 1, '{"format":1,"id":"work-orders","version":"1.0.0","name":"Ordens de serviço","perDay":500,"nodes":[{"id":"in","type":"source","mode":"webhook","auth":{"kind":"header-secret"},"body":"json","verify":{"kind":"none"},"event":{"type":"event","types":["OrderChanged","NoteAdded"],"id":["eventId"],"at":"sentAt"},"fields":{"order":{"kind":"id","path":{"NoteAdded":"note.order.id","*":"order.id"}},"status":{"kind":"choice","values":["new","doing","closed","canceled"],"path":{"NoteAdded":"note.order.status","*":"order.status"}},"assignee":{"kind":"id","path":{"NoteAdded":"note.order.assigneeId","*":"order.assigneeId"}},"region":{"kind":"id","read":["lowercase"],"path":{"NoteAdded":"note.order.region","*":"order.region"}},"updated":{"kind":"date","path":{"NoteAdded":"note.createdAt","*":"order.updatedAt"}},"note":{"kind":"text","path":{"NoteAdded":"note.text"}}}},{"id":"order","type":"subject","key":["order"],"order":"updated","keep":["status"],"conversation":"per-subject","idleHours":168},{"id":"rules","type":"decide","cases":[{"port":"done","when":[{"field":"status","is":"in","value":["closed","canceled"]}]},{"port":"taken","when":[{"field":"assignee","is":"filled"}]},{"port":"opened","when":[{"field":"status","is":"equals","value":"new"}]},{"port":"news","when":[{"field":"status","is":"changed"}]},{"port":"noted","when":[{"field":"note","is":"filled"}]}]},{"id":"close","type":"state","set":"closed"},{"id":"mute","type":"state","set":"silenced"},{"id":"gather","type":"wait","ms":4000},{"id":"call","type":"wake","by":"region","to":[{"value":"north","slot":"north-team"},{"value":"south","slot":"south-team"}],"fields":["order","status","note"],"distribute":"least-busy","needs":["mcp:orders"],"instructions":"Leia a ordem e diga o próximo passo.","perMinute":20}],"links":[["in","order"],["order","rules"],["rules.done","close"],["rules.taken","mute"],["rules.opened","gather"],["rules.news","gather"],["rules.noted","gather"],["gather","call"]]}', '{"north-team":{"bots":["a"]},"south-team":{"bots":["b"]}}', 1, 'p_author', NULL, 1798027200000);
PRAGMA user_version = 1;
