function chromeUserAgent() {
  const chrome = process.versions.chrome || '131.0.0.0';
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`;
}

const PRESETS = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    url: 'https://web.whatsapp.com',
    color: '#25D366',
    get userAgent() {
      return chromeUserAgent();
    },
  },
  {
    id: 'gmail',
    name: 'Gmail',
    url: 'https://mail.google.com',
    color: '#EA4335',
  },
  {
    id: 'telegram',
    name: 'Telegram',
    url: 'https://web.telegram.org/k/',
    color: '#2AABEE',
  },
  {
    id: 'discord',
    name: 'Discord',
    url: 'https://discord.com/app',
    color: '#5865F2',
  },
  {
    id: 'slack',
    name: 'Slack',
    url: '',
    color: '#4A154B',
    hasTeamId: true,
    urlTemplate: 'https://{teamId}.slack.com',
    urlInputPrefix: 'https://',
    urlInputSuffix: '.slack.com',
  },
  {
    id: 'mattermost',
    name: 'Mattermost',
    url: '',
    color: '#0058CC',
    hasCustomUrl: true,
  },
  {
    id: 'notion',
    name: 'Notion',
    url: 'https://www.notion.so',
    color: '#000000',
  },
  {
    id: 'github',
    name: 'GitHub',
    url: 'https://github.com',
    color: '#24292F',
  },
  {
    id: 'calendar',
    name: 'Google Calendar',
    url: 'https://calendar.google.com',
    color: '#4285F4',
  },
  {
    id: 'drive',
    name: 'Google Drive',
    url: 'https://drive.google.com',
    color: '#0F9D58',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    url: 'https://open.spotify.com',
    color: '#1DB954',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    url: 'https://www.linkedin.com',
    color: '#0A66C2',
  },
  {
    id: 'custom',
    name: 'Custom URL',
    url: '',
    color: '#6B7280',
    hasCustomUrl: true,
  },
];

/**
 * Resolve service URL from preset + add-service payload.
 * @returns {string}
 */
function resolvePresetUrl(preset, payload = {}) {
  if (!preset) return String(payload.url || '').trim();
  if (preset.hasTeamId && preset.urlTemplate) {
    const teamId = String(payload.teamId || '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\.slack\.com.*$/i, '')
      .replace(/\/$/, '');
    const safe = teamId.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safe) return '';
    return preset.urlTemplate.replace('{teamId}', safe);
  }
  if (preset.hasCustomUrl || preset.id === 'custom') {
    return String(payload.url || '').trim();
  }
  return String(payload.url || preset.url || '').trim();
}

module.exports = { PRESETS, chromeUserAgent, resolvePresetUrl };
