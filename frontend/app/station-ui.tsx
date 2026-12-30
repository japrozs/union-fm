export function Wordmark() {
  return <h1><img src="/logo.svg" width={162} alt="union.live" /></h1>;
}

export function ChannelName() {
  return <span className="channel">&quot;CHANNEL 01&quot;</span>;
}

export function LiveBadge() {
  return <span className="badge"><span>LIVE</span></span>;
}

export function displayName(value: string) {
  if (value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/(^|[\s(\[/-])\p{L}/gu, match => match.toUpperCase());
}

