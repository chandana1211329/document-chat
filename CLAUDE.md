# Project engineering rules

- Use strict TypeScript and validate all untrusted API input at runtime.
- Never commit secrets, uploaded files, credentials, or sensitive document content in logs.
- Never add a production path that bypasses authentication or fabricates document data.
- Derive ownership only from the authenticated server-side JWT subject. A client-supplied user ID is never authoritative.
- Every document/chunk query must be owner-scoped in SQL. Retrieval must additionally scope to the selected active, ready document version before ranking.
- Ground answers only in retrieved context. Abstain when evidence is inadequate. Build citations from retrieved chunk metadata; never invent pages or snippets.
- Change the Prisma schema and checked-in SQL migration together. Preserve vector dimension consistency and re-embed data when it changes.
- For security-sensitive changes, cover ownership, version activation and deletion behavior. Do not claim checks passed unless they were run.
- Keep components focused, accessible, responsive and explicit about loading/error states. Keep API error responses consistent.
- Use parameterized SQL, safe generated storage keys and server-side file validation. Avoid logging request bodies or document text.
