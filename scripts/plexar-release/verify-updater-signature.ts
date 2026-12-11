/**
 * Verifies a Plexar Harness release the way an already-installed copy does, before anything is
 * published. The desktop app installs the file at the manifest's `url` only when `signature`
 * verifies against `plugins.updater.pubkey` in `apps/plexar-desktop/src-tauri/tauri.conf.json`, so
 * a signature made with a key that build does not carry leaves every installed copy unable to
 * update, with no symptom until the manifest is already live.
 *
 * `tauri signer sign` exiting zero does not establish that: it proves a signature was produced, not
 * that this app trusts the key that produced it. This check closes that gap by verifying the
 * signature bytes against the configured public key.
 *
 * Every input is an argument. Nothing is read from a fixed path, so the same code verifies a local
 * build and, given a downloaded installer and manifest, the objects a real client fetches from the
 * CDN. A verifier that read its own locations could only ever speak for the local tree.
 *
 * Usage:
 *   node --import tsx/esm scripts/plexar-release/verify-updater-signature.ts
 *     --exe <installer> --manifest <latest.json> --conf <tauri.conf.json>
 */
import { createHash, createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * DER SubjectPublicKeyInfo prefix for a raw Ed25519 public key, so Node's verifier accepts the
 * 32 bytes minisign carries. `302a300506032b6570032100` is the fixed AlgorithmIdentifier for
 * id-Ed25519 followed by a 33-byte BIT STRING header.
 */
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

/** Minisign's two-line format: an untrusted comment, then the base64 payload. */
function payload(text: string, label: string): Buffer {
  const line = text.split('\n')[1]
  if (line === undefined || line.trim() === '') throw new Error(`${label} has no base64 payload on its second line`)
  return Buffer.from(line.trim(), 'base64')
}

/** The parts of a minisign signature this check reads. */
export interface ParsedSignature {
  /** `ED` when the signature covers a BLAKE2b-512 digest, `Ed` when it covers the file itself. */
  algorithm: string
  /** The signing key's 8-byte id, hex encoded. */
  keyId: string
  /** The 64 Ed25519 signature bytes. */
  signature: Buffer
  /** The file name recorded in the trusted comment, when the signature carries one. */
  signedFileName: string | undefined
}

/**
 * Parse the base64 signature string a Tauri updater manifest carries.
 * @param signatureField - the manifest's `platforms['windows-x86_64'].signature`, base64 of the
 *   whole minisign file.
 * @returns the algorithm, key id, signature bytes and the trusted comment's file name.
 */
export function parseSignature(signatureField: string): ParsedSignature {
  const text = Buffer.from(signatureField, 'base64').toString()
  const bytes = payload(text, 'signature')
  if (bytes.length < 74) throw new Error(`signature is ${bytes.length} bytes, expected at least 74`)
  const trusted = /^trusted comment:.*?\bfile:(.*)$/m.exec(text)
  return {
    algorithm: bytes.subarray(0, 2).toString(),
    keyId: bytes.subarray(2, 10).toString('hex'),
    signature: bytes.subarray(10, 74),
    signedFileName: trusted?.[1]?.trim(),
  }
}

/**
 * Parse the base64 public key the app ships in `plugins.updater.pubkey`.
 * @param pubkeyField - that field's value, base64 of the whole minisign public-key file.
 * @returns the key's 8-byte id, hex encoded, and its 32 Ed25519 bytes.
 */
export function parsePublicKey(pubkeyField: string): { keyId: string; key: Buffer } {
  const bytes = payload(Buffer.from(pubkeyField, 'base64').toString(), 'public key')
  if (bytes.length < 42) throw new Error(`public key is ${bytes.length} bytes, expected at least 42`)
  return { keyId: bytes.subarray(2, 10).toString('hex'), key: bytes.subarray(10, 42) }
}

/** What the check establishes about one release. */
export interface VerificationResult {
  algorithm: string
  signatureKeyId: string
  pubkeyKeyId: string
  /** Whether the signature was made by the key this app trusts. */
  keyIdsMatch: boolean
  /** Whether the signature verifies over the installer's bytes. */
  valid: boolean
  /** The installer's SHA-256, for comparison with a published copy. */
  sha256: string
  /** The manifest's version, and the file names the manifest and signature name. */
  version: string
  urlFileName: string
  signedFileName: string | undefined
  /** Whether the signature, the manifest URL and the version agree on one file name. */
  fileNamesAgree: boolean
}

/** The manifest fields this check reads, as {@link parseManifest} validates them. */
export interface ReleaseManifest {
  version: string
  platforms: { 'windows-x86_64': { signature: string; url: string } }
}

/**
 * Validate a `latest.json` read from disk or fetched from the CDN. A file is an untrusted boundary,
 * so the fields are checked here once rather than asserted at each use.
 * @param text - the manifest's JSON text.
 * @returns the validated manifest.
 */
export function parseManifest(text: string): ReleaseManifest {
  const parsed: unknown = JSON.parse(text)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('manifest is not a JSON object')
  const { version, platforms } = parsed as { version?: unknown; platforms?: unknown }
  if (typeof version !== 'string' || version === '') throw new Error('manifest has no version')
  if (typeof platforms !== 'object' || platforms === null) throw new Error('manifest has no platforms')
  const entry = (platforms as Record<string, unknown>)['windows-x86_64']
  if (typeof entry !== 'object' || entry === null) throw new Error('manifest has no windows-x86_64 platform entry')
  const { signature, url } = entry as { signature?: unknown; url?: unknown }
  if (typeof signature !== 'string' || signature === '') throw new Error('windows-x86_64 entry has no signature')
  if (typeof url !== 'string' || url === '') throw new Error('windows-x86_64 entry has no url')
  return { version, platforms: { 'windows-x86_64': { signature, url } } }
}

/**
 * Read `plugins.updater.pubkey` out of a Tauri config read from disk.
 * @param text - the config's JSON text.
 * @returns the base64 public-key field.
 */
export function parseConfigPubkey(text: string): string {
  const parsed: unknown = JSON.parse(text)
  const pubkey = (parsed as { plugins?: { updater?: { pubkey?: unknown } } }).plugins?.updater?.pubkey
  if (typeof pubkey !== 'string' || pubkey === '') throw new Error('config has no plugins.updater.pubkey')
  return pubkey
}

/**
 * Verify one release's signature against the public key the app carries.
 * @param installer - the installer's bytes.
 * @param manifest - the validated `latest.json`.
 * @param pubkeyField - `plugins.updater.pubkey` from the Tauri config.
 * @returns what was established; `valid` and `keyIdsMatch` are the two that must both hold.
 */
export function verifyRelease(installer: Buffer, manifest: ReleaseManifest, pubkeyField: string): VerificationResult {
  const platform = manifest.platforms['windows-x86_64']
  const parsed = parseSignature(platform.signature)
  const { keyId: pubkeyKeyId, key } = parsePublicKey(pubkeyField)

  // `ED` signs a BLAKE2b-512 digest of the file; `Ed` signs the file itself. Hashing the wrong one
  // fails verification, so the algorithm byte pair decides which message is checked.
  if (parsed.algorithm !== 'ED' && parsed.algorithm !== 'Ed') throw new Error(`unknown signature algorithm ${JSON.stringify(parsed.algorithm)}`)
  const message = parsed.algorithm === 'ED' ? createHash('blake2b512').update(installer).digest() : installer

  const urlFileName = platform.url.split('/').pop() ?? ''
  return {
    algorithm: parsed.algorithm,
    signatureKeyId: parsed.keyId,
    pubkeyKeyId,
    keyIdsMatch: parsed.keyId === pubkeyKeyId,
    valid: verify(null, message, createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, key]), format: 'der', type: 'spki' }), parsed.signature),
    sha256: createHash('sha256').update(installer).digest('hex'),
    version: manifest.version,
    urlFileName,
    signedFileName: parsed.signedFileName,
    fileNamesAgree:
      urlFileName === `PlexarHarness_${manifest.version}_x64-setup.exe` &&
      (parsed.signedFileName === undefined || parsed.signedFileName === urlFileName),
  }
}

