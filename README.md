# rules

个人维护的代理分流规则，Surge 规则集格式（Surge / Egern 可直接引用）。

| 文件 | 说明 | 建议策略 |
|---|---|---|
| [Claude.list](Claude.list) | Claude / Anthropic 域名与 IP 段 | 固定出口的 Claude 策略组 |
| [Meta.list](Meta.list) | Meta 全家桶（Facebook / Instagram / Threads / Messenger / WhatsApp / Meta AI / Muse AI）与 LINE 域名及 Meta 核心 IPv4 段 | 固定出口策略组（如 `APNs推送`），排在去广告后、AI/CDN/Global 总规则前 |
| [Mail.list](Mail.list) | 苹果 iCloud 邮箱及海外主流邮箱收发信主机（Gmail / Outlook / Office 365 / Yahoo / Fastmail / Zoho 国际版等），不含国内邮箱与宽泛网站域名 | 稳定出口策略组（如 `APNs推送`），排在广告拦截后、AI/CDN/Global/Apple CDN 等规则前 |

引用地址：

```
https://raw.githubusercontent.com/bryannwu/rules/main/Claude.list
```

部分条目参考 [SukkaW/Surge](https://github.com/SukkaW/Surge) 的 ai.conf。

## Surge 模块

| 模块 | 说明 | 安装地址 |
|---|---|---|
| [广告域名拦截](Surge/Yubee-AdBlock-Domain.sgmodule) | Sukka 广告域名表，只按域名拦截，不解密；STUN 不拦截 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/Yubee-AdBlock-Domain.sgmodule` |
| [VPS 流量面板](Surge/Komari-Traffic-Panel.sgmodule) | 读取 Komari 只读汇总接口显示 VPS 月流量；token 在模块参数里填，不在仓库里 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/Komari-Traffic-Panel.sgmodule` |
| [广告拦截&净化合集（fmz200 修正版）](Surge/fmz200-blockAds-fixed.sgmodule) | 改自 [fmz200/wool_scripts](https://github.com/fmz200/wool_scripts) 的 blockAds.module（GPL-3.0，见 [fmz200-LICENSE](Surge/fmz200-LICENSE)），仅删除 1 行 Surge 校验不通过的规则；不会自动跟随上游更新 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/fmz200-blockAds-fixed.sgmodule` |
| [SideStore 回环（替代 LocalDevVPN）](Surge/SideStore-Loopback.sgmodule) | 通过 IP Rewrite 将 `10.7.0.1` 反射回本机并禁用 IPv6 VIF，开启 Surge 时直接配对与续签 SideStore / SideInstaller | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/SideStore-Loopback.sgmodule` |
| [节点出入口 IP 检测](Surge/Node-Entry-Exit-IP.sgmodule) | 手动点击面板刷新按钮检测当前生效节点的实际拨号入口 IP、主出口 IP 与 YouTube 流媒体出口 IP（含国家/地区国旗、位置、运营商与命中叶子节点名），不自动后台轮询 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/Node-Entry-Exit-IP.sgmodule` |
| [拼多多去广告（PDDPure）](Surge/pddpure.sgmodule) | 锁定上游审计版（`PDDPure.v13.js` @ `f1adf7d`），脚本与设置图标均自托管，不跟随上游热更新 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/pddpure.sgmodule` |
| [京东去广告（JDPure）](Surge/jdpure.sgmodule) | 锁定上游审计版（`JDPure.v18.js` @ `d52745f`），脚本自托管，不跟随上游热更新 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/jdpure.sgmodule` |
| [网络信息面板（Network Info）](Surge/network-info-2.sgmodule) | 锁定上游审计版（`network.js` @ `ce637ac`），脚本自托管，不跟随上游热更新 | `https://raw.githubusercontent.com/bryannwu/rules/main/Surge/network-info-2.sgmodule` |
