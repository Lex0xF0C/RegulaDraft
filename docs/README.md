# RegulaDraft 再設計ドキュメント(vibe coding 基礎資料)

| 文書 | 内容 |
|---|---|
| [01-requirements.md](01-requirements.md) | 目的・利用者・ユースケース・機能/非機能要件 |
| [02-ux-design.md](02-ux-design.md) | 画面構成・操作設計・デザイン規約(UI再設計) |
| [03-architecture.md](03-architecture.md) | 技術構成・データモデル・保存・モジュール分割 |
| [04-development-plan.md](04-development-plan.md) | 段階的開発計画(受入基準つき)と既存Phase 2〜5との対応 |
| [05-leos-reference-and-ux-review.md](05-leos-reference-and-ux-review.md) | LEOS調査(思想的参考)と現状UIレビュー |
| [06-leos-akn4eu-insights.md](06-leos-akn4eu-insights.md) | LEOS・AKN4EU講義録の知見と現在の実装の突き合わせ |

正本の関係: 開発ルールは `AGENTS.md`(不変の原則)、データ型は `src/types/legal.ts`、
変更履歴は `CHANGELOG.md`。本ディレクトリは「何を・なぜ・どの順で作るか」を定める。
`IMPROVEMENT_PLAN.md`(セキュリティ要求事項のPhase 2〜5)は 04 で再配置する。
LEOS(EU)はJava製のため思想の参考に留め、コードは移植・流用しない。
