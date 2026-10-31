import {
  amzDateOf,
  canonicalRequest,
  encodeObjectPath,
  signR2Request,
  signingKey,
  stringToSign,
} from './r2-signer';

describe('encodeObjectPath', () => {
  it('encodes each segment but keeps the separators', () => {
    expect(encodeObjectPath('logos/team 1/crest ü.webp')).toBe(
      'logos/team%201/crest%20%C3%BC.webp',
    );
  });
});

describe('canonicalRequest', () => {
  it('joins the signed headers in the order S3 expects', () => {
    const canonical = canonicalRequest({
      method: 'PUT',
      path: '/goalxi/logos/abc/1.webp',
      host: 'account.r2.cloudflarestorage.com',
      payloadHash: 'hash',
      amzDate: '20261031T183009Z',
    });

    expect(canonical.split('\n')).toEqual([
      'PUT',
      '/goalxi/logos/abc/1.webp',
      '',
      'host:account.r2.cloudflarestorage.com',
      'x-amz-content-sha256:hash',
      'x-amz-date:20261031T183009Z',
      '',
      'host;x-amz-content-sha256;x-amz-date',
      'hash',
    ]);
  });
});

describe('stringToSign', () => {
  it('scopes the credential to the date, region and service', () => {
    const toSign = stringToSign({
      canonicalRequest: 'canonical',
      amzDate: '20261031T183009Z',
      dateStamp: '20261031',
      region: 'auto',
    });

    expect(toSign.split('\n')).toEqual([
      'AWS4-HMAC-SHA256',
      '20261031T183009Z',
      '20261031/auto/s3/aws4_request',
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ]);
  });
});

describe('signingKey', () => {
  it('returns a 32-byte key and changes with every input', () => {
    const base = signingKey('secret', '20261031', 'auto');
    expect(base).toHaveLength(32);
    expect(signingKey('secret', '20261031', 'auto').equals(base)).toBe(true);
    expect(signingKey('other', '20261031', 'auto').equals(base)).toBe(false);
    expect(signingKey('secret', '20261101', 'auto').equals(base)).toBe(false);
    expect(signingKey('secret', '20261031', 'us-east-1').equals(base)).toBe(
      false,
    );
  });
});

describe('amzDateOf', () => {
  it('formats the timestamp SigV4 wants', () => {
    expect(amzDateOf(new Date('2026-10-31T18:30:09.512Z'))).toEqual({
      amzDate: '20261031T183009Z',
      dateStamp: '20261031',
    });
  });
});

describe('signR2Request', () => {
  const credentials = {
    endpoint: 'https://account.r2.cloudflarestorage.com/',
    bucket: 'goalxi',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'secret',
  };

  it('addresses the object path-style and drops the trailing endpoint slash', () => {
    const signed = signR2Request(credentials, {
      method: 'PUT',
      key: 'logos/team/crest.webp',
      body: Buffer.from('hello'),
      amzDate: '20261031T183009Z',
    });

    expect(signed.url).toBe(
      'https://account.r2.cloudflarestorage.com/goalxi/logos/team/crest.webp',
    );
  });

  it('sends the payload hash and date it signed over', () => {
    const signed = signR2Request(credentials, {
      method: 'PUT',
      key: 'a.webp',
      body: Buffer.from('hello'),
      amzDate: '20261031T183009Z',
    });

    expect(signed.headers['x-amz-date']).toBe('20261031T183009Z');
    expect(signed.headers['x-amz-content-sha256']).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
  });

  it('builds a credential scoped to auto/s3 and lists the signed headers', () => {
    const signed = signR2Request(credentials, {
      method: 'PUT',
      key: 'a.webp',
      body: Buffer.from('hello'),
      amzDate: '20261031T183009Z',
    });

    expect(signed.headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261031\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it('changes the signature when the body, key or clock changes', () => {
    const sign = (key: string, body: string, amzDate: string) =>
      signR2Request(credentials, {
        method: 'PUT',
        key,
        body: Buffer.from(body),
        amzDate,
      }).headers.Authorization;

    const base = sign('a.webp', 'hello', '20261031T183009Z');
    expect(sign('a.webp', 'hello!', '20261031T183009Z')).not.toBe(base);
    expect(sign('b.webp', 'hello', '20261031T183009Z')).not.toBe(base);
    expect(sign('a.webp', 'hello', '20261031T183010Z')).not.toBe(base);
    expect(sign('a.webp', 'hello', '20261031T183009Z')).toBe(base);
  });
});
