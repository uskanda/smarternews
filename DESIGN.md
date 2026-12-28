---
# DESIGN.md - Google DESIGN.md format (https://github.com/google-labs-code/design.md, version alpha).
# Tokens here are the normative values; the prose below says why and how to apply them.
# Check after every edit: designmd lint DESIGN.md   (0 errors; read the warnings)
version: alpha
name: smarternews
description: 記事の一覧は密度の高い道具として、本文は落ち着いて読む紙面として見せる。目立つ色は重要度の印と、利用者が選んだ語の色付けだけにする。
colors:
  primary: "#24418F"
  on-primary: "#FFFFFF"
  background: "#F3F5F8"
  surface: "#FFFFFF"
  on-surface: "#17202B"
  on-surface-muted: "#586473"
  outline: "#D8DEE6"
  outline-strong: "#7A8594"
  selected: "#E8EDF7"
  mark: "#FFD84A"
  mark-fill: "#FFE98A"
  search-match: "#CBEEDD"
  search-match-line: "#1D6B4C"
  term-green: "#3D7A16"
  term-green-fill: "#DCEFC4"
  term-purple: "#6E44A8"
  term-purple-fill: "#E8DAF8"
  term-pink: "#A8346C"
  term-pink-fill: "#FADCE9"
  term-orange: "#A4520E"
  term-orange-fill: "#FFE2CC"
  annotation: "#1F69A3"
  annotation-fill: "#CFE6FA"
  star: "#F5B800"
  star-line: "#8F6200"
  text-selection: "#C5CDD8"
  warning: "#8A5200"
  error: "#A1260D"
  on-error: "#FFFFFF"
  primary-darkblue: "#9CB6FF"
  on-primary-darkblue: "#10151B"
  background-darkblue: "#10151B"
  surface-darkblue: "#171D25"
  on-surface-darkblue: "#E7EBF0"
  on-surface-muted-darkblue: "#9DA9B7"
  outline-darkblue: "#2B3440"
  outline-strong-darkblue: "#66727F"
  selected-darkblue: "#212B3A"
  mark-darkblue: "#E9C13A"
  mark-fill-darkblue: "#5C4B12"
  search-match-darkblue: "#1E4A3B"
  search-match-line-darkblue: "#7FD8AE"
  term-green-darkblue: "#9CD46C"
  term-green-fill-darkblue: "#253E19"
  term-purple-darkblue: "#C4A8F0"
  term-purple-fill-darkblue: "#3E2F5E"
  term-pink-darkblue: "#F09EC4"
  term-pink-fill-darkblue: "#58283F"
  term-orange-darkblue: "#F2AE76"
  term-orange-fill-darkblue: "#502F16"
  annotation-darkblue: "#86C5F2"
  annotation-fill-darkblue: "#1A3D5C"
  star-darkblue: "#F2C230"
  star-line-darkblue: "#F2C230"
  text-selection-darkblue: "#3A4656"
  warning-darkblue: "#F0B45C"
  error-darkblue: "#FFA08F"
  on-error-darkblue: "#10151B"
  primary-dark: "#A9BEFF"
  on-primary-dark: "#121212"
  background-dark: "#121212"
  surface-dark: "#1B1B1B"
  on-surface-dark: "#E8E8E8"
  on-surface-muted-dark: "#A6A6A6"
  outline-dark: "#303030"
  outline-strong-dark: "#757575"
  selected-dark: "#2A2A2A"
  text-selection-dark: "#3D3D3D"
  on-error-dark: "#121212"
typography:
  headline-lg:
    fontFamily: "'Shippori Mincho', 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif"
    fontSize: 25px
    fontWeight: 700
    lineHeight: 1.5
  headline-md:
    fontFamily: "'IBM Plex Sans JP', 'Hiragino Sans', 'Yu Gothic UI', 'Noto Sans JP', sans-serif"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.5
  body-lg:
    fontFamily: "'Shippori Mincho', 'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', serif"
    fontSize: 17px
    fontWeight: 500
    lineHeight: 1.95
  body-md:
    fontFamily: "'IBM Plex Sans JP', 'Hiragino Sans', 'Yu Gothic UI', 'Noto Sans JP', sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
  label-md:
    fontFamily: "'IBM Plex Sans JP', 'Hiragino Sans', 'Yu Gothic UI', 'Noto Sans JP', sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.45
  label-sm:
    fontFamily: "'IBM Plex Sans JP', 'Hiragino Sans', 'Yu Gothic UI', 'Noto Sans JP', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  nav: 200px
  nav-min: 160px
  nav-max: 400px
  nav-indent: 16px
  list: 380px
  list-min: 280px
  list-max: 640px
  article-min: 360px
  measure: 36em
  measure-article: 52em
  touch: 44px
  touch-android: 48px
