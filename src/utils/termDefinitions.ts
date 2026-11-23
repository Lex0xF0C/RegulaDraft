import type {
  ArticleNode,
  ComputedNumberInfo,
  EntityKind,
  ItemNode,
  LegalDocument,
} from '../types/legal';
import { flattenArticles } from './numbering';
import { normalizeSemanticRole } from './xmlAudit';

export interface TermOccurrence {
  articleId: string;
  articleLabel: string;
  caption: string;
  paragraphId?: string;
  itemId?: string;
  isDefinitionSite: boolean;
}

export interface ResolvedTermDefinition {
  id: string;
  name: string;
  aliases: string[];
  kind: EntityKind;
  definitionText: string;
  definedArticleId?: string;
  definedArticleLabel?: string;
  definedParagraphId?: string;
  definedItemId?: string;
  sourceType: 'registered' | 'auto_definition' | 'auto_abbreviation';
  isRegistered: boolean;
  entityId?: string;
  mandateArticleIds?: string[];
  occurrences: TermOccurrence[];
}

export interface TextTermSegment {
  text: string;
  def?: ResolvedTermDefinition;
  matchedToken?: string;
  isDefinitionSite?: boolean;
}

function inferEntityKind(term: string, body: string): EntityKind {
  if (/委員会|機関|チーム|部|室|局|CSIRT|組織/.test(term) || /委員会|統括機関|対策チーム|組織される/.test(body)) {
    return 'organization';
  }
  if (/責任者|CISO|管理者|代表|長$/.test(term) || /役職|任命|専決権限|統括者/.test(body)) {
    return 'role';
  }
  if (/サービス|インシデント|再委託|基準|区分|原則/.test(term)) {
    return 'concept';
  }
  return 'term';
}

function collectAllItemsFlat(items: ItemNode[]): ItemNode[] {
  const out: ItemNode[] = [];
  for (const it of items) {
    out.push(it);
    if (it.children.length > 0) {
      out.push(...collectAllItemsFlat(it.children));
    }
  }
  return out;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiToken(str: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(str);
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9]/.test(ch));
}

function matchesTokenInText(text: string, token: string): boolean {
  if (!token || token.length < 2) return false;
  if (!isAsciiToken(token)) {
    return text.includes(token);
  }
  let idx = text.indexOf(token);
  while (idx !== -1) {
    const before = idx > 0 ? text[idx - 1] : undefined;
    const after = idx + token.length < text.length ? text[idx + token.length] : undefined;
    if (!isAsciiWordChar(before) && !isAsciiWordChar(after)) {
      return true;
    }
    idx = text.indexOf(token, idx + 1);
  }
  return false;
}

function findArticleLocationForEntity(
  articles: ArticleNode[],
  articleId: string | undefined,
  names: string[]
): { paragraphId?: string; itemId?: string } {
  if (!articleId) return {};
  const art = articles.find((a) => a.id === articleId);
  if (!art) return {};

  for (const para of art.paragraphs) {
    const flatItems = collectAllItemsFlat(para.items);
    for (const it of flatItems) {
      if (
        names.some((n) => {
          const trimmed = it.content.trim();
          return (
            trimmed.startsWith(`${n}　`) ||
            trimmed.startsWith(`${n} `) ||
            trimmed.startsWith(`${n}：`) ||
            trimmed.startsWith(`${n}:`) ||
            trimmed.startsWith(`${n}とは`) ||
            trimmed.includes(`「${n}」とは`)
          );
        })
      ) {
        return { paragraphId: para.id, itemId: it.id };
      }
    }
    if (
      names.some(
        (n) =>
          para.content.includes(`「${n}」とは`) ||
          para.content.includes(`「${n}」という`) ||
          para.content.includes(`${n}とは`)
      )
    ) {
      return { paragraphId: para.id };
    }
  }

  for (const para of art.paragraphs) {
    const flatItems = collectAllItemsFlat(para.items);
    for (const it of flatItems) {
      if (names.some((n) => matchesTokenInText(it.content, n))) {
        return { paragraphId: para.id, itemId: it.id };
      }
    }
    if (names.some((n) => matchesTokenInText(para.content, n))) {
      return { paragraphId: para.id };
    }
  }

  return {};
}

