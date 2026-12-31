# AGENTS.md — RegulaDraft Development Guide (for all AI coding agents)

This file is the shared working agreement for **every AI coding agent** (Google AI Studio / Gemini, Claude, OpenAI-based tools, or any other) and for human developers working in the RegulaDraft repository. If you add tool-specific files (`CLAUDE.md`, `GEMINI.md`, etc.), make them do nothing more than point here. **This `AGENTS.md` is the single source of truth.**

---

## 1. Project overview

- **Name**: RegulaDraft (a studio for maintaining security and internal rule documents)
- **Purpose**: Edit internal regulations, operational standards, and guidelines as structured XML trees in the browser; generate old/new comparison tables, consistency checks, and OASIS Akoma Ntoso XML.
- **Form**: A static single-page app with no server. Data lives only in the browser (IndexedDB, with `localStorage` fallback).
- **UI language**: Japanese. Code identifiers are in English. Comments may be in Japanese or English (keep one language per file).
- **License**: MIT.

### Tech stack (changes require the procedure in §9)

| Area | Choice |
| :--- | :--- |
| Build | Vite (`base: './'`) |
| UI | React + TypeScript |
| Styling | Tailwind CSS (`@theme` tokens in `src/index.css`) |
| Icons / motion | lucide-react / motion |
| Runtime dependencies | Keep to a minimum. UI libraries plus ProseMirror (`prosemirror-*`, MIT; owner-approved 2026-12-31, bundled locally, no CDN). Tiptap is not adopted |
| Runtime | Node.js 22 (same as CI) |

### Directory layout

```
src/
  main.tsx            Entry point (ErrorBoundary / MotionConfig)
  App.tsx             Four-stage flow (suite → edit → review → publish) and app state
  components/         Screens, dialogs, UI parts
  utils/              Pure-function logic (numbering, diff, audit, XML serialization, ...)
  data/               Seed documents
  types/legal.ts      Domain types (source of truth for the data model)
.github/workflows/    GitHub Pages deployment
```

---

## 2. Core principles (non-negotiable)

### Principle A: Deploy on GitHub Pages

The project must **always remain deployable by serving the `dist/` output of `npm run build` as-is on GitHub Pages.**

- A push to `main` triggers `.github/workflows/deploy.yml`, which deploys `dist/` to Pages. Do not break its structure (`npm ci` → `npm run build` → upload `dist/`).
- Pages serves **static files only**. Never assume server-side processing, API routes, SSR, a database, or server-side sessions.
- Pages is served under a repository subpath (`/<repo>/`). Therefore:
  - Keep Vite's `base: './'`.
  - **Do not write root-absolute paths** (e.g. `/foo.png`) for assets or links. Reference `public/` assets via `import.meta.env.BASE_URL` or relative paths.
  - **Do not rely on History API (`pushState`) routing.** Use the existing state-driven navigation or hash (`#/...`) routing only. Pages has no SPA fallback.
- Build output must be deterministic (no runtime dependence on anything fetched outside the build).

### Principle B: Do not talk to external servers (limited, enumerated exceptions)

The app is **self-contained in the browser**. No data, including users' regulation content, may be sent to any external server.

**Allowed communication (this list only)**

| Purpose | Destination | Conditions |
| :--- | :--- | :--- |
| Fetching public laws (for reference/citation) | e-Gov Law API (currently `https://laws.e-gov.go.jp/api/1`, see `src/utils/egovApi.ts`) | **Only on an explicit user action in the UI.** GET only. Never include internal regulation content in queries or bodies |
| Fetching XSD (schema) files | Official distribution sources such as OASIS / W3C | Only at development/build time, or on explicit user action. Use fetched files for validation purposes only |
| Loading static assets from the serving origin (GitHub Pages itself) | Same origin | Always allowed |

**Prohibited**

- Adding analytics, tracking, error-reporting services, ads, or telemetry
- Loading scripts, styles, or fonts from an external CDN at runtime
- Calling **external APIs** of any kind (LLMs, translation, cloud storage, etc.); embedding API keys in the client is also not allowed
- Any transmission of user data via `fetch` / `XMLHttpRequest` / `sendBeacon` / WebSocket / image pixels or similar
- Adding destinations that are not on the allowlist. **If one seems necessary, get human approval before writing code, and update this table and the README together.**

