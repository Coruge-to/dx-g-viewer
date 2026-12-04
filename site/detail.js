// 採点詳細パネル。保管庫(dataset/history.jsonl)の1件分のデータだけで、1枚のSVGを組み立て、PNG画像にして表示する。
//   - API呼び出しなし / 外部ライブラリなし / 外部フォントなし(SVGを画像化するとき、外部フォントは使えないため)
//   - 画像(<img>)として表示するので、右クリックの「画像をコピー/保存」、スマホの長押しの保存がそのまま使える
//   - 点数の数字・ビブラートの波形は、公式DAM★ともの画像の字形を、ベクトル(SVGパス)に変換した assets.js から描く
// ?v=__VER__ は、公開(GitHub Actions)のとき、commitの識別子に置き換わる(古いキャッシュが残らないように)。Streamlit版・ローカルでは、そのままで動く
import { ASSETS } from "./assets.js?v=__VER__";
import { VIBG } from "./vib_gif.js?v=__VER__";

const FONT = `Arial, 'Yu Gothic', sans-serif`;   // 自前の表(app.py)と同じ
const YEL = "#ffee33", WHITE = "#ffffff", BG = "#222222";

let uid = 0;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
// 点数を、小数第3位までそろえる(公式のデータは、文字列で、末尾の0が省略される: "1.1" "1.89" "98.07" "93")。 数値でなければ、そのまま
const fix3 = (v) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v).toFixed(3) : String(v ?? ""));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const f = (n) => (Math.round(n * 10) / 10).toString();

function T(x, y, txt, { size = 12, fill = WHITE, anchor = "start", stroke = "" } = {}) {
  const st = stroke ? ` stroke="${stroke}" stroke-width="3" paint-order="stroke" stroke-linejoin="round"` : "";
  return `<text x="${f(x)}" y="${f(y)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}"${st}>${esc(txt)}</text>`;
}

