import type {
  ArticleNode,
  ComputedNumberInfo,
  ItemNode,
  LegalDocument,
  ParagraphNode,
  ProvisionNode,
} from '../types/legal';

export type ClbCategory =
  | 'item_punctuation'
  | 'word_tsuku'
  | 'conjunction_and'
  | 'conjunction_or'
  | 'time_condition'
  | 'okurigana_standard'
  | 'suppl_order';

export interface ClbAdvisoryItem {
  id: string;
  ruleCode: string;
  category: ClbCategory;
  categoryLabel: string;
  severity: 'warning' | 'suggestion' | 'info';
  title: string;
  articleId?: string;
  articleLabel: string;
  targetType: 'article' | 'paragraph' | 'item' | 'suppl';
  targetId: string;
  originalText: string;
  suggestedText: string;
  clbCitation: string;
  explanation: string;
  canQuickFix: boolean;
}

/**
 * 提要で定められている「附」を許容する極めて限定的な6語
 */
const ALLOWED_FUKU_WORDS = [
  '附則',
  '附属',
  '附帯',
  '附置',
  '寄附',
  '附箋',
  '附図',
  '附表',
];

/**
 * 企業規程で誤用されやすい「附」から「付」への修正辞書
 */
const FUKU_REPLACEMENTS: { pattern: RegExp; correct: string; label: string }[] = [
  { pattern: /添附/g, correct: '添付', label: '「添附」→「添付」' },
  { pattern: /交附/g, correct: '交付', label: '「交附」→「交付」' },
  { pattern: /附記/g, correct: '付記', label: '「附記」→「付記」' },
  { pattern: /附与/g, correct: '付与', label: '「附与」→「付与」' },
  { pattern: /附設/g, correct: '付設', label: '「附設」→「付設」' },
  { pattern: /附随/g, correct: '付随', label: '「附随」→「付随」' },
  { pattern: /条件を附/g, correct: '条件を付', label: '「条件を附」→「条件を付」' },
  { pattern: /見出しを附/g, correct: '見出しを付', label: '「見出しを附」→「見出しを付」' },
  { pattern: /理由を附/g, correct: '理由を付', label: '「理由を附」→「理由を付」' },
  { pattern: /番号を附/g, correct: '番号を付', label: '「番号を附」→「番号を付」' },
];

/**
 * 送り仮名通則6・通則7に基づく、法制執務・公用文で慣用固定されている名詞
 */
const OKURIGANA_RULES: { pattern: RegExp; correct: string; wrong: string }[] = [
  { pattern: /振込み/g, correct: '振込', wrong: '振込み' },
  { pattern: /雇入れ/g, correct: '雇入', wrong: '雇入れ' },
  { pattern: /据置き/g, correct: '据置', wrong: '据置き' },
  { pattern: /打合わせ/g, correct: '打合せ', wrong: '打合わせ' },
  { pattern: /割増し/g, correct: '割増', wrong: '割増し' },
  { pattern: /差引き/g, correct: '差引', wrong: '差引き' },
  { pattern: /買上げ/g, correct: '買上', wrong: '買上げ' },
  { pattern: /積立て/g, correct: '積立', wrong: '積立て' },
  { pattern: /引渡し/g, correct: '引渡', wrong: '引渡し' },
  { pattern: /明渡し/g, correct: '明渡', wrong: '明渡し' },
  { pattern: /言渡し/g, correct: '言渡', wrong: '言渡し' },
  { pattern: /申立て/g, correct: '申立', wrong: '申立て' },
  { pattern: /取扱い/g, correct: '取扱', wrong: '取扱い' },
  { pattern: /貸出し/g, correct: '貸出', wrong: '貸出し' },
  { pattern: /呼出し/g, correct: '呼出', wrong: '呼出し' },
  { pattern: /差押え/g, correct: '差押', wrong: '差押え' },
];

/**
 * 「時」と「とき」の判定
 * 条件・仮定（if）は平仮名「とき」、時刻・時点は漢字「時」
 */
