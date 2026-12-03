export const MAX_FILE_BYTES = 96 * 1024 * 1024;

export class InputError extends Error {
  constructor(message, state = "error") {
    super(message);
    this.state = state;
  }
}

export function check(condition, message) {
  if (!condition) throw new InputError(message);
}

export function records(parent, field) {
  const list = parent?.[field];
  check(Array.isArray(list), `${field} 배열을 읽을 수 없습니다.`);
  return list;
}

export function checkEnvelope(input, expectedKind) {
  check(input && typeof input === "object" && !Array.isArray(input), "JSON의 최상위 값은 객체여야 합니다.");
  const { kind } = input;
  if (kind !== "wem.scan" && kind !== "wem.analysis") {
    throw new InputError(`알 수 없는 입력 형식 · ${String(kind ?? "kind 없음")}`, "unsupported-version");
  }
  if (expectedKind) check(kind === expectedKind, `내장 원본 형식은 ${expectedKind}여야 합니다.`);
  const version = kind === "wem.scan" ? input.schemaVersion : input.analysisVersion;
  if (version !== "1.0") throw new InputError(`지원하지 않는 버전 · ${kind} ${String(version)}`, "unsupported-version");
  return kind;
}

export function readJSON(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { throw new InputError("JSON 구문을 읽을 수 없습니다. 파일 내용을 확인하세요."); }
}

export async function openFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new InputError("96 MiB 이하의 수집 또는 분석 JSON을 선택하세요.");
  return readJSON(await file.text());
}

export function embeddedText() {
  const text = document.getElementById("wem-data").textContent.trim();
  return !text || /^__WEM_EMBEDDED_D[A]TA__$/.test(text) ? null : text;
}

export function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
