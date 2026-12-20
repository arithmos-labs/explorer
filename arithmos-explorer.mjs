import { ARITHMOS_NETWORKS, applyNetworkToHtml } from "./arithmos-explorer-network.mjs";

export function getArithmosTransactionAmount(transaction) {
  if (transaction?.rewardPaid !== null && transaction?.rewardPaid !== undefined) {
    try {
      const amountWei = BigInt(transaction.rewardPaid.amountWei);
      if (amountWei < 0n) return { kind: "unavailable", amountWei: null };
      return { kind: "transfer", amountWei: amountWei.toString() };
    } catch {
      return { kind: "unavailable", amountWei: null };
    }
  }
  if (transaction?.receiptChecked !== true) {
    return { kind: "pending", amountWei: null };
  }
  try {
    const amountWei = BigInt(transaction.value);
    if (amountWei < 0n) return { kind: "unavailable", amountWei: null };
    return { kind: "native", amountWei: amountWei.toString() };
  } catch {
    return { kind: "unavailable", amountWei: null };
  }
}

export function getArithmosTransfersFromReceipt(receipt) {
  const distributionAddress = "0xed78fe0fba94b0b9820ba5748eb791765bc95081";
  const transferTopic = "0x6a1c9812f6d42eaf5c00058b4fc1d00233e24805a4965009d650401f50adc53e";
  if (!Array.isArray(receipt?.logs)) return [];
  return receipt.logs.flatMap((log) => {
    if (
      log?.address?.toLowerCase() !== distributionAddress ||
      log?.topics?.[0]?.toLowerCase() !== transferTopic ||
      !/^0x[0-9a-f]{64}$/i.test(log.topics?.[1] || "") ||
      !/^0x[0-9a-f]{320}$/i.test(log.data || "")
    ) return [];
    return [{
      from: distributionAddress,
      recipient: `0x${log.topics[1].slice(-40)}`.toLowerCase(),
      amountWei: BigInt(`0x${log.data.slice(2, 66)}`).toString(),
    }];
  });
}

export function getErc20TransfersFromReceipt(receipt) {
  const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  return (receipt?.logs || []).flatMap((log, index) => {
    const topics = log?.topics;
    if (
      !/^0x[0-9a-f]{40}$/i.test(log?.address || "") ||
      topics?.length !== 3 ||
      topics[0]?.toLowerCase() !== transferTopic ||
      !/^0x[0-9a-f]{64}$/i.test(topics[1] || "") ||
      !/^0x[0-9a-f]{64}$/i.test(topics[2] || "") ||
      !/^0x[0-9a-f]{64}$/i.test(log.data || "")
    ) return [];
    return [{
      tokenAddress: log.address.toLowerCase(),
      from: `0x${topics[1].slice(-40)}`.toLowerCase(),
      to: `0x${topics[2].slice(-40)}`.toLowerCase(),
      amountRaw: BigInt(log.data).toString(),
      logIndex: log.logIndex === undefined ? String(index) : BigInt(log.logIndex).toString(),
    }];
  });
}

