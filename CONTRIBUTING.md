# Contributing to UptimePulse

Thanks for your interest! UptimePulse is a zero-dependency static dashboard:
pure engine logic in `src/engine.js`, rendering in `app.js`.

## Run it locally

```bash
npm start        # http://localhost:5175
npm test         # node --test (engine unit tests)
```

## Ground rules

- **Honest data.** Demo data is synthetic and must stay labelled as such.
  Never present generated metrics as real monitoring.
- **Pure engine.** New metrics go in `src/engine.js` as pure functions with
  unit tests; `app.js` only renders.
- **No dependencies, no network calls.** The dashboard must work offline
  from a static file host.
- **Small PRs.** One concern per pull request (`feat:`, `fix:`, `docs:`).
