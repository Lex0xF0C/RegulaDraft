# CLAUDE.md

開発ルールの正本は [AGENTS.md](AGENTS.md)。まずそれを読むこと(GitHub Pages静的配信、外部通信禁止、CHANGELOG更新が最優先の原則)。

## 作業の入口
- 何を作るか: [docs/01-requirements.md](docs/01-requirements.md)
- 画面設計: [docs/02-ux-design.md](docs/02-ux-design.md)
- 構成・データ・保存: [docs/03-architecture.md](docs/03-architecture.md)
- 順序と受入基準: [docs/04-development-plan.md](docs/04-development-plan.md)
- 背景(LEOS調査・現状UIレビュー): [docs/05-leos-reference-and-ux-review.md](docs/05-leos-reference-and-ux-review.md)

## 作業手順(vibe coding)
1. 計画(04)の「段階」を1つ選び、1PRで完結する大きさに切る。複数段階を1PRに混ぜない。
2. 着手前に関連docsと該当コードを読む。UI再編・依存追加・データ互換に関わる変更はオーナー確認(AGENTS.md §7, §9)。
3. 実装後 `npm run lint && npm test && npm run build` を通す。画面を変えたら実際に起動して確認し、スクリーンショットをPRに添付する。
4. `CHANGELOG.md` の `[Unreleased]` を更新。docsと実装がずれたら同じPRでdocsを直す。
5. 報告は AGENTS.md §10 の形式(変更/検証済み/未検証・懸念/CHANGELOG)。

## 注意
- LEOS(Java)はコード流用しない思想的参考。ライセンス(EUPL)に注意。
- 出力XMLの変更は意図したものだけ。段階Aでは出力不変を守る。
