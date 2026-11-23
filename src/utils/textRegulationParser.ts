import type {
  ArticleNode,
  ArticleSemanticRole,
  ContainerNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
  StyleConfig,
} from '../types/legal';
import { STYLE_PRESETS } from './numbering';
import { createBlankDocument } from '../data/seedDocuments';

export interface TextParseStats {
  chapterCount: number;
  sectionCount: number;
  articleCount: number;
  paragraphCount: number;
  itemCount: number;
  supplCount: number;
}

export interface TextParseResult {
  doc: LegalDocument;
  stats: TextParseStats;
}

export const SAMPLE_LEGACY_REGULATION_TEXT = `テレワーク及びリモートアクセス管理要領

当社が実施する在宅勤務その他のテレワークにおける情報資産の安全管理及び通信環境の統制基準を定めるため、情報セキュリティ管理規程第9条に基づき、本要領を定める。

第1章　総則

（目的）
第1条　この要領は、テレワークを実施する従業員が遵守すべき情報セキュリティ上の具体的基準を定め、社外環境における情報漏えい及び不正アクセスを防止することを目的とする。

（定義）
第2条　この要領において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。
(1) テレワーク　情報通信技術を活用し、事業所外において通常の勤務と同様の業務を行う勤務形態をいう。
(2) 会社支給端末　会社が業務用途に貸与し、EDR及び暗号化設定を施したノートPC及びスマートフォンをいう。

第2章　実施要件及び禁止事項

（実施申請及び承認）
第3条　テレワークを実施しようとする従業員は、事前に所属長の承認を得なければならない。
2　前項の承認を得た場合であっても、情報セキュリティ責任者は、重大な脅威を検知したときはテレワークを停止させることができる。

（利用環境における禁止事項）
第4条　従業員は、テレワークの実施に当たり、次の各号に掲げる行為をしてはならない。
(1) 私物端末を用いて社内業務システムへ接続すること。
(2) 暗号化されていない公衆無線LANへ接続して業務を行うこと。
(3) 家族その他の第三者にPC画面を閲覧させ、又は端末を操作させること。

（違反に対する措置）
第5条　従業員がこの要領に違反したときは、情報セキュリティ管理規程及び就業規則の定めるところにより懲戒処分に付する。

附則
この要領は、令和8年5月1日から施行する。`;

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function inferRole(caption: string, bodyText: string): ArticleSemanticRole | undefined {
  if (/定義|用語の意義/.test(caption)) return 'definition';
  if (/委任/.test(caption) || /別に定める.*規程|別に定める.*要領/.test(bodyText)) return 'delegation';
  if (/罰則|懲戒|制裁|違反に対する措置/.test(caption)) return 'penalty';
  return undefined;
}

