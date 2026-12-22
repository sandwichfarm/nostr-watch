/**
 * What a run asks a relay: the auditor's suites by NIP, in the order they run (NIP-42 first, since it decides whether
 * the others can run at all), and their tests in the order of libraries/auditor/src/nips/Nip*\/tests/index.ts.
 * audit-model.test.ts compares this with the library, so a test added there can't go missing here.
 */
export type SuiteInfo = {
  nip: number
  title: string
  tests: readonly (readonly [id: string, does: string])[]
}

export const AUDIT_CATALOG: readonly SuiteInfo[] = [
  {
    nip: 42,
    title: 'Authentication',
    tests: [
      ['CompleteHandshake', 'Accepts a valid login'],
      ['DetectChallenge', 'Sends a login challenge on connect'],
      ['RejectStaleTimestamp', 'Rejects a login with an old timestamp'],
      ['RejectWrongChallenge', 'Rejects a login for another challenge'],
      ['RejectWrongRelay', 'Rejects a login meant for another relay'],
      ['RequireAuthClosed', 'Closes requests that need a login'],
    ],
  },
  {
    nip: 1,
    title: 'Basic protocol',
    tests: [
      ['AddressableEvents', 'Keeps only the newest version of an addressable event'],
      ['ChildPath', 'Treats a longer URL path as its own relay'],
      ['ClosedMessagePrefixes', 'Gives a machine-readable reason when it closes a subscription'],
      ['EphemeralEvents', 'Delivers ephemeral events live and never stores them'],
      ['EventPersistence', 'Stores an event once and returns it by id'],
      ['EventValidation', 'Rejects events with a bad id or signature'],
      ['FilterAuthor', 'Returns only events from the requested author'],
      ['FilterEmptyLists', 'Matches nothing when a filter list is empty'],
      ['FilterIds', 'Returns exactly the event ids requested'],
      ['FilterInclusiveRange', 'Includes events exactly at since and until'],
      ['FilterKinds', 'Returns only the requested kinds'],
      ['FilterLimit', 'Returns no more events than the limit'],
      ['FilterLimitOrder', 'Returns the newest events first'],
      ['FilterMulti', 'Answers several filters in one request'],
      ['FilterRange', 'Returns only events inside a time range'],
      ['FilterSemantics', 'Combines filter conditions correctly'],
      ['FilterTags', 'Returns only events with the requested tag'],
      ['FilterUnknownKeys', 'Ignores filter fields it does not know'],
      ['LimitLive', 'Keeps sending live events after the limit is reached'],
      ['OkMessagePrefixes', 'Gives a machine-readable reason when it rejects an event'],
      ['ReplaceableEvents', 'Keeps only the newest version of a replaceable event'],
      ['SubscriptionIsolation', 'Keeps subscriptions on separate connections apart'],
      ['SubscriptionLifecycle', 'Replaces and closes subscriptions cleanly'],
    ],
  },
  {
    nip: 2,
    title: 'Follow list',
    tests: [['ContactList', 'Serves follow lists']],
  },
  {
    nip: 9,
    title: 'Event deletion',
    tests: [
      ['DeleteByATag', 'Deletes a replaceable event by its address'],
      ['DeleteByETag', 'Deletes an event by its id'],
      ['DeletionEventPersists', 'Keeps the deletion request itself'],
      ['RejectCrossAuthorDeletion', 'Ignores deletion requests from anyone but the author'],
    ],
  },
  {
    nip: 11,
    title: 'Relay information',
    tests: [
      ['EnforceCreatedAtBounds', 'Enforces the timestamp limits it advertises'],
      ['EnforceMaxMessageLength', 'Enforces the message size it advertises'],
      ['EnforceMaxSubscriptions', 'Enforces the subscription limit it advertises'],
      ['ValidateSchema', 'Publishes a valid information document'],
    ],
  },
  {
    nip: 13,
    title: 'Proof of work',
    tests: [
      ['AcceptSufficientPow', 'Accepts events with enough proof of work'],
      ['RejectInsufficientPow', 'Rejects events with too little proof of work'],
    ],
  },
  {
    nip: 22,
    title: 'Comments',
    tests: [['Comments', 'Serves comments']],
  },
  {
    nip: 40,
    title: 'Expiration',
    tests: [
      ['ExpiredNotServed', 'Stops serving an event once it expires'],
      ['RejectExpiredOnIngest', 'Rejects events that have already expired'],
    ],
  },
  {
    nip: 45,
    title: 'Counting',
    tests: [['CountResponse', 'Answers count requests']],
  },
  {
    nip: 50,
    title: 'Search',
    tests: [
      ['InvertedCaseSearch', 'Finds text regardless of upper or lower case'],
      ['SameCaseSearch', 'Finds text as written'],
    ],
  },
  {
    nip: 70,
    title: 'Protected events',
    tests: [
      ['AcceptAuthenticated', 'Accepts a protected event from its author'],
      ['RejectUnauthenticated', 'Rejects a protected event without a login'],
      ['RejectWrongPubkey', 'Rejects a protected event from someone else'],
    ],
  },
  {
    nip: 77,
    title: 'Negentropy sync',
    tests: [['NegOpen', 'Opens a negentropy sync']],
  },
]
