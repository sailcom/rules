// NS-DF-Checkin.js
// NodeSeek + DeepFlood(DF) 每日自动签到，固定鸡腿 x 5（random=false）
// 平台: Shadowrocket / Surge
// 原理: 开启 Cookie 捕获后，在浏览器访问两站个人页，脚本把请求头存入
//       $persistentStore（仅本机）；cron 到点用存下的 Cookie 调签到接口。
// 安全: 只向 www.nodeseek.com / www.deepflood.com 发请求，不向任何第三方发送数据。

const SITES = [
  { name: "NodeSeek", host: "www.nodeseek.com", storeKey: "nsdf_nodeseek_headers" },
  { name: "DeepFlood", host: "www.deepflood.com", storeKey: "nsdf_deepflood_headers" },
];

const KEEP_HEADERS = [
  "Cookie", "User-Agent", "Accept-Language", "refract-sign", "refract-key",
];

function notify(title, body) {
  if (typeof $notification !== "undefined" && $notification.post) {
    $notification.post("NS+DF 签到", title, body);
  }
  console.log("[NS+DF] " + title + ": " + body);
}

function parseArgs(str) {
  const out = {};
  String(str || "").split(/[&,]/).forEach((pair) => {
    const i = pair.indexOf("=");
    if (i > 0) out[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  });
  return out;
}

function captureEnabled() {
  const args = parseArgs(typeof $argument !== "undefined" ? $argument : "");
  return ["1", "true", "yes", "on"].includes(String(args.ENABLE_CAPTURE || "").toLowerCase());
}

// ---- Cookie 捕获（http-response 触发）----
function doCapture() {
  if (!captureEnabled()) return $done({});
  const url = ($request && $request.url) || "";
  const site = SITES.find((s) => url.includes(s.host));
  if (!site) return $done({});

  const src = ($request && $request.headers) || {};
  const saved = {};
  for (const key of KEEP_HEADERS) {
    const v = src[key] || src[key.toLowerCase()];
    if (v) saved[key] = v;
  }
  if (!saved.Cookie) return $done({});

  const ok = $persistentStore.write(JSON.stringify(saved), site.storeKey);
  notify(
    ok ? site.name + " Cookie 获取成功" : site.name + " Cookie 保存失败",
    ok ? "两个站都抓到后，请关闭模块里的 Cookie 捕获开关" : "写入持久化存储失败"
  );
  $done({});
}

// ---- 签到（cron 触发）----
function post(url, headers) {
  return new Promise((resolve, reject) => {
    $httpClient.post({ url, headers, body: "{}", timeout: 15 }, (err, resp, data) => {
      if (err) reject(err);
      else resolve({ status: resp.status, data: data || "" });
    });
  });
}

async function checkin(site) {
  const raw = $persistentStore.read(site.storeKey);
  if (!raw) {
    notify(site.name + " 缺少 Cookie", "请打开 Cookie 捕获开关，浏览器访问该站个人页后再关");
    return;
  }
  let saved;
  try { saved = JSON.parse(raw); } catch (e) {
    notify(site.name + " 数据异常", "请重新捕获 Cookie");
    return;
  }
  const headers = Object.assign({}, saved, {
    "Content-Type": "application/json",
    Origin: "https://" + site.host,
    Referer: "https://" + site.host + "/board",
    "x-csrf-challenge": "simple-token",
  });
  try {
    // random=false = 固定鸡腿 x 5
    const res = await post("https://" + site.host + "/api/attendance?random=false", headers);
    let msg = "";
    try { msg = JSON.parse(res.data).message || ""; } catch (e) {}
    if (msg.includes("请先登录")) {
      notify(site.name + " Cookie 失效", "请重新打开 Cookie 捕获并访问个人页");
    } else if (msg.includes("已完成签到") || msg.includes("已签到")) {
      notify(site.name + " 今日已签到", msg);
    } else if (res.status >= 200 && res.status < 300 && msg) {
      notify(site.name + " 签到成功", msg);
    } else {
      notify(site.name + " 签到异常 HTTP " + res.status, msg || "无返回信息，可能被风控，稍后手动签");
    }
  } catch (e) {
    notify(site.name + " 网络错误", "请检查小火箭是否开启、节点是否可达该站");
  }
}

if (typeof $request !== "undefined") {
  doCapture();
} else {
  (async () => {
    for (const site of SITES) await checkin(site);
    $done();
  })();
}
