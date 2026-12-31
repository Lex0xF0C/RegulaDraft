import { auditStructure } from './structureProfile';
import type {
  ArticleNode,
  ArticleSemanticRole,
  AuditCheckItem,
  ComputedNumberInfo,
  InternalReferenceLink,
  LegalDocument,
  ProvisionNode,
  SemanticTermNode,
} from '../types/legal';
import { computeDocumentNumbers, flattenArticles } from './numbering';

export function normalizeSemanticRole(role?: string): ArticleSemanticRole {
  if (role === 'definition' || role === 'delegation' || role === 'penalty') {
    return role;
  }
  return 'general';
}

// 漢数字・算用数字の条番号表記を "15" や "15_2" に正規化
function normalizeArticleNumberToCode(rawRef: string): string {
  // 第十五条の二 -> 15_2, 第15条 -> 15
  const clean = rawRef.replace(/^第/, '').replace(/条.*$/, '');
  const parts = clean.split('の');

  const parsePart = (p: string): number => {
    if (/^\d+$/.test(p)) return parseInt(p, 10);
    // 簡易漢数字パーサ (1〜999)
    const kanjiMap: Record<string, number> = {
      〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
    };
    let total = 0;
    let current = 0;
    for (const char of p) {
      if (char === '百') {
        total += (current || 1) * 100;
        current = 0;
      } else if (char === '十') {
        total += (current || 1) * 10;
        current = 0;
      } else if (kanjiMap[char] !== undefined) {
        current = kanjiMap[char];
      }
    }
    total += current;
    return total || 1;
  };

  const nums = parts.map(parsePart);
  return nums.join('_');
}

export function analyzeInternalReferences(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): InternalReferenceLink[] {
  const articles = flattenArticles(doc.provisions);
  const links: InternalReferenceLink[] = [];

  // 逆引き用マップ: numericCode ("15" や "15_2") -> { id, label, isDeleted }
  const codeToArticle = new Map<string, { id: string; label: string; isDeleted: boolean }>();
  for (const art of articles) {
    const info = numbers.get(art.id);
    if (info) {
      codeToArticle.set(info.numericCode, {
        id: art.id,
        label: info.shortLabel,
        isDeleted: Boolean(art.isDeleted),
      });
      // 算用数字ベースでも引けるように
      codeToArticle.set(String(info.baseNum), {
        id: art.id,
        label: info.shortLabel,
        isDeleted: Boolean(art.isDeleted),
      });
    }
  }

  // 条文内のテキストから「第○条（の○）」を網羅検出し、直前に「〇〇法」や「〇〇令」がある外部法令引用を除外
  const refRegex = /(?:([一-龠ぁ-んァ-ヶa-zA-Z0-9]+法|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+令|[一-龠ぁ-んァ-ヶa-zA-Z0-9]+規則))?(第[一二三四五六七八九十百千0-9]+条(?:の[一二三四五六七八九十0-9]+)?)/g;

  const processText = (srcArt: ArticleNode, srcLabel: string, text: string) => {
    let match: RegExpExecArray | null;
    refRegex.lastIndex = 0;
    while ((match = refRegex.exec(text)) !== null) {
      const externalLawPrefix = match[1];
      const matchedArticle = match[2];

      // 外部法令（労働基準法第89条等）への言及は社内規程の内部参照エラーとしない
      if (externalLawPrefix && externalLawPrefix !== '本規則' && externalLawPrefix !== '本規程' && externalLawPrefix !== 'この規則' && externalLawPrefix !== 'この規程') {
        continue;
      }

      const code = normalizeArticleNumberToCode(matchedArticle);
      const target = codeToArticle.get(code);
      links.push({
        sourceArticleId: srcArt.id,
        sourceLabel: srcLabel,
        sourceText: text,
        targetNumText: matchedArticle,
        targetNumericCode: code,
        targetArticleId: target?.id,
        isResolved: Boolean(target),
        isDeletedTarget: target ? target.isDeleted : false,
      });
    }
  };

  for (const art of articles) {
    if (art.isDeleted) continue;
    const srcInfo = numbers.get(art.id);
    const srcLabel = srcInfo?.shortLabel ?? '条';

    art.paragraphs.forEach((p) => {
      processText(art, srcLabel, p.content);

      // 号の本文からも検出
      const walkItems = (items: typeof p.items) => {
        items.forEach((item) => {
          processText(art, srcLabel, item.content);
          if (item.children.length > 0) walkItems(item.children);
        });
      };
      walkItems(p.items);
    });
  }

  // 3. 手動登録された引用リンク（CustomCitationLink）を合流
  if (doc.citations && doc.citations.length > 0) {
    for (const citation of doc.citations) {
      const srcArt = articles.find((a) => a.id === citation.sourceArticleId);
      const srcInfo = srcArt ? numbers.get(srcArt.id) : undefined;
      const srcLabel = srcInfo?.shortLabel ?? '条';

      if (citation.targetType === 'internal') {
        const targetArt = articles.find((a) => a.id === citation.targetArticleId);
        const targetInfo = targetArt ? numbers.get(targetArt.id) : undefined;
        links.push({
          sourceArticleId: citation.sourceArticleId,
          sourceLabel: srcLabel,
          sourceText: citation.phrase,
          targetNumText: citation.phrase,
          targetNumericCode: targetInfo?.numericCode ?? 'custom',
          targetArticleId: targetArt?.id,
          isResolved: Boolean(targetArt),
          isDeletedTarget: targetArt ? targetArt.isDeleted : false,
          isManual: true,
          customCitation: citation,
        });
      } else {
        // 外部法令・他社内規程への引用
        links.push({
          sourceArticleId: citation.sourceArticleId,
          sourceLabel: srcLabel,
          sourceText: citation.phrase,
          targetNumText: `${citation.targetDocTitle || '外部規程'}${citation.targetArticleRef ? ` ${citation.targetArticleRef}` : ''}`,
          targetNumericCode: 'external',
          targetArticleId: undefined,
          isResolved: true, // 外部引用として管理
          isDeletedTarget: false,
          isManual: true,
          customCitation: citation,
        });
      }
    }
  }

  return links;
}