> ℹ️ **Resolved deviation**: Previously `index.html` loaded Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), which has been removed in favor of system Japanese font fallbacks in `src/index.css`. Do not reintroduce external font or CDN loads at runtime.

### Principle C: Record every change in the Changelog

User-visible changes, changes that affect data compatibility, and changes to generated XML must all be recorded in `CHANGELOG.md`. See §6.

---

## 3. Commands and definition of done

```bash
npm ci            # Install dependencies (same as CI; strict lockfile use)
npm run dev       # Dev server (port 3000)
npm run lint      # Type check (tsc --noEmit)
npm run build     # Production build → dist/
npm run preview   # Preview the build output locally
```

**Definition of done**: report completion only after all of the following hold.

1. `npm run lint` succeeds
2. `npm run build` succeeds
3. Principles A and B are not violated (no new external communication, absolute paths, or server dependence)
4. A matching entry has been added under `[Unreleased]` in `CHANGELOG.md`
5. Anything you could not verify (e.g. manual browser checks) is reported as **not done**, never blended with what you did verify

> There are currently no automated tests. If you change logic in `src/utils/`, attach reproduction steps or a minimal verification snippet to the PR / commit message where possible. Adding a test setup follows §9.

**Lockfiles**: CI uses `npm ci`, so `package-lock.json` is required. If lockfiles from multiple package managers coexist (e.g. `bun.lock`), do not delete or merge them on your own; ask a human.

---

## 4. Coding conventions

- **TypeScript**: Avoid `any`. Extend types from `src/types/legal.ts` as the source of truth. Do not silence type errors with suppression comments.
- **Separate logic from presentation**: Put numbering, diff, audit, and serialization in **pure functions** under `src/utils/`. Do not embed domain logic in components.
- **State updates**: Treat `LegalDocument` as immutable (create new objects via spread). Update `updatedAt` on change.
- **Styling**: Use Tailwind utilities and the `@theme` tokens in `src/index.css` (`bg-surface`, `text-muted`, `border-border`, etc.). Do not hard-code raw color values. Reuse shared components in `src/components/ui.tsx` (`Button`, `Surface`, `Field`, ...).
- **Accessibility**: Dialogs use `<dialog>` or proper roles; buttons have an explicit `type`; icon-only buttons have `aria-label`. Respect `prefers-reduced-motion`.
- **Copy**: UI text is Japanese. Match existing terminology for legal-drafting terms (article, paragraph, item, supplementary provisions, branch numbers, etc.).
- **Dependencies**: Do not add a library for something standard APIs can do (§9).
- **Secrets**: Never commit keys, tokens, personal data, or real internal regulation data. Seed documents must be fictional samples.

---

## 5. Domain invariants (do not break)

### 5.1 Persistence

- Storage is browser-local only. The document collection lives in **IndexedDB** (db `reguladraft`, store `kv`, key `lexstudio_documents_v5`, JSON string; adapter: `src/utils/docStorage.ts`). Legacy `localStorage` data under the same key is migrated on first load and removed only after a verified read-back; if IndexedDB is unavailable or fails, the app falls back to `localStorage`. Small keys remain in `localStorage`: `lexstudio_active_doc_v5` / `lexstudio_release_checklist_v1_<docId>`.
- If you make a **non-compatible change to the `LegalDocument` schema**, bump the key version or write a migration so existing users' data is not lost. Record it in the CHANGELOG as a **data compatibility** change (§6).
- Keep the current behavior of surfacing storage quota errors (`QuotaExceededError`) to the user rather than swallowing them.

### 5.2 Numbering and identifiers

- `computeDocumentNumbers` (`src/utils/numbering.ts`) is the **single source of truth** for article numbers, branch numbers, and `eId`s. Do not number things independently elsewhere.
- `eId`s in generated Akoma Ntoso must be unique within a document (checked by `validateAkomaNtosoXml`).

### 5.3 Akoma Ntoso output

