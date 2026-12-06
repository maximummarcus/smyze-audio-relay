// Returns the ICE servers (STUN + TURN relay) the page uses to connect the
// computer and the phone across different networks.
//
// Set ONE of these in the Vercel project's environment variables:
//   CF_TURN_KEY_ID + CF_TURN_KEY_TOKEN   Cloudflare Realtime TURN key (ID + secret)
//   METERED_API_KEY                      Metered / Open Relay key (optional METERED_DOMAIN)
// With neither set, it falls back to STUN only (works when a direct connection is possible).

const FALLBACK = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

function dropPort53(servers) {
  // Browsers block or time out on port 53, so leave those URLs out.
  return servers
    .map((s) => ({ ...s, urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) }))
    .filter((s) => s.urls.length);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const env = (k) => (process.env[k] || '').trim(); // values pasted via CLI can carry a trailing newline
  const CF_TURN_KEY_ID = env('CF_TURN_KEY_ID');
  const CF_TURN_KEY_TOKEN = env('CF_TURN_KEY_TOKEN');
  const METERED_API_KEY = env('METERED_API_KEY');
  const METERED_DOMAIN = env('METERED_DOMAIN');

  try {
    if (CF_TURN_KEY_ID && CF_TURN_KEY_TOKEN) {
      const r = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${CF_TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl: 86400 }),
        }
      );
      if (r.ok) {
        const j = await r.json();
        const servers = Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers];
        return res.status(200).json({ iceServers: dropPort53(servers), relay: true, provider: 'cloudflare' });
      }
    }

    if (METERED_API_KEY) {
      const domain = METERED_DOMAIN || 'openrelayproject.metered.ca';
      const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`);
      if (r.ok) {
        const servers = await r.json();
        if (Array.isArray(servers) && servers.length) {
          return res.status(200).json({ iceServers: dropPort53(servers), relay: true, provider: 'metered' });
        }
      }
    }
  } catch (e) {
    // fall through to STUN only
  }

  return res.status(200).json({ iceServers: FALLBACK, relay: false, provider: 'none' });
};