// ---------- 文字幅の計測 (コメントの折り返し用) ----------
let _ctx = null;
function measure(txt, size) {
  _ctx ??= document.createElement("canvas").getContext("2d");
  _ctx.font = `bold ${size}px ${FONT}`;
  return _ctx.measureText(txt).width;
}
// ♭(フラット)は、書体の字をそのまま使うが、そのままだと、全角の幅(15px)で、前後に隙間ができて浮き、大文字より背も高い(約12.6px。大文字は約10.8px)。
// そこで、端末が選んだ書体の ♭ の、実際に描かれる範囲を、canvasで測り、(1) 左右の余白を削り、(2) 上端と下端を、大文字(E・D など)の上端とベースラインに、揃える。
// 測るのは、書体の字そのもの(端末ごとに、違う書体でも、同じ方法で揃う)。 測れなかったとき(0や NaN)は、Windows(Yu Gothic)での実測値を使う。
const FLAT_GAP = 1.0;    // ♭の前後の間隔(15pxの文字のとき。size に比例)
// ♭の棒の太さを、大文字 I の棒の太さの何倍にそろえるか。 書体の ♭ は細い(Windowsで I の0.2倍、iPhone はさらに細い)ので、足りない分だけ、縁取りで太らせる。
// 太らせる量は、端末の書体ごとに、棒の太さを測って決める(固定の太らせ量だと、書体が細い iPhone で、細すぎた)。
// スマホ(画面幅1000px未満。表のスマホ版と同じ区切り)は、iPhone の実機で 0.5 がちょうどよかった。 PC は、0.5 だと太すぎ、Windows で今までの見た目(固定0.3px ≒ 0.35倍)がよかった(2026-11-23)。
const FLAT_STEM_NARROW = 0.5, FLAT_STEM_WIDE = 0.35;
let flatWide = true;   // いま組み立てている画面が、PC用か(buildDetailSVG が決める。もう片方を先に作るときも、その画面の太さになる)
const flatStem = () => (flatWide ? FLAT_STEM_WIDE : FLAT_STEM_NARROW);
// 字の範囲は、measureText の actualBoundingBox ではなく、実際に描いた絵のピクセルから測る。
// (iPhone の Safari 系では、actualBoundingBoxLeft/Right が、字の範囲ではなく、送り幅いっぱい(0〜100)で返り、余白を削れなかった。 2026-11-22 に、実機で確認)
function inkBox(ch) {
  const S = 200, ox = 50, oy = 150;                                   // 100px の字を、(50,150)=左端・ベースライン に描く
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.font = `bold 100px ${FONT}`;
  g.textBaseline = "alphabetic";
  g.fillStyle = "#000";
  g.fillText(ch, ox, oy);
  const d = g.getImageData(0, 0, S, S).data;
  let x0 = S, x1 = -1, y0 = S, y1 = -1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (d[(y * S + x) * 4 + 3] > 64) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  // 棒の太さ: 字の上から10〜30%の行(♭は、棒だけの部分。I は、全体が棒)の、画素の濃さの合計(em)。 縁のぼけも含めて、小数まで出る
  const h = y1 + 1 - y0;
  let s = 0, n = 0;
  for (let y = Math.round(y0 + h * 0.1); y <= Math.round(y0 + h * 0.3); y++) { let r = 0; for (let x = 0; x < S; x++) r += d[(y * S + x) * 4 + 3] / 255; s += r; n++; }
  return { l: (x0 - ox) / 100, r: (x1 + 1 - ox) / 100, asc: (oy - y0) / 100, desc: (y1 + 1 - oy) / 100, stem: s / n / 100 };
}
let _flat = null;
function flatMetrics() {
  if (_flat) return _flat;
  let v = null;
  try { const b = inkBox("♭"), e = inkBox("E"), i = inkBox("I"); if (b && e && i) v = { asc: b.asc, desc: b.desc, l: b.l, r: b.r, cap: e.asc, stem: b.stem, stemI: i.stem }; } catch { /* canvas が読めない環境 */ }
  const ok = v && [v.asc, v.desc, v.l, v.r, v.cap, v.stem, v.stemI].every(Number.isFinite) && v.asc + v.desc > 0.2 && v.r - v.l > 0.05 && v.r - v.l < 0.9 && v.cap > 0.3 && v.stem > 0 && v.stemI > 0.05;
  return (_flat = ok ? v : { asc: 0.8, desc: 0.04, l: 0.4, r: 0.71, cap: 0.72, stem: 0.0346, stemI: 0.1446 });   // 代用は、Windows(Yu Gothic)の実測値
}
// str の ♭ を、上の方法で揃えて、文字と ♭ を、横に並べる。 {svg, end(右端のx)} を返す。
// 縁取りで太らせると、その半分(w/2)だけ、字が上下左右にふくらむ。 縁取りを含めた外側が、大文字の高さ・ベースラインに合うように、♭の大きさと位置を補正する。
function textWithFlats(x, y, str, size, fill) {
  const parts = String(str ?? "").split("♭");
  let svg = "", cx = x;
  parts.forEach((p, i) => {
    if (p) { svg += `<text x="${f(cx)}" y="${y}" font-size="${size}" fill="${fill}">${esc(p)}</text>`; cx += measure(p, size); }
    if (i < parts.length - 1) {
      const m = flatMetrics(), gap = (FLAT_GAP * size) / 15, target = flatStem() * m.stemI * size;   // target: 目標の棒の太さ(px)
      let fs = (size * m.cap) / (m.asc + m.desc), w = 0;
      for (let k = 0; k < 4; k++) { w = Math.max(0, target - m.stem * fs); fs = (size * m.cap - w) / (m.asc + m.desc); }   // 太らせる分、♭を小さくして、外側の高さを保つ
      w = Math.max(0, target - m.stem * fs);
      const x0 = cx + gap;
      svg += `<text x="${(x0 + w / 2 - m.l * fs).toFixed(2)}" y="${(Number(y) - m.desc * fs - w / 2).toFixed(2)}" font-size="${fs.toFixed(2)}" fill="${fill}"${w > 0 ? ` stroke="${fill}" stroke-width="${w.toFixed(2)}" stroke-linejoin="round"` : ""}>♭</text>`;
      cx = x0 + (m.r - m.l) * fs + w + gap;
    }
  });
  return { svg, end: cx };
}
// 黄色い小さなラベル(合計・タイプ・キー)と、白い値の間の余白(px)。 隙間なしだと、「計6.1」「プボックス」「ー±0」が、くっついて見えた。
// 決め方(2026-11-23、ユーザーの定義): 下段の左の項目(安定性の「まっすぐ」)の右端と、その下の青線の右端の余白 m(ほぼ無い。いまは -1px)を、
// 「タイプ ボックス型」(タイプの値で最長の5文字)の「型」の右端と、右の青線の右端の余白に、等しくする。 そのときの「プ」と「ボ」の間の余白を、3か所に使う。
// 座標は、下の描画と同じ値: 左の青線 10〜216、「まっすぐ」の x=173(11px)、右の青線 225〜440、「タイプ」の x=338(11px)・値は 13px
let _labelGap = null;
function labelGap() {
  if (_labelGap === null) {
    const m = 216 - (173 + measure("まっすぐ", 11));
    _labelGap = Math.max(0, 440 - m - (338 + measure("タイプ", 11) + measure("ボックス型", 13)));
  }
  return _labelGap;
}
// 音程・表現力の行(正確率〜フォール)の、ラベル ⇔ 数値 ⇔ 単位の間の余白(2026-11-23、ユーザーの定義)。 labelGap(5px)では、やり過ぎだった。
// 一番右の項目「フォール N回」(N は1桁。x=358 から)の、「回」の右端が、グラフの右端に、ちょうど合う間隔にする。
// グラフの右端 = sectionSVG の x0 + W - Rm = 11 + 420 - 6 = 425(目盛りの線の右端)
const STAT_RIGHT = 425;
let _statGap = null;
function statGap() {
  if (_statGap === null) _statGap = Math.max(0, (STAT_RIGHT - 358 - (measure("フォール", 11) + measure("0", 15) + measure("回", 11))) / 2);
  return _statGap;
}
// キーの表記: 保管庫の全角の ＋ ・ － を、半角の + ・ − (U+2212。+ と同じ幅の、本物のマイナス)にそろえる(±0 は、もともと半角)
const keyText = (k) => String(k ?? "±0").replace(/＋/g, "+").replace(/[－-]/g, "−");
const NO_HEAD = "、。，．）」』】！？ー・ぁぃぅぇぉっゃゅょ)>＞〉》]"; // 行頭に来ないようにする文字 (簡易の禁則処理)
// 分析レポートの折り返し(ルール):
//   1) 文(。！？)の途中では改行しない。1文が1行に収まらないときだけ、文字単位で折り返す
//   2) 行数が最少になる割り振りを選ぶ
//   3) 行数が同じなら、各行の余り幅の2乗和が最小(=行の長さが最も均等)になる割り振りを選ぶ。最後の行も含めるので、短い文が先で長い方が後に来やすい
export function wrapJa(txt, size, maxW) {
  const sentences = String(txt ?? "").match(/[^。！？!?]+[。！？!?]*/g) ?? [];
  const units = [];
  for (const s of sentences) {
    if (measure(s, size) <= maxW) { units.push(s); continue; }
    let cur = "";
    for (const ch of s) {
      if (cur && measure(cur + ch, size) > maxW && !NO_HEAD.includes(ch)) { units.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) units.push(cur);
  }
  const n = units.length, best = Array(n + 1).fill(null);
  best[0] = { lines: 0, cost: 0, from: -1 };
  for (let i = 1; i <= n; i++) {
    for (let j = i - 1; j >= 0; j--) {
      if (!best[j]) continue;
      const w = measure(units.slice(j, i).join(""), size);
      if (w > maxW) { if (j < i - 1) break; continue; }
      const cand = { lines: best[j].lines + 1, cost: best[j].cost + (maxW - w) ** 2, from: j };
      if (!best[i] || cand.lines < best[i].lines || (cand.lines === best[i].lines && cand.cost < best[i].cost)) best[i] = cand;
    }
  }
  const out = [];
  for (let i = n; i > 0; i = best[i].from) out.unshift(units.slice(best[i].from, i).join(""));
  return out;
}

// 曲名・アーティスト名の折り返し: 英単語は途中で切らず、日本語は1文字ずつ。長くても省略せず、全部表示する
export function wrapTitle(txt, size, maxW) { return wrapMixed(txt, size, maxW); }
function wrapMixed(txt, size, maxW) {
  const tokens = String(txt ?? "").match(/[A-Za-z0-9'’.,!?&:;\-_()\[\]\/+~]+|\s+|[\s\S]/gu) ?? [];
  const lines = []; let cur = "";
  const push = () => { if (cur.trim()) lines.push(cur.trimEnd()); cur = ""; };
  for (const tk of tokens) {
    if (measure(cur + tk, size) <= maxW) { cur += tk; continue; }
    if (/^\s+$/.test(tk)) { push(); continue; }
    // 行頭に来てはいけない文字(閉じ括弧「>」「)」や句読点)は、1文字だけ次の行に落とさず、直前の1文字といっしょに次の行へ送る
    if (NO_HEAD.includes(tk[0]) && cur.length > 1) {
      let moved = tk;                                    // 行頭に来てよい文字に当たるまで、前の文字を、いっしょに次の行へ送る
      while (cur.length > 1 && NO_HEAD.includes(moved[0])) { moved = cur.slice(-1) + moved; cur = cur.slice(0, -1); }
      push(); cur = moved; continue;
    }
    push();
    if (measure(tk, size) <= maxW) { cur = tk; continue; }
    for (const ch of tk) { if (cur && measure(cur + ch, size) > maxW) push(); cur += ch; }
  }
  push();
  return lines.length ? lines : [""];
}

// ---------- 共通の定義 (グラデーション・ぼかし) ----------
function defs(p) {
  const rb = [[0.08, "#ff5300"], [0.16, "#f9fa01"], [0.24, "#93ed0e"], [0.32, "#11b82f"], [0.4, "#00c069"], [0.48, "#00e3c1"], [0.56, "#00d5fc"], [0.64, "#0045b2"], [0.72, "#110190"], [0.8, "#af00be"], [0.88, "#ff0044"]];
  return `<defs>
    <linearGradient id="${p}go" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" stop-color="#d746fe"/><stop offset=".45" stop-color="#d746fe"/><stop offset=".6" stop-color="#b646f9"/><stop offset=".75" stop-color="#8d46f3"/><stop offset=".9" stop-color="#6545ee"/><stop offset="1" stop-color="#5d3eed"/></linearGradient>
    <linearGradient id="${p}gi" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" stop-color="#fef9ff"/><stop offset=".45" stop-color="#fdfbff"/><stop offset="1" stop-color="#ebdffe"/></linearGradient>
    <linearGradient id="${p}gt" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100"><stop offset="0" stop-color="#f9e2a2"/><stop offset="1" stop-color="#f0c56f"/></linearGradient>
    <linearGradient id="${p}gr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="100">${rb.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>
    <linearGradient id="${p}lit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4faff"/><stop offset="1" stop-color="#9fcdf0"/></linearGradient>
    <linearGradient id="${p}sep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#112277"/><stop offset=".1" stop-color="#2255cc"/><stop offset=".3" stop-color="#66ccff"/><stop offset=".5" stop-color="#99ddff"/><stop offset=".7" stop-color="#66ccff"/><stop offset=".9" stop-color="#2255cc"/><stop offset="1" stop-color="#112277"/></linearGradient>
    <radialGradient id="${p}rad" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#8cc6ee" stop-opacity=".6"/><stop offset="1" stop-color="#3a9bd8" stop-opacity=".92"/></radialGradient>
    <filter id="${p}glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter>
    <filter id="${p}halo" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter>
    <filter id="${p}blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter>
  </defs>`;
}
const sep = (p, x, y, w) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="2" fill="url(#${p}sep)"/>`;

// ---------- 点数の大きな数字 (公式画像の字形をベクトル化したもの) ----------
function glyph(g, x, y, scale, kind, p, sx = 1, sy = 1, layer = "both") {
  const outFill = kind === "h100" ? `url(#${p}gr)` : `url(#${p}go)`;
  const inFill = kind === "ten" ? `url(#${p}gt)` : kind === "h100" ? "#ffffff" : `url(#${p}gi)`;
  const glow = kind === "h100" ? `url(#${p}gr)` : kind === "ten" ? "#d070e8" : "#e070ff";
  // layer: "out"=縁とぼかしだけ / "in"=中の白だけ / "both"=両方。100.000 は、隣の字の縁が白を削らないよう、全部の縁を描いてから 全部の白を重ねる
  const outer = `<path d="${g.out}" fill="${glow}" opacity="1" filter="url(#${p}glow)"/><path d="${g.out}" fill="${kind === "digit" ? "#ff9cf8" : glow}" opacity=".75" filter="url(#${p}halo)"/><path d="${g.out}" fill="${outFill}"${kind === "h100" ? ` stroke="${outFill}" stroke-width="${H100.stroke}" stroke-linejoin="round"` : ""}/>`;
  const inner = `<path d="${g.inn}" fill="${inFill}"/>`;
  const body = layer === "out" ? outer : layer === "in" ? inner : outer + inner;
  // 縦の倍率だけは、細かい値(小数3桁)のまま使う。f() は小数1桁に丸めるので、0.55 などが 0.5 か 0.6 に跳んでしまう。
  // 横の倍率は、100.000 の幅を実測で合わせた値のため、あえて f() のままにしている(変えると幅が変わる)
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(scale * sx)} ${Math.round(scale * sy * 1000) / 1000})">${body}</g>`;
}
const SCORE_CELL_BIG = 77, SCORE_CELL_SMALL = 46;   // 整数部・小数部の、1桁の最小の幅(元の字形の幅。0=77/48, 6=77/47)
// 100.000 の見た目の設定。字形の単位(元の画像の画素)で書く
//   stroke: 虹色の縁取りに足す太さ(外側へ半分ずつ広がる)。字の間の隙間を、縁取りでつなぐ
//   cell1:  「1」の最小の幅(0なら字の幅のまま。大きいほど、1の左右があく)
//   pads:   「1 0 0 . 0 0 0」の各字の右に足す余白(マイナスで詰める)
const H100 = { stroke: 10, cell1: 0, pads: [-2, -2, -12, 0, 0, 0, 0] };   // 「100」を点の側へ寄せ(-12)、縁取りが100と.000でつながるようにした。最後の0の後ろは余白なし(90点台と同じ隙間になる)
// 100.000 の数字の並びの幅(px)。縁取り(stroke)の分も含めた外形が、99.999(9・9・点・9・9・9)の並びと同じ幅になるよう、
// 横の倍率を決める。縦も、縁取りの分だけ大きくなるのを打ち消すよう縮める(字の縦の長さ100に stroke を足した長さを、100に戻す)。
// 桁が1つ多く 画像の左にはみ出すので、余白(pads)を変えても、この幅に収まる
// 縦: 縁取りが上下にはみ出すので、字を縦に縮めて、99.000 と上下の端をそろえる。H100_SY=縮める倍率、H100_DY=縦の位置の補正(字形の単位。マイナスで上へ)。並べて見比べて決めた
const H100_SY = 0.94, H100_DY = -0.6;
const H100_W = 194; // 99.999 の並び(9・9・点・9・9・9)の外形の幅に合わせた実測値。計算上は約190だが、ぼかしの縁が広がるので、実際に重ねて測って決めた
function scoreSVG(r, p, xRight, yTop) {
  const A = ASSETS, S = 0.6, KERN = -2;
  const parts = [];
  if (num(r.totalPoint) >= 100) {
    // 「100.000」の専用画像は字が詰まっているので使わず、ほかの点数と同じ字形を並べて、虹色の塗りだけをかける
    // 縁取りが太いぶん 外形が大きくなるので、字を縮めて 99.999 と同じ大きさ(横幅と縦の長さ)に合わせる
    const hp = [...[..."100"].map((c) => [A.digits[c], "h100", c === "1" ? H100.cell1 : 0]), [A.dot, "h100", 0], ...[..."000"].map((c) => [A.sdigits[c], "h100", 0])];
    hp.forEach((pt, i) => { pt[4] = H100.pads[i]; });
    const sx = H100_W / (S * (hp.reduce((s, pt) => s + Math.max(pt[0].w, pt[2]) + pt[4], 0) + H100.stroke));   // 縁取りは、並びの両端に stroke/2 ずつはみ出す
    hp.forEach((pt) => { pt[3] = sx; pt[5] = H100_SY; });
    parts.push(...hp, [A.ten, "ten"]);
  } else {
    const [ip, dp = "000"] = String(r.totalPoint).split(".");
    for (const c of ip) parts.push([A.digits[c], "digit", SCORE_CELL_BIG]);
    parts.push([A.dot, "digit"]);
    for (const c of dp.padEnd(3, "0").slice(0, 3)) parts.push([A.sdigits[c], "digit", SCORE_CELL_SMALL]);
    parts.push([A.ten, "ten"]);
  }
  // 数字の1桁ぶんの幅。細い字(1など)は、この幅まで広げて、字を真ん中に置く(等幅に近づける)。広い字(4など)はそのまま
  const cell = ([g, , c = 0]) => Math.max(g.w, c);
  const step = (pt) => (cell(pt) + (pt[4] ?? 0)) * S * (pt[3] ?? 1) + KERN;
  const total = parts.reduce((s, pt) => s + step(pt), -KERN);
  let x = xRight - total;
  // 縦に縮めるときは、字の縦の真ん中(高さ100の半分)を動かさない
  const placed = parts.map((pt) => { const [g, kind, , sx = 1, , sy = 1] = pt, at = [g, x + ((cell(pt) - g.w) / 2) * S * sx, yTop + ((100 * S) * (1 - sy)) / 2 + (sy < 1 ? H100_DY : 0), S, kind, p, sx, sy]; x += step(pt); return at; });
  if (num(r.totalPoint) < 100) return placed.map((a) => glyph(...a)).join("");
  return placed.map((a) => glyph(...a, "out")).join("") + placed.map((a) => glyph(...a, "in")).join("");   // 100.000: 全部の縁 → 全部の白
}

// ---------- レーダーチャート ----------
function radarSVG(r, p, cx, cy, R) {
  const axes = [
    { name: "音程", v: num(r.radarChartPitch) }, { name: "安定性", v: num(r.radarChartStability) },
    { name: "表現力", v: num(r.radarChartExpressive) }, { name: "リズム", v: num(r.radarChartRhythm) },
    { name: "V&L", v: num(r.radarChartVibratoLongtone) },
  ];
  const ang = (k) => ((-90 + 72 * k) * Math.PI) / 180;
  const pt = (k, q) => [cx + R * q * Math.cos(ang(k)), cy + R * q * Math.sin(ang(k))];
  const poly = (qs) => qs.map((q, k) => pt(k, q).map(f).join(",")).join(" ");
  let s = "";
  for (const q of [0.2, 0.4, 0.6, 0.8]) s += `<polygon points="${poly([q, q, q, q, q])}" fill="none" stroke="rgba(150,200,240,.25)" stroke-width=".7"/>`;
  s += `<polygon points="${poly([1, 1, 1, 1, 1])}" fill="rgba(70,120,170,.14)" stroke="rgba(210,225,240,.75)" stroke-width="1"/>`;
  for (let k = 0; k < 5; k++) { const [x, y] = pt(k, 1); s += `<line x1="${cx}" y1="${cy}" x2="${f(x)}" y2="${f(y)}" stroke="rgba(150,200,240,.25)" stroke-width=".7"/>`; }
  s += `<g id="${p}rpoly" data-a="1"><polygon points="${poly(axes.map((a) => clamp(a.v, 0, 100) / 100))}" fill="url(#${p}rad)" stroke="#9fe3ff" stroke-width="1.4" stroke-linejoin="round"/></g>`;
  // 項目名(黄)と値(白)の置き場所。どちらも「軸の頂点」からの相対位置
  const base = [[0, -R], [R * 0.95, -R * 0.31], [R * 0.59, R * 0.81], [-R * 0.59, R * 0.81], [-R * 0.95, -R * 0.31]];
  const place = [
    { n: [0, -10], na: "middle", v: [0, 7] },
    { n: [12, -8], na: "start", v: [-5, 6] },
    { n: [12, 14], na: "start", v: [-1, 4] },
    { n: [-12, 14], na: "end", v: [1, 4] },
    { n: [-12, -8], na: "end", v: [5, 6] },
  ];
  let nums = "";
  axes.forEach((a, k) => {
    const [bx, by] = base[k], pl = place[k];
    s += T(cx + bx + pl.n[0], cy + by + pl.n[1], a.name, { size: 12, fill: YEL, anchor: pl.na, stroke: BG });
    nums += T(cx + bx + pl.v[0], cy + by + pl.v[1] + 5, String(a.v), { size: 17, fill: WHITE, anchor: "middle", stroke: BG });
  });
  return s + `<g id="${p}rnum" data-a="1">${nums}</g>`;
}

// ---------- 24区間の折れ線 (音程=緑 / 表現力=紫) ----------
function sectionSVG(r, x0, y0, W = 420, H = 71, p = "") {
  const L = 38, T0 = 3, Rm = 6, B0 = 3, pw = W - L - Rm, ph = H - T0 - B0;
  const X = (i) => L + ((i + 0.5) / 24) * pw;
  const Y = (v) => T0 + (1 - (clamp(v, 40, 100) - 40) / 60) * ph;
  const series = (kind) => Array.from({ length: 24 }, (_, i) => num(r[`${kind}GraphPointsSection${String(i + 1).padStart(2, "0")}`]));
  let s = `<g transform="translate(${x0} ${y0})">`;
  for (const v of [100, 80, 60, 40]) {
    s += `<line x1="${L}" y1="${f(Y(v))}" x2="${W - Rm}" y2="${f(Y(v))}" stroke="#d6d6d6" stroke-width="1" opacity=".9"/>`;
    s += T(L - 12, Y(v) + 4, String(v), { size: 12, anchor: "end" });
  }
  for (let g = 0; g <= 6; g++) { const x = L + (g / 6) * pw; s += `<line x1="${f(x)}" y1="${T0}" x2="${f(x)}" y2="${T0 + ph}" stroke="#d6d6d6" stroke-width="1" opacity=".9"/>`; }
  const draw = (vals, color, shape) => {
    let seg = [];
    const flush = () => { if (seg.length > 1) s += `<polyline points="${seg.join(" ")}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>`; seg = []; };
    vals.forEach((v, i) => { if (v > 0) seg.push(`${f(X(i))},${f(Y(v))}`); else flush(); });
    flush();
    vals.forEach((v, i) => {
      if (v <= 0) return;
      const x = X(i), y = Y(v);
      s += shape === "circle" ? `<circle cx="${f(x)}" cy="${f(y)}" r="3.6" fill="${color}"/>`
        : `<polygon points="${f(x)},${f(y - 4)} ${f(x + 4)},${f(y)} ${f(x)},${f(y + 4)} ${f(x - 4)},${f(y)}" fill="${color}"/>`;
    });
  };
  s += `<clipPath id="${p}scc"><rect id="${p}scr" x="${L - 6}" y="0" width="${pw + 12}" height="${H}"/></clipPath><g clip-path="url(#${p}scc)" data-a="1">`;   // 開く動きで、窓を左から右へ広げる
  draw(series("expression"), "#8e86ff", "diamond");
  draw(series("interval"), "#7dec7d", "circle");
  return s + `</g></g>`;
}

// ---------- メーター (ダイヤ・安定性・リズム) : 青い光彩つき ----------
const GLOW = "#3f8fd8", EDGE = "#7dbdf0";
function diamondsSVG(level10, p, x0, y0) {
  const lv = clamp(num(level10), 0, 10) / 2, pitch = 13, w = 11, h = 11;   // ダイヤは正方形のまま。隣と重ならないよう、大きさとピッチで隙間をあける
  let s = `<g transform="translate(${f(x0)} ${f(y0)})">`;
  for (let i = 0; i < 5; i++) {
    const fill = clamp(lv - i, 0, 1), x = i * pitch + (pitch - w) / 2;
    const pts = `${f(x + w / 2)},0 ${f(x + w)},${f(h / 2)} ${f(x + w / 2)},${h} ${f(x)},${f(h / 2)}`;
    const id = `${p}dm${i}`;
    s += `<polygon points="${pts}" fill="none" stroke="${GLOW}" stroke-width="3" filter="url(#${p}blur)"/>`;
    s += `<clipPath id="${id}"><rect x="${f(x)}" y="0" width="${f(w * fill)}" height="${h}"/></clipPath>`;
    s += `<polygon points="${pts}" fill="#101010" stroke="${EDGE}" stroke-width="1"/>`;
    if (fill > 0) s += `<polygon points="${pts}" fill="url(#${p}lit)" clip-path="url(#${id})"/>`;
    s += `<polygon points="${pts}" fill="none" stroke="${EDGE}" stroke-width="1"/>`;
  }
  return s + `</g>`;
}
// 台形(左が細く右が太い)を10段に分けたバー。value 段だけ左から点灯
function stabilitySVG(level, p, x0, y0) {
  const n = clamp(Math.round(num(level)), 0, 10), W = 58, H = 19, cy = H / 2;
  const half = (x) => (4 + (x / W) * 5.5) * 0.72;   // 縦だけ押しつぶした形
  let s = `<g transform="translate(${f(x0)} ${f(y0)})">`;
  const outline = `${0},${f(cy - half(0))} ${W},${f(cy - half(W))} ${W},${f(cy + half(W))} ${0},${f(cy + half(0))}`;
  s += `<polygon points="${outline}" fill="none" stroke="${GLOW}" stroke-width="3" filter="url(#${p}blur)"/>`;
  s += `<polygon points="${outline}" fill="#0d0d0d" stroke="${EDGE}" stroke-width="1.1" stroke-linejoin="round"/>`;
  for (let i = 0; i < 10; i++) {
    // 10段を、枠の左端〜右端いっぱいに並べる。右端(まっすぐ側)の黒い余白が出ないよう、最後の段は、枠の右端まで広げる
    const segW = (W - 0.8) / 10, a = 0.4 + i * segW, b = i === 9 ? W - 0.4 : a + segW - 0.5;
    const seg = `${f(a)},${f(cy - half(a) + 0.5)} ${f(b)},${f(cy - half(b) + 0.5)} ${f(b)},${f(cy + half(b) - 0.5)} ${f(a)},${f(cy + half(a) - 0.5)}`;
    s += `<polygon points="${seg}" fill="${i < n ? `url(#${p}lit)` : "#0a0a0a"}" stroke="${EDGE}" stroke-opacity="${i < n ? 0.25 : 0.55}" stroke-width=".6"/>`;
  }
  return s + `</g>`;
}
// 7段のレンズ形。中央は常に点灯し、タイミングが5より小さいと右へ、大きいと左へ、差の数(最大3)だけ点灯が広がる
function rhythmSVG(timing, p, x0, y0) {
  const t = clamp(Math.round(num(timing, 5)), 1, 10), W = 50, H = 19, cy = H / 2;
  const lit = new Set([3]);
  if (t < 5) for (let k = 1; k <= Math.min(3, 5 - t); k++) lit.add(3 + k);
  if (t > 5) for (let k = 1; k <= Math.min(3, t - 5); k++) lit.add(3 - k);
  const hh = [3.5, 5.5, 7.5, 9.5, 9.5, 7.5, 5.5, 3.5].map((v) => v * 0.72); // 8つの境界の半分の高さ (縦だけ押しつぶした形)
  const bx = (k) => (k * W) / 7;
  let s = `<g transform="translate(${f(x0)} ${f(y0)})">`;
  const top = hh.map((h, k) => `${f(bx(k))},${f(cy - h)}`), bot = hh.map((h, k) => `${f(bx(k))},${f(cy + h)}`).reverse();
  const outline = [...top, ...bot].join(" ");
  s += `<polygon points="${outline}" fill="none" stroke="${GLOW}" stroke-width="3" filter="url(#${p}blur)"/>`;
  s += `<polygon points="${outline}" fill="#0d0d0d" stroke="${EDGE}" stroke-width="1.1" stroke-linejoin="round"/>`;
  for (let i = 0; i < 7; i++) {
    const a = bx(i) + 0.5, b = bx(i + 1) - 0.5;
    const ha = hh[i] - 0.6, hb = hh[i + 1] - 0.6, on = lit.has(i);
    s += `<polygon points="${f(a)},${f(cy - ha)} ${f(b)},${f(cy - hb)} ${f(b)},${f(cy + hb)} ${f(a)},${f(cy + ha)}" fill="${on ? `url(#${p}lit)` : "#0a0a0a"}" stroke="${EDGE}" stroke-opacity="${on ? 0.25 : 0.55}" stroke-width=".6"/>`;
  }
  return s + `</g>`;
}

// ---------- ビブラートの波形 (公式の波形画像をベクトル化したもの) ----------
const VIB_CODE = { N: 0, "A-1": 1, "B-1": 2, "C-1": 3, "A-2": 4, "B-2": 5, "C-2": 6, "A-3": 7, "B-3": 8, "C-3": 9, D: 10, E: 11, F: 12, G: 13, H: 14 };
// 元サイトと同じ幅(88)の枠を自前で描き、その中に、公式の波形(assets.js。枠の縁は含まない)を入れる。
// 公式画像で波が実際に届いている範囲(横10〜105, 縦10〜45: 山と谷は枠の縁に隠れて、ここで切れている)を、自前の枠の線に合わせて拡縮する:
// 山と谷の端が、枠の線にちょうど重なり、出っ張りも二重線も出ない。
// 種類の文字(H など)は、枠の内側の右から4px・下端に、縁取りつきで置く(他のラベルと同じ縁取り。波は、文字の周りだけ抜ける)
// true: 元サイトの波形GIFをなぞった線(知らない種類だけに使う) / false: 公式画像の波形(線が太く、途中が欠けるので、使わない)
const USE_SITE_WAVE = true;
const WAVE_DY = 0;   // 波を、枠に対して、上へずらす量(px)。0: 中心18.5が、枠の内側(1.2〜30.8)の中央(16)に、ちょうど来る。 (GIFをなぞった線の頃は、0.3だった)
// ビブラートの波形は、元サイトの波形GIF(折れや不ぞろいがある)に「中心線 + 振幅 x 正弦波」を当てはめて、規則で作り直す(誤差0.2〜0.5px)。
// 座標は、GIFの座標(幅89・高さ37、中心18.5)。左端は、谷(画面の下)から始まり、右端は、山で終わる(180度回しても同じ形: 点対称)。
//   A-1〜C-3: 文字(A/B/C)が周期(枠の中に 6.5 / 4.5 / 3.5 周)。 数字(1/2/3)が振幅 5.4 / 10.8 / 16.4。 (GIFの無い A-3 も、ここで作れる)
//   N: 直線。 D: 中心線が上昇(振幅 8.2)。 E: 中心線が下降(振幅 8.2)。 D〜H の周期は、B と同じ(4.5周)。
//   F: 振幅が 16.4(最初の山と谷まで) → 8.2 に縮む。 G: F を180度回した形(8.2 → 16.4(最後の山と谷))。
//   H: ひし形(振幅が 5.4 → 16.4(真ん中の山と谷) → 5.4。上下対称)。
// 振幅の上限 16.4: 枠の内側(1.2〜30.8)に、線(太さ2.2)が触れない限界。 中心18.5から、上下に 16.46(波の上端・下端が、枠から1.1+1.2離れる)。
// 実測(GIF)は 16.9 まであったが、枠に触れるので、全体を 16.4/16.9 に縮めた(比率は、そのまま)。 小さい側の 8.2 は 16.4 の半分、H の端の 5.4 は A-1 の振幅。
const WAVE_X0 = 0.45, WAVE_X1 = 88.5, WAVE_SPAN = WAVE_X1 - WAVE_X0;
const WAVE_ABC = { period: { A: WAVE_SPAN / 6.5, B: WAVE_SPAN / 4.5, C: WAVE_SPAN / 3.5 }, amp: { 1: 5.4, 2: 10.8, 3: 16.4 } };
const waveCache = {};
function cleanWave(label) {
  if (label in waveCache) return waveCache[label];
  let T = WAVE_ABC.period.B, amp = () => 0, ctr = () => 18.5;       // u: 0〜1(左端〜右端)、x: GIFの座標
  let shape = (x) => Math.cos((2 * Math.PI * (x - WAVE_X0)) / T);   // 波の形(-1〜1)。左端は、谷(画面の下)から始まる
  const m = /^([ABC])-([123])$/.exec(label);
  if (m) { T = WAVE_ABC.period[m[1]]; const a = WAVE_ABC.amp[m[2]]; amp = () => a; }
  else if (label === "D") { amp = () => 8.2; ctr = (u) => 26.7 - 16.4 * u; }      // 中心線の動き 16.4: 上端 2.1 〜 下端 34.9 (限界 2.04〜34.96)
  else if (label === "E") { amp = () => 8.2; ctr = (u) => 10.3 + 16.4 * u; }
  else if (label === "F" || label === "G") {
    // 最初(Gは最後)の山と谷を、どちらも 16.4 にするため、半周期の間は、振幅を 16.4 のままにして、そのあと 8.2 まで、直線で縮める。G は、F を左右に反転(180度回転)
    const P = T / 2, F = (x) => (x <= WAVE_X0 + P ? 16.4 : 16.4 - (8.2 * (x - WAVE_X0 - P)) / (WAVE_SPAN - P));
    amp = label === "F" ? (u, x) => F(x) : (u, x) => F(WAVE_X0 + WAVE_X1 - x);
  }
  else if (label === "H") {
    // ひし形。真ん中(xc)を、波が中心線を横切る位置にして、その両側の山と谷を、同じ高さ(16.4。C-3と同じ)にする(上下対称)。
    // 包絡線の頂点は、xcにあり、山と谷(xcの両側 T/4)より少し高い(波は、そこを描かない)。
    const xc = (WAVE_X0 + WAVE_X1) / 2, L = WAVE_SPAN / 2, EDGE = 5.4, r = T / 4 / L, top = (16.4 - EDGE * r) / (1 - r);
    amp = (u, x) => top - (top - EDGE) * (Math.abs(x - xc) / L);
    shape = (x) => -Math.sin((2 * Math.PI * (x - xc)) / T);        // 左端は谷から始まり、右端は山で終わる
  }
  else if (label !== "N") return (waveCache[label] = null);       // 知らない種類は、GIFの形(VIBG)のまま
  const pts = [];
  for (let i = 0; i <= 352; i++) {                                 // 右端(X1)が、ちょうど最後の点になるように、352等分
    const x = WAVE_X0 + (i * WAVE_SPAN) / 352, u = (x - WAVE_X0) / WAVE_SPAN;
    pts.push(+x.toFixed(2), +(ctr(u) + amp(u, x) * shape(x)).toFixed(2));
  }
  return (waveCache[label] = { w: 89, h: 37, p: pts });
}
function vibratoSVG(type, p, x0, y0) {
  const BW = 88, BH = 32, label = String(type || "N"), tw = measure(label, 14);
  const g = cleanWave(label) ?? (USE_SITE_WAVE ? VIBG[label] : null);
  let wave;
  if (g) {
    const sx = (BW - 1.2) / g.w, sy = (BH - 1.2) / g.h, n2 = (v) => v.toFixed(2).replace(/\.?0+$/, "");
    const P = [];                                     // 点列を0.5px間隔に間引き、点と点の間は、なめらかな曲線(Catmull-Rom→3次ベジェ)でつなぐ
    for (let i = 0; i < g.p.length; i += 4) P.push([0.6 + g.p[i] * sx, 0.6 + g.p[i + 1] * sy - WAVE_DY]);
    if ((g.p.length / 2 - 1) % 2) P.push([0.6 + g.p[g.p.length - 2] * sx, 0.6 + g.p[g.p.length - 1] * sy - WAVE_DY]);
    let d = `M${n2(P[0][0])} ${n2(P[0][1])}`;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[Math.max(i - 1, 0)], b = P[i], c = P[i + 1], e = P[Math.min(i + 2, P.length - 1)];
      d += `C${n2(b[0] + (c[0] - a[0]) / 6)} ${n2(b[1] + (c[1] - a[1]) / 6)} ${n2(c[0] - (e[0] - b[0]) / 6)} ${n2(c[1] - (e[1] - b[1]) / 6)} ${n2(c[0])} ${n2(c[1])}`;
    }
    // 波の線は、枠の内側(角丸も同じ形)で切り抜く: 山の頂上が枠に触れても、線の端が、枠の外や、角の外へはみ出さない
    wave = `<clipPath id="${p}vc2"><rect x="1.2" y="1.2" width="${BW - 2.4}" height="${BH - 2.4}" rx="3.2"/></clipPath><path d="${d}" fill="none" stroke="#00ff00" stroke-width="2.2" stroke-linejoin="round" clip-path="url(#${p}vc2)"/>`;
  } else {
    const v = ASSETS.vib[VIB_CODE[type] ?? 0], yt = 10, yb = 44.4;                      // 公式画像で、波が届いている範囲(縦)
    const sx = (BW - 1.2) / 95, sy = (BH - 1.2) / (yb - yt);
    const lxs = 10 + (BW - 5 - tw - 3 - 0.6) / sx, lws = (tw + 10) / sx, lys = yt + (BH - 4 - 0.6) / sy;
    const strip = lys < yb ? ` M${f(lxs)} ${f(lys)}h${f(lws)}v${f(yb - lys)}h${f(-lws)}z` : "";   // 暗幕の下の細い帯の切れ端だけ除く
    wave = `<clipPath id="${p}vc"><path clip-rule="evenodd" d="M10 ${yt}h95v${f(yb - yt)}h-95z${strip}"/></clipPath>
    <g transform="translate(.6 .6) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(-10 ${-yt})"><g clip-path="url(#${p}vc)"><path d="${v.core}" fill="#19ff19" stroke="#19ff19" stroke-width="1.1" stroke-linejoin="round"/></g></g>`;
  }
  return `<g transform="translate(${f(x0)} ${f(y0)})">
    <rect x=".6" y=".6" width="${BW - 1.2}" height="${BH - 1.2}" rx="4" fill="none" stroke="#00ff00" stroke-width="1.2"/>
    ${wave}
    ${T(BW - 5, BH - 5.5, label, { size: 14, anchor: "end", stroke: BG })}</g>`;
}// ---------- 右: 同じ曲の推移 ----------
const SERIES = [
  { name: "総合点", color: "#ff8a8a", shape: "circle", get: (r) => num(r.totalPoint) },
  { name: "素点", color: "#a9a9a9", shape: "diamond", get: (r) => num(r.rawPoint) },
  { name: "音程", color: "#7dec7d", shape: "square", get: (r) => num(r.radarChartPitch) },
  { name: "安定性", color: "#7ff3f3", shape: "tri", get: (r) => num(r.radarChartStability) },
  { name: "表現力", color: "#8e86ff", shape: "trid", get: (r) => num(r.radarChartExpressive) },
  { name: "リズム", color: "#ffee66", shape: "circle", get: (r) => num(r.radarChartRhythm) },
  { name: "V&L", color: "#ff8cf2", shape: "diamond", get: (r) => num(r.radarChartVibratoLongtone) },
];
function marker(shape, x, y, color, r = 4.4) {
  const q = (a) => a.map(([px, py]) => `${f(px)},${f(py)}`).join(" ");
  switch (shape) {
    case "square": return `<rect x="${f(x - r)}" y="${f(y - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="${color}"/>`;
    case "diamond": return `<polygon points="${q([[x, y - r - 1], [x + r + 1, y], [x, y + r + 1], [x - r - 1, y]])}" fill="${color}"/>`;
    case "tri": return `<polygon points="${q([[x, y - r - 1], [x + r + 1, y + r], [x - r - 1, y + r]])}" fill="${color}"/>`;
    case "trid": return `<polygon points="${q([[x, y + r + 1], [x + r + 1, y - r], [x - r - 1, y - r]])}" fill="${color}"/>`;
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${color}"/>`;
  }
}
const md = (dt) => { const m = /^(\d+)\/(\d+)\/(\d+)/.exec(dt || ""); return m ? `${+m[2]}/${+m[3]}` : ""; };

// グラフの寸法 (描画とホバー表示で共有)
function songGeom(plays, W, H) {
  const tall = H >= 350;
  const L = 53, Rm = tall ? 24 : 12, T0 = tall ? 68 : 22, axisY = H - (tall ? 101 : 84), pw = W - L - Rm, ph = axisY - T0;
  const all = plays.flatMap((r) => SERIES.map((s) => s.get(r))).filter((v) => v > 0);
  const lo = Math.max(0, Math.min(...all)), yMax = 100;
  // 縦軸の下端: いちばん低い点と、下の線(横軸)のあいだに、Y_BOTTOM_GAP だけ余白を取る(点の印が、線に重ならないように)。
  // (lo - yMin) / (yMax - yMin) * ph >= Y_BOTTOM_GAP を、yMin について解いた値。ただし、94 より上にはしない。0 より下にもしない
  let yMin = Math.max(0, Math.min(Math.floor((lo - (yMax * Y_BOTTOM_GAP) / ph) / (1 - Y_BOTTOM_GAP / ph)), 94));
  // 縦軸の目盛りの刻み: 基本は5点おき。5点おきの間隔が Y_LABEL_MIN_GAP より狭くなるとき(最低点が低い曲)だけ、10点おきにする。
  // 10点おきが上限(最低点が3点のような極端な曲でも、スマホ版で間隔は約16。文字の高さ13より広いので、重ならない)
  const stepFor = (m) => ((ph * 5) / (yMax - m) < Y_LABEL_MIN_GAP ? 10 : 5);
  // いちばん下の目盛りの線が、下の線(横軸)に、近すぎる(くっつく・二重に見える)と見栄えが悪いので、
  // 下端は、目盛りの位置(刻みの倍数)に、そろえる。そのとき、横軸の線と、いちばん下の目盛りの線は、重なる(ラベルが、横軸の線の高さに来る)。
  // 下端が94(上限)の曲は、そろえない(いちばん下の目盛り(95)が、横軸から十分に離れているため)。
  // 下端が変わると、範囲が変わって、刻みが変わることがあるので、数回、繰り返す
  for (let i = 0; i < 3 && yMin > 0 && yMin < 94; i++) {
    const s = stepFor(yMin), snapped = Math.floor(yMin / s) * s;
    if (snapped === yMin) break;
    yMin = snapped;
  }
  const yStep = stepFor(yMin);
  return { tall, L, Rm, T0, axisY, pw, ph, yMin, yMax, yStep, W, H, n: plays.length };
}
const Y_BOTTOM_GAP = 6;       // いちばん低い点と、下の線(横軸)の、最小の間隔(画像の座標。点の印の半径は4〜5)
const Y_LABEL_MIN_GAP = 18;  // 縦軸の目盛りの間隔の下限(CSS px)。文字の高さ(13px)より、少し広く

function songChartSVG(plays, currentId, x0, y0, W, H, p = "", cx = W / 2) {   // cx: 凡例を左右中央に揃える位置(このグラフの左端からの距離)
  const { tall, L, Rm, T0, axisY, pw, ph, yMin, yMax, yStep } = songGeom(plays, W, H);
  const Y = (v) => T0 + (1 - (clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * ph;
  const n = plays.length, X = (i) => L + ((i + 0.5) / n) * pw;
  let s = `<g transform="translate(${f(x0)} ${f(y0)})">`;
  for (let v = Math.ceil(yMin / yStep) * yStep; v <= yMax; v += yStep) {
    s += `<line x1="${L}" y1="${f(Y(v))}" x2="${W - Rm}" y2="${f(Y(v))}" stroke="#d8d8d8" stroke-width="1" opacity=".9"/>`;
    s += T(L - 15, Y(v) + 4.5, String(v), { size: 13, anchor: "end" });
  }
  s += `<line x1="${L}" y1="${axisY}" x2="${W - Rm}" y2="${axisY}" stroke="#ddd" stroke-width="1.2"/>`;
  for (let i = 0; i <= n; i++) { const x = L + (i / n) * pw; s += `<line x1="${f(x)}" y1="${axisY}" x2="${f(x)}" y2="${axisY + 6}" stroke="#ddd" stroke-width="1.2"/>`; }
  plays.forEach((r, i) => { s += T(X(i), axisY + 22, md(r.scoringDateTime), { size: 13, anchor: "middle" }); });
  s += `<clipPath id="${p}sgc"><rect id="${p}sgr" x="${L - 8}" y="${T0 - 12}" width="${pw + 16}" height="${ph + 24}"/></clipPath><g clip-path="url(#${p}sgc)" data-a="1">`;   // 開く動きで、窓を左から右へ広げる
  for (const se of SERIES) {
    const vals = plays.map((r) => se.get(r));
    s += `<polyline points="${vals.map((v, i) => `${f(X(i))},${f(Y(v))}`).join(" ")}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round"/>`;
    vals.forEach((v, i) => { s += marker(se.shape, X(i), Y(v), se.color, plays[i].scoringDxgId === currentId ? 5 : 4); });
  }
  s += `</g>`;
  // 凡例: 上段(総合点・素点・音程の3つ)と下段(安定性・表現力・リズム・V&Lの4つ)を、列を揃えたまま、2行まとめた「ひとかたまり」として、cx を中心に左右中央に置く
  const legendRows = [SERIES.slice(0, 3), SERIES.slice(3)], GAP = 22;
  const colW = [0, 1, 2, 3].map((k) => Math.max(...legendRows.map((r) => (r[k] ? 25 + measure(r[k].name, 13) : 0))));   // 各列の幅 = その列の項目のうち、いちばん広いもの
  const blockW = colW.reduce((a, b) => a + b, 0) + GAP * 3, bx0 = cx - blockW / 2;
  legendRows.forEach((rowItems, row) => {
    const y = H - 42 + row * 18;
    rowItems.forEach((se, k) => {
      const x = bx0 + colW.slice(0, k).reduce((a, b) => a + b, 0) + GAP * k;
      s += `<line x1="${f(x)}" y1="${y}" x2="${f(x + 20)}" y2="${y}" stroke="${se.color}" stroke-width="2"/>${marker(se.shape, x + 10, y, se.color, 3.8)}`;
      s += T(x + 25, y + 4.5, se.name, { size: 13 });
    });
  });
  return s + `</g>`;
}

// ---------- 全体の組み立て ----------
export function buildDetailSVG(r, all, { layout = "wide" } = {}) {
  const p = `d${++uid}_`;
  const wide = layout === "wide";
  flatWide = wide;
  const LW = 450;                                   // 左半分の幅
  let s = "", y;

  // タイトル (長くても省略せず折り返す。2行目以降の分だけ、下の内容を下げる)
  const titleLines = wrapMixed(`${r.contentsName ?? ""} / ${r.artistName ?? ""}`, 16, (wide ? 900 : 450) - 32);
  const dy = (titleLines.length - 1) * 20;
  const titleSVG = titleLines.map((ln, i) => T(16, 27 + i * 20, ln, { size: 16 })).join("");

  // 上段: 得点 + レーダー
  const xr = 232;
  s += T(xr, 49, "", {});
  const vRaw = `${fix3(r.rawPoint)}点`, vBonus = `${fix3(r.bonusPoint)}点`;
  const xv = xr - Math.max(measure(vRaw, 15), measure(vBonus, 15)), xc = xv - 3; // 値の左端 / コロンの右端 (2行で共通)
  s += `<text x="${f(xc)}" y="52" font-size="12" text-anchor="end" fill="${YEL}">素点:</text><text x="${xr}" y="52" font-size="15" text-anchor="end" fill="${WHITE}">${esc(vRaw)}</text>`;
  s += `<text x="${f(xc)}" y="69" font-size="12" text-anchor="end" fill="${YEL}">${esc(r.bonusTypeText || "ボーナス")}ボーナス:</text><text x="${xr}" y="69" font-size="15" text-anchor="end" fill="${WHITE}">${esc(vBonus)}</text>`;
  s += scoreSVG(r, p, xr + 2, 74);
  if (num(r.nationalAverageTotalPoints) > 0) s += `<text x="${xr}" y="150" font-size="12" text-anchor="end" fill="${YEL}">全国平均: <tspan font-size="15" fill="${YEL}">${esc(r.nationalAverageTotalPoints)}点</tspan></text>`;
  s += T(xr, 167, r.scoringDateTime ?? "", { size: 14, anchor: "end" });
  s += radarSVG(r, p, 337, 112, 47);

  // 分析レポート
  s += sep(p, 10, 181, 430);
  s += T(11, 202, "分析レポート", { size: 15 });
  const lines = wrapJa(r.comment, 12, LW - 21 - 14);
  lines.forEach((ln, i) => { s += T(21, 221 + i * 17.14, ln, { size: 12 }); });
  y = 221 + (lines.length - 1) * 17.14;
  s += sep(p, 10, y + 9, 430);

  // 音程・表現力
  y += 9 + 19;
  const G = statGap();   // ラベル ⇔ 数値 ⇔ 単位(%・点・回)の間の余白。 合計・タイプ・キー(labelGap)より、小さい
  s += `<text x="11" y="${f(y)}" font-size="15" fill="${WHITE}">音程<tspan font-size="11" fill="${YEL}" dx="${labelGap()}">正確率</tspan><tspan font-size="15" fill="${WHITE}" dx="${G}">${num(r.radarChartPitch)}</tspan><tspan font-size="11" fill="${YEL}" dx="${G}">%</tspan></text>`;
  y += 18;
  // 項目: ラベル(黄・11px。表現力だけ白・15px) + 数値(白・15px) + 単位(黄・11px)。 ラベルと数値、数値と単位の間に、G の余白
  const unitSpan = (u) => `<tspan font-size="11" fill="${YEL}" dx="${G}">${u}</tspan>`;
  s += `<text x="11" y="${f(y)}" font-size="15" fill="${WHITE}">表現力<tspan dx="${G}">${num(r.radarChartExpressive)}</tspan>${unitSpan("点")}</text>`;
  const item = (x, label, val, unit) => `<text x="${f(x)}" y="${f(y)}" font-size="11" fill="${YEL}">${label}<tspan font-size="15" fill="${WHITE}" dx="${G}">${val}</tspan>${unitSpan(unit)}</text>`;
  s += item(114, "抑揚", num(r.intonation), "点");
  s += item(191, "しゃくり", num(r.shakuriCount), "回");
  s += item(281, "こぶし", num(r.kobushiCount), "回");
  // フォールは、いちばん右。 1桁のときは、x=358 のまま(「回」の右端が、グラフの右端に合う)。 2桁(10回など)のときだけ、グラフの右端(x=425)に合わせて、左へずらす
  const fallW = measure("フォール", 11) + G + measure(String(num(r.fallCount)), 15) + G + measure("回", 11);
  s += item(Math.min(358, STAT_RIGHT - fallW), "フォール", num(r.fallCount), "回");
  const secY = y + 8;
  s += sectionSVG(r, 11, secY, 420, 71, p);
  y += 8 + 71 + 10;
  s += sep(p, 10, y, 430);

  // 下段: 左(ロングトーン/安定性/リズム) と 右(ビブラート/音域)
  // 各領域(区切り線と区切り線の間)の、上下中央に、文字と図形を置く。S0 = 上の区切り線の位置
  const S0 = y;
  const line1 = S0 + 33, line2 = S0 + 66, bottom = S0 + 95;   // bottom = 最下段の領域の下端 (行の位置の基準)       // 左列の区切り線(右列は line2 だけ) / 画像の下端(= 左列の下端)
  const c1 = (S0 + 2 + line1) / 2, c2 = (line1 + 1 + line2) / 2, c3 = (line2 + 1 + bottom) / 2;   // 各行の領域の中心
  const base = (c, size) => c + (size >= 14 ? 5 : 4);              // 文字の見た目の中心を c に合わせるための、ベースライン(文字の下端)の位置
  s += T(11, base(c1, 14), "ロングトーン", { size: 14 }) + T(102, base(c1, 11), "上手さ", { size: 11, fill: YEL }) + diamondsSVG(r.longtoneSkill, p, 140, c1 - 5.5);
  s += `<rect x="10" y="${f(line1)}" width="206" height="1" fill="#2a4aa8" opacity=".75"/>`;
  s += T(11, base(c2, 14), "安定性", { size: 14 }) + T(63, base(c2, 11), "震えがち", { size: 11, fill: YEL }) + stabilitySVG(r.sta_10, p, 111, c2 - 9.5) + T(173, base(c2, 11), "まっすぐ", { size: 11, fill: YEL });
  s += `<rect x="10" y="${f(line2)}" width="206" height="1" fill="#2a4aa8" opacity=".75"/>`;
  s += T(11, base(c3, 14), "リズム", { size: 14 }) + T(76, base(c3, 11), "タメ", { size: 11, fill: YEL }) + rhythmSVG(r.timing, p, 111, c3 - 9.5) + T(167, base(c3, 11), "走り", { size: 11, fill: YEL });

  // 右: ビブラートの領域(S0+2 〜 line2)。3行(ビブラート / 上手さ+ダイヤ / 合計・タイプ)を等間隔にして、領域の上下中央に置く。波形の枠は、上の2行の中央に置く
  const cv = (S0 + 2 + line2) / 2, rv1 = cv - 20, rv2 = cv, rv3 = cv + 20;
  s += T(225, base(rv1, 14), "ビブラート", { size: 14 });
  s += T(225, base(rv2, 11), "上手さ", { size: 11, fill: YEL }) + diamondsSVG(r.vibratoSkill, p, 264, rv2 - 5.5);
  s += `<text x="225" y="${f(rv3 + 4.5)}" font-size="11" fill="${YEL}">合計<tspan font-size="13" fill="${WHITE}" dx="${labelGap()}">${esc(r.vibratoTotalSecond)}秒</tspan> <tspan font-size="13" fill="${WHITE}">${num(r.vibratoCount)}回</tspan></text>`;
  s += `<text x="338" y="${f(rv3 + 4.5)}" font-size="11" fill="${YEL}">タイプ<tspan font-size="13" fill="${WHITE}" dx="${labelGap()}">${esc(r.vibratoTypeText || "")}</tspan></text>`;
  s += vibratoSVG(r.vibratoType || "N", p, 338, (rv1 + rv2) / 2 - 16);
  s += `<rect x="225" y="${f(line2)}" width="215" height="1" fill="#2a4aa8" opacity=".75"/>`;
  {   // 音域 m2A♭～hiD♭ キー±0。 ♭は、書体の字(全角で浮く・端末で形が変わる)ではなく、自前の図形で描く。 位置は、文字の幅を測って、順に決める
    const y = f(c3 + 5.5), range = textWithFlats(225 + measure("音域 ", 15) + 8, y, `${r.singingRangeLowest}～${r.singingRangeHighest}`, 15, WHITE);
    const kx = range.end + 10;
    s += `<text x="225" y="${y}" font-size="15" fill="${WHITE}">音域</text>${range.svg}<text x="${f(kx)}" y="${y}" font-size="11" fill="${YEL}">キー</text><text x="${f(kx + measure("キー", 11) + labelGap())}" y="${y}" font-size="15" fill="${WHITE}">${esc(keyText(r.lastPerformKey))}</text>`;
  }
  const leftH = bottom + 7.5;                                       // 画像の下端。最下段の文字・図形の下端〜画像の下端の余白を、上端〜曲名の余白(13.5px)に揃える
  // 右(同じ曲の推移)
  const plays = all.filter((x) => x.requestNo === r.requestNo).sort((a, b) => a.scoringDateTime.localeCompare(b.scoringDateTime)).slice(-10);
  let W, H, chart = "", songPos = null;
  if (wide) {
    W = 900; H = Math.max(leftH, 40 + 400 + 8);
    songPos = { x0: 454, y0: 40 + dy, W: 440, H: 400 };
    chart = plays.length ? songChartSVG(plays, r.scoringDxgId, 454, 40, 440, 400, p, (453 + 900) / 2 - 454) : "";
    chart += `<rect x="451" y="40" width="2" height="${H - 48}" fill="#1d3ea0"/>`;
  } else {
    W = 450; H = leftH + 4 + 268 - 5;   // 下の余白(最後の凡例の文字〜下端)を、上の余白(上端〜タイトル=13.5px)に揃える
    songPos = { x0: 0, y0: leftH + 4 + dy, W: 450, H: 268 };
    chart = sep(p, 10, leftH - 2, 430) + (plays.length ? songChartSVG(plays, r.scoringDxgId, 0, leftH + 4, 450, 268, p) : "");
  }
  const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + dy}" viewBox="0 0 ${W} ${H + dy}" font-family="${FONT}" font-weight="bold">${defs(p)}<rect width="${W}" height="${H + dy}" fill="${BG}"/>${titleSVG}<g transform="translate(0 ${f(dy)})">${s}${chart}</g></svg>`;
  // マウスを乗せたときの表示(ホバー)用: グラフの位置と値 (画像は動かないので、位置は画像の座標で持つ)
  const sec = (kind) => Array.from({ length: 24 }, (_, i) => num(r[`${kind}GraphPointsSection${String(i + 1).padStart(2, "0")}`]));
  const hot = {
    W, H: H + dy,
    section: { x: 11 + 38, y: secY + 3 + dy, w: 420 - 38 - 6, h: 71 - 6, interval: sec("interval"), expression: sec("expression") },
    song: plays.length && songPos ? { ...songPos, ...songGeom(plays, songPos.W, songPos.H), plays, currentId: r.scoringDxgId } : null,
  };
  // 開く動き(アニメーション)用: 動かす部品の id と、切り抜き窓の全幅(w)と、「最後の点が見え終わる」窓の幅(wEnd)。
  // 窓は、左から右へ広げ、wEnd まで広げた時点(=動きの終わり)で、最後の点が見え終わる。w まで広げる(=窓の右端がグラフの右端に届く)のを終わりにすると、
  // 最後の点が、グラフの右端より手前にあるとき(右のグラフは、点が、各枠の中央に並ぶので、特に、歌った回数が少ないとき)に、見た目は、それより先に描き終わってしまい、
  // 左のレーダー・音程/表現力のグラフより、早く終わって見える。
  const secG = { pw: 420 - 38 - 6 }, sgG = plays.length && songPos ? songGeom(plays, songPos.W, songPos.H) : null;
  const anim = {
    radar: { poly: `${p}rpoly`, nums: `${p}rnum`, cx: 337, cy: 112 },
    section: { rect: `${p}scr`, w: secG.pw + 12, wEnd: Math.min(secG.pw + 12, (23.5 / 24) * secG.pw + 10) },       // 24区間。最後の点は、枠の中央(23.5/24)。窓の左端は L-6、点の半径は約4
    song: sgG ? { rect: `${p}sgr`, w: sgG.pw + 16, wEnd: Math.min(sgG.pw + 16, ((sgG.n - 0.5) / sgG.n) * sgG.pw + 8 + 7) } : null,   // 最後の点は、枠の中央((n-0.5)/n)。窓の左端は L-8、点(印)の半径は約6
  };
  return { svg: body, width: W, height: H + dy, hot, anim };
}

// ---------- PNG化 ----------
export async function svgToPngBlob(svg, width, height, scale = 2) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.decoding = "sync";
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("SVGの読み込みに失敗")); img.src = url; });
    const c = document.createElement("canvas");
    c.width = Math.round(width * scale); c.height = Math.round(height * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = BG; ctx.fillRect(0, 0, c.width, c.height);          // 先に背景色で塗りつぶす: 保存画像は、四隅も端も、透明にならない(完全に不透明な長方形)
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

// 保存用など、縦横のpxを指定してPNGを作る。opts: { layout, width | height (どちらか。省略時は標準の2倍) }
export async function renderDetailPNG(record, all, opts = {}) {
  const { svg, width, height } = buildDetailSVG(record, all, { layout: opts.layout ?? "wide" });
  const scale = opts.width ? opts.width / width : opts.height ? opts.height / height : 2;
  return svgToPngBlob(svg, width, height, scale);
}

// ---------- 開く / 閉じる ----------
let overlay = null, objUrl = null, staticUrl = null, openToken = 0;
// 開いている間に、画面の幅が変わったとき(PC⇔スマホの切り替え・端末の回転・窓の大きさの変更)に、作り直すための控え
let current = null;     // いま開いている画面の { record, all, opts, layout, zoom, pngs(作った画像の控え), animating, introT0 }
let stale = null;       // 作り直しの間、画面に残しておく、前の画面(新しい画面が出たら消す)
let resizeTimer = 0;
// PC用とスマホ用の境目は、表の切り替え(viewer.css の @media の 1000px)と、同じ(2026-11-26に、900から1000へ。900〜999pxで、表はスマホ版なのに、この画面はPC用になっていた)
const autoLayout = () => (window.matchMedia("(min-width: 1000px)").matches ? "wide" : "narrow");
function dropStale() {
  if (!stale) return;
  stale.overlay.remove();
  stale.urls.forEach((u) => u && URL.revokeObjectURL(u));
  stale = null;
}
const pinched = () => (window.visualViewport?.scale ?? 1) > 1.01;   // 指で拡大して見ている間は、作り直さない
// 作り直し。開く動きの途中なら、同じ時点から、新しい画面で、動きを続ける
function rebuild() {
  const { record, all, opts, animating, introT0 } = current;
  const animate = animating && !(introT0 && performance.now() - introT0 >= INTRO.end * 1000);
  openDetail(record, all, { ...opts, replace: true, animate, introT0: animate ? introT0 : null });
}
function onResize() {
  clearTimeout(resizeTimer);
  if (!current || pinched()) return;
  if ((current.opts.layout ?? autoLayout()) !== current.layout) return rebuild();   // PC用⇔スマホ用の境目を越えた: すぐ作り直す
  current.resize();                                                                 // 表示の倍率の変化: その場で、大きさを合わせる(縮小も拡大も)
  resizeTimer = setTimeout(onResizeSettled, 150);
}
// 幅の変化が止まったあと: 拡大して、画像の解像度が足りなくなったときだけ、作り直す
function onResizeSettled() {
  if (!current || pinched()) return;
  if (current.animating) { resizeTimer = setTimeout(onResizeSettled, 150); return; }   // 動きの間は、重ねた層が一緒に拡大・縮小するので、終わるまで待つ
  if (!current.opts.scale && scaleFor(current.zoom) > current.scale) rebuild();
}
const scaleFor = (zoom) => Math.max(2, Math.ceil(zoom * (window.devicePixelRatio || 1)));   // 画像の解像度の倍率
// もう片方(PC用⇔スマホ用)の画像を、開く動きのあとに、先に作っておく(境目を越えたとき、すぐ差し替えられる)。
// 画面の長い辺が1000pxに届かない端末(スマホ)は、境目を越えないので、作らない
function prepareOtherLayout(token) {
  if (Math.max(window.screen.width, window.screen.height) < 1000) return;
  setTimeout(() => {
    if (token !== openToken || !current || current.opts.layout) return;
    const layout = current.layout === "wide" ? "narrow" : "wide";
    const scale = current.opts.scale ?? scaleFor(1);   // 境目の付近の倍率は1
    const key = `${layout}@${scale}`;
    if (current.pngs[key]) return;
    const { svg, width, height } = buildDetailSVG(current.record, current.all, { layout });
    current.pngs[key] = svgToPngBlob(svg, width, height, scale);
  }, 200);
}
export function closeDetail() {
  openToken++;                                    // 動きの途中で閉じられたとき、続きの処理を止める
  current = null; clearTimeout(resizeTimer); window.removeEventListener("resize", onResize);
  dropStale();
  overlay?.remove(); overlay = null;
  if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
  if (staticUrl) { URL.revokeObjectURL(staticUrl); staticUrl = null; }
  document.removeEventListener("keydown", onKey);
  document.body.style.overflow = "";
  document.body.style.paddingRight = "";
}
function onKey(e) { if (e.key === "Escape") closeDetail(); }

// 表示倍率: PCの広い画面は元サイトのブラウザ150%相当に近い大きさで表示 (画像は高解像度で作る)
function displayZoom(layout) {
  const vw = window.innerWidth;
  if (layout === "narrow") return Math.min(1, (vw - 16) / 450);
  if (vw < 1000) return Math.min(1, (vw - 16) / 900);
  // 幅に合わせて、なめらかに大きくする(左右の余白を、50pxずつに保つ)。幅1000pxで1倍、1450px以上で1.5倍(上限)。
  // 以前は、1250px・1450pxで、1.3倍・1.5倍に段階的に切り替えていた(窓の幅を引っ張ると、小→中→大と飛んで見えた)
  return Math.min(1.5, (vw - 100) / 900);
}

// ---------- クリック(タップ)したときの吹き出し ----------
// 画像(<img>)そのものの上のクリック・タップを拾って、黒い吹き出しと強調の丸を重ねる。
// 画像の上に透明な層を置かないので、右クリックの「画像をコピー/保存」・スマホの長押しは、そのまま使える。
const SEC_SERIES = [
  { key: "interval", name: "音程", color: "#7dec7d", shape: "circle" },
  { key: "expression", name: "表現力", color: "#8e86ff", shape: "diamond" },
];
function attachHover(wrap, img, hot, zoom) {
  wrap.style.setProperty("--z", String(zoom));
  // 吹き出し(と、強調の丸)は、グラフごとに1つずつ持つ: 音程・表現力のグラフ(sec)と、点数推移のグラフ(song)は、同時に出たままにできる。
  // 前の吹き出しを消すのは、同じグラフの中で、別の点をクリックしたとき(入れ替わる)と、どのグラフの範囲外もクリックしたとき(両方消える)。
  const mkPanel = () => {
    const tip = document.createElement("div"); tip.className = "dd-tip"; wrap.appendChild(tip);
    const hl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    hl.setAttribute("viewBox", `0 0 ${hot.W} ${hot.H}`); hl.setAttribute("class", "dd-hl"); wrap.appendChild(hl);
    return { tip, hl, hide: () => { tip.style.display = "none"; hl.innerHTML = ""; } };
  };
  const panels = { sec: mkPanel(), song: mkPanel() };
  const hideAll = () => { panels.sec.hide(); panels.song.hide(); };
  const halo = (shape, x, y, color) => `<circle cx="${f(x)}" cy="${f(y)}" r="9" fill="${color}" opacity=".85"/>` + marker(shape, x, y, "#fff", 5).replace('fill="#fff"', 'fill="none" stroke="#fff" stroke-width="1.3"');
  const row = (name, color, v) => `<div><span style="color:${color}">${esc(name)}:</span> ${esc(v)}</div>`;
  const show = (panel, html, border, px, py) => {
    const { tip } = panel;
    const r = img.getBoundingClientRect(), k = r.width / hot.W;
    tip.innerHTML = html; tip.style.borderColor = border; tip.style.display = "block";
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = px * k + 16;
    if (left + tw > r.width) left = px * k - 16 - tw;
    // 位置は、画像に対する割合で指定する(画面の大きさが変わっても、同じ点のそばに残る)
    tip.style.left = `${(Math.max(0, left) / r.width) * 100}%`;
    tip.style.top = `${(clamp(py * k - th / 2, 0, r.height - th) / r.height) * 100}%`;
  };
  const onMove = (e) => {
    const r = img.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * hot.W, y = ((e.clientY - r.top) / r.height) * hot.H;
    const s = hot.section;
    if (x >= s.x && x <= s.x + s.w && y >= s.y - 3 && y <= s.y + s.h + 3) {            // 区間ごとの音程・表現力
      const i = clamp(Math.floor(((x - s.x) / s.w) * 24), 0, 23);
      const vals = SEC_SERIES.map((se) => ({ ...se, v: s[se.key][i] })).filter((o) => o.v > 0);
      if (!vals.length) return panels.sec.hide();                                        // この区間に値が無いとき: このグラフの吹き出しだけ消す(点数推移の吹き出しは、そのまま)
      const px = s.x + ((i + 0.5) / 24) * s.w, Yf = (v) => s.y + (1 - (clamp(v, 40, 100) - 40) / 60) * s.h;
      panels.sec.hl.innerHTML = vals.map((o) => halo(o.shape, px, Yf(o.v), o.color)).join("");
      return show(panels.sec, `<div class="t">${i + 1}</div>` + vals.map((o) => row(o.name, o.color, o.v)).join(""), vals[0].color, px, s.y + s.h / 2);
    }
    const g = hot.song;
    if (g && x >= g.x0 + g.L && x <= g.x0 + g.W - g.Rm && y >= g.y0 + g.T0 && y <= g.y0 + g.axisY) {   // 同じ曲の推移
      const i = clamp(Math.floor(((x - (g.x0 + g.L)) / g.pw) * g.n), 0, g.n - 1), play = g.plays[i];
      const px = g.x0 + g.L + ((i + 0.5) / g.n) * g.pw;
      const Yf = (v) => g.y0 + g.T0 + (1 - (clamp(v, g.yMin, g.yMax) - g.yMin) / (g.yMax - g.yMin)) * g.ph;
      panels.song.hl.innerHTML = SERIES.map((se) => halo(se.shape, px, Yf(se.get(play)), se.color)).join("");
      // 総合点・素点は、小数第3位まで出す(保管庫は、末尾の0を省いた形(95.2 など)なので、95.200 にそろえる)
      const p3 = fix3;
      const val = (se) => (se.name === "総合点" ? p3(play.totalPoint) : se.name === "素点" ? p3(play.rawPoint) : se.get(play));
      return show(panels.song, `<div class="t">${esc(md(play.scoringDateTime))}</div>` + SERIES.map((se) => row(se.name, se.color, val(se))).join(""), SERIES[0].color, px, g.y0 + g.T0 + g.ph * 0.45);
    }
    hideAll();                                                                           // どのグラフの範囲外でもない: 両方の吹き出しを消す
  };
  // PC(マウス)もスマホ(指)も、同じ操作にそろえる: クリック(タップ)で表示して、そのまま残す。グラフの外(表示範囲外)をクリック(タップ)したら消える。
  //   スマホには、ホバー(乗せる)が無いので、マウスだけ「乗せている間だけ表示」にすると、操作が食い違う。
  //   同じグラフの中で、別の点をクリックすると、その点の表示に切り替わる。別のグラフの吹き出しは、そのまま(2つのグラフの吹き出しは、共存する)。
  //   画像の外(暗い背景)をクリックすると、採点結果画面そのものが閉じる。
  //   マウスの右ボタン(右クリックの「画像を保存」など)では、表示を変えない。
  img.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button !== 0) return; onMove(e); });
}