export function runDocumentAudit(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): AuditCheckItem[] {
  const issues: AuditCheckItem[] = [];
  issues.push(...auditStructure(doc));
  const articles = flattenArticles(doc.provisions);

  // 1. 相互参照リンク切れ・削除条文参照の検査 (XML構造化の最大の恩恵)
  const links = analyzeInternalReferences(doc, numbers);
  for (const link of links) {
    if (!link.isResolved) {
      issues.push({
        id: `audit_dead_${link.sourceArticleId}_${link.targetNumericCode}`,
        category: 'dead_link',
        severity: 'error',
        title: `リンク切れ参照: ${link.targetNumText}`,
        description: `${link.sourceLabel} 内で参照されている「${link.targetNumText}」は規程内に実在しません。条番号の変更漏れ、または未作成の可能性があります。`,
        targetArticleId: link.sourceArticleId,
        targetLabel: link.sourceLabel,
        suggestion: '参照条文の番号を現行の条番号に修正するか、対象条項を作成してください。',
      });
    } else if (link.isDeletedTarget) {
      issues.push({
        id: `audit_delref_${link.sourceArticleId}_${link.targetNumericCode}`,
        category: 'dead_link',
        severity: 'warning',
        title: `削除条文の参照: ${link.targetNumText}`,
        description: `${link.sourceLabel} 内で「削除」扱いとされている「${link.targetNumText}」を参照しています。`,
        targetArticleId: link.sourceArticleId,
        targetLabel: link.sourceLabel,
        suggestion: '削除された条文に代わる新条文または実体規定への参照に差し替えてください。',
      });
    }
  }

  // 2. 本文未入力・空条文の検査
  for (const art of articles) {
    const info = numbers.get(art.id);
    const label = info?.shortLabel ?? '条';
    if (!art.isDeleted) {
      const hasContent = art.paragraphs.some(
        (p) => p.content.trim() || p.items.some((it) => it.content.trim())
      );
      if (!hasContent) {
        issues.push({
          id: `audit_empty_${art.id}`,
          category: 'empty_body',
          severity: 'warning',
          title: `条文本文の未記入: ${label}`,
          description: `${label}（${art.caption || '無題'}）の内容が空です。`,
          targetArticleId: art.id,
          targetLabel: label,
          suggestion: '条文本文を入力するか、不要な場合は削除してください。',
        });
      }
    }
  }

  // 3. 就業規則・労務コンプライアンス（法定記載事項）の機械的チェック
  if (doc.meta.kind === 'regulation' && /就業規則/.test(doc.meta.title)) {
    const fullText = articles.map((a) => a.paragraphs.map((p) => p.content).join('')).join('');
    const mandatoryChecks: { key: string; name: string; pattern: RegExp }[] = [
      { key: 'hours', name: '始業・終業時刻および休憩時間', pattern: /始業|終業|所定労働時間|休憩時間/ },
      { key: 'holiday', name: '休日および休暇', pattern: /休日|年次有給休暇/ },
      { key: 'wage', name: '賃金の決定・計算及び支払方法', pattern: /賃金|基本給|手当|締切|支払日/ },
      { key: 'retirement', name: '退職および解雇の事由', pattern: /退職|解雇|定年/ },
      { key: 'discipline', name: '制裁・懲戒の事由及び種類', pattern: /懲戒|けん責|減給|出勤停止|懲戒解雇/ },
    ];

    for (const chk of mandatoryChecks) {
      if (!chk.pattern.test(fullText)) {
        issues.push({
          id: `audit_labor_${chk.key}`,
          category: 'compliance_labor',
          severity: 'info',
          title: `就業規則の法定記載事項確認: ${chk.name}`,
          description: `労働基準法第89条の絶対的必要記載事項である「${chk.name}」に関連する条文キーワードが検出されませんでした。`,
          suggestion: '就業規則内に該当条項が含まれているか確認し、章や条文を追加してください。',
        });
      }
    }
  }

  // 4. 機能連動ロール（定義条項・委任条項・罰則制裁条項）の整合性監査
  const definedTerms = extractDefinedTerms(doc, numbers);
  for (const art of articles) {
    if (art.isDeleted) continue;
    const role = normalizeSemanticRole(art.semanticRole);
    if (role === 'general') continue;

    const info = numbers.get(art.id);
    const label = info?.shortLabel ?? '条';
    const artFullText = art.paragraphs
      .map((p) => p.content + ' ' + p.items.map((it) => it.content).join(' '))
      .join(' ');

    if (role === 'definition') {
      const hasEntity = (doc.entities || []).some((e) => e.definedArticleId === art.id);
      const hasExtracted = definedTerms.some((t) => t.definedInArticleId === art.id);
      if (!hasEntity && !hasExtracted) {
        issues.push({
          id: `audit_role_def_${art.id}`,
          category: 'semantic_role',
          severity: 'warning',
          title: `定義条項の定義語未登録: ${label}`,
          description: `${label}（${art.caption || '無題'}）は「定義条項」に設定されていますが、「役職・用語定義」台帳または定義文（「〇〇とは、〜をいう」／号の定義列挙）が検出されませんでした。`,
          targetArticleId: art.id,
          targetLabel: label,
          suggestion: '「+ 役職・用語定義」から用語を登録するか、定義条項の指定を解除してください。',
        });
      }
    } else if (role === 'delegation') {
      const hasDelegationLink = (doc.citations || []).some(
        (c) =>
          c.sourceArticleId === art.id &&
          (Boolean(c.targetDocId) || Boolean(c.targetDocTitle) || c.targetType !== 'internal')
      );
      if (!hasDelegationLink) {
        issues.push({
          id: `audit_role_del_${art.id}`,
          category: 'semantic_role',
          severity: 'warning',
          title: `委任条項の委任先リンク未設定: ${label}`,
          description: `${label}（${art.caption || '無題'}）は「委任条項」に設定されていますが、委任先規程への引用リンクが登録されていません。`,
          targetArticleId: art.id,
          targetLabel: label,
          suggestion: '「引用リンク」から委任先の下位規程・要領を紐付けると、規程体系マップで連動追跡できます。',
        });
      }
    } else if (role === 'penalty') {
      const hasSanctionContent =
        /懲戒|制裁|罰則|過料|罰金|懲役|拘禁刑|科料|戒告|けん責|減給|出勤停止|懲戒解雇|解雇|賠償|解除|利用停止|是正/.test(
          artFullText
        );
      if (!hasSanctionContent) {
        issues.push({
          id: `audit_role_pen_clarity_${art.id}`,
          category: 'semantic_role',
          severity: 'warning',
          title: `制裁・罰則条項の措置内容不明確: ${label}`,
          description: `${label}（${art.caption || '無題'}）は「罰則・制裁条項」に設定されていますが、具体的な処置・処分（懲戒処分、損害賠償、利用停止、法定刑等）の文言が確認できません。`,
          targetArticleId: art.id,
          targetLabel: label,
          suggestion: '不利益処分・罰則の予測可能性を担保するため、具体的な措置内容と対象行為を明記してください。',
        });
      } else if (
        /懲戒/.test(artFullText) &&
        !/就業規則/.test(doc.meta.title) &&
        !/就業規則/.test(artFullText) &&
        !(doc.citations || []).some((c) => c.sourceArticleId === art.id && /就業規則/.test(c.targetDocTitle || ''))
      ) {
        issues.push({
          id: `audit_role_pen_basis_${art.id}`,
          category: 'semantic_role',
          severity: 'info',
          title: `懲戒根拠規程（就業規則）の明示確認: ${label}`,
          description: `${label}（${art.caption || '無題'}）で「懲戒」に言及していますが、根拠となる「就業規則」への参照・引用リンクが明示されていません。`,
          targetArticleId: art.id,
          targetLabel: label,
          suggestion: '本文中で「就業規則に定めるところにより」と明記し、就業規則への引用リンクを紐付けることを推奨します。',
        });
      }
    }
  }

  return issues;
}