export function parseRegulationTextToDocument(
  rawText: string,
  options: {
    title?: string;
    presetId?: StyleConfig['presetId'];
    regulationSystem?: string;
    documentCategory?: string;
    delegatedFromDocId?: string;
  } = {}
): TextParseResult {
  const presetId = options.presetId ?? 'corporate_standard';
  const baseDoc = createBlankDocument(presetId, options.title || '');
  if (options.regulationSystem?.trim()) {
    baseDoc.regulationSystem = options.regulationSystem.trim();
  }
  if (options.documentCategory?.trim()) {
    baseDoc.documentCategory = options.documentCategory.trim();
  }
  if (options.delegatedFromDocId) {
    baseDoc.delegatedFromDocId = options.delegatedFromDocId;
  }

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\u00a0/g, ' ').trimEnd());

  const stats: TextParseStats = {
    chapterCount: 0,
    sectionCount: 0,
    articleCount: 0,
    paragraphCount: 0,
    itemCount: 0,
    supplCount: 0,
  };

  let detectedTitle = options.title?.trim() || '';
  const preambleLines: string[] = [];
  const rootNodes: ProvisionNode[] = [];
  const supplParagraphs: ParagraphNode[] = [];

  let currentChapter: ContainerNode | null = null;
  let currentSection: ContainerNode | null = null;
  let currentArticle: ArticleNode | null = null;
  let currentParagraph: ParagraphNode | null = null;
  let pendingCaption = '';
  let inSuppl = false;
  let startedStructure = false;

  const pushArticle = (art: ArticleNode) => {
    stats.articleCount += 1;
    if (currentSection) {
      currentSection.children.push(art);
    } else if (currentChapter) {
      currentChapter.children.push(art);
    } else {
      rootNodes.push(art);
    }
  };

  const chapterRegex = /^第[一二三四五六七八九十百0-9０-９]+章[\s　]*(.*)$/;
  const sectionRegex = /^第[一二三四五六七八九十百0-9０-９]+節[\s　]*(.*)$/;
  const standaloneCaptionRegex = /^[（(]([^）)]{1,40})[）)]$/;
  const articleRegex =
    /^(?:第[一二三四五六七八九十百0-9０-９]+条(?:の[一二三四五六七八九十0-9０-９]+)?|[0-9０-９]+\.)[\s　]*(?:[（(]([^）)]{1,40})[）)][\s　]*)?(.*)$/;
  const supplRegex = /^附[\s　]*則(?:[（(].*[）)])?$/;
  const paragraphNumRegex =
    /^(?:[2-9１２３４５６７８９0-9]{1,2}[\s　]+|[②③④⑤⑥⑦⑧⑨⑩][\s　]*|第[2-9二三四五六七八九十0-9]+項[\s　]*)(.+)$/;
  const itemRegex =
    /^(?:[（(][0-9０-９一二三四五六七八九十]+[）)]|[0-9０-９]+\)|[ア-ンイロハ][\.、\s　]|[一二三四五六七八九十]+[\s　]+)[\s　]*(.+)$/;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    // 附則開始
    if (supplRegex.test(rawLine)) {
      inSuppl = true;
      startedStructure = true;
      currentArticle = null;
      currentParagraph = null;
      pendingCaption = '';
      stats.supplCount = 1;
      continue;
    }

    if (inSuppl) {
      const cleaned = rawLine.replace(/^[1-9１-９0-9]+\s+/, '');
      supplParagraphs.push({
        id: makeId('sp'),
        content: cleaned,
        items: [],
      });
      continue;
    }

    // 章
    const chMatch = rawLine.match(chapterRegex);
    if (chMatch) {
      startedStructure = true;
      currentArticle = null;
      currentParagraph = null;
      currentSection = null;
      pendingCaption = '';
      const chNode: ContainerNode = {
        kind: 'container',
        id: makeId('ch'),
        level: 'chapter',
        title: (chMatch[1] || '').trim() || '章',
        children: [],
      };
      rootNodes.push(chNode);
      currentChapter = chNode;
      stats.chapterCount += 1;
      continue;
    }

    // 節
    const secMatch = rawLine.match(sectionRegex);
    if (secMatch) {
      startedStructure = true;
      currentArticle = null;
      currentParagraph = null;
      pendingCaption = '';
      const secNode: ContainerNode = {
        kind: 'container',
        id: makeId('sec'),
        level: 'section',
        title: (secMatch[1] || '').trim() || '節',
        children: [],
      };
      if (currentChapter) {
        currentChapter.children.push(secNode);
      } else {
        rootNodes.push(secNode);
      }
      currentSection = secNode;
      stats.sectionCount += 1;
      continue;
    }

    // 独立行の条見出し （目的）
    const capMatch = rawLine.match(standaloneCaptionRegex);
    if (capMatch) {
      startedStructure = true;
      pendingCaption = capMatch[1].trim();
      continue;
    }

    // 条の開始
    const artMatch = rawLine.match(articleRegex);
    if (artMatch && (rawLine.startsWith('第') || /^\d+\./.test(rawLine))) {
      startedStructure = true;
      const inlineCaption = (artMatch[1] || '').trim();
      const bodyStart = (artMatch[2] || '').trim();
      const caption = inlineCaption || pendingCaption;
      pendingCaption = '';

      const firstPara: ParagraphNode = {
        id: makeId('para'),
        content: bodyStart,
        items: [],
      };
      stats.paragraphCount += 1;

      const artNode: ArticleNode = {
        kind: 'article',
        id: makeId('art'),
        caption,
        semanticRole: inferRole(caption, bodyStart),
        paragraphs: [firstPara],
      };
      pushArticle(artNode);
      currentArticle = artNode;
      currentParagraph = firstPara;
      continue;
    }

    // 構造開始前（題名 or 前文）
    if (!startedStructure) {
      if (!detectedTitle && rawLine.length <= 45 && !rawLine.endsWith('。')) {
        detectedTitle = rawLine;
      } else {
        preambleLines.push(rawLine);
      }
      continue;
    }

    // 条文内部（項・号・本文追記）
    if (currentArticle) {
      const itMatch = rawLine.match(itemRegex);
      if (itMatch) {
        if (!currentParagraph) {
          currentParagraph = { id: makeId('para'), content: '', items: [] };
          currentArticle.paragraphs.push(currentParagraph);
          stats.paragraphCount += 1;
        }
        currentParagraph.items.push({
          id: makeId('item'),
          content: itMatch[1].trim(),
          children: [],
        });
        stats.itemCount += 1;
        continue;
      }

      const pMatch = rawLine.match(paragraphNumRegex);
      if (pMatch) {
        const nextPara: ParagraphNode = {
          id: makeId('para'),
          content: pMatch[1].trim(),
          items: [],
        };
        currentArticle.paragraphs.push(nextPara);
        currentParagraph = nextPara;
        stats.paragraphCount += 1;
        continue;
      }

      if (currentParagraph) {
        currentParagraph.content = currentParagraph.content
          ? `${currentParagraph.content}\n${rawLine}`
          : rawLine;
        const inferred = inferRole(currentArticle.caption, currentParagraph.content);
        if (inferred && !currentArticle.semanticRole) {
          currentArticle.semanticRole = inferred;
        }
      }
    }
  }

  // Fallback if no articles were parsed
  if (rootNodes.length === 0) {
    return {
      doc: {
        ...baseDoc,
        meta: {
          ...baseDoc.meta,
          title: detectedTitle || baseDoc.meta.title,
        },
        preamble: preambleLines.join('\n'),
      },
      stats,
    };
  }

  // Auto-detect dotted vs kanji/arabic style if user didn't force one
  const style = structuredClone(STYLE_PRESETS[presetId].config);

  return {
    doc: {
      ...baseDoc,
      meta: {
        ...baseDoc.meta,
        title: detectedTitle || '取込規程',
      },
      style,
      preamble: preambleLines.join('\n'),
      provisions: rootNodes,
      supplProvisions:
        supplParagraphs.length > 0
          ? [
              {
                id: makeId('suppl'),
                title: '附則',
                articles: [],
                paragraphs: supplParagraphs,
              },
            ]
          : baseDoc.supplProvisions,
    },
    stats,
  };
}
