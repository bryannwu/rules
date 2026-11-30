// 节点出入口 & YouTube 流媒体出口 IP 检测（Surge Panel）
// 兼容 Surge iOS & Surge Mac，仅在手动点击面板刷新按钮时触发，不自动后台轮询。
// 原理：
// 1. 并行发出主出口 GeoIP 探针与不指定策略的 YouTube 探针（走真实 [Rule] 分流规则）；
// 2. 通过 $httpAPI 读取 /v1/requests/recent 定位两次探针各自命中的叶子节点与真实拨号入口 IP；
// 3. 若 YouTube 命中同一叶子节点则直接复用主出口结果，若分流至独立节点或直连则以 policy 参数查询其独立出口 IP。

const CACHE_KEY = 'bryannwu.node_entry_exit_ip.cache.v2';
const REQUEST_TIMEOUT_SEC = 4.5;
const YT_PROBE_TIMEOUT_SEC = 5;
const YT_PROBE_HOST = 'www.youtube.com';

const INITIAL_PANEL = {
  title: '节点出入口',
  content: '点击刷新按钮 ↻ 检测当前节点',
  icon: 'network',
  'icon-color': '#007AFF'
};

const PROVIDERS = [
  {
    name: 'ip-api',
    host: 'ip-api.com',
    exitUrl: nonce => `http://ip-api.com/json/?lang=zh-CN&_=${encodeURIComponent(nonce)}`,
    ipUrl: ip => `http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN`,
    parse(data) {
      if (!data || data.status !== 'success' || !data.query) return null;
      return {
        ip: String(data.query).trim(),
        countryCode: data.countryCode || '',
        country: data.country || '',
        region: data.regionName || '',
        city: data.city || '',
        isp: data.isp || '',
        org: data.org || '',
        asn: data.as || '',
        domain: '',
        source: 'ip-api'
      };
    }
  },
  {
    name: 'ipwho.is',
    host: 'ipwho.is',
    exitUrl: nonce => `https://ipwho.is/?lang=zh-CN&_=${encodeURIComponent(nonce)}`,
    ipUrl: ip => `https://ipwho.is/${encodeURIComponent(ip)}?lang=zh-CN`,
    parse(data) {
      if (!data || data.success !== true || !data.ip) return null;
      const conn = data.connection || {};
      return {
        ip: String(data.ip).trim(),
        countryCode: data.country_code || '',
        country: data.country || '',
        region: data.region || '',
        city: data.city || '',
        isp: conn.isp || '',
        org: conn.org || '',
        asn: conn.asn ? `AS${conn.asn}` : '',
        domain: conn.domain || '',
        source: 'ipwho.is'
      };
    }
  },
  {
    name: 'geojs',
    host: 'get.geojs.io',
    exitUrl: nonce => `https://get.geojs.io/v1/ip/geo.json?_=${encodeURIComponent(nonce)}`,
    ipUrl: ip => `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(ip)}.json`,
    parse(data) {
      if (!data || !data.ip) return null;
      return {
        ip: String(data.ip).trim(),
        countryCode: data.country_code || '',
        country: data.country || '',
        region: data.region || '',
        city: data.city || '',
        isp: data.organization_name || '',
        org: data.organization || '',
        asn: data.asn ? `AS${data.asn}` : '',
        domain: '',
        source: 'geojs'
      };
    }
  }
];