rounded:
  sm: 3px
  md: 4px
  lg: 6px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
  button-small:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
  list-row:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    padding: "{spacing.md}"
  list-row-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    padding: "{spacing.md}"
  list-row-read:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-md}"
    padding: "{spacing.md}"
  article-body:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-lg}"
    padding: "{spacing.2xl}"
  nav:
    backgroundColor: "{colors.background}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    padding: "{spacing.sm}"
  headline-mark:
    backgroundColor: "{colors.mark-fill}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
  search-match:
    backgroundColor: "{colors.search-match}"
    textColor: "{colors.on-surface}"
  term-match-green:
    backgroundColor: "{colors.term-green-fill}"
    textColor: "{colors.on-surface}"
  term-match-purple:
    backgroundColor: "{colors.term-purple-fill}"
    textColor: "{colors.on-surface}"
  term-match-pink:
    backgroundColor: "{colors.term-pink-fill}"
    textColor: "{colors.on-surface}"
  term-match-orange:
    backgroundColor: "{colors.term-orange-fill}"
    textColor: "{colors.on-surface}"
  annotation-mark:
    backgroundColor: "{colors.annotation-fill}"
    textColor: "{colors.on-surface}"
  star-mark:
    backgroundColor: "{colors.star}"
    textColor: "{colors.star-line}"
    size: 1em
  term-badge:
    backgroundColor: "{colors.term-green-fill}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.sm}"
  mention-link:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: "{spacing.xs}"
  mention-heading:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-sm}"
  badge-warning:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.warning}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.sm}"
  banner-error:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-error}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
  banner-warning:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.warning}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
  toast:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "{spacing.sm}"
---

# smarternews design system

## Overview

1人の利用者が毎日開く、記事を読むための画面である。
記事の一覧は道具として作り、1画面に多くの行を並べる。本文は紙面として作り、読みやすい幅と行間を取る。
この2つの役割の違いを、書体の違いで示す。一覧と操作はゴシック、本文と記事の見出しは明朝にする。

画面の中で目立つ色は、重要度を示す黄色の印だけにする。蛍光ペンで見出しに線を引く見立てで、重要な記事だけが一覧の中で目に入る。
例外は、利用者が登録した語の色付けと、利用者が本文に付けたハイライトである。利用者が自分で選んだ語と色なので、気になる語を見つける手がかりとして、薄い地の色と下線を許す。ハイライトも利用者が自分で付けた印なので、空色の薄い地の色を許す。スターも利用者が自分で付けた印なので、黄色の星のアイコンを許す。
それ以外は、青みのある灰色の濃淡と、操作を示す藍色だけで組み立てる。

## Colors

「ライト」「ダーク」「ダークブルー」の3組の配色を持つ。末尾のない名前が「ライト」の値である。「ダーク」の値は名前の末尾に `-dark` を、「ダークブルー」の値は `-darkblue` を付けて定義する。

- 「ライト」は、青みのある薄い灰色の地に、白い紙面を置く。
- 「ダークブルー」は、青みのある暗い灰色の濃淡で組む。「ライト」と同じ色相なので、端末が暗い配色を指定しているときの既定にする。
- 「ダーク」は、色相を持たない黒と灰で組む。暗い画面で青みを避けたい利用者が選ぶ。

利用者は、設定の画面で「端末に従う」とこの3つから選ぶ。「端末に従う」は、端末が明るい配色のとき「ライト」、暗い配色のとき「ダークブルー」で表示する。
画面が利用者の選択と端末の設定を見て値を入れ替えるので、部品は末尾のない名前だけを使う。