const TIME_CONDITION_RULES: { pattern: RegExp; correct: string; label: string }[] = [
  { pattern: /した時は/g, correct: 'したときは', label: '「した時は」→「したときは」' },
  { pattern: /する時は/g, correct: 'するときは', label: '「する時は」→「するときは」' },
  { pattern: /できない時は/g, correct: 'できないときは', label: '「できない時は」→「できないときは」' },
  { pattern: /ない時は/g, correct: 'ないときは', label: '「ない時は」→「ないときは」' },
  { pattern: /ある時は/g, correct: 'あるときは', label: '「ある時は」→「あるときは」' },
  { pattern: /生じた時は/g, correct: '生じたときは', label: '「生じた時は」→「生じたときは」' },
  { pattern: /受けた時は/g, correct: '受けたときは', label: '「受けた時は」→「受けたときは」' },
  { pattern: /認めた時は/g, correct: '認めたときは', label: '「認めた時は」→「認めたときは」' },
];

/**
 * 号末尾の句点判定
 */
function analyzeItemPunctuation(
  item: ItemNode,
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem | null {
  const text = (item.content || '').trim();
  if (!text) return null;

  // 句点で終わっている場合
  if (text.endsWith('。')) {
    const withoutPeriod = text.slice(0, -1).trim();

    // 例外: 「こと。」「とき。」で終わる場合は正当
    if (withoutPeriod.endsWith('こと') || withoutPeriod.endsWith('とき')) {
      return null;
    }

    // 内部に文が複数あり（途中に「。」がある）、かつ後段がある場合も例外的に許容されるが、
    // 単文で名詞止めなのに「。」を付しているケースを検出
    const periodCount = (text.match(/。/g) || []).length;
    if (periodCount === 1) {
      return {
        id: `clb_punct_${item.id}`,
        ruleCode: 'CLB-PUNCT-01',
        category: 'item_punctuation',
        categoryLabel: '号末尾句点',
        severity: 'warning',
        title: '号末尾の不要な句点（体言止め）',
        articleId,
        articleLabel,
        targetType: 'item',
        targetId: item.id,
        originalText: text,
        suggestedText: withoutPeriod,
        clbCitation: '条文作成ルール「号の末尾の句点」',
        explanation:
          '号は名詞（体言）止めが原則であり、末尾に句点「。」を付しません（「…すること。」または「…するとき。」で結ぶ場合や、号内に2文以上ある場合を除く）。',
        canQuickFix: true,
      };
    }
  } else {
    // 句点で終わっていない場合で、「こと」「とき」で終わっている場合は句点が必要
    if (text.endsWith('こと') || text.endsWith('とき')) {
      return {
        id: `clb_punct_need_${item.id}`,
        ruleCode: 'CLB-PUNCT-02',
        category: 'item_punctuation',
        categoryLabel: '号末尾句点',
        severity: 'warning',
        title: '用言止め号の句点欠落',
        articleId,
        articleLabel,
        targetType: 'item',
        targetId: item.id,
        originalText: text,
        suggestedText: `${text}。`,
        clbCitation: '条文作成ルール「号の末尾の句点」',
        explanation:
          '号の末尾が「…すること」「…するとき」などの文的表現で結ばれている場合は、文末として句点「。」を付けるのが標準ルールです。',
        canQuickFix: true,
      };
    }
  }

  return null;
}

/**
 * 「附する」と「付する」の用字判定
 */
function analyzeFukuWords(
  text: string,
  targetId: string,
  targetType: 'article' | 'paragraph' | 'item',
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];

  for (const rule of FUKU_REPLACEMENTS) {
    if (rule.pattern.test(text)) {
      const fixed = text.replace(rule.pattern, rule.correct);
      items.push({
        id: `clb_fuku_${targetId}_${rule.correct}`,
        ruleCode: 'CLB-WORD-FUKU',
        category: 'word_tsuku',
        categoryLabel: '用字（付・附）',
        severity: 'warning',
        title: `用字の誤用: ${rule.label}`,
        articleId,
        articleLabel,
        targetType,
        targetId,
        originalText: text,
        suggestedText: fixed,
        clbCitation: '条文作成ルール「用字・用語（付すると附する）」',
        explanation:
          '規程・公用文で「附」を用いるのは「附則」「附属」「附帯」「附置」「寄附」「附箋」の限定語に限られます。添付、交付、付記、見出しや条件を付する場合はすべて「付」を使用します。',
        canQuickFix: true,
      });
    }
  }

  return items;
}

