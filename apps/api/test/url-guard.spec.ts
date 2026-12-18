import { assertPublicUrl, isPrivateAddress } from '../src/scraping/url-guard';
import { publicLookup } from './engine.helpers';

describe('private address guard', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '0.0.0.0'])(
    'blocks %s',
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );

  it.each(['93.184.215.14', '8.8.8.8', '2606:4700::6810:84e5'])('allows %s', (ip) => expect(isPrivateAddress(ip)).toBe(false));

  it('rejects local names, private IPs, names that resolve privately and odd schemes', async () => {
    const o = { lookup: publicLookup };
    await expect(assertPublicUrl('http://localhost:3001/x', o)).rejects.toThrow(/Private/);
    await expect(assertPublicUrl('http://[::1]/', o)).rejects.toThrow(/Private/);
    await expect(assertPublicUrl('http://evil.example/latest/meta-data', o)).rejects.toThrow(/Private/);
    await expect(assertPublicUrl('ftp://shop.example/', o)).rejects.toThrow(/http/);
    await expect(assertPublicUrl('https://user:pw@shop.example/', o)).rejects.toThrow(/password/);
    await expect(assertPublicUrl('https://shop.example/', o)).resolves.toBeInstanceOf(URL);
  });

  it('can require https (webhooks) and be switched off for local development', async () => {
    await expect(assertPublicUrl('http://hooks.example/x', { lookup: publicLookup, httpsOnly: true })).rejects.toThrow(/https/);
    await expect(assertPublicUrl('http://localhost:3001/demo-shop', { allowPrivate: true })).resolves.toBeInstanceOf(URL);
  });
});