export function extractResolvedTermDefinitions(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): ResolvedTermDefinition[] {
  const mainArticles = flattenArticles(doc.provisions);
  const supplArticles = doc.supplProvisions.flatMap((s) => s.articles);
  const allArticles = [...mainArticles, ...supplArticles].filter((a) => !a.isDeleted);

  const defs: ResolvedTermDefinition[] = [];

  const findExistingByName = (candidate: string): ResolvedTermDefinition | undefined => {
    const norm = candidate.trim();
    if (!norm) return undefined;
    return defs.find(
      (d) =>
        d.name === norm ||
        d.aliases.includes(norm)
    );
  };

  // 1. まず台帳に登録済みのエンティティを取り込む
  for (const ent of doc.entities || []) {
    const name = ent.name.trim();
    if (!name) continue;
    const derivedAliases: string[] = [];
    const parenMatch = name.match(/^(.+?)[（(]([^）)]{2,24})[）)]$/);
    if (parenMatch) {
      const basePart = parenMatch[1].trim();
      const parenPart = parenMatch[2].trim();
      if (basePart.length >= 2) derivedAliases.push(basePart);
      if (parenPart.length >= 2) derivedAliases.push(parenPart);
    }
    const aliases = Array.from(
      new Set(
        [...(ent.aliases || []), ...derivedAliases]
          .map((a) => a.trim())
          .filter((a) => a && a !== name)
      )
    );
    const loc = findArticleLocationForEntity(allArticles, ent.definedArticleId, [name, ...aliases]);
    const artInfo = ent.definedArticleId ? numbers.get(ent.definedArticleId) : undefined;

    defs.push({
      id: ent.id,
      name,
      aliases,
      kind: ent.kind,
      definitionText: ent.definitionText,
      definedArticleId: ent.definedArticleId,
      definedArticleLabel: ent.definedArticleLabel || artInfo?.displayLabel,
      definedParagraphId: loc.paragraphId,
      definedItemId: loc.itemId,
      sourceType: 'registered',
      isRegistered: true,
      entityId: ent.id,
      mandateArticleIds: ent.mandateArticleIds,
      occurrences: [],
    });
  }

  // 2. 条文から定義箇所を自動抽出する
  for (const art of allArticles) {
    const artInfo = numbers.get(art.id);
    const artShortLabel = artInfo?.shortLabel ?? '条';
    const isMarkedDef =
      normalizeSemanticRole(art.semanticRole) === 'definition' ||
      (art.caption || '').includes('定義');

    art.paragraphs.forEach((para, pIdx) => {
      const paraNum = pIdx + 1;
      const paraLabel = `${artShortLabel}第${paraNum}項`;

      // 2a. 号の中の定義列挙（「用語　説明をいう。」/「用語：説明」）
      const walkItemsForDefs = (items: ItemNode[]) => {
        items.forEach((item, iIdx) => {
          const itemDefRegex = isMarkedDef
            ? /^「?([^「」：:、。　\s]{2,24})」?(?:とは、?|：|:|　+)(.+)$/
            : /^「?([^「」：:、。　\s]{2,22})」?(?:とは、?|：|:)(.+)$/;
          const m = item.content.trim().match(itemDefRegex);
          if (m) {
            const term = m[1].trim();
            const body = m[2].trim();
            if (body.length >= 5 && !/^第[0-9一二三四五六七八九十]+/.test(term)) {
              const existing = findExistingByName(term);
              if (existing) {
                if (!existing.definedArticleId) {
                  existing.definedArticleId = art.id;
                  existing.definedArticleLabel = `${paraLabel}第${iIdx + 1}号`;
                  existing.definedParagraphId = para.id;
                  existing.definedItemId = item.id;
                }
                if (!existing.definitionText) {
                  existing.definitionText = body;
                }
              } else {
                defs.push({
                  id: `auto_def_${art.id}_${item.id}`,
                  name: term,
                  aliases: [],
                  kind: inferEntityKind(term, body),
                  definitionText: body,
                  definedArticleId: art.id,
                  definedArticleLabel: `${paraLabel}第${iIdx + 1}号`,
                  definedParagraphId: para.id,
                  definedItemId: item.id,
                  sourceType: 'auto_definition',
                  isRegistered: false,
                  occurrences: [],
                });
              }
            }
          }
          if (item.children.length > 0) {
            walkItemsForDefs(item.children);
          }
        });
      };
      walkItemsForDefs(para.items);

      // 2b. 段落・号の本文中の「用語」とは、〜をいう。
      const scanTargets: { text: string; itemId?: string }[] = [
        { text: para.content },
        ...collectAllItemsFlat(para.items).map((it) => ({ text: it.content, itemId: it.id })),
      ];

      for (const target of scanTargets) {
        const quotedDefRegex = /「([^」]{2,24})」とは(?:、)?([^。]{4,220}?(?:をいう|とする|を意味する)[。]?)/g;
        let qm: RegExpExecArray | null;
        while ((qm = quotedDefRegex.exec(target.text)) !== null) {
          const term = qm[1].trim();
          const body = qm[2].trim();
          const existing = findExistingByName(term);
          if (existing) {
            if (!existing.definedArticleId) {
              existing.definedArticleId = art.id;
              existing.definedArticleLabel = paraLabel;
              existing.definedParagraphId = para.id;
              existing.definedItemId = target.itemId;
            }
            if (!existing.definitionText) {
              existing.definitionText = body;
            }
          } else {
            defs.push({
              id: `auto_qdef_${art.id}_${para.id}_${term}`,
              name: term,
              aliases: [],
              kind: inferEntityKind(term, body),
              definitionText: body,
              definedArticleId: art.id,
              definedArticleLabel: paraLabel,
              definedParagraphId: para.id,
              definedItemId: target.itemId,
              sourceType: 'auto_definition',
              isRegistered: false,
              occurrences: [],
            });
          }
        }

        // 2c. 略称定義：〇〇（以下「△△」という。）
        const abbrRegex =
          /([一-龠ァ-ヶA-Za-z0-9ー・\-]{2,24}|「[^」]{2,24}」)\s*（以下「([^」]{2,20})」と(?:いう|称する)。?）/g;
        let am: RegExpExecArray | null;
        while ((am = abbrRegex.exec(target.text)) !== null) {
          const baseRaw = am[1].replace(/^「|」$/g, '').trim();
          const abbr = am[2].trim();
          if (!abbr || abbr === baseRaw) continue;

          // 定義文の表示用に、直前の読点・句点からの文節を抽出
          const beforeText = target.text.slice(0, am.index);
          const clauseStart = Math.max(
            beforeText.lastIndexOf('。'),
            beforeText.lastIndexOf('、')
          );
          const contextualPhrase = target.text
            .slice(clauseStart + 1, am.index + am[0].length)
            .trim();

          const matchedBase = findExistingByName(baseRaw);
          const matchedAbbr = findExistingByName(abbr);

          if (matchedBase && !matchedAbbr) {
            if (!matchedBase.aliases.includes(abbr)) {
              matchedBase.aliases.push(abbr);
            }
          } else if (matchedAbbr && !matchedBase) {
            if (
              !matchedAbbr.aliases.includes(baseRaw) &&
              baseRaw.length >= 4 &&
              baseRaw !== abbr
            ) {
              matchedAbbr.aliases.push(baseRaw);
            }
          } else if (!matchedBase && !matchedAbbr) {
            defs.push({
              id: `auto_abbr_${art.id}_${para.id}_${abbr}`,
              name: abbr,
              aliases: [],
              kind: inferEntityKind(abbr, contextualPhrase),
              definitionText: `${paraLabel}における略称規定：「${contextualPhrase}」`,
              definedArticleId: art.id,
              definedArticleLabel: `${paraLabel}（略称定義）`,
              definedParagraphId: para.id,
              definedItemId: target.itemId,
              sourceType: 'auto_abbreviation',
              isRegistered: false,
              occurrences: [],
            });
          }
        }
      }
    });
  }

  // 3. 全条文における出現箇所を集計
  for (const def of defs) {
    const tokens = [def.name, ...def.aliases].filter((t) => t.length >= 2);
    const seenArticles = new Set<string>();

    for (const art of allArticles) {
      const artInfo = numbers.get(art.id);
      const artShortLabel = artInfo?.shortLabel ?? '条';
      let matchedParagraphId: string | undefined;
      let matchedItemId: string | undefined;
      let matchedInArt = false;

      for (const para of art.paragraphs) {
        if (tokens.some((tok) => matchesTokenInText(para.content, tok))) {
          matchedInArt = true;
          matchedParagraphId = matchedParagraphId ?? para.id;
        }
        const flatItems = collectAllItemsFlat(para.items);
        for (const it of flatItems) {
          if (tokens.some((tok) => matchesTokenInText(it.content, tok))) {
            matchedInArt = true;
            matchedParagraphId = matchedParagraphId ?? para.id;
            matchedItemId = matchedItemId ?? it.id;
          }
        }
      }

      if (matchedInArt && !seenArticles.has(art.id)) {
        seenArticles.add(art.id);
        def.occurrences.push({
          articleId: art.id,
          articleLabel: artShortLabel,
          caption: art.caption,
          paragraphId: matchedParagraphId,
          itemId: matchedItemId,
          isDefinitionSite: def.definedArticleId === art.id,
        });
      }
    }
  }

  return defs;
}

