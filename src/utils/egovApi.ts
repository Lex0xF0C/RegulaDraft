export interface EGovLawListItem {
  lawId: string;
  lawName: string;
  lawNo: string;
  promulgationDate: string;
}

const EGOV_API_BASE = 'https://laws.e-gov.go.jp/api/1';

export async function fetchEGovLawList(
  category: '1' | '2' | '3' | '4' = '2',
  signal?: AbortSignal
): Promise<EGovLawListItem[]> {
  const response = await fetch(`${EGOV_API_BASE}/lawlists/${category}`, {
    method: 'GET',
    signal,
  });

  if (!response.ok) {
    throw new Error(`e-Gov API 応答エラー (HTTP ${response.status})`);
  }

  const xmlText = await response.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const code = doc.querySelector('Result > Code')?.textContent?.trim();
  if (code && code !== '0') {
    const msg = doc.querySelector('Result > Message')?.textContent?.trim() || '取得に失敗しました';
    throw new Error(`e-Gov API エラー (${code}): ${msg}`);
  }

  const items: EGovLawListItem[] = [];
  doc.querySelectorAll('LawNameListInfo').forEach((el) => {
    const lawId = el.querySelector('LawId')?.textContent?.trim() || '';
    const lawName = el.querySelector('LawName')?.textContent?.trim() || '';
    const lawNo = el.querySelector('LawNo')?.textContent?.trim() || '';
    const promulgationDate = el.querySelector('PromulgationDate')?.textContent?.trim() || '';
    if (lawId && lawName) {
      items.push({ lawId, lawName, lawNo, promulgationDate });
    }
  });

  return items;
}

export async function fetchEGovLawXml(lawIdOrNum: string, signal?: AbortSignal): Promise<string> {
  const encoded = encodeURIComponent(lawIdOrNum.trim());
  const response = await fetch(`${EGOV_API_BASE}/lawdata/${encoded}`, {
    method: 'GET',
    signal,
  });

  if (!response.ok) {
    throw new Error(`e-Gov 法令データ取得エラー (HTTP ${response.status})`);
  }

  const xmlText = await response.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const code = doc.querySelector('Result > Code')?.textContent?.trim();
  if (code && code !== '0') {
    const msg = doc.querySelector('Result > Message')?.textContent?.trim() || '法令が見つかりません';
    throw new Error(`e-Gov API エラー (${code}): ${msg}`);
  }

  const lawEl = doc.querySelector('ApplData > LawFullText > Law');
  if (!lawEl) {
    throw new Error('e-Gov API レスポンス内に <Law> データが含まれていません。');
  }

  return new XMLSerializer().serializeToString(lawEl);
}