/**
 * 送り仮名通則チェック
 */
function analyzeOkurigana(
  text: string,
  targetId: string,
  targetType: 'article' | 'paragraph' | 'item',
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];

  for (const rule of OKURIGANA_RULES) {
    if (rule.pattern.test(text)) {
      const fixed = text.replace(rule.pattern, rule.correct);
      items.push({
        id: `clb_okuri_${targetId}_${rule.correct}`,
        ruleCode: 'CLB-OKURI-STD',
        category: 'okurigana_standard',
        categoryLabel: '送り仮名通則',
        severity: 'suggestion',
        title: `送り仮名の揺れ: 「${rule.wrong}」→「${rule.correct}」`,
        articleId,
        articleLabel,
        targetType,
        targetId,
        originalText: text,
        suggestedText: fixed,
        clbCitation: '条文作成ルール「送り仮名の統一」',
        explanation:
          `名詞化された定着語（${rule.correct}、打合せ、雇入、据置等）は、規程・公用文の標準ルールに基づき送り仮名を省いた表記に統一することが推奨されます。`,
        canQuickFix: true,
      });
    }
  }

  return items;
}

/**
 * 「時」と「とき」の条件・時点判定
 */
function analyzeTimeCondition(
  text: string,
  targetId: string,
  targetType: 'article' | 'paragraph' | 'item',
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];

  for (const rule of TIME_CONDITION_RULES) {
    if (rule.pattern.test(text)) {
      const fixed = text.replace(rule.pattern, rule.correct);
      items.push({
        id: `clb_time_${targetId}_${rule.correct}`,
        ruleCode: 'CLB-TIME-COND',
        category: 'time_condition',
        categoryLabel: '条件仮定（とき・時）',
        severity: 'warning',
        title: `仮定条件表現: ${rule.label}`,
        articleId,
        articleLabel,
        targetType,
        targetId,
        originalText: text,
        suggestedText: fixed,
        clbCitation: '条文作成ルール「用字・用語（時ととき）」',
        explanation:
          '仮定・条件（if）を表す場合は平仮名の「とき」を用います。漢字の「時」は、特定の時刻・時点・瞬間（time/moment）を表す場合に限って用います。',
        canQuickFix: true,
      });
    }
  }

  return items;
}

/**
 * 「及び」と「並びに」の階層チェック
 */
function analyzeAndConjunctions(
  text: string,
  targetId: string,
  targetType: 'article' | 'paragraph' | 'item',
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];

  // 単純な2項接続で「並びに」を使っている疑い（「A並びにB」で他に「及び」がない文）
  const narabiniMatch = text.match(/([^\s、。]{2,})並びに([^\s、。]{2,})/);
  if (narabiniMatch && !text.includes('及び')) {
    const fixed = text.replace(/並びに/g, '及び');
    items.push({
      id: `clb_and_single_${targetId}`,
      ruleCode: 'CLB-CONJ-AND-01',
      category: 'conjunction_and',
      categoryLabel: '接続詞階層（及び・並びに）',
      severity: 'suggestion',
      title: '「並びに」の単独使用（階層逆転の可能性）',
      articleId,
      articleLabel,
      targetType,
      targetId,
      originalText: text,
      suggestedText: fixed,
      clbCitation: '条文作成ルール「接続詞（及びと並びに）」',
      explanation:
        '併合的接続詞において、「及び」は小さな接続、「並びに」は一段階大きな接続に用います。「及び」を使わずに単独で「並びに」を用いるのは原則として誤用であり、「及び」とすることが推奨されます。',
      canQuickFix: true,
    });
  }

  // 「並びに」の後に「及び」がある逆転パターン（例: A並びにB及びC）
  const invertedPattern = /並びに[^。]+?及び/;
  if (invertedPattern.test(text)) {
    items.push({
      id: `clb_and_invert_${targetId}`,
      ruleCode: 'CLB-CONJ-AND-02',
      category: 'conjunction_and',
      categoryLabel: '接続詞階層（及び・並びに）',
      severity: 'info',
      title: '「並びに」と「及び」の階層関係確認',
      articleId,
      articleLabel,
      targetType,
      targetId,
      originalText: text,
      suggestedText: text,
      clbCitation: '条文作成ルール「接続詞（及びと並びに）」',
      explanation:
        '「及び」が最小の接続単位、「並びに」がその外側の上位接続単位です。「並びに」の内部に「及び」を配置する構造が正しく維持されているか、修飾関係を確認してください。',
      canQuickFix: false,
    });
  }

  return items;
}

