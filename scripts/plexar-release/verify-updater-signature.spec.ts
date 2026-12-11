import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { format, parseConfigPubkey, parseManifest, parsePublicKey, parseSignature, verifyRelease } from './verify-updater-signature.ts'

/** A minisign file is an untrusted comment line, the base64 payload, then optional trailer lines. */
function minisignFile(payload: Buffer, trailer: string[] = []): string {
  return ['untrusted comment: test', payload.toString('base64'), ...trailer].join('\n') + '\n'
}

/** Build a key pair plus the base64 `pubkey` field the Tauri config carries. */
function keyPair(keyId: Buffer) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)
  const pubkeyField = Buffer.from(minisignFile(Buffer.concat([Buffer.from('Ed'), keyId, raw]))).toString('base64')
  return { privateKey, pubkeyField }
}

/** Sign `installer` into the base64 signature field a manifest carries. */
function signatureField(
  installer: Buffer,
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'],
  keyId: Buffer,
  { algorithm = 'ED', signedFileName = 'PlexarHarness_1.2.3_x64-setup.exe' }: { algorithm?: string; signedFileName?: string } = {},
) {
  const message = algorithm === 'ED' ? createHash('blake2b512').update(installer).digest() : installer
  const bytes = Buffer.concat([Buffer.from(algorithm), keyId, sign(null, message, privateKey)])
  return Buffer.from(minisignFile(bytes, [`trusted comment: timestamp:1796936148\tfile:${signedFileName}`, 'cnBz'])).toString('base64')
}

function manifestFor(signature: string, version = '1.2.3', fileName = `PlexarHarness_${version}_x64-setup.exe`) {
  return { version, platforms: { 'windows-x86_64': { signature, url: `https://downloads.plexar.tech/harness/windows/${fileName}` } } }
}

const KEY_ID = Buffer.from('2c460ba3d8887f41', 'hex')
const INSTALLER = Buffer.from('installer bytes, standing in for 132 MB of NSIS')

describe('verifyRelease', () => {
  it('accepts a release signed by the key the app carries', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const result = verifyRelease(INSTALLER, manifestFor(signatureField(INSTALLER, privateKey, KEY_ID)), pubkeyField)
    expect(result.valid).toBe(true)
    expect(result.keyIdsMatch).toBe(true)
    expect(result.fileNamesAgree).toBe(true)
    expect(result.algorithm).toBe('ED')
    expect(result.signatureKeyId).toBe('2c460ba3d8887f41')
    expect(result.sha256).toBe(createHash('sha256').update(INSTALLER).digest('hex'))
  })

  it('refuses a signature made by a key the app does not carry', () => {
    // The failure this check exists for: signing succeeded, so the build looks clean, but every
    // installed copy would reject the update because it trusts a different key.
    const signer = keyPair(KEY_ID)
    const shipped = keyPair(KEY_ID)
    const result = verifyRelease(INSTALLER, manifestFor(signatureField(INSTALLER, signer.privateKey, KEY_ID)), shipped.pubkeyField)
    expect(result.valid).toBe(false)
    expect(result.keyIdsMatch).toBe(true)
  })

  it('reports a key id mismatch when the signature names a different key', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const other = Buffer.from('0000000000000001', 'hex')
    const result = verifyRelease(INSTALLER, manifestFor(signatureField(INSTALLER, privateKey, other)), pubkeyField)
    expect(result.keyIdsMatch).toBe(false)
    expect(result.pubkeyKeyId).toBe('2c460ba3d8887f41')
    expect(result.signatureKeyId).toBe('0000000000000001')
  })

  it('refuses a signature over different bytes than the installer published', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const signature = signatureField(Buffer.from('an earlier build'), privateKey, KEY_ID)
    expect(verifyRelease(INSTALLER, manifestFor(signature), pubkeyField).valid).toBe(false)
  })

  it('verifies an unhashed `Ed` signature over the file itself', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const signature = signatureField(INSTALLER, privateKey, KEY_ID, { algorithm: 'Ed' })
    const result = verifyRelease(INSTALLER, manifestFor(signature), pubkeyField)
    expect(result.algorithm).toBe('Ed')
    expect(result.valid).toBe(true)
  })

  it('rejects an algorithm it cannot interpret rather than guessing the message', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const signature = signatureField(INSTALLER, privateKey, KEY_ID, { algorithm: 'ZZ' })
    expect(() => verifyRelease(INSTALLER, manifestFor(signature), pubkeyField)).toThrow(/unknown signature algorithm/)
  })

  it('reports disagreement when the signature names a different file than the manifest serves', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const signature = signatureField(INSTALLER, privateKey, KEY_ID, { signedFileName: 'PlexarHarness_1.2.2_x64-setup.exe' })
    const result = verifyRelease(INSTALLER, manifestFor(signature), pubkeyField)
    expect(result.valid).toBe(true)
    expect(result.fileNamesAgree).toBe(false)
  })

  it('reports disagreement when the manifest URL does not match its own version', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const signature = signatureField(INSTALLER, privateKey, KEY_ID, { signedFileName: 'PlexarHarness_9.9.9_x64-setup.exe' })
    const result = verifyRelease(INSTALLER, manifestFor(signature, '1.2.3', 'PlexarHarness_9.9.9_x64-setup.exe'), pubkeyField)
    expect(result.fileNamesAgree).toBe(false)
  })
})

