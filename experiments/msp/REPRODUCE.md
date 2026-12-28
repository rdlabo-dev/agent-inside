# 実験を再現する

## オフラインですぐに試す

配布用フォルダの `dist/try.html` をローカルで開きます。Chromeでウィンドウ幅1280、390、320 pxを確認しました。ページ内で実行する解析器と、開発時だけ使うトークン計測辞書をまとめてあります。入力は送信も保存もしません。

Node 24.24.0で配布用フォルダから実行します。新たなモデル呼び出しや認証操作はありません。

```sh
node replay.mjs
node --input-type=module <<'JS'
import { property, equation } from './dist/kit.mjs'
import { createParser } from './msp.mjs'
import { readFileSync } from 'node:fs'

console.log(property('length', 'Total length of the product in centimeters.'))
console.log(equation('長さ120cmのひもを1本', 'mm'))
const parse = createParser(readFileSync('dist/msp.wasm'))
console.log(parse('17匹のカエル'))
console.log(parse.compareDecimal('120', 'mm', '120cm以上'))
JS
```

最後の判定は `{"operator":"ge","threshold":"1200","matches":false}`。数値を文字列にしたまま十進の桁を移して比較します。条件は別に渡しています。グラフ版に質問からの換算式の抽出は含まれません。そちらは `dist/equation.wasm` の `parse.equation(question, unit)` で試せます。

### 戻り値や説明を変更して入力だけを比べる

```sh
node dist/measure.mjs dist/inputs.json - - dist/fields.wasm > offline.json
node dist/measure.mjs dist/equation-inputs.json - - dist/equation.wasm > conversion.json
```

元ファイルをコピーしてから、`visible` の項目説明と `base.input` 内の合成データを編集できます。その場合、対象行の `hashes` は元の入力を固定する検査値なので新しい試験のコピーから除きます。③の `full` と①の `words` はそれぞれ独立に記録した対照条件です。新しい項目に適さなければその入力のコピーから除きます。正解や出力は推定しません。`raw[].line` が追加行、`added` が追加なしからの入力差、`delta` が原文からの差です。

実測付きの再計算は `replay.mjs` にある2つの組み合わせを使います。`dist/measure.mjs` の第2引数は記録した応答、第3引数は手作業対照だけで使う役割表です。実測がなければ `measured` は `null`。部分的な記録は `partial` に残します。別の入力の応答を流用したり、同一の試行を二重登録したりすると検査が失敗します。

## 測定条件

- 基準は Agent Inside `f20f4187`。5件の台帳照会を含め、各ケースで決めた順に読取専用の合成ツールを実行しました。実SDKに最終ターンを作らせ、プロバイダーのシリアライズ結果を保存。旧44問については4条件、計176通りの入力が元の実験と一致しています。初回の112問中、比較用の既存56問はオフラインのみです。
- 最後のリクエストだけを `gpt-6-luna`、`reasoning.effort=none`、`store=false`、ツールなしで送信。試験内で質問、照会順、結果の生JSON、回答条件は共通です。新しい文字数制限や回答の後処理はなく、質問直前の追加行だけを変えました。送信前に各候補のその行を取り除き、残りすべてが共通入力と一致することを検査しました。
- 各質問を2回、方式順は2回目に反転。3並列で送信間隔は1.8秒以上。異なる質問や反復をまたいだ応答の使い回しはありません。条件を固定するハッシュは [初回](golf/PLAN.md) と [追加試験](test/fields/EQUATION.md) にあります。
- 初回56問で388応答、追試31問で354応答。全件完了、キャッシュ報告0。実際の消費量は重複を除いた全体で入力383,350、出力10,183です。各条件の表は共有観測を含むため、行を足すと二重計上になります。処理時間は送信開始から応答本文の取得までの経過時間で、送信順を待つ時間は含めません。
- 回答を採点するモデルは使いません。選択式はNFKC、英字の小文字化、空白の除去後に、IDの順番を含む完全一致。自由文は事前の共起と事後の整合チェックを別記。価格の事後指標を正答率として使わないでください。独立した第三者による採点はしていません。
- 入力差分は開発時のみ `js-tiktoken@1.0.21` の `o200k_base` で、質問と追加行を連結した状態で計算。初回276組、追試292組でプロバイダーの入力差分と一致しました。これは同じ条件での差分の検証です。モデル固有のラッパーを含む絶対数、出力、時間は記録から読みます。
- 実測時は既存のローカルセッションを利用。実行中の更新は既存の認証処理が担います。期限の60秒前と発行元の更新許可時刻の遅い方を過ぎた最初の利用時に更新し、並列利用時も処理を共有します。無通信の間にモデルを呼び続ける処理はありません。更新権限が失効した場合は再ログインが必要です。配布物には認証情報、常駐処理、送信プログラムを含めていません。新しい回答の再生成と保存記録の再集計は別の作業です。

