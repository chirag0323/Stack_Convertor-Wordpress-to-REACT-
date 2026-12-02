import { lookup as systemLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const deniedV4 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['168.63.129.16', 32], // Azure platform address
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) deniedV4.addSubnet(address, prefix);

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const deniedV6 = new BlockList();
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['2620:4f:8000::', 48],
  ['3ffe::', 16], ['3fff::', 20],
]) deniedV6.addSubnet(address, prefix, 'ipv6');

const nonPublic = 'Private, local, or special-use addresses cannot be crawled.';

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !deniedV4.check(address);
  return family === 6 && !address.includes('%') &&
    globalV6.check(address, 'ipv6') && !deniedV6.check(address, 'ipv6');
}

function hostnameOf(url) {
  return url.hostname.replace(/^\[|\]$/g, '');
}

export function parsePublicUrl(raw) {
  if (typeof raw !== 'string') throw new Error('Enter a valid website URL.');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Enter a valid website URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Only HTTP or HTTPS URLs are supported.');
  }
  if (url.username || url.password || url.port === '0') {
    throw new Error('Website URLs cannot contain credentials or use port zero.');
  }

  const hostname = hostnameOf(url);
  if (isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw new Error(nonPublic);
  } else {
    const name = hostname.replace(/\.$/, '');
    if (
      !name.includes('.') || name.length > 253 || /(?:^|\.)(?:localhost|local|internal|home\.arpa|onion)$/.test(name) ||
      !name.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
    ) throw new Error(nonPublic);
  }
  return url;
}

export async function resolvePublicAddress(url, lookup = systemLookup) {
  const hostname = hostnameOf(url);
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(entry => isIP(entry.address) !== entry.family || !isPublicAddress(entry.address))) {
    throw new Error(nonPublic);
  }
  // Prefer IPv4 on dual-stack hosts without IPv6 connectivity. No hostname is passed to the dialer.
  return addresses.find(entry => entry.family === 4) ?? addresses[0];
}
