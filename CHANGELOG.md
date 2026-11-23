# Changelog

All notable changes to RegulaDraft are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

### Changed
- GitHub Actions（`npm ci`）のビルド運用に合わせるため `package-lock.json` を生成し、`bun.lock` を削除した。

### Deprecated

### Removed

### Fixed

### Security
- **[External communication]** `index.html` からの Google Fonts 実行時読み込みを廃止し、OS 標準のシステム日本語フォントへのフォールバックに切り替えた。

[Unreleased]: https://github.com/Lex0xF0C/RegulaDraft/compare/HEAD...HEAD