- `background`（`#F3F5F8`）は、項目の一覧と画面の地に使う。青みのある薄い灰色で、白い紙面との差で区画を分ける。
- `surface`（`#FFFFFF`）は、記事の一覧と本文の紙面に使う。
- `on-surface`（`#17202B`）は、未読の見出しと本文の文字に使う。真っ黒にせず、青みを入れて地の色とそろえる。
- `on-surface-muted`（`#586473`）は、既読の見出し、要約、時刻などの補足に使う。白の上で4.5対1以上を保つ。入力欄のプレースホルダーにも使う。
- `outline`（`#D8DEE6`）は、行と区画を分ける罫線に使う。
- `outline-strong`（`#7A8594`）は、ボタンと入力欄の枠に使う。部品の境目なので、地との差を3対1以上にする。
- `primary`（`#24418F`）は、リンク、押せる部品の文字と枠、フォーカスの枠に使う。主となるボタンは地をこの色にする。
- `selected`（`#E8EDF7`）は、選択中の行と項目の地に使う。一覧の選択中の行は、地に加えて、右端に上から下まで `primary` の3pxの線を引く。`selected` と `surface` の差は約1.17対1しかなく、地の色だけでは選択中を示せないからである。左端は重要度の印の場所なので、右端に引く。フォーカスの枠（2px）とは太さで見分ける。線と `selected` の地の差は、3つの配色のそれぞれで3対1以上を保つ。
- `mark`（`#FFD84A`）と `mark-fill`（`#FFE98A`）は、重要度の印だけに使う。`mark` は見出しの左の線と、読み手への影響の左の線。`mark-fill` は見出しの文字の下半分に重ねる。文字の色には使わない。
- `search-match`（`#CBEEDD`）と `search-match-line`（`#1D6B4C`）は、検索で一致した語の強調だけに使う。`search-match` を語の地に塗り、`search-match-line` で語の下に線を引く。`mark` を使わないのは、`mark` が重要度の印だからである。緑みの色にしたのは、重要度の黄色とも、選択中の行の青みの灰色とも色相を離すためである。語の色付け（#54）の色とも分ける。
- `term-<色>-fill` と `term-<色>` は、語の色付けだけに使う。色は `green`、`purple`、`pink`、`orange` の4つで、利用者が語のまとまりごとに選ぶ。`term-<色>-fill` を一致した箇所と一覧の行の印の地に塗り、`term-<色>` で下線と印の左の線を引く。文字は `on-surface` のままにする。地は、`on-surface` と `on-surface-muted` の文字に対して、3つの配色のそれぞれで4.5対1以上を保つ。線は `surface` に対して3対1以上を保つ。黄色と青は使わない。黄色は重要度の印と、青はリンクの藍色と見分けられなくなるからである。緑は、検索の `search-match` の青みのある緑から色相を黄の側へ離す。
- `annotation-fill`（`#CFE6FA`）と `annotation`（`#1F69A3`）は、利用者が本文に付けたハイライトだけに使う。`annotation-fill` をハイライトした文字の地に塗り、`annotation` でメモの印のアイコンを描く。色相は空色にする。重要度の黄色、検索の青みのある緑、語の色付けの4色から離し、リンクの藍色の文字とも見分けられるようにするためである。地は、`on-surface` と `on-surface-muted` の文字に対して、3つの配色のそれぞれで4.5対1以上を保つ。アイコンは `surface` に対して3対1以上を保つ。
- `star`（`#F5B800`）と `star-line`（`#8F6200`）は、スターの印だけに使う。`star` で星の形を塗り、`star-line` で輪郭を引く。黄色の塗りは `surface` に対して3対1に届かないので、輪郭で3対1以上を保つ。暗い配色では塗りだけで3対1以上を保つので、輪郭も塗りと同じ色にする。重要度の印（`mark`）と同じ黄色の系統だが、星の形で見分けられる。
- `text-selection`（`#C5CDD8`）は、本文の中で文字を選んでいる間の地の色に使う。ブラウザーの既定の選択の色は青く、ハイライトの空色と見分けにくいからである。色相を持たない灰色にして、ハイライトと区別する。文字は `on-surface` のままにする。
- `warning`（`#8A5200`）は、未確認の印と、一部失敗の状態に使う。月の予算の警告にも使い、`banner-warning` は `surface` の地に `warning` の文字と枠で描く。失敗ではなく、利用者が設定を見直す時機を伝える表示だからである。
- `error`（`#A1260D`）は、失敗の表示と、削除を確定するボタンに使う。

暗い配色では、`mark` を地の塗りに使うと文字が読めなくなる。`mark-fill-darkblue`（`#5C4B12`）を重ね、文字は `on-surface` の暗い配色の値のままにする。
印の色は、「ダーク」の値を定義しない。`mark`、`mark-fill`、`search-match`、`search-match-line`、`term-<色>`、`term-<色>-fill`、`warning`、`error` である。`annotation`、`annotation-fill`、`star`、`star-line` も同じく扱う。「ダーク」でも「ダークブルー」の値を使う。意味を持つ色なので、暗い配色の間では変えない。

## Typography

- `IBM Plex Sans JP` は、一覧、操作、設定の画面に使う。字面がそろい、小さい大きさでも数字と仮名が読みやすい。
- `Shippori Mincho` は、記事の見出し（`headline-lg`）と本文（`body-lg`）に使う。長い文章を落ち着いて読める。
- どちらもアプリに同梱する。読み込めない場合は、端末の書体へ代わる。
- 書体の大きさは、既定の文字の大きさ（16px）でのpxで書く。Webでは、16pxを1remとしてremに換算して書き出し、ブラウザーの文字の大きさの設定に追従させる。文字の大きさが200%でも、内容を欠かさず、横方向のスクロールも出さない。
- Androidアプリには、役割で使う太さの書体のファイルだけを埋め込む。書体の並びは使えないので、役割ごとに1つのファイルを指定する。行間は、大きさに倍率を掛けた値で指定する。
- 記事の本文の1行は52字までにし、行間は1.95にする。明朝は線が細いので、太さは500にする。1行が50字を大きく超えると、次の行の頭を見失いやすい。
- 一覧の見出し（`label-md`）は、未読を太さ600、既読を太さ400（`body-md`）にして見分ける。
- 件数や時刻のように桁をそろえる数字は、等幅の数字にする。
- 記事の言語は設定で変わる。日本語以外の本文でも、同じ大きさと行間で崩れないようにする。

## Layout

