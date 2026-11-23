# Changelog

All notable changes to RegulaDraft are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Akoma Ntoso 3.0 / 3.1 XML の安全インポート（往復変換基盤）を追加し、`<!DOCTYPE`/`<!ENTITY` を拒否したうえで未対応標準要素・外部名前空間要素を破棄せず `preservedXmlFragments` へ保持し、取込前の検証プレビューを表示するようにした。
- 公開出力スタジオに「全件バックアップ保存」を追加し、「規程を追加・取込」から単体 JSON および全件バックアップ JSON の両方を復元できるようにした。
- 今後の段階的改善計画（Phase 2 以降の仕様）をリポジトリ直下の `IMPROVEMENT_PLAN.md` として記録した。

### Changed
- **[Data compatibility]** `LegalDocument` に `schemaVersion`（現在値 `2`）および Phase 2 以降のガバナンスデータ基盤型・`preservedXmlFragments` を追加し、起動時の非破壊自動マイグレーションと `localStorage` 破損時の退避保護・復旧バナーを実装した（既存 v1 データは起動時・JSON読込時に自動で v2 互換へ補完される）。
- **[AKN output]** UI および内部バージョン表記を `AKN 3.1 (Core v2.0 プロファイル)` / `AKN 3.0 (Core v1.0 プロファイル)` へ統一し、旧 `<regulation>` 表記を撤去、`schemaVersion` や `preservedXmlFragments` を `<proprietary>` へ出力するようにした。
- **[AKN output]** Akoma Ntoso XML 検証を「第1段階: XML構文」「第2段階: 内蔵構造規則（`akomantoso30.xml` 準拠の純 TypeScript ルール）」「第3段階: 意味・参照整合」の3段階へ拡張し、公式 XSD バリデータによる照合は未実施である旨を画面上に明示した。
- GitHub Actions（`npm ci`）のビルド運用に合わせるため `package-lock.json` を生成し、`bun.lock` を削除した。
- **[AKN output]** Akoma Ntoso 3.0/3.1 スキーマ（`akomantoso30.xml`）との整合性を高めるため、ルート要素を `<act>` に統一し、`<meta>`・`<analysis>` 内の要素順修正、`eId`（`<definition>`・`<mapping>`・`<heading>`・`<content>`・インライン意味タグ等）および `<references>` 参照先の補完、箇条書きの `<blockList>`/`<item>` 化、附則の `<transitional>` 化、別表（v2.0）の `<body>` 内 `<schedule>` 化を実施した。

### Deprecated

### Removed
- 添付資料・検証用の一時ディレクトリ `public/` を削除した（計画書の未実装部分は `IMPROVEMENT_PLAN.md` へ移行）。

### Fixed

### Security
- **[External communication]** `index.html` からの Google Fonts 実行時読み込みを廃止し、OS 標準のシステム日本語フォントへのフォールバックに切り替えた。

[Unreleased]: https://github.com/Lex0xF0C/RegulaDraft/compare/HEAD...HEAD