/**
 * 「又は」と「若しくは」の階層チェック
 */
function analyzeOrConjunctions(
  text: string,
  targetId: string,
  targetType: 'article' | 'paragraph' | 'item',
  articleId: string,
  articleLabel: string
): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];

  // 単独で「若しくは」を使っており「又は」がない場合
  if (text.includes('若しくは') && !text.includes('又は')) {
    const fixed = text.replace(/若しくは/g, '又は');
    items.push({
      id: `clb_or_single_${targetId}`,
      ruleCode: 'CLB-CONJ-OR-01',
      category: 'conjunction_or',
      categoryLabel: '接続詞階層（又は・若しくは）',
      severity: 'warning',
      title: '「若しくは」の単独使用（大段階「又は」の欠落）',
      articleId,
      articleLabel,
      targetType,
      targetId,
      originalText: text,
      suggestedText: fixed,
      clbCitation: '条文作成ルール「接続詞（又はと若しくは）」',
      explanation:
        '選択的接続詞において、最も大きな選択の結びには「又は」を用い、その下位の小さな選択に「若しくは」を用います。「又は」を用いずに「若しくは」を単独で使うことはできません。',
      canQuickFix: true,
    });
  }

  return items;
}

/**
 * 附則の標準配列順序チェック
 */
function analyzeSupplOrder(doc: LegalDocument): ClbAdvisoryItem[] {
  const items: ClbAdvisoryItem[] = [];
  if (!doc.supplProvisions || doc.supplProvisions.length === 0) return items;

  for (const suppl of doc.supplProvisions) {
    const firstArticle = suppl.articles[0];
    const firstPara = suppl.paragraphs[0];

    const targetText = firstArticle
      ? firstArticle.caption || firstArticle.paragraphs[0]?.content || ''
      : firstPara?.content || '';

    // 附則の最初は原則として施行期日
    if (targetText && !targetText.includes('施行') && !targetText.includes('適用')) {
      items.push({
        id: `clb_suppl_order_${suppl.id}`,
        ruleCode: 'CLB-SUPPL-ORDER',
        category: 'suppl_order',
        categoryLabel: '附則標準配列',
        severity: 'suggestion',
        title: '附則の冒頭条項（施行期日の配置推奨）',
        articleLabel: '附則',
        targetType: 'suppl',
        targetId: suppl.id,
        originalText: targetText.slice(0, 40),
        suggestedText: '（施行期日）この規程は、…から施行する。',
        clbCitation: '条文作成ルール「附則の規定順序」',
        explanation:
          '附則の標準的な記載順序は、①施行期日 → ②旧規程の廃止 → ③経過措置 → ④他規程の調整改正 → ⑤見直し・検討条項 です。附則の第1条（または第1項）には施行期日を置くことが推奨されます。',
        canQuickFix: false,
      });
    }
  }

  return items;
}

/**
 * Run full CLB drafting inspection on a legal document
 */