- **The XSD is normative.** If the explanatory document (Part 2 specification) and the XSD disagree, the XSD wins (as stated in the specification's Annex A).
- The app's AKN output is a **prototype implementation** and must not claim full conformance. When writing "conforms" or "supports" in the README, UI, or CHANGELOG, limit it to what was actually verified.
- Terminology mapping: the UI labels schema profiles as `AKN 3.1 (Core v2.0)` and `AKN 3.0 (Core v1.0)` (mapping directly to `AkomaNtosoVersion = '3.1' | '3.0'`; legacy identifiers `'2.0'` / `'1.0'` normalize to `'3.1'` / `'3.0'`). Keep this mapping aligned between UI and serializers.
- **Known open question**: The specification's Conformance clause names the namespace `.../ns/akn/3.1`, while the XSD in hand and the serializer (`src/utils/xmlAkomaNtoso.ts`) use `.../ns/akn/3.0` combined with `version="3.1"`. **Agents must not change the namespace unilaterally.** If you believe a change is needed, cite the relevant XSD lines and ask a human.
- When adding or changing output elements or attributes, confirm that they exist in the reference schema and check content order and required attributes. Mark anything you could not confirm as "unverified".
- Always escape values (via `escapeXml` or equivalent) when generating XML; never concatenate unescaped values into markup.

### 5.4 Legal-drafting and notation rules

- The "drafting assistant" and "mistake prevention" rules (`clbAdvisor.ts`, `mistakePrevention.ts`) provide **support limited to what can be detected mechanically**; they are not legal advice. When you add or change a rule, explain the possibility of false positives.
- Quick fixes must not spill over into unintended locations. Pay attention to behavior when several fixes target the same node.

### 5.5 External law data

- Laws fetched from e-Gov are **for reference and citation**. Do not add features that edit or redistribute them as internal regulations. Keep the fallback path of loading from a local file when fetching fails (network, CORS, timeout).

---

## 6. Changelog operations (agents must do this)

### 6.1 Format

- Format: **[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)**; versioning: **[Semantic Versioning](https://semver.org/)**.
- File: `CHANGELOG.md` at the repository root. Write entries in **Japanese** (the project's primary audience language) unless a maintainer says otherwise, in sentences a user can understand (not a list of internal function names).
- Commit messages follow **[Conventional Commits](https://www.conventionalcommits.org/)** (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, `security:`, etc.), so the Changelog can be derived mechanically from commit types.

### 6.2 Agent obligations

For every change, do the following.

1. Add **one line per change** under the matching category directly beneath `## [Unreleased]` in `CHANGELOG.md`.
2. An entry is **required** for any of:
   - User-visible changes to screens, operations, or wording
   - Changes to the content or structure of XML / CSV / TXT / JSON output
   - Changes to `localStorage` keys or data structure (**data compatibility**)
   - Adding, removing, or changing external communication (**anything related to Principle B must go under `Security`**)
   - Adding, updating, or removing dependencies
   - Changes to build or deployment procedures
3. An entry is **not needed** for: comment-only changes, formatting that does not change behavior, and tests / internal refactoring (only when you have confirmed behavior is unchanged). When in doubt, add one.
4. Never rewrite existing entries to erase history. Correct mistakes with a new line.
5. **Do not write changes or verifications you did not actually perform.** Mark unverified items "(unverified)".

### 6.3 Categories

Use the standard Keep a Changelog categories.

| Category | Use for |
| :--- | :--- |
| `Added` | New features |
| `Changed` | Changes to existing features |
| `Deprecated` | Features scheduled for removal |
| `Removed` | Removed features |
| `Fixed` | Bug fixes |
| `Security` | Adding or removing external communication, changes affecting data transmission, vulnerability fixes |

Additional line-prefix tags (use only those that apply):

- `**[Data compatibility]**` — changes that affect loading saved data; include migration instructions
- `**[AKN output]**` — changes that affect Akoma Ntoso XML output
- `**[External communication]**` — changes touching the allowlist (§2, Principle B)

### 6.4 Writing entries

```markdown
## [Unreleased]

### Added
- 新旧対照表に CSV 出力を追加した。

### Changed
- **[AKN output]** `FRBRdate` に和暦の `verbatim` 属性を出力するようにした。

### Fixed
- 枝番付き条文を削除扱いにすると採番が 1 つずれる問題を修正した。

### Security
- **[External communication]** Google Fonts の実行時読み込みを廃止し、フォントを同梱した。
```

### 6.5 Release procedure

Performed by a human (or by an agent explicitly instructed to handle the release).

1. Move the contents of `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD`, and leave an empty `[Unreleased]`.
2. Update `version` in `package.json` (breaking = major, feature = minor, fix = patch; while on `0.x`, breaking changes may be treated as minor).
3. Update the comparison links at the bottom of `CHANGELOG.md`.
4. Commit as `chore(release): vX.Y.Z` and tag `vX.Y.Z`.
5. A push to `main` deploys to Pages.

### 6.6 When asked to generate or update the Changelog

1. List commits since the previous tag (or the first commit if none): `git log <previous-tag>..HEAD --oneline`.
2. Map Conventional Commit types to the §6.3 categories (`feat`→Added, `fix`→Fixed, `security`→Security, user-visible `refactor`/`perf`→Changed; `docs`/`chore`/`test` are normally excluded).
3. Write entries from the **actual diff**, not just commit subjects. If a subject and its diff disagree, trust the diff and report the discrepancy.
4. Re-check the diff for the mandatory categories in §6.2 (data compatibility, AKN output, external communication).
5. Mark anything inferred with "(needs confirmation)" in your report.

---

## 7. How to work

1. **Read first**: Read the code you will change and its callers/callees. Take particular care with `src/types/legal.ts` and `src/utils/numbering.ts`, which underpin many features.
2. **Keep changes small**: One change, one purpose. Do not mix in unrelated reformatting or renames.
3. **Verify**: Run the §3 definition of done.
4. **Record**: Update `CHANGELOG.md` and commit with Conventional Commits.
5. **Report**: Distinguish what you changed, what you verified, and what you did not verify.

### Get human confirmation before

- Adding any external communication (§2, Principle B)
- Adding, major-updating, or removing dependencies
- Making incompatible changes to the `LegalDocument` schema or `localStorage` keys
- Changing the Akoma Ntoso namespace, version, or element structure
- Changing the deploy workflow, the `base` in `vite.config.ts`, or license notices
- Building features that delete user data

### Note on `vite.config.ts`

The `server.hmr` / `server.watch` block carries comments tied to the AI Studio environment. **Do not modify that block** (and keep `base: './'` as well).

---

## 8. Security and confidentiality

- Regulations, HR rules, and security standards are sensitive. **Keeping them inside the browser** is the core value of this app.
- Do not carelessly output user data (e.g. article text) in error messages, logs, or `console` output.
- Data in `localStorage` stays on the user's device and may persist on shared machines. When rewriting UI explanations, avoid overstated guarantees such as "completely safe".
- Treat import features (text, XML, JSON) as **untrusted input**. A parse failure must not crash the whole screen via an uncaught exception, and imported content must never be inserted as HTML via `innerHTML`.

---

## 9. Procedure for dependency and infrastructure changes

Before implementing a new dependency, a test framework, a linter, or build-config changes, present the following and get human approval.

1. The purpose, and why standard APIs or existing code cannot do it
2. What will be added (name, version, license, maintenance status)
3. Impact on Principle A (static delivery) and Principle B (no external communication) — dependencies that communicate externally at runtime are not acceptable
4. Impact on bundle size
5. A proposed CHANGELOG entry

---

## 10. Recommended report format

When finishing work, report briefly in this form.

```
## Changes
- ...

## Verified
- npm run lint: pass / fail
- npm run build: pass / fail
- Manual checks: (what was done / not done)

## Not verified / concerns
- ...

## CHANGELOG
- Lines added under [Unreleased]: ...
```

---

## Appendix: initial `CHANGELOG.md` template

If the repository has no `CHANGELOG.md`, create it with the following content.

```markdown
# Changelog

All notable changes to RegulaDraft are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
### Changed
### Deprecated
### Removed
### Fixed
### Security

[Unreleased]: https://github.com/Lex0xF0C/RegulaDraft/compare/HEAD...HEAD
```