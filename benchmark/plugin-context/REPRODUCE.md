# 再現手順

[結果とコードの読み方](README.md) · [検証計画](PLAN.md) · [梱包](packing/README.md) · [会話](finish/README.md)

外部モデルや有料サービスは使わない。日時は2027年1月1日。ローカルの #624 マージ時点を基準に固定した。元の作業ブランチや他の試作の履歴は変更しない。

## SDK なしで試す

ローカルのキットでは展開したフォルダー、実験ブランチでは `benchmark/plugin-context` で実行する。Node.js 24 と Python 3.12 を使用。Python の検査に `assert` を使うので `-O` は付けない。

```sh
node packing/try.ts
python3 -B packing/try.py 'Aを5本ずつ詰めると何箱？'
python3 -B check.py
shasum -a 256 -c plan.sha256 followup.sha256 purpose.sha256 challenge.sha256
```

`try.ts` は本物のフックをテスト用の値で呼ぶ。`try.py` はアプリの計算だけを実行する。`check.py` は両方の結果を3問・3画面で比較し、[用途の16件の表](packing/results/by-question.csv)を梱包の記録と照合する。両 SDK の動作を検証するには次節を使う。各ハッシュは固定した計画と入力の確認用。日付の証明やコードの署名を目的としない。

```sh
python3 -B packing/by_question.py
```

このコマンドで問題単位の CSV を標準出力に出す。`effectOfSwap` は画面設定を誤らせたときに変化しなかったか、意味の違いだけか、数まで違ったかを表示する。途中で想定外のデータに遭遇すれば停止する。

## 基準版だけを再実行する

実験ブランチ `experiment/plugin-app-context` のリポジトリ直下から実行。ビルドにはリポジトリの `CONTRIBUTING.md` の環境が必要。オフラインで再構築するには前もって依存関係がローカルキャッシュにあることが必要。SDK ビルド済みの場合、セットアップは省略できる。

```sh
export RUSTUP_TOOLCHAIN=1.100.1 npm_config_offline=true CARGO_NET_OFFLINE=true UV_OFFLINE=1
export CARGO_BUILD_JOBS=3 PYTHONDONTWRITEBYTECODE=1
unset NODE_PATH PYTHONPATH CARGO_TARGET_DIR VIRTUAL_ENV
npm run setup
uv pip install --python .venv/bin/python mypy==1.18.2
.venv/bin/python -B benchmark/plugin-context/check.py --sdk "$PWD"
npm test
```

`--sdk` ではビルド済みワークスペースの npm パッケージと環境内の Python パッケージを使う。mypy を別のディレクトリに入れた場合は `--mypy /path/to/mypy-target` を追加する。梱包880行、会話34行を両言語合計で検査し、数量33件と表示言語52件をそれぞれ各言語で検査する。SDK 内部ソースをインポートしない。

## 保存済みの試作 A〜D と配布物を比較する

試作を再ビルドする場合だけ、前回の `plugin-hooks-study` キットの `tools/build.py` と `changes/heads.txt` を再利用する。固定した Git オブジェクトが手元にない場合は、同キットの `prototypes.bundle` から一時領域に `git clone --mirror` したリポジトリを使える。ソースと依存の複製を避けるため、この追試には旧キットを含めていない。

| 構成 | 固定したコミット |
| --- | --- |
| 基準版 `main` | `e19692ccd7017ecf9697fdac9285bf39a20d85db` |
| A | `88eb4837d2450727419d769587b876339227fea5` |
| B | `2e167e65f623ae885c34dbaae492d3509f290983` |
| C | `4a12c1d4da27478bd30eb9d1e4be3ec8c64203cd` |
| D | `901637035cc00072e5daf32f350e1c835ab98735` |
| 旧比較で同梱する公式2種 | `c25b948bda8525c9f3c1ae7aca0190a71867c439` |

macOS 27.2.1 arm64、Node 24.17.0、npm 11.13.0、TypeScript 5.9.3、Python 3.12.16、uv 0.14.0、mypy 1.18.2、Rust と Cargo 1.100.1、wasm-bindgen 0.2.105。ビルド済み SDK は両言語とも版番号0.8.2と表示されるためコミットで識別する。公開レジストリの同名バージョンとは比較していない。

各ソースをローカル Git から一時領域へ展開し、TypeScript の tarball と Python の wheel を `apps/<arm>` の外部アプリに導入した。公式2種は過去のビルド手順に含まれているが、この実験のエージェントには登録しない。

事前に `STUDY` を以前のキットの絶対パス、`REPO` を上記コミットが入ったローカルの Git リポジトリの絶対パスとする。前節と同じオフライン設定を使い、以下をこの文書のディレクトリで実行する。一時領域には約4 GB以上の空きが必要。

```sh
test -n "$STUDY" && test -n "$REPO" || exit 1
py=$(uv python find --system --offline --no-cache 3.12)
"$py" -B - "$STUDY" "$REPO" <<'PY'
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory

study, repo = (Path(p).resolve(strict=True) for p in sys.argv[1:])
with TemporaryDirectory(prefix="app-context-") as tmp:
    root = Path(tmp).resolve()
    run([sys.executable, "-B", study / "tools/build.py", "--root", root, "--repo", repo,
         "--skip-test", "official", "main", "a", "b", "c", "d"], check=True)
    run([sys.executable, "-B", "check.py", "--root", root, "--all"], check=True)
PY
```

`--skip-test` は各試作の既存 SDK テスト全体の再ビルドを省略する。今回、基準版に追試を加えたコピーで `npm test` を実行し、5構成ではこの追試を実行した。A〜D の全回帰テストを今回やり直したという意味ではない。

- [梱包](packing/replay.py)は全5構成で440条件ずつ両言語。実測値4,400行・集計240行を再生成し、[入力と比較](packing/README.md)した。照会と注記の位置・内容・判定・呼び出し・保存件数の差異は0件。バイト数は構成別の記録と比較する。
- [会話の完了](finish/replay.py)は全5構成で計242行。試作にだけある `answer` は基準版の機能として扱わない。再生時は `finish` のスクリプトと `packing` の共通ファイルを同じ一時ディレクトリに配置する。
- [数量の扱い](inputs/verify.py)と[表示言語](preferences/reproduce.py)は基準版の両言語でのみ実行。各自が選択する設定やモックモデルはすべてローカルの合成データ。

## ブラウザで確認する

ローカルキットでは `index.html` を直接開ける。Git ブランチでは生成物を重複して管理しないため、セットアップ済みのリポジトリでこの文書のディレクトリから次のように作る。

```sh
python3 -B web/render.py --sdk ../..
python3 -B serve.py --port 8633
```

[ローカルの比較画面](http://127.0.0.1:8633/)を開く。サーバーはループバックだけで待ち受け、HTML 以外は配信しない。停止は Ctrl+C。`web/render.py` はリポジトリにある esbuild で TypeScript のフックを組み込み、実測表と両言語のソースを1ファイルにまとめる。

Playwright と Chromium がすでにある場合、`node web/check.cjs` でファイルを、`node web/check.cjs http://127.0.0.1:8633/` でサーバーを検査できる。必要なら環境変数 `PLAYWRIGHT` にモジュールのパス、`CHROMIUM` にブラウザの実行ファイルを指定する。画面幅1360pxと390pxで実装例の切り替え、個々の入力条件、反例、横幅、外部リクエストがないことを検査した。
