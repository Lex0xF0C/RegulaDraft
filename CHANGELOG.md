# Changelog

All notable changes to RegulaDraft are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

### Changed
- GitHub Actions（`npm ci`）のビルド運用に合わせるため `package-lock.json` を生成し、`bun.lock` を削除した。
- **[AKN output]** Akoma Ntoso 3.0/3.1 スキーマ（`akomantoso30.xml`）との整合性を高めるため、ルート要素を `<act>` に統一し、`<meta>`・`<analysis>` 内の要素順修正、`eId`（`<definition>`・`<mapping>`・`<heading>`・`<content>`・インライン意味タグ等）および `<references>` 参照先の補完、箇条書きの `<blockList>`/`<item>` 化、附則の `<transitional>` 化、別表（v2.0）の `<body>` 内 `<schedule>` 化を実施した。

### Deprecated

### Removed
- 添付スキーマ確認用の一時ディレクトリ `public/` を削除した。

### Fixed

### Security
- **[External communication]** `index.html` からの Google Fonts 実行時読み込みを廃止し、OS 標準のシステム日本語フォントへのフォールバックに切り替えた。

[Unreleased]: https://github.com/Lex0xF0C/RegulaDraft/compare/HEAD...HEAD
