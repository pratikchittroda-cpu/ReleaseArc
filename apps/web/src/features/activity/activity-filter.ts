import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import {
  DELIVERY_KINDS,
  PULL_REQUEST_STATES,
  type DeliveryFilter,
} from "./delivery-repository.js";

export const NO_FILTER: DeliveryFilter = {
  base: null,
  branch: null,
  from: null,
  kind: null,
  person: null,
  search: null,
  state: null,
  to: null,
};

const names: Record<keyof DeliveryFilter, string> = {
  base: "into",
  branch: "branch",
  from: "from",
  kind: "kind",
  person: "person",
  search: "q",
  state: "status",
  to: "to",
};
const MAX_LENGTH = 200;

function oneOf<Value extends string>(
  values: readonly Value[],
  value: string | null,
) {
  return values.find((candidate) => candidate === value) ?? null;
}

function day(value: string | null) {
  return value &&
    /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
    !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

/** Anyone can edit a link, so unknown values are ignored. */
export function filterFromParams(params: URLSearchParams): DeliveryFilter {
  const read = (key: keyof DeliveryFilter) =>
    params.get(names[key])?.slice(0, MAX_LENGTH) || null;
  const kind = oneOf(DELIVERY_KINDS, read("kind"));
  const isPullRequest = kind === "pull_request";
  return {
    base: isPullRequest ? read("base") : null,
    branch: read("branch"),
    from: day(read("from")),
    kind,
    person: read("person"),
    search: read("search"),
    state: isPullRequest ? oneOf(PULL_REQUEST_STATES, read("state")) : null,
    to: day(read("to")),
  };
}

/** Keeps the filters in the page's link, so a filtered view can be shared. */
export function useActivityFilter() {
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => filterFromParams(params), [params]);
  const setFilter = useCallback(
    (next: DeliveryFilter) =>
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);
          for (const key of Object.keys(names) as Array<keyof DeliveryFilter>) {
            const value = next[key];
            if (value) updated.set(names[key], value);
            else updated.delete(names[key]);
          }
          return updated;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [filter, setFilter] as const;
}
