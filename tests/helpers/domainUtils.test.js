import {
  isApprovedLocation,
  matchesApprovedDomain,
  matchesApprovedUrl,
  parseDomainList
} from '../../helpers/domainUtils';

describe('domainUtils allowlist', () => {
  test('normalizes approved domains', () => {
    expect(parseDomainList(' Example.COM \n*.Staging.Example.com')).toEqual([
      'example.com',
      'staging.example.com'
    ]);
  });

  test('matches approved domains and subdomains', () => {
    expect(matchesApprovedDomain('example.com', 'example.com')).toBe(true);
    expect(matchesApprovedDomain('app.example.com', 'example.com')).toBe(true);
    expect(matchesApprovedDomain('badexample.com', 'example.com')).toBe(false);
  });

  test('matches approved URL wildcard patterns', () => {
    expect(
      matchesApprovedUrl(
        'https://staging.example.com/signup/new',
        'https://staging.example.com/signup/*'
      )
    ).toBe(true);
    expect(
      matchesApprovedUrl('https://staging.example.com/admin', 'https://staging.example.com/signup/*')
    ).toBe(false);
  });

  test('blocks by default when approval is required and no allowlist matches', () => {
    expect(
      isApprovedLocation('https://example.com/login', 'example.com', {
        requireApprovedSite: true,
        approvedDomains: '',
        approvedUrls: ''
      })
    ).toBe(false);
  });

  test('allows when approval requirement is explicitly disabled', () => {
    expect(
      isApprovedLocation('https://example.com/login', 'example.com', {
        requireApprovedSite: false,
        approvedDomains: '',
        approvedUrls: ''
      })
    ).toBe(true);
  });
});