export function isTermDefinedAtLocation(
  def: ResolvedTermDefinition,
  articleId: string,
  paragraphId: string,
  itemId?: string
): boolean {
  if (def.definedArticleId !== articleId) return false;
  if (def.definedItemId) {
    return itemId === def.definedItemId;
  }
  if (def.definedParagraphId) {
    return !itemId && paragraphId === def.definedParagraphId;
  }
  return true;
}

export function segmentTextByTerms(
  text: string,
  defs: ResolvedTermDefinition[],
  context?: { articleId: string; paragraphId: string; itemId?: string }
): TextTermSegment[] {
  if (!text || defs.length === 0) {
    return text ? [{ text }] : [];
  }

  // 長い語を優先して非重複マッチするトークン一覧を構築
  const tokenMap = new Map<string, ResolvedTermDefinition>();
  for (const def of defs) {
    const candidates = [def.name, ...def.aliases].filter((t) => t.length >= 2);
    for (const tok of candidates) {
      if (!tokenMap.has(tok)) {
        tokenMap.set(tok, def);
      }
    }
  }

  const sortedTokens = Array.from(tokenMap.keys()).sort((a, b) => b.length - a.length);
  if (sortedTokens.length === 0) {
    return [{ text }];
  }

  const pattern = new RegExp(sortedTokens.map(escapeRegExp).join('|'), 'g');
  const segments: TextTermSegment[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const matched = match[0];
    const start = match.index;
    const end = start + matched.length;

    // 英数字トークンが他の英単語の一部になっていないか検査
    if (isAsciiToken(matched)) {
      const before = start > 0 ? text[start - 1] : undefined;
      const after = end < text.length ? text[end] : undefined;
      if (isAsciiWordChar(before) || isAsciiWordChar(after)) {
        continue;
      }
    }

    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start) });
    }

    const def = tokenMap.get(matched)!;
    const isDefSite = context
      ? isTermDefinedAtLocation(def, context.articleId, context.paragraphId, context.itemId)
      : false;

    segments.push({
      text: matched,
      def,
      matchedToken: matched,
      isDefinitionSite: isDefSite,
    });

    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }

  return segments.length > 0 ? segments : [{ text }];
}
