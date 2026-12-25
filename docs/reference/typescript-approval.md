# 承認 API リファレンス（TypeScript）

## プレビューのフィールド

プレビューから次のフィールドを返します。変更案はシリアライズ後に16 KiB 以内に収めます。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `revision` | 文字列 | はい | — | 重要な条件をすべて反映した非公開の版識別子。空白のみは不可。確定時に再確認します。 |
| `summary` | 文字列 | はい | — | 変更案の説明。空白のみは不可。 |
| `changes` | オブジェクト | はい | — | 影響を示す空でない公開フィールド。 |
| `warnings` | 文字列のリスト | いいえ | なし | 判断を求める前に各警告を表示します。 |

### 変更点を利用者に示す

[予約変更の例](../typescript/approval.md#変更内容をプレビューする) の関数 `quote()` に予約と変更後の人数を渡すと、予約を更新せずに変更内容を計算できます。`revision` は非公開にし、要約、変更点、警告を利用者に表示します。ここでの `total` はドル単位です。[プレビューの全フィールド](#プレビューのフィールド)を参照してください。

```json
{
  "revision": "[2,100,4,200]",
  "summary": "今夜の予約を変更しますか？",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### 保存時に承認済みの条件を確認する

関数 `updateBooking` のプロパティ `id` は `booking.update` で固定します。承認済みの書き込みでは、コールバック `execute` にプロパティ `actionId` と `revision` が渡されます。どちらも必要なこの例では、即時実行を許可しません。

| 条件の変化に気づいた時点 | SDK が返すステータス |
| --- | --- |
| 承認時にプレビューを再計算し、金額が変わっていた | 新しい変更案と別のアクション ID を含む `pending` |
| 保存直前の照合で条件が変わり、サービスが書き込まずに `{ status: 'version_conflict' }` を返した | `not_executed` |

本番では、権限と承認済みの条件の確認、アクション ID による重複防止、予約の更新を[同じトランザクションで行います](../typescript/approval.md#予約サービスに変更を保存する)。

初回、判断、復元で同じ契約バージョンを使います。直接呼び出しの既定値はツール ID です。

## 判断と復旧に使うプロパティ

関数とフォームでは[直接呼び出しのプロパティ](typescript-tools.md#直接呼び出しのプロパティ)を使います。チャットは[判断の引数](typescript-agent.md#承認と拒否)と[結果のフィールド](typescript-agent.md#結果)、MCP は[ホストの承認](../examples/typescript-mcp.md#ホストで変更を承認する)を参照してください。

[診断情報](logging.md)を得るには、承認、拒否、`restore` を含む直接呼び出しのたびに `logger` を渡します。SDK は変更案と一緒に保存しません。

## 承認の有効期間を設定する

変更案の有効期間は既定で15分です。5分にするには、提案時に関数 `updateBooking`、メソッド `agent.run()`、またはメソッド `agent.handle()` の第2引数で `approvalTimeoutMs: 5 * 60 * 1000` を指定します。値はミリ秒単位の正の整数です。

有効期間は変更案の発行時に始まります。判断時には変更できず、復元しても期限は延びません。条件が変わって新しい変更案が発行された場合は、その時点から同じ長さの有効期間が始まります。別の依頼では、再指定しなければ既定値に戻ります。

## フォームの編集

[フォームハンドラー](../typescript/approval.md#フォームで承認を求める)を基に実装します。

[承認待ちの変更案を差し替える](../typescript/approval.md#利用者が変更案を編集できるようにする)

### 既存のフォームで変更案を作成する

`form` はアプリの予約フォームです。ツールを持たないモデルが値を入力し、利用者はプレビューを求める前に値を編集できます。フォームから編集後の値で関数を直接呼び出します。

検証で編集対象の値が変わらない場合だけ入力スキーマを再利用します。変わる場合はフォーム用の単純なスキーマを使い、提案時に一度だけ変換します。

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const draft = await createAgent({ model }).run('人数を2人増やしてください', {
  storage, ephemeral: { guests: 2 }, output: updateBooking.inputSchema,
})
if (draft.status === 'completed') {
  form.fill(draft.output)
}
```

## 関連資料

- [保存と確定の保証](../typescript/approval.md#本番運用のチェックリスト)
- [復旧](../typescript/approval.md#承認後に応答が届かなかった場合)

- [料金計算](../../test/booking.ts)
- [SQLite ストレージ](../../examples/storage/sqlite.ts)
- [フォームでの承認](../../test/direct.mjs)
- [アプリの処理の流れ](../../test/app-journeys.mjs)