- ペインの数を切り替える幅は、Webではemで測る（68.75emと45em）。ここに書く1100pxと720pxは、既定の文字の大きさでの幅である。文字を拡大すると、ページを拡大したときと同じように、2ペイン、1ペインへ移る。ペインの幅と範囲はpxのままにする。
- Webの集中モードは、3ペインと2ペインの幅で記事を開いている間、左のペインと記事の一覧を隠し、本文のペインだけにする。見た目は1ペインの幅で記事を開いたときと同じにし、「一覧へ戻る」と、前後の記事への移動を本文の上下に出す。切り替えは `f` のキーと、本文の下の「記事の操作」の「集中モード」のボタン（押した状態を持つ）で行う。新しい色と大きさは足さない。
- 幅1100px以上は3ペイン。項目の一覧は `nav`（200px）、記事の一覧は `list`（380px）まで、残りが本文。記事は、本文の文字で数えて `measure-article`（52em）までの幅の1列に組む。ペインがそれより広いときは、列をペインの中央に置く。余白が右だけに偏らないようにする。
- 項目の一覧と記事の一覧の幅は、利用者が境目をドラッグして変えられる。`nav` と `list` は既定の幅である。範囲は、項目の一覧が `nav-min`（160px）から `nav-max`（400px）、記事の一覧が `list-min`（280px）から `list-max`（640px）。
- 本文のペインは `article-min`（360px）を下回らせない。それより狭いと、本文の1行が20字を切って読みにくくなる。画面が狭くて収まらないときは、記事の一覧、項目の一覧の順に、表示の幅だけを縮める。
- 設定と実行履歴の画面の入力欄と説明は、`measure`（36em）までにする。
- 幅720pxから1099pxは、記事の一覧と本文の2ペイン。項目の一覧はボタンで開く。
- 2ペインと1ペインで項目の一覧を開く引き出しの幅は、画面の幅の80%と、`nav-max` をremに換算した幅（既定の文字で400px）の小さいほうにする。幅390pxの画面では312pxになる。引き出しは開いている間だけ本文に重なるので、項目の名前を省略せずに読める幅を優先する。文字を拡大すると、上限も広がる。
- 記事の一覧の上部は1行にする。左に見出し、右にボタンを並べる。ボタンは、一括の既読、読み直し、「表示」のメニューの3つまでにする。一覧の幅が `list`（380px）のときに見出しへ6字ほどの幅を残すため、一括の既読のボタンは「すべて既読」と短く書き、読み直しのボタンはアイコンだけにする。どちらも、読み上げ名と `title` 属性には操作の名前（「すべて既読にする」「読み直す」）を付ける。横に並ぶボタンのせいで見出しに6字ほどの幅も残らないときだけ、ボタンを次の行へ送る。
- その一覧だけの操作（購読フィードの追加、購読フィードの設定、一覧のまとめ、検索の絞り込みなど）は、見出しの下の行に並べる。操作のない一覧では、この行を出さない。
- 幅719px以下は1ペイン。左右の余白は16pxを下回らない。
- 指で操作する端末では、ボタン、入力欄、単独のリンクの高さを `touch`（44px）以上にする。
- Androidアプリでは、押せる部品の高さと幅を `touch-android`（48dp）以上にする。Androidの目安に合わせた値である。
- Androidアプリは1ペインだけで、縦向きに固定する。項目の一覧は、左から出る引き出しに置く。左右の余白は `lg`（16dp）とする。
- 間隔は `spacing` の `xs` から `2xl` までの6段だけを使う。行の中は `xs` と `sm`、行の上下は `md`、区画の間は `xl`、本文のまわりは `2xl`。
- 一覧の行は、見出し、要約1行、補足1行の3段にそろえる。補足は左から、カテゴリ、時刻、出典の件数、印の順に並べ、語のまとまりの印を最後に置く。
- 配信記事の行も同じ3段にする。補足は、購読フィードの名前、時刻の順に並べる。重要度の印と出典の件数は持たないので出さない。
- Webの一覧の形式は「標準」「タイトルのみ」「展開」の3つで、左のペインの項目ごとに選ぶ。上の3段の行は「標準」の形である。
- 「タイトルのみ」の行は1段にする。左に見出しを置き、幅が足りなければ見出しの末尾を省略する。右には、「更新」と「未確認」の印、スター、購読フィードかカテゴリの名前、時刻を `label-sm` で並べ、省略しない。名前だけは長ければ末尾を省略する。
- 1つの購読フィードの一覧と、1つのカテゴリの「AI生成」の一覧では、行に購読フィードとカテゴリの名前を出さない。どの行も一覧の見出しと同じ名前になり、そのぶん見出しの幅を削るだけだからである。「標準」と「タイトルのみ」のどちらでも同じにする。行の上下は `sm` にする。重要度の印は「標準」と同じく、行の左の線と、見出しに重ねる線で示す。右に新しい印を作らないのは、左端が重要度の印の場所だからである。要約、出典の件数、語のまとまりの印は出さない。
- 「展開」では本文のペインを閉じ、一覧のペインを広げる。記事ごとに本文のペインと同じ並びを出し、記事どうしは罫線で区切る。表示範囲にまだ入っていない記事は、補足、見出し、要約だけを出し、高さを画面の半分ほど取っておく。下の記事がまとめて表示範囲へ入るのを防ぐためである。見出しは押せるボタンにし、見た目は見出しのままにする。キーが働く記事（表示範囲の上端にある記事）は、選択中の行と同じく右端に `primary` の3pxの線を引く。地は `selected` にしない。本文の読みやすさを保つためである。
- 項目の一覧は2段までの木にする。カテゴリの下に「AI生成」と購読フィードを置く。3段目は作らない。
- Webでは、カテゴリの下の項目のアイコンの枠を、カテゴリの名前の左端から `nav-indent`（16px）だけ手前に置く。枠は折りたたむ印の列に掛かり、項目の名前はカテゴリの名前のすぐ内側から始まる。ペインの幅を名前に使うためである。「AI生成」にも空の枠を置き、配下の名前の左端をそろえる。Androidアプリでは、カテゴリの下の項目を `nav-indent` だけ字下げする。
- 項目の名前が幅に収まらないときは、末尾を省略して1行に収める。未読数は省略せず、右端に残す。

