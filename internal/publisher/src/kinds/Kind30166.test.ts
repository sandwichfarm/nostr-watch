import { describe, it, expect } from 'vitest';
import { Kind30166 } from './Kind30166';

const pubkey = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

describe('Kind30166', () => {
  it('caps attribute and kind tags without changing the caller\'s arrays', () => {
    const attributes = Array.from({ length: 12 }, (_, i) => `attr${i}`);
    const kinds = Array.from({ length: 25 }, (_, i) => i);
    const check = {
      url: 'wss://relay.example.com/',
      info: { data: { attributes: [...attributes], kinds: [...kinds] } },
    };

    const tags = new Kind30166(pubkey).generateTags(check);

    expect(tags.filter((t) => t[0] === 'W').map((t) => t[1])).toEqual(attributes.slice(0, 9));
    expect(tags.filter((t) => t[0] === 'k').map((t) => t[1])).toEqual(kinds.slice(0, 21).map(String));
    expect(check.info.data.attributes).toEqual(attributes);
    expect(check.info.data.kinds).toEqual(kinds);
  });

  it('does not pad short arrays', () => {
    const check = {
      url: 'wss://relay.example.com/',
      info: { data: { attributes: ['a'], kinds: [1] } },
    };

    new Kind30166(pubkey).generateTags(check);

    expect(check.info.data.attributes).toEqual(['a']);
    expect(check.info.data.kinds).toEqual([1]);
  });
});