## 再ビルド

同梱の `dist` は測定結果のスナップショットです。以下は作業コピーで実行します。配布物のルートは実験ブランチの `experiments/msp` に対応します。ソースブランチには生成物がないため、実測の再集計には配布物の `dist` をそのまま使用してください。ビルド依存やコーパスを取得するステップだけは通信を伴います。

```sh
export RUSTUP_TOOLCHAIN=1.100.1
rustup target add wasm32-unknown-unknown
npm ci --prefix meter --ignore-scripts
./build.sh
cargo build --release --offline
cargo clippy --all-features --all-targets --offline -- -D warnings
node test/check.mjs
node test/score.mjs
node test/fields/check.mjs
node test/fields/visibility.mjs
node test/fields/compare.mjs
node test/perf.mjs
```

汎用版に外部crateはありません。Rust 1.100.1、`opt-level=z`、LTO、コード生成単位1、シンボル除去を使用。非圧縮100,000 BとWasmのインポート0件をビルド時に検査します。結合テストが主な検証です。`cargo test` 単体にはテストがありません。`test/digits.py` はPython 3.15のUnicode 17.0.0から十進数字の開始点を再生成します。生成後に `cargo fmt` を実行します。

### 15言語の部分解析とサイズ試験

```sh
python3 test/fetch_ud.py
python3 test/fetch_ud.py --blind
node test/ud.mjs
node test/blind.mjs
npm install --prefix dist/tools --save-exact --ignore-scripts binaryen@132.0.0
sh golf/run.sh
shasum -a 256 -c golf/candidates.sha256
shasum -a 256 -c golf/extra.sha256
curl -fLsS --proto '=https' --max-time 90 -o dist/flores200_dataset.tar.gz https://dl.fbaipublicfiles.com/nllb/flores200_dataset.tar.gz
python3 golf/flores.py
node golf/evaluate.mjs
node golf/evaluate.mjs --extra
node golf/audit.mjs
node golf/perf.mjs
```

- UD取得には `gh` を使い、各READMEのライセンス表示と配布ファイルのダイジェストを照合。FLORESも元のアーカイブを照合してから評価に使う15言語だけを読み込みます。ツールチェーンが変わりバイナリが一致しない場合、既存の固定値は維持して別条件としてください。
- ウォームアップ300回、各2,000回、256 Unicodeスカラー、7負荷。初回呼び出しは別集計。Apple M2 Pro、macOS arm64、Node 24.24.0 で取得。汎用版はUTF-8の受け渡し、結果コピーとJSON復元を含みます。JSの正規表現やWasmの実行環境も、事前計測専用のトークナイザーも解析器のバイト数には含めません。
- 小型Wasmは `rustc` のリンク結果と Binaryen `-Oz` 処理後の両方を記録。たとえば inline は1,205 Bから970 B。各候補で2,208件の入力を追加検査しました。汎用版の `-Oz` 結果は65,655 Bです。Wasmのバイト数はヒープやスタックを含む実行時メモリと異なります。
- 1文字だけの比較記号、数字、未知文字を含む入力で原文スパンの整合性と決定性を確認。汎用グラフは16,384 UTF-8 Bを超える入力を切り捨てず拒否します。判定対象の説明や条件が上限を超えた場合は保留します。

