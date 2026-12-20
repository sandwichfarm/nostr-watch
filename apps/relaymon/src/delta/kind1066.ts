import { Event } from "@nostrwatch/publisher";
import type { VerifiedEvent } from "nostr-tools/pure";
import { getLogger } from "../utils/logger.ts";
import { type Delta, deltasToTags } from "./detector.ts";
import type { ChangeTag } from "./change-index.ts";

const logger = getLogger("Kind1066");
// Only Relaymon can supply these tags. A relay may choose arbitrary NIP-11 keys.
const RESERVED_TAGS = new Set([
  "r",
  "O",
  "T",
  "rtt-open",
  "retry",
  "client",
  "C",
]);

export interface Kind1066EventData {
  url: string;
  online: boolean;
  retryCount?: number;
  rttOpen?: number;
  deltas: Delta[];
  changeTags?: ChangeTag[];
  periods?: string[]; // Period tags (e.g., ["6h", "1d", "7d"])
  operationalStatus?: "init" | "down" | "up"; // Liveness state transition
}

/**
 * Kind 1066 Event Builder for Relay Delta Events
 *
 * Generates delta events that track changes in relay state over time.
 * - When online: includes rtt-open + delta tags
 * - When offline: includes retry count only (no deltas)
 */
export class Kind1066 extends Event {
  constructor(pubkey: string) {
    super(1066, pubkey);
  }

  /**
   * Generate tags for the Kind 1066 event
   */
  private generateTags(data: Kind1066EventData): string[][] {
    const tags: string[][] = [];

    // Always include the relay URL as 'r' tag (reference)
    tags.push(["r", data.url]);

    // Add operational status tag if this is a state transition
    if (data.operationalStatus) {
      tags.push(["O", data.operationalStatus]);
      logger.debug(`Added operational status tag: O:${data.operationalStatus}`);
    }

    // Add period tags (T tags) if provided - cascading from shortest to longest
    if (data.periods && data.periods.length > 0) {
      for (const period of data.periods) {
        tags.push(["T", period]);
      }
      logger.debug(
        `Added ${data.periods.length} period tags: ${data.periods.join(", ")}`,
      );
    }

    if (data.online) {
      // Online event: include rtt-open and deltas
      if (data.rttOpen !== undefined && data.rttOpen > 0) {
        tags.push(["rtt-open", String(Math.round(data.rttOpen))]);
      }

      for (const tag of deltasToTags(data.deltas)) {
        if (!RESERVED_TAGS.has(tag[0].replace(/^[+-]/, ""))) {
          tags.push(tag);
        }
      }
      if (data.operationalStatus !== "init" && data.changeTags) {
        tags.push(...data.changeTags);
      }

      logger.debug(
        `Generated online delta event for ${data.url} with ${data.deltas.length} deltas`,
      );
    } else {
      // Offline event: only include retry count
      const retryCount = data.retryCount ?? 0;
      tags.push(["retry", String(retryCount)]);

      logger.debug(
        `Generated offline delta event for ${data.url} with retry count ${retryCount}`,
      );
    }

    tags.push(["client", "@nostrwatch/relaymon"]);

    return tags;
  }

  /**
   * Generate an unsigned Kind 1066 event (override from Event class)
   */
  protected override _generateEvent(data: Kind1066EventData) {
    const tags = this.generateTags(data);
    const now = Math.floor(Date.now() / 1000);

    return {
      kind: 1066,
      pubkey: this.pubkey,
      created_at: now,
      tags,
      content: "", // Empty content, all data in tags
    };
  }

  /**
   * Generate and sign a Kind 1066 event in one call
   */
  async generateAndSignEvent(
    data: Kind1066EventData,
    privkey: string,
  ): Promise<VerifiedEvent> {
    this.generateEvent(data);
    return await this.signEvent(privkey);
  }
}

/**
 * Helper function to create a Kind 1066 event
 */
export function createKind1066Event(
  pubkey: string,
  data: Kind1066EventData,
  privkey: string,
): Promise<VerifiedEvent> {
  const builder = new Kind1066(pubkey);
  return builder.generateAndSignEvent(data, privkey);
}