export function extractDefinedTerms(
  doc: LegalDocument,
  numbers: Map<string, ComputedNumberInfo>
): SemanticTermNode[] {
  const articles = flattenArticles(doc.provisions);
  const termMap = new Map<string, { definedInId?: string; definedInLabel?: string; count: number; labels: Set<string> }>();

  // 1. 定義条項からの抽出 (「〇〇とは、〜をいう。」「〇〇：〜」、定義条項指定時は「用語　〜をいう。」も抽出)
  for (const art of articles) {
    const info = numbers.get(art.id);
    const label = info?.shortLabel ?? '条';
    const isMarkedDefinition = normalizeSemanticRole(art.semanticRole) === 'definition';

    for (const para of art.paragraphs) {
      // 号の定義パターン
      for (const item of para.items) {
        const defMatch = isMarkedDefinition
          ? item.content.match(/^([^「」：:、　\s]{2,24})(?:とは|とは、|：|:|　)(.*)$/)
          : item.content.match(/^([^「」：:、]{2,20})(?:とは|とは、|：|:)(.*)$/);
        if (defMatch) {
          const term = defMatch[1].trim();
          if (!termMap.has(term)) {
            termMap.set(term, { definedInId: art.id, definedInLabel: label, count: 0, labels: new Set() });
          }
        }
      }
      // 本文の定義パターン
      const defMatch = para.content.match(/「([^」]{2,20})」とは、(.*?)をいう/g);
      if (defMatch) {
        defMatch.forEach((m) => {
          const t = m.replace(/^「/, '').replace(/」.*$/, '').trim();
          if (!termMap.has(t)) {
            termMap.set(t, { definedInId: art.id, definedInLabel: label, count: 0, labels: new Set() });
          }
        });
      }
    }
  }

  // 2. 全文における出現回数と使用条文の集計
  for (const art of articles) {
    const info = numbers.get(art.id);
    const label = info?.shortLabel ?? '条';
    const text = art.paragraphs.map((p) => p.content + p.items.map((it) => it.content).join('')).join('');

    for (const [term, data] of termMap.entries()) {
      if (text.includes(term)) {
        data.count += 1;
        data.labels.add(label);
      }
    }
  }

  return Array.from(termMap.entries()).map(([term, d]) => ({
    term,
    definedInArticleId: d.definedInId,
    definedInLabel: d.definedInLabel,
    usageCount: d.count,
    usedInArticleLabels: Array.from(d.labels),
  }));
}
