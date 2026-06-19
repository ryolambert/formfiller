// helpers/domainUtils.ts
// Shared utility for domain-related checks

import type { FormFillerSettings } from '../types';
import { cachedParseIgnoreDomains } from './computedCache.js';

const URL_PATTERN_SPECIAL_CHARS = /[.+^${}()|[\]\\]/g;

const normalizeHostname = (hostname: string): string =>
  hostname
    .trim()
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/\.$/, '');

const parseList = (value = ''): string[] =>
  value
    .split(/\n|,/)
    .map(item => item.trim())
    .filter(Boolean);

export const parseDomainList = (value = ''): string[] =>
  parseList(value).map(normalizeHostname).filter(Boolean);

export const matchesApprovedDomain = (hostname: string, approvedDomains = ''): boolean => {
  const normalizedHostname = normalizeHostname(hostname);
  const domains = parseDomainList(approvedDomains);

  if (!normalizedHostname || domains.length === 0) {
    return false;
  }

  return domains.some(domain => normalizedHostname === domain || normalizedHostname.endsWith(`.${domain}`));
};

const wildcardPatternToRegExp = (pattern: string): RegExp => {
  const escaped = pattern.trim().replace(URL_PATTERN_SPECIAL_CHARS, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
};

export const matchesApprovedUrl = (url: string, approvedUrls = ''): boolean => {
  const patterns = parseList(approvedUrls);

  if (!url || patterns.length === 0) {
    return false;
  }

  return patterns.some(pattern => {
    try {
      return wildcardPatternToRegExp(pattern).test(url);
    } catch {
      return false;
    }
  });
};

export const isApprovedLocation = (
  url: string,
  hostname: string,
  settings: Pick<FormFillerSettings, 'approvedDomains' | 'approvedUrls' | 'requireApprovedSite'>
): boolean => {
  if (settings.requireApprovedSite === false) {
    return true;
  }

  return (
    matchesApprovedDomain(hostname, settings.approvedDomains) ||
    matchesApprovedUrl(url, settings.approvedUrls)
  );
};

export const isCurrentLocationApproved = (
  settings: Pick<FormFillerSettings, 'approvedDomains' | 'approvedUrls' | 'requireApprovedSite'>
): boolean => isApprovedLocation(window.location.href, window.location.hostname, settings);

/**
 * Check if current domain should be ignored based on ignoreDomains setting
 * Uses cached parsing for performance
 * @param ignoreDomains - Comma or newline-separated list of domains to ignore
 * @returns true if current domain should be ignored
 */
export const shouldIgnoreDomain = (ignoreDomains = ''): boolean => {
  if (!ignoreDomains || ignoreDomains.trim() === '') {
    return false;
  }

  const domains = cachedParseIgnoreDomains(ignoreDomains);
  if (domains.length === 0) {
    return false;
  }

  const currentDomain = window.location.hostname;
  return domains.some(domain => {
    const normalizedDomain = normalizeHostname(domain);
    const normalizedCurrentDomain = normalizeHostname(currentDomain);
    return (
      normalizedCurrentDomain === normalizedDomain ||
      normalizedCurrentDomain.endsWith(`.${normalizedDomain}`)
    );
  });
};

/**
 * Parse and cache ignore keywords from settings
 * @param ignoreFields - Comma-separated list of field keywords to ignore
 * @returns Array of lowercase trimmed keywords
 */
export const parseIgnoreKeywords = (ignoreFields = ''): string[] => {
  if (!ignoreFields || ignoreFields.trim() === '') {
    return [];
  }

  return ignoreFields
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
};