export function runClbAudit(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): ClbAdvisoryItem[] {
  const results: ClbAdvisoryItem[] = [];

  const inspectItem = (item: ItemNode, articleId: string, articleLabel: string) => {
    // 1. 号末尾の句点
    const punctIssue = analyzeItemPunctuation(item, articleId, articleLabel);
    if (punctIssue) results.push(punctIssue);

    // 2. 用字（付・附）
    results.push(...analyzeFukuWords(item.content, item.id, 'item', articleId, articleLabel));

    // 3. 送り仮名通則
    results.push(...analyzeOkurigana(item.content, item.id, 'item', articleId, articleLabel));

    // 4. 時ととき
    results.push(...analyzeTimeCondition(item.content, item.id, 'item', articleId, articleLabel));

    // 5. 接続詞
    results.push(...analyzeAndConjunctions(item.content, item.id, 'item', articleId, articleLabel));
    results.push(...analyzeOrConjunctions(item.content, item.id, 'item', articleId, articleLabel));

    // 再帰
    for (const child of item.children) {
      inspectItem(child, articleId, articleLabel);
    }
  };

  const inspectParagraph = (
    para: ParagraphNode,
    articleId: string,
    articleLabel: string
  ) => {
    if (para.content) {
      results.push(...analyzeFukuWords(para.content, para.id, 'paragraph', articleId, articleLabel));
      results.push(...analyzeOkurigana(para.content, para.id, 'paragraph', articleId, articleLabel));
      results.push(...analyzeTimeCondition(para.content, para.id, 'paragraph', articleId, articleLabel));
      results.push(...analyzeAndConjunctions(para.content, para.id, 'paragraph', articleId, articleLabel));
      results.push(...analyzeOrConjunctions(para.content, para.id, 'paragraph', articleId, articleLabel));
    }

    for (const it of para.items) {
      inspectItem(it, articleId, articleLabel);
    }
  };

  const inspectArticle = (art: ArticleNode) => {
    const info = numbers.get(art.id);
    const label = info?.displayLabel ?? '条';

    // Caption check
    if (art.caption) {
      results.push(...analyzeFukuWords(art.caption, art.id, 'article', art.id, label));
      results.push(...analyzeOkurigana(art.caption, art.id, 'article', art.id, label));
    }

    for (const para of art.paragraphs) {
      inspectParagraph(para, art.id, label);
    }
  };

  const inspectProvisions = (nodes: ProvisionNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'article') {
        inspectArticle(node);
      } else {
        inspectProvisions(node.children);
      }
    }
  };

  inspectProvisions(doc.provisions);

  // 附則の条文・項目の検査
  for (const suppl of doc.supplProvisions) {
    for (const art of suppl.articles) {
      inspectArticle(art);
    }
    for (const p of suppl.paragraphs) {
      inspectParagraph(p, suppl.id, suppl.title);
    }
  }

  // 附則全体の構成チェック
  results.push(...analyzeSupplOrder(doc));

  return results;
}

/**
 * Apply a CLB Quick-Fix to the active LegalDocument safely
 */
export function applyClbFixToDocument(
  doc: LegalDocument,
  advisory: ClbAdvisoryItem
): LegalDocument {
  if (!advisory.canQuickFix) return doc;

  const replaceInItem = (items: ItemNode[]): ItemNode[] => {
    return items.map((it) => {
      let content = it.content;
      if (it.id === advisory.targetId) {
        content = advisory.suggestedText;
      }
      return {
        ...it,
        content,
        children: replaceInItem(it.children),
      };
    });
  };

  const replaceInParagraph = (paragraphs: ParagraphNode[]): ParagraphNode[] => {
    return paragraphs.map((p) => {
      let content = p.content;
      if (p.id === advisory.targetId) {
        content = advisory.suggestedText;
      }
      return {
        ...p,
        content,
        items: replaceInItem(p.items),
      };
    });
  };

  const replaceInArticle = (art: ArticleNode): ArticleNode => {
    let caption = art.caption;
    if (art.id === advisory.targetId && advisory.targetType === 'article') {
      caption = advisory.suggestedText;
    }
    return {
      ...art,
      caption,
      paragraphs: replaceInParagraph(art.paragraphs),
    };
  };

  const replaceInProvisions = (nodes: ProvisionNode[]): ProvisionNode[] => {
    return nodes.map((node) => {
      if (node.kind === 'article') {
        return replaceInArticle(node);
      }
      return {
        ...node,
        children: replaceInProvisions(node.children),
      };
    });
  };

  const newProvisions = replaceInProvisions(doc.provisions);

  const newSuppl = doc.supplProvisions.map((suppl) => ({
    ...suppl,
    articles: suppl.articles.map(replaceInArticle),
    paragraphs: replaceInParagraph(suppl.paragraphs),
  }));

  return {
    ...doc,
    provisions: newProvisions,
    supplProvisions: newSuppl,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Batch apply all safe Quick Fixes (e.g. all item punctuations & okurigana fixes)
 */
export function batchApplyClbFixes(
  doc: LegalDocument,
  advisories: ClbAdvisoryItem[]
): LegalDocument {
  let currentDoc = doc;
  for (const adv of advisories) {
    if (adv.canQuickFix) {
      currentDoc = applyClbFixToDocument(currentDoc, adv);
    }
  }
  return currentDoc;
}
