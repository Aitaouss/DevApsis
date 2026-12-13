import type { ProcessInfo } from "../../types/process.types";

const developmentNames = [
  /^(node|nodejs|npm|npx|pnpm|yarn|bun|deno|vite|tsserver|typescript-language-server)$/,
  /^(python[0-9.]*|pypy[0-9.]*|pip[0-9.]*|pytest|uvicorn|pyright|pylance)$/,
  /^(cargo|rustc|rustup|rust-analyzer|rust-analyzer-proc-macro-srv)$/,
  /^(java|javac|gradle|mvn|jdtls)$/,
  /^(go|gofmt|gopls|dlv)$/,
  /^(git|git-remote-[a-z0-9-]+|git-lfs)$/,
  /^(docker|dockerd|docker-compose|containerd|com\.docker\.[a-z0-9.-]+)$/,
  /^(postgres|postmaster|psql|redis-server|redis-cli|mysqld|mariadbd|mysql)$/,
  /^(code(?: - insiders)?|code helper(?: \([a-z]+\))?|visual studio code|cursor(?: helper(?: \([a-z]+\))?)?|zed|xcode|idea|pycharm|webstorm|nvim|vim|clangd|sourcekit-lsp|lua-language-server|bash-language-server|vscode-json-language-server)$/,
];

export function isDevelopmentProcess(name: string | null) {
  if (name === null) return false;
  const normalized = name.trim().toLowerCase().replace(/\.exe$/, "");
  return developmentNames.some((pattern) => pattern.test(normalized));
}

export type ProcessCategory = "all" | "development" | "unclassified";
export type ProcessSortKey = "name" | "pid" | "cpuUsage" | "memoryBytes";
export type ProcessSort = { key: ProcessSortKey; direction: "ascending" | "descending" };
export interface ProcessRow {
  process: ProcessInfo;
  development: boolean;
}

const nameOrder = new Intl.Collator(undefined, { sensitivity: "base" });
const pageSize = 25;

export function filterAndSortProcesses(
  rows: ProcessRow[],
  search: string,
  category: ProcessCategory,
  sort: ProcessSort,
) {
  const query = search.trim().toLowerCase();
  const pidQuery = /^\d+$/.test(query) ? Number(query) : null;
  return rows.filter(({ process, development }) => {
    if (category === "development" && !development) return false;
    if (category === "unclassified" && development) return false;
    return !query || process.pid === pidQuery || (process.name?.toLowerCase().includes(query) ?? false);
  }).sort(({ process: left }, { process: right }) => {
    const first = left[sort.key];
    const second = right[sort.key];
    if (first === null || second === null) {
      if (first !== second) return first === null ? 1 : -1;
      return left.pid - right.pid;
    }
    const order = typeof first === "number" && typeof second === "number"
      ? first - second
      : nameOrder.compare(String(first), String(second));
    return (sort.direction === "ascending" ? order : -order) || left.pid - right.pid;
  });
}

export function paginateProcesses(rows: ProcessRow[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const offset = (page - 1) * pageSize;
  const visibleRows = rows.slice(offset, offset + pageSize);
  return { page, pageCount, visibleRows, first: rows.length ? offset + 1 : 0, last: offset + visibleRows.length };
}

export function processRowKey(process: ProcessInfo, revision: number) {
  return process.startTime === null
    ? `${process.pid}:unknown:${revision}`
    : `${process.pid}:${process.startTime}`;
}
