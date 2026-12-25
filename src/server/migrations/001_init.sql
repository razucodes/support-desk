CREATE TABLE users (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  role          text NOT NULL CHECK (role IN ('requester', 'agent')),
  password_hash text NOT NULL
);

-- Only a hash of the session token is stored, so a leaked table can't be used to sign in.
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE tickets (
  id           serial PRIMARY KEY,
  title        text NOT NULL,
  description  text NOT NULL,
  category     text NOT NULL CHECK (category IN ('hardware', 'software', 'access', 'network')),
  priority     text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status       text NOT NULL DEFAULT 'open'
               CHECK (status IN ('open', 'in_progress', 'waiting', 'escalated', 'resolved', 'closed')),
  requester_id integer NOT NULL REFERENCES users(id),
  assignee_id  integer REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  due_at       timestamptz NOT NULL,
  resolved_at  timestamptz
);
CREATE INDEX tickets_requester ON tickets (requester_id);
CREATE INDEX tickets_status_due ON tickets (status, due_at);

-- Every change is appended here, which gives each ticket its history.
CREATE TABLE events (
  id         serial PRIMARY KEY,
  ticket_id  integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id   integer NOT NULL REFERENCES users(id),
  kind       text NOT NULL CHECK (kind IN ('comment', 'note', 'change')),
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_ticket ON events (ticket_id, id);