### 合成データとSDKの検証

配布物の記録を使って、送信するはずの入力と集計を再構築します。`dist` にある記録から新たに通信を行う経路はありません。

```sh
node test/fields/plan.mjs
MSP_WASM=dist/equation.wasm node test/fields/plan.mjs --equation
node test/fields/kit.mjs
node test/fields/cost.mjs
node test/fields/equation.mjs
node meter/verify.mjs
node meter/verify.mjs --equation
node test/report.mjs > local-results.md
node demo/build.mjs
node replay.mjs
```

以下のみ、Agent Insideリポジトリで `npm run setup` を完了した作業コピーの `experiments/msp` と、Python 3.12、wasm-bindgen 0.2.105を使います。試作を動かすたびにSDKの設定を変更する必要はありません。

```sh
node test/app.mjs
node test/compression.mjs
node test/fields/freeze.mjs --equation
node test/fields/kit-sdk.mjs
../../.venv/bin/python test/fields/link.py
node test/fields/bindings.mjs > dist/js.json
../../.venv/bin/python test/fields/bindings.py
```

- `link.py` は `dist/link` 内にだけランタイムのコピーを作ります。元のSDKと対照ビルドがバイト単位で一致することを確認してから実験用の関数を追加します。既存の方針ロジックは変更せず、JS経由のWasmとPyO3で同じ結果になることを検査します。
- `test/fields/freeze.mjs` の通常モードは元のローカル実験ディレクトリを引数に取ります。この入力は `dist/inputs.json` に固定済みです。引数を省略すると新しい12問のみを `dist/fresh-inputs.json` に書き出します。元の実験環境のファイルや認証情報は独立再集計に必要ありません。
- 初回は送信方式を固定した後、自由回答に関する整合チェックを追加しました。追試は測定後に数字列の境界を修正し、旧版と同じ全354入力を再生成できることを検証しました。JSの3,774 B版は追試の終了後に作成。実SDKで31問とも「原文＋換算」の送信内容を再現しました。JS版のためにモデル試行数を増やしていません。
- `attach(request, visible, atLimit)` は試験用のプロバイダー入力に対する関数です。アプリの公開APIではありません。`visible` はホストが現在のターンで開示済みの読取ツールの定義だけから作るMapです。全ツール台帳や履歴を渡す使い方は検証対象外です。失敗した照会、以前のターン、未開示の説明文、スキーマ指定の回答や別のツールを呼べる場面を除外しました。既存の認可と安全確認はホストが担います。
- ブラウザー検証の再実行は `npm install --prefix dist/tools --save-exact --ignore-scripts playwright@1.64.1` のあと `node demo/check.mjs`。ローカルのChromeまたはインストール済みのChromiumが必要です。

## グラフの評価方法