describe('parsing', () => {
  it('reads the algorithm, key id and trusted comment file name', () => {
    const { privateKey } = keyPair(KEY_ID)
    const parsed = parseSignature(signatureField(INSTALLER, privateKey, KEY_ID))
    expect(parsed.algorithm).toBe('ED')
    expect(parsed.keyId).toBe('2c460ba3d8887f41')
    expect(parsed.signedFileName).toBe('PlexarHarness_1.2.3_x64-setup.exe')
    expect(parsed.signature).toHaveLength(64)
  })

  it('rejects a truncated signature and a truncated public key', () => {
    const short = Buffer.from(minisignFile(Buffer.alloc(20))).toString('base64')
    expect(() => parseSignature(short)).toThrow(/expected at least 74/)
    expect(() => parsePublicKey(short)).toThrow(/expected at least 42/)
  })

  it('rejects a file with no base64 payload line', () => {
    expect(() => parseSignature(Buffer.from('untrusted comment: only\n').toString('base64'))).toThrow(/no base64 payload/)
  })
})

describe('format', () => {
  it('prints the verdict and the hash without printing the signature', () => {
    const { privateKey, pubkeyField } = keyPair(KEY_ID)
    const result = verifyRelease(INSTALLER, manifestFor(signatureField(INSTALLER, privateKey, KEY_ID)), pubkeyField)
    const text = format(result)
    expect(text).toMatch(/SIGNATURE VALID {2}true/)
    expect(text).toMatch(/signs the BLAKE2b-512 digest/)
    expect(text).toContain(result.sha256)
  })
})

describe('parseManifest and parseConfigPubkey', () => {
  it('accepts a well-formed manifest and config', () => {
    const manifest = parseManifest(JSON.stringify(manifestFor('c2ln')))
    expect(manifest.version).toBe('1.2.3')
    expect(manifest.platforms['windows-x86_64'].url).toMatch(/PlexarHarness_1\.2\.3_x64-setup\.exe$/)
    expect(parseConfigPubkey(JSON.stringify({ plugins: { updater: { pubkey: 'cHVi' } } }))).toBe('cHVi')
  })

  it('names the missing field rather than failing later with an unsafe read', () => {
    expect(() => parseManifest('[]')).toThrow(/not a JSON object/)
    expect(() => parseManifest('{}')).toThrow(/no version/)
    expect(() => parseManifest('{"version":"1.2.3"}')).toThrow(/no platforms/)
    expect(() => parseManifest('{"version":"1.2.3","platforms":{}}')).toThrow(/no windows-x86_64/)
    expect(() => parseManifest('{"version":"1.2.3","platforms":{"windows-x86_64":{"url":"u"}}}')).toThrow(/no signature/)
    expect(() => parseManifest('{"version":"1.2.3","platforms":{"windows-x86_64":{"signature":"s"}}}')).toThrow(/no url/)
    expect(() => parseConfigPubkey('{}')).toThrow(/no plugins\.updater\.pubkey/)
    expect(() => parseConfigPubkey('{"plugins":{"updater":{}}}')).toThrow(/no plugins\.updater\.pubkey/)
  })
})
