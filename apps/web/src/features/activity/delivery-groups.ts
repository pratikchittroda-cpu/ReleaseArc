import type { Delivery, DeliveryFilter } from "./delivery-repository.js";

export interface DeliveryGroup {
  /** The pull request's newest event, or the only event. */
  head: Delivery;
  key: string;
  /** Every event in the group, newest first. */
  updates: Delivery[];
}

const branchKey = ({ ref, repositoryId }: Delivery) => `${repositoryId}|${ref}`;

/**
 * Puts a pull request's reviews, checks, commits and deployments under it.
 * Expects deliveries sorted newest first.
 */
export function groupDeliveries(deliveries: Delivery[]): DeliveryGroup[] {
  const heads = new Map<string, Delivery>();
  const onBranch = new Map<string, Delivery[]>();
  for (const delivery of deliveries) {
    const { pullRequestKey, ref } = delivery;
    if (!pullRequestKey || heads.has(pullRequestKey)) continue;
    heads.set(pullRequestKey, delivery);
    if (!ref) continue;
    const branch = branchKey(delivery);
    onBranch.set(branch, [...(onBranch.get(branch) ?? []), delivery]);
  }

  const pullRequestOf = (delivery: Delivery) => {
    if (delivery.pullRequestKey) return delivery.pullRequestKey;
    if (delivery.kind === "review" && delivery.number) {
      const key = `${delivery.repositoryId}#${delivery.number}`;
      return heads.has(key) ? key : null;
    }
    if (delivery.kind === "release") return null;
    const pullRequests = onBranch.get(branchKey(delivery)) ?? [];
    // A reused branch has several pull requests. An event belongs to the
    // earliest one that was still changing when it happened.
    const owner =
      pullRequests
        .filter(
          ({ occurredAt }) =>
            Date.parse(occurredAt) >= Date.parse(delivery.occurredAt),
        )
        .at(-1) ?? pullRequests[0];
    return owner?.pullRequestKey ?? null;
  };

  const groups = new Map<string, DeliveryGroup>();
  for (const delivery of deliveries) {
    const pullRequestKey = pullRequestOf(delivery);
    const key = pullRequestKey ?? delivery.id;
    const group = groups.get(key);
    if (group) group.updates.push(delivery);
    else {
      groups.set(key, {
        head: (pullRequestKey && heads.get(pullRequestKey)) || delivery,
        key,
        updates: [delivery],
      });
    }
  }
  return [...groups.values()];
}

/**
 * A filter by person or end date can hide a pull request's newest event, and
 * then its row would show an old status. Those results stay as single events.
 */
export function canGroup({ kind, person, state, to }: DeliveryFilter) {
  return !person && !to && !state && (!kind || kind === "pull_request");
}