/**
 * Render the result as the lines the command prints.
 * @param result - what {@link verifyRelease} established.
 * @returns the report text.
 */
export function format(result: VerificationResult): string {
  const hashed = result.algorithm === 'ED' ? 'BLAKE2b-512 digest' : 'file bytes'
  return [
    `version          ${result.version}`,
    `installer        ${result.urlFileName}`,
    `sha256           ${result.sha256}`,
    `algorithm        ${result.algorithm} (signs the ${hashed})`,
    `signature key id ${result.signatureKeyId}`,
    `app pubkey id    ${result.pubkeyKeyId}`,
    `key ids match    ${result.keyIdsMatch}`,
    `file names agree ${result.fileNamesAgree}${result.signedFileName ? ` (signed: ${result.signedFileName})` : ''}`,
    `SIGNATURE VALID  ${result.valid}`,
  ].join('\n') + '\n'
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isMain) {
  const args = process.argv.slice(2)
  const value = (flag: string): string => {
    const index = args.indexOf(flag)
    if (index < 0 || args[index + 1] === undefined) throw new Error(`missing ${flag}`)
    return args[index + 1] as string
  }
  try {
    const result = verifyRelease(
      readFileSync(value('--exe')),
      parseManifest(readFileSync(value('--manifest'), 'utf8')),
      parseConfigPubkey(readFileSync(value('--conf'), 'utf8')),
    )
    process.stdout.write(format(result))
    if (!result.valid || !result.keyIdsMatch) {
      process.stderr.write('verify-updater-signature: this release would be REFUSED by an installed copy; do not publish it\n')
      process.exitCode = 1
    } else if (!result.fileNamesAgree) {
      process.stderr.write('verify-updater-signature: the version, the manifest URL and the signature do not name one file\n')
      process.exitCode = 1
    }
  } catch (error) {
    process.stderr.write(`verify-updater-signature: ${(error as Error).message}\n`)
    process.exitCode = 1
  }
}