const ISP_RULES = [
  [/\b(aliyun|alibaba|alicloud|as37963|as45102)\b/i, '阿里云'],
  [/\b(tencent|as45090|as132203)\b/i, '腾讯云'],
  [/\b(huawei|as55990|as136907)\b/i, '华为云'],
  [/\b(chunghwa|hinet|as3462)\b|hinet\.net/i, 'HiNet'],
  [/\b(topway|as17962)\b/i, '天威视讯'],
  [/\b(china\s*telecom|chinanet|ctexcel|as4134|as4809)\b/i, '中国电信'],
  [/\b(china\s*unicom|china169|as4837|as9929|as10099)\b/i, '中国联通'],
  [/\b(china\s*mobile|cmnet|as9808|as58453)\b/i, '中国移动'],
  [/\b(cloudflare|as13335)\b/i, 'Cloudflare'],
  [/\b(amazon|aws|as16509|as14618)\b/i, 'AWS'],
  [/\b(google|as15169|as396982)\b/i, 'Google'],
  [/\b(microsoft|azure|as8075)\b/i, 'Azure'],
  [/\b(oracle|as31898)\b/i, 'Oracle'],
  [/\b(digitalocean|as14061)\b/i, 'DigitalOcean'],
  [/\b(vultr|choopa|as20473)\b/i, 'Vultr'],
  [/\b(linode|akamai|as63949)\b/i, 'Akamai'],
  [/\b(hetzner|as24940)\b/i, 'Hetzner'],
  [/\b(ovh|as16276)\b/i, 'OVH'],
  [/\b(dmit|as906)\b/i, 'DMIT'],
  [/\b(verizon|as701|as702|as703|as22394)\b/i, 'Verizon'],
  [/(?:\bat&t\b|\bas7018\b)/i, 'AT&T'],
  [/\b(comcast|xfinity|as7922)\b/i, 'Comcast'],
  [/\b(cogent|as174)\b/i, 'Cogent'],
  [/\b(zenlayer|as21859)\b/i, 'Zenlayer'],
  [/\b(xtom|as3258|as9312)\b/i, 'xTom'],
  [/\b(racknerd|as36352)\b/i, 'RackNerd'],
  [/\b(bandwagon|it7|as25820)\b/i, 'IT7'],
  [/\b(misaka|as57695)\b/i, 'Misaka'],
  [/\b(pccw|hkt|as4760|as3491)\b/i, 'PCCW'],
  [/\b(hkbn|as9269)\b/i, 'HKBN'],
  [/\b(softbank|as17676)\b/i, 'SoftBank'],
  [/\b(kddi|as2516)\b/i, 'KDDI'],
  [/\b(ntt|as2914|as4713)\b/i, 'NTT'],
  [/\b(singtel|as7473|as3758)\b/i, 'Singtel']
];

function countryCodeToFlag(code) {
  let cc = String(code || '').trim().toUpperCase();
  if (cc === 'UK') cc = 'GB';
  if (!/^[A-Z]{2}$/.test(cc)) return '🌐';
  return String.fromCodePoint(
    0x1F1E6 + (cc.charCodeAt(0) - 65),
    0x1F1E6 + (cc.charCodeAt(1) - 65)
  );
}

function isValidIPv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every(p => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidIPv6(ip) {
  if (!ip || ip.indexOf(':') === -1) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(ip)) return false;
  if ((ip.match(/::/g) || []).length > 1) return false;
  return ip.split(':').length >= 3;
}

function normalizeIP(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw.trim();
  // 去掉 Surge 附带标签，例如 "203.0.113.10 (Proxy)"
  s = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
  // 去掉首尾括号与端口，例如 "[2001:db8::1]:443" 或 "203.0.113.10:443"
  const bracketMatch = s.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    s = bracketMatch[1];
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(s)) {
    s = s.replace(/:\d+$/, '');
  }
  // 去掉 IPv6 作用域后缀（如 fe80::1%en0）
  s = s.replace(/%[a-zA-Z0-9._-]+$/, '');
  // IPv4-mapped IPv6 -> 纯 IPv4
  const mapped = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) s = mapped[1];

  if (isValidIPv4(s)) return s;
  if (isValidIPv6(s)) return s.toLowerCase();
  return null;
}

function classifyPrivateIP(ip) {
  if (!ip) return null;
  if (isValidIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 127) return '本机代理';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return '局域网代理';
    if (a === 100 && b >= 64 && b <= 127) return '内网组网代理';
    if (a === 169 && b === 254) return '链路本地代理';
    if (a === 198 && (b === 18 || b === 19)) return '虚拟网卡代理';
    if (a === 0) return '本地代理';
    return null;
  }
  const low = ip.toLowerCase();
  if (low === '::1') return '本机代理';
  if (/^(fc|fd)[0-9a-f]{0,2}:/.test(low)) return '局域网代理';
  if (/^fe[89ab][0-9a-f]:/.test(low)) return '链路本地代理';
  return null;
}

function cleanPlace(geo) {
  const pick = [geo.city, geo.region, geo.country].find(v => v && String(v).trim());
  if (!pick) return '';
  let place = String(pick).trim().replace(/臺/g, '台');
  // 精简常见中文市级后缀：广州市 -> 广州、台北市 -> 台北
  if (/^[\u4e00-\u9fa5]{2,5}市$/.test(place)) {
    place = place.slice(0, -1);
  }
  return place;
}