## Elevation & Depth

影は使わない。重なりは、地（`background`）と紙面（`surface`）の色の差と、罫線で示す。
ダイアログだけは、背後を暗くして前に出す。Androidアプリの引き出しも同じ扱いにする。

## Shapes

角の丸みは小さくそろえる。印は `sm`、ボタンと入力欄は `md`、ダイアログは `lg`。
一覧の行と本文は角を持たない。記事ごとの枠で囲まず、罫線で区切る。

## Components

- `button-primary` は、画面ごとに1つまで置く。保存や追加のように、その画面の主な操作に使う。
- `button-secondary` は、枠（`outline-strong`）つきの白いボタン。それ以外の操作に使う。押されている状態は、地を `selected`、枠を `primary` にする。
- `button-small` は、`button-secondary` を `label-sm` の文字で小さくしたボタン。余白は左右を `sm` にし、上下は付けない。補足の行の高さをほとんど変えずに置くためである。本文の上部の補足の行の末尾に、スターと既読の切り替えを置くためだけに使う。押されている状態は `button-secondary` と同じく、地を `selected`、枠を `primary` にする。指で操作する端末では、ほかのボタンと同じく高さを `touch`（44px）以上にする。
- `list-row` は記事の一覧の1行。選択中は `list-row-selected`、既読は `list-row-read` にする。重要度4は行の左に `mark` の短い線、5は見出しに `headline-mark` を重ねる。選択中の行は、地を `selected` にし、右端に `primary` の3pxの線を引く。未読の行は、見出しの前に読み上げ用の `未読。` を置く。重要度の読み上げより前に置き、既読の行には置かない。未読と既読を、太さと色だけで伝えないためである。イベントの一覧と注釈の一覧の行も、選択中の示し方は同じにする。イベントの一覧の未読の行にも `未読。` を置く。
- `article-body` は本文。読み手への影響は、左に `mark` の線を引いた区画として本文の前に置く。
- 配信記事の要約は、元のページを開く操作と内容の間に、左に `outline-strong` の線を引いた区画として置く。見出しは「AIによる要約」で、`label-sm` の大きさと `on-surface-muted` の色にする。要約の文は `body-md` にする。配信元が書いた内容とLLMが書いた文は、見た目で見分けられなければならないからである。線に `mark` を使わないのは、`mark` が重要度の印だからである。枠で囲まないのは、本文が角と枠を持たないからである。
- 要約が配信された内容だけをもとにしているときは、そのことを区画の最後に `label-sm` の大きさと `on-surface-muted` の色で書く。要約を作っている途中は、同じ位置に同じ大きさと色の1行だけを出す。
- 訳のある配信記事の本文は、まとまりごとに、訳を先に、原文をそのすぐ下に置く。訳は本文と同じ `body-lg` と `on-surface` にする。原文は `body-md` の大きさと `on-surface-muted` の色にする。読むのは訳で、原文は確かめるときに見るものだからである。訳と原文の間隔は `xs`、まとまりどうしの間隔は本文の段落と同じにする。対であることを、間隔の差だけで示す。線と枠は足さない。
- 訳のないまとまり（コード、画像、翻訳していない残り）と、訳が原文と同じ文字列のまとまりは、本文の大きさと色で1度だけ出す。翻訳していない残りの前には、そのことを `label-sm` の大きさと `on-surface-muted` の色の1行で書く。
- 訳のある配信記事の見出しは訳したタイトルにし、そのすぐ下（間隔 `xs`）に原文のタイトルを `body-md` の大きさと `on-surface-muted` の色で置く。原文のタイトルを見出しと同じ太さにしないのは、見出しが2つあるように見えるからである。原文のタイトルと原文のまとまりには、原文の言語を属性として付ける。見出しの原文は、見出しにせず太字の1行にする。読み上げで見出しをたどるときに、同じ見出しが2度出ないようにするためである。
- 翻訳している途中は、内容の前に `label-sm` の大きさと `on-surface-muted` の色の1行を出す。翻訳できなかったときは、同じ位置に `body-md` の1行と、やり直すボタンを出す。どちらのときも、内容は原文のまま表示する。
- 本文の中の画像は、配信記事にだけ出す。幅は本文の列までとし、縦横の比を保つ。角は `md`、上下の間隔は `lg` にする。枠と影は付けない。
- 読み込めない画像の位置には、説明の文を `label-sm` の大きさと `on-surface-muted` の色で出す。説明の文がなければ何も出さない。
- 配信記事の本文では、元のページを開く操作を見出しのすぐ下に置く。内容が抜粋だけの配信元が多く、続きは元のページで読むからである。
- `nav` は項目の一覧。選択中の項目は地を `selected` にし、太さを600にする。未読数は右端に置く。カテゴリの行の左には、下の項目を折りたたむ印を置く。項目の数は、読み上げ用の `、未読N件` を名前の後ろに置いて読ませる。「スター」の項目では `、スターN件` にする。見える数字は読み上げから外す。「実行履歴」の `、注意N件` と同じ形である。名前と数字がつながって読まれ、何の数か分からなくならないようにするためである。
- 待っていることを示す文（`読み込み中…`、`試しています…`、`案を出しています…`）は、`role="status"` の中に置いて読み上げさせる。操作の結果の短い1文も同じにする。設定ファイルとOPMLの読み込みの結果と、試しと書き直しの案が終わったときの1文である。試しと書き直しの案では、`role="status"` の枠を待つ前から空のまま置き、中の文だけを入れ替える。後から現れた枠は読み上げられないことがあるからである。空の枠は `sr-only` にして余白を増やさない。候補や案の一覧は枠の外に置き、読み上げを長くしない。`role="alert"` で読み上げるエラーの枠は、2度読まれないよう、この枠に入れない。
- 項目の一覧の見出しの行には、その見出しの下の項目すべてに働く操作を、1つだけ右端に置ける。「カテゴリ」の見出しの行には、すべての購読フィードをいま取得するボタンを置く。ボタンは `label-sm` の大きさで、地を `surface`、枠を `outline-strong`、角を `sm` にし、見出しの行の高さを変えない。文字は短い言葉にして、何に働くかは読み上げ名で補う。働いている間は、文字をその途中であることを表す言葉に変えて押せなくし、色だけで示さない。指で操作する端末では、ほかのボタンと同じく高さを `touch` 以上にする。
- 取得に問題のある購読フィードの行には、名前と未読数の間に、文字と同じ高さのアイコンを置く。取得の失敗は `error` の色の、感嘆符を入れた三角にする。更新の停止は `warning` の色の時計、一時停止は `on-surface-muted` の色の2本の縦線にする。色だけでなく形で見分けられるようにするためである。アイコンには、設定の画面の印と同じ言葉を、読み上げ名と `title` 属性として付ける。折りたたんだカテゴリの行には、下の購読フィードの中でいちばん強い状態のアイコンを出す。開いているときは出さない。同じ印が2度並ばないようにするためである。
- ペインの境目は、罫線の上に重ねた幅 `sm` の見えない帯で、ドラッグと矢印キーを受ける。マウスを載せたときとフォーカスのあるときだけ、`primary` の2pxの線を出す。普段は罫線だけが見える。矢印キーの1回の刻みは `lg`（16px）。
- 項目の一覧のカテゴリと購読フィードは、ドラッグで並べ替えられる。離したときに入る位置は、`primary` の2pxの横線で示す。ペインの境目と同じ線である。動かしている行は、文字を `on-surface-muted` にする。
- ドラッグ中は、動かしている項目の名前を、`primary` の2pxの枠で囲んだ `surface` の四角にして、ポインターのそばに出す。何かを掴んでいることが、動かし始めてすぐ分かるようにするためである。
- ドラッグ中の購読フィードが上にあるカテゴリは、配下の項目ごと3pxの枠で囲む。フォーカスの枠（2px）より太くして、置く先の候補であることを示す。
- 枠の色は、まだ置けない間は `outline-strong` とし、置けるようになったら `primary` へ変える。別のカテゴリが置けるようになった瞬間は、枠を2回点滅させる。動きを減らす設定の端末では点滅させず、色の変化だけで示す。
- 項目のメニューは、`surface` の地に `outline-strong` の枠で、角は `md` にする。影は付けない。選んでいる行は地を `selected` にし、選べない行は文字を `on-surface-muted` にする。購読フィードの「登録を解除」は、罫線で区切って最後に置く。
- `toast` は知らせ。画面の下の中央に1つずつ出す。地は `surface`、枠は `outline-strong` の1px、角は `md` にする。影と背後の暗転は付けない。知らせは白い一覧と本文の上に出るので、`outline`（白との差は約1.4対1）の枠では境目が見えない。部品の境目なので、`outline-strong` で地との差を3対1以上にする。「取り消す」などの操作は、枠のない `primary` の文字に下線を引いたボタンにし、`z` キーでも実行できるようにする。
- Webでは、一覧の並び順、形式、表示する記事の切り替え（「既読も表示」「重要度4以上だけ」）を、一覧の上部の「表示」のボタンから開く1つのメニューにまとめる。メニューは「並び順」「形式」「表示する記事」のまとまりに分け、まとまりの名前を `label-sm` の大きさと `on-surface-muted` の色で書く。ボタンの右端にそろえて開き、見た目は項目のメニューと同じにする。いまの並び順と形式、有効な切り替えの先頭に「✓」を付ける。選んでいる値を、色だけで示さないためである。ボタンの `title` 属性には、いまの並び順と形式、有効な切り替えを並べる。
- 「重要度4以上だけ」が有効な間は、見出しの下に、絞り込んでいることと、解除する操作を `label-sm` の1行で出す。切り替えがメニューの中にあり、絞り込んだままであることが見出しから分からないからである。
- アプリの並び順のメニューは、一覧の上部の切り替えの並びに置くボタンから開く。ボタンの文字は「並び順：新しい順」のように、いまの並び順を示す。検索の絞り込みと同じく画面の下から出る区画に、並び順をボタンとして並べ、いまの並び順の先頭に「✓」を付ける。
- 「未読」の一覧の先頭のダイジェストは、行と同じ幅の区画で、地を `background` にし、下に `outline` の1pxの線を引いて行と分ける。行と一緒にスクロールする。見出しは「2026年3月1日 07:00 のダイジェスト」のように作った時刻を `label-md` で書き、左に折りたたみの印「▾」を置く。印は、折りたたんだときに左へ90度回す。左のペインのカテゴリの折りたたみと同じ印である。見出しの全体を押せるボタンにし、開いているかどうかを読み上げに伝える。開いた形では、エグゼクティブサマリーを `body-md`、カテゴリの名前を `label-md` で書く。ダイジェストの画面より1段小さくするのは、一覧と同じ幅に収めるためである。その下に「この期間の未読を既読にする」のボタンと、ダイジェストの画面へのリンクを並べる。
- 左のペインの「ダイジェスト」の「新着」の印は、項目の右端に `label-sm` の文字と `primary` の色で「新着」と書く。色だけで示さないために、文字にする。読み上げでは、項目の名前と印の間を区切る。
- Webでは、配信記事の本文と添付の画像を押すと、画像を画面いっぱいに表示する。画像はリンクの中にないものに限る。拡大した表示は、`background` の地の上に、上端の1行（画像の説明と「閉じる」のボタン）と、残りの領域の中央に収めた画像だけを置く。画像は元の大きさを超えて引き伸ばさない。本文の中の画像には枠や印を足さず、カーソルの形とフォーカスの枠だけで、押せることを示す。Escape、「閉じる」、画面のどこかを押すことで閉じる。
- 期間を選んで既読にするメニューは、「すべて既読」のボタン（読み上げ名は「すべて既読にする」）の右に接して置く、「▾」だけの細いボタンから開く。2つのボタンは間を空けずにつなげ、接する側の角を丸めずに、1つの操作に見せる。ボタンの読み上げの名前は「期間を選んで既読にする」にする。メニューには「1日より古い記事」「3日より古い記事」「1週間より古い記事」を並べ、ボタンの右端にそろえて開く。見た目は項目のメニューと同じにし、キー操作は並び順のメニューと同じにする。`Shift+A` は、これまでどおり「すべて既読にする」に当てる。Webだけに置き、アプリには置かない。
- 一覧で記事を選んでいる間は、同じメニューの末尾に、区切りの線をはさんで「選んだ記事より上の記事」を足す。記事を選んでいないときは、この項目も線も出さない。キーは `Shift+M` を当てる。
- `search-match` は、検索の結果の一覧の見出しと抜粋、結果から開いた記事の見出しと本文で、一致した語に重ねる。地の色に加えて、`search-match-line` の2pxの下線を引く。重要度5の見出しの `headline-mark` と重なっても、色を見分けられない利用者にも線の形で分かるようにするためである。角は付けず、文字の太さと大きさは周りのまま変えない。
- `term-match-<色>` は、語の色付けで一致した箇所に重ねる。一覧の行の見出しと抜粋、本文の見出しと本文、訳と原文、要約の区画が対象である。地を `term-<色>-fill` で塗り、`term-<色>` の2pxの下線を、文字から0.3emほど離して引く。リンクの下線より太く、遠くに引いて、リンクの文字と重なっても見分けられるようにする。色を見分けられない利用者にも、線の形で一致した箇所が分かる。角は付けず、文字の太さと大きさは周りのまま変えない。検索で一致した語と重なったところは、`search-match` を内側に重ねる。
- `annotation-mark` は、利用者が本文に付けたハイライトである。地を `annotation-fill` で塗り、線は引かない。語の色付けと検索の強調は下線を引くので、線の有無で形の上でも見分けられる。重なったところでは、ハイライトを外側に、語の色付けと検索の強調を内側に重ねる。角は付けず、文字の太さと大きさは周りのまま変えない。メモのあるハイライトは、最後の文字のあとに、`annotation` の色でメモの印のアイコンを置く。メモがあることを、色だけでなく形で示すためである。重要度の印（`headline-mark`）は見出しにしか出ないので、本文の中では重ならない。
- 本文の上部の記事全体へのメモは、本文の上に、見出し「メモ」を `label-sm` の大きさと `on-surface-muted` の色で書き、メモの文を `body-md` にした区画として置く。左に `annotation` の2pxの線を引く。利用者の書いた文であることを、配信元とLLMの文から見分けるためである。
- 本文に見つからないハイライトは、本文の末尾（出典の前）に、見出し「元の本文にあった箇所」の区画として並べる。ハイライトした文字列は引用の形（左に `outline-strong` の線）で、メモはその下に `body-md` で出す。本文の中の箇所と見分けるため、ハイライトの地の色は付けない。
- 文字を選んだときのメニューは、選んだ範囲の下に、項目のメニューと同じ見た目（`surface` の地、`outline-strong` の枠、角は `md`）で、ボタンを横に並べる。
- 注釈の一覧の1行は、記事のタイトル、ハイライトした文字列、メモ、付けた時刻の順に並べる。ハイライトした文字列は2行までで、左に `annotation` の2pxの線を引く。メモは2行までの `body-md`、時刻は `label-sm` の大きさと `on-surface-muted` の色にする。記事全体へのメモの行は、ハイライトした文字列の位置に「記事へのメモ」を `label-sm` で出す。
- `term-badge` は、一覧の行の補足の最後に並べる、一致した語のまとまりの印である。まとまりの名前を `label-sm` の文字で書き、地を `term-<色>-fill`、左に `term-<色>` の2pxの線を引き、角は `sm` にする。図の `term-badge` は `green` の例である。名前は文字として読み上げる。幅が足りないときは、名前の末尾を省略する。
- 記事に出てくる名前（抜き出した名前）は、本文の末尾（出典の前）に区画として置く。区画の上には `outline` の罫線を引き、罫線の下を `lg` 空ける。名前は種類ごとに分け、「人」「組織」「製品」「地名」の順に並べる。種類の見出しは `mention-heading`（`label-sm` の大きさと `on-surface-muted` の色）にする。名前のない種類は見出しも出さない。
- `mention-link` は、抜き出した名前の1つで、その名前の記事の一覧へのリンクである。名前を `body-md` の文字と `primary` の色で書き、`outline-strong` の1pxの枠で四方を囲み、角は `lg` にする。内側の余白は上下を `xs`、左右を `sm` にする。地は塗らない。名前どうしは横に並べ、間隔は `xs` にし、幅が足りなければ折り返す。語の色付けの `term-badge` と形で見分けられるようにするため、色付けの地の色と左の線は使わない。`term-badge` は左の線と色の地を持つ小さな印で、`mention-link` は地のない枠で囲んだ押せる部品である。リンクなので、マウスを載せたときに下線を引く。指で操作する端末とAndroidアプリでは、高さを `touch` と `touch-android` 以上にする。
- 配信記事の添付は、本文の下、抜き出した名前の前に区画として置く。区画の上には `outline` の罫線を引き、罫線の下を `lg` 空ける。見出しは「添付」で、`label-sm` の大きさと `on-surface-muted` の色にする。添付どうしの間隔は `md` にする。
- 画像の添付は、本文の中の画像と同じ見た目（本文の列の幅まで、縦横の比を保ち、角は `md`）にする。上下の間隔は付けず、区画の間隔に任せる。動画のサムネイルは、画像全体を記事のページへのリンクにする。
- 音声、動画、その他の添付は、名前を `body-md` の文字と `primary` の色の下線つきのリンクにし、その右に種類と大きさを `on-surface-muted` の色で書く。再生の部品と埋め込みの枠は置かない。アプリでは、行の高さを `touch-android` 以上にする。
- 名前の記事の一覧の上部には、名前を見出しとして出す。一括の既読、既読を含める切り替え、重要度4以上の切り替え、並び順のメニューは出さない。
- 検索の結果の1行は、要約1行の代わりに、一致した箇所の抜粋を2行まで出す。抜粋は一致した語の前に40字ほどを含むので、1行では語が幅から外れることがあるからである。抜粋がないときは、いつもの要約を1行で出す。
- `star-mark` は、スターの付いた記事の印である。一覧の行の補足と、本文の上部の補足に、文字の「スター」の代わりに星のアイコンを置く。大きさは周りの文字と同じ1emで、`star` で塗り、`star-line` で輪郭を引く。読み上げでは「スター」と読む。
- `badge-warning` は「未確認」の印。「更新」の印は同じ形で、文字を `on-surface-muted` にする。スター付きの記事に未読の続報があることを示す「続報あり」の印も、「更新」の印と同じ見た目にし、スターの印の右に置く。
- 本文の下の「この話題のその後の記事」は、「この話題の前の記事」と同じ組み方にし、その直前に置く。どちらも新しい順に並ぶので、話題を新しい方から読み下ろせる。
- `banner-error` は失敗の表示。何ができなかったかと、次にできる操作を1つ並べる。操作のボタンは1つに限る。原因を直す画面が別にあるときは、その画面へのリンクを文の中に置いてよい。
- 購読フィードの一覧の上部には、取得の状態を1行で出す。取得の失敗は `banner-error` の形で、理由と「いま取得」のボタンと設定の画面への文中のリンクを並べる。更新の停止と一時停止は `banner-warning` の形にする。一時停止の行には「いま取得」を置かず、設定の画面へのリンクだけを置く。状態が重なったときは、失敗、更新の停止、一時停止の順に、強い1つだけを出す。
- 設定の画面の日ごとの利用量の表では、金額の右の列に横棒を描く。期間でいちばん多い日の棒を列の幅いっぱいにし、ほかの日はその割合の長さにする。棒は高さ `sm`、角は `sm`、色は `outline-strong` にする。`primary` を使わないのは、押せる部品と見分けるためである。棒は読み上げから外し、数は文字で残す。図を描く部品は使わない。
- 読み取り専用の入力欄は、枠を `outline`、文字を `on-surface-muted` にする。応答を待つ間だけ止めている欄を、編集できる欄と見分けるためである。無効でなく読み取り専用とするのは、フォーカスと読み上げを残すためである。
- フォーカスのある部品は、`primary` の2pxの枠を2px外側に出す。
- 接続用のQRコードは、どの配色でも白地に黒で描く。端末のカメラで読むためである。色の値を直接書く、唯一の例外とする。

## Do's and Don'ts

- `mark` を重要度以外に使わない。目立つ色が増えると、重要な記事が見分けられなくなる。
- 重要度、未確認、状態を色だけで伝えない。言葉か形を必ず併せる。
- 一覧の行を枠や影で囲まない。
- 本文に明朝以外を混ぜない。本文の中の強調は太さで示す。
- 操作の名前は、押したあとに出る表示と同じ言葉にする。「保存する」のあとは「保存しました」。
- 色や大きさの値を画面のコードに直接書かない。必要な値は、先にこのファイルへ足す。