export const ARITHMOS_EXPLORER_HTML = String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <link rel="icon" href="/favicon.png" type="image/png" media="(prefers-color-scheme: light)">
  <link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)">
  <title>Arithmos Explorer</title>
  <style>
    :root{color-scheme:light;--ink:#18332f;--ink-soft:#37534d;--muted:#73817b;--paper:#f4f6f2;--surface:#fff;--line:#dce5de;--teal:#176e61;--teal-deep:#10564d;--teal-wash:#e9f3ef;--copper:#b65b3c;--copper-wash:#fbefe9;--gold:#c89a50;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;--sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
    *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:14px/1.5 var(--sans)}button,input{font:inherit}button{cursor:pointer}button:disabled{opacity:.55;cursor:wait}
    .shell{max-width:1440px;margin:auto;padding:28px 34px 54px}.topbar{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:25px}.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit}.brand-logo{width:38px;height:38px;object-fit:contain}.brand-name,.brand-meta{display:block}.brand-name{font-size:19px;line-height:1.1;font-weight:780;letter-spacing:-.045em}.brand-meta{font-size:11px;color:var(--muted);margin-top:4px;letter-spacing:.035em}.net-state{display:flex;align-items:center;gap:8px;color:var(--teal-deep);background:var(--teal-wash);border:1px solid #cce1d7;border-radius:99px;padding:7px 12px;font-weight:680;font-size:11px;white-space:nowrap}.net-state:before{content:"";width:7px;height:7px;border-radius:50%;background:#278a6b;box-shadow:0 0 0 3px #278a6b20}
    .masthead{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin:0 0 19px}.masthead[hidden]{display:none}.eyebrow{color:var(--teal);font-size:10px;letter-spacing:.14em;text-transform:uppercase;font-weight:800}.masthead h1{margin:4px 0 0;font-size:28px;letter-spacing:-.055em;line-height:1.15}.lead{margin:6px 0 0;color:var(--muted);font-size:13px}.head-tag{border-left:2px solid var(--copper);padding:5px 0 5px 12px;color:var(--ink-soft);font-size:11px;max-width:250px}
    .searchbox{display:flex;align-items:center;gap:13px;padding:11px 12px 11px 17px;border-radius:13px;background:var(--ink);box-shadow:0 8px 22px #18332f18;margin-bottom:18px}.search-mark{color:#b3d5c9;font-size:10px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;white-space:nowrap}.searchbox form{display:flex;flex:1;gap:9px;min-width:0}.searchbox input{width:100%;min-width:0;border:1px solid #4b6860;background:#24443d;color:#fff;padding:11px 13px;border-radius:8px;outline:none;font-size:13px}.searchbox input::placeholder{color:#afc0b9}.searchbox input:focus{border-color:#9ccabc;box-shadow:0 0 0 3px #8bc2ad28}.primary-btn{border:1px solid var(--copper);border-radius:8px;padding:9px 16px;background:var(--copper);color:white;font-weight:700;font-size:12px;transition:transform .15s,background .15s}.primary-btn:hover{background:#9f4b31}.primary-btn:active{transform:translateY(1px)}.quiet-btn{border:1px solid var(--line);color:var(--teal-deep);background:#fff;border-radius:8px;padding:8px 11px;font-size:11px;font-weight:700}.quiet-btn:hover{background:var(--teal-wash)}
    .navline{display:flex;align-items:center;gap:6px;overflow:auto;margin:0 0 17px;padding-bottom:2px}.navline a{white-space:nowrap;color:var(--muted);text-decoration:none;padding:6px 10px;border-radius:7px;font-weight:650;font-size:11px}.navline a:hover,.navline a.active{color:var(--teal-deep);background:#e5eee8}.content{min-height:280px}.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid var(--line);background:var(--surface);border-radius:14px;margin-bottom:16px;overflow:hidden;box-shadow:0 4px 15px #29423608}.stat{padding:16px 18px;min-width:0}.stat+.stat{border-left:1px solid var(--line)}.label{font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.12em;font-weight:800}.value{font-size:21px;font-weight:760;letter-spacing:-.045em;margin-top:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.meta{font-size:10px;color:var(--muted);margin-top:3px}.mono{font-family:var(--mono);font-variant-numeric:tabular-nums}
    .grid{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(320px,.9fr);gap:16px;align-items:start}.activity-grid{margin-bottom:16px}.panel{background:var(--surface);border:1px solid var(--line);border-radius:13px;overflow:hidden;box-shadow:0 4px 15px #29423608}.panel-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:15px 17px;border-bottom:1px solid var(--line)}.panel-title{font-weight:750;font-size:14px;letter-spacing:-.02em}.panel-note{font-size:10px;color:var(--muted);margin-top:2px}.table-wrap{overflow:auto}.table-wrap:after{content:"Swipe to view remaining columns";display:none;padding:7px 13px;color:var(--muted);font-size:9px;border-top:1px solid var(--line)}table{width:100%;border-collapse:collapse;table-layout:auto}th,td{text-align:left;padding:11px 13px;border-bottom:1px solid #edf0eb;vertical-align:middle}th{font-size:9px;color:var(--muted);letter-spacing:.1em;text-transform:uppercase;font-weight:800;background:#f8faf7;white-space:nowrap}td{font-size:11px}tbody tr:last-child td{border-bottom:0}.text-link{border:0;padding:0;background:none;color:var(--teal);font-weight:720;text-align:left;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.text-link:hover{text-decoration:underline}.cell-note{display:block;color:var(--muted);font-size:9px;margin-top:2px}.empty{padding:25px!important;text-align:center;color:var(--muted);font-size:12px}.error{color:#a33c2b}.coverage{padding:11px 16px;background:#f7f9f6;color:var(--muted);font-size:10px;border-top:1px solid var(--line)}.token-list{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:13px}.token-item{border:1px solid var(--line);border-radius:9px;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px;min-width:0}.token-symbol{font-weight:800;font-size:12px}.token-name{font-size:9px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.token-count{font:10px var(--mono);color:var(--ink-soft);white-space:nowrap}.pager{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-top:1px solid var(--line);font-size:10px;color:var(--muted)}.pager-controls{display:flex;gap:7px}
    .detail-hero{background:var(--ink);color:#fff;border-radius:14px;padding:23px 24px;margin-bottom:15px;position:relative;overflow:hidden}.detail-hero:after{content:"";position:absolute;width:220px;height:220px;border:1px solid #ffffff18;border-radius:50%;right:-90px;top:-130px;box-shadow:0 0 0 28px #ffffff08,0 0 0 58px #ffffff05}.detail-hero .eyebrow{color:#9ccfbc}.detail-hero h2{font:700 21px/1.25 var(--mono);overflow-wrap:anywhere;margin:8px 0 5px;letter-spacing:-.04em;position:relative;z-index:1}.detail-hero p{margin:0;color:#b9ccc4;font-size:11px;position:relative;z-index:1}.detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}.detail-section{background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}.section-head{padding:13px 16px;border-bottom:1px solid var(--line);font-size:12px;font-weight:760}.detail-rows{padding:4px 16px 12px}.detail-row{display:grid;grid-template-columns:minmax(130px,.7fr) minmax(0,1.3fr);gap:16px;padding:10px 0;border-bottom:1px solid #edf0eb;font-size:11px}.detail-row:last-child{border:0}.detail-row>span:first-child{color:var(--muted)}.detail-row>span:last-child{overflow-wrap:anywhere;font-weight:620}.badge-soft{display:inline-block;border-radius:99px;background:var(--teal-wash);color:var(--teal-deep);padding:3px 8px;font-size:9px;font-weight:750}.subsection{margin-top:14px}.warning-note{border-left:3px solid var(--gold);background:#faf5e9;padding:10px 13px;color:#6f6046;font-size:10px;margin:12px 15px;border-radius:0 6px 6px 0}.notice-line{color:var(--muted);font-size:10px;margin-top:11px}.state-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:22px;color:var(--muted);font-size:12px}.skeleton{height:14px;width:45%;margin:9px 0;border-radius:5px;background:linear-gradient(90deg,#e8eee8,#f4f7f3,#e8eee8);background-size:200% 100%;animation:shimmer 1.3s ease-in-out infinite}.skeleton.wide{width:82%}@keyframes shimmer{to{background-position:-200% 0}}.footer{display:flex;justify-content:flex-end;gap:14px;margin-top:24px;padding-top:14px;border-top:1px solid var(--line);font-size:10px}.footer-links{display:flex;align-items:center;justify-content:flex-end;gap:18px;margin-left:auto}.footer a{display:inline-flex;align-items:center;gap:7px;color:var(--ink-soft);font-weight:650;text-decoration:none}.footer a:hover{color:var(--teal)}.footer svg{width:14px;height:14px;fill:currentColor}
    @media(max-width:950px){.shell{padding:23px 20px 44px}.stats{grid-template-columns:repeat(2,1fr)}.stat:nth-child(3){border-left:0;border-top:1px solid var(--line)}.stat:nth-child(4){border-top:1px solid var(--line)}.grid{grid-template-columns:1fr}.detail-grid{grid-template-columns:1fr 1fr}}
    @media(max-width:620px){.shell{padding:16px 12px 35px}.topbar{margin-bottom:21px}.brand-logo{width:33px;height:33px}.brand-name{font-size:17px}.brand-meta{font-size:9px}.net-state{padding:6px 9px;font-size:10px}.masthead{align-items:flex-start;flex-direction:column;gap:8px}.masthead h1{font-size:24px}.head-tag{max-width:none}.searchbox{align-items:stretch;flex-direction:column;gap:9px;padding:12px}.searchbox form{width:100%}.searchbox input{padding:10px}.search-mark{font-size:9px}.stats{grid-template-columns:1fr 1fr}.stat{padding:13px}.stat:nth-child(3){border-left:0;border-top:1px solid var(--line)}.stat:nth-child(4){border-left:1px solid var(--line);border-top:1px solid var(--line)}.value{font-size:18px}.detail-grid{grid-template-columns:1fr}.detail-hero{padding:19px}.detail-hero h2{font-size:16px}.detail-row{grid-template-columns:1fr;gap:3px}.token-list{grid-template-columns:1fr}.panel-head{padding:13px}.table-wrap:after{display:block}.footer{flex-direction:column}.navline{margin-right:-12px;padding-right:12px}}
    .overview-layout{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,1fr);grid-template-rows:repeat(2,minmax(118px,1fr));gap:14px;align-items:stretch}
    @media(min-width:951px){
      .shell{max-width:1680px;padding:24px clamp(28px,3vw,52px) 44px}
      .topbar{margin-bottom:19px}
      .masthead{margin-bottom:15px}
      .searchbox{margin-bottom:14px}
      .navline{margin-bottom:14px}
      .detail-hero{padding:19px 22px;margin-bottom:12px}
      .detail-grid{gap:12px}
      .detail-row{padding:7px 0;gap:12px}
      .section-head{padding:11px 15px}
      .detail-rows{padding:3px 15px 9px}
      .token-detail-grid{grid-template-columns:minmax(0,1fr)}
      .token-detail-grid .detail-rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:36px;align-items:start;padding-right:22px}
      .token-detail-grid .detail-row{grid-template-columns:minmax(150px,.55fr) minmax(0,1.45fr)}
      .transaction-grid{grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr)}
    }
    .transaction-stack{display:flex;flex-direction:column;gap:14px;min-width:0}
    @media(max-width:620px){.transaction-stack{display:contents}.transaction-main{order:1}.transaction-execution{order:2}.transaction-arithm{order:3}.transaction-erc20{order:4}}
    .overview-layout .stats{grid-column:1;grid-row:1/span 2;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(118px,1fr));height:100%;margin:0}
    .overview-layout .stats .stat:nth-child(odd){border-left:0}
    .overview-layout .stats .stat:nth-child(n+3){border-top:1px solid var(--line)}
    .overview-layout .history-panel{grid-column:2;grid-row:1/span 2;display:flex;flex-direction:column;height:100%}
    .overview-layout .history-body{display:flex;flex:1;flex-direction:column;justify-content:center;min-height:250px}
    .recent-activity-grid{margin-top:16px}
    .transactions-panel{margin-top:16px}
    .transaction-pager{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-top:1px solid var(--line)}
    .transaction-pager .pager-controls{margin-left:auto}
    @media(max-width:950px){.overview-layout{grid-template-columns:1fr;grid-template-rows:auto}.overview-layout .stats,.overview-layout .history-panel{grid-column:1;grid-row:auto}.overview-layout .stats{grid-template-rows:repeat(2,minmax(100px,auto))}.overview-layout .history-panel{min-height:250px}.overview-layout .history-body{min-height:220px}}
    @media(max-width:620px){.overview-layout{gap:12px}.overview-layout .stats{grid-template-columns:1fr 1fr}.overview-layout .history-panel{min-height:220px}.transaction-pager{align-items:flex-start}}
    @media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;animation:none!important;transition:none!important}}
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar"><a class="brand" href="#" aria-label="Arithmos Explorer home"><img class="brand-logo" src="/arithmos-logo.png" alt=""><span><span class="brand-name">Arithmos Explorer</span><span class="brand-meta">MAINNET · CHAIN 7777002 · ARITHM</span></span></a><span id="network-status" class="net-state">Connecting to mainnet</span></header>
    <div class="masthead" hidden><div><h1 id="page-title"></h1><p class="lead" id="page-subtitle"></p></div></div>
    <section class="searchbox" aria-label="Search Arithmos"><div class="search-mark">Find on Arithmos</div><form id="search-form"><input id="search-input" autocomplete="off" spellcheck="false" placeholder="Address, token contract, transaction hash or block" aria-label="Search address, token, transaction or block"><button class="primary-btn" type="submit">Search</button></form></section>
    <nav class="navline" aria-label="Explorer sections"><a href="#" data-home>Overview</a><a href="#tokens" data-tokens>Market tokens</a><span class="panel-note">Use search for an address, transaction, or block number.</span></nav>
    <section id="content" class="content"><div class="state-card"><div class="skeleton wide"></div><div class="skeleton"></div><div class="skeleton wide"></div></div></section>
    <footer class="footer"><nav class="footer-links" aria-label="Arithmos links"><a href="https://x.com/arithmosfun" target="_blank" rel="noopener noreferrer" aria-label="Arithmos on X"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.901 1.153h3.68l-8.04 9.19 9.46 12.5h-7.406l-5.8-7.584-6.638 7.584H.477l8.6-9.83L0 1.153h7.594l5.243 6.932zm-1.291 19.49h2.039L6.74 3.238H4.552z"/></svg><span>x.com/arithmosfun</span></a><a href="https://arithmos.fun" target="_blank" rel="noopener noreferrer">arithmos.fun</a></nav></footer>
  </main>
  <script>
    (()=>{const m=location.pathname.match(/^\/(tx|address|block|token)\/([^/]+)\/?$/);if(m)history.replaceState(null,"","/#"+m[1]+"/"+m[2])})();
    const rpcUrl="__ARITHMOS_RPC_URL__";
    const getArithmosTransactionAmount=__ARITHMOS_TRANSACTION_AMOUNT_HELPER__;
    const getArithmosTransfersFromReceipt=__ARITHMOS_TRANSFER_DECODER__;
    const getErc20TransfersFromReceipt=__ERC20_TRANSFER_DECODER__;
    const tokenMetadataCache=new Map();
    let rpcId=0,dashboard=null,tokenOffset=0,tokenPage=25,currentRoute="",transactionPageRequest=0,transactionPageOffset=0,dashboardLoading=false;
    const explorerBasePath=location.pathname.endsWith("/")?location.pathname:location.pathname+"/";
    const $=(id)=>document.getElementById(id), content=$("content");
    const el=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value===null||value===undefined?"—":String(value);if(cls)n.className=cls;return n};
    const short=(s)=>s?String(s).slice(0,10)+"…"+String(s).slice(-6):"—";
    const int=(n)=>{if(n===null||n===undefined)return "—";try{return BigInt(n).toLocaleString("en-US")}catch{return String(n)}};
    const rpc=async(method,params)=>{const r=await fetch(rpcUrl,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:++rpcId,method,params})});if(!r.ok)throw Error("RPC request failed (HTTP "+r.status+").");const b=await r.json();if(b.error)throw Error(b.error.message||"RPC request failed.");return b.result};
    const api=async(url)=>{const target=new URL(url,location.origin+explorerBasePath);const r=await fetch(target,{cache:"no-store"});let body=null;try{body=await r.json()}catch{}if(!r.ok){const raw=body?.message||body?.error;const detail=typeof raw==="string"?raw:raw?.message||"";const error=Error(detail||"Explorer data service returned HTTP "+r.status+".");error.status=r.status;throw error}return body};
    const chainLabel=(id,name)=>id==null?"—":(name?name+" ("+id+")":"Chain "+id);
    const sourceTokenNode=(token,url,nativeSource)=>{if(!token)return "—";if(nativeSource)return "Native coin";if(!url)return token;const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=token;return a};
    const row=(box,label,value,cls)=>{const r=document.createElement("div"),v=el("span","",cls||"");r.className="detail-row";v.append(value instanceof Node?value:document.createTextNode(value===null||value===undefined?"—":String(value)));r.append(el("span",label),v);box.append(r)};
    const fmtAmount=(raw,decimals,symbol)=>{try{const x=BigInt(raw||0),d=Math.max(0,Math.min(36,Number(decimals)||0)),unit=10n**BigInt(d),whole=x/unit,frac=(x%unit).toString().padStart(d,"0").replace(/0+$/,"").slice(0,6).replace(/0+$/,"");return whole.toLocaleString("en-US")+(frac?"."+frac:"")+" "+(symbol||"")}catch{return String(raw??"—")+" "+(symbol||"")}};
    const fmtArithm=(wei)=>fmtAmount(wei,18,"ARITHM");
    const fmtArithmFine=(wei)=>{try{const x=BigInt(wei||0),unit=10n**18n,whole=x/unit,frac=(x%unit).toString().padStart(18,"0").replace(/0+$/,"");return whole.toLocaleString("en-US")+(frac?"."+frac:"")+" ARITHM"}catch{return "—"}};
    const REWARD_FIRST=1268391679350583460n,REWARD_ERA=15768000n,REWARD_YEARS=20n;
    const blockRewardAt=(n)=>{const b=BigInt(n);if(b<=0n||b>REWARD_ERA*REWARD_YEARS)return 0n;return REWARD_FIRST>>((b-1n)/REWARD_ERA)};
    const feeParts=(receipt,baseFee)=>{if(!receipt?.gasUsed||!receipt?.effectiveGasPrice)return null;const gas=BigInt(receipt.gasUsed),price=BigInt(receipt.effectiveGasPrice),base=BigInt(baseFee||0),fee=gas*price,burned=gas*(base<price?base:price);return {fee,burned,tip:fee-burned}};
    const fmtUtc=(stamp)=>{try{return new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(new Date(Number(BigInt(stamp))*1000))+" UTC"}catch{return "—"}};
    function decodeAbiString(value){
      if(typeof value!=="string"||!/^0x[0-9a-f]+$/i.test(value))return null;
      const data=value.slice(2);
      let bytes;
      try{
        if(data.length===64){
          bytes=data.replace(/(?:00)+$/,"");
        }else{
          const offset=Number(BigInt("0x"+data.slice(0,64)))*2;
          if(!Number.isSafeInteger(offset)||offset<0||offset+64>data.length)return null;
          const length=Number(BigInt("0x"+data.slice(offset,offset+64)));
          const start=offset+64;
          if(!Number.isSafeInteger(length)||length<0||start+length*2>data.length)return null;
          bytes=data.slice(start,start+length*2);
        }
        const raw=bytes.match(/.{2}/g)||[];
        const decoded=new TextDecoder().decode(Uint8Array.from(raw.map(byte=>parseInt(byte,16)))).replace(/\0/g,"").trim();
        return decoded||null;
      }catch{return null}
    }
    async function getErc20Metadata(address){
      const key=address.toLowerCase();
      if(tokenMetadataCache.has(key))return tokenMetadataCache.get(key);
      const [symbolResult,decimalsResult]=await Promise.all([
        rpc("eth_call",[{to:key,data:"0x95d89b41"},"latest"]).catch(()=>null),
        rpc("eth_call",[{to:key,data:"0x313ce567"},"latest"]).catch(()=>null),
      ]);
      const symbol=decodeAbiString(symbolResult);
      let decimals=null;
      try{
        const value=Number(BigInt(decimalsResult));
        if(Number.isInteger(value)&&value>=0&&value<=36)decimals=value;
      }catch{}
      const metadata={symbol,decimals};
      tokenMetadataCache.set(key,metadata);
      return metadata;
    }
    function linkButton(value,hash,type){const b=el("button",value,"text-link");b.type="button";b.dataset.route=type;b.dataset.value=hash;return b}
    function tablePanel(title,caption,headers,rows,id){const p=document.createElement("section");p.className="panel";const h=document.createElement("div");h.className="panel-head";const t=document.createElement("div");t.append(el("div",title,"panel-title"),el("div",caption,"panel-note"));h.append(t);if(id==="blocks"){const b=el("button","Refresh","quiet-btn");b.type="button";b.id="refresh";h.append(b)}p.append(h);const wrap=document.createElement("div");wrap.className="table-wrap";const table=document.createElement("table"),thead=document.createElement("thead"),hr=document.createElement("tr");headers.forEach(x=>hr.append(el("th",x)));thead.append(hr);const body=document.createElement("tbody");body.id=id;for(const cells of rows||[]){const tr=document.createElement("tr");cells.forEach(c=>{const td=document.createElement("td");if(c instanceof Node)td.append(c);else td.textContent=String(c??"—");tr.append(td)});body.append(tr)}if(!rows?.length){const tr=document.createElement("tr"),td=el("td","No records are available in this response.","empty");td.colSpan=headers.length;tr.append(td);body.append(tr)}table.append(thead,body);wrap.append(table);p.append(wrap);return p}
    function routeForHash(){const h=decodeURIComponent(location.hash.slice(1));if(!h)return {type:"home"};if(h==="tokens")return {type:"tokens"};let m;if((m=h.match(/^address\/(0x[0-9a-fA-F]{40})$/)))return {type:"address",value:m[1]};if((m=h.match(/^token\/(0x[0-9a-fA-F]{40})$/)))return {type:"token",value:m[1]};if((m=h.match(/^tx\/(0x[0-9a-fA-F]{64})$/)))return {type:"tx",value:m[1]};if((m=h.match(/^block\/(latest|[0-9]+)$/i)))return {type:"block",value:m[1].toLowerCase()};if(/^0x[0-9a-fA-F]{40}$/.test(h))return {type:"address",value:h};if(/^0x[0-9a-fA-F]{64}$/.test(h))return {type:"tx",value:h};if(/^[0-9]+$/.test(h))return {type:"block",value:h};return {type:"invalid",value:h}}
    function setTitle(title,sub){const masthead=document.querySelector(".masthead");masthead.hidden=!title;$("page-title").textContent=title;$("page-subtitle").textContent=sub||"";document.title=title?title+" · Arithmos Explorer":"Arithmos Explorer"}
    function showError(error,retry){content.replaceChildren();const box=el("div",error.message||"Unable to load explorer data.","state-card error");if(retry){const b=el("button","Try again","quiet-btn");b.type="button";b.addEventListener("click",retry);box.append(document.createTextNode(" "),b)}content.append(box)}
    function medianGasLabel(value){if(value===null||value===undefined)return "Unavailable";try{const wei=BigInt(value);if(wei===0n)return "0 wei";const gwei=Number(wei)/1e9;return gwei<.0001?wei.toLocaleString("en-US")+" wei":gwei.toLocaleString("en-US",{maximumFractionDigits:4})+" Gwei"}catch{return "Unavailable"}}
    function renderStats(d){const progress=d.transactionProgress&&typeof d.transactionProgress==="object"?d.transactionProgress:{};const indexedThrough=progress.indexedThroughBlock??progress.headBlock;const rawProgress=progress.progressPercent;const progressPct=rawProgress===null||rawProgress===undefined?NaN:Number(rawProgress);const progressLabel=d.transactionsComplete?"Index complete":Number.isFinite(progressPct)?"Indexing · "+progressPct.toLocaleString("en-US",{maximumFractionDigits:1})+"%":d.transactions===null||d.transactions===undefined?"Index loading":"Index partial";const progressBlock=indexedThrough===null||indexedThrough===undefined?"indexed height unavailable":"indexed through block "+int(indexedThrough);let chainId="—";if(d.chainId!==null&&d.chainId!==undefined){try{chainId=BigInt(d.chainId).toString()}catch{chainId=String(d.chainId)}}const data=[["Latest block",int(d.latestBlock),"Committed height · QBFT"],["Transactions",int(d.transactions),progressLabel+" · "+progressBlock],["Median gas price",medianGasLabel(d.medianGasPriceWei),"Derived from live fee history"],["Chain ID",chainId,"Arithmos mainnet"]];const grid=document.createElement("section");grid.className="stats";for(const [a,b,c] of data){const s=document.createElement("div");s.className="stat";s.append(el("div",a,"label"),el("div",b,"value"),el("div",c,"meta"));grid.append(s)}return grid}
    function renderActivity(d){
      const history=Array.isArray(d.history?.days)?d.history.days:[];
      const known=history.filter(point=>point&&point.transactions!==null&&point.transactions!==undefined&&Number.isFinite(Number(point.transactions)));
      const panel=document.createElement("section");
      panel.className="panel history-panel";
      const head=document.createElement("div");
      head.className="panel-head";
      const title=document.createElement("div");
      title.append(el("div","Transaction history","panel-title"),el("div","Daily on-chain transactions · last 14 days, UTC","panel-note"));
      head.append(title);
      panel.append(head);
      const body=document.createElement("div");
      body.className="history-body";
      body.style.padding="15px 17px 12px";
      if(known.length){
        const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
        svg.setAttribute("viewBox","0 0 560 110");
        svg.setAttribute("role","img");
        svg.setAttribute("aria-label","Daily Arithmos transaction history; unavailable dates are omitted");
        svg.style.cssText="display:block;width:100%;height:102px";
        const max=Math.max(1,...known.map(point=>Number(point.transactions)));
        const points=known.map((point,index)=>({
          x:16+index*(528/Math.max(1,known.length-1)),
          y:88-(Number(point.transactions)/max)*68,
          point,
        }));
        for(const y of [20,54,88]){
          const line=document.createElementNS(svg.namespaceURI,"line");
          line.setAttribute("x1","8");
          line.setAttribute("x2","552");
          line.setAttribute("y1",String(y));
          line.setAttribute("y2",String(y));
          line.setAttribute("stroke","#e4ebe5");
          line.setAttribute("stroke-dasharray",y===88?"0":"3 5");
          svg.append(line);
        }
        if(points.length>1){
          const path=document.createElementNS(svg.namespaceURI,"polyline");
          path.setAttribute("points",points.map(point=>point.x+","+point.y).join(" "));
          path.setAttribute("fill","none");
          path.setAttribute("stroke","#176e61");
          path.setAttribute("stroke-width","3");
          path.setAttribute("stroke-linecap","round");
          path.setAttribute("stroke-linejoin","round");
          svg.append(path);
        }
        for(const item of points){
          const circle=document.createElementNS(svg.namespaceURI,"circle");
          circle.setAttribute("cx",String(item.x));
          circle.setAttribute("cy",String(item.y));
          circle.setAttribute("r","3.5");
          circle.setAttribute("fill","#b65b3c");
          const titleNode=document.createElementNS(svg.namespaceURI,"title");
          titleNode.textContent=String(item.point.date??"")+": "+int(item.point.transactions)+" transactions";
          circle.append(titleNode);
          svg.append(circle);
        }
        body.append(svg);
        body.append(el("div",known.length+" of "+history.length+" daily points available. Current UTC day may still be in progress.","panel-note"));
      }else{
        body.append(el("div","No daily history returned yet.","empty"));
      }
      panel.append(body);
      return panel;
    }
    function renderRecentTransfers(d){
      const panel=document.createElement("section");
      panel.className="panel";
      const head=document.createElement("div");
      head.className="panel-head";
      const title=document.createElement("div");
      title.append(el("div","Recent ARITHM transfers","panel-title"),el("div","Confirmed on-chain transfers","panel-note"));
      head.append(title);
      panel.append(head);
      const body=document.createElement("div");
      body.id="recent-arithm-transfers-body";
      body.style.cssText="padding:6px 16px 10px";
      const transfers=(Array.isArray(d.recentPayoutActivity)?d.recentPayoutActivity:[]).slice(-5).reverse();
      if(transfers.length){
        for(const transfer of transfers){
          const item=document.createElement("div");
          item.className="detail-row";
          item.style.gridTemplateColumns="1fr auto";
          item.append(
            linkButton("Block "+int(transfer.blockNumber),String(transfer.blockNumber),"block"),
            el("span",fmtArithm(transfer.amountWei)),
          );
          body.append(item);
        }
      }else{
        body.append(el("div","No confirmed ARITHM transfers are available in the current dashboard response.","empty"));
      }
      panel.append(body);
      return panel;
    }
    function transactionAmountCell(transaction){
      const amount=getArithmosTransactionAmount(transaction);
      const cell=document.createElement("span");
      const transfers=transaction.erc20Transfers||[];
      const summaries=[];
      if(amount.kind==="transfer"){
        summaries.push({
          value:fmtArithm(amount.amountWei),
          note:"Confirmed ARITHM transfer",
        });
      }
      if(transfers.length===1){
        const transfer=transfers[0];
        const value=transfer.decimals===null||transfer.decimals===undefined
          ?int(transfer.amountRaw)+" raw units"
          :fmtAmount(transfer.amountRaw,transfer.decimals,transfer.symbol||"ERC-20");
        summaries.push({
          value,
          note:"ERC-20 transfer · "+(transfer.symbol||short(transfer.tokenAddress)),
        });
      }else if(transfers.length>1){
        summaries.push({
          value:transfers.length+" ERC-20 transfers",
          note:"Open transaction for details",
        });
      }
      if(summaries.length){
        for(const summary of summaries){
          cell.append(el("span",summary.value));
          cell.append(el("span",summary.note,"cell-note"));
        }
        return cell;
      }
      if(amount.kind==="pending"){
        cell.append(el("span","Transfer details not indexed","cell-note"));
        return cell;
      }
      if(amount.kind==="unavailable"){
        cell.append(el("span","Amount unavailable","cell-note"));
        return cell;
      }
      cell.append(el("span",fmtArithm(amount.amountWei)));
      cell.append(el("span","Native call value","cell-note"));
      return cell;
    }
    function renderHome(){
      setTitle("","");
      content.replaceChildren();
      if(!dashboard){content.append(el("div","Loading live mainnet data…","state-card"));return}
      const overview=document.createElement("section");
      overview.className="overview-layout";
      overview.append(renderStats(dashboard),renderActivity(dashboard));
      content.append(overview);
      const activityGrid=document.createElement("div");
      activityGrid.className="grid recent-activity-grid";
      const blocks=(dashboard.recentBlocks||[]).slice(0,5).map(b=>[
        linkButton("#"+int(b.number),String(b.number),"block"),
        fmtUtc(b.timestamp),
        int(b.transactions),
        int(b.gasUsed),
      ]);
      activityGrid.append(
        tablePanel("Recent blocks","Latest committed blocks · QBFT finality",["Block","Timestamp","Txns","Gas used"],blocks,"blocks"),
        renderRecentTransfers(dashboard),
      );
      content.append(activityGrid);
      const transactionsPanel=tablePanel(
        "Recent transactions",
        "Arithmos transactions, including native and ERC-20 transfers · auto-updates every 10 seconds.",
        ["Transaction","From","Recipient","Amount"],
        [],
        "latest-transactions",
      );
      transactionsPanel.classList.add("transactions-panel");
      const pager=document.createElement("div");
      pager.className="transaction-pager";
      pager.id="transaction-pager";
      transactionsPanel.append(pager);
      content.append(transactionsPanel);
      void loadTransactionPage(transactionPageOffset);
      $("refresh")?.addEventListener("click",loadDashboard);
    }
    function createTransactionRow(transaction){
      const transfers=transaction.erc20Transfers||[];
      const recipient=transaction.rewardPaid?.recipient
        ||(transfers.length===1?transfers[0].to:transaction.to);
      const recipientCell=transfers.length>1&&!transaction.rewardPaid?.recipient
        ?el("span","Multiple recipients")
        :recipient
          ?linkButton(short(recipient),recipient,"address")
          :el("span","Contract creation");
      if(transaction.rewardPaid?.recipient&&transaction.rewardPaid.recipient!==transaction.to){
        recipientCell.title="Transfer recipient";
      }
      const row=document.createElement("tr");
      row.dataset.transactionHash=transaction.hash;
      row.dataset.transactionSnapshot=JSON.stringify(transaction);
      for(const value of [
        linkButton(short(transaction.hash),transaction.hash,"tx"),
        linkButton(short(transaction.from),transaction.from,"address"),
        recipientCell,
        transactionAmountCell(transaction),
      ]){
        const cell=document.createElement("td");
        if(value instanceof Node)cell.append(value);
        else cell.textContent=String(value??"—");
        row.append(cell);
      }
      return row;
    }
    function updateTransactionRows(body,items){
      const previous=new Map([...body.querySelectorAll("tr[data-transaction-hash]")]
        .map(row=>[row.dataset.transactionHash,row]));
      const rows=items.map(transaction=>{
        const fresh=createTransactionRow(transaction);
        const existing=previous.get(transaction.hash);
        if(!existing)return fresh;
        if(existing.dataset.transactionSnapshot!==fresh.dataset.transactionSnapshot){
          existing.replaceChildren(...fresh.childNodes);
          existing.dataset.transactionSnapshot=fresh.dataset.transactionSnapshot;
        }
        return existing;
      });
      if(!rows.length){
        const empty=document.createElement("tr");
        const cell=el("td","No transactions are available on this page.","empty");
        cell.colSpan=4;
        empty.append(cell);
        rows.push(empty);
      }
      body.replaceChildren(...rows);
    }
    function updateHomeDashboard(d){
      const oldStats=content.querySelector(".overview-layout .stats");
      if(oldStats)oldStats.replaceWith(renderStats(d));

      const blockBody=$("blocks");
      if(blockBody){
        const blocks=(d.recentBlocks||[]).slice(0,5);
        const snapshot=JSON.stringify(blocks.map(block=>[block.number,block.hash]));
        if(blockBody.dataset.snapshot!==snapshot){
          const rows=blocks.map(block=>{
            const row=document.createElement("tr");
            for(const value of [
              linkButton("#"+int(block.number),String(block.number),"block"),
              fmtUtc(block.timestamp),
              int(block.transactions),
              int(block.gasUsed),
            ]){
              const cell=document.createElement("td");
              if(value instanceof Node)cell.append(value);
              else cell.textContent=String(value??"—");
              row.append(cell);
            }
            return row;
          });
          if(!rows.length){
            const row=document.createElement("tr");
            const cell=el("td","No records are available in this response.","empty");
            cell.colSpan=4;
            row.append(cell);
            rows.push(row);
          }
          blockBody.dataset.snapshot=snapshot;
          blockBody.replaceChildren(...rows);
        }
      }

      const transferBody=$("recent-arithm-transfers-body");
      if(transferBody){
        const transfers=(Array.isArray(d.recentPayoutActivity)?d.recentPayoutActivity:[]).slice(-5).reverse();
        const snapshot=JSON.stringify(transfers);
        if(transferBody.dataset.snapshot!==snapshot){
          const rows=transfers.map(transfer=>{
            const item=document.createElement("div");
            item.className="detail-row";
            item.style.gridTemplateColumns="1fr auto";
            item.append(
              linkButton("Block "+int(transfer.blockNumber),String(transfer.blockNumber),"block"),
              el("span",fmtArithm(transfer.amountWei)),
            );
            return item;
          });
          if(!rows.length)rows.push(el("div","No confirmed ARITHM transfers are available in the current dashboard response.","empty"));
          transferBody.dataset.snapshot=snapshot;
          transferBody.replaceChildren(...rows);
        }
      }
    }
    async function loadTransactionPage(offset,{silent=false}={}){
      const requestId=++transactionPageRequest;
      transactionPageOffset=offset;
      const body=$("latest-transactions");
      const pager=$("transaction-pager");
      if(!body||!pager)return;
      if(!silent){
        body.replaceChildren();
        const loading=document.createElement("tr");
        const loadingCell=el("td","Loading transactions…","empty");
        loadingCell.colSpan=4;
        loading.append(loadingCell);
        body.append(loading);
        pager.replaceChildren(el("span","Loading transactions…","panel-note"));
      }
      try{
        const page=await api("./api/transactions?offset="+offset+"&limit=10");
        if(requestId!==transactionPageRequest)return;
        const items=Array.isArray(page.items)?page.items:[];
        updateTransactionRows(body,items);
        pager.replaceChildren(el("span","Page "+(Math.floor(offset/10)+1),"panel-note"));
        const controls=document.createElement("div");
        controls.className="pager-controls";
        const previous=el("button","Previous","quiet-btn");
        const next=el("button","Next","quiet-btn");
        previous.disabled=!page.hasPreviousPage;
        next.disabled=!page.hasNextPage;
        previous.addEventListener("click",()=>loadTransactionPage(Math.max(0,offset-10)));
        next.addEventListener("click",()=>loadTransactionPage(offset+10));
        controls.append(previous,next);
        pager.append(controls);
      }catch(error){
        if(requestId!==transactionPageRequest)return;
        body.replaceChildren();
        const row=document.createElement("tr");
        const cell=el("td","Transaction history unavailable: "+error.message,"empty error");
        cell.colSpan=4;
        row.append(cell);
        body.append(row);
        const retry=el("button","Retry","quiet-btn");
        retry.type="button";
        retry.addEventListener("click",()=>loadTransactionPage(offset));
        pager.replaceChildren(retry);
      }
    }
    async function renderTokens(){
      setTitle("Market tokens","Market tokens for assets shielded from every active chain. Token holdings remain distinct from native ARITHM.");
      content.replaceChildren();
      const panel=tablePanel("Indexed ERC-20 contracts","Registered market-token contracts.",["Token","Market ID","Source chain","Supply","Transfers","Coverage"],[],"token-list-table");
      content.append(panel);
      const body=$("token-list-table");
      body.replaceChildren();
      const loadingRow=document.createElement("tr");
      const loadingCell=el("td","Loading token index…","empty");
      loadingCell.colSpan=6;
      loadingRow.append(loadingCell);
      body.append(loadingRow);
      try{
        const d=await api("./api/tokens?offset="+tokenOffset+"&limit="+tokenPage);
        body.replaceChildren();
        if(!d.items?.length){
          const row=document.createElement("tr");
          const cell=el("td","No ERC-20 token contracts in this index.","empty");
          cell.colSpan=6;
          row.append(cell);
          body.append(row);
        }
        for(const token of d.items||[]){
          const row=document.createElement("tr");
          const nameCell=document.createElement("td");
          nameCell.append(linkButton((token.symbol||"Token")+" · "+short(token.address),token.address,"token"));
          nameCell.append(el("span",(token.name||"")+(token.legacy?" · retired factory":""),"cell-note"));
          row.append(
            nameCell,
            el("td",token.marketId||"—"),
            el("td",chainLabel(token.sourceChainId,token.sourceChainName)),
            el("td",token.totalSupply==null?"—":fmtAmount(token.totalSupply,token.decimals,token.symbol)),
            el("td",int(token.transferCount)),
            el("td","From "+int(token.indexedFromBlock)+" through "+int(token.indexedThroughBlock)),
          );
          body.append(row);
        }
        const pager=document.createElement("div");
        pager.className="pager";
        pager.append(el("span","Showing "+(d.totalCount?tokenOffset+1:0)+"–"+Math.min(tokenOffset+(d.items||[]).length,d.totalCount||0)+" of "+int(d.totalCount)));
        const controls=document.createElement("div");
        controls.className="pager-controls";
        const previous=el("button","Previous","quiet-btn");
        const next=el("button","Next","quiet-btn");
        previous.disabled=tokenOffset<=0;
        next.disabled=tokenOffset+(d.items||[]).length>=d.totalCount;
        previous.addEventListener("click",()=>{tokenOffset=Math.max(0,tokenOffset-tokenPage);renderTokens()});
        next.addEventListener("click",()=>{tokenOffset+=tokenPage;renderTokens()});
        controls.append(previous,next);
        pager.append(controls);
        panel.append(pager);
      }catch(error){
        showError(error,renderTokens);
      }
    }
    function detailSection(title,fill){const s=document.createElement("section");s.className="detail-section";s.append(el("div",title,"section-head"));const rows=document.createElement("div");rows.className="detail-rows";s.append(rows);fill(rows,s);return s}
    function hero(kicker,title,sub){const h=document.createElement("header");h.className="detail-hero";h.append(el("div",kicker,"eyebrow"),el("h2",title),el("p",sub));return h}
    async function renderAddress(address){
      setTitle("Address details","Wallet ledger, native balance, and indexed vault context.");
      content.replaceChildren(el("div","Loading address ledger…","state-card"));
      try{
        const d=await api("./api/addresses/"+encodeURIComponent(address));
        content.replaceChildren(hero("Address ledger",address,"Ledger snapshot · block "+int(d.headBlock)));
        const grid=document.createElement("div");
        grid.className="detail-grid";
        grid.append(
          detailSection("Account & native asset",r=>{
            row(r,"Address",d.address,"mono");
            row(r,"Native balance · ARITHM",fmtArithm(d.nativeBalanceWei));
            row(r,"Nonce",int(d.nonce));
            row(r,"Account type",d.accountType||"Unknown");
            row(r,"Ledger head",int(d.headBlock));
            row(r,"Indexed blocks",int(d.indexedFromBlock)+"–"+int(d.indexedThroughBlock));
          }),
          detailSection("UserVault context",r=>{
            row(r,"UserVault",d.userVault?.address||"No UserVault reported");
            row(r,"Owner",d.userVault?.owner||"—","mono");
            if(!d.userVault)row(r,"Context","No UserVault association returned for this address.");
          }),
        );
        const tokens=(d.marketTokenBalances||[]).map(token=>[
          linkButton((token.symbol||"Token")+" · "+short(token.address),token.address,"token"),
          token.name||"—",
          fmtAmount(token.balanceRaw,token.decimals,token.symbol),
          token.holderAddress||address,
        ]);
        grid.append(tablePanel("ERC-20 ledger balances","Contract balances · separate from native ARITHM",["Token contract","Name","Token balance","Ledger holder"],tokens,"address-token-balances"));
        const positions=(d.backingPositions||[]).map(position=>[
          position.marketId?short(position.marketId):"—",
          position.symbol||"—",
          position.amountRaw==null?"—":fmtAmount(position.amountRaw,position.decimals,position.symbol),
          position.active?"Active":"Inactive",
          position.unlockAt?fmtUtc(position.unlockAt):"—",
          position.transactionHash?linkButton(short(position.transactionHash),position.transactionHash,"tx"):"—",
        ]);
        grid.append(tablePanel("BackingVault positions","Position records returned by the address index",["Market ID","Asset","Position amount","State","Unlock","Transaction"],positions,"address-positions"));
        content.append(grid);
      }catch(error){
        showError(error,()=>renderAddress(address));
      }
    }
    async function renderToken(address,offset=0){
      setTitle("ERC-20 token","Token metadata and indexed transfer activity. ERC-20 amounts are not native ARITHM.");
      content.replaceChildren(el("div","Loading token details…","state-card"));
      try{
        const d=await api("./api/tokens/"+encodeURIComponent(address)+"?offset="+offset+"&limit=25");
        const t=d.token||{};
        content.replaceChildren(hero("Market token · ERC-20",(t.symbol||"Token")+" · "+(t.name||"Unnamed asset"),t.address||address));
        const grid=document.createElement("div");
        grid.className="detail-grid token-detail-grid";
        grid.append(detailSection("Contract & index",r=>{
          row(r,"Contract address",t.address||address,"mono");
          row(r,"Market ID",t.marketId||"—");
          if(t.factory)row(r,"Token factory",t.factory+(t.legacy?" (retired)":""),"mono");
          row(r,"Source chain",chainLabel(t.sourceChainId,t.sourceChainName));
          row(r,"Source token",sourceTokenNode(t.sourceToken,t.sourceTokenUrl,t.nativeSource),"mono");
          row(r,"Decimals",t.decimals??"—");
          row(r,"Total supply",t.totalSupply==null?"—":fmtAmount(t.totalSupply,t.decimals,t.symbol));
          row(r,"Indexed transfer count",int(t.transferCount));
          row(r,"Chain head",int(d.headBlock));
          row(r,"Indexed from block",int(d.indexedFromBlock??t.indexedFromBlock));
          row(r,"Indexed through block",int(d.indexedThroughBlock??t.indexedThroughBlock));
        }));
        content.append(grid);
        const transferPanel=tablePanel("Recent transfers","Indexed transfer logs · values formatted using token decimals",["Transaction","Block","Log index","From","To","Amount"],[],"token-transfers");
        content.append(transferPanel);
        const body=$("token-transfers");
        body.replaceChildren();
        for(const x of d.transfers||[]){
          const tr=document.createElement("tr");
          tr.append(...[
            linkButton(short(x.transactionHash),x.transactionHash,"tx"),
            linkButton(int(x.blockNumber),String(x.blockNumber),"block"),
            String(x.logIndex),
            linkButton(short(x.from),x.from,"address"),
            linkButton(short(x.to),x.to,"address"),
            fmtAmount(x.value,t.decimals,t.symbol),
          ].map(value=>{
            const td=document.createElement("td");
            if(value instanceof Node)td.append(value);
            else td.textContent=value;
            return td;
          }));
          body.append(tr);
        }
        if(!d.transfers?.length){
          const tr=document.createElement("tr");
          const cell=el("td","No transfers in this page of indexed data.","empty");
          cell.colSpan=6;
          tr.append(cell);
          body.append(tr);
        }
        const pager=document.createElement("div");
        pager.className="pager";
        pager.append(el("span","Showing "+(d.transfers?.length?offset+1:0)+"–"+(offset+(d.transfers?.length||0))+" of "+int(d.totalCount)+" indexed transfers"));
        const controls=document.createElement("div");
        controls.className="pager-controls";
        const previous=el("button","Previous","quiet-btn");
        const next=el("button","Next","quiet-btn");
        previous.disabled=offset<=0;
        next.disabled=offset+(d.transfers?.length||0)>=d.totalCount;
        previous.addEventListener("click",()=>renderToken(address,Math.max(0,offset-25)));
        next.addEventListener("click",()=>renderToken(address,offset+25));
        controls.append(previous,next);
        pager.append(controls);
        transferPanel.append(pager);
      }catch(error){
        showError(error,()=>renderToken(address,offset));
      }
    }
    async function renderTransaction(hash){
      setTitle("Transaction details","Transaction, native call value, and confirmed token transfers.");
      content.replaceChildren(el("div","Loading transaction…","state-card"));
      try{
        const [tx,receipt]=await Promise.all([
          rpc("eth_getTransactionByHash",[hash]),
          rpc("eth_getTransactionReceipt",[hash]),
        ]);
        if(!tx)throw Error("Transaction not found.");
        const block=tx.blockNumber
          ?await rpc("eth_getBlockByNumber",[tx.blockNumber,false]).catch(()=>null)
          :null;
        content.replaceChildren(hero(
          "Transaction",
          hash,
          receipt?(receipt.status==="0x1"?"Confirmed · successful execution":"Confirmed · execution failed"):"Pending / receipt not yet available",
        ));
        const arithmosTransfers=receipt?.status==="0x1"?getArithmosTransfersFromReceipt(receipt):[];
        const erc20Transfers=receipt?.status==="0x1"?getErc20TransfersFromReceipt(receipt):[];
        const metadataEntries=await Promise.all(
          [...new Set(erc20Transfers.map(transfer=>transfer.tokenAddress))]
            .map(async address=>[address,await getErc20Metadata(address)]),
        );
        const metadataByAddress=new Map(metadataEntries);
        const grid=document.createElement("div");
        grid.className="detail-grid transaction-grid";
        const mainPanel=detailSection("Transaction",r=>{
            row(r,"Transaction hash",tx.hash,"mono");
            row(r,"Block",tx.blockNumber?linkButton(int(tx.blockNumber),String(BigInt(tx.blockNumber)),"block"):"Pending");
            row(r,"Timestamp (UTC)",block?.timestamp?fmtUtc(block.timestamp):tx.blockNumber?"Unavailable":"Pending");
            row(r,"From",tx.from,"mono");
            row(r,"To",tx.to||"Contract creation","mono");
            row(r,"Nonce",int(tx.nonce));
            row(r,"Native call value",fmtArithm(tx.value));
            row(r,"Input data",tx.input==="0x"?"No input data":short(tx.input));
          });
        mainPanel.classList.add("transaction-main");
        const executionPanel=detailSection("Execution",r=>{
            row(r,"Status",receipt?(receipt.status==="0x1"?"Success":"Failed"):"Pending");
            row(r,"Gas limit",int(tx.gas));
            row(r,"Gas used",receipt?int(receipt.gasUsed):"Not available");
            row(r,"Effective gas price",receipt?.effectiveGasPrice?int(receipt.effectiveGasPrice)+" wei":"Not available");
            const parts=feeParts(receipt,block?.baseFeePerGas);
            row(r,"Transaction fee",parts?fmtArithmFine(parts.fee):"Not available");
            row(r,"Burned",parts?fmtArithmFine(parts.burned):"Not available");
            row(r,"Tip to validator",parts?fmtArithmFine(parts.tip):"Not available");
            row(r,"Transaction index",receipt?int(receipt.transactionIndex):"—");
            row(r,"Logs",receipt?int(receipt.logs?.length||0):"—");
          });
        executionPanel.classList.add("transaction-execution");
        const arithmPanel=detailSection("ARITHM transfers",r=>{
            if(!receipt){row(r,"Transfer status","Receipt not available yet.");return}
            if(receipt.status!=="0x1"){row(r,"Transfer status","Execution failed; no confirmed transfers.");return}
            if(!arithmosTransfers.length){row(r,"Transfer status","No supported ARITHM transfer event was found in this receipt.");return}
            for(const transfer of arithmosTransfers){
              row(r,"From",linkButton(short(transfer.from),transfer.from,"address"));
              row(r,"Recipient",linkButton(short(transfer.recipient),transfer.recipient,"address"));
              row(r,"Amount",fmtArithm(transfer.amountWei));
            }
          });
        arithmPanel.classList.add("transaction-arithm");
        const erc20Panel=detailSection("ERC-20 transfers",r=>{
            if(!receipt){row(r,"Transfer status","Receipt not available yet.");return}
            if(receipt.status!=="0x1"){row(r,"Transfer status","Execution failed; no confirmed transfers.");return}
            if(!erc20Transfers.length){row(r,"Transfer status","No ERC-20 Transfer logs were found in this receipt.");return}
            for(const transfer of erc20Transfers){
              const metadata=metadataByAddress.get(transfer.tokenAddress)||{symbol:null,decimals:null};
              const symbol=metadata.symbol||("ERC-20 · "+short(transfer.tokenAddress));
              const amount=metadata.decimals===null
                ?int(transfer.amountRaw)+" raw units"
                :fmtAmount(transfer.amountRaw,metadata.decimals,symbol);
              row(r,"Token",linkButton(short(transfer.tokenAddress),transfer.tokenAddress,"address"));
              row(r,"From",linkButton(short(transfer.from),transfer.from,"address"));
              row(r,"Recipient",linkButton(short(transfer.to),transfer.to,"address"));
              row(r,"Amount",amount);
              row(r,"Log index",transfer.logIndex);
            }
          });
        erc20Panel.classList.add("transaction-erc20");
        const leftStack=document.createElement("div");
        leftStack.className="transaction-stack";
        leftStack.append(mainPanel,executionPanel);
        const rightStack=document.createElement("div");
        rightStack.className="transaction-stack";
        rightStack.append(arithmPanel,erc20Panel);
        grid.append(leftStack,rightStack);
        content.append(grid);
      }catch(error){
        showError(error,()=>renderTransaction(hash));
      }
    }
    async function renderBlock(number){setTitle("Block details","Committed block data retrieved from the Arithmos RPC.");content.replaceChildren(el("div","Loading block…","state-card"));try{const block=await rpc("eth_getBlockByNumber",[number==="latest"?"latest":"0x"+BigInt(number).toString(16),true]);if(!block)throw Error("Block not found.");const txList=block.transactions||[];let tips=null;if(txList.length<=200){try{const receipts=await Promise.all(txList.map(tx=>rpc("eth_getTransactionReceipt",[typeof tx==="string"?tx:tx.hash])));tips=receipts.reduce((sum,rc)=>{const p=feeParts(rc,block.baseFeePerGas);if(!p)throw Error("receipt");return sum+p.tip},0n)}catch{tips=null}}const burnedInBlock=block.baseFeePerGas?BigInt(block.gasUsed||0)*BigInt(block.baseFeePerGas):0n;const rewardInBlock=blockRewardAt(block.number);content.replaceChildren(hero("Committed block","#"+int(block.number),"QBFT committed height · timestamp "+fmtUtc(block.timestamp)));const grid=document.createElement("div");grid.className="detail-grid";grid.append(detailSection("Block header",r=>{row(r,"Block number",int(block.number));row(r,"Block hash",block.hash,"mono");row(r,"Parent hash",block.parentHash,"mono");row(r,"Timestamp (UTC)",fmtUtc(block.timestamp));row(r,"Gas used",int(block.gasUsed));row(r,"Gas limit",int(block.gasLimit));row(r,"Miner / proposer",block.miner||"—","mono");row(r,"State root",block.stateRoot,"mono")}),detailSection("Transactions",r=>{row(r,"Transaction count",int(block.transactions.length));row(r,"Block size",int(block.size)+" bytes");row(r,"Base fee",block.baseFeePerGas?int(block.baseFeePerGas)+" wei":"Not reported")}),detailSection("Proposer earnings",r=>{row(r,"Block reward",fmtArithmFine(rewardInBlock));row(r,"Tips to proposer",tips===null?"Not available":fmtArithmFine(tips));row(r,"Proposer earned",tips===null?"Not available":fmtArithmFine(rewardInBlock+tips));row(r,"Burned",fmtArithmFine(burnedInBlock))}));content.append(grid);const rows=block.transactions.slice(0,30).map(tx=>{const hash=typeof tx==="string"?tx:tx.hash;return [linkButton(short(hash),hash,"tx"),typeof tx==="string"?"—":linkButton(short(tx.from),tx.from,"address"),typeof tx==="string"?(tx):tx.to?linkButton(short(tx.to),tx.to,"address"):"Contract creation",typeof tx==="string"?"—":fmtArithm(tx.value)]});content.append(tablePanel("Transactions in block","Showing up to 30 transactions from the block response",["Transaction","From","To","Native call value"],rows,"block-transactions"))}catch(e){showError(e,()=>renderBlock(number))}}
    async function route(){const r=routeForHash(),key=r.type+":"+r.value;if(key===currentRoute&&r.type==="home")return;currentRoute=key;$("network-status").textContent=dashboard?"Mainnet live":"Connecting to mainnet";document.querySelectorAll("[data-home],[data-tokens]").forEach(a=>a.classList.remove("active"));if(r.type==="home"){document.querySelector("[data-home]").classList.add("active");renderHome()}else if(r.type==="tokens"){document.querySelector("[data-tokens]").classList.add("active");renderTokens()}else if(r.type==="address")await renderAddress(r.value);else if(r.type==="token")await renderToken(r.value);else if(r.type==="tx")await renderTransaction(r.value);else if(r.type==="block")await renderBlock(r.value);else{setTitle("Search not understood","Enter a valid address, transaction hash, ERC-20 contract, or decimal block number.");showError(Error("Use a 20-byte 0x address, 32-byte 0x transaction hash, or decimal block number."))}}
    async function search(input){const value=input.trim();if(/^0x[0-9a-fA-F]{40}$/.test(value)){try{await api("./api/tokens/"+encodeURIComponent(value)+"?offset=0&limit=1");location.hash="token/"+value}catch(error){if(error.status===404){location.hash="address/"+value;return}showError(Error("Could not check whether this address is a registered market token. "+error.message))}return}if(/^0x[0-9a-fA-F]{64}$/.test(value)){location.hash="tx/"+value;return}if(/^(latest|[0-9]+)$/i.test(value)){location.hash="block/"+value.toLowerCase();return}showError(Error("Enter a decimal block number, transaction hash, or 20-byte address."))}
    $("search-form").addEventListener("submit",e=>{e.preventDefault();const v=$("search-input").value;if(v)search(v)});
    document.addEventListener("click",e=>{const b=e.target.closest("button[data-route]");if(b){const type=b.dataset.route,value=b.dataset.value;if(!value)return;location.hash=type==="address"?"address/"+value:type==="token"?"token/"+value:type==="tx"?"tx/"+value:"block/"+value}});
    window.addEventListener("hashchange",route);document.querySelector("[data-home]").addEventListener("click",()=>{if(!location.hash)route()});document.querySelector("[data-tokens]").addEventListener("click",()=>{tokenOffset=0});
    async function loadDashboard(){if(dashboardLoading)return;dashboardLoading=true;const hadDashboard=dashboard!==null;const refresh=$("refresh");if(refresh){refresh.disabled=true;refresh.textContent="Updating"}try{const d=await api("./api/dashboard");if(d.chainId!=="0x76aaea")throw Error("Explorer data service returned an unexpected chain ID.");dashboard=d;$("network-status").textContent=d.latestBlock===null?"Mainnet unavailable":"Mainnet live";if(routeForHash().type==="home"){if(!hadDashboard||!$("latest-transactions"))renderHome();else{updateHomeDashboard(d);if(transactionPageOffset===0)void loadTransactionPage(0,{silent:true})}}}catch(e){$("network-status").textContent="Data unavailable";if(!dashboard&&routeForHash().type==="home")showError(e,loadDashboard)}finally{dashboardLoading=false;if($("refresh")){$("refresh").disabled=false;$("refresh").textContent="Refresh"}}}
    loadDashboard();route();setInterval(()=>{if(!document.hidden)void loadDashboard()},10000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)void loadDashboard()});
  </script>