// 動く部分(data-a)を含む入れ物と、定義(defs・clipPath)だけを残し、残りの要素を取り除く。
// 「全体を隠して、動く部分だけを見せる」CSSの方法は、iPhoneのブラウザ(WebKit)で動かないことがあるので、使わない
function pruneToAnimated(root) {
  for (const ch of [...root.children]) {
    const tag = ch.tagName.toLowerCase();
    if (tag === "defs" || tag === "clippath" || ch.hasAttribute("data-a")) continue;
    if (ch.querySelector("[data-a], clipPath")) { pruneToAnimated(ch); continue; }
    ch.remove();
  }
}

// ---------- 開く動き(アニメーション) ----------
// 元サイトは、点数をクリックした直後に、レーダーが中心から広がり、グラフが左から右へ描かれる。その実測(0.2秒ごとのフレーム)を元にしている。
//   動き出しの時刻は元サイトに合わせ(レーダー0.10秒・区間グラフ0.07秒・右グラフ0.24秒)、描き終わりは、すべて INTRO.end に揃える。
//   レーダーの数字(94 など)は、元サイトと同じく、描き終わった後に表示する。
const INTRO = { end: 1.0, radarStart: 0.10, sectionStart: 0.07, songStart: 0.24, numsStart: 0.80, numsFade: 0.20 };   // 数字(94 など)は、描き終わる少し前から出し始め、描き終わりと同時に出そろう
// レーダーの広がる速さ(実測): [進み具合 τ, 大きさ s]。ほぼ一定の速さで、終わり際だけ少し減速する
const RADAR_EASE = [[0, 0], [0.11, 0.09], [0.27, 0.26], [0.38, 0.40], [0.48, 0.54], [0.59, 0.68], [0.67, 0.77], [0.79, 0.89], [0.94, 0.98], [1, 1]];
function easeTable(tbl, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  for (let i = 1; i < tbl.length; i++) if (x <= tbl[i][0]) { const [x0, y0] = tbl[i - 1], [x1, y1] = tbl[i]; return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0); }
  return 1;
}
// WebKit(iPhoneのSafari・Chrome)は、clipPath の中身を後から変えても、それを使っている要素を、再描画しないことがある。
// 切り抜きを使っている側の clip-path 属性を、付け直して、再描画させる。
function refreshClip(rect) {
  const cp = rect.parentNode, id = cp.getAttribute("id");
  const user = cp.ownerSVGElement.querySelector(`[clip-path="url(#${id})"]`);
  if (user) { user.removeAttribute("clip-path"); user.setAttribute("clip-path", `url(#${id})`); }
}
// svgEl: 画面に置いた(インライン)SVG。anim: buildDetailSVG が返す部品の id。cancelled(): 途中で閉じられたかどうか
function playIntro(svgEl, anim, cancelled, t0) {   // t0: 動きを始めた時刻(作り直したときは、前の画面の時刻を引き継ぐ)
  const q = (id) => svgEl.querySelector(`[id="${id}"]`);
  const poly = q(anim.radar.poly), nums = q(anim.radar.nums);
  const sec = anim.section && q(anim.section.rect), song = anim.song && q(anim.song.rect);
  const { cx, cy } = anim.radar;
  const setRadar = (s) => poly.setAttribute("transform", s >= 1 ? "" : `translate(${cx} ${cy}) scale(${Math.max(s, 0.001)}) translate(${-cx} ${-cy})`);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const total = INTRO.end;
  return new Promise((resolve) => {
    const tick = () => {
      if (cancelled()) return resolve(false);
      const t = Math.max(0, (performance.now() - t0) / 1000);
      setRadar(easeTable(RADAR_EASE, clamp01((t - INTRO.radarStart) / (INTRO.end - INTRO.radarStart))));
      // 窓は、「最後の点が見え終わる幅(wEnd)」まで広げて、動きの終わりと、最後の点が現れるタイミングを、そろえる
      if (sec) { sec.setAttribute("width", String(anim.section.wEnd * clamp01((t - INTRO.sectionStart) / (INTRO.end - INTRO.sectionStart)))); refreshClip(sec); }
      if (song) { song.setAttribute("width", String(anim.song.wEnd * clamp01((t - INTRO.songStart) / (INTRO.end - INTRO.songStart)))); refreshClip(song); }
      nums.style.opacity = String(clamp01((t - INTRO.numsStart) / INTRO.numsFade));
      if (t >= total) {
        nums.style.opacity = "1";
        if (sec) { sec.setAttribute("width", String(anim.section.w)); refreshClip(sec); }      // 終わりは、窓を全幅に戻す(完成した絵と同じ)
        if (song) { song.setAttribute("width", String(anim.song.w)); refreshClip(song); }
        return resolve(true);
      }
      requestAnimationFrame(tick);
    };
    tick();   // 最初の1こまは、挿入と同時に描く(完成形や、空の絵が、一瞬出ないように)
  });
}