[Abneyの有限状態カスケード](https://www.cambridge.org/core/journals/natural-language-engineering/article/abs/partial-parsing-via-finitestate-cascades/431C1780A3D3BED2E42D79B1D14C6861) と [FASTUS](https://arxiv.org/abs/cmp-lg/9705013) を参考に、原文から明示的な数値・境界・マーカーを取り、局所的な規則で関係を作りました。数値、数量の対象、単位、下限、上限、範囲を対象にし、未解決部分の意味は補いません。否定・条件は字面の手掛かりを識別しても、作用範囲を推定して実行判断に使いません。

`span` は元のUTF-8に対する半開区間です。正解とするのは、向きのある関係の種類と両端のバイト範囲がすべて一致したときだけです。過剰抽出、重複、見逃しを別々に数えます。全出力が空なら適合率は未定義です。JSの文字列添字で直接切り出さず、`TextEncoder` の出力を `slice(start, end)` してから復号します。[Unicodeの文字属性](https://www.unicode.org/reports/tr44/) と [テキスト境界](https://www.unicode.org/reports/tr29/) は単独で複合語の意味を与えないため、完全な形態素解析は行っていません。

| データ | 用途 | 結果と限界 |
| --- | --- | --- |
| 15言語の合成250文 | 汎用版の開発用 | 183正解、誤り0、見逃し35。重複を除くと196文で147正解、誤り0、見逃し35 |
| UDの別パーティション150文 | 汎用版確定後の暫定注釈 | 英日中各50文。58正解、誤り3、見逃し163。後のGolfの開発には使用 |
| UD 15言語13,249文 | 統語関係との対応 | 数字を含む3,159文、対象2,239関係、予測607件中468件一致。適合率77.1%・再現率20.9% |
| FLORES-200 devtest | Golf最初の評価 | 15,180文の動作検査。30組450文の460関係に暫定注釈 |
| FLORES-200 dev | Golf追加評価 | 14,955文の動作検査。別の30組450文の457関係に暫定注釈 |

UDの代理指標は [nummod](https://universaldependencies.org/u/dep/nummod.html) と [clf](https://universaldependencies.org/u/dep/clf.html) に限定しました。元の文を解析した後に照合し、正解側の品詞や単語境界は解析器に渡していません。FLORESは英語原文に十進数字を含む行をハッシュ順に抽出し、訳で数字が消えた場合も含めて15言語を評価。各候補と注釈は採点前に別々に固定しました。追加標本の970 B版だけは全出力も事後点検しました。暫定ラベルは単独の作業で、独立した母語話者による精査はありません。

`rules` は手書きです。`selected` と `preserved` は開発用343文で規則を統合・削減したデータ依存の候補で、実行時の学習はありません。後者には既知の10例も加えています。汎用版の語彙には数量の対象を確認するための小さな名詞リストが含まれます。両者を未学習の手書き版と区別しています。

## Agent Insideでのオフライン比較

既存の7シナリオ・9質問を、A 現状、B 数字、C アンカー、D グラフで各20回計測しました。すべて呼び出し13回、リクエスト37,248 Bで1件ずつ内容が一致。解析結果は内部の観察だけです。Dでグラフを全文追加したと仮定した場合は2,191 B増えます。ルーティングの確認では、同じ「3 rooms」という関係を持つ2問でも異なる層が必要でした。モデル省略や精度向上の根拠にはしていません。

圧縮前後で意味の消失を検出する別試験では、対照32件のうち誤った圧縮16件に対してグラフ全体の差が11件を検出し、妥当な圧縮16件にも10件の誤警告が出ました。関係の変更に絞ると誤警告は0件ですが9件を見逃しました。自動的に圧縮を拒否する用途には採用していません。τ-benchのタスクや公開スコアは今回の最適化と再採点に使っていません。

## 出典と配布範囲

- [FLORES-200](https://github.com/facebookresearch/flores/blob/main/flores200/README.md) はMeta AIと各貢献者による [NLLB](https://arxiv.org/abs/2207.04672) の評価データです。[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- [Universal Dependencies](https://universaldependencies.org/) r2.19 は各Treebankの貢献者に帰属します。使用したリポジトリとライセンスは [15言語分](test/ud-sources.tsv) と [追加3言語分](test/blind-sources.tsv) に記録しました。[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) または [4.0](https://creativecommons.org/licenses/by-sa/4.0/)。
- 元コーパスの文章は同梱していません。行番号、ダイジェスト、関係と位置を記録した追加注釈は元データに応じた上の条件で扱います。SDKと試作コード、デモ・計測器の依存物については [ライセンス](demo/NOTICE.txt) に記載しています。
