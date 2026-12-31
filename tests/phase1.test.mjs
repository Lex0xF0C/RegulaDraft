import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Node.js 22 実行環境向けの軽量・純 JS XML DOM シム（単体テスト専用）
 * 外部ライブラリを増やさず xmlAkomaNtoso.ts / xmlAkomaNtosoImport.ts の
 * 基本的な名前空間・属性・テキストノード（空白/改行保持）・serializer を検証するために使用する。
 * 注意: ブラウザ標準の DOMParser / XMLSerializer の完全代替ではなく、実ブラウザ上の
 * DOM 挙動（実機確認）を置き換えるものではない。
 */
function decodeXmlEntities(str) {
  return str.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, ent) => {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x')) return String.fromCodePoint(Number.parseInt(ent.slice(2), 16));
    if (ent.startsWith('#')) return String.fromCodePoint(Number.parseInt(ent.slice(1), 10));
    return `&${ent};`;
  });
}

function escapeXmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXmlText(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

class ShimTextNode {
  constructor(nodeType, nodeValue) {
    this.nodeType = nodeType; // 3 = Text, 4 = CDATA_SECTION
    this.nodeValue = nodeValue;
  }
  get textContent() {
    return this.nodeValue;
  }
}

class ShimElement {
  constructor(tagName, attrList, nsMap) {
    this.nodeType = 1;
    this.tagName = tagName;
    const colonIdx = tagName.indexOf(':');
    this.prefix = colonIdx >= 0 ? tagName.slice(0, colonIdx) : null;
    this.localName = colonIdx >= 0 ? tagName.slice(colonIdx + 1) : tagName;
    this._nsMap = nsMap;
    this.namespaceURI = this.prefix ? (nsMap.get(this.prefix) ?? null) : (nsMap.get('') ?? null);
    this.attributes = attrList.map(({ name, value }) => ({ name, value }));
    this._attrMap = new Map(attrList.map(({ name, value }) => [name, value]));
    this.childNodes = [];
    this.children = [];
    this.parentElement = null;
  }

  getAttribute(name) {
    return this._attrMap.has(name) ? this._attrMap.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrMap.has(name);
  }

  appendChild(node) {
    this.childNodes.push(node);
    if (node.nodeType === 1) {
      node.parentElement = this;
      this.children.push(node);
    }
    return node;
  }

  get textContent() {
    let out = '';
    for (const ch of this.childNodes) {
      out += ch.textContent;
    }
    return out;
  }

  getElementsByTagName(name) {
    const res = [];
    const walk = (el) => {
      for (const ch of el.children) {
        if (name === '*' || ch.tagName === name) res.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return res;
  }

  querySelectorAll(selector) {
    if (selector === '[eId]') {
      const res = [];
      const walk = (el) => {
        if (el.hasAttribute('eId')) res.push(el);
        for (const ch of el.children) walk(ch);
      };
      walk(this);
      return res;
    }
    return [];
  }
}

class ShimDocument {
  constructor(documentElement, parseError) {
    this.documentElement = documentElement;
    this._parseError = parseError;
  }

  querySelector(selector) {
    if (selector === 'parsererror' && this._parseError) {
      return { textContent: this._parseError };
    }
    return null;
  }

  querySelectorAll(selector) {
    return this.documentElement ? this.documentElement.querySelectorAll(selector) : [];
  }

  getElementsByTagName(name) {
    if (!this.documentElement) return [];
    const all = this.documentElement.getElementsByTagName(name);
    if (name === '*' || this.documentElement.tagName === name) {
      return [this.documentElement, ...all];
    }
    return all;
  }
}

function parseAttributesFromTag(attrText) {
  const attrs = [];
  const attrRe = /([A-Za-z_:][A-Za-z0-9._:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = attrRe.exec(attrText)) !== null) {
    const name = match[1];
    const value = decodeXmlEntities(match[2] !== undefined ? match[2] : match[3]);
    attrs.push({ name, value });
  }
  return attrs;
}

class ShimDOMParser {
  parseFromString(xmlText, _mimeType) {
    const src = String(xmlText);
    const stack = [];
    let root = null;
    let pos = 0;

    while (pos < src.length) {
      const lt = src.indexOf('<', pos);
      if (lt === -1) {
        const trailing = src.slice(pos);
        if (trailing.trim()) {
          return new ShimDocument(null, 'Trailing non-whitespace outside root');
        }
        break;
      }

      if (lt > pos) {
        const textSlice = src.slice(pos, lt);
        if (stack.length > 0) {
          stack[stack.length - 1].appendChild(new ShimTextNode(3, decodeXmlEntities(textSlice)));
        } else if (textSlice.trim()) {
          return new ShimDocument(null, 'Unexpected text before root element');
        }
      }

      if (src.startsWith('<?', lt)) {
        const end = src.indexOf('?>', lt + 2);
        if (end === -1) return new ShimDocument(null, 'Unclosed processing instruction');
        pos = end + 2;
        continue;
      }

      if (src.startsWith('<!--', lt)) {
        const end = src.indexOf('-->', lt + 4);
        if (end === -1) return new ShimDocument(null, 'Unclosed XML comment');
        pos = end + 3;
        continue;
      }

      if (src.startsWith('<![CDATA[', lt)) {
        const end = src.indexOf(']]>', lt + 9);
        if (end === -1) return new ShimDocument(null, 'Unclosed CDATA section');
        if (stack.length === 0) return new ShimDocument(null, 'CDATA outside root element');
        stack[stack.length - 1].appendChild(new ShimTextNode(4, src.slice(lt + 9, end)));
        pos = end + 3;
        continue;
      }

      if (src.startsWith('</', lt)) {
        const gt = src.indexOf('>', lt + 2);
        if (gt === -1) return new ShimDocument(null, 'Unclosed end tag');
        const closeName = src.slice(lt + 2, gt).trim();
        const top = stack.pop();
        if (!top || top.tagName !== closeName) {
          return new ShimDocument(null, `Mismatched closing tag </${closeName}>`);
        }
        pos = gt + 1;
        continue;
      }

      const gt = src.indexOf('>', lt + 1);
      if (gt === -1) return new ShimDocument(null, 'Unclosed start tag');
      const rawInside = src.slice(lt + 1, gt);
      const selfClosing = rawInside.endsWith('/');
      const bodyInside = (selfClosing ? rawInside.slice(0, -1) : rawInside).trim();
      const firstWs = bodyInside.search(/\s/);
      const tagName = firstWs === -1 ? bodyInside : bodyInside.slice(0, firstWs);
      if (!/^[A-Za-z_][A-Za-z0-9._:-]*$/.test(tagName)) {
        return new ShimDocument(null, `Invalid element name: ${tagName}`);
      }
      const attrPart = firstWs === -1 ? '' : bodyInside.slice(firstWs + 1);
      const attrs = parseAttributesFromTag(attrPart);

      const parentNsMap =
        stack.length > 0 ? stack[stack.length - 1]._nsMap : new Map();
      const nsMap = new Map(parentNsMap);
      for (const a of attrs) {
        if (a.name === 'xmlns') nsMap.set('', a.value);
        else if (a.name.startsWith('xmlns:')) nsMap.set(a.name.slice(6), a.value);
      }

      const el = new ShimElement(tagName, attrs, nsMap);
      if (stack.length > 0) {
        stack[stack.length - 1].appendChild(el);
      } else {
        if (root) return new ShimDocument(null, 'Multiple root elements');
        root = el;
      }
      if (!selfClosing) {
        stack.push(el);
      }
      pos = gt + 1;
    }

    if (stack.length > 0 || !root) {
      return new ShimDocument(null, 'Unclosed XML elements or empty document');
    }
    return new ShimDocument(root, null);
  }
}

class ShimXMLSerializer {
  serializeToString(node, inheritedDefaultNs = null, inheritedPrefixMap = new Map()) {
    if (!node) return '';
    if (node.nodeType === 3) return escapeXmlText(node.nodeValue);
    if (node.nodeType === 4) return `<![CDATA[${node.nodeValue}]]>`;

    const attrs = [...node.attributes];
    let currentDefaultNs = inheritedDefaultNs;
    const currentPrefixMap = new Map(inheritedPrefixMap);
    for (const a of attrs) {
      if (a.name === 'xmlns') currentDefaultNs = a.value;
      else if (a.name.startsWith('xmlns:')) currentPrefixMap.set(a.name.slice(6), a.value);
    }

    if (
      node.prefix &&
      node.namespaceURI &&
      currentPrefixMap.get(node.prefix) !== node.namespaceURI
    ) {
      attrs.unshift({ name: `xmlns:${node.prefix}`, value: node.namespaceURI });
      currentPrefixMap.set(node.prefix, node.namespaceURI);
    } else if (!node.prefix && node.namespaceURI && currentDefaultNs !== node.namespaceURI) {
      attrs.unshift({ name: 'xmlns', value: node.namespaceURI });
      currentDefaultNs = node.namespaceURI;
    }

    const attrStr = attrs.map((a) => ` ${a.name}="${escapeXmlAttr(a.value)}"`).join('');
    if (node.childNodes.length === 0) {
      return `<${node.tagName}${attrStr}/>`;
    }
    const childrenStr = node.childNodes
      .map((ch) => this.serializeToString(ch, currentDefaultNs, currentPrefixMap))
      .join('');
    return `<${node.tagName}${attrStr}>${childrenStr}</${node.tagName}>`;
  }
}

globalThis.DOMParser = ShimDOMParser;
globalThis.XMLSerializer = ShimXMLSerializer;

let tmpOutDir;
let migration;
let xmlOut;
let xmlIn;
let numbering;

function makeMinimalV2Doc(overrides = {}) {
  return {
    id: 'doc_test',
    schemaVersion: 2,
    meta: {
      title: 'テスト情報セキュリティ規程',
      lawNum: '規程第1号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 6,
      num: '1',
      promulgationDate: '2024-04-01',
      effectiveDate: '2024-04-01',
      department: '情報セキュリティ統括室',
      language: 'ja',
      enactingFormula: '',
    },
    style: numbering.STYLE_PRESETS.corporate_standard.config,
    preamble: '',
    provisions: [
      {
        kind: 'article',
        id: 'art_1',
        caption: '目的',
        paragraphs: [
          {
            id: 'para_1',
            content: 'この規程は、情報資産を適切に保護することを目的とする。',
            items: [],
          },
        ],
      },
    ],
    supplProvisions: [],
    appendices: [],
    updatedAt: '2024-04-01T00:00:00.000Z',
    ...overrides,
  };
}

before(async () => {
  tmpOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reguladraft-p1-'));
  const tscBin = path.resolve('node_modules/typescript/bin/tsc');
  const targetFiles = [
    'src/types/legal.ts',
    'src/utils/numbering.ts',
    'src/utils/xmlAudit.ts',
    'src/utils/migration.ts',
    'src/utils/xmlAkomaNtoso.ts',
    'src/utils/xmlAkomaNtosoImport.ts',
  ];
  execFileSync(
    process.execPath,
    [
      tscBin,
      '--ignoreConfig',
      '--module',
      'commonjs',
      '--target',
      'es2022',
      '--esModuleInterop',
      '--skipLibCheck',
      '--outDir',
      tmpOutDir,
      ...targetFiles,
    ],
    { stdio: 'pipe' }
  );

  numbering = await import(pathToFileURL(path.join(tmpOutDir, 'utils/numbering.js')).href);
  migration = await import(pathToFileURL(path.join(tmpOutDir, 'utils/migration.js')).href);
  xmlOut = await import(pathToFileURL(path.join(tmpOutDir, 'utils/xmlAkomaNtoso.js')).href);
  xmlIn = await import(pathToFileURL(path.join(tmpOutDir, 'utils/xmlAkomaNtosoImport.js')).href);
});

after(() => {
  if (tmpOutDir && fs.existsSync(tmpOutDir)) {
    fs.rmSync(tmpOutDir, { recursive: true, force: true });
  }
});

describe('Phase 1: schemaVersion マイグレーションとデータ保護', () => {
  it('schemaVersion 1 または未指定の旧 JSON を v2 へ非破壊マイグレーションする', () => {
    const legacy = makeMinimalV2Doc();
    delete legacy.schemaVersion;
    delete legacy.preamble;
    delete legacy.supplProvisions;
    delete legacy.appendices;

    const res = migration.migrateDocument(legacy);
    assert.equal(res.ok, true);
    assert.equal(res.status, 'migrated');
    assert.equal(res.migrated, true);
    assert.equal(res.doc.schemaVersion, 2);
    assert.equal(res.doc.preamble, '');
    assert.deepEqual(res.doc.supplProvisions, []);
    assert.deepEqual(res.doc.appendices, []);
  });

  it('現行 schemaVersion 2 の JSON をそのまま保持する', () => {
    const current = makeMinimalV2Doc({
      securityRequirements: [
        {
          id: 'sr_1',
          ruleId: 'SEC-001',
          title: 'アクセス制御',
          category: 'access_control',
          modality: 'obligation',
          subjectText: '管理者',
          targetScopes: ['server'],
          targetDescription: '本番サーバ',
          action: 'MFAを有効化する',
          evidenceIds: [],
          riskIds: [],
          controlIds: [],
          sourceArticleId: 'art_1',
          status: 'draft',
        },
      ],
    });
    const res = migration.migrateDocument(current);
    assert.equal(res.ok, true);
    assert.equal(res.status, 'current');
    assert.equal(res.migrated, false);
    assert.equal(res.doc.securityRequirements?.length, 1);
  });

  it('将来 schemaVersion (> 2) の単体文書・全件バックアップを拒否する', () => {
    const futureDoc = makeMinimalV2Doc({ schemaVersion: 3 });
    const singleRes = migration.migrateDocument(futureDoc);
    assert.equal(singleRes.ok, false);
    assert.equal(singleRes.reason, 'future_version');

    const backupPayload = JSON.stringify({
      app: 'RegulaDraft',
      schemaVersion: 3,
      exportedAt: '2026-11-23T00:00:00.000Z',
      documents: [makeMinimalV2Doc()],
    });
    const backupRes = migration.parseJsonImportPayload(backupPayload);
    assert.equal(backupRes.ok, false);
    assert.equal(backupRes.reason, 'future_version');
  });

  it('全件バックアップの不正 schemaVersion (非整数 / 1未満 / 文字列) を拒否する', () => {
    for (const badVer of [1.5, 0, -2, '2']) {
      const payload = JSON.stringify({
        app: 'RegulaDraft',
        schemaVersion: badVer,
        exportedAt: '2026-11-23T00:00:00.000Z',
        documents: [makeMinimalV2Doc()],
      });
      const res = migration.parseJsonImportPayload(payload);
      assert.equal(res.ok, false, `badVer=${String(badVer)} should be rejected`);
      assert.equal(res.reason, 'invalid_structure');
    }
  });
});

describe('Phase 1: 構造検証と再帰深度制限', () => {
  it('不正な inlineNodes を拒否する', () => {
    const cases = [
      [{ kind: 'element', tagName: 'span', localName: 'span' }], // children 欠落
      [{ kind: 'element', tagName: '1badTag', localName: '1badTag', children: [] }], // 不正要素名
      [{ kind: 'element', tagName: 'span', localName: 'span', attributes: { href: 123 }, children: [] }], // 属性値非文字列
      [{ kind: 'unknown' }], // 不明 kind
    ];
    for (const badInline of cases) {
      const doc = makeMinimalV2Doc();
      doc.provisions[0].paragraphs[0].inlineNodes = badInline;
      const res = migration.migrateDocument(doc);
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'invalid_structure');
    }

    let deepInline = { kind: 'text', text: 'leaf' };
    for (let i = 0; i <= migration.MAX_INLINE_XML_DEPTH + 1; i += 1) {
      deepInline = { kind: 'element', tagName: 'span', localName: 'span', children: [deepInline] };
    }
    const deepDoc = makeMinimalV2Doc();
    deepDoc.provisions[0].paragraphs[0].inlineNodes = [deepInline];
    const deepRes = migration.migrateDocument(deepDoc);
    assert.equal(deepRes.ok, false);
    assert.equal(deepRes.reason, 'invalid_structure');
  });

  it('改版履歴 revisions の再帰深度制限 (MAX_REVISION_DEPTH = 2) を強制する', () => {
    const makeNestedRevDoc = (depth) => {
      const doc = makeMinimalV2Doc();
      if (depth > 0) {
        doc.revisions = [
          {
            id: `rev_${depth}`,
            revisionName: `v${depth}`,
            createdAt: '2024-04-01T00:00:00.000Z',
            snapshot: makeNestedRevDoc(depth - 1),
          },
        ];
      }
      return doc;
    };

    assert.equal(migration.validateLegalDocument(makeNestedRevDoc(2)).ok, true);
    const overDoc = makeNestedRevDoc(3);
    assert.equal(migration.validateLegalDocument(overDoc).ok, false);
    const migRes = migration.migrateDocument(overDoc);
    assert.equal(migRes.ok, false);
    assert.equal(migRes.reason, 'invalid_structure');
  });

  it('条文・区分階層 provisions の再帰深度制限 (最初のノードを深度1とし10階層許可・11階層目拒否) を強制する', () => {
    const makeNestedProvisionDoc = (totalNodeDepth) => {
      // 末尾の article (1ノード) + 上位 container (totalNodeDepth - 1 ノード) = 計 totalNodeDepth 階層
      let node = {
        kind: 'article',
        id: 'leaf_art',
        caption: '末尾条文',
        paragraphs: [{ id: 'p_leaf', content: '本文', items: [] }],
      };
      for (let i = 0; i < totalNodeDepth - 1; i += 1) {
        node = {
          kind: 'container',
          id: `cont_${i}`,
          level: 'chapter',
          title: `第${i + 1}階層`,
          children: [node],
        };
      }
      return makeMinimalV2Doc({ provisions: [node] });
    };

    // 構造要素数 10 (container 9階層 + leaf article 1) は許可
    const okDoc = makeNestedProvisionDoc(migration.MAX_PROVISION_DEPTH);
    assert.equal(migration.validateLegalDocument(okDoc).ok, true);
    assert.equal(migration.migrateDocument(okDoc).ok, true);

    // 構造要素数 11 (container 10階層 + leaf article 1) は拒否
    const overDoc = makeNestedProvisionDoc(migration.MAX_PROVISION_DEPTH + 1);
    const valRes = migration.validateLegalDocument(overDoc);
    assert.equal(valRes.ok, false);
    assert.match(valRes.error, /許容深度/);

    const migRes = migration.migrateDocument(overDoc);
    assert.equal(migRes.ok, false);
    assert.equal(migRes.reason, 'invalid_structure');
  });

  it('号 items の再帰深度制限 (最初の号を深度1とし10階層許可・11階層目拒否) を強制する', () => {
    const makeNestedItemDoc = (itemChainLen) => {
      let item = { id: 'it_leaf', content: '末端号', children: [] };
      for (let i = 1; i < itemChainLen; i += 1) {
        item = { id: `it_${i}`, content: `階層${i}`, children: [item] };
      }
      const doc = makeMinimalV2Doc();
      doc.provisions[0].paragraphs[0].items = [item];
      return doc;
    };

    // 号の構造要素数 10 (depth 1〜10) は許可
    const okDoc = makeNestedItemDoc(migration.MAX_ITEM_DEPTH);
    assert.equal(migration.validateLegalDocument(okDoc).ok, true);
    assert.equal(migration.migrateDocument(okDoc).ok, true);

    // 号の構造要素数 11 (depth 11) は拒否
    const overDoc = makeNestedItemDoc(migration.MAX_ITEM_DEPTH + 1);
    const valRes = migration.validateLegalDocument(overDoc);
    assert.equal(valRes.ok, false);
    assert.match(valRes.error, /許容深度/);

    const migRes = migration.migrateDocument(overDoc);
    assert.equal(migRes.ok, false);
    assert.equal(migRes.reason, 'invalid_structure');
  });
});

describe('Phase 1: Akoma Ntoso インポート・往復変換・3.0/3.1 プロファイル分離', () => {
  it('混合コンテンツの空白・改行を保持し、ブロック端整形空白のみを除去する', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" version="3.1" xmlns:ext="https://example.com/ext">
  <act name="corporate_regulation">
    <meta>
      <identification source="#reguladraft">
        <FRBRWork>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/!main"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1"/>
          <FRBRdate date="2024-04-01" name="制定"/>
          <FRBRauthor href="#author"/>
          <FRBRcountry value="jp"/>
        </FRBRWork>
        <FRBRExpression>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/!main"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01"/>
          <FRBRdate date="2024-04-01" name="施行"/>
          <FRBRauthor href="#reguladraft"/>
          <FRBRlanguage language="jpn"/>
        </FRBRExpression>
        <FRBRManifestation>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/>
          <FRBRdate date="2024-04-01" name="生成"/>
          <FRBRauthor href="#reguladraft"/>
        </FRBRManifestation>
      </identification>
      <references source="#reguladraft">
        <TLCOrganization eId="reguladraft" href="/ontology/org/rd" showAs="RegulaDraft"/>
        <TLCOrganization eId="author" href="/ontology/org/sec" showAs="情報セキュリティ室"/>
      </references>
    </meta>
    <preface><p><docTitle>空白保持検証規程</docTitle></p></preface>
    <body eId="body">
      <article eId="art_1">
        <num>第一条</num>
        <paragraph eId="art_1__para_1">
          <content eId="art_1__para_1__content">
            <p>
              <span>重要</span>な情報
            </p>
          </content>
        </paragraph>
        <paragraph eId="art_1__para_2">
          <num>2</num>
          <content eId="art_1__para_2__content"><p>Keep <span>data</span> <ext:tag code="A">safe</ext:tag>.</p></content>
        </paragraph>
        <paragraph eId="art_1__para_3">
          <num>3</num>
          <content eId="art_1__para_3__content"><p>情報を
  <span eId="s1">適切に</span>
  管理する。</p></content>
        </paragraph>
      </article>
    </body>
  </act>
</akomaNtoso>`;

    const { doc, report } = xmlIn.parseAkomaNtosoXmlToDocument(sampleXml);
    const art = doc.provisions[0];
    assert.equal(art.paragraphs[0].content, '重要な情報');
    assert.equal(art.paragraphs[1].content, 'Keep data safe.');
    assert.equal(art.paragraphs[2].content, '情報を\n  適切に\n  管理する。');
    assert.equal(report.preservedInlineCount, 3);

    const exported = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(exported, /Keep <span>data<\/span> <ext:tag[^>]*code="A"[^>]*>safe<\/ext:tag>\./);
    assert.match(exported, /情報を\n  <span eId="s1">適切に<\/span>\n  管理する。/);

    // 本文編集時は古い inlineNodes を再出力しない
    art.paragraphs[1].content = '編集後の本文';
    const editedExport = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(editedExport, /<p>編集後の本文<\/p>/);
    assert.doesNotMatch(editedExport, /Keep <span>data<\/span>/);
  });

  it('未対応構造・外部名前空間の元位置復元と、親要素削除時の <proprietary> フォールバックを行う', () => {
    const richXml = `<?xml version="1.0" encoding="UTF-8"?>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" version="3.1" xmlns:ext="https://example.com/ext">
  <act name="corporate_regulation">
    <meta>
      <identification source="#reguladraft">
        <FRBRWork>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/!main"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1"/>
          <FRBRdate date="2024-04-01" name="制定"/>
          <FRBRauthor href="#author"/>
          <FRBRcountry value="jp"/>
        </FRBRWork>
        <FRBRExpression>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/!main"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01"/>
          <FRBRdate date="2024-04-01" name="施行"/>
          <FRBRauthor href="#reguladraft"/>
          <FRBRlanguage language="jpn"/>
        </FRBRExpression>
        <FRBRManifestation>
          <FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/>
          <FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/>
          <FRBRdate date="2024-04-01" name="生成"/>
          <FRBRauthor href="#reguladraft"/>
        </FRBRManifestation>
      </identification>
      <references source="#reguladraft">
        <TLCOrganization eId="reguladraft" href="/ontology/org/rd" showAs="RegulaDraft"/>
        <TLCOrganization eId="author" href="/ontology/org/sec" showAs="情報セキュリティ室"/>
      </references>
    </meta>
    <preface><p><docTitle>断片保持検証規程</docTitle></p></preface>
    <body eId="body">
      <chapter eId="chap_1">
        <num>第一章</num>
        <heading eId="chap_1__heading">総則</heading>
        <ext:chapterNote id="note_1">補足注記</ext:chapterNote>
        <article eId="art_1">
          <num>第一条</num>
          <paragraph eId="art_1__para_1"><content eId="art_1__para_1__content"><p>本文</p></content></paragraph>
        </article>
      </chapter>
      <tblock eId="tb_1"><p>解説ブロック</p></tblock>
    </body>
    <conclusions eId="conclusions"><p>末尾規定</p></conclusions>
  </act>
</akomaNtoso>`;

    const { doc, report } = xmlIn.parseAkomaNtosoXmlToDocument(richXml);
    assert.equal(report.restorableFragmentsCount, 3);

    const disp = xmlOut.getAkomaNtosoPreservationDisposition(doc);
    assert.equal(disp.restorableToPositionCount, 3);
    assert.equal(disp.unrestorableDueToDeletedParentCount, 0);

    const reexported = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(reexported, /<ext:chapterNote[^>]*>補足注記<\/ext:chapterNote>/);
    assert.match(reexported, /<tblock\b[^>]*eId="tb_1">/);
    assert.match(reexported, /<conclusions\b[^>]*eId="conclusions">/);
    assert.doesNotMatch(reexported, /<reguladraft:preservedFragments>/);

    // 親章 (chap_1) を削除すると ext:chapterNote が proprietary 退避へフォールバックする
    doc.provisions = [];
    const dispDeleted = xmlOut.getAkomaNtosoPreservationDisposition(doc);
    assert.equal(dispDeleted.unrestorableDueToDeletedParentCount, 1);
    assert.equal(dispDeleted.metadataFallbackCount, 1);

    const fallbackXml = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(fallbackXml, /<reguladraft:preservedFragments>/);
    assert.match(fallbackXml, /ext:chapterNote/);
  });

  it('DOCTYPE / ENTITY 宣言を含む XML をセキュリティ上拒否する', () => {
    const xxe = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "bad">]><akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act/></akomaNtoso>';
    assert.throws(() => xmlIn.parseAkomaNtosoXmlToDocument(xxe), /DOCTYPE \/ ENTITY/);
  });

  it('AKN 3.0 と AKN 3.1 (Core v2.0 互換プロファイル) の出力差異、Option B 読込、未知 version 拒否を検証する', () => {
    const doc = makeMinimalV2Doc({
      appendices: [
        { id: 'app_1', title: '別表第1 権限表', headers: ['区分', '権限'], rows: [['一般', '閲覧']] },
      ],
      entities: [
        { id: 'ciso', name: '情報セキュリティ責任者', kind: 'role', definitionText: 'CISO' },
      ],
    });

    const xml31 = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(xml31, /Core v2\.0 互換プロファイル \/ 3\.0 名前空間/);
    assert.match(xml31, /xmlns="http:\/\/docs\.oasis-open\.org\/legaldocml\/ns\/akn\/3\.0"/);
    assert.match(xml31, /version="3\.1"/);
    assert.match(xml31, /calName="Japanese Imperial"/);
    assert.match(xml31, /<definitions source="#reguladraft">/);
    assert.match(xml31, /<schedule eId="sch_1">/);
    assert.match(xml31, /3\.1 \(Core v2\.0 compat profile \/ ns\/akn\/3\.0\)/);

    const xml30 = xmlOut.serializeToAkomaNtoso(doc, '3.0');
    assert.match(xml30, /xmlns="http:\/\/docs\.oasis-open\.org\/legaldocml\/ns\/akn\/3\.0"/);
    assert.doesNotMatch(xml30, /version="3\.1"/);
    assert.doesNotMatch(xml30, /calName="Japanese Imperial"/);
    assert.match(xml30, /<attachments>/);
    assert.match(xml30, /3\.0 \(OASIS Core v1\.0\)/);

    const sum31 = xmlOut.validateAkomaNtosoDetailed(xml31, doc, '3.1');
    assert.equal(sum31.syntaxPassed, true);
    assert.equal(sum31.xsdValidated, false);
    assert.equal(sum31.schemaRuleErrors, 0);

    // Option B: .../ns/akn/3.1 を警告付きで互換読込し、再出力は .../ns/akn/3.0
    const draft31Xml = xml31.replace(
      'xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"',
      'xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.1"'
    );
    const { doc: imported31, report: rep31 } = xmlIn.parseAkomaNtosoXmlToDocument(draft31Xml);
    assert.equal(rep31.detectedNamespaceUri, 'http://docs.oasis-open.org/legaldocml/ns/akn/3.1');
    assert.ok(rep31.warnings.some((w) => w.includes('互換')));
    const reexported31 = xmlOut.serializeToAkomaNtoso(imported31, '3.1');
    assert.match(reexported31, /xmlns="http:\/\/docs\.oasis-open\.org\/legaldocml\/ns\/akn\/3\.0"/);

    // 未知 version="4.0" は拒否
    const unknownVerXml = xml31.replace('version="3.1"', 'version="4.0"');
    assert.throws(() => xmlIn.parseAkomaNtosoXmlToDocument(unknownVerXml), /非対応/);
  });
});

describe('LEOS/AKN4EU 知見: 改正指示(mod)・変更追跡(ins/del)の往復保全', () => {
  const head = `<?xml version="1.0" encoding="UTF-8"?>
<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0" version="3.1" xmlns:leos="urn:eu:europa:ec:leos">
  <act name="corporate_regulation">
    <meta>
      <identification source="#reguladraft">
        <FRBRWork><FRBRthis value="/akn/jp/regulation/2024-04-01/1/!main"/><FRBRuri value="/akn/jp/regulation/2024-04-01/1"/><FRBRdate date="2024-04-01" name="制定"/><FRBRauthor href="#author"/><FRBRcountry value="jp"/></FRBRWork>
        <FRBRExpression><FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/!main"/><FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01"/><FRBRdate date="2024-04-01" name="施行"/><FRBRauthor href="#reguladraft"/><FRBRlanguage language="jpn"/></FRBRExpression>
        <FRBRManifestation><FRBRthis value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/><FRBRuri value="/akn/jp/regulation/2024-04-01/1/jpn@2024-04-01/main.xml"/><FRBRdate date="2024-04-01" name="生成"/><FRBRauthor href="#reguladraft"/></FRBRManifestation>
      </identification>
      <references source="#reguladraft"><TLCOrganization eId="reguladraft" href="/ontology/org/rd" showAs="RegulaDraft"/><TLCOrganization eId="author" href="/ontology/org/sec" showAs="室"/></references>
    </meta>
    <preface><p><docTitle>改正保全検証</docTitle></p></preface>
    <body eId="body">
      <article eId="art_1"><num>第一条</num>
        <paragraph eId="art_1__para_1"><content eId="art_1__para_1__content"><p>年<del leos:action="delete" leos:uid="u1" leos:title="山田 : 2026-12-31T00:00:00Z">二</del><ins leos:action="insert" leos:uid="u1" leos:title="山田 : 2026-12-31T00:00:00Z">三</ins>回報告する。</p></content></paragraph>
        <paragraph eId="art_1__para_2"><content eId="art_1__para_2__content"><p><mod eId="m1">第三条に次の一号を加える。<quotedStructure startQuote="「" endQuote="」"><point eId="qs_1"><num>(e)</num><content><p>緑地</p></content></point></quotedStructure></mod></p></content></paragraph>
      </article>
    </body>
  </act>
</akomaNtoso>`;
  it('変更追跡(ins/del)と改正指示(mod)を検出して警告し、未編集なら再出力で保全する', () => {
    const { doc, report } = xmlIn.parseAkomaNtosoXmlToDocument(head);
    // del は「受け入れ後」の文章から除く(二→三)
    assert.equal(doc.provisions[0].paragraphs[0].content, '年三回報告する。');
    assert.equal(report.trackedChangeCount, 1);
    assert.equal(report.amendmentMarkupCount, 1);
    assert.ok(report.warnings.some((w) => w.includes('変更追跡')));
    assert.ok(report.warnings.some((w) => w.includes('改正指示')));

    const out = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(out, /<del leos:action="delete" leos:uid="u1"[^>]*>二<\/del><ins leos:action="insert"[^>]*>三<\/ins>/);
    assert.match(out, /<mod eId="m1">[\s\S]*<quotedStructure startQuote="「" endQuote="」">/);

    // 編集すると追跡構造は文章に置き換わる(警告どおり)
    doc.provisions[0].paragraphs[0].content = '年四回報告する。';
    const edited = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.doesNotMatch(edited, /leos:uid="u1"/);
  });
});

describe('構造プロファイルIDの出力・取込', () => {
  it('profileId がある文書だけ <proprietary> に記録し、往復で復元する(既定は出力不変)', () => {
    const plain = makeMinimalV2Doc({});
    assert.doesNotMatch(xmlOut.serializeToAkomaNtoso(plain, '3.1'), /structureProfile/);
    const doc = makeMinimalV2Doc({ profileId: 'ordinance' });
    const xml = xmlOut.serializeToAkomaNtoso(doc, '3.1');
    assert.match(xml, /<reguladraft:structureProfile version="1">ordinance<\/reguladraft:structureProfile>/);
    const { doc: back } = xmlIn.parseAkomaNtosoXmlToDocument(xml);
    assert.equal(back.profileId, 'ordinance');
    assert.equal(back.preservedXmlFragments?.length ?? 0, 0);
  });
});