</body>
</html>`;

export const EXPLORER_DEEP_LINK_PATH =
  /^\/(?:tx\/0x[0-9a-fA-F]{64}|address\/0x[0-9a-fA-F]{40}|token\/0x[0-9a-fA-F]{40}|block\/(?:latest|[0-9]+))\/?$/;

export function isExplorerPagePath(url = "/") {
  const pathname = new URL(url, "http://localhost").pathname;
  return pathname === "/" || pathname === "/explorer" || EXPLORER_DEEP_LINK_PATH.test(pathname);
}

export function serveArithmosExplorer(req, res, { rpcUrl = "/rpc", network = ARITHMOS_NETWORKS.mainnet } = {}) {
  if (req.method !== "GET" || !isExplorerPagePath(req.url)) {
    res.writeHead(404, {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
    });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  const rpcOrigin = rpcUrl.startsWith("/") ? "'self'" : new URL(rpcUrl).origin;
  res.writeHead(200, {
    "cache-control": "no-store",
    "content-security-policy": `default-src 'self'; connect-src 'self' ${rpcOrigin}; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`,
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  const html = ARITHMOS_EXPLORER_HTML.replace(
    "__ARITHMOS_TRANSACTION_AMOUNT_HELPER__",
    `(${getArithmosTransactionAmount.toString()})`,
  ).replace(
    "__ARITHMOS_TRANSFER_DECODER__",
    `(${getArithmosTransfersFromReceipt.toString()})`,
  ).replace(
    "__ERC20_TRANSFER_DECODER__",
    `(${getErc20TransfersFromReceipt.toString()})`,
  ).replace(
    '"__ARITHMOS_RPC_URL__"',
    JSON.stringify(rpcUrl),
  );
  res.end(applyNetworkToHtml(html, network));
}
