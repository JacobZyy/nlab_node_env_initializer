# Database Guidelines

> **N/A — This CLI tool has no database layer.**

---

## Status

`nlab_node_env_initializer` is a stateless CLI tool. It does not connect to any database, ORM, or persistence layer.

If future features require persistence (e.g., caching user preferences, storing initialization history), revisit this file and document:

- Storage choice (likely JSON file in user config dir, not a real DB)
- Schema and migration strategy
- Read/write patterns

---

**No action needed for this file until persistence is introduced.**