function cleanISP(geo) {
  const combined = [geo.asn, geo.isp, geo.org, geo.domain].filter(Boolean).join(' ');
  for (const [pattern, label] of ISP_RULES) {
    if (pattern.test(combined)) return label;
  }
  let raw = String(geo.isp || geo.org || '').trim();
  if (!raw && geo.asn) {
    raw = String(geo.asn).replace(/^AS\d+\s*/i, '').trim();
  }
  raw = raw
    .replace(/^AS\d+\s+/i, '')
    .replace(/\b(Co\.,?\s*Ltd\.?|Private Limited|Pte\.?\s*Ltd\.?|Limited|Ltd\.?|Inc\.?|LLC|Corp\.?|Corporation|GmbH|B\.V\.|S\.A\.)\b/gi, '')
    .replace(/[,.\s]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (raw.length > 18) raw = raw.slice(0, 17).trim() + '…';
  return raw;
}

function formatGeoLine(prefix, geo, extraTag) {
  const flag = countryCodeToFlag(geo.countryCode);
  const place = cleanPlace(geo);
  const isp = cleanISP(geo);
  const meta = extraTag || [place, isp].filter(Boolean).join(' ');
  return meta ? `${prefix}：${flag} ${geo.ip} · ${meta}` : `${prefix}：${flag} ${geo.ip}`;
}

function shortErrorReason(err) {
  const msg = String((err && err.message) || err || '').trim();
  if (!msg) return '请求失败';
  if (/timeout|timed out|-1001/i.test(msg)) return '超时';
  if (/dns|hostname|cannot find host|-1003/i.test(msg)) return 'DNS 失败';
  if (/refused|could not connect|-1004/i.test(msg)) return '连接被拒';
  if (/reset|eof|closed|lost|-1005/i.test(msg)) return '连接中断';
  if (/ssl|tls|cert|-120\d/i.test(msg)) return 'TLS 错误';
  if (/offline|not connected|-1009/i.test(msg)) return '网络不可用';
  if (/policy/i.test(msg)) return '策略不可用';
  if (/出口\s*IP\s*接口均不可用/i.test(msg)) return '出口查询失败';
  return msg.length > 16 ? msg.slice(0, 15).trim() + '…' : msg;
}

function extractPolicyName(req) {
  if (!req) return '';
  const direct = String(req.policyName || req.originalPolicyName || '').trim();
  if (direct) return direct;
  const notes = Array.isArray(req.notes) ? req.notes : [];
  for (const line of notes) {
    const m = String(line).match(/Policy decision path:\s*(.+)$/i);
    if (m) {
      const hops = m[1].split('->').map(s => s.trim()).filter(Boolean);
      if (hops.length) return hops[hops.length - 1];
    }
    const d = String(line).match(/(?:\[HTTP\]|\[Rule\])\s+Use policy:\s*(.+)$/i);
    if (d) return d[1].trim();
  }
  return '';
}

function isDirectRequest(req, policyName) {
  const p = String(policyName || '').trim().toUpperCase();
  if (p === 'DIRECT') return true;
  if (req && typeof req.remoteAddress === 'string' && /\(Proxy\)/i.test(req.remoteAddress)) {
    return false;
  }
  const notes = Array.isArray(req && req.notes) ? req.notes : [];
  return notes.some(n => /\[HTTP\]\s+Use policy:\s*DIRECT\b/i.test(String(n)));
}

function isRejectRequest(req, policyName) {
  if (req && req.rejected) return true;
  const p = String(policyName || '').trim().toUpperCase();
  return /^REJECT(?:-|$)/.test(p);
}

function extractEntryIP(req, isDirect) {
  if (!req || isDirect) return null;

  // 优先解析 remoteAddress：即便复用既有连接（notes 无 [Socket]），Surge 仍稳定提供 "203.0.113.10 (Proxy)"
  if (typeof req.remoteAddress === 'string' && req.remoteAddress.trim()) {
    const parsed = normalizeIP(req.remoteAddress);
    if (parsed) return parsed;
  }

  // 回退解析 [Socket] 连接日志（严禁读取 [DNS] 或 [Rule] 目标解析 IP）
  const notes = Array.isArray(req.notes) ? req.notes : [];
  const socketPatterns = [
    /\[Socket\]\s+Connected to address\s+(\[?[0-9a-fA-F:.]+\]?)/i,
    /\[Socket\]\s+Connecting with address:\s*(\[?[0-9a-fA-F:.]+\]?)/i,
    /\[Socket\]\s+Use the last successful address:\s*(\[?[0-9a-fA-F:.]+\]?)/i
  ];
  for (const pattern of socketPatterns) {
    for (let i = notes.length - 1; i >= 0; i--) {
      const m = String(notes[i]).match(pattern);
      if (m) {
        const parsed = normalizeIP(m[1]);
        if (parsed) return parsed;
      }
    }
  }
  return null;
}

function findProbeRequest(requests, nonce, providerHost, startedAtSec, options) {
  if (!Array.isArray(requests) || !requests.length) return null;
  const opts = options || {};

  // 1. 精确匹配本次请求自带的唯一 nonce（含失败/拦截记录）
  for (const r of requests) {
    if (r && typeof r.URL === 'string' && r.URL.indexOf(nonce) !== -1) {
      return r;
    }
  }

  // 2. 兼容兜底：按探针域名与触发时间窗口匹配最近一条请求
  const candidates = requests.filter(r => {
    if (!r) return false;
    if (!opts.allowFailed && (r.rejected || r.failed)) return false;
    const urlStr = String(r.URL || '');
    const hostStr = String(r.remoteHost || '');
    const hostMatched = urlStr.indexOf(providerHost) !== -1 || hostStr.indexOf(providerHost) !== -1;
    if (!hostMatched) return false;
    if (typeof r.startDate === 'number' && Number.isFinite(startedAtSec)) {
      return r.startDate >= startedAtSec - 3;
    }
    return true;
  });

  if (!candidates.length) return null;

  if (opts.pathHint) {
    const pathCandidates = candidates.filter(r => String(r.URL || '').indexOf(opts.pathHint) !== -1);
    if (pathCandidates.length) {
      pathCandidates.sort((a, b) => (b.startDate || b.id || 0) - (a.startDate || a.id || 0));
      return pathCandidates[0];
    }
  }

  candidates.sort((a, b) => (b.startDate || b.id || 0) - (a.startDate || a.id || 0));
  return candidates[0];
}

function clock(ms) {
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatYouTubeLines(youtube) {
  if (!youtube) return { lines: [], degraded: false };

  if (youtube.status === 'same' && youtube.geo) {
    const tag = youtube.isDirect ? '同主出口（直连）' : '同主节点';
    return {
      lines: [formatGeoLine('YT出口', youtube.geo, tag)],
      degraded: false
    };
  }

  if (youtube.status === 'ok' && youtube.geo) {
    const lines = [formatGeoLine('YT出口', youtube.geo)];
    const ytNodeLabel = youtube.isDirect ? 'DIRECT' : (youtube.policyName || '未知');
    lines.push(`YT节点：${ytNodeLabel}`);
    return { lines, degraded: false };
  }

  if (youtube.status === 'rejected') {
    const rejectLabel = youtube.policyName || 'REJECT';
    return {
      lines: [`YT出口：🚫 规则拦截（${rejectLabel}）`],
      degraded: true
    };
  }

  // status === 'error'
  const reason = youtube.reason || '检测失败';
  if (youtube.sameAsMain) {
    return {
      lines: [`YT出口：⚠️ 检测失败（${reason} · 同主节点）`],
      degraded: true
    };
  }

  const lines = [`YT出口：⚠️ 检测失败（${reason}）`];
  if (youtube.policyName) {
    lines.push(`YT节点：${youtube.isDirect ? 'DIRECT' : youtube.policyName}`);
  }
  return { lines, degraded: true };
}

function renderPanel({ exitGeo, entryGeo, entryIP, policyName, isDirect, youtube, now }) {
  const title = `节点出入口 · ${clock(now)}`;
  const lines = [];
  let color = '#30D158';

  if (isDirect) {
    lines.push(formatGeoLine('入口', exitGeo));
    lines.push(formatGeoLine('出口', exitGeo, '直连（无代理）'));
    lines.push('节点：DIRECT');
    color = '#FF9F0A';
  } else {
    if (entryIP) {
      const privateLabel = classifyPrivateIP(entryIP);
      if (privateLabel) {
        lines.push(`入口：🏠 ${entryIP} · ${privateLabel}`);
      } else if (entryGeo) {
        lines.push(formatGeoLine('入口', entryGeo));
      } else {
        lines.push(`入口：🌐 ${entryIP} · 归属查询失败`);
        color = '#007AFF';
      }
    } else {
      lines.push('入口：🌐 未捕获（未找到请求记录）');
      color = '#007AFF';
    }
    lines.push(formatGeoLine('出口', exitGeo));
    lines.push(`节点：${policyName || '未知'}`);
  }

  const ytFormatted = formatYouTubeLines(youtube);
  if (ytFormatted.lines.length) {
    lines.push(...ytFormatted.lines);
    if (ytFormatted.degraded && color === '#30D158') {
      color = '#FF9F0A';
    }
  }

  return {
    title,
    content: lines.join('\n'),
    icon: 'network',
    'icon-color': color
  };
}

function renderError(message, now) {
  return {
    title: `节点出入口 · ${clock(now)}`,
    content: message,
    icon: 'exclamationmark.triangle.fill',
    'icon-color': '#FF3B30'
  };
}

function httpGetJson(httpGet, url, opts, cb) {
  if (typeof opts === 'function') {
    cb = opts;
    opts = {};
  }
  const reqOpts = {
    url,
    headers: { 'Cache-Control': 'no-cache' },
    timeout: REQUEST_TIMEOUT_SEC
  };
  if (opts && opts.policy) {
    reqOpts.policy = opts.policy;
  }
  httpGet(reqOpts, (error, response, body) => {
    if (error) return cb(new Error(String(error)));
    const status = response && (response.status || response.statusCode);
    if (status !== 200) return cb(new Error(`HTTP ${status || 'ERR'}`));
    try {
      cb(null, JSON.parse(body));
    } catch (e) {
      cb(new Error('JSON parse error'));
    }
  });
}

function orderProviders(preferredProvider) {
  if (!preferredProvider) return PROVIDERS.slice();
  return [preferredProvider, ...PROVIDERS.filter(p => p.name !== preferredProvider.name)];
}

function fetchExitGeo(httpGet, nonce, opts, cb) {
  if (typeof opts === 'function') {
    cb = opts;
    opts = {};
  }
  const options = opts || {};
  const ordered = orderProviders(options.preferredProvider);
  let index = 0;
  let lastErr = null;

  function tryNext() {
    if (index >= ordered.length) {
      return cb(lastErr || new Error('出口 IP 接口均不可用，请稍后重试'));
    }
    const provider = ordered[index++];
    const startedAtSec = Date.now() / 1000;
    httpGetJson(httpGet, provider.exitUrl(nonce), { policy: options.policy }, (err, data) => {
      if (!err) {
        const parsed = provider.parse(data);
        if (parsed && normalizeIP(parsed.ip)) {
          parsed.ip = normalizeIP(parsed.ip);
          return cb(null, { geo: parsed, provider, startedAtSec });
        }
      } else {
        lastErr = err;
      }
      tryNext();
    });
  }
  tryNext();
}

function fetchIPGeo(httpGet, ip, preferredProvider, cb) {
  const ordered = orderProviders(preferredProvider);
  let index = 0;
  function tryNext() {
    if (index >= ordered.length) return cb(null, null);
    const provider = ordered[index++];
    httpGetJson(httpGet, provider.ipUrl(ip), {}, (err, data) => {
      if (!err) {
        const parsed = provider.parse(data);
        if (parsed && normalizeIP(parsed.ip)) {
          parsed.ip = normalizeIP(parsed.ip);
          return cb(null, parsed);
        }
      }
      tryNext();
    });
  }
  tryNext();
}

function probeYouTube(httpGet, nonce, cb) {
  const startedAtSec = Date.now() / 1000;
  const url = `https://${YT_PROBE_HOST}/generate_204?__yt_probe=${encodeURIComponent(nonce)}`;
  // 不传 policy，让 Surge 按用户真实 [Rule] 分流规则评估 www.youtube.com
  httpGet(
    {
      url,
      headers: { 'Cache-Control': 'no-cache' },
      timeout: YT_PROBE_TIMEOUT_SEC
    },
    (error, response) => {
      const status = response && (response.status || response.statusCode);
      const err = error ? new Error(String(error)) : (!status ? new Error('无响应') : null);
      cb({ err, status: status || 0, startedAtSec });
    }
  );
}

function lookupProbeRequest(httpAPI, nonce, providerHost, startedAtSec, delayFn, options, cb) {
  if (typeof options === 'function') {
    cb = options;
    options = {};
  }
  if (typeof httpAPI !== 'function') return cb(null);

  function query(path, next) {
    try {
      httpAPI('GET', path, null, res => {
        const reqs = res && Array.isArray(res.requests) ? res.requests : [];
        next(findProbeRequest(reqs, nonce, providerHost, startedAtSec, options));
      });
    } catch (e) {
      next(null);
    }
  }

  query('/v1/requests/recent', found => {
    if (found) return cb(found);
    query('/v1/requests/active', activeFound => {
      if (activeFound) return cb(activeFound);
      if (typeof delayFn === 'function') {
        delayFn(() => query('/v1/requests/recent', cb), 150);
      } else {
        cb(null);
      }
    });
  });
}

function readCache(store) {
  if (!store || typeof store.read !== 'function') return null;
  try {
    const raw = store.read(CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj.title === 'string' && typeof obj.content === 'string' ? obj : null;
  } catch (e) {
    return null;
  }
}

function writeCache(store, panel) {
  if (!store || typeof store.write !== 'function') return;
  try {
    store.write(JSON.stringify(panel), CACHE_KEY);
  } catch (e) {}
}

function run(deps) {
  const {
    trigger,
    httpGet,
    httpAPI,
    store,
    now = () => Date.now(),
    delay = typeof setTimeout === 'function' ? setTimeout : null,
    done
  } = deps;

  // 双保险：即使某些 Surge 版本触发了 auto-interval，也绝不后台发网络请求
  if (trigger === 'auto-interval') {
    const cached = readCache(store);
    return done(cached || INITIAL_PANEL);
  }

  let finished = false;
  function safeDone(panel, shouldCache) {
    if (finished) return;
    finished = true;
    if (shouldCache) writeCache(store, panel);
    done(panel);
  }

  const ts = now();
  const rand = () => Math.random().toString(36).slice(2, 8);
  const mainNonce = `nee_${ts}_${rand()}`;
  const ytNonce = `ytp_${ts}_${rand()}`;

  let mainStageDone = false;
  let mainData = null;
  let entryGeoDone = false;
  let entryGeo = null;

  let ytProbeDone = false;
  let ytProbeData = null;
  let ytGeoStarted = false;
  let ytGeoDone = false;
  let ytResult = null;

  function maybeFinish() {
    if (finished) return;
    if (mainStageDone && mainData && entryGeoDone && ytGeoDone) {
      const panel = renderPanel({
        exitGeo: mainData.exitGeo,
        entryGeo,
        entryIP: mainData.entryIP,
        policyName: mainData.policyName,
        isDirect: mainData.isDirect,
        youtube: ytResult,
        now: now()
      });
      safeDone(panel, true);
    }
  }

  function maybeStartYouTubeGeo() {
    if (finished || ytGeoStarted || !mainStageDone || !mainData || !ytProbeDone) return;
    ytGeoStarted = true;

    const { ytPolicy, ytIsDirect, ytRejected, ytProbeErr } = ytProbeData;
    const sameAsMain =
      (ytIsDirect && mainData.isDirect) ||
      (Boolean(ytPolicy) &&
        Boolean(mainData.policyName) &&
        ytPolicy === mainData.policyName &&
        ytIsDirect === mainData.isDirect);

    if (ytRejected) {
      ytResult = {
        status: 'rejected',
        policyName: ytPolicy || 'REJECT',
        isDirect: false,
        sameAsMain: false
      };
      ytGeoDone = true;
      return maybeFinish();
    }

    if (ytProbeErr) {
      ytResult = {
        status: 'error',
        policyName: ytPolicy,
        isDirect: ytIsDirect,
        sameAsMain,
        reason: shortErrorReason(ytProbeErr)
      };
      ytGeoDone = true;
      return maybeFinish();
    }

    if (!ytPolicy) {
      ytResult = {
        status: 'error',
        policyName: '',
        isDirect: false,
        sameAsMain: false,
        reason: '未捕获策略'
      };
      ytGeoDone = true;
      return maybeFinish();
    }

    // 与主探针命中同一叶子节点（或同为直连）：直接复用主出口结果，避免冗余网络请求
    if (sameAsMain) {
      ytResult = {
        status: 'same',
        geo: mainData.exitGeo,
        policyName: ytPolicy,
        isDirect: ytIsDirect,
        sameAsMain: true
      };
      ytGeoDone = true;
      return maybeFinish();
    }

    // YouTube 命中独立分流节点或独立直连：指定 policy 查询其真实出口 IP
    const ytGeoNonce = `ytg_${now()}_${rand()}`;
    const targetPolicy = ytIsDirect ? 'DIRECT' : ytPolicy;
    fetchExitGeo(
      httpGet,
      ytGeoNonce,
      { policy: targetPolicy, preferredProvider: mainData.provider },
      (ytGeoErr, ytGeoRes) => {
        if (finished) return;
        if (!ytGeoErr && ytGeoRes && ytGeoRes.geo) {
          ytResult = {
            status: 'ok',
            geo: ytGeoRes.geo,
            policyName: ytPolicy,
            isDirect: ytIsDirect,
            sameAsMain: false
          };
        } else {
          ytResult = {
            status: 'error',
            policyName: ytPolicy,
            isDirect: ytIsDirect,
            sameAsMain: false,
            reason: shortErrorReason(ytGeoErr) || '出口查询失败'
          };
        }
        ytGeoDone = true;
        maybeFinish();
      }
    );
  }

  // 分支 A：主出口探测 -> 提取主节点与拨号入口 IP -> 入口归属查询
  fetchExitGeo(httpGet, mainNonce, {}, (err, exitResult) => {
    if (finished) return;
    if (err || !exitResult) {
      return safeDone(renderError(err ? err.message : '检测失败，请重试', now()), false);
    }

    const { geo: exitGeo, provider, startedAtSec } = exitResult;

    lookupProbeRequest(httpAPI, mainNonce, provider.host, startedAtSec, delay, {}, req => {
      if (finished) return;
      const policyName = extractPolicyName(req);
      const isDirect = isDirectRequest(req, policyName);
      const entryIP = extractEntryIP(req, isDirect);

      mainData = { exitGeo, provider, policyName, isDirect, entryIP };
      mainStageDone = true;

      // 主策略就绪后立即推进 YouTube 分支（与入口 GeoIP 并行）
      maybeStartYouTubeGeo();

      if (isDirect || !entryIP || classifyPrivateIP(entryIP)) {
        entryGeo = null;
        entryGeoDone = true;
        return maybeFinish();
      }

      // 单跳直出节点（入口 IP 与出口 IP 相同）：直接复用出口归属地，省一次外部请求
      if (entryIP === exitGeo.ip) {
        entryGeo = exitGeo;
        entryGeoDone = true;
        return maybeFinish();
      }

      fetchIPGeo(httpGet, entryIP, provider, (_entryErr, geo) => {
        if (finished) return;
        entryGeo = geo;
        entryGeoDone = true;
        maybeFinish();
      });
    });
  });

  // 分支 B：YouTube 探针（并行发出，不指定 policy 走用户真实分流规则）
  probeYouTube(httpGet, ytNonce, probeRes => {
    if (finished) return;
    lookupProbeRequest(
      httpAPI,
      ytNonce,
      YT_PROBE_HOST,
      probeRes.startedAtSec,
      delay,
      { allowFailed: Boolean(probeRes.err), pathHint: '/generate_204' },
      ytReq => {
        if (finished) return;
        const ytPolicy = extractPolicyName(ytReq);
        const ytRejected = isRejectRequest(ytReq, ytPolicy);
        const ytIsDirect = !ytRejected && isDirectRequest(ytReq, ytPolicy);
        ytProbeData = {
          ytPolicy,
          ytIsDirect,
          ytRejected,
          ytProbeErr: probeRes.err,
          ytRule: (ytReq && ytReq.rule) || ''
        };
        ytProbeDone = true;
        maybeStartYouTubeGeo();
      }
    );
  });
}

if (typeof $done === 'function') {
  run({
    trigger: typeof $trigger === 'string' ? $trigger : '',
    httpGet: (opts, cb) => $httpClient.get(opts, cb),
    httpAPI: typeof $httpAPI === 'function' ? (m, p, b, cb) => $httpAPI(m, p, b, cb) : null,
    store: typeof $persistentStore !== 'undefined' ? $persistentStore : null,
    done: $done
  });
} else if (typeof module !== 'undefined') {
  module.exports = {
    CACHE_KEY,
    INITIAL_PANEL,
    PROVIDERS,
    countryCodeToFlag,
    normalizeIP,
    classifyPrivateIP,
    cleanPlace,
    cleanISP,
    formatGeoLine,
    shortErrorReason,
    extractPolicyName,
    isDirectRequest,
    isRejectRequest,
    extractEntryIP,
    findProbeRequest,
    formatYouTubeLines,
    renderPanel,
    run
  };
}
