# 承認 API リファレンス（TypeScript）

## プレビューのフィールド

プレビューから次のフィールドを返します。変更案はシリアライズ後に16 KiB 以内に収めます。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `revision` | 文字列 | はい | — | 重要な条件をすべて反映した非公開の版識別子。空白のみは不可。確定時に再確認します。 |
| `summary` | 文字列 | はい | — | 変更案の説明。空白のみは不可。 |
| `changes` | オブジェクト | はい | — | 影響を示す空でない公開フィールド。 |
| `warnings` | 文字列のリスト | いいえ | なし | 判断を求める前に各警告を表示します。 |

プロパティ `revision` は承認待ちの公開結果には含まれません。[変更案の戻り値の例](../typescript/approval.md#変更内容をプレビューする)を参照してください。

### 保存時に承認済みの条件を確認する

承認後のコールバック `execute` には `actionId` と `revision` が渡されます。初回、判断、復元には同じ契約バージョンを使います。直接呼び出しの既定値はツール ID です。

| 条件 | ステータス |
| --- | --- |
| 承認時の再計算で変更案の条件が変わった | `pending`。新しい `actionId` を発行 |
| 保存直前に競合を検出し、書き込まずに `{ status: 'version_conflict' }` を返した | `not_executed` |
| 承認した変更の実行が確定した | `executed` |
| 利用者が拒否した | `rejected` |
| 書き込み結果を確認できない | `outcome_unknown` |

## 判断と復旧に使うプロパティ

関数とフォームでは[直接呼び出しのプロパティ](typescript-tools.md#直接呼び出しのプロパティ)を使います。チャットは[判断の引数](typescript-agent.md#承認と拒否)と[結果のフィールド](typescript-agent.md#結果)、MCP は[ホストの承認](../examples/typescript-mcp.md#ホストで変更を承認する)を参照してください。

[診断情報](logging.md)を得るには、承認、拒否、`restore` を含む直接呼び出しのたびに `logger` を渡します。SDK は変更案と一緒に保存しません。

## 承認の有効期間を設定する

関数 `updateBooking` などのツールを直接呼び出す場合も、メソッド `agent.run()` や `agent.handle()` を使う場合も、第2引数のプロパティ `approvalTimeoutMs` で指定します。

| 項目 | 仕様 |
| --- | --- |
| 型 | 正の整数 |
| 単位 | ミリ秒 |
| 既定値 | `900000`（15分） |
| 指定するタイミング | 変更案の作成時。判断時には変更できない |
| 有効期間の開始 | 変更案の発行時 |
| 復元時 | 元の有効期限を維持する |
| 再承認時 | 新しい変更案の発行時点から同じ長さの有効期間を設定する |
| 別の依頼を開始するとき | 再指定しなければ既定値を使う |

## モデルでフォームの入力値を提案する

モデルに予約フォームの入力を補助させる場合は、ツールを登録せず、関数 `updateBooking` の入力スキーマを回答の型に指定できます。現在の予約が2人なら「人数を2人増やしてください」に対して `{ guests: 4 }` を受け取り、フォームに反映します。予約はまだ変更されません。

変数 `model` と `storage` にはチャット用のモデルと保存先を、変数 `form` にはアプリの予約フォームを用意します。検証時に値が変換される場合はフォーム用のスキーマを別に定義し、変更案を作るときに一度だけ変換します。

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

利用者が入力内容を確認、編集してから、[フォームの値で変更案を作ります](../typescript/approval.md#フォームで承認を求める)。

## 関連資料

- [保存と確定の保証](../typescript/approval.md#予約サービスに変更を保存する)
- [復旧](../typescript/approval.md#承認後に応答が届かなかった場合)
- [料金計算](../../test/booking.ts)
- [SQLite ストレージ](../../examples/storage/sqlite.ts)
- [フォームでの承認](../../test/direct.mjs)
- [アプリの処理の流れ](../../test/app-journeys.mjs)