// opts: { layout: "wide"|"narrow" (省略時は画面幅で判定), scale: 画像の解像度の倍率, animate: false で開く動きなし }
// 構造: 下の層 = 動かさない部分(文字・点数・メーター・目盛りなど)を、最終の画像と同じ方法で作った静止画像 / 上の層 = 動く部分(レーダー・折れ線)だけを画面のSVGで重ねる。
// 動きが終わったら、完成した画像に差し替える。文字は最初から最後まで同じ静止画像なので、切り替わっても位置がずれない。
export async function openDetail(record, all, opts = {}) {
  const prev = current;
  if (opts.replace && overlay) {
    // 作り直し: 前の画面は、新しい画面が出るまで、残しておく(閉じて開き直すと、一瞬消えて見える)。裏のページのスクロール停止は、そのまま
    if (stale) { overlay.remove(); [objUrl, staticUrl].forEach((u) => u && URL.revokeObjectURL(u)); }   // 作りかけの画面は捨てる
    else stale = { overlay, urls: [objUrl, staticUrl] };
    overlay = null; objUrl = null; staticUrl = null;
  } else closeDetail();
  const token = ++openToken;
  const layout = opts.layout ?? autoLayout();
  const { svg, width, height, hot, anim } = buildDetailSVG(record, all, { layout });
  const zoom = displayZoom(layout);
  current = { record, all, opts: { ...opts, replace: false }, layout, zoom, pngs: opts.replace && prev ? prev.pngs : {}, animating: false, introT0: null };
  window.addEventListener("resize", onResize);
  const scale = opts.scale ?? scaleFor(zoom);
  let px = `${Math.round(width * zoom)}px`;   // 画面上の表示の幅。開いている間に幅が変わると、current.resize() が書き換える
  current.scale = scale;
  overlay = document.createElement("div");
  overlay.className = "dd-overlay";
  const wrap = document.createElement("div");
  wrap.className = "dd-wrap";
  // 外枠の大きさは、画像ができる前(開いた直後)から決めておく(画像が出たときに、位置が動かないように)
  wrap.style.width = px; wrap.style.aspectRatio = `${width} / ${height}`;
  // 右上の「×」ボタン: 画面の部品として、画像の上に重ねる。画像(PNG)には含まれないので、保存した画像には写らない。Escキー、背景のクリック・タップでも閉じられる
  const btn = document.createElement("button");
  btn.className = "dd-close"; btn.type = "button"; btn.setAttribute("aria-label", "閉じる");
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>`;
  btn.addEventListener("click", closeDetail);
  // 暗い背景と「×」は、採点結果の画像が見えるのと同時に出す。画像の生成を待つあいだ(開いた直後)に、背景や「×」だけが先に出ないように、最初は隠しておく。
  // 背景は透明にするだけで、画面全体を覆う枠(overlay)は、開いた直後からある(待つあいだに、裏の表を、うっかり押さないように)
  btn.style.visibility = "hidden";
  overlay.style.background = "transparent";
  const showBtn = () => { btn.style.visibility = ""; overlay.style.background = ""; dropStale(); };
  const mkImg = (url, alt) => { const i = new Image(); i.className = "dd-img"; i.alt = alt; i.style.width = px; i.src = url; return i; };
  const me = current;
  me.resize = () => {   // 画像は作り直さず、表示の大きさだけを、今の幅に合わせる(動くSVGの層は、下の画像の幅を見て、同じ倍率になる)
    const z = displayZoom(layout);
    if (Math.abs(z - me.zoom) < 0.0005) return;
    me.zoom = z; px = `${Math.round(width * z)}px`;
    wrap.style.width = px; wrap.style.setProperty("--z", String(z));
    wrap.querySelectorAll(".dd-img").forEach((i) => { i.style.width = px; });
  };
  wrap.append(btn);
  overlay.appendChild(wrap);
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) closeDetail(); });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  // 裏のページのスクロールを止める。ページ自体がスクロールする画面(静的サイト)では、スクロールバーが消えて、その幅の分(約15px)、裏の表が広がってしまう。
  // 消える幅(0のこともある: スマホの細いスクロールバー・Streamlit版のように、ページ自体はスクロールしない画面)の分だけ、右に余白を足して、表の幅を変えない。
  // 画面の幅を測るのは、スクロールを止める前(この時点では、まだ、スクロールバーがある)
  // 静的サイトは、CSSの scrollbar-gutter: stable で、幅を常に確保している(余白を足す必要がない。整数pxの余白は、小数の幅とずれる)。
  // それが効かない画面(Streamlit版・古いブラウザ)だけ、余白で補う。
  const gutterStable = getComputedStyle(document.documentElement).scrollbarGutter?.startsWith("stable");
  const scrollbarW = window.innerWidth - document.documentElement.clientWidth;
  document.body.style.overflow = "hidden";
  if (!gutterStable && scrollbarW > 0) document.body.style.paddingRight = scrollbarW + "px";
  // OSの「視覚効果を減らす」の設定は、無視して、動きを出す(約1秒の短い動き)。設定を尊重したいときは、opts.respectReducedMotion = true
  const animate = opts.animate !== false && !(opts.respectReducedMotion && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  current.animating = animate; current.introT0 = opts.introT0 ?? null;
  const key = `${layout}@${scale}`;
  const pngs = current.pngs;
  // 完成した画像の準備: 動きの終わりを待たずに、できしだい、ほぼ透明にして、重ねる。動きの最中に、右クリック・長押しで保存しても、完成した絵が保存される
  const alt = `${record.contentsName} ${record.totalPoint}点の採点結果`;
  const makeSave = async () => {
    const blob = await (pngs[key] ?? (pngs[key] = svgToPngBlob(svg, width, height, scale)));   // 完成した静止画像 (保存用・最終表示)。作ってあれば、使い回す
    if (token !== openToken) return null;
    objUrl = URL.createObjectURL(blob);
    const im = mkImg(objUrl, alt);
    try { await im.decode(); } catch { /* そのまま表示 */ }
    if (token !== openToken) return null;
    im.dataset.pxw = String(Math.round(width * scale)); im.dataset.pxh = String(Math.round(height * scale));
    return im;
  };
  let saving = null;
  const startSave = () => (saving ??= makeSave());
  if (!(opts.replace && animate)) startSave();   // 動きの途中の作り直しでは、画面を先に出し、完成した画像は、そのあとに作る(切り替えを速くする)
  let stage = null;
  if (animate) {
    const staticSvg = svg.replace("</defs>", "</defs><style>[data-a]{display:none}</style>");   // 動く部分(data-a)を除いた静止画像
    const staticBlob = await svgToPngBlob(staticSvg, width, height, scale);
    if (token !== openToken) return;
    staticUrl = URL.createObjectURL(staticBlob);
    const base = mkImg(staticUrl, "");
    try { await base.decode(); } catch { /* そのまま表示 */ }
    if (token !== openToken) return;
    const holder = document.createElement("div");
    holder.className = "dd-anim";
    holder.innerHTML = svg;
    const el = holder.firstElementChild;
    pruneToAnimated(el);                                          // 動く部分(data-a)と、その入れ物・定義だけを残す: 背景や文字は、下の静止画像が担当する
    el.setAttribute("width", String(Math.round(width * zoom))); el.setAttribute("height", String(Math.round(height * zoom)));   // 大きさは、CSSの自動計算に頼らず、数値で指定する(iPhoneのブラウザ対策)
    stage = document.createElement("div");
    stage.className = "dd-stage";
    stage.append(base, holder);
    wrap.append(stage);
    // 下の層の画像は、場所が足りないと縮む(max-width: 100%。窓を狭めたとき・スクロールバーが出たとき)。上の層(動くSVG)は、大きさを数値で指定しているので、
    // 同じ倍率で縮めて、重ね続ける(以前は、画像だけが縮み、レーダーと折れ線が、元の大きさのまま、ずれた)。大きさの数値は変えず、表示の倍率だけを合わせる
    const fitLayers = () => {
      const k = base.getBoundingClientRect().width / Math.round(width * zoom);
      if (k > 0) holder.style.transform = Math.abs(k - 1) < 0.001 ? "" : `scale(${k})`;
    };
    if (window.ResizeObserver) new ResizeObserver(fitLayers).observe(base);
    fitLayers();
    showBtn();
    // 動きは、すぐ始める(完成した画像の生成を、待たない)。完成した画像(保存用)は、できしだい、ほぼ透明にして、一番上に重ねる。
    // できるまでの間(動きの最初の約0.4秒)は、下の層の静止画像を保存の対象から外してある(detail.css)ので、レーダーやグラフのない絵が、保存されることはない
    // 作り直しの間、この画面が「前の画面」として残っているあいだは、動きを続ける(止めると、一瞬固まって見える)
    const mine = overlay;
    const t0 = opts.introT0 ?? performance.now();
    current.introT0 = t0;
    const playing = playIntro(el, anim, () => token !== openToken && stale?.overlay !== mine, t0);
    startSave().then((im) => { if (im && token === openToken && !im.isConnected) { im.classList.add("dd-save"); stage.append(im); } });
    if (!(await playing)) return;
    if (token === openToken) current.animating = false;
  }
  if (token !== openToken) return;
  const img = await startSave();
  if (!img || token !== openToken) return;
  // 動きが終わっても、下の層(静止画像)と上の層(動いたSVG)は、そのまま見せ続ける(完成した画像に差し替えると、線のにじみ方が変わって、切り替わりが見えるため)。
  // 完成した画像(保存用)は、ほぼ透明にして、真上に重ねる。右クリック・長押しの保存と、マウスを乗せたときの吹き出しは、この画像で受ける。
  if (!img.isConnected) { if (stage) { img.classList.add("dd-save"); stage.append(img); } else wrap.append(img); }
  showBtn();
  attachHover(wrap, img, hot, me.zoom);
  prepareOtherLayout(token);
}