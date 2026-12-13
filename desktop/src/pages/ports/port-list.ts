import type { BindingScope, PortEndpoint, Transport } from "../../types/port.types";

export type ProtocolFilter = Transport | "all";
export type ScopeFilter = BindingScope | "all";
export type PortSortKey = "localPort" | "ownerPid" | "ownerName";
export type PortSort = { key: PortSortKey; direction: "ascending" | "descending" };

const nameOrder = new Intl.Collator(undefined, { sensitivity: "base" });

export function filterAndSortPorts(
  endpoints: PortEndpoint[],
  search: string,
  protocol: ProtocolFilter,
  scope: ScopeFilter,
  sort: PortSort,
) {
  const query = search.trim().toLowerCase();
  const number = /^\d+$/.test(query) ? Number(query) : null;

  return endpoints.filter((endpoint) => {
    if (protocol !== "all" && endpoint.protocol !== protocol) return false;
    if (scope !== "all" && endpoint.bindingScope !== scope) return false;
    if (!query) return true;
    if (number !== null) return endpoint.localPort === number || endpoint.ownerPid === number;
    return endpoint.ownerName?.toLowerCase().includes(query)
      || endpoint.localAddress?.toLowerCase().includes(query);
  }).sort((left, right) => {
    const first = left[sort.key];
    const second = right[sort.key];
    if (first === null && second !== null) return 1;
    if (second === null && first !== null) return -1;
    const order = first === null || second === null ? 0
      : typeof first === "number" && typeof second === "number" ? first - second
        : nameOrder.compare(String(first), String(second));
    return (sort.direction === "ascending" ? order : -order)
      || left.localPort - right.localPort || left.id.localeCompare(right.id);
  });
}
