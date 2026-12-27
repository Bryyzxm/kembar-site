import { fail } from './accounts.js';
export async function releases(env) {
  if (!env.INSTALLERS) return [];
  const manifest = await env.INSTALLERS.get('public/releases.json');
  if (!manifest) return [];
  let versions;
  try {
    versions = await manifest.json();
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw error;
  }
  if (!Array.isArray(versions)) return [];
  const result = [];
  for (const item of versions) {
    if (!item || typeof item !== 'object') continue;
    const { file, version, platform, sha256, released, requirements, size, checks } = item;
    if (platform !== 'macos' && platform !== 'windows') continue;
    const format = platform === 'macos' ? /\.(dmg|zip)$/ : /\.(exe|msi)$/;
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) continue;
    if (
      typeof file !== 'string' ||
      !file.startsWith('Kembar-' + version + '-') ||
      !/^Kembar-[\w.-]+$/.test(file) ||
      !format.test(file)
    )
      continue;
    if (
      typeof sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(sha256) ||
      !Number.isSafeInteger(size) ||
      size <= 0
    )
      continue;
    if (
      typeof released !== 'string' ||
      !Number.isFinite(Date.parse(released)) ||
      typeof requirements !== 'string' ||
      !requirements.trim()
    )
      continue;
    const required = [
      'signed',
      'cleanInstall',
      'redistribution',
      'onboarding',
      'export',
      'payment',
      'reviewed',
      platform === 'macos' ? 'notarized' : 'windowsHardware',
    ];
    if (!required.every((key) => checks?.[key] === true)) continue;
    const meta = await env.INSTALLERS.head('public/' + file);
    if (meta?.size === size && meta.customMetadata?.sha256 === sha256)
      result.push({ file, version, platform, sha256, released, requirements, size });
  }
  return result;
}
export async function download(env, name) {
  const file = (await releases(env)).find((v) => v.file === name);
  if (!file) fail(404, 'not_available');
  const object = await env.INSTALLERS.get('public/' + file.file);
  if (!object || object.size !== file.size || object.customMetadata?.sha256 !== file.sha256)
    fail(404, 'not_available');
  return new Response(object.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + file.file + '"',
      'Content-Length': String(file.size),
      'X-Checksum-Sha256': file.sha256,
    },
  });
}
