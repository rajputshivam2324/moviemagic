# Database: Postgres (Neon)

The app uses any Postgres through `pg` and Drizzle (`db/client.ts`). Production is
Neon in Singapore; `vercel.json` runs the functions in the same region.

## Environment

`DATABASE_URL` is the only setting. Put it in `.env.local` (never commit it). Use
Neon's pooled connection string (the host contains `-pooler`). Next.js reads the
file itself, and the `npm run` commands that need the database load it too, so the
crontab needs nothing extra. It is only needed once something queries: a build
works without it.

## Schema and migrations

`db/schema.ts` is the source. Times are unix milliseconds in `bigint`. After
changing it:

    npm run db:generate      # writes a new SQL file into db/migrations
    npm run db:migrate       # applies what has not been applied yet

A new, empty database needs only `npm run db:migrate`. Shows and prices then fill
themselves; `npm run seed` adds the hand-checked offers and gift cards.
**`seed` deletes all offers and gift-card deals first**: never run it on a
database you want to keep.

## Transfer and speed

Neon's free plan limits how much data leaves the database, so a city's shows are
kept in the server process (`lib/data/shows.ts`) and read again when that city's
`fetch_state` timestamps change. Films, cities, offers and gift-card
deals are kept for a minute; expiry dates are still judged on every read. Editing
show rows by hand is seen within 5 minutes, the other tables within one.

## Tests

`test:refresh` creates a database, runs the migrations in it and drops it again, so
it needs a throwaway server, and it refuses a neon.tech address:

    initdb -D /tmp/mm-pg -U test -A trust
    pg_ctl -D /tmp/mm-pg -o "-p 54329 -k /tmp -c listen_addresses=127.0.0.1" -w start
    TEST_DATABASE_URL=postgres://test@127.0.0.1:54329/postgres npm run -s test:refresh
    pg_ctl -D /tmp/mm-pg stop

`test:budget` only reads, from `DATABASE_URL`. The other tests need no database.

## The old SQLite file

`data/moviemagic.db` was copied into Neon on 25 December 2026 and is no longer
read or written. It is kept as a backup of that day.
