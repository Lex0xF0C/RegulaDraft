import {
  DEFAULT_STRUCTURE_PROFILE_ID,
  STRUCTURE_PROFILES,
} from '../data/structureProfiles';
import type {
  AuditCheckItem,
  ContainerLevel,
  LegalDocument,
  ProvisionNode,
  StructureProfile,
  StructureRequiredSection,
} from '../types/legal';
import { CONTAINER_LEVEL_LABELS } from './numbering';

export function getStructureProfile(id?: string): StructureProfile {
  return (id && STRUCTURE_PROFILES[id]) || STRUCTURE_PROFILES[DEFAULT_STRUCTURE_PROFILE_ID];
}

/** 親区分(null=最上位)の直下に置ける区分。 */
export function allowedChildLevels(profile: StructureProfile, parent: ContainerLevel | null): ContainerLevel[] {
  return profile.allowedChildLevels[parent ?? 'root'] ?? [];
}

export function articleAllowedIn(profile: StructureProfile, parent: ContainerLevel | null): boolean {
  return profile.articleAllowedIn.includes(parent ?? 'root');
}

function matchesCaption(section: StructureRequiredSection, caption: string): boolean {
  return (section.captionPatterns ?? []).some((p) => {
    try {
      return new RegExp(p).test(caption);
    } catch {
      return false;
    }
  });
}

/** 条の見出しに対応する必須節(記入ガイド・標準文案の表示に使う)。 */
export function findSectionForCaption(profile: StructureProfile, caption: string): StructureRequiredSection | undefined {
  if (!caption) return undefined;
  return profile.requiredSections.find((s) => s.kind === 'article' && matchesCaption(s, caption));
}

/** プロファイルに照らした構造の検査。 */
export function auditStructure(doc: LegalDocument, profile: StructureProfile = getStructureProfile(doc.profileId)): AuditCheckItem[] {
  const items: AuditCheckItem[] = [];
  const label = (level: ContainerLevel) => CONTAINER_LEVEL_LABELS[level].ja;
  const captions: string[] = [];

  const walk = (nodes: ProvisionNode[], parent: ContainerLevel | null, depth: number) => {
    for (const node of nodes) {
      if (node.kind === 'article') {
        captions.push(node.caption);
        if (!articleAllowedIn(profile, parent)) {
          items.push({
            id: `struct_art_${node.id}`,
            category: 'structure',
            severity: 'warning',
            title: '条を置けない場所にあります',
            description: `「${profile.label}」では、${parent ? label(parent) : '最上位'}の直下に条を置けません。`,
            targetArticleId: node.id,
            targetLabel: node.caption,
          });
        }
        continue;
      }
      if (!allowedChildLevels(profile, parent).includes(node.level)) {
        items.push({
          id: `struct_lv_${node.id}`,
          category: 'structure',
          severity: 'warning',
          title: '区分の入れ子が規則に合いません',
          description: `「${profile.label}」では、${parent ? label(parent) : '最上位'}の直下に「${label(node.level)}」は置けません。`,
          targetArticleId: node.id,
          targetLabel: node.title,
          suggestion: `置けるのは: ${allowedChildLevels(profile, parent).map(label).join('・') || 'なし'}`,
        });
      }
      if (depth + 1 > profile.maxContainerDepth) {
        items.push({
          id: `struct_depth_${node.id}`,
          category: 'structure',
          severity: 'warning',
          title: '区分の階層が深すぎます',
          description: `「${profile.label}」の区分の最大階層は ${profile.maxContainerDepth} です。`,
          targetArticleId: node.id,
          targetLabel: node.title,
        });
      }
      walk(node.children, node.level, depth + 1);
    }
  };
  walk(doc.provisions, null, 0);

  for (const section of profile.requiredSections) {
    const ok =
      section.kind === 'suppl'
        ? doc.supplProvisions.length > 0
        : captions.some((c) => matchesCaption(section, c));
    if (!ok) {
      items.push({
        id: `struct_req_${section.id}`,
        category: 'structure',
        severity: section.severity,
        title: `必須節「${section.label}」が見当たりません`,
        description: `「${profile.label}」では「${section.label}」を置く規則です。`,
        suggestion: section.guidance,
      });
    }
  }
  return items;
}

/** 見出しが一致する条がまだ無い必須の条(附則は含まない) */
export function missingRequiredArticles(doc: LegalDocument, profile: StructureProfile = getStructureProfile(doc.profileId)): StructureRequiredSection[] {
  const captions: string[] = [];
  const walk = (nodes: ProvisionNode[]) => nodes.forEach((n) => (n.kind === 'article' ? captions.push(n.caption) : walk(n.children)));
  walk(doc.provisions);
  return profile.requiredSections.filter((s) => s.kind === 'article' && !captions.some((c) => matchesCaption(s, c)));
}

/** 区分 parentLevel(null=最上位)の直下に置ける、現在の区分の種類の候補(現在の種類は常に含める) */
export function levelChoices(profile: StructureProfile, parentLevel: ContainerLevel | null, current: ContainerLevel): ContainerLevel[] {
  const allowed = allowedChildLevels(profile, parentLevel);
  return allowed.includes(current) ? allowed : [current, ...allowed];
}
