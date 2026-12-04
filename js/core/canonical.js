// 키를 코드포인트 순으로 정렬하고 공백을 없앤 JSON.
// 공식 자료에는 aleph-json-canonical-v1의 글로 된 정의가 없다. 이 규칙을 적용했을 때
// 공개된 canonical_sha256 9개가 모두 재현되는지로 규칙을 확인한다(우연히 맞을 수 없다).
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
